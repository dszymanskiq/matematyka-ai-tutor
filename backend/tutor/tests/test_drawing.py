import json
import unittest

from pydantic import TypeAdapter, ValidationError

from drawing import BoardSize, TutorReply, parse_reply, recover_spoken_reply, streamed_say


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
            {"type": "erase_area", "target": "both", "points": [[90, 40], [60, 10]]},
        ]
        reply = parse_reply(json.dumps({"say": "I'll erase those marks.", "actions": actions}))
        self.assertEqual([action.model_dump(mode="json") for action in reply.drawing_on((100, 50))], actions)
        self.assertEqual(reply.drawing_on((80, 50)), [])
        self.assertEqual(reply.drawing_on(None), [])

    def test_erase_path_requires_two_points_and_a_known_layer(self):
        for action in (
            {"type": "erase_path", "target": "learner", "points": [[20, 10]], "width": 12},
            {"type": "erase_path", "target": "unknown", "points": [[20, 10], [30, 40]], "width": 12},
        ):
            with self.assertRaises(ValidationError):
                parse_reply(json.dumps({"say": "I will erase that.", "actions": [action]}))

    def test_board_scale_strokes_and_labels_are_accepted(self):
        actions = [
            {"type": "erase_path", "target": "learner", "points": [[0, 0], [100, 50]], "width": 1800},
            {"type": "path", "points": [[10, 10], [50, 20]], "width": 220},
            {"type": "path", "points": [[10, 10], [50, 20]], "width": 0.25},
            {"type": "text", "at": [20, 50], "value": "Label", "size": 200},
        ]
        reply = parse_reply(json.dumps({"say": "Here it is.", "actions": actions}))
        self.assertEqual(len(reply.drawing_on((1280, 900))), len(actions))
        self.assertEqual(reply.actions[0].model_dump()["width"], 1800)

    def test_stroke_width_must_be_a_positive_bounded_number(self):
        for width in (0, -1, "160", True, float("nan"), float("inf"), 5000):
            with self.subTest(width=width), self.assertRaises(ValidationError):
                action = {"type": "erase_path", "target": "tutor", "points": [[20, 10], [30, 40]], "width": width}
                parse_reply(json.dumps({"say": "I will erase that.", "actions": [action]}))

    def test_board_dimensions_and_drawing_fields_are_strict(self):
        board_size = TypeAdapter(BoardSize)
        self.assertEqual(board_size.validate_json("[1280,900]"), (1280, 900))
        for size in ("[1281,900]", "[0,900]", '["1280",900]', "[1280,true]", "[1280,1.5]"):
            with self.subTest(size=size), self.assertRaises(ValidationError):
                board_size.validate_json(size)

        for action in (
            {"type": "path", "points": [[True, 20], [30, 40]]},
            {"type": "path", "points": [[10, 20], ["30", 40]]},
            {"type": "path", "points": [[10, 20], [30, 40]], "closed": "false"},
            {"type": "latex", "at": [20, 50], "value": "x", "size": "200"},
            {"type": "text", "at": [20, 50], "value": "Label", "size": 1281},
        ):
            with self.subTest(action=action), self.assertRaises(ValidationError):
                parse_reply(json.dumps({"say": "Here it is.", "actions": [action]}))

    def test_incomplete_json_and_unknown_drawing_types_are_rejected(self):
        for response in (
            '{"say":"I will draw.","actions":[',
            '{"say":"I will draw.","actions":[{"type":"html","value":"<b>Text</b>"}]}',
        ):
            with self.assertRaises(ValidationError):
                parse_reply(response)

    def test_only_complete_valid_speech_can_be_recovered(self):
        self.assertEqual(
            recover_spoken_reply('{"say":" Here is the line. ","actions":['),
            TutorReply(say="Here is the line.", actions=[]),
        )
        for response in (
            '{"say":"Here is the',
            '{"say":"   ","actions":[',
            '{"say":' + json.dumps("x" * 2001) + ',"actions":[',
        ):
            self.assertIsNone(recover_spoken_reply(response))
