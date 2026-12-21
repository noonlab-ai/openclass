// `.oclass` files: a zip with a manifest and each lesson's animations, voice, captions, picture and quiz.
// Works on bytes only (no file system), so the app, the command and the website read and write the same way.
import { strFromU8, strToU8, unzipSync, Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { LIMITS, sizeProblems, sniff, validateLottie, validateManifest, validateProject, validateQuiz, validateTiming } from "./format.mjs";

/** The file cannot be used; `problems` says why, one plain sentence each. */
export class PackageError extends Error {
  constructor(problems) { super(problems.join("\n")); this.name = "PackageError"; this.problems = problems; }
}

/**
 * Write a package piece by piece: write(chunk) gets the bytes in order, so a big course never sits in memory whole.
 * The same content always gives the same bytes.
 */
export function packer(write) {
  const zip = new Zip((err, chunk) => { if (err) throw err; write(chunk); });
  return {
    add(path, content) {
      const bytes = typeof content === "string" ? strToU8(content) : content;
      const f = /\.(png|mp3)$/.test(path) ? new ZipPassThrough(path) : new ZipDeflate(path, { level: 6 });
      f.mtime = new Date(2020, 0, 1);
      zip.add(f);
      f.push(bytes, true);
    },
    end: () => zip.end(),
  };
}

const parse = (bytes, name) => {
  try { return JSON.parse(strFromU8(bytes)); } catch { throw new PackageError([`${name} is not valid JSON`]); }
};

/**
 * Open a package made by anyone. Nothing is unpacked before its name and size are known to be fine.
 * @param {Uint8Array} bytes
 * @returns {{ manifest: object, thumbnail: () => Uint8Array | null, lesson: (id: string) => { project: object, timing: object, quiz: object | null, files: Map<string, Uint8Array> } }}
 */
export function openPackage(bytes) {
  const sizes = new Map();
  const problems = [];
  try {
    unzipSync(bytes, { filter: (f) => {
      if (f.name.endsWith("/") && !f.originalSize) return false; // a folder entry, as other zip tools write
      if (sizes.has(f.name)) problems.push(`${f.name} is in the file twice`);
      sizes.set(f.name, f.originalSize);
      return false;
    } });
  } catch { throw new PackageError(["this is not an OpenClass course file, or it is damaged"]); }
  if (!sizes.has("manifest.json")) throw new PackageError(["this is not an OpenClass course file"]);
  if (problems.length) throw new PackageError(problems);
  if ([...sizes.values()].reduce((a, b) => a + b, 0) > LIMITS.courseBytes) throw new PackageError([`the course is larger than ${LIMITS.courseBytes / 1024 ** 3} GB`]);
  if (sizes.get("manifest.json") > 1024 * 1024) throw new PackageError(["the manifest is too large"]);
  const read = (want) => {
    try { return unzipSync(bytes, { filter: (f) => want(f.name) && !f.name.endsWith("/") }); } catch { throw new PackageError(["the file is damaged"]); }
  };

  const manifest = parse(read((n) => n === "manifest.json")["manifest.json"], "manifest.json");
  const bad = validateManifest(manifest);
  if (bad.length) throw new PackageError(bad);
  const ids = new Set(manifest.lessons.map((l) => l.id));
  for (const name of sizes.keys()) {
    const m = name.match(/^lessons\/([^/]+)\/(?:project\.json|timing\.json|voice\.mp3|thumbnail\.png|quiz\.json|scenes\/[a-z0-9][a-z0-9-]*\/lottie\.json)$/);
    if (name !== "manifest.json" && name !== "thumbnail.png" && !(m && ids.has(m[1]))) problems.push(`"${name}" does not belong in a course file`);
  }
  for (const id of ids) {
    const files = [...sizes].filter(([n]) => n.startsWith(`lessons/${id}/`)).map(([path, size]) => ({ path, size }));
    problems.push(...sizeProblems(files).map((x) => `${id}: ${x}`));
    for (const f of ["project.json", "timing.json", "voice.mp3", "thumbnail.png"]) if (!sizes.has(`lessons/${id}/${f}`)) problems.push(`${id}: ${f} is missing`);
  }
  if ((sizes.get("thumbnail.png") ?? 0) > LIMITS.fileBytes) problems.push("the course picture is too large");
  if (problems.length) throw new PackageError(problems);

  return {
    manifest,
    thumbnail() {
      if (!sizes.has("thumbnail.png")) return null;
      const b = read((n) => n === "thumbnail.png")["thumbnail.png"];
      if (sniff(b) !== "png") throw new PackageError(["the course picture is not a PNG"]);
      return b;
    },
    lesson(id) {
      const dir = `lessons/${id}/`;
      const files = new Map(Object.entries(read((n) => n.startsWith(dir))).map(([n, b]) => [n.slice(dir.length), b]));
      const json = (n) => parse(files.get(n), `${id}: ${n}`);
      const project = json("project.json"), timing = json("timing.json"), quiz = files.has("quiz.json") ? json("quiz.json") : null;
      const out = [...validateProject(project), ...validateTiming(timing), ...(quiz ? validateQuiz(quiz) : [])];
      if (project?.audio !== "voice.mp3") out.push("project.json does not name voice.mp3 as its audio");
      if (sniff(files.get("voice.mp3")) !== "mp3") out.push("voice.mp3 is not an MP3");
      if (sniff(files.get("thumbnail.png")) !== "png") out.push("thumbnail.png is not a PNG");
      if (!out.length) {
        const scenes = new Set(project.scenes.map((s) => `scenes/${s.id}/lottie.json`));
        for (const n of files.keys()) if (n.startsWith("scenes/") && !scenes.has(n)) out.push(`${n} is not one of the lesson's scenes`);
        for (const s of project.scenes) {
          const f = `scenes/${s.id}/lottie.json`;
          if (!files.has(f)) out.push(`${f} is missing`);
          else out.push(...validateLottie(json(f), { fps: project.fps, seconds: s.end - s.start }).map((x) => `${s.id}: ${x}`));
        }
      }
      if (out.length) throw new PackageError(out.map((x) => `${id}: ${x}`));
      return { project, timing, quiz, files };
    },
  };
}
