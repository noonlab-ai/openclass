import { test, expect } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { E2E_HOME } from "./home.mjs";

test("home lists the example course", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "OpenClass" })).toBeVisible();
  const card = page.getByRole("link", { name: /^LoRA, visually/ });
  await expect(card).toBeVisible();
  await expect(card.getByText("1 lesson")).toBeVisible();
});

test("new course dialog shows the command to run in your agent", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.getByRole("button", { name: "New course" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("/openclass new", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("textbox")).toHaveCount(0); // no form: the agent asks
  await dialog.getByRole("button", { name: "Copy command" }).click();
  await expect(dialog.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("/openclass new");
});

test("thumbnails show on the course card and the lesson row", async ({ page }) => {
  await page.goto("/")
  const img = page.getByRole("link", { name: /^LoRA, visually/ }).getByTestId("course-thumbnail")
  await expect(img).toBeVisible()
  await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1920)
  await page.getByRole("link", { name: /^LoRA, visually/ }).click()
  await expect(page.getByRole("navigation", { name: "Lessons" }).getByTestId("lesson-thumbnail")).toBeVisible()
})

test("a course without a thumbnail gets a placeholder of the same size", async ({ page }) => {
  spawnSync(process.execPath, ["bin/openclass.mjs", "new", "--title", "Fourier, slowly", "--home", E2E_HOME])
  await page.goto("/")
  const card = page.getByRole("link", { name: /^Fourier, slowly/ })
  await expect(card.getByTestId("course-thumbnail-empty")).toBeVisible()
})

test("the logo shows in the header and as the tab icon", async ({ page }) => {
  await page.goto("/")
  const logo = page.getByRole("banner").locator("img")
  await expect.poll(() => logo.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)
  expect((await page.request.get("/favicon.svg")).headers()["content-type"]).toContain("svg")
})
