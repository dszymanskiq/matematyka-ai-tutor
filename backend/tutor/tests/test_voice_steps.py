import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from voice_socket import stream_reply


class StepSocket:
    def __init__(self):
        self.app = SimpleNamespace(state=SimpleNamespace(
            voice=SimpleNamespace(sample_rate=24_000), voice_lock=asyncio.Lock(),
        ))
        self.events = []
        self.spoke = asyncio.Event()
        self.drew = asyncio.Event()

    async def send_json(self, event):
        self.events.append(event)
        if event["type"] == "reply" and "actions" in event:
            self.drew.set()

    async def send_bytes(self, data):
        self.events.append(data.decode())
        self.spoke.set()


async def stream(chunks):
    for text in chunks:
        yield SimpleNamespace(text=text, response_metadata={})


async def synthesize(socket, voice, sentence):
    await socket.send_bytes(sentence.encode())


class VoiceStepsTest(unittest.IsolatedAsyncioTestCase):
    async def test_speaks_draws_and_continues_in_one_model_stream(self):
        socket = StepSocket()
        calls = 0

        async def generate(messages):
            nonlocal calls
            calls += 1
            yield SimpleNamespace(text='{"steps":[{"say":"First line."', response_metadata={})
            await asyncio.wait_for(socket.spoke.wait(), 1)
            yield SimpleNamespace(
                text=',"actions":[{"type":"path","points":[[0,0],[90,30]]}]}', response_metadata={},
            )
            await asyncio.wait_for(socket.drew.wait(), 1)
            yield SimpleNamespace(
                text=',{"say":"Second line.","actions":[{"type":"text","at":[5,8],"value":"x"}]}]}',
                response_metadata={},
            )

        async def synthesize_with_tail(socket, voice, sentence):
            await synthesize(socket, voice, sentence)
            if sentence == "First line.":
                await asyncio.wait_for(socket.drew.wait(), 1)
                await socket.send_bytes(b"first audio tail")

        with patch("voice_socket.send_speech", synthesize_with_tail):
            replied = await stream_reply(socket, SimpleNamespace(astream=generate), 3, [], "Explain", (100, 50))

        self.assertTrue(replied)
        self.assertEqual(calls, 1)
        start, caption, first_sentence, first_step, *_ = socket.events
        self.assertEqual(start, {
            "type": "reply_start", "turn": 3, "transcript": "Explain", "sampleRate": 24_000,
        })
        self.assertEqual(caption, {"type": "reply", "turn": 3, "step": 0, "reply": "First line."})
        self.assertEqual(first_sentence, "First line.")
        self.assertEqual(first_step["actions"][0]["points"], [[0, 0], [90, 30]])
        second_step = next(event for event in socket.events if isinstance(event, dict) and event.get("step") == 1)
        self.assertEqual(second_step["actions"][0]["value"], "x")
        boundary = {"type": "step_end", "turn": 3}
        self.assertLess(socket.events.index(first_step), socket.events.index("first audio tail"))
        self.assertLess(socket.events.index("first audio tail"), socket.events.index(boundary))
        self.assertLess(socket.events.index(boundary), socket.events.index("Second line."))
        self.assertEqual(socket.events[-2:], [boundary, {"type": "done", "turn": 3}])

    async def test_keeps_completed_steps_when_a_later_drawing_is_truncated(self):
        socket = StepSocket()
        chunks = ['{"steps":[{"say":"First.","actions":[]},{"say":"Second.","actions":[']
        tutor = SimpleNamespace(astream=lambda messages: stream(chunks))
        with patch("voice_socket.send_speech", synthesize):
            await stream_reply(socket, tutor, 1, [], None, (100, 50))

        first_step, second_step = [
            event for event in socket.events if isinstance(event, dict) and "actions" in event
        ]
        self.assertEqual([event for event in socket.events if isinstance(event, str)], ["First.", "Second."])
        self.assertIsNone(first_step["drawing_error"])
        self.assertEqual(second_step["actions"], [])
        self.assertIsNotNone(second_step["drawing_error"])
        self.assertEqual(socket.events[-1]["type"], "done")

    async def test_reply_start_preserves_the_question_without_voice(self):
        socket = StepSocket()
        socket.app.state.voice = None
        chunks = ['{"steps":[{"say":"First.","actions":[]}]}']
        tutor = SimpleNamespace(astream=lambda messages: stream(chunks))
        await stream_reply(socket, tutor, 1, [], "Explain", None)

        start, step, end, error = socket.events
        self.assertEqual(start, {
            "type": "reply_start", "turn": 1, "transcript": "Explain", "sampleRate": None,
        })
        self.assertEqual(step["reply"], "First.")
        self.assertEqual(end["type"], "step_end")
        self.assertEqual(error["type"], "error")
