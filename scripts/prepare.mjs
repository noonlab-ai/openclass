// npm "prepare": a git install (npm i -g github:noonlab-ai/openclass) has no built app; build it once.
import { existsSync } from "node:fs";
import { execSync } from "node:child_process";
if (!existsSync("app/dist/index.html") && existsSync("app/package.json")) {
  console.log("openclass: building the app (first install only)…");
  execSync("npm --prefix app install --no-audit --no-fund && npm --prefix app run build", { stdio: "inherit" });
}
