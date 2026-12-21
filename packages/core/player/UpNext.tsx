import { useEffect, useRef, useState } from "react"
import { PartyPopperIcon, PlayIcon, RotateCcwIcon } from "lucide-react"
import { Button } from "./ui/button"

const SECONDS = 5
const R = 26, C = 2 * Math.PI * R

export type NextLesson = { n: number; title: string; ready: boolean }

type Props = {
  /** The next lesson, or null on the last lesson (then: "Course complete"). */
  next: NextLesson | null
  onPlay: () => void
  onCancel: () => void
  onReplay: () => void
}

/** End of a lesson: "Up next" with a 5-second countdown (like autoplay elsewhere), or "Course complete". */
export function UpNext({ next, onPlay, onCancel, onReplay }: Props) {
  /** Clicking or typing anywhere else on the page (say, the Ask box) stops the countdown: no surprise navigation. */
  const [held, setHeld] = useState(false)
  const counting = !!next?.ready && !held
  const [left, setLeft] = useState(SECONDS)
  const card = useRef<HTMLDivElement>(null)
  const playBtn = useRef<HTMLButtonElement>(null)
  const done = useRef(false)
  const cb = useRef({ onPlay, onCancel })
  useEffect(() => { cb.current = { onPlay, onCancel } })

  useEffect(() => {
    playBtn.current?.focus() // inside the card, so it does not count as "elsewhere"
    const outside = (e: Event) => { if (!card.current?.contains(e.target as Node)) setHeld(true) }
    document.addEventListener("pointerdown", outside, true)
    document.addEventListener("focusin", outside, true)
    return () => { document.removeEventListener("pointerdown", outside, true); document.removeEventListener("focusin", outside, true) }
  }, [])

  useEffect(() => {
    if (!counting) return
    const end = performance.now() + SECONDS * 1000
    const id = window.setInterval(() => {
      const s = Math.max(0, (end - performance.now()) / 1000)
      setLeft(s)
      if (s <= 0 && !done.current) { done.current = true; window.clearInterval(id); cb.current.onPlay() }
    }, 100)
    return () => window.clearInterval(id)
  }, [counting])

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); cb.current.onCancel() } }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [])

  return (
    <div data-testid="up-next" role="dialog" aria-labelledby="up-next-title" className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]">
      <div ref={card} className="flex w-full max-w-md flex-col gap-4 rounded-xl bg-card p-6 text-card-foreground shadow-lg ring-1 ring-foreground/10">
        {next ? (
          <div className="flex items-center gap-4">
            {counting && (
              <div className="relative size-16 shrink-0" aria-hidden>
                <svg viewBox="0 0 64 64" className="size-full -rotate-90">
                  <circle cx="32" cy="32" r={R} className="fill-none stroke-muted" strokeWidth="5" />
                  <circle cx="32" cy="32" r={R} className="fill-none stroke-primary" strokeWidth="5" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - left / SECONDS)} />
                </svg>
                <span data-testid="countdown" className="absolute inset-0 flex items-center justify-center text-lg font-semibold tabular-nums">{Math.ceil(left)}</span>
              </div>
            )}
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{next.ready ? "Up next" : "Next lesson is not ready yet"}</p>
              <h2 id="up-next-title" className="font-heading text-lg font-semibold">Lesson {next.n} · {next.title}</h2>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-4">
            <div className="flex size-16 shrink-0 items-center justify-center rounded-full bg-success/15 text-success [&_svg]:size-7"><PartyPopperIcon /></div>
            <div className="flex flex-col gap-1">
              <h2 id="up-next-title" className="font-heading text-lg font-semibold">Course complete</h2>
              <p className="text-sm text-muted-foreground">That was the last lesson.</p>
            </div>
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onReplay}><RotateCcwIcon data-icon="inline-start" />Replay</Button>
          {next?.ready
            ? <>
                <Button variant="outline" onClick={onCancel}>Cancel</Button>
                <Button ref={playBtn} onClick={() => { done.current = true; onPlay() }}><PlayIcon data-icon="inline-start" />Play now</Button>
              </>
            : <Button ref={playBtn} variant="outline" onClick={onCancel}>Close</Button>}
        </div>
      </div>
    </div>
  )
}
