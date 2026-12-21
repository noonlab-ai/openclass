import { useCallback, useEffect, useRef, useState } from "react"
import { CircleCheckIcon, CircleXIcon } from "lucide-react"
import { cn } from "cn"
import type { Quiz, QuizResult } from "./types"
import { Button } from "./ui/button"

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)
}

/** "Check yourself" over the video: one question at a time; a wrong choice turns red and you try again. */
export function QuizOverlay({ quiz, onFinish }: { quiz: Quiz; onFinish: (r: QuizResult) => void }) {
  const [i, setI] = useState(0)
  const [wrong, setWrong] = useState<number[]>([])
  const [solved, setSolved] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const nextBtn = useRef<HTMLButtonElement>(null)
  const q = quiz.questions[i]
  const last = i === quiz.questions.length - 1

  const pick = useCallback((c: number) => {
    if (solved || wrong.includes(c) || c < 0 || c >= q.choices.length) return
    if (c === q.answer) setSolved(true)
    else setWrong((w) => [...w, c])
  }, [solved, wrong, q])
  const next = useCallback(() => {
    if (!solved) return
    if (last) return onFinish("done")
    setI((n) => n + 1)
    setWrong([])
    setSolved(false)
  }, [solved, last, onFinish])

  // A new question takes the focus (so number keys answer it, not the Ask box); a right answer focuses Next.
  useEffect(() => { box.current?.focus() }, [i])
  useEffect(() => { if (solved) nextBtn.current?.focus() }, [solved])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      if (/^[1-9]$/.test(e.key)) { e.preventDefault(); pick(Number(e.key) - 1) }
      else if (e.key === "Enter" && solved) { e.preventDefault(); next() } // also stops the focused button's own click
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [pick, next, solved])

  return (
    <div
      ref={box}
      tabIndex={-1}
      role="dialog"
      aria-modal="false"
      aria-labelledby="quiz-question"
      data-testid="quiz"
      className="absolute inset-0 z-20 flex overflow-y-auto bg-background/95 outline-none backdrop-blur-sm"
    >
      <div className="m-auto flex w-full max-w-2xl flex-col gap-4 px-6 pb-6 sm:px-10 sm:pb-8">
        <div className="sticky top-0 z-10 -mx-2 flex items-center justify-between gap-4 bg-background/95 px-2 pt-4 pb-1 sm:pt-6">
          <p className="text-sm font-medium text-muted-foreground" data-testid="quiz-progress">Check yourself · {i + 1} of {quiz.questions.length}</p>
          <Button variant="ghost" size="sm" onClick={() => onFinish("skipped")}>Skip check</Button>
        </div>
        <h2 id="quiz-question" className="font-heading text-xl font-semibold text-balance sm:text-2xl">{q.q}</h2>
        <ol className="flex flex-col gap-2">
          {q.choices.map((c, n) => {
            const state = solved && n === q.answer ? "right" : wrong.includes(n) ? "wrong" : "idle"
            return (
              <li key={n}>
                <button
                  type="button"
                  data-state={state}
                  disabled={state === "wrong" || solved}
                  onClick={() => pick(n)}
                  className={cn(
                    "flex w-full cursor-pointer items-center gap-3 rounded-lg bg-card px-4 py-3 text-left text-sm ring-1 ring-foreground/10 transition-colors outline-none hover:bg-chip focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default sm:text-base",
                    state === "right" && "bg-success/15 ring-success/70 hover:bg-success/15",
                    state === "wrong" && "bg-destructive/10 text-muted-foreground ring-destructive/60 hover:bg-destructive/10",
                    solved && state === "idle" && "opacity-60 hover:bg-card"
                  )}
                >
                  <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold tabular-nums", state === "right" && "bg-success text-white", state === "wrong" && "bg-destructive text-white")}>
                    {state === "right" ? <CircleCheckIcon className="size-4" /> : state === "wrong" ? <CircleXIcon className="size-4" /> : n + 1}
                  </span>
                  <span>{c}</span>
                </button>
              </li>
            )
          })}
        </ol>
        <div aria-live="polite" className="min-h-6 text-sm">
          {solved
            ? <p className="text-success" data-testid="quiz-why"><span className="font-semibold">Right.</span> <span className="text-foreground">{q.why}</span></p>
            : wrong.length > 0 && <p className="text-destructive">Not quite — try again.</p>}
        </div>
        <div className="flex items-center justify-between gap-4">
          <p className="hidden text-xs text-muted-foreground sm:block">Keys: 1–{q.choices.length} to answer, Enter for next</p>
          <Button ref={nextBtn} disabled={!solved} onClick={next} className="ml-auto">{last ? "Finish" : "Next"}</Button>
        </div>
      </div>
    </div>
  )
}
