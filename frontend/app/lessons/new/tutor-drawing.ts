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

export type DrawingAction = Path | Text | Formula;

export type BoardFrame = {
  revision: number;
  width: number;
  height: number;
  viewWidth: number;
  viewHeight: number;
};

export type TutorDrawing = {
  frame: BoardFrame;
  actions: (Path | Text | (Formula & { image: HTMLImageElement }))[];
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

export function paintDrawing(
  context: CanvasRenderingContext2D,
  { frame, actions }: TutorDrawing,
) {
  context.save();
  context.scale(frame.viewWidth / frame.width, frame.viewHeight / frame.height);
  context.lineJoin = "round";
  context.lineCap = "round";
  context.textBaseline = "top";

  for (const action of actions) {
    context.fillStyle = action.color;
    if (action.type === "path") {
      const [first, ...points] = action.points;
      context.beginPath();
      context.moveTo(...first);
      for (const point of points) context.lineTo(...point);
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
