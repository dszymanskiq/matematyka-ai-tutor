import io
import json
import wave
from base64 import b64encode
from pathlib import Path

import numpy as np
from ptts import TTS, set_num_threads
from vosk import KaldiRecognizer, Model, SetLogLevel

SAMPLE_RATE = 16_000
MAX_RECORDING_SECONDS = 24
MAX_RECORDING_BYTES = 768 * 1024


class InvalidRecording(ValueError):
    pass


def load_recognizer(model_path: str) -> Model:
    SetLogLevel(-1)
    return Model(model_path)


def load_voice(model_path: Path) -> TTS:
    set_num_threads(2)
    return TTS(str(model_path), lang="pl", device="cpu", quant="q8_0")


def transcribe(model: Model, recording: bytes) -> str:
    try:
        with wave.open(io.BytesIO(recording), "rb") as wav:
            if (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) != (1, 2, SAMPLE_RATE):
                raise wave.Error("Expected mono 16-bit PCM at 16 kHz")
            frames = wav.getnframes()
            if frames > MAX_RECORDING_SECONDS * SAMPLE_RATE:
                raise InvalidRecording("That turn was too long. Try a shorter explanation.")
            pcm = wav.readframes(frames)
            if len(pcm) != frames * 2:
                raise wave.Error("Incomplete recording")
    except (EOFError, wave.Error) as error:
        raise InvalidRecording("Could not read the recording. Try again.") from error

    recognizer = KaldiRecognizer(model, SAMPLE_RATE)
    segments = []
    for offset in range(0, len(pcm), 8_000):
        if recognizer.AcceptWaveform(pcm[offset:offset + 8_000]):
            segments.append(json.loads(recognizer.Result())["text"])
    segments.append(json.loads(recognizer.FinalResult())["text"])

    transcript = " ".join(filter(None, segments))
    if not transcript:
        raise InvalidRecording("No speech was recognized. Try again.")
    return transcript


def synthesize(voice: TTS, reply: str) -> str:
    samples = voice.synth(reply)
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2")
    output = io.BytesIO()
    with wave.open(output, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(voice.sample_rate)
        wav.writeframes(pcm.tobytes())
    return b64encode(output.getvalue()).decode("ascii")
