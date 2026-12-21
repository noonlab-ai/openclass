// The course format shared by the local app, `.oclass` files and the website: labels, limits and checks.
// No file system and no network here: this runs in Node, in a Worker and in a browser.
// Every check returns a list of problems in plain words; an empty list means valid.

export const FORMAT = "openclass";
export const VERSION = 1;
export const SIZE = [1920, 1080];

const MB = 1024 * 1024;
export const LIMITS = {
  fileBytes: 25 * MB,
  lessonBytes: 60 * MB,
  courseBytes: 1024 * MB,
  lessons: 100,
  scenes: 60,
  lessonSeconds: 60 * 60,
  title: 200,
  description: 5000,
  lines: 5000,
  labels: 3,
};

export const LABELS = [
  "Programming", "Computer science", "AI and machine learning", "Math", "Physics", "Chemistry", "Biology",
  "Medicine and health", "Engineering and electronics", "Earth and space", "History", "Economics and business",
  "Languages", "Art and music", "Philosophy", "Everyday skills", "Other",
];

/** The fonts OpenClass ships (the fonts folder), and the family name scenes use for each. FiraGO weights share one name. */
export const FONTS = {
  "Caveat-Bold.ttf": "Caveat",
  "DMSerifDisplay-Regular.ttf": "DM Serif Display",
  "FiraGO-ExtraBold.ttf": "FiraGO",
  "FiraGO-Regular.ttf": "FiraGO",
  "FiraGO-SemiBold.ttf": "FiraGO",
  "Geist-ExtraBold.ttf": "Geist ExtraBold",
  "Geist-SemiBold.ttf": "Geist SemiBold",
  "Geist.ttf": "Geist",
  "JetBrainsMonoNL-Regular.ttf": "JetBrains Mono NL",
};

/** Lesson and scene ids are also folder names, so: lower case, digits and dashes only. */
export const validId = (id) => typeof id === "string" && id.length <= 80 && /^[a-z0-9][a-z0-9-]*$/.test(id);

const isObject = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const text = (x) => typeof x === "string" && x.trim().length > 0;
const number = (x) => typeof x === "number" && Number.isFinite(x);
const mb = (n) => `${Math.round(n / MB)} MB`;

/** manifest.json of a `.oclass` file. */
export function validateManifest(m) {
  if (!isObject(m) || m.format !== FORMAT) return ["this is not an OpenClass course file"];
  if (!Number.isInteger(m.version) || m.version < 1) return ["the file's format version is not valid"];
  if (m.version > VERSION) return ["this file was made with a newer OpenClass; update OpenClass and try again"];
  const problems = [];
  const p = (x) => problems.push(x);
  if (!text(m.title)) p("the course has no title");
  else if (m.title.length > LIMITS.title) p(`the course title is longer than ${LIMITS.title} characters`);
  if (m.description != null && typeof m.description !== "string") p("the course description is not text");
  else if ((m.description ?? "").length > LIMITS.description) p(`the course description is longer than ${LIMITS.description} characters`);
  if (m.language != null && !(typeof m.language === "string" && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(m.language))) p(`the language "${m.language}" is not a language code such as "en" or "ka"`);
  if (m.labels != null) {
    if (!Array.isArray(m.labels)) p("the labels are not a list");
    else {
      if (m.labels.length > LIMITS.labels) p(`there are ${m.labels.length} labels, at most ${LIMITS.labels} are allowed`);
      for (const l of m.labels) if (!LABELS.includes(l)) p(`"${l}" is not one of the labels`);
      if (new Set(m.labels).size !== m.labels.length) p("a label is listed twice");
    }
  }
  if (m.published != null && !(isObject(m.published) && text(m.published.id) && isObject(m.published.lessons ?? {}))) p("the website details are not valid");
  if (!Array.isArray(m.lessons) || !m.lessons.length) return [...problems, "the course has no lessons"];
  if (m.lessons.length > LIMITS.lessons) p(`there are ${m.lessons.length} lessons, at most ${LIMITS.lessons} are allowed`);
  const seen = new Set();
  m.lessons.forEach((l, i) => {
    if (!isObject(l) || !validId(l.id)) return p(`lesson ${i + 1} has no valid id`);
    if (seen.has(l.id)) p(`lesson "${l.id}" is listed twice`);
    seen.add(l.id);
    problems.push(...lessonInfoProblems(l).map((x) => `${l.id}: ${x}`));
    if (!number(l.duration) || l.duration <= 0) p(`${l.id}: no length`);
  });
  return problems;
}

/** What every lesson must say about itself: a title and a description. */
export function lessonInfoProblems(l) {
  const problems = [];
  if (!text(l.title)) problems.push("no title");
  else if (l.title.length > LIMITS.title) problems.push(`the title is longer than ${LIMITS.title} characters`);
  if (!text(l.description)) problems.push("no description");
  else if (l.description.length > LIMITS.description) problems.push(`the description is longer than ${LIMITS.description} characters`);
  return problems;
}

/** project.json of a packaged lesson: scenes back to back, at the size and with the fonts the player knows. */
export function validateProject(p) {
  if (!isObject(p)) return ["project.json is not valid"];
  const problems = [];
  if (!Array.isArray(p.size) || p.size[0] !== SIZE[0] || p.size[1] !== SIZE[1]) problems.push(`the size must be ${SIZE.join("×")}`);
  if (!number(p.fps) || p.fps < 1 || p.fps > 60) problems.push("the frame rate must be 1 to 60");
  if (!number(p.duration) || p.duration <= 0) problems.push("the lesson has no length");
  else if (p.duration > LIMITS.lessonSeconds) problems.push(`the lesson is longer than ${LIMITS.lessonSeconds / 60} minutes`);
  if (!Array.isArray(p.fonts)) problems.push("the fonts are not a list");
  else for (const f of p.fonts) if (!Object.hasOwn(FONTS, f)) problems.push(`"${f}" is not a font OpenClass ships`);
  if (!Array.isArray(p.scenes) || !p.scenes.length) return [...problems, "the lesson has no scenes"];
  if (p.scenes.length > LIMITS.scenes) problems.push(`there are ${p.scenes.length} scenes, at most ${LIMITS.scenes} are allowed`);
  const seen = new Set();
  let last = 0;
  p.scenes.forEach((s, i) => {
    if (!isObject(s) || !validId(s.id)) return problems.push(`scene ${i + 1} has no valid id`);
    if (seen.has(s.id)) problems.push(`scene "${s.id}" is listed twice`);
    seen.add(s.id);
    if (s.title != null && (typeof s.title !== "string" || s.title.length > LIMITS.title)) problems.push(`scene "${s.id}" has a title that is not valid`);
    if (!number(s.start) || !number(s.end) || s.start < last - 0.05 || s.end <= s.start) problems.push(`scene "${s.id}" has times that are not valid`);
    else last = s.end;
  });
  if (number(p.duration) && last > p.duration + 0.5) problems.push("the scenes are longer than the lesson");
  return problems;
}

/** timing.json: the spoken lines, for captions and search. */
export function validateTiming(t) {
  if (!isObject(t) || !Array.isArray(t.lines) || !t.lines.length) return ["timing.json has no spoken lines"];
  if (t.lines.length > LIMITS.lines) return [`timing.json has more than ${LIMITS.lines} lines`];
  const bad = t.lines.findIndex((l) => !isObject(l) || !text(l.text) || l.text.length > LIMITS.description || !number(l.start) || !number(l.end) || l.start < 0 || l.end < l.start);
  return bad < 0 ? [] : [`line ${bad + 1} of timing.json is not valid`];
}

const EMBEDDED = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/]+=*)$/;
const imageMatches = (type, b64) => (type === "png" ? b64.startsWith("iVBORw0KGgo") : type === "webp" ? b64.startsWith("UklGR") : b64.startsWith("/9j/"));

/**
 * A scene's lottie.json, checked as if a stranger made it: right size and length, only OpenClass fonts, images only
 * embedded, nothing loaded from elsewhere and no expressions (they are code).
 */
export function validateLottie(doc, { fps, seconds }) {
  if (!isObject(doc) || !Array.isArray(doc.layers)) return ["the animation is not valid"];
  const problems = new Set();
  if (doc.w !== SIZE[0] || doc.h !== SIZE[1]) problems.add(`the animation's size must be ${SIZE.join("×")}`);
  if (doc.fr !== fps) problems.add(`the animation runs at ${doc.fr} frames a second, the lesson at ${fps}`);
  if ((doc.ip ?? 0) !== 0 || !number(doc.op) || Math.abs(doc.op - seconds * fps) > 1) problems.add("the animation is not as long as its scene");
  const families = new Set(Object.values(FONTS));
  for (const f of doc.fonts?.list ?? []) {
    if (!families.has(f?.fFamily)) problems.add(`"${f?.fFamily}" is not a font OpenClass ships`);
    if (f?.fPath) problems.add("a font is loaded from elsewhere");
  }
  for (const a of Array.isArray(doc.assets) ? doc.assets : []) {
    if (Array.isArray(a?.layers)) continue;
    const m = typeof a?.p === "string" ? a.p.match(EMBEDDED) : null;
    if (!m || a.u || !imageMatches(m[1], m[2])) problems.add("a picture is not embedded as PNG, JPEG or WebP");
  }
  // Walk without recursion: a file nested a million levels deep must not crash the reader.
  const stack = [doc];
  while (stack.length) {
    const o = stack.pop();
    if (!Array.isArray(o) && typeof o.x === "string") problems.add("the animation contains an expression (code)");
    if (!Array.isArray(o) && (o.ty === 6 || o.ty === 9)) problems.add("the animation contains a sound or video layer");
    for (const v of Array.isArray(o) ? o : Object.values(o)) if (v && typeof v === "object") stack.push(v);
  }
  return [...problems];
}

export const QUIZ_LIMITS = { questions: [1, 8], choices: [2, 5] };

/** Problems with a parsed quiz.json (empty = valid). Each is "quiz: <what>". */
export function validateQuiz(quiz) {
  const problems = [];
  const p = (m) => problems.push(`quiz: ${m}`);
  if (!quiz || typeof quiz !== "object" || Array.isArray(quiz)) return ["quiz: must be an object { \"questions\": [...] }"];
  const qs = quiz.questions;
  if (!Array.isArray(qs)) return ["quiz: \"questions\" must be a list"];
  const [qMin, qMax] = QUIZ_LIMITS.questions, [cMin, cMax] = QUIZ_LIMITS.choices;
  if (qs.length < qMin || qs.length > qMax) p(`has ${qs.length} questions, must have ${qMin}–${qMax}`);
  qs.forEach((q, i) => {
    const at = (m) => p(`question ${i + 1}: ${m}`);
    if (!q || typeof q !== "object" || Array.isArray(q)) return at("must be an object { q, choices, answer, why }");
    if (!text(q.q)) at("\"q\" (the question text) is missing or empty");
    if (!Array.isArray(q.choices)) return at("\"choices\" must be a list");
    if (q.choices.length < cMin || q.choices.length > cMax) at(`has ${q.choices.length} choices, must have ${cMin}–${cMax}`);
    q.choices.forEach((c, j) => { if (!text(c)) at(`choice ${j + 1} is not a non-empty string`); });
    const dupes = q.choices.filter((c, j) => text(c) && q.choices.findIndex((d) => text(d) && d.trim() === c.trim()) !== j);
    if (dupes.length) at(`duplicate choices: ${dupes.join(", ")}`);
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.choices.length) at(`"answer" must be the index (0–${Math.max(0, q.choices.length - 1)}) of the right choice, got ${JSON.stringify(q.answer)}`);
    if (!text(q.why)) at("\"why\" (one line shown after the right answer) is missing or empty");
  });
  return problems;
}

/** "png", "mp3" or null, from the file's first bytes (never from its name). */
export function sniff(b) {
  if (b.length > 24 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x)) return "png";
  if (b.length > 4 && ((b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) || (b[0] === 0xff && (b[1] & 0xe6) === 0xe2))) return "mp3";
  return null;
}

/** Width and height of a PNG. */
export const pngSize = (b) => { const v = new DataView(b.buffer, b.byteOffset); return [v.getUint32(16), v.getUint32(20)]; };

/** Problems with the sizes of one lesson's files. */
export function sizeProblems(files) {
  const problems = files.filter((f) => f.size > LIMITS.fileBytes).map((f) => `${f.path} is larger than ${mb(LIMITS.fileBytes)}`);
  if (files.reduce((n, f) => n + f.size, 0) > LIMITS.lessonBytes) problems.push(`the lesson is larger than ${mb(LIMITS.lessonBytes)}`);
  return problems;
}
