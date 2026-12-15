FROM python:3.13-slim

COPY --from=ghcr.io/astral-sh/uv:0.11.19 /uv /usr/local/bin/uv

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates libatomic1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV PARAKEET_MODEL_PATH=/models/parakeet-tdt-0.6b-v3-q4_k.gguf

COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev

ADD --checksum=sha256:addef407ab841eef45739e78920fd8c00e63f78eaa823c490e600e0ab58080a1 \
    https://huggingface.co/cstr/parakeet-tdt-0.6b-v3-GGUF/resolve/dff69b0e675921ffd5a6133f5fbe2aac690d3ec3/parakeet-tdt-0.6b-v3-q4_k.gguf \
    ${PARAKEET_MODEL_PATH}

ADD --checksum=sha256:c90dfa01249db1be4245780a052ede752e1361c612ac6d08e2bdada7d599476b \
    https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1214/resolve/1589ebaad349c28fa53ee02584ff0b48c1728522/tokenizer.json \
    /models/deepseek-v4.1-flash-1214-tokenizer.json

COPY drawing.py history.py main.py speech.py voice_socket.py ./
CMD [".venv/bin/uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
