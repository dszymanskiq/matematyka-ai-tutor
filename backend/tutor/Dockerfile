FROM python:3.13-slim

COPY --from=ghcr.io/astral-sh/uv:0.11.19 /uv /usr/local/bin/uv

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl libatomic1 unzip \
    && curl -fsSL https://alphacephei.com/vosk/models/vosk-model-small-pl-0.22.zip -o /tmp/vosk.zip \
    && unzip -q /tmp/vosk.zip -d /opt \
    && rm -rf /tmp/vosk.zip /var/lib/apt/lists/*

WORKDIR /app
ENV VOSK_MODEL_PATH=/opt/vosk-model-small-pl-0.22

COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev

COPY drawing.py main.py speech.py voice_socket.py ./
CMD [".venv/bin/uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
