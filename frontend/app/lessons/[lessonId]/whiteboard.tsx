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
import type { LessonBoard } from "./board-snapshot";
import { paintStroke, type Point, type Stroke, type Tool } from "./drawing";
import LessonIcon from "./lesson-icon";
import styles from "./lesson.module.css";
import { useLessonProgress, type SavedLesson } from "./lesson-progress";
import {
  paintTutorDrawing,
  prepareDrawing,
  type TutorDrawing,
} from "./tutor-drawing";
import VoiceTutor from "./voice-tutor";

function boardPoint(event: PointerEvent, bounds: DOMRect): Point | null {
  const x = event.clientX - bounds.left;
  const y = event.clientY - bounds.top;
  if (x < 0 || y < 0 || x >= bounds.width || y >= bounds.height) return null;

  return { x, y };
}

export default function Whiteboard({ lesson }: { lesson: SavedLesson }) {
  const router = useRouter();
  const board = useRef<LessonBoard>({
    canvas: null,
    tutorCanvas: null,
    drawing: false,
    revision: 0,
    reviewed: { revision: 0, fingerprint: "" },
    lastStrokeAt: 0,
  });
  const edits = useRef<(Stroke | TutorDrawing)[]>([]);
  const history = useRef(lesson.progress?.history.slice() ?? []);
  const active = useRef<{
    pointerId: number;
    tool: Tool;
    stroke: Stroke | null;
  } | null>(null);
  const [tool, setTool] = useState<Tool>("pen");
  const [cursorReady, setCursorReady] = useState(false);
  const savedEdits = lesson.progress?.edits;
  const [restoration, setRestoration] = useState<
    "loading" | "ready" | "failed"
  >(savedEdits?.length ? "loading" : "ready");
  const readProgress = useCallback(
    () => ({
      edits: edits.current.map((edit) => ("tool" in edit ? edit : edit.source)),
      history: history.current,
    }),
    [],
  );
  const { changed, flush, status } = useLessonProgress(lesson, readProgress);

  const setCanvas = useCallback((canvas: HTMLCanvasElement | null) => {
    board.current.canvas = canvas;
  }, []);
  const setTutorCanvas = useCallback((canvas: HTMLCanvasElement | null) => {
    board.current.tutorCanvas = canvas;
  }, []);

  useEffect(() => {
    const currentBoard = board.current;
    const { canvas, tutorCanvas } = currentBoard;
    if (!canvas || !tutorCanvas) return;
    const learnerContext = canvas.getContext("2d");
    const tutorContext = tutorCanvas.getContext("2d");
    if (!learnerContext || !tutorContext) return;

    const paintEdit = (edit: Stroke | TutorDrawing) => {
      if ("tool" in edit) {
        paintStroke(learnerContext, edit.tool, edit.points);
      } else {
        paintTutorDrawing(learnerContext, tutorContext, edit);
      }
    };
    currentBoard.draw = (drawing) => {
      paintEdit(drawing);
      edits.current.push(drawing);
      changed();
    };

    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      const bounds = canvas.getBoundingClientRect();
      canvas.width = Math.round(bounds.width * ratio);
      canvas.height = Math.round(bounds.height * ratio);
      learnerContext.setTransform(ratio, 0, 0, ratio, 0, 0);
      tutorCanvas.width = canvas.width;
      tutorCanvas.height = canvas.height;
      tutorContext.setTransform(ratio, 0, 0, ratio, 0, 0);

      for (const edit of edits.current) paintEdit(edit);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    let mounted = true;
    if (savedEdits?.length) {
      const restore = async () => {
        const saved = await Promise.all(
          savedEdits.map((edit) =>
            "tool" in edit ? edit : prepareDrawing(edit),
          ),
        );
        if (!mounted) return;
        edits.current = saved;
        resize();
        setRestoration("ready");
      };

      void restore().catch(() => {
        if (!mounted) return;
        edits.current = [];
        resize();
        setRestoration("failed");
      });
    }

    return () => {
      mounted = false;
      currentBoard.draw = undefined;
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
    if (!context) return;

    const point = boardPoint(event.nativeEvent, canvas.getBoundingClientRect());
    if (!point) return;

    if (event.pointerType !== "touch") setCursorReady(true);
    const stroke = { tool, points: [point] };
    canvas.setPointerCapture(event.pointerId);
    active.current = { pointerId: event.pointerId, tool, stroke };
    edits.current.push(stroke);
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
    if (!context) return;

    const bounds = canvas.getBoundingClientRect();
    const samples = event.nativeEvent.getCoalescedEvents?.();
    const { tool } = current;

    for (const sample of samples?.length ? samples : [event.nativeEvent]) {
      const next = boardPoint(sample, bounds);
      if (!next) {
        current.stroke = null;
        continue;
      }

      const stroke = current.stroke;
      if (!stroke) {
        current.stroke = { tool, points: [next] };
        edits.current.push(current.stroke);
        paintStroke(context, tool, current.stroke.points);
        continue;
      }

      const previous = stroke.points[stroke.points.length - 1];
      if (next.x === previous.x && next.y === previous.y) continue;
      const segment = [previous, next];
      paintStroke(context, tool, segment);
      // Record the rest of the stroke after any tutor edit that arrived mid-stroke.
      if (edits.current.at(-1) === stroke) {
        stroke.points.push(next);
      } else {
        current.stroke = { tool, points: segment };
        edits.current.push(current.stroke);
      }
    }
  }

  function finishStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
    const current = active.current;
    if (!current || current.pointerId !== event.pointerId) return;

    if (event.type === "pointerup") extendStroke(event);
    active.current = null;
    const currentBoard = board.current;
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
            history={history}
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
        className={styles.sheet}
        data-tool={tool}
        data-cursor-ready={cursorReady || undefined}
      >
        <canvas
          ref={setCanvas}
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
          ref={setTutorCanvas}
          className={styles.tutorCanvas}
          aria-hidden="true"
        />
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
