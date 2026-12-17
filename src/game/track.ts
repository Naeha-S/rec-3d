import * as THREE from 'three';
import type { PathGraph } from '../logic/route';
import { isCampusPathPointClear, type CampusPathField } from './world';

export const LANE_SPACING = 2.2;
export const LANE_LATERAL_SPEED = 12;
export const TRACK_SAMPLE_SPACING = 0.5;
const SMOOTH_PASSES = 80;
const SMOOTH_RADIUS_SAMPLES = 6;
const EXCURSION_PROBE_STEP = 0.05;
const PATH_CLEARANCE_BUFFER = 0.05;

export type TrackLane = -1 | 0 | 1;
type Lane = TrackLane;

export interface TrackSample {
  x: number;
  z: number;
  forwardX: number;
  forwardZ: number;
  rightX: number;
  rightZ: number;
  cumulative: number;
}

export interface TrackBakeDiagnostics {
  smoothingPasses: number;
  worstExcursionBefore: number;
  worstExcursionAfter: number;
  worstDistanceBefore: number;
  worstDistanceAfter: number;
}

export interface Track {
  id: string;
  length: number;
  closed: boolean;
  samples: TrackSample[];
  diagnostics: TrackBakeDiagnostics;
}

function closedControlPoints(nodeIndices: number[], graph: PathGraph): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  for (const nodeIndex of nodeIndices) {
    const node = graph.nodes[nodeIndex];
    if (!node) throw new Error(`Track references missing path graph node ${nodeIndex}.`);
    const point = new THREE.Vector3(node[0], 0, node[1]);
    if (points.length === 0 || point.distanceTo(points[points.length - 1]) > 0.01) points.push(point);
  }
  if (points.length > 1 && points[0].distanceTo(points[points.length - 1]) < 0.01) points.pop();
  if (points.length < 3) throw new Error('A closed track needs at least three unique path nodes.');
  return points;
}

function sampleCurve(curve: THREE.CatmullRomCurve3, closed: boolean): { positions: THREE.Vector3[]; length: number } {
  curve.updateArcLengths();
  const length = curve.getLength();
  if (!Number.isFinite(length) || length < 1) throw new Error('Catmull-Rom track has an invalid length.');
  const intervals = Math.max(3, Math.ceil(length / TRACK_SAMPLE_SPACING));
  const positions: THREE.Vector3[] = [];
  const count = closed ? intervals : intervals + 1;
  for (let i = 0; i < count; i += 1) {
    positions.push(curve.getPointAt(i / intervals));
  }
  return { positions, length };
}

function buildTable(positions: THREE.Vector3[], closed: boolean): TrackSample[] {
  const count = positions.length;
  const table: TrackSample[] = [];
  let cumulative = 0;
  for (let i = 0; i < count; i += 1) {
    if (i > 0) cumulative += positions[i].distanceTo(positions[i - 1]);
    const previous = positions[i === 0 ? (closed ? count - 1 : 0) : i - 1];
    const current = positions[i];
    const next = positions[i === count - 1 ? (closed ? 0 : count - 1) : i + 1];
    let forwardX = next.x - previous.x;
    let forwardZ = next.z - previous.z;
    let magnitude = Math.hypot(forwardX, forwardZ);
    if (magnitude < 1e-6) {
      forwardX = next.x - current.x;
      forwardZ = next.z - current.z;
      magnitude = Math.hypot(forwardX, forwardZ);
    }
    if (magnitude < 1e-6) throw new Error(`Degenerate baked track tangent at sample ${i}.`);
    forwardX /= magnitude;
    forwardZ /= magnitude;
    table.push({
      x: current.x,
      z: current.z,
      forwardX,
      forwardZ,
      rightX: -forwardZ,
      rightZ: forwardX,
      cumulative,
    });
  }
  return table;
}

function interpolateTable(track: Pick<Track, 'length' | 'samples' | 'closed'>, distance: number) {
  const wrapped = track.closed
    ? ((distance % track.length) + track.length) % track.length
    : THREE.MathUtils.clamp(distance, 0, track.length);
  let low = 0;
  let high = track.samples.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (track.samples[middle].cumulative <= wrapped) low = middle;
    else high = middle - 1;
  }
  const index = track.closed ? low : Math.min(low, track.samples.length - 2);
  const nextIndex = track.closed ? (index + 1) % track.samples.length : index + 1;
  const a = track.samples[index];
  const b = track.samples[nextIndex];
  const segmentEnd = track.closed && nextIndex === 0 ? track.length : b.cumulative;
  const t = Math.min(1, Math.max(0, (wrapped - a.cumulative) / Math.max(1e-8, segmentEnd - a.cumulative)));
  const x = THREE.MathUtils.lerp(a.x, b.x, t);
  const z = THREE.MathUtils.lerp(a.z, b.z, t);
  let forwardX = THREE.MathUtils.lerp(a.forwardX, b.forwardX, t);
  let forwardZ = THREE.MathUtils.lerp(a.forwardZ, b.forwardZ, t);
  const magnitude = Math.hypot(forwardX, forwardZ) || 1;
  forwardX /= magnitude;
  forwardZ /= magnitude;
  return { x, z, forwardX, forwardZ, rightX: -forwardZ, rightZ: forwardX, cumulative: wrapped };
}

function pointClearAtLane(sample: TrackSample, lane: Lane, pathField: CampusPathField): boolean {
  const offset = lane * LANE_SPACING;
  return isCampusPathPointClear(sample.x + sample.rightX * offset, sample.z + sample.rightZ * offset, pathField);
}

function inwardClearance(sample: TrackSample, lane: Lane, pathField: CampusPathField): number {
  if (pointClearAtLane(sample, lane, pathField)) return 0;
  for (let offset = LANE_SPACING - EXCURSION_PROBE_STEP; offset >= -1e-7; offset -= EXCURSION_PROBE_STEP) {
    const x = sample.x + sample.rightX * offset * lane;
    const z = sample.z + sample.rightZ * offset * lane;
    if (isCampusPathPointClear(x, z, pathField)) return LANE_SPACING - offset;
  }
  return LANE_SPACING;
}

function inspectTable(samples: TrackSample[], pathField: CampusPathField, closed: boolean) {
  let worstExcursion = 0;
  let worstIndex = -1;
  let worstIsMidpoint = false;
  let hasViolation = false;
  const count = closed ? samples.length : samples.length - 1;
  const inspect = (sample: TrackSample, index: number, isMidpoint: boolean) => {
    for (const lane of [-1, 0, 1] as const) {
      const excursion = lane === 0
        ? (isCampusPathPointClear(sample.x, sample.z, pathField) ? 0 : LANE_SPACING)
        : inwardClearance(sample, lane, pathField);
      const bufferedClear = lane === 0 || isCampusPathPointClear(
        sample.x + sample.rightX * lane * (LANE_SPACING + PATH_CLEARANCE_BUFFER),
        sample.z + sample.rightZ * lane * (LANE_SPACING + PATH_CLEARANCE_BUFFER),
        pathField
      );
      if (excursion >= 0.001 || !bufferedClear) {
        hasViolation = true;
        if (excursion > worstExcursion || worstIndex < 0) {
          worstExcursion = excursion;
          worstIndex = index;
          worstIsMidpoint = isMidpoint;
        }
      }
    }
  };
  for (let i = 0; i < samples.length; i += 1) {
    inspect(samples[i], i, false);
    if (i >= count) continue;
    const a = samples[i];
    const b = samples[(i + 1) % samples.length];
    for (let substep = 1; substep < 2; substep += 1) {
      const t = substep / 2;
      let forwardX = a.forwardX + (b.forwardX - a.forwardX) * t;
      let forwardZ = a.forwardZ + (b.forwardZ - a.forwardZ) * t;
      const magnitude = Math.hypot(forwardX, forwardZ) || 1;
      forwardX /= magnitude;
      forwardZ /= magnitude;
      inspect({
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
        forwardX,
        forwardZ,
        rightX: -forwardZ,
        rightZ: forwardX,
        cumulative: a.cumulative + (b.cumulative - a.cumulative) * t,
      }, i, true);
      }
  }
  return { worstExcursion, worstIndex, worstIsMidpoint, valid: !hasViolation };
}

function smoothLocally(positions: THREE.Vector3[], failingIndex: number, pathField: CampusPathField, closed: boolean, isMidpoint: boolean): boolean {
  const count = positions.length;
  const nextIndex = failingIndex === count - 1 ? (closed ? 0 : count - 1) : failingIndex + 1;
  const current = positions[failingIndex];
  const next = positions[nextIndex];
  const previous = positions[failingIndex === 0 ? (closed ? count - 1 : 0) : failingIndex - 1];
  const afterNext = positions[nextIndex === count - 1 ? (closed ? 0 : count - 1) : nextIndex + 1];
  const base = isMidpoint ? new THREE.Vector3((current.x + next.x) * 0.5, 0, (current.z + next.z) * 0.5) : current;
  const tangentX = isMidpoint ? afterNext.x - previous.x : next.x - previous.x;
  const tangentZ = isMidpoint ? afterNext.z - previous.z : next.z - previous.z;
  const tangentLength = Math.hypot(tangentX, tangentZ) || 1;
  const rightX = -tangentZ / tangentLength;
  const rightZ = tangentX / tangentLength;
  let best: THREE.Vector3 | null = null;
  let bestScore = Infinity;
  // Search the local road corridor for a centerline position whose fixed lane offsets
  // are all safe. This changes geometry only; lane spacing remains exactly 2.2 m.
    for (let dx = -1.2; dx <= 1.2001; dx += 0.1) {
      for (let dz = -1.2; dz <= 1.2001; dz += 0.1) {
      const x = base.x + dx;
      const z = base.z + dz;
      if (!isCampusPathPointClear(x, z, pathField)) continue;
      const candidate: TrackSample = {
        x, z,
        forwardX: tangentX / tangentLength,
        forwardZ: tangentZ / tangentLength,
        rightX, rightZ,
        cumulative: 0,
      };
      const leftSafe = pointClearAtLane(candidate, -1, pathField);
      const rightSafe = pointClearAtLane(candidate, 1, pathField);
      const leftBuffered = isCampusPathPointClear(x + rightX * (LANE_SPACING + PATH_CLEARANCE_BUFFER), z + rightZ * (LANE_SPACING + PATH_CLEARANCE_BUFFER), pathField);
      const rightBuffered = isCampusPathPointClear(x - rightX * (LANE_SPACING + PATH_CLEARANCE_BUFFER), z - rightZ * (LANE_SPACING + PATH_CLEARANCE_BUFFER), pathField);
      const score = (leftSafe ? 0 : 1) + (rightSafe ? 0 : 1) + (leftBuffered ? 0 : 0.1) + (rightBuffered ? 0 : 0.1) + Math.hypot(dx, dz) * 0.003;
      if (score < bestScore) { bestScore = score; best = new THREE.Vector3(x, 0, z); }
      if (score < 0.001) break;
    }
    if (bestScore < 0.001) break;
  }
  if (!best || best.distanceTo(base) < 0.015) return false;
  const shiftX = best.x - base.x;
  const shiftZ = best.z - base.z;
  for (let radius = -SMOOTH_RADIUS_SAMPLES; radius <= SMOOTH_RADIUS_SAMPLES; radius += 1) {
    const rawIndex = failingIndex + radius;
    if (!closed && (rawIndex < 0 || rawIndex >= count)) continue;
    const index = (rawIndex + count) % count;
    const amount = Math.exp(-(radius * radius) / 8);
    positions[index].x += shiftX * amount;
    positions[index].z += shiftZ * amount;
  }
  return true;
}

/**
 * Convert a closed circuit node path to a fixed-width, 0.5 m arc-length table.
 * Lane centers never change spacing. If a Catmull-Rom bend pushes an offset
 * outside the surveyed path, only that neighborhood is smoothed and rebaked;
 * an impossible track fails loudly rather than silently shrinking its lanes.
 */
export function buildTrack(nodeIndices: number[], graph: PathGraph, pathField: CampusPathField, id = 'track'): Track {
  const closed = nodeIndices[0] === nodeIndices[nodeIndices.length - 1];
  const controlPoints = closedControlPoints(nodeIndices, graph);
  const curve = new THREE.CatmullRomCurve3(controlPoints, closed, 'centripetal');
  curve.arcLengthDivisions = Math.max(400, controlPoints.length * 32);
  const initial = sampleCurve(curve, closed);
  let positions = initial.positions;
  const beforeTable = buildTable(positions, closed);
  const before = inspectTable(beforeTable, pathField, closed);
  let table = beforeTable;
  let passes = 0;

  while (passes < SMOOTH_PASSES) {
    const failure = inspectTable(table, pathField, closed);
    if (failure.valid || failure.worstIndex < 0) break;
    if (!smoothLocally(positions, failure.worstIndex, pathField, closed, failure.worstIsMidpoint)) break;
    passes += 1;
    table = buildTable(positions, closed);
  }

  const after = inspectTable(table, pathField, closed);
  const trackLength = (table.at(-1)?.cumulative ?? 0) + (closed ? positions.at(-1)!.distanceTo(positions[0]) : 0);
  const diagnostics: TrackBakeDiagnostics = {
    smoothingPasses: passes,
    worstExcursionBefore: before.worstExcursion,
    worstExcursionAfter: after.worstExcursion,
    worstDistanceBefore: before.worstIndex < 0 ? 0 : beforeTable[before.worstIndex].cumulative,
    worstDistanceAfter: after.worstIndex < 0 ? 0 : table[after.worstIndex].cumulative,
  };
  if (!after.valid) {
    throw new Error(
      `Track ${id} could not fit fixed ±${LANE_SPACING.toFixed(1)} m lanes after ${passes} smoothing passes; ` +
      `worst inward excursion ${after.worstExcursion.toFixed(2)} m at ${diagnostics.worstDistanceAfter.toFixed(1)} m ` +
      `(before ${before.worstExcursion.toFixed(2)} m).`
    );
  }
  return { id, length: trackLength, closed, samples: table, diagnostics };
}

/** Binary-search the cumulative lookup table and interpolate; no curve evaluation in the frame loop. */
export function sampleTrack(track: Track, distance: number, lanePosition = 0): { x: number; z: number; heading: number } {
  const sample = interpolateTable(track, distance);
  const laneOffset = THREE.MathUtils.clamp(lanePosition, -1, 1) * LANE_SPACING;
  const x = sample.x + sample.rightX * laneOffset;
  const z = sample.z + sample.rightZ * laneOffset;
  return { x, z, heading: Math.atan2(sample.forwardX, -sample.forwardZ) };
}

export function trackDistanceNearest(track: Track, x: number, z: number): number {
  let bestDistanceSquared = Infinity;
  let best = 0;
  for (const sample of track.samples) {
    const dx = x - sample.x;
    const dz = z - sample.z;
    const squared = dx * dx + dz * dz;
    if (squared < bestDistanceSquared) {
      bestDistanceSquared = squared;
      best = sample.cumulative;
    }
  }
  return best;
}

