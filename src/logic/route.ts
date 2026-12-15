import type { CampusData, RouteResult } from '../types';
import { buildCampusPathField, isCampusPathPointClear } from '../game/world';
import { getPolygonCentroid } from './elevation';

export interface GraphEdge {
  to: number;
  length: number;
  weight: number;
  width: number;
  /** Surveyed source road ids for circuit-restricted traversal. */
  pathIds: string[];
}

export interface BuildingEntrance {
  nodeIdx: number;
  door: [number, number];
}

export interface PathGraph {
  nodes: [number, number][];
  adj: GraphEdge[][];
  buildingEntrances: Map<string, BuildingEntrance[]>;
}

export interface PathNodeRoute {
  nodeIndices: number[];
  points: [number, number][];
  distanceM: number;
  cost: number;
}

const WALK_SPEED_MPS = 1.35;
const NODE_MERGE_TOLERANCE_M = 0.05;
const MULTI_ENTRANCE_RADIUS_M = 7.5;
const MAX_BUILDING_CONNECTOR_M = 36.0;

function edgeCost(length: number, slope: number, lit: boolean): number {
  return length * (1 + 0.4 * Math.abs(slope)) * (lit ? 1.0 : 1.15);
}

function projectPointOnSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { x: number; z: number; dist: number; t: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-8) {
    return { x: ax, z: az, dist: Math.hypot(px - ax, pz - az), t: 0 };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
  const x = ax + t * dx;
  const z = az + t * dz;
  return { x, z, dist: Math.hypot(px - x, pz - z), t };
}

function closestPointOnPolygon(
  px: number,
  pz: number,
  poly: [number, number][]
): { x: number; z: number; dist: number } {
  let bestX = poly[0][0];
  let bestZ = poly[0][1];
  let bestDist = Infinity;

  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[(i + 1) % poly.length];
    const proj = projectPointOnSegment(px, pz, ax, az, bx, bz);
    if (proj.dist < bestDist) {
      bestDist = proj.dist;
      bestX = proj.x;
      bestZ = proj.z;
    }
  }
  return { x: bestX, z: bestZ, dist: bestDist };
}

export function buildPathGraph(campus: CampusData): PathGraph {
  const nodes: [number, number][] = [];
  const adj: GraphEdge[][] = [];
  const pathField = buildCampusPathField(campus);

  function getOrAddNode(x: number, z: number): number {
    for (let index = 0; index < nodes.length; index += 1) {
      if (Math.hypot(nodes[index][0] - x, nodes[index][1] - z) <= NODE_MERGE_TOLERANCE_M) {
        return index;
      }
    }
    const index = nodes.length;
    nodes.push([x, z]);
    adj.push([]);
    return index;
  }

  function addUndirectedEdge(u: number, v: number, slope: number, lit: boolean, width: number, pathId?: string) {
    if (u === v) return;
    const length = Math.hypot(nodes[u][0] - nodes[v][0], nodes[u][1] - nodes[v][1]);
    if (length < 0.05) return;
    const weight = edgeCost(length, slope, lit);
    const forward = adj[u].find((edge) => edge.to === v);
    const reverse = adj[v].find((edge) => edge.to === u);
    if (forward) {
      forward.width = Math.max(forward.width, width);
      forward.weight = Math.min(forward.weight, weight);
      if (pathId && !forward.pathIds.includes(pathId)) forward.pathIds.push(pathId);
    } else {
      adj[u].push({ to: v, length, weight, width, pathIds: pathId ? [pathId] : [] });
    }
    if (reverse) {
      reverse.width = Math.max(reverse.width, width);
      reverse.weight = Math.min(reverse.weight, weight);
      if (pathId && !reverse.pathIds.includes(pathId)) reverse.pathIds.push(pathId);
    } else {
      adj[v].push({ to: u, length, weight, width, pathIds: pathId ? [pathId] : [] });
    }
  }

  interface SplitPoint { t: number; x: number; z: number }
  interface RawSegment {
    ax: number;
    az: number;
    bx: number;
    bz: number;
    slope: number;
    lit: boolean;
    width: number;
    pathId: string;
    walkRadius: number;
    splits: SplitPoint[];
  }
  interface Connector {
    ax: number;
    az: number;
    bx: number;
    bz: number;
    slope: number;
    lit: boolean;
    width: number;
  }

  const rawSegments: RawSegment[] = [];
  for (const path of campus.paths) {
    for (let index = 0; index < path.points.length - 1; index += 1) {
      const [ax, az] = path.points[index];
      const [bx, bz] = path.points[index + 1];
      if (Math.hypot(bx - ax, bz - az) < 0.05) continue;
      rawSegments.push({
        ax,
        az,
        bx,
        bz,
        slope: path.slope,
        lit: path.lit,
        width: path.width,
        pathId: path.id,
        walkRadius: Math.max(0.18, path.width * 0.5 - 0.3),
        splits: [{ t: 0, x: ax, z: az }, { t: 1, x: bx, z: bz }],
      });
    }
  }

  // Keep route edges close to the surveyed centerlines, while splitting long spans
  // enough for smooth turns and lane changes.
  for (const segment of rawSegments) {
    const length = Math.hypot(segment.bx - segment.ax, segment.bz - segment.az);
    const subCount = Math.max(1, Math.ceil(length / 10));
    for (let step = 1; step < subCount; step += 1) {
      const t = step / subCount;
      segment.splits.push({
        t,
        x: segment.ax + (segment.bx - segment.ax) * t,
        z: segment.az + (segment.bz - segment.az) * t,
      });
    }
  }

  function closestSegmentPair(a: RawSegment, b: RawSegment) {
    const rx = a.bx - a.ax;
    const rz = a.bz - a.az;
    const sx = b.bx - b.ax;
    const sz = b.bz - b.az;
    const qx = b.ax - a.ax;
    const qz = b.az - a.az;
    const cross = (ux: number, uz: number, vx: number, vz: number) => ux * vz - uz * vx;
    const denominator = cross(rx, rz, sx, sz);

    if (Math.abs(denominator) > 1e-8) {
      const ta = cross(qx, qz, sx, sz) / denominator;
      const tb = cross(qx, qz, rx, rz) / denominator;
      if (ta >= -1e-8 && ta <= 1 + 1e-8 && tb >= -1e-8 && tb <= 1 + 1e-8) {
        const tA = Math.max(0, Math.min(1, ta));
        const tB = Math.max(0, Math.min(1, tb));
        const x = a.ax + rx * tA;
        const z = a.az + rz * tA;
        return { tA, tB, ax: x, az: z, bx: x, bz: z, distance: 0 };
      }
    }

    const options = [
      (() => { const p = projectPointOnSegment(a.ax, a.az, b.ax, b.az, b.bx, b.bz); return { tA: 0, tB: p.t, ax: a.ax, az: a.az, bx: p.x, bz: p.z, distance: p.dist }; })(),
      (() => { const p = projectPointOnSegment(a.bx, a.bz, b.ax, b.az, b.bx, b.bz); return { tA: 1, tB: p.t, ax: a.bx, az: a.bz, bx: p.x, bz: p.z, distance: p.dist }; })(),
      (() => { const p = projectPointOnSegment(b.ax, b.az, a.ax, a.az, a.bx, a.bz); return { tA: p.t, tB: 0, ax: p.x, az: p.z, bx: b.ax, bz: b.az, distance: p.dist }; })(),
      (() => { const p = projectPointOnSegment(b.bx, b.bz, a.ax, a.az, a.bx, a.bz); return { tA: p.t, tB: 1, ax: p.x, az: p.z, bx: b.bx, bz: b.bz, distance: p.dist }; })(),
    ];
    return options.reduce((best, option) => option.distance < best.distance ? option : best);
  }

  const connectors: Connector[] = [];
  for (let first = 0; first < rawSegments.length; first += 1) {
    const a = rawSegments[first];
    for (let second = first + 1; second < rawSegments.length; second += 1) {
      const b = rawSegments[second];
      const closest = closestSegmentPair(a, b);
      if (closest.distance > a.walkRadius + b.walkRadius + 0.02) continue;

      if (closest.distance <= NODE_MERGE_TOLERANCE_M) {
        const x = (closest.ax + closest.bx) * 0.5;
        const z = (closest.az + closest.bz) * 0.5;
        a.splits.push({ t: closest.tA, x, z });
        b.splits.push({ t: closest.tB, x, z });
      } else {
        a.splits.push({ t: closest.tA, x: closest.ax, z: closest.az });
        b.splits.push({ t: closest.tB, x: closest.bx, z: closest.bz });
        connectors.push({
          ax: closest.ax,
          az: closest.az,
          bx: closest.bx,
          bz: closest.bz,
          slope: (a.slope + b.slope) * 0.5,
          lit: a.lit || b.lit,
          width: Math.min(a.width, b.width),
        });
      }
    }
  }

  for (const segment of rawSegments) {
    segment.splits.sort((a, b) => a.t - b.t);
    const splits: SplitPoint[] = [];
    for (const split of segment.splits) {
      const previous = splits[splits.length - 1];
      if (previous && (Math.abs(previous.t - split.t) < 1e-5 || Math.hypot(previous.x - split.x, previous.z - split.z) < NODE_MERGE_TOLERANCE_M)) continue;
      splits.push(split);
    }
    for (let index = 0; index < splits.length - 1; index += 1) {
      const from = getOrAddNode(splits[index].x, splits[index].z);
      const to = getOrAddNode(splits[index + 1].x, splits[index + 1].z);
      addUndirectedEdge(from, to, segment.slope, segment.lit, segment.width, segment.pathId);
    }
  }

  for (const connector of connectors) {
    const from = getOrAddNode(connector.ax, connector.az);
    const to = getOrAddNode(connector.bx, connector.bz);
    addUndirectedEdge(from, to, connector.slope, connector.lit, connector.width);
  }

  const pathNodeCount = nodes.length;
  const buildingEntrances = new Map<string, BuildingEntrance[]>();

  // Entrances attach to path-frontage nodes only; the door point remains a map
  // destination marker and is not treated as walkable runner ground.
  for (const building of campus.buildings) {
    const nearEntrances: BuildingEntrance[] = [];
    let bestFallback: { nodeIdx: number; door: [number, number]; dist: number } | null = null;

    for (let nodeIndex = 0; nodeIndex < pathNodeCount; nodeIndex += 1) {
      const [x, z] = nodes[nodeIndex];
      if (!isCampusPathPointClear(x, z, pathField)) continue;
      const closest = closestPointOnPolygon(x, z, building.polygon);
      if (closest.dist <= MULTI_ENTRANCE_RADIUS_M) {
        nearEntrances.push({ nodeIdx: nodeIndex, door: [closest.x, closest.z] });
      }
      if (closest.dist <= MAX_BUILDING_CONNECTOR_M) {
        if (!bestFallback || closest.dist < bestFallback.dist) {
          bestFallback = { nodeIdx: nodeIndex, door: [closest.x, closest.z], dist: closest.dist };
        }
      }
    }

    if (nearEntrances.length > 0) {
      buildingEntrances.set(building.id, nearEntrances);
    } else if (bestFallback) {
      buildingEntrances.set(building.id, [{ nodeIdx: bestFallback.nodeIdx, door: bestFallback.door }]);
    } else {
      const [cx, cz] = getPolygonCentroid(building.polygon);
      let nearestIndex = -1;
      let nearestDistance = Infinity;
      for (let nodeIndex = 0; nodeIndex < pathNodeCount; nodeIndex += 1) {
        const [x, z] = nodes[nodeIndex];
        if (!isCampusPathPointClear(x, z, pathField)) continue;
        const distance = Math.hypot(x - cx, z - cz);
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestIndex = nodeIndex;
        }
      }
      if (nearestIndex >= 0) buildingEntrances.set(building.id, [{ nodeIdx: nearestIndex, door: [cx, cz] }]);
    }
  }

  return { nodes, adj, buildingEntrances };
}

export function findRoute(
  graph: PathGraph,
  fromId: string,
  toId: string
): RouteResult {
  const starts = graph.buildingEntrances.get(fromId);
  const goals = graph.buildingEntrances.get(toId);

  if (!starts || starts.length === 0 || !goals || goals.length === 0) {
    return {
      ok: false,
      fromId,
      toId,
      points: [],
      distanceM: 0,
      minutes: 0,
      reason: 'Selected origin or destination is not connected to the path network.',
    };
  }

  if (fromId === toId) {
    return {
      ok: true,
      fromId,
      toId,
      points: [starts[0].door],
      distanceM: 0,
      minutes: 0,
    };
  }

  const goalByNode = new Map<number, [number, number]>();
  for (const g of goals) {
    goalByNode.set(g.nodeIdx, g.door);
  }

  const startDoorByNode = new Map<number, [number, number]>();
  const n = graph.nodes.length;
  const gScore = new Float64Array(n).fill(Infinity);
  const fScore = new Float64Array(n).fill(Infinity);
  const cameFrom = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const openSet = new Set<number>();

  const heuristic = (u: number) => {
    const [ux, uz] = graph.nodes[u];
    let bestH = Infinity;
    for (const g of goals) {
      const d = Math.hypot(ux - g.door[0], uz - g.door[1]);
      if (d < bestH) bestH = d;
    }
    return bestH;
  };

  for (const s of starts) {
    const d0 = Math.hypot(graph.nodes[s.nodeIdx][0] - s.door[0], graph.nodes[s.nodeIdx][1] - s.door[1]);
    if (d0 < gScore[s.nodeIdx]) {
      gScore[s.nodeIdx] = d0;
      fScore[s.nodeIdx] = d0 + heuristic(s.nodeIdx);
      startDoorByNode.set(s.nodeIdx, s.door);
      openSet.add(s.nodeIdx);
    }
  }

  while (openSet.size > 0) {
    let current = -1;
    let bestF = Infinity;
    for (const candidate of openSet) {
      if (fScore[candidate] < bestF) {
        bestF = fScore[candidate];
        current = candidate;
      }
    }
    if (current === -1) break;

    const goalDoor = goalByNode.get(current);
    if (goalDoor) {
      const idxChain: number[] = [];
      let cur = current;
      while (cur !== -1) {
        idxChain.push(cur);
        cur = cameFrom[cur];
      }
      idxChain.reverse();

      const firstNode = idxChain[0];
      const startDoor = startDoorByNode.get(firstNode) ?? graph.nodes[firstNode];
      const points: [number, number][] = [startDoor];
      for (const idx of idxChain) {
        const pt = graph.nodes[idx];
        const prev = points[points.length - 1];
        if (Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 0.35) {
          points.push(pt);
        }
      }
      const last = points[points.length - 1];
      if (Math.hypot(goalDoor[0] - last[0], goalDoor[1] - last[1]) > 0.35) {
        points.push(goalDoor);
      }

      let distanceM = 0;
      for (let i = 1; i < points.length; i++) {
        distanceM += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
      }

      const minutes = Math.max(1, Math.round(distanceM / WALK_SPEED_MPS / 60));
      return {
        ok: true,
        fromId,
        toId,
        points,
        distanceM: Math.round(distanceM),
        minutes,
      };
    }

    openSet.delete(current);
    closed[current] = 1;

    for (const edge of graph.adj[current]) {
      if (closed[edge.to]) continue;
      const tentative = gScore[current] + edge.weight;
      if (tentative < gScore[edge.to]) {
        cameFrom[edge.to] = current;
        gScore[edge.to] = tentative;
        fScore[edge.to] = tentative + heuristic(edge.to);
        openSet.add(edge.to);
      }
    }
  }

  return {
    ok: false,
    fromId,
    toId,
    points: [],
    distanceM: 0,
    minutes: 0,
    reason: 'No connected pedestrian route found between these two locations.',
  };
}

/** Path-network nodes that lie on a building frontage. These stay on surveyed paths;
 * the separate door coordinates are reserved for pedestrian navigation overlays. */
export function getBuildingEntranceNodeIds(graph: PathGraph, buildingId: string): number[] {
  return [...new Set((graph.buildingEntrances.get(buildingId) ?? []).map((entrance) => entrance.nodeIdx))];
}

function findNodePath(graph: PathGraph, startNode: number, goals: Set<number>): PathNodeRoute | null {
  const count = graph.nodes.length;
  if (startNode < 0 || startNode >= count || goals.size === 0) return null;

  const distances = new Float64Array(count).fill(Infinity);
  const physicalDistances = new Float64Array(count).fill(Infinity);
  const previous = new Int32Array(count).fill(-1);
  const closed = new Uint8Array(count);
  distances[startNode] = 0;
  physicalDistances[startNode] = 0;
  let target = -1;

  for (let step = 0; step < count; step += 1) {
    let current = -1;
    let bestCost = Infinity;
    for (let index = 0; index < count; index += 1) {
      if (!closed[index] && distances[index] < bestCost) {
        bestCost = distances[index];
        current = index;
      }
    }
    if (current < 0) break;
    if (goals.has(current)) {
      target = current;
      break;
    }

    closed[current] = 1;
    for (const edge of graph.adj[current]) {
      if (closed[edge.to]) continue;
      const candidate = distances[current] + edge.weight;
      if (candidate < distances[edge.to]) {
        distances[edge.to] = candidate;
        physicalDistances[edge.to] = physicalDistances[current] + edge.length;
        previous[edge.to] = current;
      }
    }
  }

  if (target < 0) return null;
  const nodeIndices: number[] = [];
  for (let current = target; current >= 0; current = previous[current]) {
    nodeIndices.push(current);
    if (current === startNode) break;
  }
  if (nodeIndices[nodeIndices.length - 1] !== startNode) return null;
  nodeIndices.reverse();
  return {
    nodeIndices,
    points: nodeIndices.map((index) => graph.nodes[index]),
    distanceM: physicalDistances[target],
    cost: distances[target],
  };
}

/** Shortest surveyed-path route between two graph nodes (no building-interior connectors). */
export function findPathBetweenNodes(graph: PathGraph, fromNode: number, toNode: number): PathNodeRoute | null {
  return findNodePath(graph, fromNode, new Set([toNode]));
}

/** Shortest surveyed-path route from a node to the nearest usable frontage of a building. */
export function findPathToBuildingEntrance(
  graph: PathGraph,
  fromNode: number,
  buildingId: string
): PathNodeRoute | null {
  return findNodePath(graph, fromNode, new Set(getBuildingEntranceNodeIds(graph, buildingId)));
}
