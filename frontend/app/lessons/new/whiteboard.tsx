"use client";

import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { paintStroke, type Point, type Tool } from "./drawing";
import LessonIcon from "./lesson-icon";
import styles from "./lesson.module.css";

type Stroke = { tool: Tool; points: Point[] };

function boardPoint(event: PointerEvent, bounds: DOMRect): Point | null {
  const x = event.clientX - bounds.left;
  const y = event.clientY - bounds.top;
  if (x < 0 || y < 0 || x >= bounds.width || y >= bounds.height) return null;

  return { x, y };
}

export default function Whiteboard({ children }: { children: ReactNode }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const active = useRef<{
    pointerId: number;
    tool: Tool;
    points: Point[] | null;
  } | null>(null);
  const [tool, setTool] = useState<Tool>("pen");

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      const bounds = canvas.getBoundingClientRect();
      canvas.width = Math.round(bounds.width * ratio);
      canvas.height = Math.round(bounds.height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);

      for (const stroke of strokes.current) {
        paintStroke(context, stroke.tool, stroke.points);
      }
    };

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    return () => observer.disconnect();
  }, []);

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

    const points = [point];
    canvas.setPointerCapture(event.pointerId);
    active.current = { pointerId: event.pointerId, tool, points };
    strokes.current.push({ tool, points });
    paintStroke(context, tool, points);
  }

  function extendStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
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
        current.points = null;
        continue;
      }

      const points = current.points;
      if (!points) {
        current.points = [next];
        strokes.current.push({ tool, points: current.points });
        paintStroke(context, tool, current.points);
        continue;
      }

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
    active.current = null;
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
      <div className={styles.workspace}>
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
        </div>
        {children}
      </div>
    </section>
  );
}
