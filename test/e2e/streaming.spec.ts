import { test, expect } from "@playwright/test";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { E2E_HOME } from "./home.mjs";
import { giveVoice } from "../voiced.mjs";

const LESSON = "/c/lora-math/01-math-tour";
const project = async (request: import("@playwright/test").APIRequestContext) =>
  (await (await request.get("/files/lora-math/lessons/01-math-tour/project.json")).json()) as { scenes: { id: string; start: number; end: number }[] };

test("a lesson plays before its later scenes arrive, waits for a late one, then goes on", async ({ page, request }) => {
  const [, second] = (await project(request)).scenes;
  let release = () => {};
  const late = new Promise<void>((r) => { release = r });
  await page.route(`**/scenes/${second.id}/lottie.json*`, async (route) => { await late; await route.continue() });
  await page.goto(`${LESSON}?t=${second.start - 1.5}`);
  await expect(page.locator('[data-ready="1"]')).toBeVisible(); // the second scene is still on its way
  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.getByTestId("waiting")).toBeVisible();
  const held = await page.getByTestId("time").textContent();
  await page.waitForTimeout(1500);
  expect(await page.getByTestId("time").textContent()).toBe(held); // time stands still
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  release();
  await expect(page.getByTestId("waiting")).toHaveCount(0);
  await expect.poll(() => page.getByTestId("time").textContent()).not.toBe(held);
});

test("pausing while a scene is late stays paused when it arrives", async ({ page, request }) => {
  const [, second] = (await project(request)).scenes;
  let release = () => {};
  const late = new Promise<void>((r) => { release = r });
  await page.route(`**/scenes/${second.id}/lottie.json*`, async (route) => { await late; await route.continue() });
  await page.goto(`${LESSON}?t=${second.start - 1}`);
  await expect(page.locator('[data-ready="1"]')).toBeVisible();
  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.getByTestId("waiting")).toBeVisible();
  await page.getByRole("button", { name: "Pause" }).click();
  release();
  const at = await page.getByTestId("time").textContent();
  await page.waitForTimeout(1200);
  expect(await page.getByTestId("time").textContent()).toBe(at);
  await expect(page.getByRole("button", { name: "Play" })).toBeVisible();
});

test("the voice starts while the whole track is still downloading", async ({ page }) => {
  const dir = join(E2E_HOME, "voiced");
  cpSync(join(E2E_HOME, "lora-math"), dir, { recursive: true });
  const course = JSON.parse(readFileSync(join(dir, "course.json"), "utf8"));
  writeFileSync(join(dir, "course.json"), JSON.stringify({ ...course, title: "Voiced copy" }));
  giveVoice(join(dir, "lessons/01-math-tour"));
  let streamed = false;
  await page.route("**/voice.wav*", async (route) => {
    if (route.request().resourceType() === "media") { streamed = true; await route.continue() }
    // the other request, for the whole track, never finishes
  });
  await page.goto("/c/voiced/01-math-tour");
  await expect(page.locator('[data-ready="1"]')).toBeVisible();
  await page.getByRole("button", { name: "Play" }).click();
  await expect(page.getByTestId("time")).toHaveText(/^0:0[2-9] /);
  expect(streamed).toBe(true);
});
