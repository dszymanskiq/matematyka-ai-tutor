import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import styles from "./lesson.module.css";
import Whiteboard from "./whiteboard";

export default async function NewLesson() {
  const requestHeaders = await headers();
  const cookie = requestHeaders.get("cookie");
  const host = requestHeaders.get("host");

  if (!cookie || !host) redirect("/");

  const laravelUrl = process.env.LARAVEL_URL ?? "http://127.0.0.1:8000";
  const protocol =
    requestHeaders.get("x-forwarded-proto") === "https" ? "https" : "http";
  const response = await fetch(new URL("/api/me", laravelUrl), {
    cache: "no-store",
    headers: {
      Accept: "application/json",
      Cookie: cookie,
      Origin: `${protocol}://${host}`,
    },
  });

  if (response.status === 401) redirect("/");
  if (!response.ok) throw new Error("Could not check the lesson session");

  return (
    <main className={styles.lesson}>
      <header className={styles.header}>
        <Link href="/">Back to home</Link>
        <h1>New lesson</h1>
      </header>
      <Whiteboard />
    </main>
  );
}
