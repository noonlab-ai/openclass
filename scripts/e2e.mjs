// The browser tests, one Playwright run per test file, side by side: each has its own server and home.
// Arguments go to Playwright (for example: npm run e2e -- -g captions).
import { spawn } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { availableParallelism } from "node:os";

const queue = readdirSync("test/e2e").filter((f) => f.endsWith(".spec.ts"))
  .sort((a, b) => statSync(`test/e2e/${b}`).size - statSync(`test/e2e/${a}`).size) // the longest first, so none is left running alone
  .map((file, i) => ({ file, port: 3399 + i }));
const args = process.argv.slice(2);
const failed = [];

const run = ({ file, port }) => new Promise((done) => {
  let out = "";
  const p = spawn("npx", ["playwright", "test", `test/e2e/${file}`, "--pass-with-no-tests", "--output", `test-results/${file}`, ...args], { env: { ...process.env, E2E_PORT: String(port) } });
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (out += d));
  p.on("close", (code) => {
    console.log(`── ${file}\n${out.trim()}\n`);
    if (code !== 0) failed.push(file);
    done();
  });
});

const worker = async () => { for (let job; (job = queue.shift());) await run(job); };
await Promise.all(Array.from({ length: Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2))) }, worker));
console.log(failed.length ? `Failed: ${failed.join(", ")}` : "All browser tests passed");
process.exit(failed.length ? 1 : 0);
