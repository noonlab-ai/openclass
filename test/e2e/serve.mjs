// A fresh home for the e2e run (wiped on start), served on E2E_PORT. Tests find it at E2E_HOME.
import { rmSync } from "node:fs";
import { E2E_HOME, E2E_PORT } from "./home.mjs";
rmSync(E2E_HOME, { recursive: true, force: true });
process.env.OPENCLASS_HOME = E2E_HOME;
const { homeDir } = await import("../../core/home.mjs");
const { startServer } = await import("../../server/server.mjs");
const { url } = await startServer({ home: homeDir(), port: E2E_PORT, pollMs: 300 });
console.log(`e2e server ${url}`);
