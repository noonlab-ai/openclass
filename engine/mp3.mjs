// WAV voice tracks → MP3 for sharing: about a sixth of the size. LAME as WebAssembly, so nobody installs ffmpeg.
import { createMp3Encoder } from "wasm-media-encoders";

// LAME starts 1105 samples late (its own delay plus the decoder's), and browsers do not skip them. Dropping as many from
// the start keeps the voice in step with the picture; a lesson always starts with 0.4 s of quiet (LEAD in layout.mjs).
const DELAY = 1105;

/** Mono MP3 at 64 kbps. The same audio always gives the same bytes, so an unchanged lesson keeps its hash. */
export async function encodeMp3(audio, rate) {
  audio = audio.subarray(DELAY);
  const enc = await createMp3Encoder();
  enc.configure({ sampleRate: rate, channels: 1, bitrate: 64 });
  const parts = [];
  for (let i = 0; i < audio.length; i += 65536) parts.push(Buffer.from(enc.encode([audio.subarray(i, i + 65536)]))); // Buffer.from copies
  parts.push(Buffer.from(enc.finalize()));
  return Buffer.concat(parts);
}
