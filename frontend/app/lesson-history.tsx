"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { sendWithCsrf } from "./csrf-token";
import homeStyles from "./home.module.css";
import { prepareLessonAudio } from "./lesson-audio";
import styles from "./lesson-history.module.css";

type Lesson = {
  id: number;
  created_at: string;
};

type LessonPage = {
  data: Lesson[];
  meta: {
    current_page: number;
    last_page: number;
  };
};

const dateFormat = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "medium",
});

async function readLessons(
  page: number,
  signal?: AbortSignal,
): Promise<LessonPage> {
  const response = await fetch(`/api/lessons?page=${page}`, {
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) throw new Error("Could not load lessons");

  return response.json();
}

function LessonList({
  lessons,
  busy,
  onDelete,
}: {
  lessons: Lesson[];
  busy: boolean;
  onDelete: (id: number) => void;
}) {
  if (lessons.length === 0)
    return <p className={homeStyles.hint}>No lessons yet.</p>;

  return (
    <ul className={styles.list}>
      {lessons.map((lesson) => {
        const date = dateFormat.format(new Date(lesson.created_at));
        return (
          <li key={lesson.id}>
            <Link
              className={styles.lessonDetails}
              href={`/lessons/${lesson.id}`}
              prefetch={false}
              onNavigate={prepareLessonAudio}
            >
              <span>Lesson {lesson.id}</span>
              <time className={homeStyles.hint} dateTime={lesson.created_at}>
                {date}
              </time>
            </Link>
            <button
              type="button"
              className={`${styles.iconButton} ${styles.deleteLesson}`}
              title="Delete lesson"
              aria-label={`Delete lesson ${lesson.id}`}
              onClick={() => onDelete(lesson.id)}
              disabled={busy}
            >
              ×
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export default function LessonHistory() {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [recent, setRecent] = useState<LessonPage | null>(null);
  const [older, setOlder] = useState<LessonPage | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const visiblePage = older ?? recent;
  const pagination = visiblePage?.meta;
  const hasMoreLessons = (recent?.meta.last_page ?? 1) > 1;

  useEffect(() => {
    const controller = new AbortController();
    void readLessons(1, controller.signal).then(setRecent, () => {
      if (!controller.signal.aborted)
        setError("Could not load lesson history. Try again.");
    });
    return () => controller.abort();
  }, []);

  async function changeHistory(action: () => Promise<void>, failure: string) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  async function loadPage(page: number, refreshRecent = false) {
    const latest = refreshRecent ? await readLessons(1) : null;
    const target = Math.min(page, latest?.meta.last_page ?? page);
    let result = target === 1 && latest ? latest : await readLessons(target);
    if (result.meta.current_page > result.meta.last_page)
      result = await readLessons(result.meta.last_page);

    if (result.meta.current_page === 1) setRecent(result);
    else if (latest) setRecent(latest);
    setOlder(result.meta.current_page === 1 ? null : result);
  }

  function showPage(page: number) {
    void changeHistory(
      () => loadPage(page),
      "Could not load lesson history. Try again.",
    );
  }

  function deleteLessons(id?: number) {
    if (id === undefined && !window.confirm("Delete all your lessons?")) return;

    const page = dialog.current?.open ? (pagination?.current_page ?? 1) : 1;
    void changeHistory(async () => {
      const path = id === undefined ? "/api/lessons" : `/api/lessons/${id}`;
      const response = await sendWithCsrf(path, "DELETE");
      if (!response.ok) throw new Error("Could not delete lessons");

      await loadPage(page, true);
    }, "Could not update lesson history. Try again.");
  }

  function openHistory() {
    setOlder(null);
    dialog.current?.showModal();
    showPage(1);
  }

  const errorMessage = error && (
    <p className={homeStyles.error} role="alert">
      {error}
    </p>
  );
  return (
    <section
      className={`${homeStyles.card} ${styles.history}`}
      aria-labelledby="recent-lessons-title"
    >
      <h2 id="recent-lessons-title" ref={heading} tabIndex={-1}>
        Recent lessons
      </h2>
      {recent ? (
        <LessonList
          lessons={recent.data}
          busy={busy}
          onDelete={deleteLessons}
        />
      ) : (
        !error && <p role="status">Loading lessons…</p>
      )}
      {errorMessage}
      {hasMoreLessons && (
        <button
          className={`${homeStyles.secondary} ${styles.showMore}`}
          type="button"
          disabled={busy}
          onClick={openHistory}
        >
          Show More
        </button>
      )}
      {!recent && error && (
        <button
          className={homeStyles.secondary}
          type="button"
          onClick={() => showPage(1)}
        >
          Try again
        </button>
      )}

      <dialog
        ref={dialog}
        className={homeStyles.dialog}
        aria-labelledby="lesson-history-title"
        onClose={() => {
          if (!hasMoreLessons) heading.current?.focus();
        }}
      >
        <div className={styles.dialogContent}>
          <div className={styles.actions}>
            <h2 id="lesson-history-title">Lesson history</h2>
            <button
              className={styles.iconButton}
              type="button"
              aria-label="Close lesson history"
              title="Close"
              onClick={() => dialog.current?.close()}
            >
              ×
            </button>
          </div>
          {errorMessage}
          {visiblePage && (
            <>
              <LessonList
                lessons={visiblePage.data}
                busy={busy}
                onDelete={deleteLessons}
              />
              {pagination && pagination.last_page > 1 && (
                <nav
                  className={styles.actions}
                  aria-label="Lesson history pages"
                >
                  <button
                    className={homeStyles.secondary}
                    type="button"
                    disabled={busy || pagination.current_page === 1}
                    onClick={() => showPage(pagination.current_page - 1)}
                  >
                    Previous
                  </button>
                  <span className={homeStyles.hint} role="status">
                    Page {pagination.current_page} of {pagination.last_page}
                  </span>
                  <button
                    className={homeStyles.secondary}
                    type="button"
                    disabled={
                      busy || pagination.current_page >= pagination.last_page
                    }
                    onClick={() => showPage(pagination.current_page + 1)}
                  >
                    Next
                  </button>
                </nav>
              )}
              {recent && recent.data.length > 0 && (
                <div className={styles.dialogFooter}>
                  <button
                    className={`${homeStyles.secondary} ${styles.deleteAll}`}
                    type="button"
                    disabled={busy}
                    onClick={() => deleteLessons()}
                  >
                    Delete all lessons
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </dialog>
    </section>
  );
}
