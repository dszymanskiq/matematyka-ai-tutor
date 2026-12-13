export type Tool = "pen" | "eraser";
export type Point = { x: number; y: number };
export type Stroke = { tool: Tool; paths: Point[][] };

export const ERASER_WIDTH = 22;

export function paintStroke(
  context: CanvasRenderingContext2D,
  tool: Tool,
  points: readonly Point[],
) {
  const first = points[0];
  if (!first) return;

  const width = tool === "eraser" ? ERASER_WIDTH : 3;
  context.globalCompositeOperation =
    tool === "eraser" ? "destination-out" : "source-over";
  context.strokeStyle = "#203c31";
  context.fillStyle = "#203c31";
  context.lineWidth = width;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.beginPath();

  if (points.length === 1) {
    context.arc(first.x, first.y, width / 2, 0, Math.PI * 2);
    context.fill();
    return;
  }

  context.moveTo(first.x, first.y);
  for (let index = 1; index < points.length; index += 1) {
    context.lineTo(points[index].x, points[index].y);
  }
  context.stroke();
}

export function redrawBoard(
  canvas: HTMLCanvasElement,
  strokes: readonly Stroke[],
) {
  const context = canvas.getContext("2d");
  if (!context) return;

  context.save();
  context.resetTransform();
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.restore();

  for (const stroke of strokes) {
    for (const path of stroke.paths) {
      paintStroke(context, stroke.tool, path);
    }
  }
}
