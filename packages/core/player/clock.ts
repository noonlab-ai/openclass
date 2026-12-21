/** (Ported from Ribbler Studio.) With no audio buffer the AudioContext still runs, so this is also the silent wall clock.
 *
 * The audio is the clock. While playing, time = AudioContext time since start + offset, so the
 * picture can never drift from the voice: every animation frame asks "where is the audio now?"
 * and draws exactly that frame. Paused, time is just a number we set (scrub, ?frame=, clicks).
 *
 * Speed: time runs `rate` times as fast. At 1× the voice is the decoded buffer (sample-accurate, as always). At any
 * other speed a buffer would change the pitch, so the voice plays from an <audio> element (pitch kept) and the clock
 * follows it: started from where the element really starts, and re-based if the two drift more than 0.1 s.
 */
export class AudioClock {
  readonly ctx = new AudioContext();
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private startedAt = 0; // ctx.currentTime when playback (re)started
  private offset = 0; // media time at that moment
  playing = false;
  onEnded: () => void = () => {};
  /** Playback speed (1 = normal). Change it with setRate(). */
  rate = 1;
  private el: HTMLAudioElement | null = null; // the voice for rate ≠ 1 (keeps the pitch)
  private elPlaying = false;

  duration: number;
  constructor(duration: number) {
    this.duration = duration;
  }

  private loading: Promise<void> | null = null; // the whole track, still on its way

  /** Playback can start at once: until the whole track is here, the voice streams from the <audio> element. */
  async load(url: string) {
    const el = new Audio(url);
    el.preload = "auto";
    el.onended = () => {
      if (this.el !== el || !this.elPlaying) return;
      this.elPlaying = false;
      this.offset = this.duration;
      this.playing = false;
      this.onEnded();
    };
    this.el = el;
    const p = this.decode(url).then((b) => {
      this.buffer = b;
      this.duration = Math.max(this.duration, b.duration);
    }).finally(() => { this.loading = null; });
    this.loading = p;
    await p;
  }

  /** Change the speed; playback continues from the same moment. */
  setRate(rate: number) {
    if (rate === this.rate) return;
    const wasPlaying = this.playing;
    if (wasPlaying) this.pause();
    this.rate = rate;
    if (wasPlaying) void this.play();
  }

  /** Decode an audio file at the context's sample rate (does not change what plays). */
  async decode(url: string): Promise<AudioBuffer> {
    const bytes = await (await fetch(url)).arrayBuffer();
    return this.ctx.decodeAudioData(bytes);
  }

  /** The buffer that currently plays (the voice track). */
  get track(): AudioBuffer | null {
    return this.buffer;
  }

  /** Swap the voice track (platform switch). Stops playback; keeps the position if it still fits. */
  setBuffer(buffer: AudioBuffer, duration = buffer.duration) {
    this.pause();
    this.buffer = buffer;
    this.duration = duration;
    this.offset = Math.min(this.offset, duration);
  }

  /** Current media time in seconds. */
  now(): number {
    if (!this.playing) return this.offset;
    const t = this.offset + (this.ctx.currentTime - this.startedAt) * this.rate;
    const el = this.el;
    if (this.elPlaying && el && !el.paused && !el.ended && Math.abs(el.currentTime - t) > 0.1) {
      this.offset = el.currentTime; // follow the voice, never seek it
      this.startedAt = this.ctx.currentTime;
      return Math.min(this.duration, this.offset);
    }
    return Math.min(this.duration, t);
  }

  /** AudioContext time at which media time `t` plays (valid while playing). For sample-accurate scheduling. */
  ctxTimeAt(t: number): number {
    return this.startedAt + (t - this.offset) / this.rate;
  }

  private starting: Promise<void> | null = null;

  /** Start playback. A second call while the first waits for the browser (autoplay policy) only retries resume(). */
  play(): Promise<void> {
    if (this.playing) return Promise.resolve();
    if (this.starting) {
      void this.ctx.resume(); // inside a user gesture this is what unblocks the pending start
      return this.starting;
    }
    const p: Promise<void> = this.start().finally(() => { if (this.starting === p) this.starting = null; });
    this.starting = p;
    return p;
  }

  private startToken = 0;
  private async start() {
    const token = ++this.startToken;
    if (this.offset >= this.duration - 0.01) this.offset = 0;
    await this.ctx.resume();
    if (this.playing || token !== this.startToken) return; // paused while the browser held the start back
    const el = this.el;
    if ((this.rate !== 1 || (!this.buffer && this.loading)) && el && this.offset < this.duration - 0.05) {
      el.currentTime = this.offset;
      el.playbackRate = this.rate;
      el.preservesPitch = true;
      let ok = true;
      await el.play().catch(() => { ok = false; });
      if (token !== this.startToken) { el.pause(); return; }
      if (ok) {
        this.elPlaying = true;
        this.offset = el.currentTime; // start the clock where the voice really is
        this.startedAt = this.ctx.currentTime;
        this.playing = true;
        return;
      }
      // the browser refused the element: play the buffer at this speed (pitch changes, but voice and picture stay together)
      if (!this.buffer && this.loading) {
        await this.loading.catch(() => {});
        if (token !== this.startToken) return;
      }
    }
    if (this.buffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffer;
      src.playbackRate.value = this.rate;
      src.connect(this.ctx.destination);
      src.onended = () => {
        if (this.source !== src) return; // stopped by pause/seek, not by reaching the end
        this.offset = this.duration;
        this.playing = false;
        this.source = null;
        this.onEnded();
      };
      src.start(0, this.offset);
      this.source = src;
    }
    this.startedAt = this.ctx.currentTime;
    this.playing = true;
  }

  pause() {
    this.startToken++; // a start still waiting on resume() must not begin after this
    this.starting = null;
    if (!this.playing) return;
    this.offset = this.now();
    this.playing = false;
    this.stopSource();
  }

  seek(seconds: number) {
    const wasPlaying = this.playing;
    if (wasPlaying) this.pause();
    this.offset = Math.max(0, Math.min(this.duration, seconds));
    if (wasPlaying) void this.play();
  }

  private stopSource() {
    if (this.elPlaying) { this.elPlaying = false; this.el?.pause(); }
    const src = this.source;
    this.source = null;
    try {
      src?.stop();
    } catch {
      /* already stopped */
    }
  }
}
