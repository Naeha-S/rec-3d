let audioContext: AudioContext | null = null;
let masterGain: GainNode | null = null;
let scheduler: number | null = null;
let stepIndex = 0;
let nextStepAt = 0;
let enabled = false;

const TEMPO = 108;
const STEP_SECONDS = 60 / TEMPO / 2;
const LOOP_STEPS = 32;
const MASTER_VOLUME = 0.12;
const melody = [
  587.33, 0, 440, 0, 493.88, 0, 659.25, 587.33,
  493.88, 0, 440, 0, 369.99, 0, 440, 493.88,
  587.33, 0, 739.99, 0, 659.25, 0, 493.88, 440,
  369.99, 0, 440, 0, 493.88, 0, 440, 0,
];
const chords = [
  [146.83, 220, 293.66],
  [110, 164.81, 220],
  [123.47, 185, 246.94],
  [98, 146.83, 196],
];
const bassRoots = [73.42, 55, 61.74, 49];

function createContext(): AudioContext | null {
  if (audioContext) return audioContext;
  if (typeof window === 'undefined') return null;
  const Context = window.AudioContext;
  if (!Context) return null;
  try {
    audioContext = new Context();
    masterGain = audioContext.createGain();
    masterGain.gain.value = 0;
    masterGain.connect(audioContext.destination);
    return audioContext;
  } catch {
    audioContext = null;
    masterGain = null;
    return null;
  }
}

function playTone(
  frequency: number,
  at: number,
  duration: number,
  volume: number,
  waveform: OscillatorType = 'triangle',
  endFrequency?: number
) {
  if (!audioContext || !masterGain || frequency <= 0) return;
  const oscillator = audioContext.createOscillator();
  const envelope = audioContext.createGain();
  oscillator.type = waveform;
  oscillator.frequency.setValueAtTime(frequency, at);
  if (endFrequency) oscillator.frequency.exponentialRampToValueAtTime(endFrequency, at + Math.min(0.12, duration * 0.75));
  envelope.gain.setValueAtTime(0.0001, at);
  envelope.gain.exponentialRampToValueAtTime(volume, at + Math.min(0.028, duration * 0.3));
  envelope.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  oscillator.connect(envelope);
  envelope.connect(masterGain);
  oscillator.start(at);
  oscillator.stop(at + duration + 0.035);
  oscillator.onended = () => {
    oscillator.disconnect();
    envelope.disconnect();
  };
}

function scheduleStep(at: number, index: number) {
  const stepInBar = index % 8;
  const bar = Math.floor(index / 8) % chords.length;
  if (stepInBar === 0) {
    for (const [noteIndex, frequency] of chords[bar].entries()) {
      playTone(frequency, at, 1.52, noteIndex === 0 ? 0.012 : 0.008, 'sine');
    }
    playTone(bassRoots[bar], at, 0.22, 0.046, 'triangle');
    playTone(88, at, 0.11, 0.036, 'sine', 46);
  } else if (stepInBar === 4) {
    playTone(bassRoots[bar] * 1.5, at, 0.16, 0.028, 'sine');
    playTone(76, at, 0.085, 0.022, 'sine', 42);
  }
  const note = melody[index];
  if (note) playTone(note, at, 0.19, 0.029, 'triangle');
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
  stepIndex = 0;
  nextStepAt = 0;
}
