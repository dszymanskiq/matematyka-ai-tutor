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

function boardPoint(event: PointerEvent, bounds: DOMRect): Point {
  return {
    x: Math.max(0, Math.min(event.clientX - bounds.left, bounds.width)),
    y: Math.max(0, Math.min(event.clientY - bounds.top, bounds.height)),
  };
}

export default function Whiteboard() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const active = useRef<{ pointerId: number; stroke: Stroke } | null>(null);
  const [tool, setTool] = useState<Tool>("pen");
  const [strokeCount, setStrokeCount] = useState(0);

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

  function updateCursor(
    event: ReactPointerEvent<HTMLCanvasElement>,
    bounds: DOMRect,
  ) {
    const cursor = cursorRef.current;
    if (!cursor) return;

    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    const touching = event.pointerType === "touch";
    const erasing = active.current?.stroke.tool === "eraser";

    cursor.hidden =
      (touching && !erasing) ||
      x < 0 ||
      y < 0 ||
      x >= bounds.width ||
      y >= bounds.height;
    if (cursor.hidden) return;

    cursor.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    cursor.dataset.erasing = String(erasing);
    cursor.dataset.touch = String(touching);
  }

  function hideCursor() {
    const cursor = cursorRef.current;
    if (cursor) cursor.hidden = true;
  }

  function selectTool(nextTool: Tool) {
    if (!active.current) setTool(nextTool);
  }

  function startStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0 || active.current) return;

    const canvas = event.currentTarget;
    const context = canvas.getContext("2d");
    if (!context) return;

    const bounds = canvas.getBoundingClientRect();
    const point = boardPoint(event.nativeEvent, bounds);
    const stroke = { tool, points: [point] };
    canvas.setPointerCapture(event.pointerId);
    active.current = { pointerId: event.pointerId, stroke };
    updateCursor(event, bounds);
    paintStroke(context, tool, stroke.points);
  }

  function extendStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
    const current = active.current;
    if (current && current.pointerId !== event.pointerId) return;

    const canvas = event.currentTarget;
    const bounds = canvas.getBoundingClientRect();
    updateCursor(event, bounds);
    if (!current) return;

    const context = canvas.getContext("2d");
    if (!context) return;

    const samples = event.nativeEvent.getCoalescedEvents?.();
    const { points, tool } = current.stroke;

    for (const sample of samples?.length ? samples : [event.nativeEvent]) {
      const next = boardPoint(sample, bounds);
      const previous = points[points.length - 1];
      if (next.x === previous.x && next.y === previous.y) continue;

      paintStroke(context, tool, [previous, next]);
      points.push(next);
    }
  }

  function finishStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
    const current = active.current;
    if (!current || current.pointerId !== event.pointerId) return;

    if (event.type === "pointerup") extendStroke(event);
    strokes.current.push(current.stroke);
    active.current = null;
    setStrokeCount(strokes.current.length);

    if (event.type === "pointerup") {
      updateCursor(event, event.currentTarget.getBoundingClientRect());
    } else {
      hideCursor();
    }
  }

  function undo() {
    const canvas = canvasRef.current;
    if (!canvas || active.current) return;

    strokes.current.pop();
    redrawBoard(canvas, strokes.current);
    setStrokeCount(strokes.current.length);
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
            disabled={strokeCount === 0}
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
      <div className={styles.sheet}>
        <canvas
          ref={canvasRef}
          aria-label="Drawing area"
          onPointerDown={startStroke}
          onPointerEnter={extendStroke}
          onPointerLeave={hideCursor}
          onPointerMove={extendStroke}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          onLostPointerCapture={finishStroke}
        >
          Your browser does not support canvas drawing.
        </canvas>
        <div
          ref={cursorRef}
          className={styles.cursor}
          data-tool={tool}
          aria-hidden="true"
          hidden
        >
          {tool === "eraser" && (
            <span
              className={styles.eraserArea}
              style={{ width: ERASER_WIDTH, height: ERASER_WIDTH }}
            />
          )}
          <LessonIcon name={tool} />
        </div>
      </div>
    </section>
  );
}
