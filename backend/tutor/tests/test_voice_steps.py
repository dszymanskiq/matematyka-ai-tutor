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
        if event["type"] == "reply":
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

        with patch("voice_socket.send_speech", synthesize):
            replied = await stream_reply(socket, SimpleNamespace(astream=generate), 3, [], "Explain", (100, 50))

        self.assertTrue(replied)
        self.assertEqual(calls, 1)
        audio, first_sentence, first_step, second_sentence, second_step, done = socket.events
        self.assertEqual(audio["type"], "audio")
        self.assertEqual((first_sentence, second_sentence), ("First line.", "Second line."))
        self.assertEqual(first_step["actions"][0]["points"], [[0, 0], [90, 30]])
        self.assertEqual(first_step["transcript"], "Explain")
        self.assertEqual(second_step["actions"][0]["value"], "x")
        self.assertIsNone(second_step["transcript"])
        self.assertEqual(done, {"type": "done", "turn": 3, "voice_available": True})

    async def test_keeps_completed_steps_when_a_later_drawing_is_truncated(self):
        socket = StepSocket()
        chunks = ['{"steps":[{"say":"First.","actions":[]},{"say":"Second.","actions":[']
        tutor = SimpleNamespace(astream=lambda messages: stream(chunks))
        with patch("voice_socket.send_speech", synthesize):
            await stream_reply(socket, tutor, 1, [], None, (100, 50))

        _, first_sentence, first_step, second_sentence, second_step, done = socket.events
        self.assertEqual((first_sentence, second_sentence), ("First.", "Second."))
        self.assertIsNone(first_step["drawing_error"])
        self.assertEqual(second_step["actions"], [])
        self.assertIsNotNone(second_step["drawing_error"])
        self.assertEqual(done["type"], "done")
