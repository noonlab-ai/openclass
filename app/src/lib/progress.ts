// What the learner has done, kept in localStorage (per browser). The lesson page writes; the lists read.
import type { QuizResult } from "@openclass/core/player"

export type LessonState = "todo" | "progress" | "done"

export const watchedKey = (slug: string, lesson: string) => `openclass:watched:${slug}/${lesson}`
export const quizKey = (slug: string, lesson: string) => `openclass:quiz:${slug}/${lesson}`
export const lessonKey = (slug: string, lesson: string) => `openclass:lesson:${slug}/${lesson}`
const EVENT = "openclass:progress"

function get(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}
function set(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* private mode: progress is not kept */ }
}

export function readWatched(slug: string, lesson: string): Set<string> {
  try {
    const v = JSON.parse(get(watchedKey(slug, lesson)) ?? "[]")
    return new Set(Array.isArray(v) ? v.map(String) : [])
  } catch { return new Set() }
}
export function saveWatched(slug: string, lesson: string, ids: Set<string>) {
  set(watchedKey(slug, lesson), JSON.stringify([...ids]))
}

export function readQuizResult(slug: string, lesson: string): QuizResult | null {
  const v = get(quizKey(slug, lesson))
  return v === "done" || v === "skipped" ? v : null
}
export function saveQuizResult(slug: string, lesson: string, r: QuizResult) {
  set(quizKey(slug, lesson), r)
}

/** Stored lesson state: "done" is final; otherwise "progress" when marked so or any chapter was watched. */
export function readLessonState(slug: string, lesson: string): LessonState {
  const v = get(lessonKey(slug, lesson))
  if (v === "done") return "done"
  if (v === "progress" || readWatched(slug, lesson).size) return "progress"
  return "todo"
}
/** Save the lesson's state (never takes "done" back) and tell the lists on this page. */
export function saveLessonState(slug: string, lesson: string, s: Exclude<LessonState, "todo">) {
  const old = get(lessonKey(slug, lesson))
  if (old === "done" || old === s) return
  set(lessonKey(slug, lesson), s)
  window.dispatchEvent(new Event(EVENT))
}
/** Runs fn on any progress change (this tab via our event, other tabs via "storage"); returns unsubscribe. */
export function onProgress(fn: () => void): () => void {
  window.addEventListener(EVENT, fn)
  window.addEventListener("storage", fn)
  return () => { window.removeEventListener(EVENT, fn); window.removeEventListener("storage", fn) }
}
