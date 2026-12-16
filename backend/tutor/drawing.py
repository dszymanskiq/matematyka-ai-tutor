import json
import re
from math import hypot
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StringConstraints, ValidationError

max_board_edge = 1280
max_drawing_actions = 24
max_spoken_chars = 2000
# A stroke can reach the whole board once its radius covers the board diagonal.
max_stroke_width = 2 * hypot(max_board_edge, max_board_edge)

BoardEdge = Annotated[int, Field(strict=True, gt=0, le=max_board_edge)]
BoardSize = tuple[BoardEdge, BoardEdge]
Coordinate = Annotated[float, Field(strict=True, ge=0, le=max_board_edge, allow_inf_nan=False)]
Point = tuple[Coordinate, Coordinate]
StrokeWidth = Annotated[float, Field(strict=True, gt=0, le=max_stroke_width, allow_inf_nan=False)]
FontSize = Annotated[float, Field(strict=True, gt=0, le=max_board_edge, allow_inf_nan=False)]
Color = Annotated[str, StringConstraints(pattern=r"^#[0-9a-fA-F]{6}$")]


class Path(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["path"]
    points: Annotated[list[Point], Field(min_length=2, max_length=256)]
    color: Color = "#235d46"
    width: StrokeWidth = 3
    closed: StrictBool = False
    fill: Color | None = None


class Label(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["text", "latex"]
    at: Point
    value: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    color: Color = "#235d46"
    size: FontSize = 24


class EraseArea(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["erase_area"]
    target: Literal["learner", "tutor", "both"]
    points: tuple[Point, Point]


class ErasePath(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: Literal["erase_path"]
    target: Literal["learner", "tutor", "both"]
    points: Annotated[list[Point], Field(min_length=2, max_length=256)]
    width: StrokeWidth


DrawingAction = Annotated[Path | Label | EraseArea | ErasePath, Field(discriminator="type")]


class TutorReply(BaseModel):
    say: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=max_spoken_chars)]
    actions: Annotated[list[DrawingAction], Field(max_length=max_drawing_actions)]

    def drawing_on(self, size: BoardSize | None) -> list[DrawingAction]:
        if size is None:
            return []
        width, height = size
        for action in self.actions:
            points = (action.at,) if isinstance(action, Label) else action.points
            if any(x > width or y > height for x, y in points):
                return []
        return self.actions


# Match only complete JSON string units, even if an escape spans two chunks.
say_prefix = re.compile(
    r'\s*(?:```(?:json)?\s*)?\{\s*"say"\s*:\s*'
    r'("(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*)("?)'
)
steps_prefix = re.compile(r'\s*(?:```(?:json)?\s*)?\{\s*"steps"\s*:\s*\[\s*')
steps_end = re.compile(r'\s*\]\s*\}\s*(?:```\s*)?')
step_decoder = json.JSONDecoder()


def streamed_step(response: str, offset: int) -> tuple[str, int | None]:
    if offset:
        remaining = response[offset:].lstrip()
        if not remaining.startswith(","):
            return "", None
        pending = remaining[1:].lstrip()
    else:
        opening = steps_prefix.match(response)
        if opening is None:
            return "", None
        pending = response[opening.end():]

    try:
        _, end = step_decoder.raw_decode(pending)
    except (ValueError, RecursionError):
        return pending, None
    return pending[:end], len(response) - len(pending) + end


def streamed_say(response: str) -> tuple[str, bool]:
    match = say_prefix.match(response)
    if not match:
        return "", False
    text = json.loads(match[1] + '"')
    # A Unicode escape may end the chunk halfway through a surrogate pair.
    if text and 0xD800 <= ord(text[-1]) <= 0xDBFF:
        text = text[:-1]
    return text, bool(match[2])


def parse_reply(response: str) -> TutorReply:
    response = response.strip()
    if response.startswith("```") and response.endswith("```"):
        response = response[3:-3].partition("\n")[2]
    return TutorReply.model_validate_json(response)


def recover_spoken_reply(response: str) -> TutorReply | None:
    say, complete = streamed_say(response)
    if not complete:
        return None
    try:
        return TutorReply(say=say, actions=[])
    except ValidationError:
        return None
