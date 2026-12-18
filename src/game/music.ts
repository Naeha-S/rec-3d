/**
 * Procedural WebAudio engine for REC RUN: a tiny band (kick, hats, bass,
 * pad, lead) plus synthesized SFX. Everything is generated — no audio
 * assets — and every entry point is guarded so missing/suspended contexts
 * (autoplay policies, hidden tabs) degrade to silence.
 */

let audioContext: AudioContext | null = null;
let masterGain: GainNode | null = null;
let sfxGain: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let scheduler: number | null = null;
let stepIndex = 0;
let nextStepAt = 0;
let enabled = false;

const TEMPO = 116;
const STEP_SECONDS = 60 / TEMPO / 2; // eighth notes
const LOOP_STEPS = 32;
const MASTER_VOLUME = 0.13;

// A-minor campus groove: Am – F – C – G
const CHORD_TONES: number[][] = [
  [220, 261.63, 329.63],
  [174.61, 220, 261.63],
  [261.63, 329.63, 392],
  [196, 246.94, 293.66],
];
const BASS_ROOTS = [55, 43.65, 65.41, 49];
// Catchy pentatonic lead across 4 bars (0 = rest), A C D E G.
const MELODY = [
  440, 0, 523.25, 659.25, 0, 587.33, 523.25, 440,
  349.23, 0, 440, 523.25, 0, 440, 0, 349.23,
  523.25, 0, 659.25, 783.99, 0, 659.25, 587.33, 523.25,
  392, 0, 493.88, 587.33, 659.25, 0, 587.33, 493.88,
];

function createContext(): AudioContext | null {
  if (audioContext) return audioContext;
  if (typeof window === 'undefined') return null;
  const Context = window.AudioContext;
  if (!Context) return null;
  try {
    audioContext = new Context();
    masterGain = audioContext.createGain();
    masterGain.gain.value = 0;
    // Gentle compressor keeps stacked SFX + music from clipping.
    const compressor = audioContext.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.connect(audioContext.destination);
    masterGain.connect(compressor);
    sfxGain = audioContext.createGain();
    sfxGain.gain.value = 0.9;
    sfxGain.connect(masterGain);
    const len = audioContext.sampleRate * 0.5;
    noiseBuffer = audioContext.createBuffer(1, len, audioContext.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    return audioContext;
  } catch {
    audioContext = null;
    masterGain = null;
    sfxGain = null;
    return null;
  }
}

function tone(
  frequency: number,
  at: number,
  duration: number,
  volume: number,
  waveform: OscillatorType = 'triangle',
  endFrequency?: number,
  dest?: AudioNode
) {
  if (!audioContext || !masterGain || frequency <= 0) return;
  const osc = audioContext.createOscillator();
  const gain = audioContext.createGain();
  osc.type = waveform;
  osc.frequency.setValueAtTime(frequency, at);
  if (endFrequency) osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency), at + Math.min(0.14, duration * 0.8));
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + Math.min(0.02, duration * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  osc.connect(gain);
  gain.connect(dest ?? masterGain);
  osc.start(at);
  osc.stop(at + duration + 0.04);
  osc.onended = () => {
    osc.disconnect();
    gain.disconnect();
  };
}

function noise(at: number, duration: number, volume: number, filterFreq: number, type: BiquadFilterType = 'highpass') {
  if (!audioContext || !masterGain || !noiseBuffer) return;
  const src = audioContext.createBufferSource();
  src.buffer = noiseBuffer;
  src.loop = true;
  const filter = audioContext.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = filterFreq;
  const gain = audioContext.createGain();
  gain.gain.setValueAtTime(volume, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(masterGain);
  src.start(at, Math.random() * 0.4);
  src.stop(at + duration + 0.03);
}

function scheduleStep(at: number, index: number) {
  const bar = Math.floor(index / 8) % 4;
  const stepInBar = index % 8;
  const chord = CHORD_TONES[bar];
  // Pad at bar top.
  if (stepInBar === 0) {
    chord.forEach((freq, i) => tone(freq, at, STEP_SECONDS * 8, i === 0 ? 0.016 : 0.011, 'sine'));
  }
  // Kick on 1 and the "and of 2"; snare-ish noise on 4 (steps 2 and 6 feel).
  if (stepInBar === 0 || stepInBar === 3) tone(118, at, 0.16, 0.16, 'sine', 42);
  if (stepInBar === 2 || stepInBar === 6) {
    noise(at, 0.09, 0.05, 1800, 'bandpass');
    tone(190, at, 0.07, 0.05, 'triangle', 120);
  }
  // Hats on off-eighths.
  if (stepInBar % 2 === 1) noise(at, 0.035, 0.028, 7000);
  // Bouncy bass: root, root, octave, fifth-ish walk.
  const bassNotes = [1, 0, 1, 2, 1, 0, 1.5, 1];
  const bassMul = bassNotes[stepInBar];
  if (bassMul) tone(BASS_ROOTS[bar] * bassMul, at, STEP_SECONDS * 0.9, 0.11, 'triangle');
  // Sparkle arp.
  if (stepInBar % 2 === 0) tone(chord[(stepInBar / 2) % 3] * 2, at, 0.12, 0.018, 'sine');
  // Lead melody.
  const note = MELODY[index % MELODY.length];
  if (note) {
    tone(note, at, 0.22, 0.075, 'triangle');
    tone(note * 2, at, 0.14, 0.02, 'sine');
  }
}

function runScheduler() {
  if (!audioContext || !enabled) return;
  const horizon = audioContext.currentTime + 0.16;
  while (nextStepAt < horizon) {
    scheduleStep(nextStepAt, stepIndex);
    stepIndex = (stepIndex + 1) % LOOP_STEPS;
    nextStepAt += STEP_SECONDS;
  }
}

function ensureScheduler() {
  if (scheduler !== null) return;
  if (!audioContext) return;
  stepIndex = 0;
  nextStepAt = audioContext.currentTime + 0.06;
  scheduler = window.setInterval(runScheduler, 40);
}

function readyNow(): boolean {
  return enabled && !!audioContext && !!sfxGain && audioContext.state === 'running';
}

function now(): number {
  return audioContext ? audioContext.currentTime : 0;
}

/* ----------------------------------- SFX ----------------------------------- */

export function playJump() {
  if (!readyNow()) return;
  const t = now();
  tone(320, t, 0.18, 0.1, 'sine', 720, sfxGain ?? undefined);
  noise(t, 0.12, 0.03, 2400);
}

export function playLand(slam = false) {
  if (!readyNow()) return;
  const t = now();
  tone(slam ? 140 : 110, t, 0.12, slam ? 0.16 : 0.09, 'sine', 55, sfxGain ?? undefined);
  noise(t, 0.07, slam ? 0.07 : 0.03, 900, 'lowpass');
}

export function playSlide() {
  if (!readyNow()) return;
  noise(now(), 0.28, 0.055, 1600, 'bandpass');
}

export function playCoin(step = 0) {
  if (!readyNow()) return;
  const t = now();
  const base = 880 * Math.pow(1.059, Math.min(step, 8));
  tone(base, t, 0.09, 0.09, 'sine', undefined, sfxGain ?? undefined);
  tone(base * 1.335, t + 0.055, 0.16, 0.1, 'sine', undefined, sfxGain ?? undefined);
}

export function playPowerup(kind: 'od' | 'club' | 'hackathon') {
  if (!readyNow()) return;
  const t = now();
  const seqs: Record<string, number[]> = {
    od: [523.25, 659.25, 783.99],
    club: [659.25, 783.99, 987.77, 1318.5],
    hackathon: [392, 587.33, 880, 1174.66],
  };
  seqs[kind].forEach((f, i) => tone(f, t + i * 0.06, 0.16, 0.09, 'triangle', undefined, sfxGain ?? undefined));
}

export function playStumble() {
  if (!readyNow()) return;
  const t = now();
  tone(220, t, 0.16, 0.14, 'square', 90, sfxGain ?? undefined);
  noise(t, 0.1, 0.06, 700, 'lowpass');
}

export function playNearMiss() {
  if (!readyNow()) return;
  noise(now(), 0.16, 0.07, 3200, 'bandpass');
}

export function playCheckpoint() {
  if (!readyNow()) return;
  const t = now();
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, t + i * 0.07, 0.22, 0.08, 'triangle', undefined, sfxGain ?? undefined));
}

export function playLevelComplete() {
  if (!readyNow()) return;
  const t = now();
  [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5].forEach((f, i) =>
    tone(f, t + i * 0.09, 0.26, 0.09, 'triangle', undefined, sfxGain ?? undefined)
  );
  noise(t + 0.5, 0.3, 0.04, 6000);
}

export function playCountdown(final: boolean) {
  if (!readyNow()) return;
  const t = now();
  if (final) {
    tone(880, t, 0.35, 0.12, 'square', undefined, sfxGain ?? undefined);
    tone(1318.5, t, 0.3, 0.06, 'sine', undefined, sfxGain ?? undefined);
  } else {
    tone(440, t, 0.14, 0.09, 'square', undefined, sfxGain ?? undefined);
  }
}

export function playClick() {
  if (!readyNow()) return;
  tone(700, now(), 0.06, 0.06, 'sine', 500, sfxGain ?? undefined);
}

/* --------------------------------- transport -------------------------------- */

export function setBackgroundMusic(shouldEnable: boolean): void {
  enabled = shouldEnable;
  if (!shouldEnable) {
    if (audioContext && masterGain) {
      masterGain.gain.setTargetAtTime(0, audioContext.currentTime, 0.08);
    }
    return;
  }
  const context = createContext();
  if (!context || !masterGain) return;
  ensureScheduler();
  if (context.state === 'suspended') void context.resume().catch(() => undefined);
  masterGain.gain.setTargetAtTime(
    document.visibilityState === 'hidden' ? 0 : MASTER_VOLUME,
    context.currentTime,
    0.16
  );
}

export function stopBackgroundMusic(): void {
  enabled = false;
  if (scheduler !== null && typeof window !== 'undefined') window.clearInterval(scheduler);
  scheduler = null;
  if (audioContext && audioContext.state !== 'closed') void audioContext.close().catch(() => undefined);
  audioContext = null;
  masterGain = null;
  sfxGain = null;
  noiseBuffer = null;
  stepIndex = 0;
  nextStepAt = 0;
}
