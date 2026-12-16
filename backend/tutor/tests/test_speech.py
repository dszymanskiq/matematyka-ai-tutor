import struct
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np

from speech import InvalidRecording, MAX_RECORDING_BYTES, ParakeetRecognizer, SpeechRecognition, load_voice


class SpeechRecognitionTest(unittest.TestCase):
    @patch("speech.Session")
    def test_decodes_all_pcm_frames_at_the_end_of_a_turn(self, session):
        transcribe = session.return_value.transcribe
        transcribe.return_value = [SimpleNamespace(text="Czy to"), SimpleNamespace(text="jest połowa?")]
        recording = SpeechRecognition(ParakeetRecognizer("parakeet.gguf"))

        recording.feed(struct.pack("<h", -32768))
        recording.feed(struct.pack("<h", 16384))
        transcribe.assert_not_called()

        self.assertEqual(recording.finish(), "Czy to jest połowa?")
        (samples,), settings = transcribe.call_args
        np.testing.assert_array_equal(samples, np.array([-1, 0.5], dtype=np.float32))
        self.assertEqual(samples.dtype, np.float32)
        self.assertEqual(settings, {"sample_rate": 16_000})

    @patch("speech.Session")
    def test_rejects_empty_malformed_and_oversized_recordings(self, session):
        recording = SpeechRecognition(ParakeetRecognizer("parakeet.gguf"))

        with self.assertRaisesRegex(InvalidRecording, "No speech was recognized"):
            recording.finish()
        with self.assertRaisesRegex(InvalidRecording, "Could not read the recording"):
            recording.feed(b"\0")
        with self.assertRaisesRegex(InvalidRecording, "That turn was too long"):
            recording.feed(bytes(MAX_RECORDING_BYTES + 2))
        session.return_value.transcribe.assert_not_called()

    @patch("speech.Session")
    def test_preview_skips_audio_while_the_recognizer_is_busy(self, session):
        recognizer = ParakeetRecognizer("parakeet.gguf")
        pcm = struct.pack("<h", 16384)

        with recognizer.lock:
            self.assertIsNone(recognizer.preview(pcm))
        session.return_value.transcribe.assert_not_called()

        session.return_value.transcribe.return_value = [SimpleNamespace(text="Hello")]
        self.assertEqual(recognizer.preview(pcm), "Hello")


class VoiceTest(unittest.TestCase):
    @patch("speech.set_num_threads")
    @patch("speech.TTS")
    @patch.dict("os.environ", {"PHONON_VOICE": "michal"})
    def test_missing_custom_voice_uses_the_selected_model_default(self, tts, _set_threads):
        with TemporaryDirectory() as temporary, self.assertLogs("speech", level="WARNING"):
            directory = Path(temporary)
            self.assertIs(load_voice(directory, "en"), tts.return_value)

        tts.assert_called_once_with(str(directory), lang="en", device="cpu", quant="q8_0", voice=None)
