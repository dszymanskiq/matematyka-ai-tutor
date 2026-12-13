import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getLaravelUrl } from "../../../laravel-url";
import styles from "./lesson.module.css";
import VoiceTutor from "./voice-tutor";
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
  if (!response.ok) throw new Error("Could not check the lesson session");

  return (
    <main className={styles.lesson}>
      <Whiteboard>
        <VoiceTutor />
      </Whiteboard>
    </main>
  );
}
