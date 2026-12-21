// Render frames of a scene to PNG, headless: how the agent looks at its own work.
// Output: <lesson>/.stills/<scene>-f<N>.png, or <scene>-sheet.png with {sheet: true}.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { canvasKit, loadLesson, loadScene } from "./lib.mjs";

/** frames: LOCAL frames; empty = 6 evenly spaced. @returns {Promise<string[]>} PNG paths */
export async function stills(dir, sceneId, frames = [], { sheet = false, scale = sheet ? 0.33 : 0.5 } = {}) {
  const ck = await canvasKit();
  const { project, fonts } = loadLesson(dir);
  if (!project.scenes?.some((s) => s.id === sceneId)) throw new Error(`no scene "${sceneId}" in project.json`);
  const { anim, error } = loadScene(ck, dir, sceneId, fonts);
  if (!anim) throw new Error(`${sceneId}: ${error}`);
  const [W, H] = project.size ?? [1920, 1080];
  const last = Math.max(0, Math.round(anim.duration() * anim.fps()) - 1);
  const list = frames.length ? frames.map((n) => Math.min(last, Math.max(0, Math.round(n)))) : Array.from({ length: 6 }, (_, i) => Math.round((last * i) / 5));
  const out = join(dir, ".stills");
  mkdirSync(out, { recursive: true });
  const w = Math.round(W * scale), h = Math.round(H * scale);
  const BG = ck.Color(244, 243, 239, 1);
  const frame = (f) => {
    const s = ck.MakeSurface(w, h);
    const c = s.getCanvas();
    c.clear(BG);
    anim.seekFrame(f);
    anim.render(c, ck.LTRBRect(0, 0, w, h));
    s.flush();
    return s;
  };
  const files = [];
  if (!sheet) {
    for (const f of list) {
      const s = frame(f);
      const file = join(out, `${sceneId}-f${f}.png`);
      writeFileSync(file, s.makeImageSnapshot().encodeToBytes());
      s.delete();
      files.push(file);
    }
  } else {
    const gap = 16, label = 40;
    const s = ck.MakeSurface(list.length * w + (list.length + 1) * gap, h + label + gap * 2);
    const c = s.getCanvas();
    c.clear(ck.Color(220, 216, 206, 1));
    const tf = ck.Typeface.MakeTypefaceFromData(Object.values(fonts)[0]);
    const font = new ck.Font(tf, 22), paint = new ck.Paint();
    paint.setColor(ck.Color(27, 23, 38, 1));
    paint.setAntiAlias(true);
    list.forEach((f, i) => {
      const fs = frame(f), img = fs.makeImageSnapshot(), x = gap + i * (w + gap);
      c.drawImage(img, x, gap + label);
      c.drawText(`frame ${f}`, x, gap + 26, paint, font);
      img.delete();
      fs.delete();
    });
    s.flush();
    const file = join(out, `${sceneId}-sheet.png`);
    writeFileSync(file, s.makeImageSnapshot().encodeToBytes());
    files.push(file);
  }
  anim.delete();
  return files;
}

/** One LOCAL frame of a scene at full size, as PNG bytes. Writes nothing. */
export async function framePng(dir, sceneId, frame) {
  const ck = await canvasKit();
  const { project, fonts } = loadLesson(dir);
  const { anim, error } = loadScene(ck, dir, sceneId, fonts);
  if (!anim) throw new Error(`${sceneId}: ${error}`);
  const [w, h] = project.size ?? [1920, 1080];
  const last = Math.max(0, Math.round(anim.duration() * anim.fps()) - 1);
  const s = ck.MakeSurface(w, h), c = s.getCanvas();
  c.clear(ck.Color(244, 243, 239, 1));
  anim.seekFrame(Math.min(last, Math.max(0, Math.round(frame))));
  anim.render(c, ck.LTRBRect(0, 0, w, h));
  s.flush();
  const bytes = Buffer.from(s.makeImageSnapshot().encodeToBytes());
  s.delete(); anim.delete();
  return bytes;
}

/** The lesson's thumbnail: one LOCAL frame of a scene at full size (it is also the player's poster) → <lesson>/thumbnail.png; recorded in project.json. */
export async function thumbnail(dir, sceneId, frame) {
  const [file] = await stills(dir, sceneId, [frame], { scale: 1 });
  const out = join(dir, "thumbnail.png");
  writeFileSync(out, readFileSync(file));
  const pj = join(dir, "project.json");
  const project = JSON.parse(readFileSync(pj, "utf8"));
  project.thumbnail = { scene: sceneId, frame: Math.round(frame) };
  writeFileSync(pj, JSON.stringify(project, null, 2) + "\n");
  return out;
}

/** The frame a question was asked at (960×540), with the learner's marks drawn on it → questions/<qid>/marked.png. */
export async function markedStill(home, slug, q) {
  const dir = join(home, slug, "lessons", q.lesson);
  const scene = q.context?.scene;
  if (!scene) throw new Error("the question has no scene");
  const ck = await canvasKit();
  const { project, fonts } = loadLesson(dir);
  const { anim, error } = loadScene(ck, dir, scene, fonts);
  if (!anim) throw new Error(`${scene}: ${error}`);
  const [W, H] = project.size ?? [1920, 1080], k = 0.5;
  const frame = Math.min(Math.round(anim.duration() * anim.fps()) - 1, Math.max(0, Math.round((q.context.sceneAt ?? 0) * anim.fps())));
  const surface = ck.MakeSurface(W * k, H * k), c = surface.getCanvas();
  c.clear(ck.Color(244, 243, 239, 1));
  anim.seekFrame(frame);
  anim.render(c, ck.LTRBRect(0, 0, W * k, H * k));
  const paint = new ck.Paint();
  paint.setAntiAlias(true);
  paint.setStyle(ck.PaintStyle.Stroke);
  paint.setStrokeWidth(4);
  paint.setColor(ck.Color(232, 150, 20, 1));
  for (const m of q.marks ?? []) {
    if (m.w > 4 && m.h > 4) c.drawRRect(ck.RRectXY(ck.LTRBRect(m.x * k, m.y * k, (m.x + m.w) * k, (m.y + m.h) * k), 8, 8), paint);
    else c.drawCircle(m.x * k, m.y * k, 22, paint);
  }
  surface.flush();
  const out = join(home, slug, "questions", q.id, "marked.png");
  writeFileSync(out, surface.makeImageSnapshot().encodeToBytes());
  surface.delete(); anim.delete();
  return out;
}
