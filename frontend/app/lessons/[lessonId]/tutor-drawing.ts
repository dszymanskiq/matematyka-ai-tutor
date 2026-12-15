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
type EraseTarget = "learner" | "tutor" | "both";
type EraseAction =
  | { type: "erase_area"; target: EraseTarget; points: [Position, Position] }
  | {
      type: "erase_path";
      target: EraseTarget;
      points: Position[];
      width: number;
    };

export type DrawingAction = Path | Text | Formula | EraseAction;

export function isEraseAction(action: DrawingAction): action is EraseAction {
  return action.type === "erase_area" || action.type === "erase_path";
}

export type BoardFrame = {
  revision: number;
  width: number;
  height: number;
  viewWidth: number;
  viewHeight: number;
  viewTop?: number;
};

export type Drawing = {
  frame: BoardFrame;
  actions: DrawingAction[];
};

export type TutorDrawing = {
  source: Drawing;
  actions: (
    Path | Text | (Formula & { image: HTMLImageElement }) | EraseAction
  )[];
};

export async function prepareDrawing(source: Drawing): Promise<TutorDrawing> {
  const preparedActions = await Promise.all(
    source.actions.map(async (action) => {
      if (action.type !== "latex") return action;

      const { renderLatex } = await import("./latex-image");
      const { value, size, color } = action;
      const image = await renderLatex(value, size, color);
      return { ...action, image };
    }),
  );
  return { source, actions: preparedActions };
}

function tracePath(context: CanvasRenderingContext2D, points: Position[]) {
  const [first, ...rest] = points;
  context.beginPath();
  context.moveTo(...first);
  for (const point of rest) context.lineTo(...point);
}

function erase(context: CanvasRenderingContext2D, action: EraseAction) {
  if (action.type === "erase_area") {
    const [[x, y], [oppositeX, oppositeY]] = action.points;
    context.clearRect(x, y, oppositeX - x, oppositeY - y);
    return;
  }

  context.globalCompositeOperation = "destination-out";
  tracePath(context, action.points);
  context.strokeStyle = "#000";
  context.lineWidth = action.width;
  context.stroke();
  context.globalCompositeOperation = "source-over";
}

export function paintTutorDrawing(
  learner: CanvasRenderingContext2D,
  tutor: CanvasRenderingContext2D,
  { source: { frame }, actions }: TutorDrawing,
) {
  const layers = [learner, tutor];
  for (const context of layers) {
    context.save();
    context.translate(0, frame.viewTop ?? 0);
    context.scale(
      frame.viewWidth / frame.width,
      frame.viewHeight / frame.height,
    );
    context.globalCompositeOperation = "source-over";
    context.lineJoin = "round";
    context.lineCap = "round";
  }
  tutor.textBaseline = "top";

  for (const action of actions) {
    if (isEraseAction(action)) {
      if (action.target === "learner" || action.target === "both")
        erase(learner, action);
      if (action.target === "tutor" || action.target === "both")
        erase(tutor, action);
      continue;
    }

    if (action.type === "path") {
      tracePath(tutor, action.points);
      if (action.closed || action.fill) tutor.closePath();
      if (action.fill) {
        tutor.fillStyle = action.fill;
        tutor.fill();
      }
      tutor.strokeStyle = action.color;
      tutor.lineWidth = action.width;
      tutor.stroke();
    } else if (action.type === "latex") {
      tutor.drawImage(action.image, ...action.at);
    } else {
      const [x, y] = action.at;
      tutor.fillStyle = action.color;
      tutor.font = `${action.size}px system-ui, sans-serif`;
      action.value.split("\n").forEach((line, index) => {
        tutor.fillText(line, x, y + index * action.size * 1.2);
      });
    }
  }
  for (const context of layers) context.restore();
}
