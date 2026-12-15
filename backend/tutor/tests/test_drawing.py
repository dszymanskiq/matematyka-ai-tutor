import json
import unittest

from pydantic import ValidationError

from drawing import parse_reply, streamed_say


class DrawingReplyTest(unittest.TestCase):
    def test_speech_can_stream_before_drawing_commands(self):
        say = 'Zapiszę "połowę". Następnie ją zaznaczę. 📐'
        response = json.dumps({
            "say": say,
            "actions": [{"type": "latex", "at": [20, 35], "value": r"\frac{1}{2}"}],
        })
        previous = ""
        for end in range(1, response.index('"actions"')):
            text, complete = streamed_say(response[:end])
            self.assertTrue(text.startswith(previous))
            self.assertTrue(say.startswith(text))
            if complete:
                self.assertEqual(text, say)
                break
            previous = text
        else:
            self.fail("Speech was still buffered when drawing commands began")

    def test_drawing_needs_the_current_board_size(self):
        reply = parse_reply(
            '{"say":"Here is the line.","actions":[{"type":"path","points":[[0,0],[90,30]]}]}'
        )
        self.assertEqual(len(reply.drawing_on((100, 50))), 1)
        self.assertEqual(reply.drawing_on((80, 50)), [])
        self.assertEqual(reply.drawing_on(None), [])

    def test_erase_commands_use_the_current_board_coordinates(self):
        actions = [
            {"type": "erase_path", "target": "learner", "points": [[20, 15], [40, 35]], "width": 12},
            {"type": "erase_area", "target": "both", "points": [[60, 10], [90, 40]]},
        ]
        reply = parse_reply(json.dumps({"say": "I'll erase those marks.", "actions": actions}))
        self.assertEqual([action.model_dump(mode="json") for action in reply.drawing_on((100, 50))], actions)
        self.assertEqual(reply.drawing_on((80, 50)), [])
        self.assertEqual(reply.drawing_on(None), [])

    def test_erase_commands_require_a_valid_region_and_layer(self):
        reply = parse_reply(
            '{"say":"I will erase that.","actions":[{"type":"erase_area","target":"both","points":[[20,10],[20,30]]}]}'
        )
        self.assertEqual(reply.drawing_on((100, 50)), [])
        with self.assertRaises(ValidationError):
            parse_reply(
                '{"say":"I will erase that.","actions":[{"type":"erase_path","target":"unknown","points":[[20,10]],"width":12}]}'
            )

    def test_incomplete_json_and_unknown_drawing_types_are_rejected(self):
        for response in (
            '{"say":"I will draw.","actions":[',
            '{"say":"I will draw.","actions":[{"type":"html","value":"<b>Text</b>"}]}',
        ):
            with self.assertRaises(ValidationError):
                parse_reply(response)
