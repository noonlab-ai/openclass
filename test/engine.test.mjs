import { describe, it, expect } from "vitest";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildLesson } from "../engine/build.mjs";

const fresh = () => {
  const tmp = mkdtempSync(join(tmpdir(), "oc-eng-"));
  cpSync("examples/lora-math", tmp, { recursive: true });
  return join(tmp, "lessons/01-math-tour");
};

describe("engine", () => {
  it("builds the example lesson", async () => {
    const dir = fresh();
    const r = await buildLesson(dir);
    expect(r.failed).toEqual([]);
    expect(r.built).toEqual(["formula", "spectrum", "grid", "landscape", "outer"]);
    const p = JSON.parse(readFileSync(join(dir, "project.json"), "utf8"));
    expect(p.duration).toBe(70);
    expect(p.scenes.find((s) => s.id === "outer")).toMatchObject({ start: 57, end: 70 });
  }, 120_000);

  it("accepts a relative lesson path", async () => {
    const dir = fresh();
    const { relative } = await import("node:path");
    const r = await buildLesson(relative(process.cwd(), dir), { scene: "formula" });
    expect(r.failed).toEqual([]);
  }, 60_000);

  it("scene build error is reported, not thrown", async () => {
    const dir = fresh();
    const p = JSON.parse(readFileSync(join(dir, "project.json"), "utf8"));
    p.scenes.push({ id: "bad", start: 0, end: 1 });
    writeFileSync(join(dir, "project.json"), JSON.stringify(p));
    mkdirSync(join(dir, "scenes/bad"));
    writeFileSync(join(dir, "scenes/bad/build.mjs"), 'throw new Error("kaboom in scene");\n');
    const r = await buildLesson(dir, { scene: "bad" });
    expect(r.built).toEqual([]);
    expect(r.failed[0].id).toBe("bad");
    expect(r.failed[0].error).toContain("kaboom in scene");
  }, 60_000);

  it("thumbnail renders one frame and records it", async () => {
    const dir = fresh();
    const { thumbnail } = await import("../engine/still.mjs");
    const file = await thumbnail(dir, "outer", 300);
    expect(file).toBe(join(dir, "thumbnail.png"));
    const png = readFileSync(file);
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(1920); // full size: it is also the poster on the large player
    expect(JSON.parse(readFileSync(join(dir, "project.json"), "utf8")).thumbnail).toEqual({ scene: "outer", frame: 300 });
  }, 60_000);
});
