import { beforeAll, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { unzipSync, zipSync } from "fflate";
import { listCourses, readCourse } from "../core/home.mjs";
import { questionContext } from "../core/context.mjs";
import { exportCourse, importCourse } from "../core/oclass.mjs";
import { checkLesson, familyName } from "../engine/check.mjs";
import { layout, writeWav } from "../engine/layout.mjs";
import { FONTS, LIMITS, pngSize, validateLottie, validateManifest } from "../packages/core/format.mjs";
import { openPackage } from "../packages/core/package.mjs";

const tmp = (n) => mkdtempSync(join(tmpdir(), `oc-${n}-`));
const readJson = (f) => JSON.parse(readFileSync(f, "utf8"));
const LESSON = "01-math-tour";

/** A home whose one course has the example lesson, with a (beeping) voice, plus an unfinished second lesson. */
function makeHome() {
  const home = tmp("exp"), cdir = join(home, "lora-math"), dir = join(cdir, "lessons", LESSON);
  cpSync("examples/lora-math", cdir, { recursive: true });
  const project = readJson(join(dir, "project.json"));
  const s = project.scenes[0], rate = 24000;
  writeWav(join(dir, "scenes", s.id, "voice.wav"), Float32Array.from({ length: rate }, (_, i) => Math.sin(i / 5) * 0.5), rate);
  writeFileSync(join(dir, "scenes", s.id, "voice.json"), JSON.stringify({ text: "One thing. Then another.", seconds: 1 }));
  layout(dir, project);
  writeFileSync(join(dir, "project.json"), JSON.stringify(project));
  const course = readJson(join(cdir, "course.json"));
  course.lessons = [{ ...course.lessons.find((l) => l.id === LESSON), description: "The maths." }, { id: "02-next", title: "Next" }];
  course.published = { id: "c1", url: "https://example.test/c/c1", lessons: { [LESSON]: "l1", "02-next": "l2" } };
  writeFileSync(join(cdir, "course.json"), JSON.stringify(course));
  return { home, cdir, dir };
}

let made, file, result, entries;
beforeAll(async () => {
  made = makeHome();
  file = join(tmp("out"), "course.oclass");
  const before = readdirSync(made.dir, { recursive: true }).sort().join();
  const project = readFileSync(join(made.dir, "project.json"), "utf8");
  result = await exportCourse(made.home, "lora-math", { out: file });
  expect(readdirSync(made.dir, { recursive: true }).sort().join()).toBe(before); // the creator's folder is untouched
  expect(readFileSync(join(made.dir, "project.json"), "utf8")).toBe(project);
  entries = unzipSync(readFileSync(file));
}, 60_000);

/** The exported file with some entries changed (null = removed), as bytes. */
const changed = (edits) => {
  const all = { ...entries };
  for (const [name, v] of Object.entries(edits)) {
    if (v === null) delete all[name];
    else all[name] = v instanceof Uint8Array ? v : Buffer.from(typeof v === "string" ? v : JSON.stringify(v));
  }
  return zipSync(all, { level: 1 });
};
const at = (n) => `lessons/${LESSON}/${n}`;
const entry = (n) => JSON.parse(Buffer.from(entries[n]).toString());
const importing = (bytes) => {
  const home = tmp("imp"), f = join(home, ".in.oclass");
  writeFileSync(f, bytes);
  let error = null;
  try { importCourse(home, f); } catch (e) { error = e; }
  return { error, left: readdirSync(home).filter((n) => n !== ".in.oclass") };
};

describe("export", () => {
  it("packs the finished lesson, and says why the other is left out", () => {
    expect(result.lessons).toEqual([LESSON]);
    expect(result.skipped).toEqual([{ id: "02-next", problems: ["no description", "it is not built yet"] }]);
    const scenes = entry(at("project.json")).scenes.map((s) => at(`scenes/${s.id}/lottie.json`));
    expect(Object.keys(entries).sort()).toEqual(["manifest.json", at("project.json"), at("timing.json"), at("voice.mp3"), at("thumbnail.png"), ...scenes].sort());
  });

  it("the voice becomes an MP3, the picture is full size, private fields and other lessons' ids stay out", () => {
    expect(entry(at("project.json")).audio).toBe("voice.mp3");
    expect(entries[at("voice.mp3")].length).toBeLessThan(readFileSync(join(made.dir, "voice.wav")).length / 4);
    expect(pngSize(entries[at("thumbnail.png")])).toEqual([1920, 1080]);
    expect(entry(at("project.json"))).not.toHaveProperty("voice");
    expect(entry("manifest.json").published.lessons).toEqual({ [LESSON]: "l1" });
  });

  it("the same course gives the same bytes", async () => {
    const again = join(tmp("out"), "b.oclass");
    await exportCourse(made.home, "lora-math", { out: again });
    expect(readFileSync(again).equals(readFileSync(file))).toBe(true);
  });

  it("picks a free name, and leaves no half-written file behind when it fails", async () => {
    const cwd = tmp("cwd");
    writeFileSync(join(cwd, "lora-math.oclass"), "mine");
    expect((await exportCourse(made.home, "lora-math", { cwd })).file).toBe(join(resolve(cwd), "lora-math-2.oclass"));
    expect(readFileSync(join(cwd, "lora-math.oclass"), "utf8")).toBe("mine");
    const empty = tmp("cwd");
    await expect(exportCourse(made.home, "lora-math", { lesson: "02-next", cwd: empty })).rejects.toThrow(/no lesson is finished[\s\S]*not built/);
    expect(readdirSync(empty)).toEqual([]);
  });
});

describe("import", () => {
  it("adds the course: it plays, passes the checks, and the agent can answer about a moment without a script", async () => {
    const home = tmp("imp");
    const r = importCourse(home, file);
    const course = readCourse(home, r.slug);
    expect(course.lessons).toMatchObject([{ id: LESSON, status: "built", captions: true }]);
    const dir = join(home, r.slug, "lessons", LESSON);
    expect((await checkLesson(dir)).problems).toEqual([]);
    expect(existsSync(join(dir, "script.md"))).toBe(false);
    expect(questionContext(home, r.slug, LESSON, 1).script).toBe("One thing. Then another.");
    expect(readJson(join(home, r.slug, "course.json")).published).toEqual({ id: "c1", url: "https://example.test/c/c1", lessons: { [LESSON]: "l1" } });
    // and it can be shared again, unchanged
    const again = join(tmp("out"), "c.oclass");
    await exportCourse(home, r.slug, { out: again });
    expect(readFileSync(again).equals(readFileSync(file))).toBe(true);
  }, 60_000);

  it("never touches a course that is already there", () => {
    const home = tmp("imp"), a = importCourse(home, file).slug;
    writeFileSync(join(home, a, "mine.txt"), "mine");
    expect(importCourse(home, file).slug).toBe(`${a}-2`);
    expect(existsSync(join(home, a, "mine.txt"))).toBe(true);
    expect(listCourses(home)).toHaveLength(2);
  });

  const scene = () => entry(at("project.json")).scenes[0].id;
  const doc = (f) => { const n = at(`scenes/${scene()}/lottie.json`), d = entry(n); f(d); return { [n]: d }; };
  const manifest = (f) => { const m = entry("manifest.json"); f(m); return { "manifest.json": m }; };
  const project = (f) => { const p = entry(at("project.json")); f(p); return { [at("project.json")]: p }; };
  const hostile = {
    "not a zip": [() => Buffer.from("hello"), /not an OpenClass course file/],
    "a cut-off file": [() => readFileSync(file).subarray(0, 4000), /not an OpenClass course file|damaged/],
    "a zip of something else": [() => zipSync({ "a.txt": Buffer.from("a") }), /not an OpenClass course file/],
    "a path that leaves the folder": [() => changed({ "../../evil.txt": "x" }), /does not belong/],
    "a path that leaves the lesson": [() => changed({ [at("../../../evil.json")]: "x" }), /does not belong/],
    "an absolute path": [() => changed({ "/tmp/evil": "x" }), /does not belong/],
    "a program": [() => changed({ [at(`scenes/${scene()}/build.mjs`)]: "process.exit()" }), /does not belong/],
    "a lesson id with a path": [() => changed(manifest((m) => { m.lessons[0].id = "../x"; })), /no valid id/],
    "a scene id with a path": [() => changed(project((p) => { p.scenes[0].id = "../../x"; })), /no valid id/],
    "a newer format": [() => changed(manifest((m) => { m.version = 99; })), /newer OpenClass/],
    "an unknown label": [() => changed(manifest((m) => { m.labels = ["Spam"]; })), /not one of the labels/],
    "a missing voice": [() => changed({ [at("voice.mp3")]: null }), /voice\.mp3 is missing/],
    "a web page called voice.mp3": [() => changed({ [at("voice.mp3")]: "<html>" }), /not an MP3/],
    "a script called thumbnail.png": [() => changed({ [at("thumbnail.png")]: "<svg onload=alert(1)>" }), /not a PNG/],
    "audio from elsewhere": [() => changed(project((p) => { p.audio = "https://evil.test/a.mp3"; })), /does not name voice\.mp3/],
    "a scene missing": [() => changed({ [at(`scenes/${scene()}/lottie.json`)]: null }), /lottie\.json is missing/],
    "broken JSON": [() => changed({ [at("project.json")]: "{" }), /not valid JSON/],
    "code inside an animation": [() => changed(doc((d) => { d.layers[0].ks.o = { a: 0, k: 100, x: "var $bm_rt = fetch('//evil.test')" }; })), /expression/],
    "a picture from elsewhere": [() => changed(doc((d) => { d.assets = [{ id: "i", w: 1, h: 1, u: "https://evil.test/", p: "a.png", e: 0 }]; })), /not embedded/],
    "an SVG picture": [() => changed(doc((d) => { d.assets = [{ id: "i", w: 1, h: 1, u: "", p: "data:image/svg+xml;base64,PHN2Zz4=", e: 1 }]; })), /not embedded/],
    "a font from elsewhere": [() => changed(doc((d) => { d.fonts = { list: [{ fName: "x", fFamily: "Geist", fPath: "https://evil.test/f.ttf" }] }; })), /font is loaded from elsewhere/],
    "an animation of the wrong length": [() => changed(doc((d) => { d.op = 1e9; })), /not as long as its scene/],
    "a file over the limit": [() => changed({ [at("quiz.json")]: new Uint8Array(LIMITS.fileBytes + 1) }), /larger than 25 MB/],
  };
  for (const [name, [make, why]] of Object.entries(hostile)) {
    it(`refuses ${name}, and leaves nothing behind`, () => {
      const { error, left } = importing(make());
      expect(error?.message ?? "imported!").toMatch(why);
      expect(left).toEqual([]);
    });
  }

  it("checks what is really inside, not the size the file claims", () => {
    // A zip whose directory says the manifest is tiny: the reader must not trust it into unpacking something huge.
    const bytes = Buffer.from(zipSync({ "manifest.json": Buffer.from(" ".repeat(5_000_000)) }));
    const dir = bytes.indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
    bytes.writeUInt32LE(10, dir + 24);
    expect(() => openPackage(bytes)).toThrow();
  });
});

describe("the format", () => {
  it("knows exactly the fonts OpenClass ships", () => {
    const files = readdirSync("fonts").filter((f) => f.endsWith(".ttf")).sort();
    expect(Object.keys(FONTS).sort()).toEqual(files);
    for (const f of files) { const b = readFileSync(join("fonts", f)); expect([f, FONTS[f]]).toEqual([f, familyName(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))]); }
  });

  it("reads a file nested very deeply without crashing", () => {
    const deep = {}; let o = deep;
    for (let i = 0; i < 200_000; i++) o = o.a = {};
    o.x = "code()";
    expect(validateLottie({ w: 1920, h: 1080, fr: 30, ip: 0, op: 30, layers: [deep] }, { fps: 30, seconds: 1 })).toEqual(["the animation contains an expression (code)"]);
  });

  it("names every problem of a manifest at once", () => {
    expect(validateManifest({ format: "openclass", version: 1, title: "", labels: ["Math", "Math"], lessons: [{ id: "a" }, { id: "a", title: "x", description: "y", duration: 1 }] })).toEqual([
      "the course has no title", "a label is listed twice", "a: no title", "a: no description", "a: no length", 'lesson "a" is listed twice',
    ]);
  });
});

describe("the commands", () => {
  const oc = (home, ...args) => spawnSync(process.execPath, ["bin/openclass.mjs", ...args, "--home", home], { encoding: "utf8" });
  it("export, then import into another home", () => {
    const out = join(tmp("out"), "x.oclass"), home = tmp("imp");
    const e = oc(made.home, "export", "lora-math", "--out", out);
    expect([e.status, e.stdout]).toEqual([0, expect.stringMatching(/✓ 1 lesson, [\d.]+ MB[\s\S]*left out, not finished:\n- 02-next: no description; it is not built yet/)]);
    const i = oc(home, "import", out);
    expect([i.status, i.stdout]).toEqual([0, expect.stringContaining("1 lesson")]);
    expect(oc(home, "list").stdout).toContain(`${LESSON}  built`);
    expect(oc(home, "import", join(home, "nothing.oclass")).status).toBe(1);
  });
});
