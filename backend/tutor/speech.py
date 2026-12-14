import json
import os
from collections.abc import Generator
from pathlib import Path

import numpy as np
from ptts import TTS, set_num_threads
from vosk import KaldiRecognizer, Model, SetLogLevel

SAMPLE_RATE = 16_000
MAX_RECORDING_BYTES = 24 * SAMPLE_RATE * 2


class InvalidRecording(ValueError):
    pass


def load_recognizer(model_path: str) -> Model:
    SetLogLevel(-1)
    return Model(model_path)


def load_voice(model_path: Path) -> TTS:
    set_num_threads(2)
    name = os.environ.get("PHONON_VOICE", "").strip()
    if name and not (model_path / "voices" / f"{name}.safetensors").is_file():
        raise FileNotFoundError(f"Local Phonon voice {name!r} is missing from the model's voices directory")
    return TTS(str(model_path), lang="pl", device="cpu", quant="q8_0", voice=name or None)


class SpeechRecognition:
    def __init__(self, model: Model):
        self.recognizer = KaldiRecognizer(model, SAMPLE_RATE)
        self.segments: list[str] = []
        self.bytes_received = 0

    def feed(self, pcm: bytes) -> None:
        self.bytes_received += len(pcm)
        if self.bytes_received > MAX_RECORDING_BYTES:
            raise InvalidRecording("That turn was too long. Try a shorter explanation.")
        # Each 16-bit PCM sample takes two bytes.
        if len(pcm) % 2:
            raise InvalidRecording("Could not read the recording. Try again.")
        if self.recognizer.AcceptWaveform(pcm):
            self.segments.append(json.loads(self.recognizer.Result())["text"])

    def finish(self) -> str:
        self.segments.append(json.loads(self.recognizer.FinalResult())["text"])
        transcript = " ".join(filter(None, self.segments))
        if not transcript:
            raise InvalidRecording("No speech was recognized. Try again.")
        return transcript


def speech_chunks(voice: TTS, text: str) -> Generator[bytes]:
    with voice.stream(text) as audio:
        for samples in audio:
            yield (np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes()
