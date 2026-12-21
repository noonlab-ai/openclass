// The local OpenClass server: JSON API, course files, fonts, CanvasKit, server-sent events and the built app.
// No framework, no dependencies. Listens on 127.0.0.1 only.
import http from "node:http";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir, tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createCourse, listCourses, readCourse, validSlug } from "../core/home.mjs";
import { addQuestion, listenerAlive, listQuestions, requestVideo } from "../core/inbox.mjs";
import { readQuiz } from "../core/quiz.mjs";

const PKG = fileURLToPath(new URL("..", import.meta.url));
const CANVASKIT = dirname(createRequire(import.meta.url).resolve("canvaskit-wasm/full"));
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".ttf": "font/ttf", ".wasm": "application/wasm", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".mp4": "video/mp4", ".md": "text/markdown; charset=utf-8",
};

/** Resolve `rel` (URL-encoded, from the request path) under `base`; null if it escapes or does not exist. */
function under(base, rel) {
  let decoded;
  try { decoded = decodeURIComponent(rel); } catch { return null; }
  if (decoded.includes("\0")) return null;
  const root = resolve(base);
  const p = resolve(root, "." + sep + decoded);
  if (p !== root && !p.startsWith(root + sep)) return null;
  return existsSync(p) && statSync(p).isFile() ? p : null;
}

function sendFile(req, res, file) {
  const size = statSync(file).size, type = TYPES[extname(file).toLowerCase()] || "application/octet-stream";
  const r = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
  if (r) {
    const start = r[1] ? +r[1] : 0, end = r[2] ? Math.min(+r[2], size - 1) : size - 1;
    res.writeHead(206, { "Content-Type": type, "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes", "Content-Length": end - start + 1 });
    createReadStream(file, { start, end }).pipe(res);
  } else {
    res.writeHead(200, { "Content-Type": type, "Content-Length": size, "Cache-Control": "no-cache" });
    createReadStream(file).pipe(res);
  }
}

const readBody = (req) => new Promise((ok, bad) => {
  let s = "";
  req.on("data", (c) => { s += c; if (s.length > 1e6) bad(new Error("body too large")); });
  req.on("end", () => { try { ok(s ? JSON.parse(s) : {}); } catch { bad(Object.assign(new Error("invalid JSON"), { status: 400 })); } });
});

/** The course folder as the learner knows it: ~/OpenClass when it is under their home. */
const shown = (home) => { const h = homedir(); return home === h ? "~" : home.startsWith(h + sep) ? "~/" + home.slice(h.length + 1) : home; };

/** Run `openclass export --json` on its own: drawing pictures and encoding voices would block this server. */
const runExport = (home, slug, out) => new Promise((ok, bad) => {
  execFile(process.execPath, [join(PKG, "bin", "openclass.mjs"), "export", slug, "--out", out, "--json", "--home", home], { maxBuffer: 16e6 }, (e, stdout, stderr) => {
    if (e) return bad(Object.assign(new Error(stderr.trim().replace(/^✗ /, "") || e.message), { status: 422 }));
    try { ok(JSON.parse(stdout)); } catch (err) { bad(err); }
  });
});

/** Snapshot of every question's status, keyed "<course>/<id>". */
function snapshot(home) {
  const m = new Map();
  for (const c of listCourses(home)) for (const q of listQuestions(home, c.slug)) m.set(`${c.slug}/${q.id}`, { course: c.slug, id: q.id, lesson: q.lesson, status: q.status, video: q.video ?? null });
  return m;
}

export async function startServer({ home, port = 3360, appDir = join(PKG, "app", "dist"), pollMs = 1000 } = {}) {
  const clients = new Set();
  const exports = new Map(); // id → { dir, file, name }: made, waiting to be downloaded once
  const drop = (id) => { const x = exports.get(id); if (x) { exports.delete(id); rmSync(x.dir, { recursive: true, force: true }); } };
  let snap = snapshot(home), alive = listenerAlive(home);
  const broadcast = (ev, data) => { for (const c of clients) c.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`); };
  const timer = setInterval(() => {
    let now;
    try { now = snapshot(home); } catch { return; } // never let one bad folder stop the server
    for (const [k, v] of now) if (snap.get(k)?.status !== v.status || snap.get(k)?.video !== v.video) broadcast("question", v);
    snap = now;
    const a = listenerAlive(home);
    if (a !== alive) { alive = a; broadcast("listener", { alive }); }
    for (const c of clients) c.write(": ping\n\n");
  }, pollMs);

  const server = http.createServer(async (req, res) => {
    const json = (code, x) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(x)); };
    // Local only: refuse other Host names (DNS rebinding) and cross-site or non-JSON writes (a web page posting a "question").
    const local = (h) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(h ?? "");
    if (!local(req.headers.host)) return json(403, { error: "forbidden host" });
    if (req.method !== "GET" && req.method !== "HEAD") {
      const origin = req.headers.origin;
      if (origin && !local(origin.replace(/^https?:\/\//i, ""))) return json(403, { error: "cross-site request refused" });
      if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) return json(415, { error: "send JSON" });
    }
    try {
      const raw = (req.url ?? "/").split("?")[0];
      const url = new URL(req.url ?? "/", "http://x");
      const m = (re) => raw.match(re);
      let k;
      if (raw === "/api/courses" && req.method === "GET") return json(200, listCourses(home));
      if (raw === "/api/courses" && req.method === "POST") {
        const b = await readBody(req);
        try { return json(201, { slug: createCourse(home, { title: b.title, description: b.description }) }); } catch (e) { return json(400, { error: e.message }); }
      }
      if ((k = m(/^\/api\/courses\/([^/]+)$/)) && req.method === "GET") return json(200, readCourse(home, k[1]));
      if ((k = m(/^\/api\/courses\/([^/]+)\/export$/)) && req.method === "POST") {
        readCourse(home, k[1]);
        const id = randomUUID(), dir = mkdtempSync(join(tmpdir(), "openclass-export-")), file = join(dir, `${k[1]}.oclass`);
        exports.set(id, { dir, file, name: `${k[1]}.oclass` });
        try {
          const r = await runExport(home, k[1], file);
          return json(200, { url: `/api/exports/${id}`, lessons: r.lessons, skipped: r.skipped, notes: r.notes });
        } catch (e) { drop(id); throw e; }
      }
      if ((k = m(/^\/api\/exports\/([^/]+)$/)) && req.method === "GET") {
        const x = exports.get(k[1]);
        if (!x || !existsSync(x.file)) return json(404, { error: "this export was already downloaded; export again" });
        res.writeHead(200, { "Content-Type": "application/zip", "Content-Length": statSync(x.file).size, "Content-Disposition": `attachment; filename="${x.name}"` });
        res.on("close", () => drop(k[1]));
        return createReadStream(x.file).pipe(res);
      }
      if ((k = m(/^\/api\/courses\/([^/]+)\/lessons\/([^/]+)\/project$/))) {
        readCourse(home, k[1]);
        const f = under(join(home, k[1], "lessons"), `${k[2]}/project.json`);
        return f ? sendFile(req, res, f) : json(404, { error: "lesson has no project.json yet" });
      }
      if ((k = m(/^\/api\/courses\/([^/]+)\/lessons\/([^/]+)\/quiz$/))) {
        readCourse(home, k[1]);
        // 200 = a valid quiz, 404 = none, 422 = quiz.json is broken (the player then shows no quiz)
        const f = under(join(home, k[1], "lessons"), `${k[2]}/quiz.json`);
        if (!f) return json(404, { error: "lesson has no quiz" });
        const { quiz, problems } = readQuiz(dirname(f));
        return quiz ? json(200, quiz) : json(422, { error: "quiz.json is not valid (run openclass check)", problems });
      }
      if ((k = m(/^\/api\/courses\/([^/]+)\/questions$/))) {
        readCourse(home, k[1]);
        if (req.method === "GET") return json(200, listQuestions(home, k[1], url.searchParams.get("lesson") || undefined));
        if (req.method === "POST") {
          const b = await readBody(req);
          try { return json(201, addQuestion(home, k[1], { lesson: b.lesson, at: b.at, text: b.text, marks: b.marks })); } catch (e) { return json(e.status ?? 400, { error: e.message }); }
        }
      }
      if ((k = m(/^\/api\/courses\/([^/]+)\/questions\/([^/]+)\/video$/)) && req.method === "POST") {
        readCourse(home, k[1]);
        return json(200, requestVideo(home, k[1], k[2]));
      }
      if (raw === "/api/listener") return json(200, { alive: listenerAlive(home), home: shown(home) });
      if (raw === "/api/events") {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
        res.write(`event: listener\ndata: ${JSON.stringify({ alive })}\n\n`);
        clients.add(res);
        req.on("close", () => clients.delete(res));
        return;
      }
      if (raw.startsWith("/api/")) return json(404, { error: "not found" });
      if ((k = m(/^\/files\/([^/]+)\/(.+)$/))) {
        const f = validSlug(k[1]) ? under(join(home, k[1]), k[2]) : null;
        return f ? sendFile(req, res, f) : json(404, { error: "not found" });
      }
      if ((k = m(/^\/fonts\/(.+)$/))) { const f = under(join(PKG, "fonts"), k[1]); return f ? sendFile(req, res, f) : json(404, { error: "not found" }); }
      if ((k = m(/^\/canvaskit\/(.+)$/))) { const f = under(CANVASKIT, k[1]); return f ? sendFile(req, res, f) : json(404, { error: "not found" }); }
      if (raw.startsWith("/files/")) return json(404, { error: "not found" });
      // the app: a built asset, or index.html for client-side routes
      const asset = raw !== "/" && under(appDir, raw.slice(1));
      if (asset) return sendFile(req, res, asset);
      const index = join(appDir, "index.html");
      if (existsSync(index)) return sendFile(req, res, index);
      res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("The OpenClass app is not built yet. Run: npm run build");
    } catch (e) {
      if (!res.headersSent) json(e.status ?? (e.name === "NotFound" ? 404 : 500), { error: e.message });
    }
  });

  const listen = (p) => new Promise((ok, bad) => {
    server.once("error", bad);
    server.listen(p, "127.0.0.1", () => { server.off("error", bad); ok(server.address().port); });
  });
  let actual;
  for (let p = port; ; p++) {
    try { actual = await listen(p); break; } catch (e) { if (e.code !== "EADDRINUSE" || port === 0 || p > port + 50) throw e; }
  }
  return {
    url: `http://localhost:${actual}`,
    port: actual,
    close: () => { clearInterval(timer); for (const c of clients) c.end(); for (const id of [...exports.keys()]) drop(id); server.close(); },
  };
}
