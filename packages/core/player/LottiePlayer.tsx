import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react"
import CanvasKitInit, { type CanvasKit, type Surface } from "canvaskit-wasm/full"
import { CaptionsIcon, LoaderCircleIcon, MaximizeIcon, MinimizeIcon, PauseIcon, PlayIcon } from "lucide-react"
import { cn } from "cn"
import { AudioClock } from "./clock"
import { loadFonts, loadScene, localFrame, sceneAt, streamScenes } from "./scenes"
import { clock, type CaptionLine, type LessonFiles, type Mark, type Project } from "./types"
import { Button } from "./ui/button"
import { Slider } from "./ui/slider"
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip"

let ckPromise: Promise<CanvasKit> | null = null
const canvasKit = (files: LessonFiles) => (ckPromise ??= CanvasKitInit({ locateFile: files.canvaskit }))

export type PlayerHandle = { seek: (t: number) => void; pause: () => void; play: () => void; time: () => number }
export type Marker = { id: string; at: number; label?: string }

/** Speeds the speed button steps through; the choice is remembered in this browser. */
export const SPEEDS = [0.75, 1, 1.25, 1.5, 2]
const SPEED_KEY = "openclass:speed"
const savedSpeed = () => {
  try { const v = Number(localStorage.getItem(SPEED_KEY)); return SPEEDS.includes(v) ? v : 1 } catch { return 1 }
}

const CC_KEY = "openclass:cc"
const savedCc = () => {
  try { return localStorage.getItem(CC_KEY) === "1" } catch { return false }
}
/** The line to show at t: the latest one started, until the next starts or 0.6 s after its end. */
export function captionAt(lines: CaptionLine[], t: number): CaptionLine | null {
  let cur: CaptionLine | null = null
  for (const l of lines) { if (l.start <= t) cur = l; else break }
  return cur && t < cur.end + 0.6 ? cur : null
}

type Props = {
  files: LessonFiles
  project: Project
  /** Spoken lines with times (timing.json); the CC button shows only when there are some. */
  lines?: CaptionLine[]
  markers?: Marker[]
  initialTime?: number
  onTime?: (t: number) => void
  onPause?: (t: number) => void
  onMarker?: (id: string) => void
  /** Playback ran to the end (fired once per run; seeking to the end does not count). Replaces onPause at the end. */
  onEnded?: () => void
  /** Try to start playing as soon as the lesson has loaded (autoplay from the previous lesson). */
  autoPlay?: boolean
  /** Shown over the whole video (quiz, up next); while it is set the Space key does not play/pause. */
  overlay?: ReactNode
  /** Spots and boxes marked on the paused frame; editable when onMarksChange is given. */
  marks?: Mark[]
  onMarksChange?: (marks: Mark[]) => void
  /** Shown over the canvas until playback starts (the lesson thumbnail). */
  poster?: string | null
  ref?: Ref<PlayerHandle>
  className?: string
}

/** Live Lottie playback: one CanvasKit surface, every frame draws the scene at the clock's time. */
export function LottiePlayer({ files, project, lines = [], markers = [], initialTime = 0, onTime, onPause, onMarker, onEnded, autoPlay, overlay, marks = [], onMarksChange, poster, ref, className }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const [speed, setSpeed] = useState(savedSpeed)
  const speedRef = useRef(speed)
  const [full, setFull] = useState(false)
  const [cc, setCc] = useState(savedCc)
  const clockRef = useRef<AudioClock | null>(null)
  const dirty = useRef(true)
  const [ready, setReady] = useState(false)
  const [loading, setLoading] = useState(true)
  const [playing, setPlaying] = useState(false)
  /** The learner wants it to play. The clock may still be held back: by the browser, the audio, or a late scene. */
  const want = useRef(false)
  const held = useRef(false)
  const [waiting, setWaiting] = useState(false)
  const [time, setTime] = useState(initialTime)
  const [sceneError, setSceneError] = useState<string | null>(null)
  const [fatal, setFatal] = useState<string | null>(null)
  const [active, setActive] = useState(true)
  const idleTimer = useRef<number | undefined>(undefined)
  /** Mouse moved over the video: show the controls, hide them again after 2.5 s of stillness. */
  const wake = useCallback(() => {
    setActive(true)
    window.clearTimeout(idleTimer.current)
    idleTimer.current = window.setTimeout(() => setActive(false), 2500)
  }, [])
  useEffect(() => () => window.clearTimeout(idleTimer.current), [])
  const cb = useRef({ onTime, onPause, onEnded })
  useLayoutEffect(() => { cb.current = { onTime, onPause, onEnded } })
  const locked = useRef(false)
  useLayoutEffect(() => { locked.current = overlay != null && overlay !== false })
  /** Set when playback reached the end; cleared by play(), so each run to the end fires onEnded once. */
  const ended = useRef(false)

  const seek = useCallback((t: number) => {
    const c = clockRef.current
    if (!c) return
    c.seek(Math.max(0, Math.min(project.duration, t)))
    dirty.current = true
    setTime(c.now())
  }, [project.duration])
  const pause = useCallback(() => {
    const c = clockRef.current
    if (!c || !want.current) return
    want.current = held.current = false
    c.pause()
    setPlaying(false)
    setWaiting(false)
    cb.current.onPause?.(c.now())
  }, [])
  const marksRef = useRef({ marks, onMarksChange })
  useLayoutEffect(() => { marksRef.current = { marks, onMarksChange } })
  const play = useCallback(() => {
    const c = clockRef.current
    if (!c || c.playing || held.current) return
    want.current = true
    if (marksRef.current.marks.length) marksRef.current.onMarksChange?.([])
    ended.current = false
    void c.play()
    setPlaying(true)
  }, [])
  /** Pause, or play. A start the browser holds back is tried again, not paused. */
  const toggle = useCallback(() => {
    const c = clockRef.current
    if (c && want.current && (c.playing || held.current || c.ctx.state === "running")) pause()
    else play()
  }, [pause, play])
  useImperativeHandle(ref, () => ({ seek, pause, play, time: () => clockRef.current?.now() ?? 0 }), [seek, pause, play])

  const autoPlayRef = useRef(autoPlay)
  useEffect(() => {
    let cancelled = false, raf = 0
    let surface: Surface | null = null
    let stream: ReturnType<typeof streamScenes> | null = null
    want.current = held.current = false
    const clk = new AudioClock(project.duration)
    clk.rate = speedRef.current
    clockRef.current = clk
    clk.seek(initialTime)
    const finish = () => {
      if (cancelled || ended.current) return
      ended.current = true
      want.current = held.current = false
      clk.pause(); clk.seek(project.duration)
      dirty.current = true
      setPlaying(false)
      const t = clk.now()
      setTime(t)
      if (cb.current.onEnded) { cb.current.onTime?.(t); cb.current.onEnded() }
      else cb.current.onPause?.(t)
    }
    clk.onEnded = finish // the voice track ran out (can beat the frame loop to the end)
    ;(async () => {
      try {
        if (project.audio) void clk.load(files.audio(project.audio)).catch(() => {}) // no voice: the lesson still plays
        const [ck, fonts] = await Promise.all([canvasKit(files), loadFonts(files, project.fonts ?? [])])
        if (cancelled) return
        await new Promise<void>((first) => {
          stream = streamScenes(project.scenes, (s) => loadScene(ck, files, s, fonts), () => clk.now(), () => {
            dirty.current = true
            if (!sceneAt(stream!.scenes, clk.now())?.pending) first()
          })
          if (!project.scenes.length) first()
        })
        if (cancelled) return
        const { scenes, need } = stream!
        const el = canvasRef.current!
        surface = ck.MakeWebGLCanvasSurface(el) ?? ck.MakeSWCanvasSurface(el)
        if (!surface) throw new Error("This browser could not start the player (no WebGL).")
        setLoading(false)
        if (autoPlayRef.current) {
          // The browser may hold the AudioContext back (no user gesture yet): then fall back to the Play button.
          play()
          window.setTimeout(() => {
            if (cancelled || clk.playing || held.current || clk.ctx.state === "running" || clockRef.current !== clk) return
            want.current = false
            clk.pause()
            setPlaying(false)
          }, 1500)
        }
        const paper = ck.Color(244, 243, 239, 1)
        const [W, H] = project.size
        let last = -1, lastShown = -1, lastError: string | null | undefined
        const loop = () => {
          if (cancelled) return
          let t = clk.now()
          if (clk.playing && t >= project.duration - 1e-3) { finish(); t = clk.now() }
          if (t !== last || dirty.current) {
            const s = sceneAt(scenes, Math.min(t, project.duration - 1e-3))
            if (s?.pending) {
              // Not here yet: keep the last picture and hold the voice, so the two never drift apart.
              need(s)
              if (clk.playing) { clk.pause(); held.current = true }
              setWaiting(true)
              const now = clk.now()
              if (Math.floor(now * 4) !== lastShown) { lastShown = Math.floor(now * 4); setTime(now); cb.current.onTime?.(now) }
              dirty.current = false
              last = now
              raf = requestAnimationFrame(loop)
              return
            }
            setWaiting(false)
            if (held.current) { held.current = false; if (want.current) void clk.play() }
            const c = surface!.getCanvas()
            c.clear(paper)
            if (s?.anim) {
              s.anim.seekFrame(localFrame(s, t))
              c.save()
              c.scale(el.width / W, el.height / H)
              s.anim.render(c, ck.LTRBRect(0, 0, W, H))
              c.restore()
            }
            surface!.flush()
            const err = s?.anim ? null : s?.error ?? null
            if (err !== lastError) { lastError = err; setSceneError(err) }
            if (last < 0 || dirty.current) setReady(true)
            last = t
            dirty.current = false
            if (Math.floor(t * 4) !== lastShown) { lastShown = Math.floor(t * 4); setTime(t); cb.current.onTime?.(t) }
          }
          raf = requestAnimationFrame(loop)
        }
        raf = requestAnimationFrame(loop)
      } catch (e) {
        if (!cancelled) { setFatal((e as Error).message); setLoading(false) }
      }
    })()
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      clk.pause()
      void clk.ctx.close()
      stream?.stop()
      surface?.delete()
      clockRef.current = null
      setReady(false)
    }
  }, [files, project]) // eslint-disable-line react-hooks/exhaustive-deps

  const changeSpeed = useCallback((v: number) => {
    speedRef.current = v
    setSpeed(v)
    clockRef.current?.setRate(v)
    try { localStorage.setItem(SPEED_KEY, String(v)) } catch { /* private mode: not kept */ }
  }, [])
  const nextSpeed = () => changeSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length])

  /** Fullscreen holds the whole player box, so the quiz and Up next overlays show inside it. */
  const toggleFull = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    else void rootRef.current?.requestFullscreen?.().catch(() => {})
  }, [])
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === rootRef.current)
    document.addEventListener("fullscreenchange", on)
    return () => document.removeEventListener("fullscreenchange", on)
  }, [])
  const toggleCc = useCallback(() => setCc((v) => {
    try { localStorage.setItem(CC_KEY, v ? "0" : "1") } catch { /* private mode: not kept */ }
    return !v
  }), [])
  const hasLines = lines.length > 0
  useEffect(() => {
    if (!hasLines) return
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (e.key !== "c" && e.key !== "C") return
      if (e.metaKey || e.ctrlKey || e.altKey || t?.tagName === "INPUT" || t?.tagName === "TEXTAREA" || t?.isContentEditable) return
      e.preventDefault()
      toggleCc()
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [hasLines, toggleCc])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (e.key !== "f" && e.key !== "F") return
      if (e.metaKey || e.ctrlKey || e.altKey || t?.tagName === "INPUT" || t?.tagName === "TEXTAREA" || t?.isContentEditable) return
      e.preventDefault()
      toggleFull()
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [toggleFull])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (e.code !== "Space" || locked.current || tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.isContentEditable) return
      e.preventDefault()
      toggle()
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [toggle])

  const cur = project.scenes.find((s) => time >= s.start && time < s.end)
  const chapter = cur ? cur.title || null : null
  const d = project.duration
  const started = time > 0.05
  return (
    <div ref={rootRef} data-testid="player" data-full={full ? "1" : undefined} className={cn("flex flex-col", full && "items-center justify-center bg-black", className)} data-ready={ready ? "1" : undefined}>
      <div
        data-testid="video"
        style={full ? { width: "min(100vw, 177.78vh)" } : undefined}
        data-playing={playing ? "1" : undefined}
        onMouseMove={wake}
        onMouseLeave={() => { window.clearTimeout(idleTimer.current); setActive(false) }}
        className={cn("relative aspect-video w-full [container-type:inline-size] overflow-hidden rounded-xl border bg-[#F4F3EF] shadow-sm", full && "rounded-none border-0 shadow-none", playing && !active && "cursor-none [&_canvas]:cursor-none")}
      >
        <canvas ref={canvasRef} width={1920} height={1080} className="size-full cursor-pointer" onClick={toggle} />
        {waiting && !loading && !fatal && (
          <div data-testid="waiting" role="status" aria-label="Loading" className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <LoaderCircleIcon className="size-14 animate-spin text-black/45" />
          </div>
        )}
        {(loading || sceneError || fatal) && (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
            {fatal ?? sceneError ?? "Loading…"}
          </div>
        )}
        {onMarksChange && !playing && started && !loading && !fatal && (
          <MarkLayer marks={marks} onChange={onMarksChange} size={project.size} />
        )}
        {poster && !playing && !started && (
          <img src={poster} alt="" data-testid="poster" className="pointer-events-none absolute inset-0 size-full object-cover" />
        )}
        {!playing && !loading && !fatal && !started && (
          <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="flex size-14 items-center justify-center rounded-full bg-black/55 text-white shadow-lg sm:size-20 [&_svg]:size-6 sm:[&_svg]:size-9"><PlayIcon className="translate-x-0.5" /></div>
          </div>
        )}
        {cc && hasLines && (() => {
          const line = captionAt(lines, time)
          return line && (
            <div aria-hidden className={cn("pointer-events-none absolute inset-x-0 flex justify-center px-[6%] transition-[bottom] duration-300", !playing || active ? "bottom-[6.5rem]" : "bottom-[5%]")}>
              <p data-testid="caption" className="line-clamp-2 max-w-full rounded-[0.5em] bg-black/70 px-[0.6em] py-[0.25em] text-center leading-snug text-white" style={{ fontSize: "max(0.8rem, 2.4cqw)" }}>{line.text}</p>
            </div>
          )
        })()}
        <div
          data-testid="controls"
          data-shown={!playing || active ? "1" : "0"}
          className={cn(
            "absolute inset-x-0 bottom-0 flex flex-col gap-1 bg-linear-to-t from-black/70 via-black/35 to-transparent px-4 pt-10 pb-3 text-white transition-opacity duration-300",
            !playing || active ? "opacity-100" : "opacity-0 has-[:focus-visible]:opacity-100"
          )}
        >
          <div className="relative">
            <Slider
              value={[Math.min(time, d)]} min={0} max={d} step={0.1}
              onValueChange={([v]) => { pause(); seek(v) }}
              aria-label="Position"
              className="py-2 [&_[data-slot=slider-range]]:bg-white [&_[data-slot=slider-thumb]]:size-3.5 [&_[data-slot=slider-thumb]]:border-0 [&_[data-slot=slider-thumb]]:bg-white [&_[data-slot=slider-track]]:h-1.5! [&_[data-slot=slider-track]]:bg-white/35"
            />
            {project.scenes.slice(1).map((s) => (
              <span key={s.id} data-testid="chapter-tick" aria-hidden className="pointer-events-none absolute top-1/2 h-1.5 w-0.5 -translate-x-1/2 -translate-y-1/2 bg-black/60" style={{ left: `${(s.start / d) * 100}%` }} />
            ))}
            {markers.map((m) => (
              <Tooltip key={m.id}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    data-testid="marker"
                    aria-label={`Question at ${clock(m.at)}`}
                    onClick={() => { pause(); seek(m.at); onMarker?.(m.id) }}
                    className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-amber-400"
                    style={{ left: `${(m.at / d) * 100}%` }}
                  />
                </TooltipTrigger>
                <TooltipContent>{m.label ?? clock(m.at)}</TooltipContent>
              </Tooltip>
            ))}
          </div>
          <div className="@container flex items-center gap-3">
            <Button size="icon" variant="ghost" className="text-white hover:bg-white/15 hover:text-white" onClick={() => (playing ? pause() : play())} aria-label={playing ? "Pause" : "Play"}>
              {playing ? <PauseIcon /> : <PlayIcon />}
            </Button>
            <span data-testid="time" className="text-sm whitespace-nowrap tabular-nums">{`${clock(time)} / ${clock(d)}`}</span>
            {chapter && <span className="hidden truncate text-sm text-white/80 @md:inline">· {chapter}</span>}
            <div className="ml-auto flex shrink-0 items-center gap-1">
              <Button
                variant="ghost" size="sm" data-testid="speed" onClick={nextSpeed}
                aria-label={`Speed ${speed}×, click for ${SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]}×`}
                className="min-w-14 tabular-nums text-white hover:bg-white/15 hover:text-white"
              >
                {speed}×
              </Button>
              {hasLines && (
                <Button
                  size="icon" variant="ghost" data-testid="cc" onClick={toggleCc} aria-pressed={cc}
                  aria-label={cc ? "Turn captions off (c)" : "Turn captions on (c)"}
                  className={cn("text-white hover:bg-white/15 hover:text-white", cc && "bg-white/25")}
                >
                  <CaptionsIcon />
                </Button>
              )}
              <Button size="icon" variant="ghost" data-testid="fullscreen" onClick={toggleFull} aria-label={full ? "Exit full screen (f)" : "Full screen (f)"} className="text-white hover:bg-white/15 hover:text-white">
                {full ? <MinimizeIcon /> : <MaximizeIcon />}
              </Button>
            </div>
          </div>
        </div>
        {overlay}
      </div>
    </div>
  )
}

/** Paused frame: click to mark a spot, drag to mark a box, click a mark again to remove it. Frame-pixel coordinates. */
function MarkLayer({ marks, onChange, size: [W, H] }: { marks: Mark[]; onChange: (m: Mark[]) => void; size: [number, number] }) {
  const svg = useRef<SVGSVGElement>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const [draft, setDraft] = useState<Mark | null>(null)
  const pt = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }
  }
  const box = (a: { x: number; y: number }, b: { x: number; y: number }): Mark =>
    ({ x: Math.round(Math.min(a.x, b.x)), y: Math.round(Math.min(a.y, b.y)), w: Math.round(Math.abs(a.x - b.x)), h: Math.round(Math.abs(a.y - b.y)) })
  return (
    <svg
      ref={svg}
      data-testid="mark-layer"
      viewBox={`0 0 ${W} ${H}`}
      className="absolute inset-0 size-full cursor-crosshair touch-none"
      onPointerDown={(e) => { start.current = pt(e); svg.current!.setPointerCapture(e.pointerId) }}
      onPointerMove={(e) => { if (start.current) { const b = box(start.current, pt(e)); setDraft(b.w > 16 || b.h > 16 ? b : null) } }}
      onPointerUp={(e) => {
        const s = start.current
        start.current = null
        setDraft(null)
        if (!s) return
        const p = pt(e), b = box(s, p)
        if (b.w > 16 && b.h > 16) return onChange([...marks, b])
        const hit = marks.findIndex((m) => (m.w || m.h ? p.x >= m.x && p.x <= m.x + m.w && p.y >= m.y && p.y <= m.y + m.h : Math.hypot(p.x - m.x, p.y - m.y) < 44))
        onChange(hit >= 0 ? marks.filter((_, i) => i !== hit) : [...marks, { x: Math.round(p.x), y: Math.round(p.y), w: 0, h: 0 }])
      }}
    >
      {marks.map((m, i) => m.w || m.h
        ? <rect key={i} data-testid="mark" x={m.x} y={m.y} width={m.w} height={m.h} rx={14} className="fill-warning/15 stroke-warning" strokeWidth={6} />
        : <circle key={i} data-testid="mark" cx={m.x} cy={m.y} r={30} className="fill-warning/20 stroke-warning" strokeWidth={6} />)}
      {draft && <rect x={draft.x} y={draft.y} width={draft.w} height={draft.h} rx={14} className="fill-warning/10 stroke-warning" strokeWidth={4} strokeDasharray="14 10" />}
    </svg>
  )
}
