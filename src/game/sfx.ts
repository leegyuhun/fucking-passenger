// Sound effects (WebAudio, PRD 11: exaggerated, pitch rising with the combo). Generated tones, no audio files. Audio
// starts on the first touch or key (browsers block it before), and every call is safe without audio support.

// Presentation numbers: base pitch (Hz), semitones per combo step and the highest step, envelope (s), loudness.
const BASE_HZ = 330, SEMITONES_PER_COMBO = 2, MAX_STEPS = 14, ATTACK = 0.005, DECAY = 0.16, GAIN = 0.18, SWEEP = 1.8;
const CRASH = { seconds: 0.22, gain: 0.22, filterHz: 1800 };

export interface Sfx {
  /** A score: a "뿅" whose pitch climbs with the combo. */
  score(combo: number): void;
  /** Something broke: a short noisy crash. */
  crash(): void;
  dispose(): void;
}

export function installSfx(doc: Document): Sfx {
  const Ctx = (globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  let ctx: AudioContext | null = null, noise: AudioBuffer | null = null;
  const unlock = () => {
    if (!Ctx) return;
    try {
      ctx ??= new Ctx();
      if (ctx.state === 'suspended') void ctx.resume();
      if (!noise) {
        noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * CRASH.seconds), ctx.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
      }
    } catch { ctx = null; }
  };
  doc.addEventListener('pointerdown', unlock, { capture: true });
  doc.addEventListener('keydown', unlock, { capture: true });
  const ready = () => ctx !== null && ctx.state === 'running';
  return {
    score(combo) {
      if (!ready()) return;
      const c = ctx!, t = c.currentTime, hz = BASE_HZ * 2 ** (Math.min(MAX_STEPS, Math.max(0, combo - 1)) * SEMITONES_PER_COMBO / 12);
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(hz, t); o.frequency.exponentialRampToValueAtTime(hz * SWEEP, t + DECAY);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(GAIN, t + ATTACK); g.gain.exponentialRampToValueAtTime(0.001, t + DECAY);
      o.connect(g).connect(c.destination); o.start(t); o.stop(t + DECAY + 0.02);
    },
    crash() {
      if (!ready() || !noise) return;
      const c = ctx!, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      s.buffer = noise; f.type = 'highpass'; f.frequency.value = CRASH.filterHz; g.gain.value = CRASH.gain;
      s.connect(f).connect(g).connect(c.destination); s.start(t);
    },
    dispose() {
      doc.removeEventListener('pointerdown', unlock, { capture: true });
      doc.removeEventListener('keydown', unlock, { capture: true });
      void ctx?.close();
    },
  };
}
