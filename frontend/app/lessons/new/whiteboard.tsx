"use client";

import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ERASER_WIDTH,
  paintStroke,
  redrawBoard,
  type Point,
  type Stroke,
  type Tool,
} from "./drawing";
import LessonIcon from "./lesson-icon";
import styles from "./lesson.module.css";

function boardPoint(event: PointerEvent, bounds: DOMRect): Point | null {
  const x = event.clientX - bounds.left;
  const y = event.clientY - bounds.top;
  if (x < 0 || y < 0 || x >= bounds.width || y >= bounds.height) return null;

  return { x, y };
}

export default function Whiteboard() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const eraserAreaRef = useRef<HTMLDivElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const active = useRef<{
    pointerId: number;
    stroke: Stroke;
    path: Point[] | null;
  } | null>(null);
  const [tool, setTool] = useState<Tool>("pen");
  const [canUndo, setCanUndo] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      const bounds = canvas.getBoundingClientRect();
      canvas.width = Math.round(bounds.width * ratio);
      canvas.height = Math.round(bounds.height * ratio);
      canvas.getContext("2d")?.setTransform(ratio, 0, 0, ratio, 0, 0);

      const current = active.current?.stroke;
      redrawBoard(
        canvas,
        current ? [...strokes.current, current] : strokes.current,
      );
    };

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    return () => observer.disconnect();
  }, []);

  function updateEraserArea(point: Point | null) {
    const area = eraserAreaRef.current;
    if (!area) return;

    area.hidden = point === null;
    if (point) {
      area.style.transform = `translate3d(${point.x}px, ${point.y}px, 0) translate(-50%, -50%)`;
    }
  }

  function selectTool(nextTool: Tool) {
    if (!active.current) setTool(nextTool);
  }

  function startStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0 || active.current) return;

    const canvas = event.currentTarget;
    const context = canvas.getContext("2d");
    if (!context) return;

    const point = boardPoint(event.nativeEvent, canvas.getBoundingClientRect());
    if (!point) return;

    const path = [point];
    canvas.setPointerCapture(event.pointerId);
    active.current = {
      pointerId: event.pointerId,
      stroke: { tool, paths: [path] },
      path,
    };
    if (tool === "eraser") updateEraserArea(point);
    paintStroke(context, tool, path);
  }

  function extendStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
    const current = active.current;
    if (!current || current.pointerId !== event.pointerId) return;

    const canvas = event.currentTarget;
    const context = canvas.getContext("2d");
    if (!context) return;

    const bounds = canvas.getBoundingClientRect();
    const samples = event.nativeEvent.getCoalescedEvents?.();
    const { tool, paths } = current.stroke;
    if (tool === "eraser")
      updateEraserArea(boardPoint(event.nativeEvent, bounds));

    for (const sample of samples?.length ? samples : [event.nativeEvent]) {
      const next = boardPoint(sample, bounds);
      if (!next) {
        current.path = null;
        continue;
      }

      const path = current.path;
      if (!path) {
        current.path = [next];
        paths.push(current.path);
        paintStroke(context, tool, current.path);
        continue;
      }

      const previous = path[path.length - 1];
      if (next.x === previous.x && next.y === previous.y) continue;
      paintStroke(context, tool, [previous, next]);
      path.push(next);
    }
  }

  function finishStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
    const current = active.current;
    if (!current || current.pointerId !== event.pointerId) return;

    if (event.type === "pointerup") extendStroke(event);
    strokes.current.push(current.stroke);
    active.current = null;
    setCanUndo(true);
    updateEraserArea(null);
  }

  function undo() {
    const canvas = canvasRef.current;
    if (!canvas || active.current) return;

    strokes.current.pop();
    redrawBoard(canvas, strokes.current);
    setCanUndo(strokes.current.length > 0);
  }

  return (
    <section className={styles.whiteboard} aria-label="Whiteboard">
      <header className={styles.toolbar}>
        <h1>AI Tutor</h1>
        <div className={styles.tools} role="group" aria-label="Drawing tools">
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
          <button
            type="button"
            aria-label="Undo"
            title="Undo"
            disabled={!canUndo}
            onClick={undo}
          >
            <LessonIcon name="undo" />
          </button>
        </div>
        <Link
          className={styles.back}
          href="/"
          aria-label="Back to home"
          title="Back to home"
        >
          <LessonIcon name="back" />
          <span>Back to home</span>
        </Link>
      </header>
      <div className={styles.sheet} data-tool={tool}>
        <canvas
          ref={canvasRef}
          aria-label="Drawing area"
          onPointerDown={startStroke}
          onPointerMove={extendStroke}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          onLostPointerCapture={finishStroke}
        >
          Your browser does not support canvas drawing.
        </canvas>
        <div
          ref={eraserAreaRef}
          className={styles.eraserArea}
          style={{ width: ERASER_WIDTH, height: ERASER_WIDTH }}
          aria-hidden="true"
          hidden
        />
      </div>
    </section>
  );
}
