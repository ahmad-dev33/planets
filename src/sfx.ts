/**
 * Tiny WebAudio synthesizer. No audio assets, no network, no autoplay:
 * the AudioContext is created on the first user gesture.
 */

type ToneShape = OscillatorType;

class Sfx {
  enabled = true;

  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;

  private ensure(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      try {
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.42;
        this.master.connect(this.ctx.destination);
      } catch {
        this.ctx = null;
        return null;
      }
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    duration: number,
    shape: ToneShape,
    volume: number,
    delay = 0,
    slideTo?: number,
  ): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = shape;
    osc.frequency.setValueAtTime(Math.max(20, freq), start);
    if (slideTo !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), start + duration);
    }
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(start);
    osc.stop(start + duration + 0.03);
  }

  private noise(duration: number, volume: number, cutoff: number): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const frames = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = cutoff;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start();
  }

  hit(ore: boolean): void {
    this.noise(0.06, 0.12, ore ? 2_400 : 900);
    this.tone(ore ? 520 : 150, 0.07, "triangle", 0.1, 0, ore ? 380 : 95);
  }

  break(ore: boolean): void {
    this.noise(0.1, 0.14, ore ? 3_200 : 1_100);
    this.tone(ore ? 860 : 260, 0.12, "sawtooth", 0.07, 0, ore ? 1_240 : 180);
    if (ore) {
      this.tone(1_320, 0.16, "sine", 0.06, 0.04);
    }
  }

  upgrade(): void {
    this.tone(392, 0.1, "triangle", 0.09);
    this.tone(523.25, 0.1, "triangle", 0.09, 0.07);
    this.tone(659.25, 0.16, "triangle", 0.1, 0.14);
  }

  coin(): void {
    this.tone(880, 0.09, "square", 0.055);
    this.tone(1_174.66, 0.14, "square", 0.05, 0.08);
  }

  complete(): void {
    const notes = [523.25, 659.25, 783.99, 1_046.5];
    notes.forEach((freq, index) => {
      this.tone(freq, 0.34, "triangle", 0.09, index * 0.11);
      this.tone(freq / 2, 0.3, "sine", 0.05, index * 0.11);
    });
  }

  error(): void {
    this.tone(150, 0.12, "square", 0.05, 0, 110);
  }

  click(): void {
    this.tone(620, 0.05, "square", 0.035);
  }

  toggleOn(): void {
    this.tone(660, 0.06, "triangle", 0.06);
    this.tone(880, 0.09, "triangle", 0.06, 0.06);
  }
}

export const sfx = new Sfx();
