import { test, expect, type Page } from "@playwright/test";
import { cpSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { E2E_HOME, connect } from "./home.mjs";

/** Share of canvas pixels that differ from paper #F4F3EF. */
async function inkShare(page: Page) {
  const png = await page.locator("canvas").screenshot();
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width; c.height = img.height;
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 244) + Math.abs(d[i + 1] - 243) + Math.abs(d[i + 2] - 239) > 30) n++;
    return n / (d.length / 4);
  }, png.toString("base64"));
}

test("draws the example", async ({ page }) => {
  await page.goto("/c/lora-math/01-math-tour?t=30");
  await expect(page.locator('[data-ready="1"]')).toBeVisible();
  expect(await inkShare(page)).toBeGreaterThan(0.02);
});

test("time format is m:ss", async ({ page }) => {
  await page.goto("/c/lora-math/01-math-tour?t=30");
  await expect(page.locator('[data-ready="1"]')).toBeVisible();
  await expect(page.getByTestId("time")).toHaveText(/^\d+:\d\d \/ 1:10$/);
  await expect(page.getByTestId("time")).toHaveText("0:30 / 1:10");
});

test("broken scene shows message, others still draw", async ({ page }) => {
  const src = join(E2E_HOME, "lora-math"), dst = join(E2E_HOME, "broken-copy");
  cpSync(src, dst, { recursive: true });
  const cj = JSON.parse(readFileSync(join(dst, "course.json"), "utf8"));
  writeFileSync(join(dst, "course.json"), JSON.stringify({ ...cj, title: "Broken copy" }));
  writeFileSync(join(dst, "lessons/01-math-tour/scenes/grid/lottie.json"), "{not json");
  await page.goto("/c/broken-copy/01-math-tour?t=30");
  await expect(page.getByText("This scene could not be loaded")).toBeVisible();
  await page.goto("/c/broken-copy/01-math-tour?t=5");
  await expect(page.locator('[data-ready="1"]')).toBeVisible();
  await expect(page.getByText("This scene could not be loaded")).toHaveCount(0);
  expect(await inkShare(page)).toBeGreaterThan(0.02);
});

test("controls sit on the video and show the chapters on the timeline", async ({ page }) => {
  await page.goto("/c/lora-math/01-math-tour?t=30");
  const video = page.getByTestId("video");
  await expect(video.getByRole("button", { name: "Play" })).toBeVisible();
  await expect(video.getByTestId("chapter-tick")).toHaveCount(4); // 5 chapters → 4 boundaries
});

test("the lesson thumbnail is the poster until playback starts", async ({ page }) => {
  await page.goto("/c/lora-math/01-math-tour");
  await expect(page.getByTestId("poster")).toBeVisible();
  await page.getByTestId("video").getByRole("button", { name: "Play" }).click();
  await expect(page.getByTestId("poster")).toBeHidden();
});

test("chapters show watched, playing now and not yet; watched is remembered", async ({ page }) => {
  await page.goto("/c/lora-math/01-math-tour?t=11.5");
  const ch = (name: string) => page.getByRole("navigation", { name: "Chapters" }).getByRole("button", { name: new RegExp(name) });
  await expect(ch("Formula")).toHaveAttribute("data-state", "current");
  await expect(ch("Spectrum")).toHaveAttribute("data-state", "todo");
  await expect(page.locator("[data-ready]")).toBeVisible();
  await page.getByTestId("video").getByRole("button", { name: "Play" }).click();
  await expect(ch("Formula")).toHaveAttribute("data-state", "watched", { timeout: 8000 });
  await expect(ch("Spectrum")).toHaveAttribute("data-state", "current");
  await page.goto("/c/lora-math/01-math-tour?t=20"); // remembered after a reload
  await expect(ch("Formula")).toHaveAttribute("data-state", "watched");
});

test("jumping past a chapter does not mark it watched", async ({ page }) => {
  await page.goto("/c/lora-math/01-math-tour");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const nav = page.getByRole("navigation", { name: "Chapters" });
  await nav.getByRole("button", { name: /Outer/ }).click();
  await expect(nav.getByRole("button", { name: /Outer/ })).toHaveAttribute("data-state", "current");
  await expect(nav.getByRole("button", { name: /Grid/ })).toHaveAttribute("data-state", "todo");
});

test("switching lessons starts the next one from the beginning", async ({ page }) => {
  const c = join(E2E_HOME, "two-lessons");
  cpSync(join(E2E_HOME, "lora-math"), c, { recursive: true });
  cpSync(join(c, "lessons/01-math-tour"), join(c, "lessons/02-again"), { recursive: true });
  writeFileSync(join(c, "course.json"), JSON.stringify({ title: "Two lessons", lessons: [{ id: "01-math-tour", title: "First" }, { id: "02-again", title: "Second" }] }));
  await page.goto("/c/two-lessons/01-math-tour?t=30");
  await expect(page.getByTestId("time")).toContainText("0:30");
  await page.getByRole("navigation", { name: "Lessons" }).getByRole("link", { name: /Second/ }).click();
  await expect(page).toHaveURL(/02-again$/);
  await expect(page.getByTestId("time")).toContainText("0:00 /");
});

test("while playing, the controls hide after a few still seconds and come back on mouse move", async ({ page }) => {
  await page.goto("/c/lora-math/01-math-tour?t=2");
  await expect(page.locator("[data-ready]")).toBeVisible();
  const video = page.getByTestId("video");
  const controls = page.getByTestId("controls");
  await video.getByRole("button", { name: "Play" }).click();
  const box = (await video.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(controls).toHaveAttribute("data-shown", "1");
  await expect(controls).toHaveAttribute("data-shown", "0", { timeout: 5000 }); // mouse rests on the video
  await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2);
  await expect(controls).toHaveAttribute("data-shown", "1");
});

test("the controls hide after pressing play even if the mouse never moves again", async ({ page }) => {
  await page.goto("/c/lora-math/01-math-tour?t=2");
  await expect(page.locator("[data-ready]")).toBeVisible();
  await page.getByTestId("video").getByRole("button", { name: "Play" }).click();
  await expect(page.getByTestId("controls")).toHaveCSS("opacity", "0", { timeout: 5000 }); // really invisible, not just flagged
});

test("speed: the button steps 1× → 1.25× → 1.5× → 2×, time runs twice as fast at 2×, and the speed is remembered", async ({ page }) => {
  await page.goto("/c/lora-math/01-math-tour?t=2");
  await expect(page.locator("[data-ready]")).toBeVisible();
  const speed = page.getByTestId("speed");
  await expect(speed).toHaveText("1×");
  for (const s of ["1.25×", "1.5×", "2×"]) { await speed.click(); await expect(speed).toHaveText(s); }
  await page.getByTestId("video").getByRole("button", { name: "Play" }).click();
  await expect(page.getByTestId("time")).toHaveText(/^0:0[2-3] \//);
  await page.waitForTimeout(2500);
  await page.getByTestId("video").getByRole("button", { name: "Pause" }).click();
  const s = Number((await page.getByTestId("time").textContent())!.match(/^0:(\d\d)/)![1]);
  expect(s).toBeGreaterThanOrEqual(6); // 2 s + 2.5 s × 2 ≈ 7 (at 1× it would be ≤ 5)
  await page.reload();
  await expect(page.locator("[data-ready]")).toBeVisible();
  await expect(page.getByTestId("speed")).toHaveText("2×");
  await page.getByTestId("speed").click();
  await expect(page.getByTestId("speed")).toHaveText("0.75×"); // wraps round
});

test("full screen by the button and by f; f typed in the Ask box does not toggle it", async ({ page }) => {
  connect();
  await page.goto("/c/lora-math/01-math-tour?t=2");
  await expect(page.locator("[data-ready]")).toBeVisible();
  const isFull = () => page.evaluate(() => document.fullscreenElement?.getAttribute("data-testid") ?? null);
  await page.getByTestId("fullscreen").click();
  await expect.poll(isFull).toBe("player");
  await expect(page.getByTestId("player")).toHaveAttribute("data-full", "1");
  await page.keyboard.press("f");
  await expect.poll(isFull).toBe(null);
  await page.locator("body").click({ position: { x: 2, y: 2 } });
  await page.keyboard.press("f");
  await expect.poll(isFull).toBe("player");
  await page.keyboard.press("f");
  await expect.poll(isFull).toBe(null);
  await page.getByLabel(/Ask about this moment/).fill("");
  await page.getByLabel(/Ask about this moment/).press("f");
  await expect(page.getByLabel(/Ask about this moment/)).toHaveValue("f");
  expect(await isFull()).toBe(null);
});

/** A copy of the example course whose lesson has (or has not) a timing.json with two spoken lines. */
function courseWithTiming(slug: string, withTiming: boolean) {
  const dst = join(E2E_HOME, slug);
  cpSync(join(E2E_HOME, "lora-math"), dst, { recursive: true });
  const cj = JSON.parse(readFileSync(join(dst, "course.json"), "utf8"));
  writeFileSync(join(dst, "course.json"), JSON.stringify({ ...cj, title: slug }));
  const lines = [
    { scene: "a", id: "a1", text: "First spoken line.", start: 2, end: 4 },
    { scene: "a", id: "a2", text: "Second spoken line.", start: 4.2, end: 6 },
  ];
  if (withTiming) writeFileSync(join(dst, "lessons/01-math-tour/timing.json"), JSON.stringify({ total: 70, scenes: [], lines, words: [] }));
}

test("captions: CC toggles the current line, the line follows the time, and it is remembered", async ({ page }) => {
  courseWithTiming("cc-on", true);
  await page.goto("/c/cc-on/01-math-tour?t=3");
  await expect(page.locator("[data-ready]")).toBeVisible();
  const cc = page.getByTestId("cc"), cap = page.getByTestId("caption");
  await expect(cc).toHaveAttribute("aria-pressed", "false"); // default off
  await expect(cap).toHaveCount(0);
  await cc.click();
  await expect(cc).toHaveAttribute("aria-pressed", "true");
  await expect(cap).toHaveText("First spoken line.");
  // sits above the controls and does not take clicks
  await expect(cap).toBeVisible();
  const c = (await cap.boundingBox())!, bar = (await page.getByTestId("controls").locator("[data-testid=time]").boundingBox())!;
  expect(c.y + c.height).toBeLessThan(bar.y);
  await expect(cap.locator("xpath=..")).toHaveCSS("pointer-events", "none");
  // scrub to the second line, into the gap after it (0.6 s grace), then well after it
  await page.goto("/c/cc-on/01-math-tour?t=5");
  await expect(page.getByTestId("caption")).toHaveText("Second spoken line.");
  await page.goto("/c/cc-on/01-math-tour?t=6.4");
  await expect(page.getByTestId("caption")).toHaveText("Second spoken line.");
  await page.goto("/c/cc-on/01-math-tour?t=7");
  await expect(page.getByTestId("caption")).toHaveCount(0);
  await page.goto("/c/cc-on/01-math-tour?t=1");
  await expect(page.getByTestId("caption")).toHaveCount(0);
  await expect(page.getByTestId("cc")).toHaveAttribute("aria-pressed", "true"); // remembered across loads
  await page.getByTestId("cc").click();
  await page.reload();
  await expect(page.getByTestId("cc")).toHaveAttribute("aria-pressed", "false");
});

test("captions: the c key toggles them, but not while typing in the Ask box", async ({ page }) => {
  connect();
  courseWithTiming("cc-key", true);
  await page.goto("/c/cc-key/01-math-tour?t=3");
  await expect(page.locator("[data-ready]")).toBeVisible();
  await page.locator("body").click({ position: { x: 2, y: 2 } });
  await page.keyboard.press("c");
  await expect(page.getByTestId("caption")).toHaveText("First spoken line.");
  await page.keyboard.press("Control+c");
  await expect(page.getByTestId("caption")).toHaveCount(1);
  await page.keyboard.press("c");
  await expect(page.getByTestId("caption")).toHaveCount(0);
  await page.getByLabel(/Ask about this moment/).press("c");
  await expect(page.getByLabel(/Ask about this moment/)).toHaveValue("c");
  await expect(page.getByTestId("cc")).toHaveAttribute("aria-pressed", "false");
});

test("captions: no CC button for a lesson without timing.json, and in full screen the text still shows", async ({ page }) => {
  courseWithTiming("cc-none", false);
  await page.goto("/c/cc-none/01-math-tour?t=3");
  await expect(page.locator("[data-ready]")).toBeVisible();
  await expect(page.getByTestId("fullscreen")).toBeVisible();
  await expect(page.getByTestId("cc")).toHaveCount(0);
  await page.keyboard.press("c");
  await expect(page.getByTestId("caption")).toHaveCount(0);
  courseWithTiming("cc-full", true);
  await page.goto("/c/cc-full/01-math-tour?t=3");
  await expect(page.locator("[data-ready]")).toBeVisible();
  await page.getByTestId("cc").click();
  const size = () => page.getByTestId("caption").evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const small = await size();
  await page.getByTestId("fullscreen").click();
  await expect(page.getByTestId("player")).toHaveAttribute("data-full", "1");
  await expect(page.getByTestId("caption")).toHaveText("First spoken line.");
  expect(await size()).toBeGreaterThan(small); // scales with the video
});

test("on a phone the time stays on one line and the controls fit", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/c/lora-math/01-math-tour?t=30");
  await expect(page.locator('[data-ready="1"]')).toBeVisible();
  expect((await page.getByTestId("time").boundingBox())!.height).toBeLessThan(26);
  const video = (await page.getByTestId("video").boundingBox())!, full = (await page.getByTestId("fullscreen").boundingBox())!;
  expect(full.x + full.width).toBeLessThanOrEqual(video.x + video.width);
});
