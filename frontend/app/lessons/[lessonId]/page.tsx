import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import LessonLoader from "./lesson-loader";

export default async function LessonPage({
  params,
}: {
  params: Promise<{ lessonId: string }>;
}) {
  const { lessonId } = await params;
  if (lessonId === "new") redirect("/");
  if (!/^[1-9]\d*$/.test(lessonId)) notFound();
  if (!(await cookies()).size) redirect("/");

  return <LessonLoader key={lessonId} lessonId={lessonId} />;
}
