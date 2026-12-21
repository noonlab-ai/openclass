import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { layout, writeWav } from "../engine/layout.mjs";

/** Give a lesson's first scene a one-second beep for a voice, with captions, so the lesson counts as finished. */
export function giveVoice(dir) {
  const project = JSON.parse(readFileSync(join(dir, "project.json"), "utf8"));
  const s = project.scenes[0], rate = 24000;
  writeWav(join(dir, "scenes", s.id, "voice.wav"), Float32Array.from({ length: rate }, (_, i) => Math.sin(i / 5) * 0.5), rate);
  writeFileSync(join(dir, "scenes", s.id, "voice.json"), JSON.stringify({ text: "One thing. Then another.", seconds: 1 }));
  layout(dir, project);
  writeFileSync(join(dir, "project.json"), JSON.stringify(project));
}
