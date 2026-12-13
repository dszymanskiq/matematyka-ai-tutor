import io
import json
import subprocess
import wave
from base64 import b64encode
from pathlib import Path

import numpy as np
from ptts import TTS, set_num_threads
from vosk import KaldiRecognizer, Model, SetLogLevel

SAMPLE_RATE = 16_000
MAX_RECORDING_SECONDS = 25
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
        pcm = subprocess.run(
            [
                "ffmpeg", "-nostdin", "-loglevel", "error",
                "-protocol_whitelist", "pipe",
                "-format_whitelist", "matroska,webm,ogg,mov,mp4,m4a,3gp,3g2,mj2,wav",
                "-i", "pipe:0", "-map", "0:a:0", "-t", str(MAX_RECORDING_SECONDS),
                "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "s16le", "pipe:1",
            ],
            input=recording,
            capture_output=True,
            check=True,
            timeout=5,
        ).stdout
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as error:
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
