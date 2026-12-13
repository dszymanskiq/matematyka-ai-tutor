"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import styles from "./home.module.css";

type Account = {
  name: string;
  email: string;
};

type Credentials = {
  email: string;
  password: string;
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

async function postSession(
  path: "/api/login" | "/api/logout",
  credentials?: Credentials,
) {
  const csrfResponse = await fetch("/sanctum/csrf-cookie", {
    cache: "no-store",
    headers: jsonHeaders,
  });
  if (!csrfResponse.ok) throw new Error("Could not initialize the session");

  const cookiePrefix = "XSRF-TOKEN=";
  const csrfCookie = document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith(cookiePrefix));
  if (!csrfCookie) throw new Error("Missing CSRF cookie");

  return fetch(path, {
    method: "POST",
    headers: {
      ...jsonHeaders,
      "Content-Type": "application/json",
      "X-XSRF-TOKEN": decodeURIComponent(csrfCookie.slice(cookiePrefix.length)),
    },
    body: JSON.stringify(credentials),
  });
}

export default function AuthPanel() {
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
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

    setPending(true);
    setError("");
    try {
      const response = await postSession("/api/login", { email, password });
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
      setPending(false);
    }
  }

  async function signOut() {
    setPending(true);
    setError("");
    try {
      const response = await postSession("/api/logout");
      if (!response.ok && response.status !== 401)
        throw new Error("Could not end the session");
      setAccount(null);
    } catch {
      setError("Could not sign out. Please try again.");
    } finally {
      setPending(false);
    }
  }

  if (loading) {
    return (
      <p className={styles.card} role="status">
        Checking your session…
      </p>
    );
  }

  return (
    <section className={styles.card} aria-label="Account" aria-busy={pending}>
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
              disabled={pending}
              onClick={signOut}
            >
              {pending ? "Signing out…" : "Sign out"}
            </button>
          </div>
          <Link className={styles.primary} href="/lessons/new" prefetch={false}>
            Start a new lesson
          </Link>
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
            <button className={styles.primary} type="submit" disabled={pending}>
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
  );
}
