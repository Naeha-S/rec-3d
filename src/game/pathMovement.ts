import type { PathGraph } from '../logic/route';
import { isCampusPathMoveClear, isCampusPathPointClear, type CampusPathField } from './world';

export type PathLane = -1 | 0 | 1;

export interface PathCursor {
  fromNode: number;
  toNode: number;
  progress: number;
  turnBlendIn: boolean;
}

export interface PathPose {
  x: number;
  z: number;
  heading: number;
}

export interface PathStart {
  cursor: PathCursor;
  pose: PathPose;
}

export interface PathAdvance {
  cursor: PathCursor;
  lane: PathLane;
  distance: number;
  routeIndex: number;
  routeComplete: boolean;
}

interface NextPathEdge {
  toNode: number;
  turnBlendIn: boolean;
  resetLane: boolean;
}

const PATH_EDGE_MARGIN = 0.3;
const SIDE_LANE_FILL = 0.87;
const TURN_BLEND_METRES = 2.4;
const TURN_THRESHOLD = 0.22;

function wrapAngle(value: number): number {
  const tau = Math.PI * 2;
  return ((value + Math.PI) % tau + tau) % tau - Math.PI;
}

function smoothStep(value: number): number {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

function getEdge(graph: PathGraph, fromNode: number, toNode: number) {
  return graph.adj[fromNode]?.find((edge) => edge.to === toNode) ?? null;
}

function edgeLength(graph: PathGraph, fromNode: number, toNode: number): number {
  const [ax, az] = graph.nodes[fromNode];
  const [bx, bz] = graph.nodes[toNode];
  return Math.hypot(bx - ax, bz - az);
}

function headingBetween(graph: PathGraph, fromNode: number, toNode: number): number {
  const [ax, az] = graph.nodes[fromNode];
  const [bx, bz] = graph.nodes[toNode];
  return Math.atan2(bx - ax, -(bz - az));
}

function signedTurnAngle(graph: PathGraph, previousNode: number, currentNode: number, nextNode: number): number {
  const [px, pz] = graph.nodes[previousNode];
  const [cx, cz] = graph.nodes[currentNode];
  const [nx, nz] = graph.nodes[nextNode];
  const incomingX = cx - px;
  const incomingZ = cz - pz;
  const outgoingX = nx - cx;
  const outgoingZ = nz - cz;
  const dot = incomingX * outgoingX + incomingZ * outgoingZ;
  const cross = incomingX * outgoingZ - incomingZ * outgoingX;
  return Math.atan2(cross, dot);
}

function safeOutgoingEdges(
  graph: PathGraph,
  previousNode: number,
  currentNode: number,
  pathField: CampusPathField
) {
  return (graph.adj[currentNode] ?? [])
    .filter((edge) => edge.to !== previousNode)
    .filter((edge) => {
      const [ax, az] = graph.nodes[currentNode];
      const [bx, bz] = graph.nodes[edge.to];
      return isCampusPathMoveClear(ax, az, bx, bz, pathField);
    })
    .map((edge) => ({ edge, angle: signedTurnAngle(graph, previousNode, currentNode, edge.to) }));
}

function chooseNextEdge(
  graph: PathGraph,
  previousNode: number,
  currentNode: number,
  lane: PathLane,
  pathField: CampusPathField
): NextPathEdge | null {
  const options = safeOutgoingEdges(graph, previousNode, currentNode, pathField);
  if (options.length === 0) {
    const reverse = getEdge(graph, currentNode, previousNode);
    if (!reverse) return null;
    const [ax, az] = graph.nodes[currentNode];
    const [bx, bz] = graph.nodes[previousNode];
    if (!isCampusPathMoveClear(ax, az, bx, bz, pathField)) return null;
    return { toNode: previousNode, turnBlendIn: true, resetLane: false };
  }

  const ordered = [...options].sort((a, b) => a.angle - b.angle);
  let chosen = ordered[0];
  if (ordered.length === 2) {
    if (lane > 0) chosen = ordered[1];
    else if (lane === 0) chosen = ordered.sort((a, b) => Math.abs(a.angle) - Math.abs(b.angle))[0];
  } else if (ordered.length >= 3) {
    // Three lane choices map to the leftmost, middle, and rightmost usable exits.
    const index = lane < 0 ? 0 : lane > 0 ? ordered.length - 1 : Math.floor((ordered.length - 1) / 2);
    chosen = ordered[index];
  }

  const turnBlendIn = Math.abs(chosen.angle) > TURN_THRESHOLD;
  return {
    toNode: chosen.edge.to,
    turnBlendIn,
    resetLane: lane !== 0 && turnBlendIn && options.length > 1,
  };
}

function projectPoint(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSquared = dx * dx + dz * dz;
  const t = lengthSquared < 1e-8
    ? 0
    : Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / lengthSquared));
  const px = ax + dx * t;
  const pz = az + dz * t;
  return { t, x: px, z: pz, distance: Math.hypot(x - px, z - pz) };
}

/** Projects the surveyed runner start onto the nearest forward-facing walkable graph edge. */
export function findPathStart(
  graph: PathGraph,
  pathField: CampusPathField,
  x: number,
  z: number,
  heading: number
): PathStart | null {
  let best: { score: number; fromNode: number; toNode: number; progress: number; pose: PathPose } | null = null;

  for (let fromNode = 0; fromNode < graph.nodes.length; fromNode += 1) {
    for (const edge of graph.adj[fromNode]) {
      if (fromNode >= edge.to) continue;
      const toNode = edge.to;
      const [ax, az] = graph.nodes[fromNode];
      const [bx, bz] = graph.nodes[toNode];
      if (!isCampusPathMoveClear(ax, az, bx, bz, pathField)) continue;
      const projection = projectPoint(x, z, ax, az, bx, bz);
      if (!isCampusPathPointClear(projection.x, projection.z, pathField)) continue;
      let directedFrom = fromNode;
      let directedTo = toNode;
      let progress = projection.t * edgeLength(graph, fromNode, toNode);
      let candidateHeading = headingBetween(graph, fromNode, toNode);
      if (Math.abs(wrapAngle(candidateHeading + Math.PI - heading)) < Math.abs(wrapAngle(candidateHeading - heading))) {
        directedFrom = toNode;
        directedTo = fromNode;
        progress = (1 - projection.t) * edgeLength(graph, fromNode, toNode);
        candidateHeading = wrapAngle(candidateHeading + Math.PI);
      }
      const headingError = Math.abs(wrapAngle(candidateHeading - heading));
      const score = projection.distance + headingError * 1.25;
      if (!best || score < best.score) {
        best = {
          score,
          fromNode: directedFrom,
          toNode: directedTo,
          progress,
          pose: { x: projection.x, z: projection.z, heading: candidateHeading },
        };
      }
    }
  }

  if (!best) return null;
  return {
    cursor: { fromNode: best.fromNode, toNode: best.toNode, progress: best.progress, turnBlendIn: false },
    pose: best.pose,
  };
}

/** Advances along surveyed paths; a supplied route locks junctions, while generic traversal uses lane intent. */
export function advancePathCursor(
  graph: PathGraph,
  pathField: CampusPathField,
  cursor: PathCursor,
  lane: PathLane,
  distance: number,
  routeNodes?: number[],
  startRouteIndex = 0
): PathAdvance {
  let fromNode = cursor.fromNode;
  let toNode = cursor.toNode;
  let progress = cursor.progress;
  let turnBlendIn = cursor.turnBlendIn;
  let activeLane = lane;
  let routeIndex = startRouteIndex;
  let routeComplete = false;
  if (fromNode < 0 || toNode < 0 || fromNode >= graph.nodes.length || toNode >= graph.nodes.length) {
    return { cursor, lane, distance: 0, routeIndex, routeComplete };
  }
  if (routeNodes && routeNodes.length < 2) {
    return { cursor, lane, distance: 0, routeIndex, routeComplete };
  }
  if (routeNodes && (routeNodes[routeIndex] !== fromNode || routeNodes[routeIndex + 1] !== toNode)) {
    const matchingIndex = routeNodes.findIndex((node, index) => node === fromNode && routeNodes[index + 1] === toNode);
    if (matchingIndex < 0) return { cursor, lane, distance: 0, routeIndex, routeComplete };
    routeIndex = matchingIndex;
  }
  let remaining = Math.max(0, distance);
  let travelled = 0;

  for (let transitions = 0; transitions < 24 && remaining > 1e-6; transitions += 1) {
    const edge = getEdge(graph, fromNode, toNode);
    if (!edge) break;
    const length = edgeLength(graph, fromNode, toNode);
    if (length < 0.05) break;
    const segmentClear = (() => {
      const [ax, az] = graph.nodes[fromNode];
      const [bx, bz] = graph.nodes[toNode];
      return isCampusPathMoveClear(ax, az, bx, bz, pathField);
    })();
    if (!segmentClear) break;

    const available = Math.max(0, length - progress);
    if (remaining < available - 1e-6) {
      progress += remaining;
      travelled += remaining;
      remaining = 0;
      break;
    }

    travelled += available;
    remaining = Math.max(0, remaining - available);
    const previousNode = fromNode;
    const currentNode = toNode;
    if (routeNodes) {
      if (routeIndex >= routeNodes.length - 2) {
        routeComplete = true;
        progress = length;
        remaining = 0;
        break;
      }
      const nextNode = routeNodes[routeIndex + 2];
      turnBlendIn = Math.abs(signedTurnAngle(graph, previousNode, currentNode, nextNode)) > TURN_THRESHOLD;
      fromNode = currentNode;
      toNode = nextNode;
      routeIndex += 1;
      progress = 0;
      continue;
    }
    const next = chooseNextEdge(graph, previousNode, currentNode, activeLane, pathField);
    if (!next) {
      remaining = 0;
      break;
    }
    fromNode = currentNode;
    toNode = next.toNode;
    progress = 0;
    turnBlendIn = next.turnBlendIn;
    if (next.resetLane) activeLane = 0;
  }

  return {
    cursor: { fromNode, toNode, progress, turnBlendIn },
    lane: activeLane,
    distance: travelled,
    routeIndex,
    routeComplete,
  };
}

/** Resolves a three-position lane onto the edge, tapering it through sharp joins and forks. */
export function getPathPose(
  graph: PathGraph,
  pathField: CampusPathField,
  cursor: PathCursor,
  lanePosition: number,
  lane: PathLane,
  routeNodes?: number[],
  routeIndex = 0
): PathPose | null {
  if (
    cursor.fromNode < 0 || cursor.toNode < 0 ||
    cursor.fromNode >= graph.nodes.length || cursor.toNode >= graph.nodes.length
  ) return null;
  const edge = getEdge(graph, cursor.fromNode, cursor.toNode);
  if (!edge) return null;
  const length = edgeLength(graph, cursor.fromNode, cursor.toNode);
  if (length < 0.05) return null;
  const [ax, az] = graph.nodes[cursor.fromNode];
  const [bx, bz] = graph.nodes[cursor.toNode];
  const dx = bx - ax;
  const dz = bz - az;
  const forwardX = dx / length;
  const forwardZ = dz / length;
  const rightX = -forwardZ;
  const rightZ = forwardX;
  const progress = Math.max(0, Math.min(length, cursor.progress));
  const t = progress / length;
  const centerX = ax + dx * t;
  const centerZ = az + dz * t;
  const nextRouteNode = routeNodes
    ? routeIndex < routeNodes.length - 2
      ? routeNodes[routeIndex + 2]
      : routeNodes[0] === routeNodes[routeNodes.length - 1] ? routeNodes[1] : undefined
    : undefined;
  const next = routeNodes
    ? nextRouteNode === undefined
      ? null
      : {
          toNode: nextRouteNode,
          turnBlendIn: Math.abs(signedTurnAngle(graph, cursor.fromNode, cursor.toNode, nextRouteNode)) > TURN_THRESHOLD,
          resetLane: false,
        }
    : chooseNextEdge(graph, cursor.fromNode, cursor.toNode, lane, pathField);
  const turnOut = Boolean(next?.turnBlendIn);
  const fadeIn = cursor.turnBlendIn ? smoothStep(progress / TURN_BLEND_METRES) : 1;
  const fadeOut = turnOut ? smoothStep((length - progress) / TURN_BLEND_METRES) : 1;
  const edgeHalfWidth = Math.max(0, edge.width * 0.5 - PATH_EDGE_MARGIN);
  const sideOffset = Math.max(-1, Math.min(1, lanePosition)) * edgeHalfWidth * SIDE_LANE_FILL * fadeIn * fadeOut;
  const currentHeading = Math.atan2(dx, -dz);
  let heading = currentHeading;
  if (turnOut && next) {
    const remaining = length - progress;
    const turnProgress = smoothStep(1 - remaining / TURN_BLEND_METRES);
    const nextHeading = headingBetween(graph, cursor.toNode, next.toNode);
    heading = currentHeading + wrapAngle(nextHeading - currentHeading) * turnProgress;
  }

  for (const scale of [1, 0.78, 0.56, 0.34, 0.12, 0]) {
    const x = centerX + rightX * sideOffset * scale;
    const z = centerZ + rightZ * sideOffset * scale;
    if (isCampusPathPointClear(x, z, pathField)) return { x, z, heading };
  }
  return null;
}
