import type { Building, CampusData } from '../types';
import { getElevationBounds, getPolygonCentroid, sampleElevation } from '../logic/elevation';

export const START_WARMUP_METRES = 85;
export const PLAYER_RADIUS = 0.52;
const COLLISION_CELL = 20;

export interface RunnerStart {
  x: number;
  z: number;
  heading: number;
}

type WorldCollider =
  | { id: string; kind: 'circle'; x: number; z: number; radius: number; minY?: number; maxY?: number }
  | { id: string; kind: 'polygon'; polygon: [number, number][]; minX: number; maxX: number; minZ: number; maxZ: number; minY?: number; maxY?: number };

export interface WorldCollisionField {
  cells: Map<string, WorldCollider[]>;
}

export interface LandmarkTarget {
  id: string;
  name: string;
  distance: number;
  ahead: number;
}

function cellKey(x: number, z: number): string {
  return `${x}:${z}`;
}

function boundsOf(points: [number, number][]) {
  return points.reduce(
    (bounds, point) => ({
      minX: Math.min(bounds.minX, point[0]),
      maxX: Math.max(bounds.maxX, point[0]),
      minZ: Math.min(bounds.minZ, point[1]),
      maxZ: Math.max(bounds.maxZ, point[1]),
    }),
    { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity }
  );
}

function addCollider(field: WorldCollisionField, collider: WorldCollider) {
  const bbox = collider.kind === 'circle'
    ? {
        minX: collider.x - collider.radius,
        maxX: collider.x + collider.radius,
        minZ: collider.z - collider.radius,
        maxZ: collider.z + collider.radius,
      }
    : collider;
  const minCellX = Math.floor(bbox.minX / COLLISION_CELL);
  const maxCellX = Math.floor(bbox.maxX / COLLISION_CELL);
  const minCellZ = Math.floor(bbox.minZ / COLLISION_CELL);
  const maxCellZ = Math.floor(bbox.maxZ / COLLISION_CELL);
  for (let cx = minCellX; cx <= maxCellX; cx += 1) {
    for (let cz = minCellZ; cz <= maxCellZ; cz += 1) {
      const key = cellKey(cx, cz);
      const bucket = field.cells.get(key);
      if (bucket) bucket.push(collider);
      else field.cells.set(key, [collider]);
    }
  }
}

function pointInPolygon(x: number, z: number, polygon: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i];
    const [xj, zj] = polygon[j];
    const crosses = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

function distanceToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSquared = dx * dx + dz * dz;
  if (lengthSquared < 1e-8) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lengthSquared));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

function polygonClearance(x: number, z: number, polygon: [number, number][], radius: number): boolean {
  if (pointInPolygon(x, z, polygon)) return false;
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index];
    const b = polygon[(index + 1) % polygon.length];
    if (distanceToSegment(x, z, a[0], a[1], b[0], b[1]) < radius) return false;
  }
  return true;
}

/** Finds a point 8 m inside the surveyed Main Gate road and its inward heading. */
export function getRunnerStart(campus: CampusData): RunnerStart {
  const path = campus.paths.find((item) => item.id === 'p-gate-to-aadhi');
  if (!path || path.points.length < 2) return { x: -132, z: -195, heading: Math.PI * 0.74 };
  const [ax, az] = path.points[0];
  const [bx, bz] = path.points[1];
  const length = Math.hypot(bx - ax, bz - az) || 1;
  const warmup = 8;
  const x = ax + ((bx - ax) / length) * warmup;
  const z = az + ((bz - az) / length) * warmup;
  return { x, z, heading: Math.atan2((bx - ax) / length, -(bz - az) / length) };
}

export function buildWorldCollisionField(campus: CampusData): WorldCollisionField {
  const field: WorldCollisionField = { cells: new Map() };
  for (const building of campus.buildings) {
    if (building.polygon.length < 3) continue;
    const [cx, cz] = getPolygonCentroid(building.polygon);
    const baseY = sampleElevation(campus.elevation, cx, cz);
    addCollider(field, {
      id: `building:${building.id}`,
      kind: 'polygon',
      polygon: building.polygon,
      ...boundsOf(building.polygon),
      minY: baseY - 0.5,
      maxY: baseY + building.height_m + 1,
    });
  }
  for (const area of campus.areas) {
    if (area.kind !== 'water' || area.polygon.length < 3) continue;
    addCollider(field, {
      id: `water:${area.id}`,
      kind: 'polygon',
      polygon: area.polygon,
      ...boundsOf(area.polygon),
      minY: -1,
      maxY: 4,
    });
  }
  for (const prop of campus.props) {
    addCollider(field, {
      id: `prop:${prop.kind}:${prop.x.toFixed(1)}:${prop.z.toFixed(1)}`,
      kind: 'circle',
      x: prop.x,
      z: prop.z,
      radius: prop.kind === 'bench' ? 1.28 : 0.68,
      minY: sampleElevation(campus.elevation, prop.x, prop.z) - 0.2,
      maxY: sampleElevation(campus.elevation, prop.x, prop.z) + 2.2,
    });
  }
  // Tree trunks and large shrubs are solid; crowns remain visual-only.
  for (const item of campus.foliage) {
    if (item.kind === 'hedge') continue;
    addCollider(field, {
      id: `foliage:${item.id}`,
      kind: 'circle',
      x: item.x,
      z: item.z,
      radius: item.kind === 'shrub' ? 0.92 : item.kind === 'palm' ? 0.48 : 0.62,
      minY: sampleElevation(campus.elevation, item.x, item.z) - 0.25,
      maxY: sampleElevation(campus.elevation, item.x, item.z) + item.height,
    });
  }
  return field;
}

export function isWorldPositionClear(
  x: number,
  z: number,
  field: WorldCollisionField,
  ignoredIds?: Set<string>,
  y?: number
): boolean {
  const cellX = Math.floor(x / COLLISION_CELL);
  const cellZ = Math.floor(z / COLLISION_CELL);
  const visited = new Set<string>();
  for (let cx = cellX - 1; cx <= cellX + 1; cx += 1) {
    for (let cz = cellZ - 1; cz <= cellZ + 1; cz += 1) {
      for (const collider of field.cells.get(cellKey(cx, cz)) ?? []) {
        if (visited.has(collider.id) || ignoredIds?.has(collider.id)) continue;
        visited.add(collider.id);
        if (y !== undefined && ((collider.minY !== undefined && y < collider.minY) || (collider.maxY !== undefined && y > collider.maxY))) continue;
        if (collider.kind === 'circle') {
          if (Math.hypot(x - collider.x, z - collider.z) < collider.radius + PLAYER_RADIUS) return false;
          continue;
        }
        if (
          x < collider.minX - PLAYER_RADIUS || x > collider.maxX + PLAYER_RADIUS ||
          z < collider.minZ - PLAYER_RADIUS || z > collider.maxZ + PLAYER_RADIUS
        ) continue;
        if (!polygonClearance(x, z, collider.polygon, PLAYER_RADIUS)) return false;
      }
    }
  }
  return true;
}

function buildingLabel(building: Building): string {
  return building.name.split('·')[0].trim().toUpperCase();
}

/** Returns the closest landmark ahead (or the closest one when all are behind). */
export function findNextLandmark(
  buildings: Building[],
  x: number,
  z: number,
  heading: number
): LandmarkTarget | null {
  const fx = Math.sin(heading);
  const fz = -Math.cos(heading);
  const targets = buildings.map((building) => {
    const [cx, cz] = getPolygonCentroid(building.polygon);
    const dx = cx - x;
    const dz = cz - z;
    return {
      id: building.id,
      name: buildingLabel(building),
      distance: Math.hypot(dx, dz),
      ahead: dx * fx + dz * fz,
    };
  });
  const inFront = targets.filter((target) => target.ahead > 0.5).sort((a, b) => a.distance - b.distance);
  return inFront[0] ?? targets.sort((a, b) => a.distance - b.distance)[0] ?? null;
}

export function isOutsideCampus(elevation: CampusData['elevation'], x: number, z: number): boolean {
  const bounds = getElevationBounds(elevation);
  return x < bounds.minX || x >= bounds.minX + bounds.width || z < bounds.minZ || z >= bounds.minZ + bounds.depth;
}

/** sampleElevation already clamps to the surveyed edge; keep this wrapper explicit for world code. */
export function sampleWorldHeight(campus: CampusData, x: number, z: number): number {
  return sampleElevation(campus.elevation, x, z);
}
