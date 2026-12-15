import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from langchain_core.messages import AIMessage

from history import HistoryCompact, HistoryCompactor, LessonMessage, oldest_half


def lesson_history() -> list[LessonMessage]:
    return [
        LessonMessage(role="assistant", content="Welcome to today's lesson."),
        LessonMessage(role="user", content="Help me simplify this fraction."),
        LessonMessage(role="assistant", content="Divide both terms by their greatest common divisor."),
        LessonMessage(role="user", content="  Is this the right next step?\n"),
        LessonMessage(role="assistant", content="Yes, the denominator is still positive."),
    ]


class HistoryTests(unittest.IsolatedAsyncioTestCase):
    def test_selects_an_oldest_prefix_by_tokens_and_keeps_complete_turns(self):
        history = lesson_history()
        tokens = [10, 25, 20, 7, 3]
        self.assertEqual(oldest_half(tokens, history, 66), 0)
        self.assertEqual(oldest_half(tokens, history, 65), 1)
        self.assertEqual(oldest_half([8, 8, 8, 16, 8], history, 48), 3)
        self.assertEqual(history[3].content, "  Is this the right next step?\n")

    async def test_updates_previous_summary_with_only_the_selected_prefix(self):
        history = lesson_history()
        compact = HistoryCompact(through=10, summary="We started with fractions.")
        tutor = AsyncMock()
        tutor.ainvoke.return_value = AIMessage('{"summary":"We simplified a fraction."}')
        with patch("history.Tokenizer.from_file") as load_tokenizer:
            load_tokenizer.return_value.encode.side_effect = (
                lambda text, **options: SimpleNamespace(ids=text.split())
            )
            compactor = HistoryCompactor(Path("tokenizer.json"), 20)
        result = await compactor.summarize(tutor, compact, history, cut=3)
        self.assertEqual(result, HistoryCompact(through=13, summary="We simplified a fraction."))
        messages = tutor.ainvoke.call_args.args[0]
        self.assertIn(compact.summary, messages[1].text)
        self.assertIn(history[2].content, messages[2].text)
        self.assertNotIn(history[3].content.strip(), messages[2].text)
