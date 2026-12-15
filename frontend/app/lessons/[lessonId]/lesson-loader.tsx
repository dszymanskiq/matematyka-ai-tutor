"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import homeStyles from "../../home.module.css";
import styles from "./lesson.module.css";
import { pendingLessonSave, type SavedLesson } from "./lesson-progress";
import Whiteboard from "./whiteboard";

export default function LessonLoader({ lessonId }: { lessonId: string }) {
  const router = useRouter();
  const [lesson, setLesson] = useState<SavedLesson | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function loadLesson() {
      try {
        await pendingLessonSave(Number(lessonId));
        if (signal.aborted) return;

        const response = await fetch(`/api/lessons/${lessonId}`, {
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal,
        });
        if (signal.aborted) return;
        if (response.status === 401) {
          router.replace("/");
          return;
        }
        if (response.status === 404) {
          setError("This lesson is unavailable.");
          return;
        }
        if (!response.ok) throw new Error("Could not load the lesson");

        const saved: SavedLesson = await response.json();
        if (!signal.aborted) setLesson(saved);
      } catch {
        if (!signal.aborted) setError("Could not load the lesson.");
      }
    }

    void loadLesson();
    return () => controller.abort();
  }, [lessonId, router]);

  if (!lesson) {
    return (
      <main className={homeStyles.home}>
        <div className={`${homeStyles.content} ${homeStyles.card}`}>
          {error ? (
            <>
              <p className={homeStyles.error} role="alert">
                {error}
              </p>
              <Link className={homeStyles.primary} href="/">
                Back to home
              </Link>
            </>
          ) : (
            <p role="status">Loading lesson…</p>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className={styles.lesson}>
      <Whiteboard lesson={lesson} />
    </main>
  );
}
