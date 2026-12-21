// npm "prepare": a git install (npm i -g github:lasharela/openclass) has no built app; build it once.
// npm has already installed the workspaces (app, packages/core) from the root lock file at this point.
import { existsSync } from "node:fs";
import { execSync } from "node:child_process";
if (!existsSync("app/dist/index.html") && existsSync("app/package.json")) {
  console.log("openclass: building the app (first install only)…");
  execSync("npm run build", { stdio: "inherit" });
}
