import asyncio
import logging
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import FastAPI, WebSocket
from langchain_core.language_models import BaseChatModel
from langchain_ollama import ChatOllama
from langchain_openai import ChatOpenAI
from pydantic import StringConstraints, TypeAdapter, ValidationError

from speech import load_recognizer, load_voice
from voice_socket import voice_conversation

logger = logging.getLogger(__name__)


def openrouter_providers() -> list[str]:
    configured = os.environ.get("TUTOR_OPENROUTER_PROVIDERS", "").strip() or "[]"
    slug = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
    try:
        return TypeAdapter(list[slug]).validate_json(configured)
    except ValidationError:
        raise RuntimeError("TUTOR_OPENROUTER_PROVIDERS must be a JSON array of provider slugs.") from None


def chat_model() -> BaseChatModel:
    model = os.environ.get("TUTOR_MODEL", "qwen3:1.7b")
    base_url = os.environ.get("TUTOR_OPENAI_BASE_URL", "").strip()
    if not base_url:
        return ChatOllama(
            base_url=os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434"),
            model=model,
            reasoning=False,
            temperature=0,
            num_predict=140,
            client_kwargs={"timeout": 25},
        )

    providers = openrouter_providers()
    openrouter = urlsplit(base_url).hostname == "openrouter.ai"
    api_key = os.environ.get("TUTOR_OPENAI_API_KEY", "").strip()
    extra_body = {}
    max_tokens = 140
    if openrouter or providers:
        if not api_key:
            raise RuntimeError("Set TUTOR_OPENAI_API_KEY to use OpenRouter.")
        if model == "deepseek/deepseek-v4.1-flash-1017":
            providers = providers or ["together"]
            if providers not in (["together"], ["together", "makora"]):
                raise RuntimeError("For DeepSeek, use Together with Makora as the optional fallback.")
            extra_body["reasoning"] = {"effort": "low", "exclude": True}
            max_tokens = 512
        else:
            extra_body["reasoning"] = {"enabled": False}
    if openrouter:
        extra_body["plugins"] = [{"id": "context-compression", "enabled": False}]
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
        timeout=25,
        max_retries=0,
        use_responses_api=False,
        extra_body=extra_body or None,
    )


tutor = chat_model()


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.recognizer = load_recognizer(os.environ["VOSK_MODEL_PATH"])
    model_path = Path(os.environ.get("PHONON_MODEL_PATH", "/models/phonon"))
    app.state.voice = None
    app.state.voice_lock = asyncio.Lock()
    if (model_path / "config.json").is_file():
        try:
            app.state.voice = load_voice(model_path)
        except (OSError, RuntimeError, ValueError):
            logger.exception("Could not load the local Phonon voice.")
    yield


app = FastAPI(title="matematyka.ai Tutor", lifespan=lifespan)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.websocket("/voice")
async def voice(socket: WebSocket) -> None:
    await voice_conversation(socket, tutor)
