// Scene loading for the browser player (ported from Ribbler Studio's player, minus sfx, endings and platforms).
import type { CanvasKit, ManagedSkottieAnimation } from "canvaskit-wasm/full"
import type { LessonFiles, SceneDef } from "./types"

export type Scene = SceneDef & { anim: ManagedSkottieAnimation | null; error?: string }

/** Fonts are shared by every scene; Skottie matches the embedded family names. */
export async function loadFonts(files: LessonFiles, names: string[]): Promise<Record<string, ArrayBuffer>> {
  const out: Record<string, ArrayBuffer> = {}
  await Promise.all(names.map(async (f) => {
    const r = await fetch(files.font(f))
    if (r.ok) out[`font:${f}`] = await r.arrayBuffer()
  }))
  return out
}

export async function loadScene(ck: CanvasKit, files: LessonFiles, def: SceneDef, fonts: Record<string, ArrayBuffer>): Promise<Scene> {
  const scene: Scene = { ...def, anim: null }
  const res = await fetch(files.scene(def.id))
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
    const r = await fetch(asset(def.id, a.p!))
    if (r.ok) assets[a.p!] = await r.arrayBuffer()
  }))
  const anim = ck.MakeManagedAnimation(JSON.stringify(doc), assets)
  return anim ? { ...scene, anim } : { ...scene, error: "This scene could not be loaded." }
}

export const sceneAt = (scenes: Scene[], t: number) => scenes.find((s) => t >= s.start && t < s.end) ?? scenes[scenes.length - 1]

/** The scene's local frame for a lesson time, clamped to its animation. */
export function localFrame(scene: Scene, t: number) {
  const a = scene.anim!
  const last = Math.max(0, a.duration() * a.fps() - 1)
  return Math.min(last, Math.max(0, (t - scene.start) * a.fps()))
}
