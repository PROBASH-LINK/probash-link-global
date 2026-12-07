import { lessons } from "./executive-lessons";
import { en } from "./lessons-en";
import { ar } from "./lessons-ar";
import type { Locale } from "./presentation";
export type LessonCopy = Pick<
  (typeof lessons)[number],
  "title" | "concept" | "exercise" | "question" | "options"
>;
export function curriculum(locale: Locale) {
  if (locale === "bn") return lessons;
  const copy = locale === "ar" ? ar : en;
  return lessons.map((lesson) => ({ ...lesson, ...copy[lesson.id] }));
}
