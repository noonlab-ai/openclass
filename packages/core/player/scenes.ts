// Scene loading for the browser player (ported from Ribbler Studio's player, minus sfx, endings and platforms).
import type { CanvasKit, ManagedSkottieAnimation } from "canvaskit-wasm/full"
import type { LessonFiles, SceneDef } from "./types"

export type Scene = SceneDef & { anim: ManagedSkottieAnimation | null; error?: string; pending?: boolean }

/** Fonts are shared by every scene; Skottie matches the embedded family names. */
export async function loadFonts(files: LessonFiles, names: string[]): Promise<Record<string, ArrayBuffer>> {
  const out: Record<string, ArrayBuffer> = {}
  await Promise.all(names.map(async (f) => {
    const r = await fetch(files.font(f))
    if (r.ok) out[`font:${f}`] = await r.arrayBuffer()
  }))
  return out
}

/** Fetch, trying again when the connection drops. Null when it stays down. */
async function get(url: string): Promise<Response | null> {
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((r) => setTimeout(r, i * 1000))
    try { return await fetch(url) } catch { /* no connection */ }
  }
  return null
}

export async function loadScene(ck: CanvasKit, files: LessonFiles, def: SceneDef, fonts: Record<string, ArrayBuffer>): Promise<Scene> {
  const scene: Scene = { ...def, anim: null }
  const res = await get(files.scene(def.id))
  if (!res) return { ...scene, error: "This scene could not be loaded." }
  if (!res.ok) return { ...scene, error: "This scene is not built yet." }
  let doc: { assets?: { p?: string; layers?: unknown; e?: number }[] }
  try {
    doc = await res.json()
  } catch {
    return { ...scene, error: "This scene could not be loaded." }
  }
  const assets: Record<string, ArrayBuffer> = { ...fonts }
  const { asset } = files
  if (asset) await Promise.all((doc.assets ?? []).filter((a) => a.p && !a.layers && !a.e && !a.p.startsWith("data:")).map(async (a) => {
    const r = await get(asset(def.id, a.p!))
    if (r?.ok) assets[a.p!] = await r.arrayBuffer()
  }))
  const anim = ck.MakeManagedAnimation(JSON.stringify(doc), assets)
  return anim ? { ...scene, anim } : { ...scene, error: "This scene could not be loaded." }
}

/** Loads scenes in the background, two at a time: the one at the current time first, then what follows, then the rest. */
export function streamScenes(defs: SceneDef[], load: (def: SceneDef) => Promise<Scene>, time: () => number, onLoad: (s: Scene) => void) {
  const scenes: Scene[] = defs.map((d) => ({ ...d, anim: null, pending: true }))
  const asked = new Set<number>()
  let stopped = false
  const ask = async (i: number) => {
    asked.add(i)
    const s = await load(defs[i]).catch((): Scene => ({ ...defs[i], anim: null, error: "This scene could not be loaded." }))
    if (stopped) return s.anim?.delete()
    scenes[i] = s
    onLoad(s)
  }
  const next = () => {
    const at = Math.max(0, defs.findIndex((d) => time() < d.end))
    for (let k = 0; k < defs.length; k++) { const i = (at + k) % defs.length; if (!asked.has(i)) return i }
    return -1
  }
  const run = async () => { for (let i; !stopped && (i = next()) >= 0;) await ask(i) }
  void run(); void run()
  return {
    scenes,
    /** The picture needs this scene now: do not wait for a free slot. */
    need: (s: Scene) => { const i = scenes.indexOf(s); if (i >= 0 && !asked.has(i)) void ask(i) },
    stop: () => { stopped = true; scenes.forEach((s) => s.anim?.delete()) },
  }
}

export const sceneAt = (scenes: Scene[], t: number) => scenes.find((s) => t >= s.start && t < s.end) ?? scenes[scenes.length - 1]

/** The scene's local frame for a lesson time, clamped to its animation. */
export function localFrame(scene: Scene, t: number) {
  const a = scene.anim!
  const last = Math.max(0, a.duration() * a.fps() - 1)
  return Math.min(last, Math.max(0, (t - scene.start) * a.fps()))
}
