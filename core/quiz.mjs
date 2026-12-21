// A lesson's optional quiz: lessons/<id>/quiz.json, shown after the lesson ends ("Check yourself").
// { "questions": [ { "q": "…", "choices": ["…", "…"], "answer": 1, "why": "…" } ] }
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { validateQuiz } from "../packages/core/format.mjs";

export { QUIZ_LIMITS, validateQuiz } from "../packages/core/format.mjs";

/**
 * Read lessons/<id>/quiz.json.
 * @returns {{ exists: boolean, quiz: object | null, problems: string[] }} quiz is set only when it is valid
 */
export function readQuiz(lessonDir) {
  const f = join(lessonDir, "quiz.json");
  if (!existsSync(f)) return { exists: false, quiz: null, problems: [] };
  let quiz;
  try { quiz = JSON.parse(readFileSync(f, "utf8")); } catch (e) { return { exists: true, quiz: null, problems: [`quiz: quiz.json is not valid JSON (${e.message})`] }; }
  const problems = validateQuiz(quiz);
  return { exists: true, quiz: problems.length ? null : quiz, problems };
}
