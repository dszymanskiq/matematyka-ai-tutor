import { paintStroke, type Stroke } from "./drawing";
import {
  paintTutorDrawing,
  type BoardFrame,
  type TutorDrawing,
} from "./tutor-drawing";

export type BoardRevision = { revision: number; fingerprint: string | null };
export type BoardSize = { width: number; height: number };
export type BoardViewport = { top: number; height: number };

export type LessonBoard = {
  size: BoardSize | null;
  viewport: BoardViewport | null;
  edits: (Stroke | TutorDrawing)[];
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
  visibleRows: [number, number];
};

function snapshotRegion(
  boardHeight: number,
  { top, height }: BoardViewport,
): BoardViewport {
  if (boardHeight <= 4 * height) return { top: 0, height: boardHeight };
  const bottom = Math.min(boardHeight, top + 2 * height);
  // When there is less room below, use that space above the viewport.
  const start = Math.max(0, bottom - 4 * height);
  return { top: start, height: bottom - start };
}

export function prepareBoardLayer(
  context: CanvasRenderingContext2D,
  pixels: BoardSize,
  boardWidth: number,
  { top, height }: BoardViewport,
) {
  const { canvas } = context;
  if (canvas.width !== pixels.width || canvas.height !== pixels.height) {
    canvas.width = pixels.width;
    canvas.height = pixels.height;
  } else {
    context.resetTransform();
    context.clearRect(0, 0, pixels.width, pixels.height);
  }

  const scaleY = pixels.height / height;
  context.setTransform(
    pixels.width / boardWidth,
    0,
    0,
    scaleY,
    0,
    -top * scaleY,
  );
}

export function paintBoardEdits(
  learner: CanvasRenderingContext2D,
  tutor: CanvasRenderingContext2D,
  edits: LessonBoard["edits"],
) {
  for (const edit of edits) {
    if ("tool" in edit) paintStroke(learner, edit.tool, edit.points);
    else paintTutorDrawing(learner, tutor, edit);
  }
}

function pixelsOf(context: CanvasRenderingContext2D) {
  const { width, height } = context.canvas;
  return new Uint32Array(context.getImageData(0, 0, width, height).data.buffer);
}

function png(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

export async function captureBoard(
  board: LessonBoard,
  previousFingerprint?: string | null,
): Promise<BoardImage | null> {
  const { size, viewport } = board;
  if (!size || !viewport) return null;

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
  prepareBoardLayer(learnerContext, frame, size.width, region);
  prepareBoardLayer(tutorContext, frame, size.width, region);
  paintBoardEdits(learnerContext, tutorContext, board.edits);

  // Only learner ink can trigger an automatic board-only turn.
  let fingerprint = "";
  const pixels = pixelsOf(learnerContext);
  if (pixels.some((pixel) => pixel !== 0)) {
    const digest = new Uint8Array(
      await crypto.subtle.digest("SHA-256", pixels),
    );
    fingerprint = `${frame.viewTop}:${frame.width}:${digest.join(",")}`;
  }
  const snapshot = (dataUrl: string | null): BoardImage => {
    const scaleY = frame.height / region.height;
    const top = Math.floor((viewport.top - region.top) * scaleY);
    const bottom = Math.ceil(
      (viewport.top + viewport.height - region.top) * scaleY,
    );
    return {
      dataUrl,
      fingerprint,
      frame,
      visibleRows: [Math.max(0, top), Math.min(frame.height, bottom)],
    };
  };

  if (
    fingerprint === previousFingerprint ||
    (previousFingerprint === undefined &&
      !fingerprint &&
      pixelsOf(tutorContext).every((pixel) => pixel === 0))
  ) {
    return snapshot(null);
  }

  learnerContext.resetTransform();
  learnerContext.drawImage(tutor, 0, 0);
  learnerContext.globalCompositeOperation = "destination-over";
  learnerContext.fillStyle = "#fff";
  learnerContext.fillRect(0, 0, frame.width, frame.height);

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
        typeof reader.result === "string" ? snapshot(reader.result) : null,
      );
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}
