type Position = [number, number];

type Path = {
  type: "path";
  points: Position[];
  color: string;
  width: number;
  closed: boolean;
  fill: string | null;
};

type Label = { at: Position; value: string; color: string; size: number };
type Text = Label & { type: "text" };
type Formula = Label & { type: "latex" };
type Layer = "learner" | "tutor";
type EraseTarget = Layer | "both";
type EraseAction =
  | { type: "erase_area"; target: EraseTarget; points: [Position, Position] }
  | {
      type: "erase_path";
      target: EraseTarget;
      points: Position[];
      width: number;
    };

export type DrawingAction = Path | Text | Formula | EraseAction;

export type BoardFrame = {
  revision: number;
  width: number;
  height: number;
  viewWidth: number;
  viewHeight: number;
};

export type TutorDrawing = {
  frame: BoardFrame;
  actions: (
    Path | Text | (Formula & { image: HTMLImageElement }) | EraseAction
  )[];
};

export async function prepareDrawing(
  frame: BoardFrame,
  actions: DrawingAction[],
): Promise<TutorDrawing> {
  return {
    frame,
    actions: await Promise.all(
      actions.map(async (action) => {
        if (action.type !== "latex") return action;
        const { renderLatex } = await import("./latex-image");
        const image = await renderLatex(
          action.value,
          action.size,
          action.color,
        );
        return { ...action, image };
      }),
    ),
  };
}

function tracePath(context: CanvasRenderingContext2D, points: Position[]) {
  const [first, ...rest] = points;
  context.beginPath();
  context.moveTo(...first);
  for (const point of rest) context.lineTo(...point);
}

function erase(context: CanvasRenderingContext2D, action: EraseAction) {
  if (action.type === "erase_area") {
    const [[left, top], [right, bottom]] = action.points;
    context.clearRect(left, top, right - left, bottom - top);
    return;
  }

  context.globalCompositeOperation = "destination-out";
  if (action.points.length === 1) {
    const [x, y] = action.points[0];
    context.beginPath();
    context.arc(x, y, action.width / 2, 0, Math.PI * 2);
    context.fillStyle = "#000";
    context.fill();
  } else {
    tracePath(context, action.points);
    context.strokeStyle = "#000";
    context.lineWidth = action.width;
    context.stroke();
  }
  context.globalCompositeOperation = "source-over";
}

export function paintDrawing(
  context: CanvasRenderingContext2D,
  { frame, actions }: TutorDrawing,
  layer: Layer,
) {
  context.save();
  context.scale(frame.viewWidth / frame.width, frame.viewHeight / frame.height);
  context.globalCompositeOperation = "source-over";
  context.lineJoin = "round";
  context.lineCap = "round";
  context.textBaseline = "top";

  for (const action of actions) {
    if (action.type === "erase_area" || action.type === "erase_path") {
      if (action.target === layer || action.target === "both")
        erase(context, action);
      continue;
    }
    if (layer === "learner") continue;

    context.fillStyle = action.color;
    if (action.type === "path") {
      tracePath(context, action.points);
      if (action.closed || action.fill) context.closePath();
      if (action.fill) {
        context.fillStyle = action.fill;
        context.fill();
      }
      context.strokeStyle = action.color;
      context.lineWidth = action.width;
      context.stroke();
    } else if (action.type === "latex") {
      context.drawImage(action.image, ...action.at);
    } else {
      const [x, y] = action.at;
      context.font = `${action.size}px system-ui, sans-serif`;
      action.value.split("\n").forEach((line, index) => {
        context.fillText(line, x, y + index * action.size * 1.2);
      });
    }
  }
  context.restore();
}
