import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getLaravelUrl } from "../../../laravel-url";
import homeStyles from "../../home.module.css";
import styles from "./lesson.module.css";
import Whiteboard from "./whiteboard";

export default async function NewLesson() {
  const requestHeaders = await headers();
  const cookie = requestHeaders.get("cookie");
  const host = requestHeaders.get("host");

  if (!cookie || !host) redirect("/");

  const protocol =
    requestHeaders.get("x-forwarded-proto") === "https" ? "https" : "http";
  const response = await fetch(new URL("/api/me", getLaravelUrl()), {
    cache: "no-store",
    headers: {
      Accept: "application/json",
      Cookie: cookie,
      Origin: `${protocol}://${host}`,
    },
  });

  if (response.status === 401) redirect("/");
  if (response.status === 429) {
    return (
      <main className={homeStyles.home}>
        <form
          action="/lessons/new"
          className={`${homeStyles.content} ${homeStyles.card}`}
        >
          <h1>Too many requests</h1>
          <p>Wait a minute, then try starting the lesson again.</p>
          <button type="submit" className={homeStyles.primary}>
            Try again
          </button>
        </form>
      </main>
    );
  }
  if (!response.ok) throw new Error("Could not check the lesson session");

  return (
    <main className={styles.lesson}>
      <Whiteboard />
    </main>
  );
}
