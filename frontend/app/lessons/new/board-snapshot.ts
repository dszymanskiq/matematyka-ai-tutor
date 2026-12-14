import type { BoardFrame, TutorDrawing } from "./tutor-drawing";

export type BoardRevision = { revision: number; fingerprint: string };

export type LessonBoard = {
  canvas: HTMLCanvasElement | null;
  tutorCanvas: HTMLCanvasElement | null;
  tutorDrawings: TutorDrawing[];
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

export async function captureBoard(
  board: LessonBoard,
  previousFingerprint?: string,
): Promise<BoardImage | null> {
  const canvas = board.canvas;
  if (!canvas?.width || !canvas.height) return null;

  const scale = Math.min(1, maxEdge / Math.max(canvas.width, canvas.height));
  const image = document.createElement("canvas");
  image.width = Math.max(1, Math.round(canvas.width * scale));
  image.height = Math.max(1, Math.round(canvas.height * scale));
  const frame = {
    revision: board.revision,
    width: image.width,
    height: image.height,
    viewWidth: canvas.clientWidth,
    viewHeight: canvas.clientHeight,
  };
  const context = image.getContext("2d");
  if (!context) return null;

  context.fillStyle = "#fff";
  context.fillRect(0, 0, image.width, image.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(canvas, 0, 0, image.width, image.height);

  const rgba = context.getImageData(0, 0, image.width, image.height).data;
  const pixels = new Uint32Array(rgba.buffer);
  // Only learner ink can trigger an automatic board-only turn.
  const tutorCanvas = board.tutorDrawings.length && board.tutorCanvas;
  if (tutorCanvas)
    context.drawImage(tutorCanvas, 0, 0, image.width, image.height);
  let fingerprint = "";
  if (pixels.some((pixel) => pixel !== 0xffffffff)) {
    const digest = await crypto.subtle.digest("SHA-256", pixels);
    fingerprint = `${image.width}:${new Uint8Array(digest).join(",")}`;
  }
  if (
    fingerprint === previousFingerprint ||
    (previousFingerprint === undefined && !fingerprint && !tutorCanvas)
  )
    return { fingerprint, dataUrl: null, frame };

  const blob = await new Promise<Blob | null>((resolve) =>
    image.toBlob(resolve, "image/png"),
  );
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
