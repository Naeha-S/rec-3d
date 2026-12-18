import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Analytics } from '@vercel/analytics/react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BadgeCheck,
  ChevronLeft,
  Coins,
  Eye,
  Landmark,
  Map as MapIcon,
  MapPin,
  Pause,
  PersonStanding,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  Trophy,
  UserRound,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import type { CampusData } from './types';
import { CampusLoadError, loadCampusData } from './data/load';
import { computeLightingState } from './logic/solar';
import { buildPathGraph, type PathGraph } from './logic/route';
import { CampusMap } from './CampusMap';
import { Leaderboard } from './ui/Leaderboard';
import {
  PLAYER_NAME_MAX,
  claimName,
  getDeviceId,
  getPlayer,
  submitRun,
  usePlayer,
  validatePlayerName,
} from './profile/identity';
import { GameWorld } from './game/GameWorld';
import { advancePathCursor, findPathStart, getPathPose } from './game/pathMovement';
import {
  buildCircuitSet,
  buildOpeningRoute,
  chooseNextCircuitIndex,
  chooseStartingCircuitIndex,
  findRouteEdgeIndex,
  getCircuitHazards,
  getCircuitLandmarkState,
  getCircuitPickups,
  type CircuitRoute,
  type CircuitSet,
} from './game/circuits';
import {
  playCheckpoint,
  playCoin,
  playCountdown,
  playJump,
  playLand,
  playLevelComplete,
  playNearMiss,
  playPowerup,
  playSlide,
  playStumble,
  setBackgroundMusic,
  stopBackgroundMusic,
} from './game/music';
import { type PickupKind, type ObstacleKind } from './game/procedural';
import {
  JUMP_DURATION,
  RUN_MAX_SPEED,
  RUN_START_SPEED,
  SLIDE_DURATION,
  SPEED_BURST_MULTIPLIER,
  YEAR_TAGS,
  type BestRun,
  type GamePhase,
  type GameRuntime,
  type RunStats,
  type RunnerGender,
  type RunnerProfile,
  type StudentYear,
} from './game/types';
import {
  buildCampusPathField,
  buildWorldCollisionField,
  getRunnerStart,
  isCampusPathMoveClear,
  isWorldPositionClear,
  PLAYER_RADIUS,
  START_WARMUP_METRES,
  type CampusPathField,
  type RunnerStart,
  type WorldCollisionField,
} from './game/world';
import './index.css';
import './game/run.css';
import './ui/chrome.css';

const PROFILE_KEY = 'rec-run-profile-v1';
const BEST_KEY = 'rec-run-best-v1';
const BUTTONS_KEY = 'rec-run-visible-controls-v1';
const DEFAULT_START: RunnerStart = { x: -132, z: -195, heading: 2.34 };
const SPEED_RAMP_PER_METRE = 0.02;
const PICKUP_RADIUS = 1.42;
const LANE_SHIFT_SPEED = 5.5;

function moveToward(current: number, target: number, maxDelta: number): number {
  return current + Math.max(-maxDelta, Math.min(maxDelta, target - current));
}

function readProfile(): RunnerProfile | null {
  try {
    const value = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? 'null') as Partial<RunnerProfile> | null;
    if (!value) return null;
    // Legacy saves stored the third persona as 'nonbinary' — now Aadhi, the mascot.
    const rawGender = String(value.gender) === 'nonbinary' ? 'aadhi' : String(value.gender);
    if (!['woman', 'man', 'aadhi'].includes(rawGender)) return null;
    if (![1, 2, 3, 4].includes(Number(value.year))) return null;
    return { gender: rawGender as RunnerGender, year: value.year as StudentYear };
  } catch {
    return null;
  }
}

function readBest(): BestRun {
  try {
    const value = JSON.parse(localStorage.getItem(BEST_KEY) ?? 'null') as Partial<BestRun> | null;
    return {
      score: Math.max(0, Number(value?.score) || 0),
      distance: Math.max(0, Number(value?.distance) || 0),
    };
  } catch {
    return { score: 0, distance: 0 };
  }
}

function readVisibleButtons(): boolean {
  try {
    const value = localStorage.getItem(BUTTONS_KEY);
    if (value !== null) return value === 'true';
  } catch {
    // Storage is optional; fall back to touch detection.
  }
  return typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true;
}

function makeRunSeed(): number {
  try {
    const value = new Uint32Array(1);
    crypto.getRandomValues(value);
    return value[0] || 1;
  } catch {
    return ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) || 1;
  }
}

function getActiveRoute(
  runtime: GameRuntime,
  circuitSet: CircuitSet,
  openingRoutes: CircuitRoute[]
): CircuitRoute {
  if (runtime.circuitsCompleted === 0) {
    return openingRoutes[runtime.circuitIndex] ?? circuitSet.circuits[runtime.circuitIndex];
  }
  return circuitSet.circuits[runtime.circuitIndex];
}

function createRuntime(
  start: RunnerStart = DEFAULT_START,
  pathGraph?: PathGraph | null,
  pathField?: CampusPathField | null,
  circuitSet?: CircuitSet | null,
  openingRoutes: CircuitRoute[] = []
): GameRuntime {
  const runSeed = makeRunSeed();
  const circuitIndex = circuitSet?.circuits.length
    ? chooseStartingCircuitIndex(runSeed, circuitSet.circuits.length)
    : 0;
  const initialRoute = circuitSet && pathGraph
    ? openingRoutes[circuitIndex] ?? buildOpeningRoute(pathGraph, circuitSet, circuitIndex)
    : null;
  const pathStart = pathGraph && pathField
    ? findPathStart(pathGraph, pathField, start.x, start.z, start.heading)
    : null;
  const routeIndex = initialRoute && pathStart
    ? Math.max(0, findRouteEdgeIndex(initialRoute, pathStart.cursor.fromNode, pathStart.cursor.toNode))
    : 0;
  const startX = pathStart?.pose.x ?? start.x;
  const startZ = pathStart?.pose.z ?? start.z;
  return {
    positionX: startX,
    positionZ: startZ,
    startX,
    startZ,
    heading: pathStart?.pose.heading ?? start.heading,
    pathFromNode: pathStart?.cursor.fromNode ?? -1,
    pathToNode: pathStart?.cursor.toNode ?? -1,
    pathProgress: pathStart?.cursor.progress ?? 0,
    pathLane: 0,
    pathLanePosition: 0,
    pathTurnBlendIn: false,
    routeIndex,
    routeDistance: initialRoute && pathStart
      ? (initialRoute.cumulativeDistances[routeIndex] ?? 0) + pathStart.cursor.progress
      : 0,
    circuitIndex,
    circuitsCompleted: 0,
    runDistance: 0,
    speed: RUN_START_SPEED,
    score: 0,
    coins: 0,
    careMeter: 100,
    jumpTimer: 0,
    slideTimer: 0,
    shield: false,
    scoreBoostUntil: 0,
    speedBoostUntil: 0,
    elapsed: 0,
    runSeed,
    eventToast: '',
    toastQueue: [],
    toastUntil: 0,
    hitFlashUntil: 0,
    hitstopUntil: 0,
    collected: 0,
    cleanPasses: 0,
    collectedPickups: new Set(),
    hitWorldObjects: new Set(),
    skippedHazards: new Set(),
    stumbleCooldownUntil: 0,
    nearestLandmarkId: '',
    lastLandmarkCallout: '',
    combo: 0,
    bestCombo: 0,
    comboUntil: 0,
    nearMisses: 0,
    obstaclesCleared: 0,
    judgedHazards: new Set(),
    landedAt: -10,
    jumpedAt: -10,
    slidAt: -10,
    stumbleAt: -10,
    boostKickAt: -10,
    celebrationAt: -10,
    landmarkPassAt: -10,
    jumpBufferedUntil: 0,
    slideBufferedUntil: 0,
    countdownT: 2.1,
    lastCountdownShown: 3,
    stridePhase: 0,
    lastPickupKind: null,
    lastPickupAt: -10,
    lastPickupX: 0,
    lastPickupZ: 0,
  };
}

function comboMultiplier(combo: number): number {
  if (combo >= 24) return 5;
  if (combo >= 16) return 4;
  if (combo >= 10) return 3;
  if (combo >= 5) return 2;
  return 1;
}

function starsForRun(distance: number, coins: number): number {
  if (distance >= 2500 && coins >= 80) return 3;
  if (distance >= 1200 && coins >= 40) return 2;
  if (distance >= 400) return 1;
  return 0;
}

function emptyStats(): RunStats {
  return {
    distance: 0,
    score: 0,
    speed: RUN_START_SPEED,
    circuitName: 'NORTH CIRCUIT',
    careMeter: 100,
    shield: false,
    scoreBoost: false,
    speedBoost: false,
    landmark: 'MAIN SECURITY GATE',
    nextLandmark: 'AADHI STATUE',
    nextLandmarkDistance: 0,
    collected: 0,
    coins: 0,
    cleanPasses: 0,
    toast: '',
    hitFlash: false,
    newBest: false,
    chapter: 1,
    routeProgress: 0,
    routeLength: 0,
    landmarks: [],
    combo: 0,
    bestCombo: 0,
    multiplier: 1,
    comboFraction: 0,
    nearMisses: 0,
    obstaclesCleared: 0,
    stars: 0,
    countdown: 0,
  };
}

function formatNumber(value: number): string {
  return Math.max(0, Math.floor(value)).toLocaleString('en-US');
}

function formatDistance(value: number): string {
  const metres = Math.max(0, value);
  if (metres >= 1000) return `${(metres / 1000).toFixed(metres >= 10000 ? 1 : 2)} km`;
  return `${Math.floor(metres).toLocaleString('en-US')} m`;
}

function makeRunStats(
  runtime: GameRuntime,
  newBest = false,
  circuitSet?: CircuitSet | null,
  openingRoutes: CircuitRoute[] = []
): RunStats {
  const route = circuitSet ? getActiveRoute(runtime, circuitSet, openingRoutes) : null;
  const landmarkState = route ? getCircuitLandmarkState(route, runtime.routeDistance) : null;
  return {
    distance: runtime.runDistance,
    score: runtime.score,
    speed: runtime.speed,
    circuitName: route?.name ?? 'REC CIRCUIT',
    careMeter: runtime.careMeter,
    shield: runtime.shield,
    scoreBoost: runtime.scoreBoostUntil > runtime.elapsed,
    speedBoost: runtime.speedBoostUntil > runtime.elapsed,
    landmark: landmarkState?.current.name ?? 'MAIN SECURITY GATE',
    nextLandmark: landmarkState?.next.name ?? 'REC CAMPUS',
    nextLandmarkDistance: landmarkState?.nextDistance ?? 0,
    collected: runtime.collected,
    coins: runtime.coins,
    cleanPasses: runtime.cleanPasses,
    toast: runtime.toastUntil > runtime.elapsed ? runtime.eventToast : '',
    hitFlash: performance.now() < runtime.hitFlashUntil,
    newBest,
    chapter: runtime.circuitsCompleted + 1,
    routeProgress: route ? Math.max(0, Math.min(1, runtime.routeDistance / Math.max(1, route.length))) : 0,
    routeLength: route?.length ?? 0,
    landmarks: route
      ? route.landmarkCues.map((cue) => ({ name: cue.name, fraction: cue.routeDistance / Math.max(1, route.length) }))
      : [],
    combo: runtime.combo,
    bestCombo: runtime.bestCombo,
    multiplier: comboMultiplier(runtime.combo),
    comboFraction: runtime.comboUntil > runtime.elapsed
      ? Math.max(0, Math.min(1, (runtime.comboUntil - runtime.elapsed) / 4))
      : 0,
    nearMisses: runtime.nearMisses,
    obstaclesCleared: runtime.obstaclesCleared,
    stars: starsForRun(runtime.runDistance, runtime.coins),
    countdown: runtime.countdownT > 0 ? Math.ceil(runtime.countdownT) : 0,
  };
}

function bumpCombo(runtime: GameRuntime, amount: number) {
  runtime.combo = Math.min(99, runtime.combo + amount);
  runtime.bestCombo = Math.max(runtime.bestCombo, runtime.combo);
  runtime.comboUntil = runtime.elapsed + 4;
}

function queueToast(runtime: GameRuntime, message: string) {
  if (!message || runtime.eventToast === message || runtime.toastQueue.at(-1) === message) return;
  if (runtime.toastQueue.length >= 4) runtime.toastQueue.shift();
  runtime.toastQueue.push(message);
}

function tickToast(runtime: GameRuntime) {
  if (runtime.toastUntil > runtime.elapsed) return;
  runtime.eventToast = runtime.toastQueue.shift() ?? '';
  runtime.toastUntil = runtime.eventToast ? runtime.elapsed + 1.8 : 0;
}

function canClearObstacle(kind: ObstacleKind, runtime: GameRuntime): boolean {
  if (kind === 'barrier' || kind === 'cart' || kind === 'puddle' || kind === 'cone' || kind === 'crate') {
    return runtime.jumpTimer > 0.06;
  }
  if (kind === 'banner') return runtime.slideTimer > 0.06;
  return false;
}

function collectPickup(runtime: GameRuntime, kind: PickupKind, x: number, z: number) {
  runtime.collected += 1;
  runtime.lastPickupKind = kind;
  runtime.lastPickupAt = runtime.elapsed;
  runtime.lastPickupX = x;
  runtime.lastPickupZ = z;
  const mult = comboMultiplier(runtime.combo);
  if (kind === 'coin') {
    runtime.coins += 1;
    runtime.score += 110 * mult;
    bumpCombo(runtime, 2);
    playCoin(runtime.combo);
    queueToast(runtime, `CAMPUS COIN · +${110 * mult}`);
  } else if (kind === 'od') {
    runtime.shield = true;
    runtime.score += 360 * mult;
    bumpCombo(runtime, 3);
    playPowerup('od');
    queueToast(runtime, 'OD SLIP · ONE CLOSE CALL COVERED');
  } else if (kind === 'club') {
    runtime.scoreBoostUntil = runtime.elapsed + 9;
    runtime.score += 280 * mult;
    bumpCombo(runtime, 3);
    playPowerup('club');
    queueToast(runtime, 'CLUB EVENT · SCORE DOUBLED');
  } else {
    runtime.speedBoostUntil = runtime.elapsed + 6;
    runtime.boostKickAt = runtime.elapsed;
    runtime.score += 280 * mult;
    bumpCombo(runtime, 3);
    playPowerup('hackathon');
    queueToast(runtime, 'HACKATHON · PACE BURST');
  }
}

const PERSONAS: Record<RunnerGender, { name: string; trait: string }> = {
  woman: { name: 'The Sprinter', trait: 'Ponytail energy' },
  man: { name: 'The Speedster', trait: 'Topknot focus' },
  aadhi: { name: 'Aadhi', trait: 'College mascot · statue come to life' },
};

function GenderOption({
  value,
  current,
  onSelect,
}: {
  value: RunnerGender;
  current: RunnerGender | null;
  onSelect: (gender: RunnerGender) => void;
}) {
  const persona = PERSONAS[value];
  const Icon = value === 'woman' ? PersonStanding : value === 'man' ? UserRound : Landmark;
  return (
    <button
      type="button"
      className={`run-persona${current === value ? ' is-selected' : ''}`}
      aria-pressed={current === value}
      onClick={() => onSelect(value)}
      data-no-swipe="true"
    >
      <span className="run-persona-icon"><Icon size={22} strokeWidth={2.2} aria-hidden="true" /></span>
      <span className="run-persona-copy">
        <strong>{persona.name}</strong>
        <small>{persona.trait}</small>
      </span>
    </button>
  );
}

function YearOption({
  year,
  current,
  onSelect,
}: {
  year: StudentYear;
  current: StudentYear | null;
  onSelect: (year: StudentYear) => void;
}) {
  const tag = YEAR_TAGS[year];
  const selected = current === year;
  return (
    <button
      type="button"
      className={`run-year${selected ? ' is-selected' : ''}`}
      aria-pressed={selected}
      onClick={() => onSelect(year)}
      data-no-swipe="true"
    >
      <span className="run-year-num">0{year}</span>
      <span className="run-year-name">{tag.label.replace(' year', '')}</span>
      <span className="run-year-tag"><i style={{ backgroundColor: tag.hex }} />{tag.colorName}</span>
    </button>
  );
}

function SetupPanel({
  gender,
  year,
  onGender,
  onYear,
  onStart,
  canStart,
  visibleButtons,
  onVisibleButtons,
  bestScore,
  onOpenLeaderboard,
}: {
  gender: RunnerGender | null;
  year: StudentYear | null;
  onGender: (gender: RunnerGender) => void;
  onYear: (year: StudentYear) => void;
  onStart: () => void;
  canStart: boolean;
  visibleButtons: boolean;
  onVisibleButtons: (value: boolean) => void;
  bestScore: number;
  onOpenLeaderboard: () => void;
}) {
  const [step, setStep] = useState(0);
  const [nameInput, setNameInput] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const player = usePlayer();
  const persona = gender ? PERSONAS[gender] : null;

  const lockNameAndContinue = () => {
    if (player) {
      setStep(1);
      return;
    }
    const validation = validatePlayerName(nameInput);
    if (!validation.ok) {
      setNameError(validation.error);
      return;
    }
    try {
      claimName(validation.name);
      setNameError(null);
      setStep(1);
    } catch (err) {
      setNameError(err instanceof Error ? err.message : 'That name could not be claimed on this device.');
    }
  };

  const stepBtn = (active: boolean, done: boolean, disabled = false) =>
    `inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 text-[11px] font-black transition ${
      active
        ? 'border-[#35144e] bg-gradient-to-r from-[#662793] to-[#411c68] text-[#ffd34b] shadow-[0_2px_0_#2a0f45]'
        : done
          ? 'border-[#35144e]/30 bg-[#e9f7ee] text-[#1e7a5a]'
          : 'border-[#35144e]/15 bg-white text-[#96789f] hover:border-[#35144e]/35'
    } ${disabled ? 'cursor-not-allowed opacity-50 hover:border-[#35144e]/15' : ''}`;

  const ghostBtn =
    'inline-flex items-center gap-1 rounded-2xl border-2 border-[#35144e]/25 bg-white px-4 text-sm font-black text-[#35144e] transition hover:border-[#35144e]/50';

  return (
    <section className="run-setup" aria-label="Choose your runner" data-no-swipe="true">
      <div className="run-setup-head">
        <div>
          <strong>Build your runner</strong>
          <small>3 quick steps · name, runner, colour — then run</small>
        </div>
        {bestScore > 0 && <span className="run-best-chip">BEST {formatNumber(bestScore)}</span>}
      </div>

      {/* Stepper progress */}
      <div className="mb-3 flex items-center gap-2" role="group" aria-label="Setup steps">
        <button
          type="button"
          className={stepBtn(step === 0, step > 0)}
          aria-current={step === 0 ? 'step' : undefined}
          onClick={() => setStep(0)}
          data-no-swipe="true"
        >
          1 · Your name
        </button>
        <span className="h-0.5 flex-1 rounded-full bg-[#35144e]/12" aria-hidden="true" />
        <button
          type="button"
          className={stepBtn(step === 1, step > 1)}
          aria-current={step === 1 ? 'step' : undefined}
          onClick={() => setStep(1)}
          data-no-swipe="true"
        >
          2 · Runner
        </button>
        <span className="h-0.5 flex-1 rounded-full bg-[#35144e]/12" aria-hidden="true" />
        <button
          type="button"
          className={stepBtn(step === 2, false, !gender)}
          aria-current={step === 2 ? 'step' : undefined}
          onClick={() => { if (gender) setStep(2); }}
          disabled={!gender}
          data-no-swipe="true"
        >
          3 · Colour &amp; go
        </button>
      </div>

      {step === 0 && (
        <div key="step-name" className="chrome-anim-up">
          {player ? (
            <>
              <div className="mb-3 rounded-2xl border-2 border-[#35144e] bg-gradient-to-r from-[#662793] to-[#411c68] px-4 py-3.5 text-white shadow-[0_3px_0_#2a0f45]">
                <p className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.18em] text-[#ffd34b]">
                  <BadgeCheck className="h-4 w-4" aria-hidden="true" /> Racing as — locked to this device
                </p>
                <p className="mt-1 truncate text-2xl font-black">{player.name}</p>
                <p className="mt-0.5 text-[11px] font-bold text-white/70">
                  This name tops the leaderboard with every run. It can't be changed later.
                </p>
              </div>
              <button className="run-start-btn" type="button" onClick={() => setStep(1)} data-no-swipe="true">
                <span>That's me — pick my runner</span>
                <ArrowRight aria-hidden="true" size={20} strokeWidth={2.6} />
              </button>
            </>
          ) : (
            <>
              <p className="text-sm font-black text-[#35144e]">What should the leaderboard call you?</p>
              <p className="mt-0.5 text-xs font-semibold text-[#96789f]">
                No account, no password — your name locks to this device only, and can't be changed later. Pick one you like!
              </p>
              <div className="mt-3">
                <div className="flex items-center gap-2 rounded-2xl border-2 border-[#35144e]/25 bg-white px-3.5 py-1 shadow-sm transition focus-within:border-[#ffc94d]">
                  <UserRound className="h-4.5 w-4.5 shrink-0 text-[#6b2d8f]" aria-hidden="true" />
                  <input
                    type="text"
                    value={nameInput}
                    maxLength={PLAYER_NAME_MAX}
                    onChange={(e) => {
                      setNameInput(e.target.value);
                      if (nameError) setNameError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        lockNameAndContinue();
                      }
                    }}
                    placeholder="Enter your runner name…"
                    aria-label="Runner name for the leaderboard"
                    aria-invalid={Boolean(nameError)}
                    className="min-w-0 flex-1 bg-transparent py-2.5 text-base font-black text-[#35144e] placeholder:font-bold placeholder:text-[#c3a6cf] focus:outline-none"
                  />
                  <span className={`shrink-0 text-[10px] font-black tabular-nums ${nameInput.length >= PLAYER_NAME_MAX ? 'text-[#c2432b]' : 'text-[#b49ab5]'}`}>
                    {nameInput.length}/{PLAYER_NAME_MAX}
                  </span>
                </div>
                {nameError ? (
                  <p role="alert" className="mt-2 rounded-xl bg-[#ffe3d9] px-3 py-2 text-xs font-bold text-[#9a2f1a]">
                    {nameError}
                  </p>
                ) : (
                  <p className="mt-2 text-[11px] font-bold text-[#b49ab5]">
                    2–{PLAYER_NAME_MAX} characters · letters, numbers, spaces, dots &amp; dashes.
                  </p>
                )}
              </div>
              <button className="run-start-btn" type="button" onClick={lockNameAndContinue} data-no-swipe="true">
                <span>Lock my name &amp; continue</span>
                <ArrowRight aria-hidden="true" size={20} strokeWidth={2.6} />
              </button>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="mt-2 w-full text-center text-xs font-black text-[#96789f] underline decoration-dotted underline-offset-4 transition hover:text-[#6b2d8f]"
                data-no-swipe="true"
              >
                Skip for now — play as guest
              </button>
            </>
          )}
        </div>
      )}

      {step === 1 && (
        <div key="step-runner" className="chrome-anim-up">
          <fieldset className="run-fieldset">
            <legend><span>02</span> Who's running?</legend>
            <div className="run-personas">
              <GenderOption value="woman" current={gender} onSelect={onGender} />
              <GenderOption value="man" current={gender} onSelect={onGender} />
              <GenderOption value="aadhi" current={gender} onSelect={onGender} />
            </div>
          </fieldset>
          <div className="flex items-stretch gap-2">
            <button
              type="button"
              onClick={() => setStep(0)}
              className={ghostBtn}
              aria-label="Back to runner name"
              data-no-swipe="true"
            >
              <ChevronLeft size={17} aria-hidden="true" /> Back
            </button>
            <button
              className="run-start-btn flex-1"
              type="button"
              disabled={!gender}
              onClick={() => setStep(2)}
              data-no-swipe="true"
            >
              <span>{gender ? `${persona?.name} it is — pick your colour` : 'Pick a runner first'}</span>
              <ArrowRight aria-hidden="true" size={20} strokeWidth={2.6} />
            </button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div key="step-colour" className="chrome-anim-up">
          <fieldset className="run-fieldset">
            <legend><span>03</span> ID colour = backpack colour</legend>
            <div className="run-years">
              {([1, 2, 3, 4] as StudentYear[]).map((item) => (
                <YearOption key={item} year={item} current={year} onSelect={onYear} />
              ))}
            </div>
            <p className="run-year-note">
              {year
                ? <><strong>{YEAR_TAGS[year].label}</strong><span className="run-year-dot" style={{ backgroundColor: YEAR_TAGS[year].hex }} /> tag on your pack</>
                : 'Brown · Red · Yellow · Green — the real REC year tags.'}
            </p>
          </fieldset>
          <div className="run-boosters" aria-label="Campus rewards">
            <span className="run-booster"><i className="run-booster-ic is-od"><ShieldCheck size={16} /></i><span><strong>OD slip</strong><small>one save</small></span></span>
            <span className="run-booster"><i className="run-booster-ic is-club"><Star size={16} /></i><span><strong>Club event</strong><small>2× score</small></span></span>
            <span className="run-booster"><i className="run-booster-ic is-hack"><Zap size={16} /></i><span><strong>Hackathon</strong><small>speed burst</small></span></span>
          </div>
          <label className="run-toggle">
            <input type="checkbox" checked={visibleButtons} onChange={(event) => onVisibleButtons(event.currentTarget.checked)} />
            <span className="run-toggle-ui" aria-hidden="true" />
            <span className="run-toggle-copy"><strong>On-screen buttons</strong><small>Keys &amp; swipes work too</small></span>
          </label>
          {persona && year && (
            <p className="mb-2 text-center text-[11px] font-black uppercase tracking-wider text-[#96789f]">
              {player ? <span className="text-[#6b2d8f]">{player.name}</span> : 'Guest'} · {persona.name} · {YEAR_TAGS[year].label.replace(' year', '')} · {YEAR_TAGS[year].colorName} tag
            </p>
          )}
          <button
            type="button"
            onClick={onOpenLeaderboard}
            className="mb-3 inline-flex w-full items-center justify-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-[#96789f] transition hover:text-[#6b2d8f]"
            aria-label="Open leaderboard"
            data-no-swipe="true"
          >
            <Trophy className="h-3.5 w-3.5" aria-hidden="true" /> {player ? 'See where you stand' : 'See the rankings'}
          </button>
          <div className="flex items-stretch gap-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className={ghostBtn}
              aria-label="Back to runner selection"
              data-no-swipe="true"
            >
              <ChevronLeft size={17} aria-hidden="true" /> Back
            </button>
            <button className="run-start-btn flex-1" type="button" disabled={!canStart} onClick={onStart} data-no-swipe="true">
              <span>{canStart ? 'Start chapter 1 — run the campus' : 'Pick your ID colour'}</span>
              <ArrowRight aria-hidden="true" size={20} strokeWidth={2.6} />
            </button>
          </div>
        </div>
      )}
      <p className="run-setup-keys">← → lanes · ↑ / tap jump · ↓ slide · slide mid-air = slam</p>
    </section>
  );
}

function GameHeader({
  phase,
  stats,
  onPause,
  onOpenMap,
  musicEnabled,
  onToggleMusic,
  onOpenLeaderboard,
}: {
  phase: GamePhase;
  stats: RunStats;
  onPause: () => void;
  onOpenMap: () => void;
  musicEnabled: boolean;
  onToggleMusic: () => void;
  onOpenLeaderboard: () => void;
}) {
  const player = usePlayer();
  if (phase === 'playing' || phase === 'countdown') {
    const care = Math.max(0, Math.round(stats.careMeter));
    return (
      <div className="run-hud2" aria-label="Run stats">
        <div className="run-hud2-left">
          <div className="run-hud2-brand" aria-hidden="true">
            <span>R</span> REC RUN
          </div>
          <div className="run-hud2-score">
            <strong>{formatNumber(stats.score)}</strong>
            <span>{formatDistance(stats.distance)}</span>
          </div>
          {stats.multiplier > 1 && (
            <div className="run-hud2-combo">
              <span>×{stats.multiplier} · combo {stats.combo}</span>
              <i aria-hidden="true"><b style={{ width: `${Math.round(stats.comboFraction * 100)}%` }} /></i>
            </div>
          )}
        </div>

        <div className="run-hud2-progress" aria-hidden="true">
          <span>CHAPTER {stats.chapter} · {stats.circuitName.toUpperCase()}</span>
          <div className="run-hud2-track">
            <i className="run-hud2-fill" style={{ width: `${Math.round(stats.routeProgress * 100)}%` }} />
            {stats.landmarks.map((lm, i) => (
              <span
                key={`${lm.name}-${i}`}
                className={`run-hud2-dot${stats.routeProgress >= lm.fraction ? ' is-hit' : ''}`}
                style={{ left: `${Math.round(lm.fraction * 1000) / 10}%` }}
                title={lm.name}
              />
            ))}
            <span className="run-hud2-head" style={{ left: `${Math.round(stats.routeProgress * 1000) / 10}%` }} />
          </div>
        </div>

        <div className="run-hud2-right">
          <div className="run-hud2-tools">
            <span className="run-hud2-coins" aria-label={`${formatNumber(stats.coins)} campus coins`}>
              <Coins size={14} aria-hidden="true" />{formatNumber(stats.coins)}
            </span>
            {stats.shield && <span className="run-hud2-pow is-od" title="OD cover active" aria-label="OD cover active"><ShieldCheck size={13} /></span>}
            {stats.scoreBoost && <span className="run-hud2-pow is-club" title="Club event — double score" aria-label="Double score active"><Star size={13} /></span>}
            {stats.speedBoost && <span className="run-hud2-pow is-hack" title="Hackathon burst" aria-label="Speed burst active"><Zap size={13} /></span>}
            <button
              type="button"
              className={`run-hud2-iconbtn${musicEnabled ? '' : ' is-muted'}`}
              onClick={onToggleMusic}
              aria-label={musicEnabled ? 'Turn music off' : 'Turn music on'}
              aria-pressed={musicEnabled}
              data-no-swipe="true"
            >
              {musicEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
            </button>
            {phase === 'playing' && (
              <button type="button" className="run-hud2-iconbtn" onClick={onPause} aria-label="Pause run" data-no-swipe="true">
                <Pause size={15} fill="currentColor" />
              </button>
            )}
          </div>
          <div className={`run-care2${care < 40 ? ' is-danger' : ''}`} role="img" aria-label={`Student Care ${care} percent; the chaser is closing in`}>
            <Eye size={13} aria-hidden="true" />
            <span className="run-care2-bar" aria-hidden="true"><i style={{ width: `${care}%` }} /></span>
            <b>{care}</b>
          </div>
        </div>

        <div className="run-hud2-next">
          <MapPin size={11} aria-hidden="true" />
          <span>{stats.nextLandmark}</span>
          <b>{formatDistance(stats.nextLandmarkDistance)}</b>
        </div>
      </div>
    );
  }
  return (
    <header className="run-topbar">
      <div className="run-brand">
        <span className="run-brand-mark">R</span>
        <span className="run-brand-name"><strong>REC RUN</strong><small>Rajalakshmi Engineering College</small></span>
      </div>
      <span className="run-topbar-loc"><span className="run-loc-dot" /> Thandalam · 4:33 PM <Sun size={13} aria-hidden="true" /></span>
      <button
        type="button"
        className="run-topbar-btn is-ranks"
        onClick={onOpenLeaderboard}
        aria-label={player ? `Leaderboard — racing as ${player.name} on this device` : 'Leaderboard — claim your device runner name'}
        data-no-swipe="true"
      >
        <Trophy size={15} aria-hidden="true" /><span>{player ? player.name : 'Ranks'}</span>
      </button>
      <button
        type="button"
        className={`run-topbar-btn${musicEnabled ? '' : ' is-muted'}`}
        onClick={onToggleMusic}
        aria-label={musicEnabled ? 'Turn music off' : 'Turn music on'}
        aria-pressed={musicEnabled}
        data-no-swipe="true"
      >
        {musicEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}<span>{musicEnabled ? 'Music on' : 'Music off'}</span>
      </button>
      <button type="button" className="run-topbar-btn is-map" onClick={onOpenMap} aria-label="Explore 3D campus map" data-no-swipe="true">
        <MapIcon size={15} aria-hidden="true" /><span>3D Map</span>
      </button>
    </header>
  );
}

const RUN_TIPS = [
  'Slide mid-air to slam down fast — then sprint out of the slide.',
  'Shave past obstacles in the next lane: near-misses build your combo.',
  'Grab OD slips before the Workshop Avenue stretch. Crowds get thick there.',
  'Coins are worth more the longer your combo lives. Keep the chain alive.',
  'Green means go: hackathon bursts chew distance — and shrink the gap behind you… wait.',
];

function RunOverlay({
  phase,
  stats,
  profile,
  onResume,
  onRestart,
  onSetup,
  onOpenMap,
  onOpenLeaderboard,
}: {
  phase: GamePhase;
  stats: RunStats;
  profile: RunnerProfile | null;
  onResume: () => void;
  onRestart: () => void;
  onSetup: () => void;
  onOpenMap: () => void;
  onOpenLeaderboard: () => void;
}) {
  const player = usePlayer();
  if (phase === 'playing' || phase === 'intro' || phase === 'countdown') return null;
  const tag = profile ? YEAR_TAGS[profile.year] : null;
  const paused = phase === 'paused';
  const tip = RUN_TIPS[Math.floor(stats.distance / 300) % RUN_TIPS.length];
  return (
    <div className="run-modal-scrim" data-no-swipe="true">
      <section className="run-modal-card" role="dialog" aria-modal="true" aria-labelledby="run-modal-title">
        <div className="run-modal-top">
          <span>{paused ? 'Paused' : <>Student Care · caught at <b>{stats.landmark}</b></>}</span>
          <button type="button" onClick={paused ? onResume : onSetup} aria-label={paused ? 'Resume run' : 'Choose another runner'} data-no-swipe="true"><X size={17} /></button>
        </div>
        <h2 id="run-modal-title">{paused ? 'Take a breath.' : 'Caught!'}</h2>
        <p className="run-modal-copy">
          {paused
            ? 'The campus (and the senior behind you) can wait a moment.'
            : 'Shake it off — Student Care is buying you coffee and a warning. Run it back.'}
        </p>
        {!paused && (
          <>
            <div className="run-stars" aria-label={`${stats.stars} of 3 stars`}>
              {[0, 1, 2].map((i) => (
                <Star key={i} size={30} className={i < stats.stars ? 'is-on' : ''} fill={i < stats.stars ? 'currentColor' : 'none'} aria-hidden="true" />
              ))}
              {stats.newBest && <span className="run-best-stamp">New best!</span>}
            </div>
            <div className="run-result-grid">
              <div><span>Score</span><strong>{formatNumber(stats.score)}</strong></div>
              <div><span>Distance</span><strong>{formatDistance(stats.distance)}</strong></div>
              <div><span>Coins</span><strong>{formatNumber(stats.coins)}</strong></div>
              <div><span>Near misses</span><strong>{formatNumber(stats.nearMisses)}</strong></div>
              <div><span>Best combo</span><strong>×{stats.bestCombo}</strong></div>
              <div><span>Chapter</span><strong>{stats.chapter} · {stats.circuitName}</strong></div>
            </div>
            <p className="run-tip"><Sparkles size={14} aria-hidden="true" /> {tip}</p>
          </>
        )}
        <div className="run-modal-runner">
          <span className="run-modal-tagdot" style={{ backgroundColor: tag?.hex ?? '#855b3c' }} />
          <span>
            {player ? <strong className="text-[#6b2d8f]">{player.name}</strong> : null}
            {profile ? `${player ? ' · ' : ''}${YEAR_TAGS[profile.year].label} · ${YEAR_TAGS[profile.year].colorName} ID` : 'REC student'}
          </span>
        </div>
        <button className="run-start-btn is-modal" type="button" onClick={paused ? onResume : onRestart} data-no-swipe="true">
          <span>{paused ? 'Resume run' : 'Run it back'}</span>
          {paused ? <Play size={17} fill="currentColor" /> : <RotateCcw size={17} />}
        </button>
        <div className="run-modal-actions">
          <button type="button" onClick={paused ? onRestart : onSetup} data-no-swipe="true">{paused ? 'Restart' : 'Change runner'}</button>
          {!paused && (
            <button type="button" onClick={onOpenLeaderboard} data-no-swipe="true" aria-label="View leaderboard rankings">
              <Trophy size={14} aria-hidden="true" /> Rankings
            </button>
          )}
          <button type="button" onClick={onOpenMap} data-no-swipe="true">Open campus map</button>
        </div>
        {!paused && <p className="run-restart-hint">Space / Enter to run again</p>}
      </section>
    </div>
  );
}

function TouchControls({ onAction }: { onAction: (action: 'left' | 'right' | 'jump' | 'slide') => void }) {
  return (
    <div className="run-touch" data-no-swipe="true" aria-label="Touch controls">
      <button type="button" onClick={() => onAction('left')} aria-label="Move one lane left"><ArrowLeft size={20} /><small>Left</small></button>
      <button type="button" onClick={() => onAction('right')} aria-label="Move one lane right"><ArrowRight size={20} /><small>Right</small></button>
      <button type="button" onClick={() => onAction('jump')} aria-label="Jump"><ArrowUp size={20} /><small>Jump</small></button>
      <button type="button" onClick={() => onAction('slide')} aria-label="Slide"><ArrowDown size={20} /><small>Slide</small></button>
    </div>
  );
}

function GameOverlays({
  phase,
  stats,
  profile,
  onPause,
  onResume,
  onRestart,
  onSetup,
  onOpenMap,
  onAction,
  visibleButtons,
  musicEnabled,
  onToggleMusic,
  onOpenLeaderboard,
}: {
  phase: GamePhase;
  stats: RunStats;
  profile: RunnerProfile | null;
  onPause: () => void;
  onResume: () => void;
  onRestart: () => void;
  onSetup: () => void;
  onOpenMap: () => void;
  onAction: (action: 'left' | 'right' | 'jump' | 'slide') => void;
  visibleButtons: boolean;
  musicEnabled: boolean;
  onToggleMusic: () => void;
  onOpenLeaderboard: () => void;
}) {
  const inRun = phase === 'playing' || phase === 'countdown';
  return (
    <>
      <div className={`scene-tone${inRun ? ' is-playing' : ''}`} aria-hidden="true" />
      {inRun && <div className="run-vignette" aria-hidden="true" />}
      {inRun && stats.speedBoost && <div className="run-speedlines" aria-hidden="true" />}
      {!!(inRun && stats.careMeter < 40) && <div className="run-danger-vignette" aria-hidden="true" />}
      <GameHeader phase={phase} stats={stats} onPause={onPause} onOpenMap={onOpenMap} musicEnabled={musicEnabled} onToggleMusic={onToggleMusic} onOpenLeaderboard={onOpenLeaderboard} />
      {phase === 'countdown' && stats.countdown > 0 && (
        <div className="run-countdown" key={stats.countdown} aria-live="assertive">{stats.countdown}</div>
      )}
      {phase === 'playing' && stats.toast && (
        <div className={`run-toast${stats.hitFlash ? ' is-hit' : ''}`} role="status">
          <span className="run-toast-icon">!</span><strong>{stats.toast}</strong><span className="run-toast-spark">✦</span>
        </div>
      )}
      {phase === 'playing' && visibleButtons && <TouchControls onAction={onAction} />}
      <RunOverlay phase={phase} stats={stats} profile={profile} onResume={onResume} onRestart={onRestart} onSetup={onSetup} onOpenMap={onOpenMap} onOpenLeaderboard={onOpenLeaderboard} />
      {!inRun && phase !== 'intro' && (
        <footer className="run-footer-credit">
          <span>© OpenStreetMap contributors · campus terrain model</span><span>Thandalam / Chennai</span>
        </footer>
      )}
    </>
  );
}

function CampusRunner({ onOpenMap }: { onOpenMap: () => void }) {
  const [campus, setCampus] = useState<CampusData | null>(null);
  const [loadProgress, setLoadProgress] = useState(0.05);
  const [loadStage, setLoadStage] = useState('Loading the REC grounds');
  const [loadError, setLoadError] = useState<CampusLoadError | null>(null);
  const [gender, setGender] = useState<RunnerGender | null>(() => readProfile()?.gender ?? null);
  const [year, setYear] = useState<StudentYear | null>(() => readProfile()?.year ?? null);
  const [visibleButtons, setVisibleButtons] = useState(readVisibleButtons);
  const [phase, setPhase] = useState<GamePhase>('intro');
  const [stats, setStats] = useState<RunStats>(emptyStats());
  const [showHowTo, setShowHowTo] = useState(false);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [best, setBest] = useState<BestRun>(readBest);
  const [musicEnabled, setMusicEnabled] = useState(true);

  const phaseRef = useRef<GamePhase>('intro');
  const runtimeRef = useRef<GameRuntime>(createRuntime());
  const bestRef = useRef(best);
  const pointerStartRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);

  const startPose = useMemo(() => campus ? getRunnerStart(campus) : DEFAULT_START, [campus]);
  const collisionField = useMemo<WorldCollisionField | null>(
    () => campus ? buildWorldCollisionField(campus) : null,
    [campus]
  );
  const campusPathField = useMemo<CampusPathField | null>(
    () => campus ? buildCampusPathField(campus) : null,
    [campus]
  );
  const pathGraph = useMemo<PathGraph | null>(
    () => campus ? buildPathGraph(campus) : null,
    [campus]
  );
  const circuitSet = useMemo<CircuitSet | null>(
    () => campus && pathGraph ? buildCircuitSet(campus, pathGraph) : null,
    [campus, pathGraph]
  );
  const openingRoutes = useMemo<CircuitRoute[]>(
    () => circuitSet && pathGraph
      ? circuitSet.circuits.map((_, index) => buildOpeningRoute(pathGraph, circuitSet, index))
      : [],
    [circuitSet, pathGraph]
  );
  const profile = useMemo<RunnerProfile | null>(
    () => gender && year ? { gender, year } : null,
    [gender, year]
  );
  const previewProfile = useMemo<RunnerProfile>(
    () => ({ gender: gender ?? 'aadhi', year: year ?? 1 }),
    [gender, year]
  );
  const lighting = useMemo(
    // Golden-hour key light for the run — warm sun, long sky gradient (the map keeps its own time).
    () => computeLightingState(16.55, campus?.meta.origin ?? [80.0036, 13.0088], '2026-12-13'),
    [campus]
  );

  const triggerLoad = useCallback(() => {
    setLoadError(null);
    loadCampusData((fraction, stage) => {
      setLoadProgress(fraction);
      setLoadStage(stage);
    })
      .then((data) => {
        setCampus(data);
        const pose = getRunnerStart(data);
        runtimeRef.current = createRuntime(pose);
        setStats(emptyStats());
        setLoadProgress(1);
      })
      .catch((error) => {
        if (error instanceof CampusLoadError) setLoadError(error);
        else setLoadError(new CampusLoadError('network', error instanceof Error ? error.message : 'Unable to load campus data.'));
      });
  }, []);

  useEffect(() => { triggerLoad(); }, [triggerLoad]);
  useEffect(() => () => { stopBackgroundMusic(); }, []);
  useEffect(() => {
    bestRef.current = best;
    try { localStorage.setItem(BEST_KEY, JSON.stringify(best)); } catch { /* Bests are an enhancement, never a blocker. */ }
  }, [best]);
  useEffect(() => {
    if (!profile) return;
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)); } catch { /* Profile selection remains in memory. */ }
  }, [profile]);
  useEffect(() => {
    try { localStorage.setItem(BUTTONS_KEY, String(visibleButtons)); } catch { /* Setting remains in memory. */ }
  }, [visibleButtons]);
  useEffect(() => {
    if (campus && pathGraph && campusPathField && circuitSet) {
      runtimeRef.current = createRuntime(startPose, pathGraph, campusPathField, circuitSet, openingRoutes);
      setStats(emptyStats());
    }
  }, [campus, startPose, pathGraph, campusPathField, circuitSet, openingRoutes]);

  const setGamePhase = useCallback((next: GamePhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const toggleMusic = useCallback(() => {
    const next = !musicEnabled;
    setMusicEnabled(next);
    void setBackgroundMusic(next);
  }, [musicEnabled]);

  const performAction = useCallback((action: 'left' | 'right' | 'jump' | 'slide') => {
    if (phaseRef.current !== 'playing') return false;
    const runtime = runtimeRef.current;
    if (action === 'left') runtime.pathLane = Math.max(-1, runtime.pathLane - 1) as -1 | 0 | 1;
    if (action === 'right') runtime.pathLane = Math.min(1, runtime.pathLane + 1) as -1 | 0 | 1;
    if (action === 'jump') {
      if (runtime.jumpTimer <= 0.04 && runtime.slideTimer <= 0.04) {
        runtime.jumpTimer = JUMP_DURATION;
        runtime.slideTimer = 0;
        runtime.jumpBufferedUntil = 0;
        runtime.jumpedAt = runtime.elapsed;
        playJump();
      } else {
        // Input buffer: a jump pressed just before landing still fires.
        runtime.jumpBufferedUntil = runtime.elapsed + 0.16;
      }
    }
    if (action === 'slide') {
      if (runtime.jumpTimer > 0.04) {
        // Air-slam: cancel the jump, hit the ground sliding.
        runtime.jumpTimer = 0;
        runtime.landedAt = runtime.elapsed;
        runtime.slideTimer = SLIDE_DURATION;
        runtime.slidAt = runtime.elapsed;
        runtime.slideBufferedUntil = 0;
        playLand(true);
        playSlide();
      } else if (runtime.slideTimer <= 0.04) {
        runtime.slideTimer = SLIDE_DURATION;
        runtime.slidAt = runtime.elapsed;
        runtime.slideBufferedUntil = 0;
        playSlide();
      } else {
        runtime.slideBufferedUntil = runtime.elapsed + 0.16;
      }
    }
    setShowHowTo(false);
    return true;
  }, []);

  const startRun = useCallback(() => {
    if (!profile || !campus || !circuitSet) return;
    runtimeRef.current = createRuntime(startPose, pathGraph, campusPathField, circuitSet, openingRoutes);
    setStats(makeRunStats(runtimeRef.current, false, circuitSet, openingRoutes));
    setShowHowTo(!visibleButtons);
    if (musicEnabled) void setBackgroundMusic(true);
    setGamePhase('countdown');
  }, [profile, campus, startPose, pathGraph, campusPathField, circuitSet, openingRoutes, visibleButtons, musicEnabled, setGamePhase]);

  const resetToSetup = useCallback(() => {
    runtimeRef.current = createRuntime(startPose, pathGraph, campusPathField, circuitSet, openingRoutes);
    setStats(emptyStats());
    setShowHowTo(false);
    setGamePhase('intro');
  }, [startPose, pathGraph, campusPathField, circuitSet, openingRoutes, setGamePhase]);

  const resetRun = useCallback(() => {
    if (!campus || !profile || !circuitSet) return;
    runtimeRef.current = createRuntime(startPose, pathGraph, campusPathField, circuitSet, openingRoutes);
    setStats(makeRunStats(runtimeRef.current, false, circuitSet, openingRoutes));
    setShowHowTo(!visibleButtons);
    if (musicEnabled) void setBackgroundMusic(true);
    setGamePhase('countdown');
  }, [campus, profile, startPose, pathGraph, campusPathField, circuitSet, openingRoutes, visibleButtons, musicEnabled, setGamePhase]);

  const pauseRun = useCallback(() => {
    if (phaseRef.current === 'playing') setGamePhase('paused');
  }, [setGamePhase]);

  const resumeRun = useCallback(() => {
    if (phaseRef.current === 'paused') setGamePhase('playing');
  }, [setGamePhase]);

  useEffect(() => {
    if (!campus || !collisionField || !campusPathField || !pathGraph || !circuitSet || openingRoutes.length === 0) return;
    let raf = 0;
    let previous = performance.now();
    let lastHud = 0;

    const canMoveTo = (
      x: number,
      z: number,
      state: GameRuntime,
      now: number,
      fromX = state.positionX,
      fromZ = state.positionZ
    ) => {
      if (!isCampusPathMoveClear(fromX, fromZ, x, z, campusPathField)) {
        return { id: 'campus-path-edge', kind: null as ObstacleKind | null };
      }
      if (!isWorldPositionClear(x, z, collisionField)) return { id: 'campus-wall', kind: null as ObstacleKind | null };
      const route = getActiveRoute(state, circuitSet, openingRoutes);
      const candidateObstacles = getCircuitHazards(
        state.runSeed,
        route,
        pathGraph,
        campusPathField,
        state.circuitsCompleted
      );
      for (const obstacle of candidateObstacles) {
        if (state.skippedHazards.has(obstacle.id)) continue;
        if (state.runDistance < START_WARMUP_METRES && Math.hypot(obstacle.x - startPose.x, obstacle.z - startPose.z) < 35) continue;
        const dx = x - obstacle.x;
        const dz = z - obstacle.z;
        const distance = Math.hypot(dx, dz);
        if (distance > obstacle.radius + PLAYER_RADIUS + 0.3) continue;
        if (canClearObstacle(obstacle.kind, state)) {
          const passId = `clean:${obstacle.id}`;
          if (!state.hitWorldObjects.has(passId)) {
            state.hitWorldObjects.add(passId);
            state.cleanPasses += 1;
            state.careMeter = Math.min(100, state.careMeter + 0.35);
          }
          continue;
        }
        return { id: obstacle.id, kind: obstacle.kind };
      }
      void now;
      return null;
    };

    const collectNearbyPickups = (state: GameRuntime) => {
      const route = getActiveRoute(state, circuitSet, openingRoutes);
      const pickups = getCircuitPickups(
        state.runSeed,
        route,
        pathGraph,
        campusPathField,
        state.circuitsCompleted
      );
      for (const pickup of pickups) {
        if (state.collectedPickups.has(pickup.id)) continue;
        if (Math.hypot(state.positionX - pickup.x, state.positionZ - pickup.z) > PICKUP_RADIUS) continue;
        state.collectedPickups.add(pickup.id);
        collectPickup(state, pickup.kind, pickup.x, pickup.z);
      }
    };

    const addStumble = (state: GameRuntime, obstacleId: string, now: number) => {
      if (obstacleId === 'campus-path-edge') {
        if (state.elapsed >= state.stumbleCooldownUntil) {
          queueToast(state, 'KEEP TO THE CAMPUS PATHS');
          state.stumbleCooldownUntil = state.elapsed + 0.65;
        }
        return;
      }
      if (obstacleId !== 'campus-wall' && state.hitWorldObjects.has(obstacleId)) return;
      if (state.elapsed < state.stumbleCooldownUntil) return;
      if (obstacleId !== 'campus-wall') state.hitWorldObjects.add(obstacleId);
      state.stumbleAt = state.elapsed;
      if (state.shield) {
        state.shield = false;
        state.careMeter = Math.max(0, state.careMeter - 7);
        queueToast(state, 'OD SLIP USED · KEEP MOVING');
        playStumble();
      } else {
        state.careMeter = Math.max(0, state.careMeter - (obstacleId === 'campus-wall' ? 12 : 18));
        state.combo = 0;
        queueToast(state, obstacleId === 'campus-wall' ? 'WALL SLIDE · WATCH THE EDGE' : 'STUMBLE · FIND A CLEAR LINE');
        playStumble();
      }
      state.hitFlashUntil = now + 300;
      // Keep real-time feedback/UI alive, but nearly freeze gameplay for 70 ms.
      // Extending the deadline on another hit avoids a visible double-step.
      state.hitstopUntil = Math.max(state.hitstopUntil, now + 70);
      state.stumbleCooldownUntil = state.elapsed + 0.8;
    };

    const tick = (now: number) => {
      const wallDt = Math.min(0.05, Math.max(0, (now - previous) / 1000));
      previous = now;
      const runtime = runtimeRef.current;
      const dt = now < runtime.hitstopUntil ? wallDt * 0.05 : wallDt;

      if (phaseRef.current === 'countdown') {
        runtime.countdownT -= wallDt;
        const shown = Math.max(0, Math.ceil(runtime.countdownT));
        if (shown !== runtime.lastCountdownShown && shown > 0) {
          runtime.lastCountdownShown = shown;
          playCountdown(false);
        }
        if (runtime.countdownT <= 0) {
          runtime.countdownT = 0;
          playCountdown(true);
          queueToast(runtime, 'GO! · OUTRUN STUDENT CARE');
          setGamePhase('playing');
        }
        if (now - lastHud > 90) {
          lastHud = now;
          setStats(makeRunStats(runtime, false, circuitSet, openingRoutes));
        }
      } else if (phaseRef.current === 'playing') {
        runtime.elapsed += dt;
        const difficultySpeed = Math.min(RUN_MAX_SPEED, RUN_START_SPEED + runtime.runDistance * SPEED_RAMP_PER_METRE);
        runtime.speed = difficultySpeed * (runtime.speedBoostUntil > runtime.elapsed ? SPEED_BURST_MULTIPLIER : 1);
        const wasAirborne = runtime.jumpTimer > 0;
        runtime.jumpTimer = Math.max(0, runtime.jumpTimer - dt);
        runtime.slideTimer = Math.max(0, runtime.slideTimer - dt);
        // Landing: stamp the moment for squash FX + camera dip (slam stamps its own).
        if (wasAirborne && runtime.jumpTimer <= 0 && runtime.slideTimer <= 0) {
          if (runtime.landedAt !== runtime.elapsed) {
            runtime.landedAt = runtime.elapsed;
            playLand(false);
          }
        }
        // Consume buffered inputs pressed slightly before landing.
        if (runtime.jumpBufferedUntil > runtime.elapsed && runtime.jumpTimer <= 0 && runtime.slideTimer <= 0) {
          runtime.jumpBufferedUntil = 0;
          runtime.jumpTimer = JUMP_DURATION;
          runtime.jumpedAt = runtime.elapsed;
          playJump();
        }
        if (runtime.slideBufferedUntil > runtime.elapsed && runtime.slideTimer <= 0) {
          runtime.slideBufferedUntil = 0;
          runtime.slideTimer = SLIDE_DURATION;
          runtime.slidAt = runtime.elapsed;
          playSlide();
        }
        runtime.stridePhase += dt * runtime.speed * (runtime.jumpTimer > 0 ? 0.45 : runtime.slideTimer > 0 ? 0.3 : 1.3);
        if (runtime.combo > 0 && runtime.elapsed > runtime.comboUntil) runtime.combo = 0;

        const oldX = runtime.positionX;
        const oldZ = runtime.positionZ;
        const activeRoute = getActiveRoute(runtime, circuitSet, openingRoutes);
        const oldCursor = {
          fromNode: runtime.pathFromNode,
          toNode: runtime.pathToNode,
          progress: runtime.pathProgress,
          turnBlendIn: runtime.pathTurnBlendIn,
        };
        const cursorAdvance = advancePathCursor(
          pathGraph,
          campusPathField,
          oldCursor,
          runtime.pathLane,
          runtime.speed * dt,
          activeRoute.nodeIndices,
          runtime.routeIndex
        );
        const candidateLane = cursorAdvance.lane;
        const candidateLanePosition = moveToward(
          runtime.pathLanePosition,
          candidateLane,
          dt * LANE_SHIFT_SPEED
        );
        const targetPose = getPathPose(
          pathGraph,
          campusPathField,
          cursorAdvance.cursor,
          candidateLanePosition,
          candidateLane,
          activeRoute.nodeIndices,
          cursorAdvance.routeIndex
        );
        let travelled = 0;
        let candidateWall: { id: string; kind: ObstacleKind | null } | null = null;
        let moved = false;

        if (targetPose) {
          candidateWall = canMoveTo(targetPose.x, targetPose.z, runtime, now, oldX, oldZ);
          if (!candidateWall) {
            runtime.pathFromNode = cursorAdvance.cursor.fromNode;
            runtime.pathToNode = cursorAdvance.cursor.toNode;
            runtime.pathProgress = cursorAdvance.cursor.progress;
            runtime.pathTurnBlendIn = cursorAdvance.cursor.turnBlendIn;
            runtime.routeIndex = cursorAdvance.routeIndex;
            runtime.routeDistance += cursorAdvance.distance;
            runtime.pathLane = candidateLane;
            runtime.pathLanePosition = candidateLanePosition;
            runtime.positionX = targetPose.x;
            runtime.positionZ = targetPose.z;
            runtime.heading = targetPose.heading;
            travelled = cursorAdvance.distance;
            moved = true;
          }
        } else {
          candidateWall = { id: 'campus-path-edge', kind: null };
        }

        if (!moved) {
          if (candidateWall) addStumble(runtime, candidateWall.id, now);
          const laneOnlyPosition = moveToward(
            runtime.pathLanePosition,
            runtime.pathLane,
            dt * LANE_SHIFT_SPEED
          );
          const laneOnlyPose = getPathPose(
            pathGraph,
            campusPathField,
            oldCursor,
            laneOnlyPosition,
            runtime.pathLane,
            activeRoute.nodeIndices,
            runtime.routeIndex
          );
          if (laneOnlyPose && !canMoveTo(laneOnlyPose.x, laneOnlyPose.z, runtime, now, oldX, oldZ)) {
            runtime.pathLanePosition = laneOnlyPosition;
            runtime.positionX = laneOnlyPose.x;
            runtime.positionZ = laneOnlyPose.z;
            runtime.heading = laneOnlyPose.heading;
          }
        }

        if (moved && cursorAdvance.routeComplete) {
          runtime.circuitsCompleted += 1;
          runtime.circuitIndex = chooseNextCircuitIndex(
            runtime.runSeed,
            runtime.circuitIndex,
            runtime.circuitsCompleted,
            circuitSet.circuits.length
          );
          const nextCircuit = circuitSet.circuits[runtime.circuitIndex];
          runtime.routeIndex = 0;
          runtime.routeDistance = 0;
          runtime.pathFromNode = nextCircuit.nodeIndices[0];
          runtime.pathToNode = nextCircuit.nodeIndices[1];
          runtime.pathProgress = 0;
          runtime.pathTurnBlendIn = nextCircuit.turnBlendIns[0];
          runtime.pathLane = 0;
          runtime.pathLanePosition = 0;
          const nextPose = getPathPose(
            pathGraph,
            campusPathField,
            { fromNode: runtime.pathFromNode, toNode: runtime.pathToNode, progress: 0, turnBlendIn: runtime.pathTurnBlendIn },
            0,
            0,
            nextCircuit.nodeIndices,
            0
          );
          if (nextPose) {
            runtime.positionX = nextPose.x;
            runtime.positionZ = nextPose.z;
            runtime.heading = nextPose.heading;
          }
          queueToast(runtime, `${nextCircuit.name} · NEW CHAPTER`);
          runtime.celebrationAt = runtime.elapsed;
          playLevelComplete();
        }

        runtime.runDistance += travelled;
        const multiplier = (runtime.scoreBoostUntil > runtime.elapsed ? 2 : 1) * comboMultiplier(runtime.combo);
        runtime.score += travelled * (7.2 + runtime.speed * 0.22) * multiplier;

        collectNearbyPickups(runtime);

        // Judge hazards just passed: near-misses and far-lane clears feed the combo.
        {
          const routeNow = getActiveRoute(runtime, circuitSet, openingRoutes);
          for (const hazard of getCircuitHazards(runtime.runSeed, routeNow, pathGraph, campusPathField, runtime.circuitsCompleted)) {
            if (hazard.routeDistance > runtime.routeDistance - 1 || hazard.routeDistance < runtime.routeDistance - 26) continue;
            const jkey = `${runtime.circuitsCompleted}:${hazard.id}`;
            if (runtime.judgedHazards.has(jkey)) continue;
            runtime.judgedHazards.add(jkey);
            if (runtime.hitWorldObjects.has(hazard.id)) continue;
            const wasClean = runtime.hitWorldObjects.has(`clean:${hazard.id}`);
            const laneDist = Math.abs(runtime.pathLanePosition - hazard.lane);
            runtime.obstaclesCleared += 1;
            if (wasClean || laneDist <= 1.15) {
              runtime.nearMisses += 1;
              bumpCombo(runtime, 2);
              runtime.score += 60 * comboMultiplier(runtime.combo);
              if (runtime.nearMisses % 3 === 1) queueToast(runtime, 'CLOSE! · COMBO UP');
              playNearMiss();
            } else {
              bumpCombo(runtime, 1);
            }
          }
        }
        const landmarkRoute = getActiveRoute(runtime, circuitSet, openingRoutes);
        const landmarkState = getCircuitLandmarkState(landmarkRoute, runtime.routeDistance);
        if (landmarkState) {
          if (runtime.nearestLandmarkId && runtime.nearestLandmarkId !== landmarkState.current.id && runtime.elapsed > 2) {
            runtime.landmarkPassAt = runtime.elapsed;
            playCheckpoint();
          }
          runtime.nearestLandmarkId = landmarkState.current.id;
          const calloutKey = `${landmarkRoute.id}:${runtime.circuitsCompleted}:${landmarkState.next.id}`;
          if (landmarkState.nextDistance < 34 && runtime.lastLandmarkCallout !== calloutKey) {
            runtime.lastLandmarkCallout = calloutKey;
            queueToast(runtime, `${landmarkState.next.name} · ${Math.round(landmarkState.nextDistance)} M AHEAD`);
          }
        }
        tickToast(runtime);

        if (runtime.careMeter <= 0) {
          const previousBest = bestRef.current;
          const nextBest = {
            score: Math.max(previousBest.score, runtime.score),
            distance: Math.max(previousBest.distance, runtime.runDistance),
          };
          const newBest = nextBest.score > previousBest.score || nextBest.distance > previousBest.distance;
          bestRef.current = nextBest;
          setBest(nextBest);
          setStats(makeRunStats(runtime, newBest, circuitSet, openingRoutes));
          // File the run under this device's locked runner name (Guest if unclaimed).
          const lockedPlayer = getPlayer();
          submitRun({
            deviceId: lockedPlayer?.deviceId ?? getDeviceId(),
            name: lockedPlayer?.name ?? 'Guest',
            score: runtime.score,
            distance: Math.round(runtime.runDistance),
            coins: runtime.coins,
            chapter: runtime.circuitsCompleted + 1,
            ts: Date.now(),
          });
          setGamePhase('caught');
          setShowHowTo(false);
        }
        if (phaseRef.current === 'playing' && now - lastHud > 90) {
          lastHud = now;
          setStats(makeRunStats(runtime, false, circuitSet, openingRoutes));
        }
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [campus, collisionField, campusPathField, pathGraph, circuitSet, openingRoutes, startPose, setGamePhase]);

  useEffect(() => {
    if (phase !== 'playing') return;
    const timer = window.setTimeout(() => setShowHowTo(false), 5000);
    return () => window.clearTimeout(timer);
  }, [phase]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const key = event.key.toLowerCase();
      const left = key === 'arrowleft' || key === 'a';
      const right = key === 'arrowright' || key === 'd';
      if (phaseRef.current === 'playing') {
        if (left || right) {
          event.preventDefault();
          if (!event.repeat) performAction(left ? 'left' : 'right');
        } else if (key === 'arrowup' || key === ' ' || key === 'w') {
          event.preventDefault();
          performAction('jump');
        } else if (key === 'arrowdown' || key === 's') {
          event.preventDefault();
          performAction('slide');
        } else if (key === 'escape' || key === 'p') {
          event.preventDefault();
          pauseRun();
        }
      } else if (phaseRef.current === 'countdown' && (key === ' ' || key === 'enter')) {
        event.preventDefault();
        runtimeRef.current.countdownT = 0;
      } else if (phaseRef.current === 'countdown' && (key === 'escape' || key === 'p')) {
        resetToSetup();
      } else if (phaseRef.current === 'paused' && (key === 'escape' || key === 'p' || key === 'enter')) {
        resumeRun();
      } else if (phaseRef.current === 'intro' && key === 'enter' && profile) {
        startRun();
      } else if (phaseRef.current === 'caught' && (key === 'r' || key === ' ' || key === 'enter')) {
        event.preventDefault();
        resetRun();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [performAction, pauseRun, resumeRun, resetRun, resetToSetup, startRun, profile]);

  const handlePointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (phaseRef.current !== 'playing') return;
    const target = event.target;
    if (target instanceof Element && target.closest('[data-no-swipe="true"]')) return;
    pointerStartRef.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Some touch surfaces do not support pointer capture. */ }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLElement>) => {
    const start = pointerStartRef.current;
    pointerStartRef.current = null;
    if (!start || start.pointerId !== event.pointerId || phaseRef.current !== 'playing') return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) {
      performAction('jump');
    } else if (Math.abs(dx) > Math.abs(dy)) {
      performAction(dx < 0 ? 'left' : 'right');
    } else if (dy > 0) {
      performAction('slide');
    } else {
      performAction('jump');
    }
  };

  if (!campus || loadError) {
    return (
      <main className="run-loading">
        <div className="run-loading-card">
          <div className="run-loading-brand">
            <span className="run-brand-mark">R</span>
            <span className="run-brand-name"><strong>REC RUN</strong><small>Rajalakshmi Engineering College</small></span>
            <span className="run-loading-bib">Thandalam</span>
          </div>
          {loadError ? (
            <>
              <p className="run-loading-kicker">Campus data not ready</p>
              <h1>Could not open<br /><em>the gates.</em></h1>
              <p className="run-loading-msg">{loadError.message}</p>
              <button className="run-start-btn" type="button" onClick={triggerLoad}><span>Try again</span><RotateCcw size={17} /></button>
            </>
          ) : (
            <>
              <p className="run-loading-kicker">REC · Thandalam · {Math.round(loadProgress * 100)}%</p>
              <h1>Opening the<br /><em>campus gates.</em></h1>
              <p className="run-loading-msg">{loadStage}</p>
              <div className="run-loading-bar"><i style={{ width: `${Math.round(loadProgress * 100)}%` }} /></div>
              <span className="run-loading-note">Terrain + buildings + your route — ready in a moment.</span>
            </>
          )}
        </div>
      </main>
    );
  }

  return (
    <main
      className={`runner-app${phase === 'playing' || phase === 'countdown' ? ' is-running' : ''}${phase === 'intro' ? ' is-intro' : ''}`}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => { pointerStartRef.current = null; }}
    >
      <div className="runner-world">
        <GameWorld
          campus={campus}
          lighting={lighting}
          runtime={runtimeRef}
          phase={phase}
          profile={previewProfile}
          collisionField={collisionField!}
          campusPathField={campusPathField!}
          pathGraph={pathGraph!}
          circuitSet={circuitSet!}
          openingRoutes={openingRoutes}
        />
      </div>
      <GameOverlays
        phase={phase}
        stats={stats}
        profile={profile}
        onPause={pauseRun}
        onResume={resumeRun}
        onRestart={resetRun}
        onSetup={resetToSetup}
        onOpenMap={onOpenMap}
        onAction={performAction}
        visibleButtons={visibleButtons}
        musicEnabled={musicEnabled}
        onToggleMusic={toggleMusic}
        onOpenLeaderboard={() => setLeaderboardOpen(true)}
      />
      {phase === 'intro' && (
        <>
          <section className="run-hero" aria-label="REC RUN campus runner">
            <span className="run-hero-kicker"><i /> The last bell just rang</span>
            <h1 className="run-hero-title"><span>REC</span><em>RUN</em></h1>
            <p className="run-hero-sub"><strong>Dash the real campus.</strong> Outrun Student Care.</p>
            <span className="run-hero-chip"><Sparkles size={13} aria-hidden="true" /> 3 chapters · real roads · live landmarks</span>
          </section>
          <SetupPanel
            gender={gender}
            year={year}
            onGender={setGender}
            onYear={setYear}
            onStart={startRun}
            canStart={Boolean(profile)}
            visibleButtons={visibleButtons}
            onVisibleButtons={setVisibleButtons}
            bestScore={best.score}
            onOpenLeaderboard={() => setLeaderboardOpen(true)}
          />
        </>
      )}
      {phase === 'playing' && showHowTo && (
        <div className="run-controls-hint" role="status">
          <span className="run-hint-keys"><kbd>←</kbd><kbd>→</kbd> lanes</span>
          <span className="run-hint-keys"><kbd>↑</kbd> jump</span>
          <span className="run-hint-keys"><kbd>↓</kbd> slide · mid-air = slam</span>
          <button type="button" onClick={() => setShowHowTo(false)} aria-label="Dismiss controls hint" data-no-swipe="true"><X size={14} /></button>
        </div>
      )}
      <Leaderboard open={leaderboardOpen} onClose={() => setLeaderboardOpen(false)} />
      <Analytics />
    </main>
  );
}

export function App() {
  const [view, setView] = useState<'run' | 'map'>('map');
  if (view === 'map') {
    return (
      <div className="map-view-shell">
        <CampusMap />
        <button
          className="map-game-button"
          type="button"
          onClick={() => setView('run')}
          aria-label="Play REC Run"
        >
          <Play size={13} fill="currentColor" aria-hidden="true" />
          <span>PLAY REC RUN</span>
        </button>
      </div>
    );
  }
  return <CampusRunner onOpenMap={() => setView('map')} />;
}
