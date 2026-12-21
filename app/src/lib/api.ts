import type { CaptionLine, LessonFiles, Mark, Project, Quiz } from "@openclass/core/player"

export type LessonStatus = "planned" | "scripted" | "built" | "broken"
export type Lesson = { id: string; title: string; description?: string; status: LessonStatus; thumbnail?: string | null; quiz?: boolean; captions?: boolean }
export type CourseSummary = { slug: string; title: string; description: string; kind: "generated" | "youtube"; lessons: Lesson[]; thumbnail?: string | null; openQuestions: number; broken?: boolean }
export type Course = CourseSummary & { plan: string | null }
export type Question = {
  id: string; lesson: string; at: number; text: string; marks?: Mark[]; status: "pending" | "working" | "answered"; asked: string
  /** "requested" and "making": the learner asked for a video; "later": the agent cannot make it yet. */
  video?: "requested" | "making" | "later"; suggestVideo?: boolean
  context?: { scene: string | null; sceneAt: number | null; script: string }; answer: string | null
}
export type ServerEvent = { type: "question"; course: string; id: string; lesson: string; status: Question["status"]; video?: Question["video"] | null } | { type: "listener"; alive: boolean }

async function json<T>(r: Response): Promise<T> {
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error((body as { error?: string }).error ?? `HTTP ${r.status}`)
  return body as T
}
const post = (url: string, body: unknown) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })

export const getCourses = () => fetch("/api/courses").then((r) => json<CourseSummary[]>(r))
export const getCourse = (slug: string) => fetch(`/api/courses/${slug}`).then((r) => json<Course>(r))
export const createCourse = (b: { title: string; description: string }) => post("/api/courses", b).then((r) => json<{ slug: string }>(r))
export type ExportResult = { url: string; lessons: string[]; skipped: { id: string; problems: string[] }[]; notes: string[] }
export const exportCourse = (slug: string) => post(`/api/courses/${slug}/export`, {}).then((r) => json<ExportResult>(r))
export const getProject = (slug: string, lesson: string) =>
  fetch(`/api/courses/${slug}/lessons/${lesson}/project`).then((r) => json<Project>(r)).then((p) => {
    if (!p || !Array.isArray(p.scenes) || !p.scenes.every((s) => s && typeof s.id === "string" && Number.isFinite(s.start) && Number.isFinite(s.end)))
      throw new Error("This lesson's project.json has no scenes list yet. Ask your agent to run openclass build.")
    if (!Number.isFinite(p.duration) || p.duration <= 0) throw new Error("This lesson's project.json has no length yet. Ask your agent to run openclass build.")
    return { ...p, size: p.size ?? [1920, 1080], fonts: p.fonts ?? [] }
  })
/** The lesson's quiz, or null when it has none (or its quiz.json is broken: `openclass check` reports that). */
export const getQuiz = (slug: string, lesson: string): Promise<Quiz | null> =>
  fetch(`/api/courses/${slug}/lessons/${lesson}/quiz`).then(async (r) => {
    if (!r.ok) return null
    const q = (await r.json().catch(() => null)) as Quiz | null
    return q && Array.isArray(q.questions) && q.questions.length ? q : null
  }, () => null)
export const getQuestions =(slug: string, lesson: string) => fetch(`/api/courses/${slug}/questions?lesson=${encodeURIComponent(lesson)}`).then((r) => json<Question[]>(r))
export const ask = (slug: string, b: { lesson: string; at: number; text: string; marks?: Mark[] }) => post(`/api/courses/${slug}/questions`, b).then((r) => json<Question>(r))
export const requestVideo = (slug: string, id: string) => post(`/api/courses/${slug}/questions/${id}/video`, {}).then((r) => json<Question>(r))
/** alive: is an agent listening; home: the course folder, as ~/… when under the user's home. */
export const getListener = () => fetch("/api/listener").then((r) => json<{ alive: boolean; home?: string }>(r))

/** Server-sent events; returns close(). */
export function events(on: (e: ServerEvent) => void): () => void {
  const es = new EventSource("/api/events")
  es.addEventListener("question", (m) => on({ type: "question", ...JSON.parse((m as MessageEvent).data) }))
  es.addEventListener("listener", (m) => on({ type: "listener", ...JSON.parse((m as MessageEvent).data) }))
  return () => es.close()
}

/** A course file's URL (thumbnails are course-relative paths). */
export const fileUrl = (slug: string, rel: string) => `/files/${slug}/${rel}`

/** Where the local server keeps a lesson's files. Scenes are never cached: the agent rebuilds them while you watch. */
export const lessonFiles = (slug: string, lesson: string): LessonFiles => {
  const dir = `/files/${slug}/lessons/${lesson}`
  return {
    canvaskit: (f) => `/canvaskit/${f}`,
    font: (f) => `/fonts/${f}`,
    audio: (f) => `${dir}/${f}`,
    scene: (id) => `${dir}/scenes/${id}/lottie.json?v=${Date.now()}`,
    asset: (id, f) => `${dir}/scenes/${id}/${f}`,
  }
}

/** The spoken lines of a lesson (from its timing.json), or [] when it has none or the file is unreadable. Fetch only when the lesson lists `captions`. */
export const getCaptions = (slug: string, lesson: string): Promise<CaptionLine[]> =>
  fetch(`/files/${slug}/lessons/${lesson}/timing.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then((t) => (Array.isArray(t?.lines) ? (t.lines as CaptionLine[]).filter((l) => l && typeof l.text === "string" && Number.isFinite(l.start) && Number.isFinite(l.end)).sort((a, b) => a.start - b.start) : []))
    .catch(() => [])
