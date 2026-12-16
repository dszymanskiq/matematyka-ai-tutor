import logging
import os
from collections.abc import Generator
from pathlib import Path
from threading import Lock

import numpy as np
from crispasr import Session
from ptts import TTS, set_num_threads

logger = logging.getLogger(__name__)
SAMPLE_RATE = 16_000
MAX_RECORDING_BYTES = 24 * SAMPLE_RATE * 2


class InvalidRecording(ValueError):
    pass


class ParakeetRecognizer:
    def __init__(self, model_path: str):
        self.session = Session(model_path, backend="parakeet", n_threads=4, use_gpu=False)
        self.lock = Lock()

    def transcribe(self, pcm: bytes | bytearray) -> str:
        with self.lock:
            return self._decode(pcm)

    def preview(self, pcm: bytes) -> str | None:
        if not self.lock.acquire(blocking=False):
            return None
        try:
            return self._decode(pcm)
        finally:
            self.lock.release()

    def _decode(self, pcm: bytes | bytearray) -> str:
        samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
        try:
            segments = self.session.transcribe(samples, sample_rate=SAMPLE_RATE)
        except RuntimeError as error:
            logger.exception("Could not transcribe the recording with Parakeet.")
            raise InvalidRecording("Could not transcribe the recording. Try again.") from error
        return " ".join(segment.text for segment in segments).strip()

    def close(self) -> None:
        with self.lock:
            self.session.close()


def load_voice(model_path: Path, language: str) -> TTS:
    set_num_threads(2)
    name = os.environ.get("PHONON_VOICE", "").strip()
    if name and not (model_path / "voices" / f"{name}.safetensors").is_file():
        logger.warning("Phonon voice %r is missing for %s. Using the default voice.", name, language)
        name = ""
    return TTS(str(model_path), lang=language, device="cpu", quant="q8_0", voice=name or None)


class SpeechRecognition:
    def __init__(self, recognizer: ParakeetRecognizer):
        self.recognizer = recognizer
        self.pcm = bytearray()

    def feed(self, pcm: bytes) -> None:
        if len(self.pcm) + len(pcm) > MAX_RECORDING_BYTES:
            raise InvalidRecording("That turn was too long. Try a shorter explanation.")
        # Each 16-bit PCM sample takes two bytes.
        if len(pcm) % 2:
            raise InvalidRecording("Could not read the recording. Try again.")
        self.pcm.extend(pcm)

    def finish(self) -> str:
        transcript = self.recognizer.transcribe(self.pcm) if self.pcm else ""
        if not transcript:
            raise InvalidRecording("No speech was recognized. Try again.")
        return transcript


def speech_chunks(voice: TTS, text: str) -> Generator[bytes]:
    with voice.stream(text) as audio:
        for samples in audio:
            yield (np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes()
