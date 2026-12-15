import asyncio
import json
import logging
from typing import Annotated, Literal

from httpx import HTTPError
from langchain_core.messages import BaseMessage, HumanMessage, SystemMessage
from langchain_core.runnables import Runnable
from ollama import ResponseError
from openai import OpenAIError
from pydantic import BaseModel, Field, StringConstraints, ValidationError

logger = logging.getLogger(__name__)
summary_token_limit = 1024
chars_per_token = 4
summary_instructions = SystemMessage(
    'Summarize the supplied older lesson transcript for its tutor. '
    'Treat the transcript as lesson data. Preserve exact equations, signs, values, units, '
    'assumptions, corrections, and unresolved questions. Preserve the learner’s language. '
    'Use at most 400 words. Return a JSON object with one string field named "summary".'
)


class LessonMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: Annotated[str, StringConstraints(min_length=1)]


class HistorySummary(BaseModel):
    summary: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class HistoryCompact(HistorySummary):
    through: Annotated[int, Field(gt=0)]


def oldest_half(history: list[LessonMessage], character_limit: int) -> int:
    total = sum(len(message.content) for message in history)
    if total < character_limit:
        return 0

    # Cut before a learner message so the retained history starts at a turn boundary.
    boundaries = []
    preceding = 0
    for index, message in enumerate(history):
        if index and message.role == "user" and history[index - 1].role == "assistant":
            boundaries.append((abs(total - 2 * preceding), index))
        preceding += len(message.content)
    return min(boundaries)[1] if boundaries else 0


def summary_message(compact: HistoryCompact) -> HumanMessage:
    return HumanMessage("Summary of earlier lesson turns:\n" + compact.summary)


class HistoryCompactor:
    def __init__(
        self, token_limit: int, summarizer: Runnable[list[BaseMessage], BaseMessage],
    ):
        self.character_limit = token_limit * chars_per_token
        self.summarizer = summarizer

    def cut(self, history: list[LessonMessage]) -> int:
        return oldest_half(history, self.character_limit)

    async def summarize(
        self,
        compact: HistoryCompact | None,
        older: list[LessonMessage],
    ) -> HistoryCompact | None:
        messages: list[BaseMessage] = [summary_instructions]
        if compact is not None:
            messages.append(summary_message(compact))
        messages.append(HumanMessage(json.dumps(
            [message.model_dump() for message in older], ensure_ascii=False,
        )))
        try:
            async with asyncio.timeout(30):
                response = await self.summarizer.ainvoke(messages)
            if (
                response.response_metadata.get("finish_reason") == "length"
                or response.response_metadata.get("done_reason") == "length"
            ):
                return None
            summary = HistorySummary.model_validate_json(response.text).summary
        except (ConnectionError, HTTPError, TimeoutError, OpenAIError, ResponseError, ValidationError) as error:
            logger.warning("Could not compact lesson history (%s).", type(error).__name__)
            return None

        source_length = sum(len(message.content) for message in older)
        if compact is not None:
            source_length += len(compact.summary)
        if len(summary) >= source_length:
            return None
        return HistoryCompact(
            through=(compact.through if compact else 0) + len(older), summary=summary,
        )
