import asyncio
import logging
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import FastAPI, WebSocket
from langchain_ollama import ChatOllama
from langchain_openai import ChatOpenAI
from pydantic import StringConstraints, TypeAdapter, ValidationError
from starlette.concurrency import run_in_threadpool

from history import HistoryCompactor, summary_token_limit
from speech import ParakeetRecognizer, load_voice
from voice_socket import voice_conversation

logger = logging.getLogger(__name__)


def openrouter_providers() -> list[str]:
    configured = os.environ.get("TUTOR_OPENROUTER_PROVIDERS", "").strip() or "[]"
    slug = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
    try:
        return TypeAdapter(list[slug]).validate_json(configured)
    except ValidationError:
        raise RuntimeError("TUTOR_OPENROUTER_PROVIDERS must be a JSON array of provider slugs.") from None


def chat_model() -> ChatOpenAI | ChatOllama:
    provider = os.environ.get("TUTOR_PROVIDER", "").strip()
    base_url = os.environ.get("TUTOR_OPENAI_BASE_URL", "").strip()
    model = os.environ.get("TUTOR_MODEL", "").strip()
    reasoning_effort = os.environ.get("TUTOR_REASONING_EFFORT", "").strip() or None
    try:
        max_tokens = int(os.environ.get("TUTOR_MAX_TOKENS", "").strip() or "5000")
        if max_tokens < 1:
            raise ValueError
    except ValueError:
        raise RuntimeError("TUTOR_MAX_TOKENS must be a positive integer.") from None

    if not provider and base_url:
        raise RuntimeError("Set TUTOR_PROVIDER to 'openai' or 'ollama'.")

    if provider in ("", "ollama"):
        ollama_model = os.environ.get("OLLAMA_MODEL", "").strip()
        if not provider:
            ollama_model = ollama_model or model
        if not ollama_model:
            raise RuntimeError("Set OLLAMA_MODEL to the name of a model installed in Ollama.")
        reasoning = {"on": True, "none": False}.get(reasoning_effort, reasoning_effort or False)
        return ChatOllama(
            base_url=os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434"),
            model=ollama_model,
            reasoning=reasoning,
            temperature=0,
            num_predict=max_tokens,
            client_kwargs={"timeout": 25},
        )

    if provider != "openai":
        raise RuntimeError("TUTOR_PROVIDER must be 'openai' or 'ollama'.")
    if not base_url or not model:
        raise RuntimeError("Set TUTOR_OPENAI_BASE_URL and TUTOR_MODEL to use an OpenAI-compatible endpoint.")

    providers = openrouter_providers()
    openrouter = urlsplit(base_url).hostname == "openrouter.ai"
    uses_openrouter_options = openrouter or bool(providers)
    api_key = os.environ.get("TUTOR_OPENAI_API_KEY", "").strip()
    extra_body = {}
    if uses_openrouter_options:
        if not api_key:
            raise RuntimeError("Set TUTOR_OPENAI_API_KEY to use OpenRouter.")
        extra_body["reasoning"] = (
            {"effort": reasoning_effort, "exclude": True}
            if reasoning_effort and reasoning_effort != "none"
            else {"enabled": False}
        )
    if openrouter:
        extra_body["plugins"] = [{"id": "context-compression", "enabled": False}]
        extra_body["response_format"] = {"type": "json_object"}
    if providers:
        routing = {"only": providers, "allow_fallbacks": len(providers) > 1}
        if len(providers) > 1:
            routing["order"] = providers
        extra_body["provider"] = routing

    return ChatOpenAI(
        base_url=base_url,
        api_key=api_key or "unused",
        model=model,
        temperature=0,
        max_tokens=max_tokens,
        reasoning_effort=None if uses_openrouter_options else reasoning_effort,
        timeout=25,
        max_retries=0,
        use_responses_api=False,
        extra_body=extra_body or None,
    )


tutor = chat_model()


def history_compactor(model: ChatOpenAI | ChatOllama) -> HistoryCompactor | None:
    tokenizer_path = os.environ.get("TUTOR_TOKENIZER_PATH", "").strip()
    if not tokenizer_path:
        bundled = Path("/models/deepseek-v4.1-flash-1214-tokenizer.json")
        if (
            not isinstance(model, ChatOpenAI)
            or model.model_name != "deepseek/deepseek-v4.1-flash-1214"
            or not bundled.is_file()
        ):
            return None
        tokenizer_path = str(bundled)
    limit = int(os.environ.get("TUTOR_HISTORY_TOKEN_LIMIT", "").strip() or "4096")
    if limit < 1:
        raise RuntimeError("TUTOR_HISTORY_TOKEN_LIMIT must be a positive integer.")
    if isinstance(model, ChatOllama):
        options = {"num_predict": min(model.num_predict or summary_token_limit, summary_token_limit)}
    else:
        options = {"max_tokens": min(model.max_tokens or summary_token_limit, summary_token_limit)}
    return HistoryCompactor(Path(tokenizer_path), limit, model.model_copy(update=options))


compactor = history_compactor(tutor)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    recognizer = ParakeetRecognizer(os.environ["PARAKEET_MODEL_PATH"])
    app.state.recognizer = recognizer
    try:
        model_path = Path(os.environ.get("PHONON_MODEL_PATH", "/models/phonon"))
        app.state.voice = None
        app.state.voice_lock = asyncio.Lock()
        if (model_path / "config.json").is_file():
            try:
                app.state.voice = load_voice(model_path)
            except (OSError, RuntimeError, ValueError):
                logger.exception("Could not load the local Phonon voice.")
        yield
    finally:
        await run_in_threadpool(recognizer.close)


app = FastAPI(title="AI Tutor", lifespan=lifespan)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.websocket("/voice")
async def voice(socket: WebSocket) -> None:
    await voice_conversation(socket, tutor, compactor)
