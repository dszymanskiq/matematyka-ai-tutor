"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { sendWithCsrf } from "../../csrf-token";
import type { BoardSize } from "./board-snapshot";
import type { Stroke } from "./drawing";
import type { Drawing } from "./tutor-drawing";
import type { LessonMessage } from "./voice-conversation";

export type LessonProgress = {
  board_size?: BoardSize;
  edits: (Stroke | Drawing)[];
  history: LessonMessage[];
};

export type SavedLesson = {
  id: number;
  version: number;
  progress: LessonProgress | null;
};

type SaveStatus = "saved" | "saving" | "failed" | "conflict";
type PendingSave = {
  revision: number;
  body: string;
};

const pendingSaves = new Map<number, Promise<boolean>>();

export function pendingLessonSave(id: number) {
  return pendingSaves.get(id);
}

export function useLessonProgress(
  lesson: SavedLesson,
  readProgress: () => LessonProgress,
) {
  const { id } = lesson;
  const [status, setStatus] = useState<SaveStatus>("saved");
  const state = useRef({
    version: lesson.version,
    revision: 0,
    savedRevision: 0,
    timer: undefined as number | undefined,
    pending: null as PendingSave | null,
    conflict: false,
  });

  const flush = useCallback(() => {
    const progress = state.current;
    window.clearTimeout(progress.timer);
    const active = pendingLessonSave(id);
    if (active) return active;
    if (progress.conflict) return Promise.resolve(false);
    if (progress.revision === progress.savedRevision)
      return Promise.resolve(true);

    setStatus("saving");
    async function save() {
      while (progress.revision !== progress.savedRevision) {
        const pending = (progress.pending ??= {
          revision: progress.revision,
          body: JSON.stringify({
            version: progress.version,
            progress: readProgress(),
          }),
        });
        const response = await sendWithCsrf(
          `/api/lessons/${id}`,
          "PATCH",
          pending.body,
        );
        if (response.status === 409) {
          progress.conflict = true;
          setStatus("conflict");
          return false;
        }
        if (!response.ok) throw new Error("Could not save lesson progress");

        const { version }: { version: number } = await response.json();
        progress.version = version;
        progress.savedRevision = pending.revision;
        progress.pending = null;
      }
      setStatus("saved");
      return true;
    }

    const request = save()
      .catch(() => {
        setStatus("failed");
        return false;
      })
      .finally(() => {
        pendingSaves.delete(id);
      });
    pendingSaves.set(id, request);
    return request;
  }, [id, readProgress]);

  const changed = useCallback(() => {
    const progress = state.current;
    progress.revision += 1;
    if (progress.conflict) return;

    setStatus("saving");
    window.clearTimeout(progress.timer);
    progress.timer = window.setTimeout(() => void flush(), 400);
  }, [flush]);

  useEffect(() => {
    if (status === "saved") return;
    function warnBeforeLeaving(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [status]);

  useEffect(() => () => void flush(), [flush]);

  return { changed, flush, status };
}
