// npm "prepare": a git install (npm i -g github:noonlab-ai/openclass) has no built app; build it once.
import { existsSync } from "node:fs";
import { execSync } from "node:child_process";
if (!existsSync("app/dist/index.html") && existsSync("app/package.json")) {
  console.log("openclass: building the app (first install only)…");
  // During a global install npm skips the workspaces (app, packages/core), and passes "global" on to the npm we call.
  const env = { ...process.env, npm_config_global: "false", npm_config_location: "project" };
  if (!existsSync("node_modules/vite") || !existsSync("node_modules/@openclass/core"))
    execSync("npm install --ignore-scripts --include=dev --no-audit --no-fund", { stdio: "inherit", env });
  execSync("npm run build", { stdio: "inherit", env });
}
