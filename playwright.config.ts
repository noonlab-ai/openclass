import { defineConfig } from "@playwright/test";
import { E2E_PORT } from "./test/e2e/home.mjs";

export default defineConfig({
  testDir: "test/e2e",
  workers: 1,
  timeout: 60_000,
  use: { baseURL: `http://localhost:${E2E_PORT}`, viewport: { width: 1440, height: 900 } },
  webServer: { command: "node test/e2e/serve.mjs", url: `http://localhost:${E2E_PORT}/api/courses`, reuseExistingServer: false, timeout: 60_000 },
});
