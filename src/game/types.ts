import type { ObstacleKind, PickupKind } from './procedural';

export type RunnerGender = 'woman' | 'man' | 'nonbinary';
export type StudentYear = 1 | 2 | 3 | 4;
export type GamePhase = 'intro' | 'playing' | 'paused' | 'caught';

export const RUN_START_SPEED = 8.5;
export const RUN_MAX_SPEED = 16;
export const SPEED_BURST_MULTIPLIER = 1.2;
export const SPEED_RAMP_PER_METRE = 0.012;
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
  /** Continuous distance along the active baked circuit track, in metres. */
  trackDistance: number;
  /** Smoothed lane center position, continuously bounded to -1..1. */
  lanePosition: number;
  /** Discrete player-selected lane target. */
  pathLane: -1 | 0 | 1;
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
