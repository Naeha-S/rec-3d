import type { CampusData, CampusPath } from '../types';
import { getPolygonCentroid } from '../logic/elevation';
import type { PathGraph } from '../logic/route';
import { sampleTrack, type Track } from './track';
import { RUN_MAX_SPEED, RUN_START_SPEED, SPEED_BURST_MULTIPLIER, SPEED_RAMP_PER_METRE } from './types';
import type { TrackLane as PathLane } from './track';
import {
  OBSTACLE_KINDS,
  OBSTACLE_RADII,
  PICKUP_KINDS,
  type ChunkObstacle,
  type ChunkPickup,
  type ObstacleKind,
} from './procedural';
import { PLAYER_RADIUS } from './world';

export interface CircuitLandmarkCue {
  id: string;
  name: string;
  routeDistance: number;
}

export interface CircuitLandmarkState {
  current: CircuitLandmarkCue;
  next: CircuitLandmarkCue;
  nextDistance: number;
}

export interface CircuitRoute {
  id: string;
  name: string;
  landmarks: string[];
  landmarkCues: CircuitLandmarkCue[];
  nodeIndices: number[];
  segmentLengths: number[];
  cumulativeDistances: number[];
  turnBlendIns: boolean[];
  length: number;
  isOpening?: boolean;
}

export interface FixedCircuit extends CircuitRoute {
  isOpening?: false;
}

export interface CircuitSet {
  circuits: FixedCircuit[];
  openingApproach: number[];
  openingLandmarkCues: CircuitLandmarkCue[];
}

export interface CircuitHazard extends ChunkObstacle {
  trackDistance: number;
  lane: PathLane;
  heading: number;
}

export interface CircuitPickup extends ChunkPickup {
  trackDistance: number;
  lane: PathLane;
}

interface CircuitLeg {
  pathId: string;
  from: [number, number];
  to: [number, number];
}

interface CircuitLandmarkAnchor {
  buildingId: string;
  name: string;
}

interface CircuitDefinition {
  id: string;
  name: string;
  landmarks: string[];
  landmarkAnchors: CircuitLandmarkAnchor[];
  legs: CircuitLeg[];
}

const CIRCUIT_DEFINITIONS: CircuitDefinition[] = [
  {
    id: 'north-circuit',
    name: 'NORTH CIRCUIT',
    landmarks: ['A BLOCK', 'GARDEN ROAD', 'TRANSPORT ROAD'],
    landmarkAnchors: [
      { buildingId: 'main-gate', name: 'MAIN GATE' },
      { buildingId: 'a-block-fountain', name: 'A BLOCK FOUNTAIN' },
      { buildingId: 'tech-lounge', name: 'TECH LOUNGE' },
      { buildingId: 'rec-transport', name: 'REC TRANSPORT' },
    ],
    legs: [
      { pathId: 'p-gate-to-aadhi', from: [-137.7, -200.1], to: [-41.2, -109.1] },
      { pathId: 'p-ablock-north-w', from: [-41.2, -109.1], to: [60.6, -112.3] },
      { pathId: 'p-fountain-outer', from: [60.6, -112.3], to: [91.9, -112.8] },
      { pathId: 'p-ablock-north-e', from: [91.9, -112.8], to: [184.7, -116.0] },
      { pathId: 'p-garden-to-teachers', from: [184.7, -116.0], to: [226.9, -176.5] },
      { pathId: 'p-north-transport-road', from: [226.9, -176.5], to: [-137.7, -200.1] },
    ],
  },
  {
    id: 'west-spine',
    name: 'WEST SPINE',
    landmarks: ['A BLOCK', 'WORKSHOP AVENUE', 'MAIN SPINE'],
    landmarkAnchors: [
      { buildingId: 'main-gate', name: 'MAIN GATE' },
      { buildingId: 'rec-cafe', name: 'REC CAFE' },
      { buildingId: 'workshop-lab-1', name: 'WORKSHOP LAB 1' },
      { buildingId: 'rec-mart', name: 'REC MART' },
      { buildingId: 'a-block', name: 'A BLOCK' },
      { buildingId: 'tech-lounge', name: 'TECH LOUNGE' },
      { buildingId: 'rec-transport', name: 'REC TRANSPORT' },
    ],
    legs: [
      { pathId: 'p-gate-to-aadhi', from: [-137.7, -200.1], to: [-41.2, -109.1] },
      { pathId: 'p-nw-loop', from: [-41.2, -109.1], to: [-102.8, 56.9] },
      { pathId: 'p-workshop-avenue', from: [-102.8, 56.9], to: [25.7, 58.1] },
      { pathId: 'p-central-ns', from: [25.7, 58.1], to: [24.5, -59.7] },
      { pathId: 'p-main-spine', from: [24.5, -59.7], to: [184.4, -68.2] },
      { pathId: 'p-garden-connector', from: [184.4, -68.2], to: [184.7, -116.0] },
      { pathId: 'p-garden-to-teachers', from: [184.7, -116.0], to: [226.9, -176.5] },
      { pathId: 'p-north-transport-road', from: [226.9, -176.5], to: [-137.7, -200.1] },
    ],
  },
  {
    id: 'south-campus-loop',
    name: 'SOUTH CAMPUS',
    landmarks: ['WEST CAMPUS', 'HOSTEL ROAD', 'EAST CAMPUS ROAD'],
    landmarkAnchors: [
      { buildingId: 'main-gate', name: 'MAIN GATE' },
      { buildingId: 'rec-cafe', name: 'REC CAFE' },
      { buildingId: 'boys-hostel', name: 'BOYS HOSTEL' },
      { buildingId: 'ladies-hostel-3', name: 'LADIES HOSTEL 3' },
      { buildingId: 'j-block', name: 'J BLOCK + LIBRARY' },
      { buildingId: 'a-block', name: 'A BLOCK' },
      { buildingId: 'aadhi-statue', name: 'AADHI STATUE' },
    ],
    legs: [
      { pathId: 'p-gate-to-aadhi', from: [-137.7, -200.1], to: [-41.2, -109.1] },
      { pathId: 'p-nw-loop', from: [-41.2, -109.1], to: [-102.8, 56.9] },
      { pathId: 'p-west-south-link', from: [-102.8, 56.9], to: [38.5, 144.0] },
      { pathId: 'p-south-hostel-road', from: [38.5, 144.0], to: [187.4, 136.0] },
      { pathId: 'p-east-campus-road', from: [187.4, 136.0], to: [184.4, -68.2] },
      { pathId: 'p-main-spine', from: [184.4, -68.2], to: [-29.1, -59.8] },
      { pathId: 'p-aadhi-ring-s', from: [-29.1, -59.8], to: [-51.5, -59.8] },
      { pathId: 'p-aadhi-ring-w', from: [-51.5, -59.8], to: [-40.9, -75.4] },
      { pathId: 'p-gate-to-aadhi', from: [-40.9, -75.4], to: [-137.7, -200.1] },
    ],
  },
];

const HAZARD_START_METRES = 48;
const PICKUP_START_METRES = 94;
const PICKUP_SPACING_METRES = 150;
const MAX_LANDMARK_OFFSET_METRES = 72;
const EXTRA_COLLISION_MARGIN = 0.3;
const LANE_CHANGE_CLEARANCE = 0.08;
const MAX_CACHED_ROUTE_INSTANCES = 24;
const routeHazardCache = new Map<string, CircuitHazard[]>();
const routePickupCache = new Map<string, CircuitPickup[]>();

function projectOntoPath(x: number, z: number, path: CampusPath) {
  let travelled = 0;
  let best = { distance: Infinity, along: 0 };
  for (let index = 0; index < path.points.length - 1; index += 1) {
    const [ax, az] = path.points[index];
    const [bx, bz] = path.points[index + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const lengthSquared = dx * dx + dz * dz;
    const length = Math.sqrt(lengthSquared);
    const t = lengthSquared < 1e-8
      ? 0
      : Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / lengthSquared));
    const px = ax + dx * t;
    const pz = az + dz * t;
    const distance = Math.hypot(x - px, z - pz);
    if (distance < best.distance) best = { distance, along: travelled + length * t };
    travelled += length;
  }
  return best;
}

function pathNodeSequence(graph: PathGraph, path: CampusPath): number[] {
  const nodeIds = new Set<number>();
  graph.adj.forEach((edges, from) => {
    for (const edge of edges) {
      if (!edge.pathIds.includes(path.id)) continue;
      nodeIds.add(from);
      nodeIds.add(edge.to);
    }
  });
  return [...nodeIds]
    .map((node) => ({ node, ...projectOntoPath(...graph.nodes[node], path) }))
    .sort((a, b) => a.along - b.along)
    .map(({ node }) => node);
}

function closestPathNode(
  graph: PathGraph,
  pathNodes: number[],
  point: [number, number],
  pathId: string
): number {
  let nearest = -1;
  let nearestDistance = Infinity;
  for (let index = 0; index < pathNodes.length; index += 1) {
    const node = pathNodes[index];
    const [x, z] = graph.nodes[node];
    const distance = Math.hypot(x - point[0], z - point[1]);
    if (distance < nearestDistance) {
      nearest = index;
      nearestDistance = distance;
    }
  }
  if (nearest < 0 || nearestDistance > 0.8) {
    throw new Error(`Circuit waypoint on ${pathId} is ${nearestDistance.toFixed(2)} m from its surveyed path.`);
  }
  return nearest;
}

function nodesForLeg(graph: PathGraph, path: CampusPath, leg: CircuitLeg): number[] {
  const sequence = pathNodeSequence(graph, path);
  const from = closestPathNode(graph, sequence, leg.from, leg.pathId);
  const to = closestPathNode(graph, sequence, leg.to, leg.pathId);
  const step = from <= to ? 1 : -1;
  const nodes: number[] = [];
  for (let index = from; ; index += step) {
    nodes.push(sequence[index]);
    if (index === to) break;
  }
  return nodes;
}

function signedTurnAngle(
  graph: PathGraph,
  previous: number,
  current: number,
  next: number
): number {
  const [px, pz] = graph.nodes[previous];
  const [cx, cz] = graph.nodes[current];
  const [nx, nz] = graph.nodes[next];
  const ax = cx - px;
  const az = cz - pz;
  const bx = nx - cx;
  const bz = nz - cz;
  return Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
}

function makeRoute(
  graph: PathGraph,
  id: string,
  name: string,
  landmarks: string[],
  nodeIndices: number[],
  isOpening = false
): CircuitRoute {
  if (nodeIndices.length < 3) throw new Error(`Circuit ${id} has too few route nodes.`);
  const segmentLengths: number[] = [];
  const cumulativeDistances: number[] = [0];
  for (let index = 0; index < nodeIndices.length - 1; index += 1) {
    const [ax, az] = graph.nodes[nodeIndices[index]];
    const [bx, bz] = graph.nodes[nodeIndices[index + 1]];
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 0.05) throw new Error(`Circuit ${id} contains a zero-length edge.`);
    if (!graph.adj[nodeIndices[index]].some((edge) => edge.to === nodeIndices[index + 1])) {
      throw new Error(`Circuit ${id} leaves the surveyed path graph.`);
    }
    segmentLengths.push(length);
    cumulativeDistances.push(cumulativeDistances[index] + length);
  }

  const closed = nodeIndices[0] === nodeIndices[nodeIndices.length - 1];
  const turnBlendIns = segmentLengths.map((_, index) => {
    if (index === 0 && !closed) return false;
    const previousIndex = index === 0 ? nodeIndices.length - 2 : index - 1;
    const nextIndex = index + 2 < nodeIndices.length ? index + 2 : closed ? 1 : -1;
    if (nextIndex < 0) return false;
    return Math.abs(signedTurnAngle(
      graph,
      nodeIndices[previousIndex],
      nodeIndices[index],
      nodeIndices[index + 1]
    )) > 0.22;
  });

  return { id, name, landmarks, landmarkCues: [], nodeIndices, segmentLengths, cumulativeDistances, turnBlendIns, length: cumulativeDistances.at(-1) ?? 0, ...(isOpening ? { isOpening: true } : {}) };
}

function projectLandmarkAnchors(
  graph: PathGraph,
  campus: CampusData,
  route: CircuitRoute,
  anchors: CircuitLandmarkAnchor[]
): CircuitLandmarkCue[] {
  const cues = anchors.map(({ buildingId, name }) => {
    const building = campus.buildings.find((item) => item.id === buildingId);
    if (!building) throw new Error(`Circuit ${route.id} needs missing landmark ${buildingId}.`);
    const [x, z] = getPolygonCentroid(building.polygon);
    let routeDistance = 0;
    let nearestDistance = Infinity;
    for (let edgeIndex = 0; edgeIndex < route.segmentLengths.length; edgeIndex += 1) {
      const [ax, az] = graph.nodes[route.nodeIndices[edgeIndex]];
      const [bx, bz] = graph.nodes[route.nodeIndices[edgeIndex + 1]];
      const dx = bx - ax;
      const dz = bz - az;
      const length = route.segmentLengths[edgeIndex];
      const progress = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (length * length)));
      const distance = Math.hypot(x - (ax + dx * progress), z - (az + dz * progress));
      if (distance < nearestDistance) {
        nearestDistance = distance;
        routeDistance = route.cumulativeDistances[edgeIndex] + length * progress;
      }
    }
    if (nearestDistance > MAX_LANDMARK_OFFSET_METRES) {
      throw new Error(`Landmark ${buildingId} is ${nearestDistance.toFixed(1)} m from circuit ${route.id}.`);
    }
    return { id: buildingId, name, routeDistance };
  });
  return cues.sort((a, b) => a.routeDistance - b.routeDistance);
}

function nearestGraphNode(graph: PathGraph, point: [number, number]): number {
  let nearest = 0;
  let distance = Infinity;
  graph.nodes.forEach(([x, z], index) => {
    const d = Math.hypot(x - point[0], z - point[1]);
    if (d < distance) { distance = d; nearest = index; }
  });
  if (distance > 1) throw new Error(`Circuit waypoint is ${distance.toFixed(1)} m from the path graph.`);
  return nearest;
}

/** Shortest deterministic alternative through roads wide enough for fixed lanes. */
function wideRoadPath(graph: PathGraph, start: number, goal: number, circuitId: string): number[] {
  const distances = new Array(graph.nodes.length).fill(Infinity);
  const previous = new Array<number>(graph.nodes.length).fill(-1);
  const visited = new Uint8Array(graph.nodes.length);
  distances[start] = 0;
  for (let iteration = 0; iteration < graph.nodes.length; iteration += 1) {
    let current = -1;
    let best = Infinity;
    for (let node = 0; node < distances.length; node += 1) {
      if (!visited[node] && distances[node] < best) { best = distances[node]; current = node; }
    }
    if (current < 0 || current === goal) break;
    visited[current] = 1;
    for (const edge of graph.adj[current]) {
      if (edge.width < 5.45 || visited[edge.to]) continue;
      const cost = best + edge.length;
      if (cost < distances[edge.to]) { distances[edge.to] = cost; previous[edge.to] = current; }
    }
  }
  if (!Number.isFinite(distances[goal])) {
    throw new Error(`Circuit ${circuitId} cannot connect narrow-road waypoint ${start} → ${goal} using roads wide enough for three 2.2 m lanes.`);
  }
  const path = [goal];
  while (path[0] !== start) {
    const parent = previous[path[0]];
    if (parent < 0) throw new Error(`Circuit ${circuitId} wide-road route reconstruction failed.`);
    path.unshift(parent);
  }
  return path;
}

function assembleLegs(
  graph: PathGraph,
  campus: CampusData,
  legs: CircuitLeg[],
  circuitId: string
): number[] {
  const route: number[] = [];
  for (const leg of legs) {
    const path = campus.paths.find((item) => item.id === leg.pathId);
    if (!path) throw new Error(`Circuit ${circuitId} needs missing surveyed path ${leg.pathId}.`);
    const segment = path.width >= 5.45
      ? nodesForLeg(graph, path, leg)
      : wideRoadPath(graph, nearestGraphNode(graph, leg.from), nearestGraphNode(graph, leg.to), circuitId);
    if (route.length === 0) {
      route.push(...segment);
      continue;
    }
    if (route[route.length - 1] !== segment[0]) {
      const [ax, az] = graph.nodes[route[route.length - 1]];
      const [bx, bz] = graph.nodes[segment[0]];
      throw new Error(`Circuit ${circuitId} has a ${Math.hypot(bx - ax, bz - az).toFixed(2)} m gap between ${leg.pathId} legs.`);
    }
    route.push(...segment.slice(1));
  }
  if (route[0] !== route[route.length - 1]) throw new Error(`Circuit ${circuitId} does not return to the REC gate.`);
  return route;
}

export function buildCircuitSet(campus: CampusData, graph: PathGraph): CircuitSet {
  const definitions = CIRCUIT_DEFINITIONS.map((definition) => {
    const nodeIndices = assembleLegs(graph, campus, definition.legs, definition.id);
    const route = makeRoute(graph, definition.id, definition.name, definition.landmarks, nodeIndices);
    route.landmarkCues = projectLandmarkAnchors(graph, campus, route, definition.landmarkAnchors);
    if (route.length < 700 || route.length > 1800) {
      throw new Error(`Circuit ${definition.id} length ${route.length.toFixed(0)} m is outside the designed range.`);
    }
    return route as FixedCircuit;
  });
  const gateApproach = campus.paths.find((path) => path.id === 'p-gate-approach');
  if (!gateApproach) throw new Error('Circuit opening needs surveyed p-gate-approach.');
  const openingApproach = pathNodeSequence(graph, gateApproach);
  if (openingApproach.at(-1) !== definitions[0].nodeIndices[0]) {
    throw new Error('Opening gate approach does not meet the fixed circuit start node.');
  }
  const approachRoute = makeRoute(graph, 'opening-approach', 'GATE APPROACH', [], openingApproach);
  const openingLandmarkCues = projectLandmarkAnchors(graph, campus, approachRoute, [
    { buildingId: 'highway-entrance', name: 'NH-48 ENTRANCE ARCH' },
  ]);
  return { circuits: definitions, openingApproach, openingLandmarkCues };
}

export function buildOpeningRoute(graph: PathGraph, circuitSet: CircuitSet, circuitIndex: number): CircuitRoute {
  const circuit = circuitSet.circuits[circuitIndex];
  if (!circuit) throw new Error(`No fixed circuit at index ${circuitIndex}.`);
  const nodeIndices = [...circuitSet.openingApproach, ...circuit.nodeIndices.slice(1)];
  const route = makeRoute(graph, `opening-${circuit.id}`, circuit.name, circuit.landmarks, nodeIndices, true);
  const approachLength = route.length - circuit.length;
  route.landmarkCues = [
    { id: 'opening-start', name: 'GATE APPROACH', routeDistance: 0 },
    ...circuitSet.openingLandmarkCues,
    ...circuit.landmarkCues.map((cue) => ({ ...cue, routeDistance: cue.routeDistance + approachLength })),
  ].sort((a, b) => a.routeDistance - b.routeDistance);
  return route;
}

export function getCircuitLandmarkState(route: CircuitRoute, routeDistance: number): CircuitLandmarkState | null {
  const cues = route.landmarkCues;
  if (cues.length === 0) return null;
  const progress = Math.max(0, Math.min(route.length, routeDistance));
  let currentIndex = -1;
  for (let index = 0; index < cues.length; index += 1) {
    if (cues[index].routeDistance <= progress + 1e-4) currentIndex = index;
    else break;
  }
  if (currentIndex < 0) currentIndex = cues.length - 1;
  const nextIndex = (currentIndex + 1) % cues.length;
  const current = cues[currentIndex];
  const next = cues[nextIndex];
  let nextDistance = next.routeDistance - progress;
  if (nextDistance <= 0) nextDistance += route.length;
  return { current, next, nextDistance };
}

export function findRouteEdgeIndex(route: CircuitRoute, fromNode: number, toNode: number): number {
  for (let index = 0; index < route.nodeIndices.length - 1; index += 1) {
    if (route.nodeIndices[index] === fromNode && route.nodeIndices[index + 1] === toNode) return index;
  }
  return -1;
}

function hashUnit(seed: number, namespace: string, step: number): number {
  let hash = (seed ^ 0x811c9dc5 ^ Math.imul(step | 0, 0x9e3779b1)) >>> 0;
  for (let index = 0; index < namespace.length; index += 1) {
    hash = Math.imul(hash ^ namespace.charCodeAt(index), 0x01000193) >>> 0;
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 4294967296;
}

export function chooseStartingCircuitIndex(runSeed: number, circuitCount: number): number {
  if (circuitCount <= 1) return 0;
  return Math.floor(hashUnit(runSeed, 'opening-circuit', 0) * circuitCount);
}

export function chooseNextCircuitIndex(
  runSeed: number,
  previousIndex: number,
  completedCircuits: number,
  circuitCount: number
): number {
  if (circuitCount <= 1) return 0;
  const choices = Array.from({ length: circuitCount }, (_, index) => index).filter((index) => index !== previousIndex);
  return choices[Math.floor(hashUnit(runSeed, 'next-circuit', completedCircuits) * choices.length)];
}

function routeInstanceKey(runSeed: number, route: CircuitRoute, routeInstance: number): string {
  return `${runSeed >>> 0}:${route.id}:${routeInstance}`;
}

function rememberRouteEvents<T>(cache: Map<string, T>, key: string, events: T): T {
  cache.set(key, events);
  while (cache.size > MAX_CACHED_ROUTE_INSTANCES) cache.delete(cache.keys().next().value as string);
  return events;
}

function hazardGapAt(routeInstance: number, distance: number, trackLength: number): number {
  const progress = Math.max(0, routeInstance * trackLength + distance);
  const speed = Math.min(RUN_MAX_SPEED, RUN_START_SPEED + progress * SPEED_RAMP_PER_METRE) * SPEED_BURST_MULTIPLIER;
  return Math.max(14, Math.min(32, speed * 1.7));
}

function makeCircuitHazards(
  runSeed: number,
  route: CircuitRoute,
  track: Track,
  routeInstance: number
): CircuitHazard[] {
  const events: CircuitHazard[] = [];
  const lanes: PathLane[] = [-1, 0, 1];
  let trackDistance = HAZARD_START_METRES;
  let slot = 0;
  while (trackDistance < track.length - 8) {
    const kindIndex = Math.floor(hashUnit(runSeed ^ routeInstance, route.id, slot * 3) * OBSTACLE_KINDS.length);
    const kind = OBSTACLE_KINDS[kindIndex] as ObstacleKind;
    const radius = OBSTACLE_RADII[kind];
    const minSafeSeparation = radius + PLAYER_RADIUS + EXTRA_COLLISION_MARGIN + LANE_CHANGE_CLEARANCE;
    const laneOrder = [...lanes];
    const rotation = Math.floor(hashUnit(runSeed ^ routeInstance, route.id, slot * 3 + 1) * laneOrder.length);
    laneOrder.push(...laneOrder.splice(0, rotation));
    const lane = laneOrder.find((candidate) => {
      const hazardPose = sampleTrack(track, trackDistance, candidate);
      return lanes.filter((runnerLane) => runnerLane !== candidate).some((runnerLane) => {
        for (let offset = -3; offset <= 3.001; offset += 0.25) {
          const runnerPose = sampleTrack(track, trackDistance + offset, runnerLane);
          if (Math.hypot(hazardPose.x - runnerPose.x, hazardPose.z - runnerPose.z) < minSafeSeparation) return false;
        }
        return true;
      });
    });
    if (lane !== undefined) {
      const pose = sampleTrack(track, trackDistance, lane);
      events.push({
        id: `hazard:${route.id}:${routeInstance}:${slot}`,
        kind,
        x: pose.x,
        z: pose.z,
        radius,
        unlockDistance: 0,
        trackDistance,
        lane,
        heading: pose.heading,
      });
    }
    trackDistance += hazardGapAt(routeInstance, trackDistance, track.length);
    slot += 1;
  }
  return events;
}

export function getCircuitHazards(
  runSeed: number,
  route: CircuitRoute,
  track: Track,
  routeInstance: number
): CircuitHazard[] {
  const key = routeInstanceKey(runSeed, route, routeInstance);
  return routeHazardCache.get(key) ?? rememberRouteEvents(
    routeHazardCache,
    key,
    makeCircuitHazards(runSeed, route, track, routeInstance)
  );
}

function makeCircuitPickups(
  runSeed: number,
  route: CircuitRoute,
  track: Track,
  routeInstance: number
): CircuitPickup[] {
  const events: CircuitPickup[] = [];
  const hazards = getCircuitHazards(runSeed, route, track, routeInstance);
  const slots = Math.max(0, Math.floor((track.length - PICKUP_START_METRES - 12) / PICKUP_SPACING_METRES) + 1);
  const lanes: PathLane[] = [-1, 0, 1];
  for (let slot = 0; slot < slots; slot += 1) {
    const trackDistance = PICKUP_START_METRES + slot * PICKUP_SPACING_METRES;
    const pickupLane = lanes[Math.floor(hashUnit(runSeed ^ routeInstance, `${route.id}:pickup`, slot) * lanes.length)];
    const pose = sampleTrack(track, trackDistance, pickupLane);
    if (hazards.some((hazard) => hazard.lane === pickupLane && Math.abs(hazard.trackDistance - trackDistance) < 10)) continue;
    const kind = PICKUP_KINDS[Math.floor(hashUnit(runSeed ^ routeInstance, `${route.id}:reward`, slot) * PICKUP_KINDS.length)];
    events.push({
      id: `pickup:${route.id}:${routeInstance}:${slot}`,
      kind,
      x: pose.x,
      z: pose.z,
      trackDistance,
      lane: pickupLane,
    });
  }
  return events;
}

export function getCircuitPickups(
  runSeed: number,
  route: CircuitRoute,
  track: Track,
  routeInstance: number
): CircuitPickup[] {
  const key = routeInstanceKey(runSeed, route, routeInstance);
  return routePickupCache.get(key) ?? rememberRouteEvents(
    routePickupCache,
    key,
    makeCircuitPickups(runSeed, route, track, routeInstance)
  );
}
