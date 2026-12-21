import { test, expect } from "@playwright/test";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { E2E_HOME } from "./home.mjs";
import { giveVoice } from "../voiced.mjs";
import { openPackage } from "../../packages/core/package.mjs";

test("Export saves the course as an .oclass file that opens", async ({ page }) => {
  const dir = join(E2E_HOME, "voiced");
  cpSync(join(E2E_HOME, "lora-math"), dir, { recursive: true });
  const course = JSON.parse(readFileSync(join(dir, "course.json"), "utf8"));
  writeFileSync(join(dir, "course.json"), JSON.stringify({ ...course, title: "Voiced copy" }));
  giveVoice(join(dir, "lessons/01-math-tour"));
  await page.goto("/c/voiced/01-math-tour");
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export" }).click();
  const file = await saved;
  expect(file.suggestedFilename()).toBe("voiced.oclass");
  await expect(page.getByText("Exported 1 lesson")).toBeVisible();
  const bytes = readFileSync(await file.path());
  expect(bytes.subarray(0, 2).toString()).toBe("PK");
  expect(() => openPackage(new Uint8Array(bytes))).not.toThrow();
});

test("Export says why when no lesson is finished", async ({ page }) => {
  await page.goto("/c/lora-math/01-math-tour");
  await page.getByRole("button", { name: "Export" }).click();
  await expect(page.getByText("Could not export this course")).toBeVisible();
  await expect(page.getByText(/it has no voice/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Export" })).toBeEnabled();
});

for (const scheme of ["dark", "light"] as const) {
  test(`the app follows the system's ${scheme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/");
    await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${scheme}\\b`));
  });
}
