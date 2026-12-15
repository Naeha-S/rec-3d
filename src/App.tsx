import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Analytics } from '@vercel/analytics/react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Coins,
  Flag,
  Map as MapIcon,
  MapPin,
  Pause,
  PersonStanding,
  Play,
  RefreshCw,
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
import { setBackgroundMusic, stopBackgroundMusic } from './game/music';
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
    if (!value || !['woman', 'man', 'nonbinary'].includes(String(value.gender))) return null;
    if (![1, 2, 3, 4].includes(Number(value.year))) return null;
    return { gender: value.gender as RunnerGender, year: value.year as StudentYear };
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
    collected: 0,
    cleanPasses: 0,
    collectedPickups: new Set(),
    hitWorldObjects: new Set(),
    skippedHazards: new Set(),
    stumbleCooldownUntil: 0,
    nearestLandmarkId: '',
    lastLandmarkCallout: '',
  };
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
  };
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

function collectPickup(runtime: GameRuntime, kind: PickupKind) {
  runtime.collected += 1;
  if (kind === 'coin') {
    runtime.coins += 1;
    runtime.score += 110;
    queueToast(runtime, 'CAMPUS COIN · +110 SCORE');
  } else if (kind === 'od') {
    runtime.shield = true;
    runtime.score += 360;
    queueToast(runtime, 'OD SLIP · ONE CLOSE CALL COVERED');
  } else if (kind === 'club') {
    runtime.scoreBoostUntil = runtime.elapsed + 9;
    runtime.score += 280;
    queueToast(runtime, 'CLUB EVENT · SCORE DOUBLED');
  } else {
    runtime.speedBoostUntil = runtime.elapsed + 6;
    runtime.score += 280;
    queueToast(runtime, 'HACKATHON · PACE BURST');
  }
}

function GenderOption({
  value,
  label,
  current,
  onSelect,
}: {
  value: RunnerGender;
  label: string;
  current: RunnerGender | null;
  onSelect: (gender: RunnerGender) => void;
}) {
  const Icon = value === 'woman' ? PersonStanding : value === 'man' ? UserRound : Sparkles;
  return (
    <button
      type="button"
      className={`gender-option${current === value ? ' is-selected' : ''}`}
      aria-pressed={current === value}
      onClick={() => onSelect(value)}
      data-no-swipe="true"
    >
      <Icon className="gender-icon" size={20} strokeWidth={2.25} aria-hidden="true" />
      <span>{label}</span>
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
      className={`year-option${selected ? ' is-selected' : ''}`}
      aria-pressed={selected}
      onClick={() => onSelect(year)}
      data-no-swipe="true"
    >
      <span className="year-number">0{year}</span>
      <span className="year-name">{tag.label.replace(' year', '')}</span>
      <span className="year-tag"><i style={{ backgroundColor: tag.hex }} />{tag.colorName}</span>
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
}: {
  gender: RunnerGender | null;
  year: StudentYear | null;
  onGender: (gender: RunnerGender) => void;
  onYear: (year: StudentYear) => void;
  onStart: () => void;
  canStart: boolean;
  visibleButtons: boolean;
  onVisibleButtons: (value: boolean) => void;
}) {
  return (
    <section className="setup-panel landing-setup-panel" aria-label="Choose your runner" data-no-swipe="true">
      <div className="setup-panel-content">
        <div className="setup-panel-bar">
          <div className="setup-panel-label">
            <span className="setup-panel-number">01</span>
            <span><strong>BUILD YOUR RUNNER</strong><small>CHOOSE YOUR CAMPUS ID</small></span>
          </div>
          <span className="setup-step"><b>01</b><i />02</span>
        </div>
        <fieldset className="choice-fieldset">
          <legend><span className="fieldset-step">01</span> Gender</legend>
          <div className="gender-options">
            <GenderOption value="woman" label="Woman" current={gender} onSelect={onGender} />
            <GenderOption value="man" label="Man" current={gender} onSelect={onGender} />
            <GenderOption value="nonbinary" label="Non-binary" current={gender} onSelect={onGender} />
          </div>
        </fieldset>
        <fieldset className="choice-fieldset year-fieldset">
          <legend><span className="fieldset-step">02</span> Year &amp; campus ID</legend>
          <div className="year-options">
            {([1, 2, 3, 4] as StudentYear[]).map((item) => (
              <YearOption key={item} year={item} current={year} onSelect={onYear} />
            ))}
          </div>
          <p className="year-note">
            {year ? <><strong>{YEAR_TAGS[year].label}</strong><span className="tag-swatch" style={{ backgroundColor: YEAR_TAGS[year].hex }} /> ID tag</> : 'Choose your year to set your ID tag.'}
          </p>
        </fieldset>
        <div className="booster-brief" aria-label="Campus rewards">
          <div className="booster-brief-title"><span>RISK A LITTLE</span><small>PICK UP SOME POWER</small></div>
          <div className="booster-brief-items">
            <span className="booster-option booster-option-od"><i><ShieldCheck size={17} /></i><span><strong>OD slip</strong><small>one save</small></span></span>
            <span className="booster-option booster-option-club"><i><Star size={17} /></i><span><strong>Club</strong><small>2× points</small></span></span>
            <span className="booster-option booster-option-hack"><i><Zap size={17} /></i><span><strong>Hackathon</strong><small>speed burst</small></span></span>
          </div>
        </div>
        <label className="controls-toggle">
          <input type="checkbox" checked={visibleButtons} onChange={(event) => onVisibleButtons(event.currentTarget.checked)} />
          <span className="toggle-check" aria-hidden="true" />
          <span className="controls-toggle-copy"><strong>Show on-screen buttons</strong><small>Swipe / keys work too</small></span>
        </label>
        <div className="setup-footnote"><span>A.Y. 01—04</span><i /><span>CAMPUS PATHS</span><i /><span>TAP TO RUN · ↓ TO SLIDE</span></div>
      </div>
      <button className="start-button setup-primary landing-start-button" type="button" disabled={!canStart} onClick={onStart} data-no-swipe="true">
        <span>{canStart ? 'RUN THE CAMPUS' : 'CHOOSE GENDER + YEAR'}</span>
        <ArrowRight aria-hidden="true" size={23} strokeWidth={2.7} />
      </button>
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
}: {
  phase: GamePhase;
  stats: RunStats;
  onPause: () => void;
  onOpenMap: () => void;
  musicEnabled: boolean;
  onToggleMusic: () => void;
}) {
  const playing = phase === 'playing';
  return (
    <>
      <header className={`runner-header${playing ? ' is-playing' : ''}${phase === 'intro' ? ' is-intro' : ''}`}>
        <div className="brand-lockup">
          <span className="brand-monogram">R</span>
          <span className="brand-name-block"><strong>REC RUN</strong><small>RAJALAKSHMI ENGINEERING COLLEGE</small></span>
        </div>
        <div className="header-location"><span className="location-dot" /><span>12:30 PM · MIDDAY LIGHT</span><Sun size={14} aria-hidden="true" /></div>
        {!playing && (
          <>
            <button type="button" className={`header-action music-action${musicEnabled ? '' : ' is-muted'}`} onClick={onToggleMusic} aria-label={musicEnabled ? 'Turn music off' : 'Turn music on'} aria-pressed={musicEnabled} data-no-swipe="true">
              {musicEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}<span>{musicEnabled ? 'MUSIC ON' : 'MUSIC OFF'}</span>
            </button>
            <button type="button" className="header-action map-action" onClick={onOpenMap} aria-label="Explore 3D campus map" data-no-swipe="true">
              <MapIcon size={15} strokeWidth={1.8} /><span>EXPLORE 3D MAP</span>
            </button>
          </>
        )}
      </header>
      {playing && (
        <>
          <div className="live-hud" aria-live="off" aria-label="Run stats">
            <div className="live-stat live-stat-score">
              <Trophy className="hud-metric-icon" size={22} aria-hidden="true" />
              <div className="hud-stat-copy"><span>RUN SCORE</span><strong>{formatNumber(stats.score)}</strong></div>
            </div>
            <div className="live-stat live-stat-distance">
              <MapPin className="hud-metric-icon" size={21} aria-hidden="true" />
              <div className="hud-stat-copy"><span>DISTANCE</span><strong>{formatDistance(stats.distance)}</strong></div>
            </div>
            <div className="live-stat live-stat-zone">
              <RefreshCw className="hud-metric-icon" size={19} aria-hidden="true" />
              <div className="hud-stat-copy"><span>ON THE LOOP</span><strong>{stats.landmark}</strong></div>
            </div>
            <div className="care-meter" aria-label={`Student Care chase gap ${Math.max(0, Math.round(stats.careMeter))} percent`}>
              <div className="care-meter-heading"><Flag size={17} aria-hidden="true" /><span>STUDENT CARE</span><b>{Math.max(0, Math.round(stats.careMeter))}%</b></div>
              <div className="care-meter-track"><i style={{ width: `${Math.max(0, stats.careMeter)}%` }} /></div>
            </div>
          </div>
          <div className="boost-status" aria-label="Run counters and power-ups">
            <span className="boost-chip is-route" title={`Selected circuit: ${stats.circuitName}`}><Flag size={12} aria-hidden="true" />{stats.circuitName}</span>
            <span className="boost-chip is-coin" aria-label={`${formatNumber(stats.coins)} campus coins`}><Coins size={13} aria-hidden="true" />{formatNumber(stats.coins)}</span>
            {stats.shield && <span className="boost-chip is-od"><i />OD COVER</span>}
            {stats.scoreBoost && <span className="boost-chip is-club"><i />2× POINTS</span>}
            {stats.speedBoost && <span className="boost-chip is-hack"><i />SPEED BURST</span>}
            <button type="button" className={`header-action music-action${musicEnabled ? '' : ' is-muted'}`} onClick={onToggleMusic} aria-label={musicEnabled ? 'Turn music off' : 'Turn music on'} aria-pressed={musicEnabled} data-no-swipe="true">
              {musicEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
            </button>
            <button type="button" className="header-action pause-action" onClick={onPause} aria-label="Pause run" data-no-swipe="true">
              <Pause size={17} fill="currentColor" /><span>PAUSE</span>
            </button>
          </div>
        </>
      )}
    </>
  );
}

function RunOverlay({
  phase,
  stats,
  profile,
  onResume,
  onRestart,
  onSetup,
  onOpenMap,
}: {
  phase: GamePhase;
  stats: RunStats;
  profile: RunnerProfile | null;
  onResume: () => void;
  onRestart: () => void;
  onSetup: () => void;
  onOpenMap: () => void;
}) {
  if (phase === 'playing' || phase === 'intro') return null;
  const tag = profile ? YEAR_TAGS[profile.year] : null;
  const paused = phase === 'paused';
  return (
    <div className="modal-scrim" data-no-swipe="true">
      <section className="run-modal" role="dialog" aria-modal="true" aria-labelledby="run-modal-title">
        <div className="modal-topline">
          <span>{paused ? 'RUN ON HOLD' : 'RUN COMPLETE'}</span>
          <button type="button" onClick={paused ? onResume : onSetup} aria-label={paused ? 'Resume run' : 'Choose another runner'} data-no-swipe="true"><X size={17} /></button>
        </div>
        {stats.newBest && !paused && <div className="best-stamp">NEW PERSONAL BEST</div>}
        <div className="modal-stamp">{paused ? 'REC / PAUSE' : 'STUDENT CARE / CHECK'}</div>
        <h2 id="run-modal-title">{paused ? <>Take a breath.<br /><em>The bell can wait.</em></> : <>Caught at the<br /><em>next turn.</em></>}</h2>
        <p className="modal-copy">{paused ? 'Your campus-path run is right where you left it. Pick up when you are ready.' : 'Student Care caught your line. Shake it off and take a new route through campus.'}</p>
        {!paused && (
          <>
            <div className="run-result-grid">
              <div><span>RUN SCORE</span><strong>{formatNumber(stats.score)}</strong></div>
              <div><span>DISTANCE</span><strong>{formatDistance(stats.distance)}</strong></div>
              <div><span>CAMPUS COINS</span><strong>{formatNumber(stats.coins)}</strong></div>
            </div>
            <div className="next-landmark">
              <span>NEXT LANDMARK</span>
              <strong>{formatDistance(stats.nextLandmarkDistance)} TO {stats.nextLandmark}</strong>
            </div>
          </>
        )}
        <div className="modal-runner-line">
          <span className="modal-id-tag" style={{ backgroundColor: tag?.hex ?? '#855b3c' }} />
          <span>{profile ? `${YEAR_TAGS[profile.year].label} · ${YEAR_TAGS[profile.year].colorName} ID` : 'REC STUDENT'}</span>
          <span className="modal-run-label">{paused ? 'READY WHEN YOU ARE' : 'CAMPUS PATHS / REC'}</span>
        </div>
        <button className="start-button modal-primary" type="button" onClick={paused ? onResume : onRestart} data-no-swipe="true">
          <span>{paused ? 'RESUME RUN' : 'RUN IT BACK'}</span>{paused ? <Play size={17} fill="currentColor" /> : <RotateCcw size={17} />}
        </button>
        <div className="modal-secondary-actions">
          <button type="button" onClick={paused ? onRestart : onSetup} data-no-swipe="true">{paused ? 'RESTART' : 'CHANGE RUNNER'}</button>
          <button type="button" onClick={onOpenMap} data-no-swipe="true">OPEN CAMPUS MAP</button>
        </div>
        {!paused && <p className="restart-hint">PRESS SPACE OR ENTER TO RUN AGAIN</p>}
      </section>
    </div>
  );
}

function TouchControls({ onAction }: { onAction: (action: 'left' | 'right' | 'jump' | 'slide') => void }) {
  return (
    <div className="touch-controls" data-no-swipe="true" aria-label="Touch controls">
      <button type="button" onClick={() => onAction('left')} aria-label="Move one lane left"><ArrowLeft size={19} /><small>LEFT</small></button>
      <button type="button" onClick={() => onAction('right')} aria-label="Move one lane right"><ArrowRight size={19} /><small>RIGHT</small></button>
      <button type="button" onClick={() => onAction('jump')} aria-label="Jump"><ArrowUp size={19} /><small>JUMP</small></button>
      <button type="button" onClick={() => onAction('slide')} aria-label="Slide"><ArrowDown size={19} /><small>SLIDE</small></button>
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
}) {
  return (
    <>
      <div className={`scene-tone${phase === 'playing' ? ' is-playing' : ''}`} aria-hidden="true" />
      <GameHeader phase={phase} stats={stats} onPause={onPause} onOpenMap={onOpenMap} musicEnabled={musicEnabled} onToggleMusic={onToggleMusic} />
      {phase === 'playing' && (
        <>
          {stats.toast && <div className={`event-toast${stats.hitFlash ? ' is-hit' : ''}`} role="status"><span className="event-toast-icon">!</span><strong>{stats.toast}</strong><span className="event-toast-spark">✦</span></div>}
          {visibleButtons && <TouchControls onAction={onAction} />}
          <div className="landmark-cue" aria-label={`Next ${stats.circuitName.toLowerCase()} landmark: ${stats.nextLandmark}, ${formatDistance(stats.nextLandmarkDistance)} ahead`}>
            <span className="landmark-cue-icon"><MapPin size={16} aria-hidden="true" /></span>
            <span className="landmark-cue-copy"><small>UP NEXT</small><strong>{stats.nextLandmark}</strong><em>{formatDistance(stats.nextLandmarkDistance)} AHEAD</em></span>
            <ArrowRight className="landmark-cue-arrow" size={17} aria-hidden="true" />
          </div>
        </>
      )}
      <RunOverlay phase={phase} stats={stats} profile={profile} onResume={onResume} onRestart={onRestart} onSetup={onSetup} onOpenMap={onOpenMap} />
      <footer className={`runner-footer${phase === 'playing' ? ' is-playing' : ''}${phase === 'intro' ? ' is-intro' : ''}`}>
        <span>© OpenStreetMap contributors · campus terrain model</span><span>THANDALAM / CHENNAI</span>
      </footer>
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
    () => ({ gender: gender ?? 'nonbinary', year: year ?? 1 }),
    [gender, year]
  );
  const lighting = useMemo(
    () => computeLightingState(12.35, campus?.meta.origin ?? [80.0036, 13.0088], '2026-12-13'),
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
    if (action === 'jump' && runtime.jumpTimer <= 0.04) {
      runtime.jumpTimer = JUMP_DURATION;
      runtime.slideTimer = 0;
    }
    if (action === 'slide' && runtime.slideTimer <= 0.04) {
      runtime.slideTimer = SLIDE_DURATION;
      runtime.jumpTimer = 0;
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
    setGamePhase('playing');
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
    setGamePhase('playing');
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
        collectPickup(state, pickup.kind);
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
      if (state.shield) {
        state.shield = false;
        state.careMeter = Math.max(0, state.careMeter - 7);
        queueToast(state, 'OD SLIP USED · KEEP MOVING');
      } else {
        state.careMeter = Math.max(0, state.careMeter - (obstacleId === 'campus-wall' ? 12 : 18));
        queueToast(state, obstacleId === 'campus-wall' ? 'WALL SLIDE · WATCH THE EDGE' : 'STUMBLE · FIND A CLEAR LINE');
      }
      state.hitFlashUntil = now + 300;
      state.stumbleCooldownUntil = state.elapsed + 0.8;
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - previous) / 1000));
      previous = now;
      const runtime = runtimeRef.current;

      if (phaseRef.current === 'playing') {
        runtime.elapsed += dt;
        const difficultySpeed = Math.min(RUN_MAX_SPEED, RUN_START_SPEED + runtime.runDistance * SPEED_RAMP_PER_METRE);
        runtime.speed = difficultySpeed * (runtime.speedBoostUntil > runtime.elapsed ? SPEED_BURST_MULTIPLIER : 1);
        runtime.jumpTimer = Math.max(0, runtime.jumpTimer - dt);
        runtime.slideTimer = Math.max(0, runtime.slideTimer - dt);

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
          queueToast(runtime, `${nextCircuit.name} · NEW CIRCUIT`);
        }

        runtime.runDistance += travelled;
        const multiplier = runtime.scoreBoostUntil > runtime.elapsed ? 2 : 1;
        runtime.score += travelled * (7.2 + runtime.speed * 0.22) * multiplier;

        collectNearbyPickups(runtime);
        const landmarkRoute = getActiveRoute(runtime, circuitSet, openingRoutes);
        const landmarkState = getCircuitLandmarkState(landmarkRoute, runtime.routeDistance);
        if (landmarkState) {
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
  }, [performAction, pauseRun, resumeRun, resetRun, startRun, profile]);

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
      <main className="runner-loading">
        <div className="loading-orbit loading-orbit-one" aria-hidden="true" />
        <div className="loading-orbit loading-orbit-two" aria-hidden="true" />
        <div className="loading-card">
          <div className="loading-brand-row">
            <div className="brand-lockup loading-brand"><span className="brand-monogram">R</span><span className="brand-name-block"><strong>REC RUN</strong><small>RAJALAKSHMI ENGINEERING COLLEGE</small></span></div>
            <span className="loading-bib">01 · REC</span>
          </div>
          <div className="loading-runner-stage" aria-hidden="true">
            <svg className="loading-runner-mark" viewBox="0 0 150 126" role="presentation">
              <path className="loading-speed-line" d="M12 91h28M3 103h31M18 78h21" />
              <circle cx="91" cy="20" r="9" className="loading-runner-head" />
              <path d="M87 34 74 57l18 11 16-20" className="loading-runner-body" />
              <path d="m78 43-19 6-12 16M99 43l17 8 10 16" className="loading-runner-limb loading-runner-arm" />
              <path d="m82 66-20 18 15 11 19-16M91 68l18 16-8 20-17 8" className="loading-runner-limb loading-runner-leg" />
              <path d="m72 95-15 1M84 112l-15 3" className="loading-runner-shoe" />
              <path d="M45 115h86" className="loading-ground-line" />
              <path d="M18 116h16" className="loading-dash" />
            </svg>
            <div className="loading-runner-caption"><small>ON YOUR MARK</small><strong>THE GATE IS OPEN.</strong></div>
            <span className="loading-route-seal"><i /> CAMPUS RUN / 3 CIRCUITS</span>
          </div>
          {loadError ? (
            <>
              <p className="loading-kicker">CAMPUS DATA NOT READY</p>
              <h1>Could not open<br /><em>the grounds.</em></h1>
              <p className="loading-message">{loadError.message}</p>
              <button className="start-button loading-retry" type="button" onClick={triggerLoad}><span>TRY AGAIN</span><RotateCcw size={17} /></button>
            </>
          ) : (
            <>
              <p className="loading-kicker">REC / THANDALAM · {Math.round(loadProgress * 100)}%</p>
              <h1>Opening the<br /><em>campus gates.</em></h1>
              <p className="loading-message">{loadStage}</p>
              <div className="loading-progress"><i style={{ width: `${Math.round(loadProgress * 100)}%` }} /></div>
              <span className="loading-percent">TERRAIN + BUILDING DATA · ROUTE READY SOON</span>
            </>
          )}
        </div>
      </main>
    );
  }

  return (
    <main
      className={`runner-app${phase === 'playing' ? ' is-running' : ''}${phase === 'intro' ? ' is-intro' : ''}`}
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
      />
      {phase === 'intro' && (
        <>
          <section className="landing-hero" aria-label="REC RUN campus runner">
            <span className="landing-hero-kicker"><i /> THE LAST BELL JUST RANG</span>
            <h1 className="landing-wordmark"><span>REC</span><em>RUN</em></h1>
            <p className="landing-slogan"><strong>FIND A NEW LINE.</strong><br />KEEP STUDENT CARE BEHIND YOU.</p>
            <span className="landing-route-sticker"><Sparkles size={13} aria-hidden="true" /> 3 FIXED CIRCUITS · REC CAMPUS</span>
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
          />
        </>
      )}
      {phase === 'playing' && showHowTo && (
        <div className="first-run-note" role="status">
          <span className="first-run-icon"><ArrowLeft size={14} /><ArrowRight size={14} /></span>
          <span>←/→ change lanes · tap / ↑ jump · ↓ slide</span>
          <button type="button" onClick={() => setShowHowTo(false)} aria-label="Dismiss controls hint" data-no-swipe="true"><X size={14} /></button>
        </div>
      )}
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
