"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  paintBoardEdits,
  prepareBoardLayer,
  type BoardSize,
  type BoardViewport,
  type LessonBoard,
} from "./board-snapshot";
import { paintStroke, type Point, type Stroke, type Tool } from "./drawing";
import LessonIcon from "./lesson-icon";
import styles from "./lesson.module.css";
import {
  useLessonProgress,
  type LessonProgress,
  type SavedLesson,
} from "./lesson-progress";
import { paintTutorDrawing, prepareDrawing } from "./tutor-drawing";
import VoiceTutor from "./voice-tutor";

function boardPoint(
  event: PointerEvent,
  bounds: DOMRect,
  width: number,
  viewport: BoardViewport,
): Point | null {
  const x = event.clientX - bounds.left;
  const y = event.clientY - bounds.top;
  if (x < 0 || y < 0 || x >= bounds.width || y >= bounds.height) return null;

  return {
    x: (x * width) / bounds.width,
    y: viewport.top + (y * viewport.height) / bounds.height,
  };
}

function legacyBoardSize(
  available: BoardSize,
  edits: LessonProgress["edits"] = [],
): BoardSize {
  let { width, height } = available;
  for (const edit of edits) {
    if ("tool" in edit) {
      for (const point of edit.points) {
        width = Math.max(width, point.x + 2);
        height = Math.max(height, point.y + 2);
      }
    } else {
      width = Math.max(width, edit.frame.viewWidth);
      height = Math.max(
        height,
        (edit.frame.viewTop ?? 0) + edit.frame.viewHeight,
      );
    }
  }
  return { width: Math.ceil(width), height: Math.ceil(height) };
}

export default function Whiteboard({ lesson }: { lesson: SavedLesson }) {
  const router = useRouter();
  const sheet = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const viewportLayer = useRef<HTMLDivElement>(null);
  const redraw = useRef<() => void>(undefined);
  const learnerCanvas = useRef<HTMLCanvasElement>(null);
  const tutorCanvas = useRef<HTMLCanvasElement>(null);
  const board = useRef<LessonBoard>({
    size: lesson.progress?.board_size ?? null,
    viewport: null,
    edits: [],
    drawing: false,
    revision: 0,
    reviewed: { revision: 0, fingerprint: "" },
    lastStrokeAt: 0,
  });
  const transcript = useRef({
    history: lesson.progress?.history.slice() ?? [],
    compact: lesson.progress?.compact,
  });
  const active = useRef<{
    pointerId: number;
    tool: Tool;
    stroke: Stroke | null;
    lastPoint: Point;
  } | null>(null);
  const [tool, setTool] = useState<Tool>("pen");
  const [cursorReady, setCursorReady] = useState(false);
  const savedEdits = lesson.progress?.edits;
  const [restoration, setRestoration] = useState<
    "loading" | "ready" | "failed"
  >(savedEdits?.length ? "loading" : "ready");
  const readProgress = useCallback(
    () => ({
      board_size: board.current.size ?? undefined,
      edits: board.current.edits.map((edit) =>
        "tool" in edit ? edit : edit.source,
      ),
      ...transcript.current,
    }),
    [],
  );
  const { changed, flush, status } = useLessonProgress(lesson, readProgress);

  useEffect(() => {
    const currentBoard = board.current;
    const container = sheet.current;
    const drawingSurface = surface.current;
    const layer = viewportLayer.current;
    const learnerContext = learnerCanvas.current?.getContext("2d");
    const tutorContext = tutorCanvas.current?.getContext("2d");
    if (
      !container ||
      !drawingSurface ||
      !layer ||
      !learnerContext ||
      !tutorContext
    )
      return;

    currentBoard.draw = (drawing) => {
      paintTutorDrawing(learnerContext, tutorContext, drawing);
      currentBoard.edits.push(drawing);
      changed();
    };

    const renderViewport = () => {
      const { clientWidth: width, clientHeight: height } = container;
      if (!width || !height) return;
      const size = (currentBoard.size ??= legacyBoardSize(
        { width, height },
        savedEdits,
      ));
      const scale = width / size.width;
      const viewHeight = height / scale;
      size.height = Math.max(size.height, Math.ceil(viewHeight));
      drawingSurface.style.height = `${size.height * scale}px`;
      layer.style.height = `${height}px`;
      const viewport = { top: container.scrollTop / scale, height: viewHeight };
      currentBoard.viewport = viewport;
      const ratio = window.devicePixelRatio || 1;
      const pixels = {
        width: Math.max(1, Math.round(width * ratio)),
        height: Math.max(1, Math.round(height * ratio)),
      };
      prepareBoardLayer(learnerContext, pixels, size.width, viewport);
      prepareBoardLayer(tutorContext, pixels, size.width, viewport);
      paintBoardEdits(learnerContext, tutorContext, currentBoard.edits);
    };

    const scroll = () => {
      if (active.current) active.current.stroke = null;
      renderViewport();
    };
    redraw.current = renderViewport;
    container.addEventListener("scroll", scroll, { passive: true });

    const observer = new ResizeObserver(renderViewport);
    observer.observe(container);
    renderViewport();
    let mounted = true;
    if (savedEdits?.length) {
      const restore = async () => {
        const saved = await Promise.all(
          savedEdits.map((edit) =>
            "tool" in edit ? edit : prepareDrawing(edit),
          ),
        );
        if (!mounted) return;
        currentBoard.edits = saved;
        renderViewport();
        setRestoration("ready");
      };

      void restore().catch(() => {
        if (!mounted) return;
        currentBoard.edits = [];
        renderViewport();
        setRestoration("failed");
      });
    }

    return () => {
      mounted = false;
      currentBoard.draw = undefined;
      redraw.current = undefined;
      container.removeEventListener("scroll", scroll);
      observer.disconnect();
    };
  }, [changed, savedEdits]);

  async function leaveLesson() {
    if ((await flush()) || window.confirm("Leave with unsaved changes?")) {
      router.push("/");
    }
  }

  function selectTool(nextTool: Tool) {
    if (!active.current) setTool(nextTool);
  }

  function startStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (restoration !== "ready" || event.button !== 0 || active.current) return;

    const canvas = event.currentTarget;
    const context = canvas.getContext("2d");
    const { size, viewport, edits } = board.current;
    if (!context || !size || !viewport) return;

    const point = boardPoint(
      event.nativeEvent,
      canvas.getBoundingClientRect(),
      size.width,
      viewport,
    );
    if (!point) return;

    if (event.pointerType !== "touch") setCursorReady(true);
    const stroke = { tool, points: [point] };
    canvas.setPointerCapture(event.pointerId);
    active.current = {
      pointerId: event.pointerId,
      tool,
      stroke,
      lastPoint: point,
    };
    edits.push(stroke);
    paintStroke(context, tool, stroke.points);
    board.current.drawing = true;
    board.current.onChange?.();
  }

  function extendStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (
      !cursorReady &&
      event.pointerType !== "touch" &&
      (event.movementX || event.movementY)
    ) {
      setCursorReady(true);
    }

    const current = active.current;
    if (!current || current.pointerId !== event.pointerId) return;

    const canvas = event.currentTarget;
    const context = canvas.getContext("2d");
    const { size, viewport, edits } = board.current;
    if (!context || !size || !viewport) return;

    const bounds = canvas.getBoundingClientRect();
    const samples = event.nativeEvent.getCoalescedEvents?.();
    const { tool } = current;

    for (const sample of samples?.length ? samples : [event.nativeEvent]) {
      const next = boardPoint(sample, bounds, size.width, viewport);
      if (!next) {
        current.stroke = null;
        continue;
      }

      current.lastPoint = next;
      const stroke = current.stroke;
      if (!stroke) {
        current.stroke = { tool, points: [next] };
        edits.push(current.stroke);
        paintStroke(context, tool, current.stroke.points);
        continue;
      }

      const previous = stroke.points[stroke.points.length - 1];
      if (next.x === previous.x && next.y === previous.y) continue;
      const segment = [previous, next];
      paintStroke(context, tool, segment);
      // Record the rest of the stroke after any tutor edit that arrived mid-stroke.
      if (edits.at(-1) === stroke) {
        stroke.points.push(next);
      } else {
        current.stroke = { tool, points: segment };
        edits.push(current.stroke);
      }
    }
  }

  function finishStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
    const current = active.current;
    if (!current || current.pointerId !== event.pointerId) return;

    if (event.type === "pointerup") extendStroke(event);
    active.current = null;
    const currentBoard = board.current;
    const { size, viewport } = currentBoard;
    const { lastPoint } = current;
    if (
      current.tool === "pen" &&
      size &&
      viewport &&
      lastPoint.y >= size.height - viewport.height / 4
    ) {
      size.height += Math.ceil(viewport.height);
      redraw.current?.();
    }
    currentBoard.drawing = false;
    currentBoard.revision += 1;
    currentBoard.lastStrokeAt = performance.now();
    currentBoard.onChange?.();
    changed();
  }

  return (
    <section className={styles.whiteboard} aria-label="Whiteboard">
      <header className={styles.toolbar}>
        <Link
          className={styles.back}
          href="/"
          aria-label="Back to home"
          title="Back to home"
          onNavigate={(event) => {
            event.preventDefault();
            void leaveLesson();
          }}
        >
          <LessonIcon name="back" />
        </Link>
        {restoration === "ready" && (
          <VoiceTutor
            board={board}
            transcript={transcript}
            onProgressChange={changed}
          >
            <div
              className={styles.tools}
              role="group"
              aria-label="Drawing tools"
            >
              <button
                type="button"
                aria-label="Pen"
                aria-pressed={tool === "pen"}
                title="Pen"
                onClick={() => selectTool("pen")}
              >
                <LessonIcon name="pen" />
              </button>
              <button
                type="button"
                aria-label="Eraser"
                aria-pressed={tool === "eraser"}
                title="Eraser"
                onClick={() => selectTool("eraser")}
              >
                <LessonIcon name="eraser" />
              </button>
            </div>
          </VoiceTutor>
        )}
      </header>
      <div
        ref={sheet}
        className={styles.sheet}
        data-tool={tool}
        data-cursor-ready={cursorReady || undefined}
      >
        <div ref={surface} className={styles.surface}>
          <div ref={viewportLayer} className={styles.viewport}>
            <canvas
              ref={learnerCanvas}
              aria-label="Drawing area"
              onPointerDown={startStroke}
              onPointerMove={extendStroke}
              onPointerUp={finishStroke}
              onPointerCancel={finishStroke}
              onLostPointerCapture={finishStroke}
            >
              Your browser does not support canvas drawing.
            </canvas>
            <canvas
              ref={tutorCanvas}
              className={styles.tutorCanvas}
              aria-hidden="true"
            />
          </div>
        </div>
      </div>
      <div
        className={styles.scrollControls}
        role="group"
        aria-label="Scroll whiteboard"
      >
        {(["up", "down"] as const).map((direction) => (
          <button
            key={direction}
            type="button"
            aria-label={`Scroll ${direction}`}
            onClick={() => {
              const area = sheet.current;
              area?.scrollBy(
                0,
                area.clientHeight * (direction === "up" ? -0.75 : 0.75),
              );
            }}
          >
            <LessonIcon name={direction} />
          </button>
        ))}
      </div>
      <footer className={styles.saveStatus} role="status">
        {restoration === "loading" && "Restoring the whiteboard…"}
        {restoration === "failed" &&
          "Could not restore the whiteboard. Reload to try again."}
        {restoration === "ready" && (
          <>
            {status === "saving" && "Saving lesson…"}
            {status === "saved" && "Lesson saved"}
            {status === "conflict" &&
              "This lesson was updated elsewhere. Reopen it to get the latest saved progress."}
            {status === "failed" && (
              <>
                Could not save lesson progress.
                <button type="button" onClick={() => void flush()}>
                  Retry save
                </button>
              </>
            )}
          </>
        )}
      </footer>
    </section>
  );
}
