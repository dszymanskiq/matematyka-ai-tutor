import type { BoardFrame, TutorDrawing } from "./tutor-drawing";

export type BoardRevision = { revision: number; fingerprint: string | null };
export type BoardSize = { width: number; height: number };
export type BoardViewport = { top: number; height: number };

export type LessonBoard = {
  canvas: HTMLCanvasElement | null;
  tutorCanvas: HTMLCanvasElement | null;
  size: BoardSize | null;
  viewport: BoardViewport | null;
  paint?: (
    learner: CanvasRenderingContext2D,
    tutor: CanvasRenderingContext2D,
  ) => void;
  draw?: (drawing: TutorDrawing) => void;
  drawing: boolean;
  revision: number;
  reviewed: BoardRevision;
  lastStrokeAt: number;
  onChange?: () => void;
};

const maxEdge = 1280;
const maxBytes = 384 * 1024;

export type BoardImage = {
  dataUrl: string | null;
  fingerprint: string;
  frame: BoardFrame;
};

export function snapshotRegion(
  boardHeight: number,
  { top, height }: BoardViewport,
): BoardViewport {
  if (boardHeight <= 4 * height) return { top: 0, height: boardHeight };
  const bottom = Math.min(boardHeight, top + 2 * height);
  // When there is less room below, use that space above the viewport.
  const start = Math.max(0, bottom - 4 * height);
  return { top: start, height: bottom - start };
}

export async function captureBoard(
  board: LessonBoard,
  previousFingerprint?: string | null,
): Promise<BoardImage | null> {
  const { size, viewport, paint } = board;
  if (!size || !viewport || !paint) return null;

  const region = snapshotRegion(size.height, viewport);
  const learner = document.createElement("canvas");
  const tutor = document.createElement("canvas");
  const learnerContext = learner.getContext("2d");
  const tutorContext = tutor.getContext("2d");
  if (!learnerContext || !tutorContext) return null;

  const scale = Math.min(1, maxEdge / Math.max(size.width, region.height));
  const frame = {
    revision: board.revision,
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(region.height * scale)),
    viewWidth: size.width,
    viewHeight: region.height,
    viewTop: region.top,
  };
  for (const context of [learnerContext, tutorContext]) {
    context.canvas.width = frame.width;
    context.canvas.height = frame.height;
    const scaleY = frame.height / region.height;
    context.setTransform(
      frame.width / size.width,
      0,
      0,
      scaleY,
      0,
      -region.top * scaleY,
    );
  }
  paint(learnerContext, tutorContext);

  // Only learner ink can trigger an automatic board-only turn.
  let fingerprint = "";
  const pixels = learnerContext.getImageData(
    0,
    0,
    frame.width,
    frame.height,
  ).data;
  if (new Uint32Array(pixels.buffer).some((pixel) => pixel !== 0)) {
    const digest = await crypto.subtle.digest("SHA-256", pixels);
    fingerprint = `${frame.viewTop}:${frame.width}:${new Uint8Array(digest).join(",")}`;
  }
  if (fingerprint === previousFingerprint)
    return { fingerprint, dataUrl: null, frame };

  learnerContext.resetTransform();
  learnerContext.drawImage(tutor, 0, 0);
  if (!fingerprint) {
    const combined = learnerContext.getImageData(
      0,
      0,
      frame.width,
      frame.height,
    );
    if (new Uint32Array(combined.data.buffer).every((pixel) => pixel === 0))
      return { fingerprint, dataUrl: null, frame };
  }
  learnerContext.globalCompositeOperation = "destination-over";
  learnerContext.fillStyle = "#fff";
  learnerContext.fillRect(0, 0, frame.width, frame.height);

  const png = (canvas: HTMLCanvasElement) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  let blob = await png(learner);
  if (blob && blob.size > maxBytes) {
    const smaller = document.createElement("canvas");
    const scale = Math.sqrt(maxBytes / blob.size) * 0.9;
    smaller.width = Math.max(1, Math.floor(frame.width * scale));
    smaller.height = Math.max(1, Math.floor(frame.height * scale));
    const context = smaller.getContext("2d");
    if (!context) return null;
    context.imageSmoothingQuality = "high";
    context.drawImage(learner, 0, 0, smaller.width, smaller.height);
    blob = await png(smaller);
    frame.width = smaller.width;
    frame.height = smaller.height;
  }
  if (!blob || blob.size > maxBytes) return null;

  return new Promise<BoardImage | null>((resolve) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(
        typeof reader.result === "string"
          ? { dataUrl: reader.result, fingerprint, frame }
          : null,
      );
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}
