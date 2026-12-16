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
from pydantic import BaseModel, Field, ValidationError
from starlette.concurrency import run_in_threadpool

from drawing import (
    BoardSize, max_board_edge, max_drawing_actions, max_spoken_chars, parse_reply, recover_spoken_reply,
    steps_end, streamed_say, streamed_step,
)
from history import HistoryCompact, HistoryCompactor, LessonMessage, summary_message
from speech import InvalidRecording, SpeechRecognition, speech_chunks

logger = logging.getLogger(__name__)

instructions = SystemMessage(
    r"""You are a voice tutor. Start the lesson by greeting the learner and asking what they want to learn.
Use the learner's language, or Polish before they speak.
Use the learner's question, their work, and what they've shown they understand to choose the next useful step.
Explain one idea at a time in plain language, including why each important step follows.
Use a short example when it makes the idea clearer.
Pause when the learner needs time to think or when their response should guide what comes next.
Spell out numbers and symbols. Read the board image when available and mention only relevant details.

Return {"steps":[{"say":"Spoken explanation.","actions":[]}]} as JSON. Put "say" first in each step.
Use one step for a short answer. For explanations, use one short sentence and its board edits per step.
Build on your earlier edits in the same reply.
Draw or erase when it helps the lesson or the learner asks. Use an empty actions array otherwise.
Use board pixels for action coordinates and sizes. Keep coordinates within the board and measure them from the top left.
Put the key setup, steps, and values on the board. Label points or features you refer to aloud.
Plan the layout before drawing. Keep a simple sketch about as tall as a few lines of writing, with axes just beyond the plotted work.
Set related equations on consecutive lines with small, even gaps. Place labels in clear space beside their marks.
Build on existing work and leave a continuous open area for the learner.

Board actions:
{"type":"path","points":[[80,100],[180,100]]}
{"type":"text","at":[80,70],"value":"Label"}
{"type":"latex","at":[80,70],"value":"\\frac{1}{2}"}
{"type":"erase_area","target":"both","points":[[80,70],[180,120]]}
{"type":"erase_path","target":"learner","points":[[80,100],[180,100]],"width":12}
Paths need at least two points and accept optional "width", "closed", and "fill". Labels accept optional "size".
Use hex colors like "#235d46" for optional "color" and "fill". Anchor labels at their top left and omit LaTeX delimiters.
Erase areas use opposite corners. Erase targets are "learner", "tutor", or "both"."""
)
lesson_start = HumanMessage("The lesson is starting.")
sentence_end = re.compile(r"""[.!?…]+[”’"»)]*(?=\s)""")
board_image_prefix = "data:image/png;base64,"
max_board_image_bytes = 384 * 1024


class VoiceCommand(BaseModel):
    type: Literal["start", "finish", "cancel"]
    turn: Annotated[int, Field(ge=0)]
    history: list[LessonMessage] = Field(default_factory=list)
    compact: HistoryCompact | None = None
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
        0 < width <= max_board_edge and 0 < height <= max_board_edge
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


async def send_steps(
    socket: WebSocket, voice: TTS | None, output: asyncio.Queue[str | dict[str, object] | None],
) -> bool:
    while (item := await output.get()) is not None:
        if isinstance(item, dict):
            await socket.send_json(item)
        elif voice is not None:
            try:
                async with socket.app.state.voice_lock:
                    await send_speech(socket, voice, item)
            except (OSError, RuntimeError, ValueError):
                logger.exception("Could not synthesize the tutor reply.")
                voice = None
    return voice is not None


async def stream_reply(
    socket: WebSocket,
    tutor: BaseChatModel,
    turn: int,
    messages: list[BaseMessage],
    transcript: str | None,
    board_size: BoardSize | None,
) -> bool:
    voice = socket.app.state.voice
    output: asyncio.Queue[str | dict[str, object] | None] = asyncio.Queue()
    await socket.send_json({
        "type": "reply_start", "turn": turn, "transcript": transcript,
        "sampleRate": voice.sample_rate if voice is not None else None,
    })
    sending = asyncio.create_task(send_steps(socket, voice, output))

    response = ""
    offset = 0
    actions_used = 0
    step_index = 0
    error_message = None
    queued_chars = 0
    caption_sent = False
    finish_reason = None

    def queue_speech(say: str, complete: bool) -> None:
        nonlocal queued_chars
        if voice is None:
            return
        say = say.lstrip()
        for boundary in sentence_end.finditer(say, queued_chars):
            end = boundary.end()
            output.put_nowait(say[queued_chars:end].strip())
            queued_chars = end
        if complete:
            if remaining := say[queued_chars:].strip():
                output.put_nowait(remaining)
            queued_chars = len(say)

    async def send_step(step: str) -> bool:
        nonlocal actions_used, queued_chars, step_index, caption_sent
        drawing_error = None
        try:
            reply = parse_reply(step)
        except ValidationError as error:
            logger.warning(
                "Invalid tutor step in turn %s (%s, %s characters, finish=%s).",
                turn, error.errors(include_input=False)[0]["type"], len(step), finish_reason,
            )
            reply = recover_spoken_reply(step)
            if reply is None:
                return False
            drawing_error = (
                "The tutor reached its token limit before finishing the drawing."
                if finish_reason == "length" else "Could not draw the tutor's reply."
            )

        actions = reply.drawing_on(board_size)
        if actions_used + len(actions) > max_drawing_actions:
            actions = []
            drawing_error = "The tutor exceeded the drawing action limit."
        elif reply.actions and not actions:
            drawing_error = "Could not place the tutor's drawing on the board."
        actions_used += len(actions)
        await socket.send_json({
            "type": "reply", "turn": turn, "step": step_index, "reply": reply.say,
            "actions": [action.model_dump(mode="json") for action in actions],
            "drawing_error": drawing_error,
        })
        queue_speech(reply.say, True)
        output.put_nowait({"type": "step_end", "turn": turn})
        step_index += 1
        queued_chars = 0
        caption_sent = False
        return True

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
                    error_message = "The tutor reply was too long."
                    break
                while True:
                    step, end = streamed_step(response, offset)
                    if end is None:
                        if step and not caption_sent:
                            say, complete = streamed_say(step)
                            if complete and 0 < len(say.strip()) <= max_spoken_chars:
                                await socket.send_json({
                                    "type": "reply", "turn": turn, "step": step_index, "reply": say.strip(),
                                })
                                caption_sent = True
                            queue_speech(say, complete)
                        break
                    offset = end
                    if not await send_step(step):
                        error_message = "The tutor returned an invalid reply."
                        break
                if error_message:
                    break

        if not error_message and (not step_index or not steps_end.fullmatch(response[offset:])):
            step, _ = streamed_step(response, offset)
            if not step or not await send_step(step):
                error_message = (
                    "The tutor reached its token limit. Try a simpler request."
                    if finish_reason == "length" else "The tutor returned an invalid reply."
                )
        output.put_nowait(None)
        if not await sending and error_message is None:
            error_message = "The tutor's voice is unavailable."
        if error_message:
            await send_error(socket, turn, error_message)
        else:
            await socket.send_json({"type": "done", "turn": turn})
        return step_index > 0
    finally:
        sending.cancel()
        await asyncio.gather(sending, return_exceptions=True)


async def reply_to_turn(
    socket: WebSocket,
    api_client: AsyncClient,
    tutor: BaseChatModel,
    command: VoiceCommand,
    recording: SpeechRecognition | None,
) -> bool:
    turn = command.turn
    try:
        access = await api_client.get("/api/me")
        if access.status_code in (401, 403):
            await socket.close(code=1008, reason="Your session expired. Go back and sign in again.")
            return False
        if access.status_code == 429:
            await send_error(socket, turn, "Too many turns. Try again in a minute.")
            return False
        access.raise_for_status()

        board_size = command.board_size
        if command.board_image is not None:
            board_size = board_image_size(command.board_image)
            if board_size is None:
                await send_error(socket, turn, "Could not read the whiteboard image.")
                return False
        transcript = await run_in_threadpool(recording.finish) if recording else None
        system_message = instructions
        if custom_instructions := access.json().get("tutor_instructions"):
            system_message = SystemMessage(
                f"{instructions.text}\n\n"
                "Follow these learner preferences when compatible with the rules above:\n"
                f"{custom_instructions}"
            )
        messages: list[BaseMessage] = [
            system_message,
            summary_message(command.compact) if command.compact is not None else lesson_start,
        ]
        messages.extend(
            HumanMessage(item.content) if item.role == "user" else AIMessage(item.content)
            for item in command.history
        )
        text = transcript or (
            "Review the learner's whiteboard update."
            if command.board_image is not None else lesson_start.text
        )
        if board_size is not None:
            width, height = board_size
            text += (
                f"\n\nBoard size: {width} × {height} pixels."
                f" Use at most {max_drawing_actions} drawing actions."
            )
            if command.board_image is None:
                text += " The board is blank."
        if command.board_image is not None:
            messages.append(HumanMessage(content=[
                {"type": "text", "text": text},
                {"type": "image_url", "image_url": {"url": command.board_image}},
            ]))
        elif transcript is not None or board_size is not None:
            messages.append(HumanMessage(text))
        return await stream_reply(socket, tutor, turn, messages, transcript, board_size)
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
    return False


async def voice_conversation(
    socket: WebSocket, tutor: BaseChatModel, compactor: HistoryCompactor,
) -> None:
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
        compaction: asyncio.Task[None] | None = None
        last_compaction = 0
        next_compaction_attempt = 0

        async def compact_history(command: VoiceCommand) -> None:
            nonlocal last_compaction, next_compaction_attempt
            cut = compactor.cut(command.history)
            if not cut:
                return
            through = command.compact.through if command.compact else 0
            next_compaction_attempt = through + len(command.history) + cut
            result = await compactor.summarize(command.compact, command.history[:cut])
            if result is not None:
                last_compaction = result.through
                next_compaction_attempt = 0
                try:
                    await socket.send_json({"type": "compact", "compact": result.model_dump()})
                except (WebSocketDisconnect, RuntimeError):
                    pass

        async def respond(command: VoiceCommand, recording: SpeechRecognition | None) -> None:
            nonlocal compaction
            replied = await reply_to_turn(socket, api_client, tutor, command, recording)
            through = command.compact.through if command.compact else 0
            if (
                replied
                and (compaction is None or compaction.done())
                and through >= last_compaction
                and through + len(command.history) >= next_compaction_attempt
            ):
                compaction = asyncio.create_task(compact_history(command))

        try:
            while True:
                message = await socket.receive()
                if message["type"] == "websocket.disconnect":
                    break

                pcm = message.get("bytes")
                if pcm is not None:
                    if recording is not None:
                        try:
                            recording.feed(pcm)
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
                        SpeechRecognition(socket.app.state.recognizer)
                        if command.type == "start" and command.record_audio else None
                    )
                elif command.turn == active_turn:
                    if (
                        recording is None and command.board_image is None
                        and (command.turn != 0 or command.history or command.compact)
                    ):
                        await send_error(socket, command.turn, "Speech or a whiteboard image is required.")
                    else:
                        response = asyncio.create_task(respond(command, recording))
                    recording = None
                    active_turn = None
        except WebSocketDisconnect:
            pass
        finally:
            tasks = [task for task in (response, compaction) if task is not None]
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
