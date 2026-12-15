import asyncio
import base64
import logging
import os
import re
from contextlib import aclosing
from typing import Annotated, Literal

from fastapi import WebSocket, WebSocketDisconnect
from httpx import AsyncClient, HTTPError, HTTPStatusError
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, SystemMessage
from ollama import ResponseError
from openai import OpenAIError
from ptts import TTS
from pydantic import BaseModel, Field, StringConstraints, ValidationError
from starlette.concurrency import run_in_threadpool

from drawing import BoardSize, TutorReply, parse_reply, streamed_say
from speech import InvalidRecording, SpeechRecognition, speech_chunks

logger = logging.getLogger(__name__)

instructions = SystemMessage(
    "Jesteś korepetytorem prowadzącym lekcje głosowe na temat wybrany przez ucznia. "
    "Na początku lekcji krótko się przywitaj i zapytaj ucznia, czego chce się nauczyć. "
    "Odpowiadaj bezpośrednio, krótko i w języku ucznia. "
    "Mów pełnymi zdaniami, bez skrótów. Zapisuj liczby i symbole słowami. "
    "Jeśli wiadomość zawiera obraz tablicy, odczytaj pracę ucznia z obrazu i uwzględnij ją razem z wypowiedzią. "
    "Gdy uczeń prosi o wynik, podaj go w pierwszym zdaniu.\n"
    'Return exactly one JSON object with "say" (ready-to-speak text) first and "actions" (board commands) second. '
    'Use "actions":[] for an ordinary greeting or when no board change is needed. '
    "When drawing helps or the learner asks for it, choose the content, color and placement yourself. "
    "Carry out polite drawing requests in the current turn, including requests phrased as questions. "
    "Use the supplied image to place drawings and locate marks to erase. The origin is at the top left. "
    "Coordinates, sizes and line widths are in pixels of the supplied board image. "
    "When the learner asks you to erase something visible, use an erase action immediately. "
    "Erase only the requested marks. Ask a short question if you cannot identify the target. "
    'Clear a rectangle with {"type":"erase_area","target":"both","points":[[80,70],[180,120]]} '
    "using top-left and bottom-right corners. "
    'Trace a specific line with {"type":"erase_path","target":"learner","points":[[80,100],[180,100]],"width":12}. '
    'Use a narrow width to protect nearby marks. Set "target" to "learner" for the learner\'s ink, '
    '"tutor" for your ink, or "both" to erase ink on both layers. Use erase actions only at the learner\'s request. '
    'A path is {"type":"path","points":[[80,100],[180,100]],"color":"#235d46","width":3}; '
    'optional "closed" or "fill" closes or fills it. '
    'Write labels with {"type":"text","at":[80,70],"value":"Label","size":24} or '
    '{"type":"latex","at":[80,70],"value":"\\\\frac{1}{2}","size":24}. '
    "Label positions are top left. Use LaTeX without dollar delimiters. "
    "Use only as many points as the drawing needs, and omit optional style settings when defaults work. "
    "Keep drawings within the visible board. Never use HTML or code."
)
lesson_start = HumanMessage("Zaczynamy lekcję.")
sentence_end = re.compile(r"""[.!?…]+[”’"»)]*(?=\s)""")
board_image_prefix = "data:image/png;base64,"
max_board_image_bytes = 384 * 1024
max_board_image_edge = 1280


class LessonMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: Annotated[str, StringConstraints(min_length=1)]


class VoiceCommand(BaseModel):
    type: Literal["start", "finish", "cancel"]
    turn: Annotated[int, Field(ge=0)]
    history: list[LessonMessage] = Field(default_factory=list)
    record_audio: bool = True
    board_image: str | None = Field(
        default=None, max_length=len(board_image_prefix) + 4 * (max_board_image_bytes // 3),
    )
    board_size: BoardSize | None = None


def board_image_size(image: str) -> BoardSize | None:
    if not image.startswith(board_image_prefix):
        return None
    try:
        png = base64.b64decode(image[len(board_image_prefix):], validate=True)
    except ValueError:
        return None
    if not png.startswith(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR") or len(png) > max_board_image_bytes:
        return None
    width = int.from_bytes(png[16:20], "big")
    height = int.from_bytes(png[20:24], "big")
    if (
        0 < width <= max_board_image_edge and 0 < height <= max_board_image_edge
        and png.endswith(b"IEND\xaeB\x60\x82")
    ):
        return width, height
    return None


async def send_error(socket: WebSocket, turn: int, message: str) -> None:
    await socket.send_json({"type": "error", "turn": turn, "message": message})


async def send_speech(socket: WebSocket, voice: TTS, reply: str) -> None:
    chunks = speech_chunks(voice, reply)
    try:
        while True:
            reading = asyncio.create_task(run_in_threadpool(next, chunks, None))
            try:
                chunk = await asyncio.shield(reading)
            except asyncio.CancelledError:
                # Close the Phonon iterator after its current worker read finishes.
                await reading
                raise

            if chunk is None:
                break
            if chunk:
                await socket.send_bytes(chunk)
    finally:
        await run_in_threadpool(chunks.close)


async def speak_sentences(socket: WebSocket, voice: TTS, sentences: asyncio.Queue[str | None]) -> bool:
    try:
        while (sentence := await sentences.get()) is not None:
            async with socket.app.state.voice_lock:
                await send_speech(socket, voice, sentence)
    except (OSError, RuntimeError, ValueError):
        logger.exception("Could not synthesize the tutor reply.")
        return False
    return True


async def stream_reply(
    socket: WebSocket,
    tutor: BaseChatModel,
    turn: int,
    messages: list[BaseMessage],
    transcript: str | None,
    board_size: BoardSize | None,
) -> None:
    voice = socket.app.state.voice
    sentences: asyncio.Queue[str | None] = asyncio.Queue()
    speech = None
    if voice is not None:
        await socket.send_json({"type": "audio", "turn": turn, "sampleRate": voice.sample_rate})
        speech = asyncio.create_task(speak_sentences(socket, voice, sentences))

    response = ""
    pending = ""
    spoken_chars = 0
    say_closed = False
    finish_reason = None
    try:
        async with aclosing(tutor.astream(messages)) as chunks:
            async for chunk in chunks:
                finish_reason = (
                    chunk.response_metadata.get("finish_reason")
                    or chunk.response_metadata.get("done_reason")
                    or finish_reason
                )
                text = chunk.text
                if not text:
                    continue
                response += text
                if len(response) > 32_768:
                    await send_error(socket, turn, "The tutor reply was too long.")
                    return
                if speech is not None and not say_closed:
                    say, say_closed = streamed_say(response)
                    pending += say[spoken_chars:]
                    spoken_chars = len(say)
                    while boundary := sentence_end.search(pending):
                        end = boundary.end()
                        sentences.put_nowait(pending[:end].strip())
                        pending = pending[end:]
                    if say_closed and pending.strip():
                        sentences.put_nowait(pending.strip())
                        pending = ""

        drawing_error = None
        try:
            reply = parse_reply(response)
        except ValidationError as error:
            logger.warning(
                "Invalid tutor reply in turn %s (%s, %s characters, finish=%s).",
                turn, error.errors(include_input=False)[0]["type"], len(response), finish_reason,
            )
            say, complete = streamed_say(response)
            if not complete or not 0 < len(say.strip()) <= 2000:
                message = (
                    "The tutor reached its token limit. Try a simpler request."
                    if finish_reason == "length" else "The tutor returned an invalid reply."
                )
                await send_error(socket, turn, message)
                return
            reply = TutorReply(say=say, actions=[])
            drawing_error = (
                "The tutor reached its token limit before finishing the drawing."
                if finish_reason == "length" else "Could not draw the tutor's reply."
            )

        actions = reply.drawing_on(board_size)
        if reply.actions and not actions:
            drawing_error = "Could not place the tutor's drawing on the board."
        await socket.send_json({
            "type": "reply", "turn": turn, "transcript": transcript, "reply": reply.say,
            "actions": [action.model_dump(mode="json") for action in actions],
            "drawing_error": drawing_error,
        })
        if speech is not None:
            pending += reply.say[spoken_chars:]
            if pending.strip():
                sentences.put_nowait(pending.strip())
            sentences.put_nowait(None)
            if not await speech:
                await send_error(socket, turn, "The tutor's voice is unavailable.")
                return
        await socket.send_json({"type": "done", "turn": turn})
    finally:
        if speech is not None:
            speech.cancel()
            await asyncio.gather(speech, return_exceptions=True)


async def reply_to_turn(
    socket: WebSocket,
    api_client: AsyncClient,
    tutor: BaseChatModel,
    command: VoiceCommand,
    recording: SpeechRecognition | None,
) -> None:
    turn = command.turn
    try:
        access = await api_client.get("/api/me")
        if access.status_code in (401, 403):
            await socket.close(code=1008, reason="Your session expired. Go back and sign in again.")
            return
        if access.status_code == 429:
            await send_error(socket, turn, "Too many turns. Try again in a minute.")
            return
        access.raise_for_status()

        board_size = command.board_size
        if command.board_image is not None:
            size = board_image_size(command.board_image)
            if size is None or (board_size is not None and board_size != size):
                await send_error(socket, turn, "Could not read the whiteboard image.")
                return
            board_size = size
        transcript = await run_in_threadpool(recording.finish) if recording else None
        messages: list[BaseMessage] = [instructions, lesson_start]
        messages.extend(
            HumanMessage(item.content) if item.role == "user" else AIMessage(item.content)
            for item in command.history
        )
        text = transcript or (
            "Uczeń skończył pisać na tablicy. Odnieś się krótko do jego pracy."
            if command.board_image is not None else "Zaczynamy lekcję."
        )
        if board_size is not None:
            width, height = board_size
            text += f"\n\nBoard size: {width} × {height} pixels."
            if command.board_image is None:
                text += " The board is blank."
        if command.board_image is not None:
            messages.append(HumanMessage(content=[
                {"type": "text", "text": text},
                {"type": "image_url", "image_url": {"url": command.board_image}},
            ]))
        elif transcript is not None or board_size is not None:
            messages.append(HumanMessage(text))
        await stream_reply(socket, tutor, turn, messages, transcript, board_size)
    except InvalidRecording as error:
        await send_error(socket, turn, str(error))
    except (ConnectionError, HTTPError, OpenAIError, ResponseError) as error:
        status = error.response.status_code if isinstance(error, HTTPStatusError) else getattr(error, "status_code", None)
        logger.warning("Tutor turn %s failed (%s, HTTP status %s).", turn, type(error).__name__, status)
        message = (
            "The model service is rate limited. Try again shortly."
            if status == 429 else "The tutor is unavailable. Try again shortly."
        )
        await send_error(socket, turn, message)


async def voice_conversation(socket: WebSocket, tutor: BaseChatModel) -> None:
    origin = socket.headers.get("origin", "")
    browser_host = socket.headers.get("x-forwarded-host") or socket.headers.get("host")
    cookie = socket.headers.get("cookie")
    if origin not in (f"http://{browser_host}", f"https://{browser_host}") or not cookie:
        await socket.close(code=1008)
        return

    async with AsyncClient(
        base_url=os.environ["LARAVEL_URL"],
        headers={"Accept": "application/json", "Cookie": cookie, "Origin": origin},
        timeout=3,
        trust_env=False,
    ) as api_client:
        try:
            account = await api_client.get("/api/me")
        except HTTPError:
            await socket.close(code=1011)
            return
        if not account.is_success:
            await socket.close(code=1008)
            return

        await socket.accept()
        recording = None
        active_turn = 0
        response = None
        try:
            while True:
                message = await socket.receive()
                if message["type"] == "websocket.disconnect":
                    break

                pcm = message.get("bytes")
                if pcm is not None:
                    if recording is not None:
                        try:
                            await run_in_threadpool(recording.feed, pcm)
                        except InvalidRecording as error:
                            await send_error(socket, active_turn, str(error))
                            recording = None
                            active_turn = None
                    continue

                try:
                    command = VoiceCommand.model_validate_json(message["text"])
                except ValidationError:
                    await socket.close(code=1008)
                    break

                if command.type in ("start", "cancel"):
                    if response is not None:
                        response.cancel()
                        await asyncio.gather(response, return_exceptions=True)
                        response = None
                    active_turn = command.turn if command.type == "start" else None
                    recording = (
                        await run_in_threadpool(SpeechRecognition, socket.app.state.recognizer)
                        if command.type == "start" and command.record_audio else None
                    )
                elif command.turn == active_turn:
                    if recording is None and command.board_image is None and (command.turn != 0 or command.history):
                        await send_error(socket, command.turn, "Speech or a whiteboard image is required.")
                    else:
                        response = asyncio.create_task(reply_to_turn(socket, api_client, tutor, command, recording))
                    recording = None
                    active_turn = None
        except WebSocketDisconnect:
            pass
        finally:
            if response is not None:
                response.cancel()
                await asyncio.gather(response, return_exceptions=True)
