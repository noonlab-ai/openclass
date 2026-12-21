export type SceneDef = { id: string; title?: string; start: number; end: number }
export type Project = { title: string; fps: number; size: [number, number]; audio?: string | null; duration: number; fonts: string[]; scenes: SceneDef[] }
export type CaptionLine = { text: string; start: number; end: number }
/** A spot (w = h = 0) or box the learner marked on the paused frame, in frame pixels (1920×1080). */
export type Mark = { x: number; y: number; w: number; h: number }
export type QuizQuestion = { q: string; choices: string[]; answer: number; why: string }
export type Quiz = { questions: QuizQuestion[] }
export type QuizResult = "done" | "skipped"

/** Where the player finds what it plays: each returns an address to fetch. Keep the object stable between renders. */
export type LessonFiles = {
  /** CanvasKit's own files (canvaskit.wasm). Asked once per page. */
  canvaskit: (file: string) => string
  font: (name: string) => string
  audio: (name: string) => string
  /** A scene's lottie.json. */
  scene: (id: string) => string
  /** An image a scene keeps beside its lottie.json. Leave out where scenes only embed their images. */
  asset?: (scene: string, name: string) => string
}

/** m:ss, the only time format the UI shows. */
export const clock = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, "0")}`
