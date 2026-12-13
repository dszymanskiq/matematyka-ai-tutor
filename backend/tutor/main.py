import logging
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from httpx import HTTPError
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage
from langchain_ollama import ChatOllama
from ollama import ResponseError
from pydantic import BaseModel, Field, StringConstraints, TypeAdapter, ValidationError

from speech import (
    MAX_RECORDING_BYTES,
    InvalidRecording,
    load_recognizer,
    load_voice,
    synthesize,
    transcribe,
)

logger = logging.getLogger(__name__)

instructions = SystemMessage(
    "You are a friendly math tutor. Reply in the student's language. "
    "Use one to three short sentences, in plain text written to be read aloud. "
    "Write mathematical expressions in words. If asked to calculate something, give the result. "
    "Explain one step at a time and ask a short question only when it helps."
)

tutor = ChatOllama(
    base_url=os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434"),
    model=os.environ.get("TUTOR_MODEL", "qwen3:1.7b"),
    reasoning=False,
    temperature=0.2,
    num_predict=140,
    client_kwargs={"timeout": 25},
)

ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=600)]


class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: ShortText


class Turn(BaseModel):
    transcript: str
    reply: str
    audio: str | None


history_validator = TypeAdapter(Annotated[list[Message], Field(max_length=8)])


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.recognizer = load_recognizer(os.environ["VOSK_MODEL_PATH"])
    model_path = Path(os.environ.get("PHONON_MODEL_PATH", "/models/phonon"))
    app.state.voice = None
    if (model_path / "config.json").is_file():
        try:
            app.state.voice = load_voice(model_path)
        except (OSError, RuntimeError, ValueError):
            logger.exception("Could not load the local Phonon voice.")
    yield


app = FastAPI(title="matematyka.ai Tutor", lifespan=lifespan)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/turns")
def turn(
    request: Request,
    history: Annotated[str, Form(max_length=12_000)] = "[]",
    message: Annotated[ShortText | None, Form()] = None,
    recording: Annotated[UploadFile | None, File()] = None,
) -> Turn:
    if (message is None) == (recording is None):
        raise HTTPException(422, "Send a message or a recording.")

    try:
        previous = history_validator.validate_json(history)
    except ValidationError as error:
        raise HTTPException(422, "Invalid conversation history.") from error

    transcript = message or ""
    if recording is not None:
        recording_bytes = recording.file.read(MAX_RECORDING_BYTES + 1)
        if len(recording_bytes) > MAX_RECORDING_BYTES:
            raise HTTPException(422, "The recording is too large.")
        try:
            transcript = transcribe(request.app.state.recognizer, recording_bytes)[:600]
        except InvalidRecording as error:
            raise HTTPException(422, str(error)) from error

    messages = [instructions]
    messages.extend(
        HumanMessage(item.content) if item.role == "user" else AIMessage(item.content)
        for item in previous
    )
    messages.append(HumanMessage(transcript))

    try:
        reply = tutor.invoke(messages).text.strip()[:600]
    except (ConnectionError, HTTPError, ResponseError) as error:
        raise HTTPException(503, "The tutor is unavailable.") from error
    if not reply:
        raise HTTPException(503, "The tutor did not return a reply.")

    voice = request.app.state.voice
    audio = None
    if voice is not None:
        try:
            audio = synthesize(voice, reply)
        except (OSError, RuntimeError, ValueError):
            logger.exception("Could not synthesize the tutor reply.")

    return Turn(transcript=transcript, reply=reply, audio=audio)
