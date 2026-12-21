// Courses as single files: `openclass export` writes a `.oclass`, `openclass import` adds one to the home folder.
// The file format itself lives in packages/core/package.mjs; this is the part that touches the disk.
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { FORMAT, LIMITS, SIZE, VERSION, lessonInfoProblems, pngSize, sizeProblems, sniff, validId, validateLottie, validateManifest, validateProject, validateTiming } from "../packages/core/format.mjs";
import { PackageError, openPackage, packer } from "../packages/core/package.mjs";
import { NotFound, slugify, validSlug } from "./home.mjs";

const json = (x) => JSON.stringify(x, null, 2) + "\n";
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
const readJson = (f, name) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { throw new PackageError([`${name} is missing or not valid JSON`]); } };

/** base, base-2, base-3 … : the first that `taken` says is free. */
function free(base, taken) {
  for (let n = 1; ; n++) { const name = n === 1 ? base : `${base}-${n}`; if (!taken(name)) return name; }
}

/**
 * One finished lesson as package files. Reads the creator's folder and never changes it.
 * @returns {Promise<{ files: { path: string, bytes: Uint8Array }[], duration: number, notes: string[] }>}
 * @throws {PackageError} with every reason the lesson is not finished
 */
async function packLesson(dir, info) {
  if (!existsSync(join(dir, "project.json"))) throw new PackageError([...lessonInfoProblems(info), "it is not built yet"]);
  const problems = lessonInfoProblems(info), notes = [];
  const source = readJson(join(dir, "project.json"), "project.json");
  const project = { ...pick(source ?? {}, ["title", "fps", "size", "duration", "fonts", "thumbnail"]), audio: "voice.mp3" };
  project.fps ??= 30;
  project.size ??= SIZE;
  project.fonts ??= [];
  project.scenes = Array.isArray(source?.scenes) ? source.scenes.map((s) => pick(s ?? {}, ["id", "title", "start", "end"])) : [];
  const shape = validateProject(project);
  if (shape.length) throw new PackageError([...problems, ...shape]);

  const { checkLesson } = await import("../engine/check.mjs");
  problems.push(...(await checkLesson(dir)).problems);
  const files = [];
  const add = (path, content) => files.push({ path, bytes: typeof content === "string" ? Buffer.from(content) : content });
  for (const s of project.scenes) {
    const f = join(dir, "scenes", s.id, "lottie.json");
    if (!existsSync(f)) continue; // checkLesson has said so
    const bytes = readFileSync(f);
    let doc;
    try { doc = JSON.parse(bytes.toString("utf8")); } catch { continue; }
    problems.push(...validateLottie(doc, { fps: project.fps, seconds: s.end - s.start }).map((x) => `${s.id}: ${x}`));
    add(`scenes/${s.id}/lottie.json`, bytes);
  }

  const timing = join(dir, "timing.json");
  if (existsSync(timing)) {
    const lines = readJson(timing, "timing.json")?.lines;
    const kept = { lines: Array.isArray(lines) ? lines.map((l) => pick(l ?? {}, ["text", "start", "end"])) : [] };
    problems.push(...validateTiming(kept));
    add("timing.json", json(kept));
  } else problems.push("it has no captions (run openclass voice)");

  // Audio names come from project.json, so accept a plain file name only.
  const audio = typeof source.audio === "string" && /^[\w-]+\.(mp3|wav)$/i.test(source.audio) ? join(dir, source.audio) : null;
  if (!audio || !existsSync(audio)) problems.push("it has no voice (run openclass voice)");
  else if (problems.length === 0) {
    if (/\.wav$/i.test(audio)) {
      const { encodeMp3 } = await import("../engine/mp3.mjs");
      const { readWav } = await import("../engine/layout.mjs");
      const wav = readWav(audio);
      add("voice.mp3", await encodeMp3(wav.audio, wav.rate));
    } else {
      const bytes = readFileSync(audio);
      if (sniff(bytes) !== "mp3") problems.push(`${source.audio} is not an MP3`);
      add("voice.mp3", bytes);
    }
  }

  const picture = join(dir, "thumbnail.png");
  if (!existsSync(picture)) problems.push("it has no picture (run openclass thumb)");
  else if (problems.length === 0) {
    let bytes = readFileSync(picture);
    if (sniff(bytes) !== "png") problems.push("thumbnail.png is not a PNG");
    else if (pngSize(bytes).join() !== SIZE.join()) {
      // Pictures saved before they were full size: draw this one again, in the package only.
      const t = source.thumbnail;
      if (t && project.scenes.some((s) => s.id === t.scene) && Number.isFinite(t.frame)) {
        const { framePng } = await import("../engine/still.mjs");
        bytes = await framePng(dir, t.scene, t.frame);
      } else notes.push("its picture is small, and the scene it came from is gone; run openclass thumb for a sharp one");
    }
    add("thumbnail.png", bytes);
  }
  const quiz = join(dir, "quiz.json");
  if (existsSync(quiz)) add("quiz.json", readFileSync(quiz)); // checkLesson checked it
  add("project.json", json(project));

  problems.push(...sizeProblems(files.map((f) => ({ path: f.path, size: f.bytes.length }))));
  if (problems.length) throw new PackageError(problems);
  return { files, duration: project.duration, notes };
}

/**
 * Write the finished lessons of a course (or one lesson) to a `.oclass` file.
 * @param {{ lesson?: string, out?: string, cwd?: string }} options out: the file to write (replaced if it exists);
 *   without it, a free name in cwd
 * @returns {Promise<{ file: string, bytes: number, lessons: string[], skipped: { id: string, problems: string[] }[], notes: string[] }>}
 */
export async function exportCourse(home, slug, { lesson, out, cwd = process.cwd() } = {}) {
  if (!validSlug(slug) || !existsSync(join(home, slug, "course.json"))) throw new NotFound(`course "${slug}"`);
  const cdir = join(home, slug), course = readJson(join(cdir, "course.json"), "course.json");
  let infos = (Array.isArray(course?.lessons) ? course.lessons : []).filter((l) => l && typeof l === "object");
  if (lesson) {
    infos = infos.filter((l) => l.id === lesson);
    if (!infos.length) throw new NotFound(`lesson "${lesson}"`);
  }
  if (!infos.length) throw new Error("this course has no lessons yet");

  const base = lesson ? `${slug}-${lesson}` : slug;
  const file = out ? resolve(out) : join(resolve(cwd), `${free(base, (n) => existsSync(join(resolve(cwd), `${n}.oclass`)))}.oclass`);
  if (existsSync(file) && statSync(file).isDirectory()) throw new Error(`${file} is a folder; give a file name`);
  if (!existsSync(dirname(file))) throw new Error(`the folder ${dirname(file)} does not exist`);
  const part = `${file}.${process.pid}.part`;
  const fd = openSync(part, "w");
  let open = true, content = 0;
  const lessons = [], skipped = [], notes = [];
  try {
    const zip = packer((chunk) => writeSync(fd, chunk));
    const add = (path, bytes) => {
      content += bytes.length;
      if (content > LIMITS.courseBytes) throw new Error(`the course is larger than ${LIMITS.courseBytes / 1024 ** 3} GB; export its lessons one by one`);
      zip.add(path, bytes);
    };
    for (const info of infos) {
      const id = String(info.id);
      try {
        if (!validId(info.id)) throw new PackageError(["its id is not valid"]);
        const r = await packLesson(join(cdir, "lessons", id), info);
        for (const f of r.files) add(`lessons/${id}/${f.path}`, f.bytes);
        lessons.push({ ...pick(info, ["id", "title", "description"]), duration: r.duration });
        notes.push(...r.notes.map((n) => `${id}: ${n}`));
      } catch (e) {
        if (!(e instanceof PackageError)) throw e;
        skipped.push({ id, problems: e.problems });
      }
    }
    if (!lessons.length) throw new Error(`no lesson is finished, so there is nothing to export\n${skipped.map((s) => `  ${s.id}: ${s.problems.join("; ")}`).join("\n")}`);
    const manifest = { format: FORMAT, version: VERSION, ...pick(course, ["title", "description", "language", "labels"]), lessons };
    if (course.published?.id) {
      const ids = course.published.lessons ?? {};
      manifest.published = { ...pick(course.published, ["id", "url"]), lessons: pick(ids, lessons.map((l) => l.id)) };
    }
    const problems = validateManifest(manifest);
    if (problems.length) throw new Error(`course.json needs fixing first:\n${problems.map((p) => `  ${p}`).join("\n")}`);
    const picture = join(cdir, "thumbnail.png");
    if (existsSync(picture)) {
      const bytes = readFileSync(picture);
      if (sniff(bytes) === "png" && bytes.length <= LIMITS.fileBytes) add("thumbnail.png", bytes);
      else notes.push("the course's own picture was left out: it is not a PNG, or it is too large");
    }
    add("manifest.json", Buffer.from(json(manifest)));
    zip.end();
    closeSync(fd);
    open = false;
    renameSync(part, file);
  } catch (e) {
    if (open) closeSync(fd);
    rmSync(part, { force: true });
    throw e;
  }
  return { file, bytes: statSync(file).size, lessons: lessons.map((l) => l.id), skipped, notes };
}

/**
 * Add a `.oclass` file (from anyone) to the home folder. Everything is checked before the course appears, and an
 * existing course is never touched: the import gets a new folder name.
 * @returns {{ slug: string, title: string, lessons: number }}
 */
export function importCourse(home, file) {
  if (!existsSync(file) || !statSync(file).isFile()) throw new NotFound(`file "${file}"`);
  if (statSync(file).size > LIMITS.courseBytes) throw new Error(`the file is larger than ${LIMITS.courseBytes / 1024 ** 3} GB`);
  const pack = openPackage(readFileSync(file)), m = pack.manifest;
  const tmp = mkdtempSync(join(home, ".import-"));
  try {
    for (const { id } of m.lessons) {
      const dir = join(tmp, "lessons", id);
      for (const [path, bytes] of pack.lesson(id).files) {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), bytes);
      }
    }
    const picture = pack.thumbnail();
    if (picture) writeFileSync(join(tmp, "thumbnail.png"), picture);
    writeFileSync(join(tmp, "course.json"), json({
      title: m.title, description: m.description ?? "", kind: "generated", created: new Date().toISOString().slice(0, 10),
      ...pick(m, ["language", "labels", "published"]),
      lessons: m.lessons.map((l) => pick(l, ["id", "title", "description"])),
    }));
    const slug = free(slugify(m.title), (n) => existsSync(join(home, n)));
    renameSync(tmp, join(home, slug));
    return { slug, title: m.title, lessons: m.lessons.length };
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
}
