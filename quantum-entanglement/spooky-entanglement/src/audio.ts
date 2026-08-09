/** Tiny WebAudio synth — zero assets, pure oscillators. */
export class Sfx {
  private ctx: AudioContext | null = null;

  private ac(): AudioContext {
    if (!this.ctx) this.ctx = new AudioContext();
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  private tone(freq: number, dur: number, type: OscillatorType = "sine", gain = 0.12, when = 0, slideTo?: number) {
    const ctx = this.ac();
    const t0 = ctx.currentTime + when;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  jump() { this.tone(220, 0.18, "sine", 0.1, 0, 440); }
  pad() { this.tone(520, 0.12, "triangle", 0.12, 0, 780); }
  measure() { this.tone(880, 0.1, "square", 0.05); this.tone(1320, 0.16, "sine", 0.08, 0.05); }
  entangle() { [523, 659, 784].forEach((f, i) => this.tone(f, 0.35, "sine", 0.07, i * 0.06)); }
  success() { this.tone(660, 0.14, "triangle", 0.12); this.tone(990, 0.3, "triangle", 0.12, 0.1); }
  fail() { this.tone(160, 0.35, "sawtooth", 0.09, 0, 70); }
  shard() { this.tone(1560, 0.12, "sine", 0.1, 0, 2100); }
  boost() { this.tone(180, 0.25, "sawtooth", 0.08, 0, 720); }
  checkpoint() { this.tone(440, 0.12, "sine", 0.1); this.tone(587, 0.2, "sine", 0.1, 0.08); }
  deco() { this.tone(90, 0.2, "sawtooth", 0.05, 0, 60); }
  click() { this.tone(700, 0.05, "square", 0.05); }
  win() { [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.4, "triangle", 0.1, i * 0.1)); }
}
