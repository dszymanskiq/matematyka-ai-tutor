import unittest
from unittest.mock import AsyncMock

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
    def test_selects_an_oldest_prefix_by_character_count_at_a_turn_boundary(self):
        history = lesson_history()
        total = sum(len(message.content) for message in history)
        self.assertEqual(oldest_half(history, total + 1), 0)
        self.assertEqual(oldest_half(history, total), 3)
        self.assertEqual(history[3].content, "  Is this the right next step?\n")

    def test_estimates_four_characters_per_token(self):
        history = [
            LessonMessage(role=role, content="a² + b² ")
            for role in ("user", "assistant", "user", "assistant")
        ]
        self.assertEqual(HistoryCompactor(9, AsyncMock()).cut(history), 0)
        self.assertEqual(HistoryCompactor(8, AsyncMock()).cut(history), 2)

    async def test_updates_previous_summary_with_only_the_selected_prefix(self):
        history = lesson_history()
        compact = HistoryCompact(through=10, summary="We started with fractions.")
        tutor = AsyncMock()
        tutor.ainvoke.return_value = AIMessage('{"summary":"We simplified a fraction."}')
        compactor = HistoryCompactor(20, tutor)
        result = await compactor.summarize(compact, history[:3])
        self.assertEqual(result, HistoryCompact(through=13, summary="We simplified a fraction."))
        messages = tutor.ainvoke.call_args.args[0]
        self.assertIn(compact.summary, messages[1].text)
        self.assertIn(history[2].content, messages[2].text)
        self.assertNotIn(history[3].content.strip(), messages[2].text)
