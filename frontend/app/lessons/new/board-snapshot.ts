export type LessonBoard = {
  canvas: HTMLCanvasElement | null;
  drawing: boolean;
  revision: number;
  reviewedRevision: number;
  lastStrokeAt: number;
  onChange?: () => void;
};

const maxEdge = 1280;
const maxBytes = 384 * 1024;

export async function captureBoard(canvas: HTMLCanvasElement) {
  if (!canvas.width || !canvas.height) return null;

  const scale = Math.min(1, maxEdge / Math.max(canvas.width, canvas.height));
  const image = document.createElement("canvas");
  image.width = Math.max(1, Math.round(canvas.width * scale));
  image.height = Math.max(1, Math.round(canvas.height * scale));
  const context = image.getContext("2d");
  if (!context) return null;

  context.fillStyle = "#fff";
  context.fillRect(0, 0, image.width, image.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(canvas, 0, 0, image.width, image.height);

  const blob = await new Promise<Blob | null>((resolve) =>
    image.toBlob(resolve, "image/png"),
  );
  if (!blob || blob.size > maxBytes) return null;

  return new Promise<string | null>((resolve) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
}
