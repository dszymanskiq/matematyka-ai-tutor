"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { sendWithCsrf } from "./csrf-token";
import styles from "./home.module.css";
import { prepareLessonAudio } from "./lesson-audio";
import LessonHistory from "./lesson-history";
import TutorSettings from "./tutor-settings";

type Account = {
  name: string;
  email: string;
  tutor_instructions: string | null;
};

const jsonHeaders = { Accept: "application/json" };
const signInErrors: Partial<Record<number, string>> = {
  422: "The email or password is incorrect.",
  429: "Too many sign-in attempts. Try again in a minute.",
};

async function readAccount(signal?: AbortSignal): Promise<Account | null> {
  const response = await fetch("/api/me", {
    cache: "no-store",
    headers: jsonHeaders,
    signal,
  });

  if (response.status === 401) return null;
  if (!response.ok) throw new Error("Could not load the account");

  return response.json();
}

export default function AuthPanel() {
  const router = useRouter();
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<
    "signing-in" | "signing-out" | "starting-lesson" | null
  >(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadAccount() {
      try {
        setAccount(await readAccount(controller.signal));
      } catch {
        if (!controller.signal.aborted)
          setError("Could not check your session. Try signing in again.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadAccount();
    return () => controller.abort();
  }, []);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const unavailable = "Could not sign in. Please try again.";

    setPending("signing-in");
    setError("");
    try {
      const response = await sendWithCsrf("/api/login", "POST", {
        email,
        password,
      });
      if (!response.ok) {
        setError(signInErrors[response.status] ?? unavailable);
        return;
      }

      const signedInAccount = await readAccount();
      if (!signedInAccount) throw new Error("Session did not start");
      setAccount(signedInAccount);
    } catch {
      setError(unavailable);
    } finally {
      setPending(null);
    }
  }

  async function signOut() {
    setPending("signing-out");
    setError("");
    try {
      const response = await sendWithCsrf("/api/logout", "POST");
      if (!response.ok && response.status !== 401)
        throw new Error("Could not end the session");
      setAccount(null);
    } catch {
      setError("Could not sign out. Please try again.");
    } finally {
      setPending(null);
    }
  }

  async function startLesson() {
    setPending("starting-lesson");
    setError("");
    try {
      prepareLessonAudio();
      const response = await sendWithCsrf("/api/lessons", "POST");
      if (!response.ok) throw new Error("Could not create the lesson");

      const { id }: { id: number } = await response.json();
      router.push(`/lessons/${id}`);
    } catch {
      setError("Could not start the lesson. Please try again.");
      setPending(null);
    }
  }

  async function saveTutorInstructions(instructions: string) {
    const response = await sendWithCsrf("/api/tutor-settings", "PATCH", {
      tutor_instructions: instructions,
    });
    if (!response.ok) throw new Error("Could not save tutor settings");

    const { tutor_instructions }: Pick<Account, "tutor_instructions"> =
      await response.json();
    setAccount((current) => current && { ...current, tutor_instructions });
  }

  if (loading) {
    return (
      <p className={styles.card} role="status">
        Checking your session…
      </p>
    );
  }

  return (
    <>
      <section
        className={styles.card}
        aria-label="Account"
        aria-busy={pending !== null}
      >
        {account ? (
          <>
            <div className={styles.accountRow}>
              <div className={styles.profile}>
                <span className={styles.initial} aria-hidden="true">
                  {Array.from(account.name.trim())[0]?.toUpperCase()}
                </span>
                <div className={styles.identity}>
                  <h2>{account.name}</h2>
                  <p>{account.email}</p>
                </div>
              </div>
              <button
                className={styles.signOut}
                type="button"
                disabled={pending !== null}
                onClick={signOut}
              >
                {pending === "signing-out" ? "Signing out…" : "Sign out"}
              </button>
            </div>
            <button
              className={styles.primary}
              type="button"
              disabled={pending !== null}
              onClick={startLesson}
            >
              {pending === "starting-lesson"
                ? "Starting lesson…"
                : "Start a new lesson"}
            </button>
            <TutorSettings
              instructions={account.tutor_instructions}
              onSave={saveTutorInstructions}
            />
          </>
        ) : (
          <>
            <h2>Sign in</h2>
            <form className={styles.form} onSubmit={signIn}>
              <label>
                Email
                <input
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                />
              </label>
              <label>
                Password
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                />
              </label>
              <button
                className={styles.primary}
                type="submit"
                disabled={pending !== null}
              >
                {pending ? "Signing in…" : "Sign in"}
              </button>
            </form>
          </>
        )}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </section>
      {account && <LessonHistory />}
    </>
  );
}
