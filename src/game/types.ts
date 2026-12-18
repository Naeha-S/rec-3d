import type { ObstacleKind, PickupKind } from './procedural';

export type RunnerGender = 'woman' | 'man' | 'aadhi';
export type StudentYear = 1 | 2 | 3 | 4;
export type GamePhase = 'intro' | 'countdown' | 'playing' | 'paused' | 'caught';

export const RUN_START_SPEED = 11.5;
export const RUN_MAX_SPEED = 23;
export const SPEED_BURST_MULTIPLIER = 1.16;
export const JUMP_DURATION = 0.52;
export const SLIDE_DURATION = 0.64;

export interface RunnerProfile {
  gender: RunnerGender;
  year: StudentYear;
}

export interface GameRuntime {
  positionX: number;
  positionZ: number;
  startX: number;
  startZ: number;
  heading: number;
  pathFromNode: number;
  pathToNode: number;
  pathProgress: number;
  pathLane: -1 | 0 | 1;
  pathLanePosition: number;
  pathTurnBlendIn: boolean;
  routeIndex: number;
  routeDistance: number;
  circuitIndex: number;
  circuitsCompleted: number;
  runDistance: number;
  speed: number;
  score: number;
  coins: number;
  careMeter: number;
  jumpTimer: number;
  slideTimer: number;
  shield: boolean;
  scoreBoostUntil: number;
  speedBoostUntil: number;
  elapsed: number;
  runSeed: number;
  eventToast: string;
  toastQueue: string[];
  toastUntil: number;
  hitFlashUntil: number;
  /** Wall-clock deadline for the brief post-collision gameplay hitstop. */
  hitstopUntil: number;
  collected: number;
  cleanPasses: number;
  collectedPickups: Set<string>;
  hitWorldObjects: Set<string>;
  skippedHazards: Set<string>;
  stumbleCooldownUntil: number;
  nearestLandmarkId: string;
  lastLandmarkCallout: string;
  /** Combo chain: clean passes / coins / near-misses build it, stumbles break it. */
  combo: number;
  bestCombo: number;
  comboUntil: number;
  nearMisses: number;
  obstaclesCleared: number;
  /** Hazards already judged for near-miss / cleared scoring this lap instance. */
  judgedHazards: Set<string>;
  /** Elapsed-time stamps used by the avatar/camera juice layers. */
  landedAt: number;
  jumpedAt: number;
  slidAt: number;
  stumbleAt: number;
  boostKickAt: number;
  celebrationAt: number;
  landmarkPassAt: number;
  /** Buffered input deadlines (elapsed clock) for responsive jump/slide buffering. */
  jumpBufferedUntil: number;
  slideBufferedUntil: number;
  /** Countdown clock (seconds remaining) while phase === 'countdown'. */
  countdownT: number;
  lastCountdownShown: number;
  /** Stride phase accumulator used by the FX layer for footstep dust. */
  stridePhase: number;
  /** Most recent pickup, consumed by the FX layer for burst colour. */
  lastPickupKind: PickupKind | null;
  lastPickupAt: number;
  lastPickupX: number;
  lastPickupZ: number;
}

export interface LandmarkProgressPoint {
  name: string;
  /** Route-distance fraction 0..1 of this landmark along the chapter. */
  fraction: number;
}

export interface RunStats {
  distance: number;
  score: number;
  speed: number;
  circuitName: string;
  careMeter: number;
  shield: boolean;
  scoreBoost: boolean;
  speedBoost: boolean;
  landmark: string;
  nextLandmark: string;
  nextLandmarkDistance: number;
  collected: number;
  coins: number;
  cleanPasses: number;
  toast: string;
  hitFlash: boolean;
  newBest: boolean;
  currentObstacle?: ObstacleKind;
  lastBooster?: PickupKind;
  /** Level/chapter framing of the endless loop. */
  chapter: number;
  routeProgress: number;
  routeLength: number;
  landmarks: LandmarkProgressPoint[];
  /** Combo + score multiplier (1..5). */
  combo: number;
  bestCombo: number;
  multiplier: number;
  comboFraction: number;
  nearMisses: number;
  obstaclesCleared: number;
  stars: number;
  countdown: number;
}

export interface BestRun {
  score: number;
  distance: number;
}

export const YEAR_TAGS: Record<StudentYear, { label: string; colorName: string; hex: string; ink: string }> = {
  1: { label: 'First year', colorName: 'Brown', hex: '#855b3c', ink: '#fff9ee' },
  2: { label: 'Second year', colorName: 'Red', hex: '#c84136', ink: '#fff8f4' },
  3: { label: 'Third year', colorName: 'Yellow', hex: '#e6b53b', ink: '#312718' },
  4: { label: 'Fourth year', colorName: 'Green', hex: '#397453', ink: '#f4fff5' },
};
