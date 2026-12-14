import type { Building, CampusData } from '../types';
import { getElevationBounds, getPolygonCentroid, sampleElevation } from '../logic/elevation';

export const START_WARMUP_METRES = 35;
export const PLAYER_RADIUS = 0.52;
const COLLISION_CELL = 20;
const PATH_CELL = 32;
const PATH_EDGE_MARGIN = 0.3;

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
  elevation: CampusData['elevation'];
  surveyedPaths: CampusPathField;
}

interface PathCorridorSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  radius: number;
}

export interface CampusPathField {
  cells: Map<string, PathCorridorSegment[]>;
  elevation: CampusData['elevation'];
  structures: Extract<WorldCollider, { kind: 'polygon' }>[];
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

type StructureCollider = Extract<WorldCollider, { kind: 'polygon' }>;

function buildStructureColliders(campus: CampusData): StructureCollider[] {
  const structures: StructureCollider[] = [];
  for (const building of campus.buildings) {
    if (building.polygon.length < 3) continue;
    const [cx, cz] = getPolygonCentroid(building.polygon);
    const baseY = sampleElevation(campus.elevation, cx, cz);
    const isSkybridge = building.style === 'skybridge';
    structures.push({
      id: `building:${building.id}`,
      kind: 'polygon',
      polygon: building.polygon,
      ...boundsOf(building.polygon),
      minY: baseY + (isSkybridge ? 4.0 : -0.5),
      maxY: baseY + (isSkybridge ? 7.5 : building.height_m + 1),
    });
  }
  for (const area of campus.areas) {
    if (area.kind !== 'water' || area.polygon.length < 3) continue;
    structures.push({
      id: `water:${area.id}`,
      kind: 'polygon',
      polygon: area.polygon,
      ...boundsOf(area.polygon),
      minY: -1,
      maxY: 4,
    });
  }
  return structures;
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
  // Start just outside the NH-48 entrance arch so the opening run passes through the college gate.
  const path = campus.paths.find((item) => item.id === 'p-gate-approach') ??
    campus.paths.find((item) => item.id === 'p-gate-to-aadhi');
  if (!path || path.points.length < 2) return { x: -132, z: -195, heading: Math.PI * 0.74 };
  const [ax, az] = path.points[0];
  const [bx, bz] = path.points[1];
  const length = Math.hypot(bx - ax, bz - az) || 1;
  const warmup = 8;
  const x = ax + ((bx - ax) / length) * warmup;
  const z = az + ((bz - az) / length) * warmup;
  return { x, z, heading: Math.atan2((bx - ax) / length, -(bz - az) / length) };
}

/** Pre-index every surveyed campus path for fast, strict movement checks. */
export function buildCampusPathField(campus: CampusData): CampusPathField {
  const field: CampusPathField = {
    cells: new Map(),
    elevation: campus.elevation,
    structures: buildStructureColliders(campus),
  };
  for (const path of campus.paths) {
    if (path.points.length < 2) continue;
    const radius = Math.max(0.18, path.width * 0.5 - PATH_EDGE_MARGIN);
    for (let index = 0; index < path.points.length - 1; index += 1) {
      const [ax, az] = path.points[index];
      const [bx, bz] = path.points[index + 1];
      const segment: PathCorridorSegment = { ax, az, bx, bz, radius };
      const minCellX = Math.floor((Math.min(ax, bx) - radius) / PATH_CELL);
      const maxCellX = Math.floor((Math.max(ax, bx) + radius) / PATH_CELL);
      const minCellZ = Math.floor((Math.min(az, bz) - radius) / PATH_CELL);
      const maxCellZ = Math.floor((Math.max(az, bz) + radius) / PATH_CELL);
      for (let cellX = minCellX; cellX <= maxCellX; cellX += 1) {
        for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ += 1) {
          const key = cellKey(cellX, cellZ);
          const bucket = field.cells.get(key);
          if (bucket) bucket.push(segment);
          else field.cells.set(key, [segment]);
        }
      }
    }
  }
  return field;
}

/** True only inside the usable width of a surveyed road, service path, or footway. */
export function isOnCampusPath(x: number, z: number, field: CampusPathField): boolean {
  const cellX = Math.floor(x / PATH_CELL);
  const cellZ = Math.floor(z / PATH_CELL);
  for (const segment of field.cells.get(cellKey(cellX, cellZ)) ?? []) {
    if (distanceToSegment(x, z, segment.ax, segment.az, segment.bx, segment.bz) <= segment.radius + 0.04) {
      return true;
    }
  }
  return false;
}

/** A path pose must remain in the surveyed corridor and outside impassable areas like water. */
export function isCampusPathPointClear(x: number, z: number, field: CampusPathField): boolean {
  if (!isOnCampusPath(x, z, field)) return false;
  const playerY = sampleElevation(field.elevation, x, z) + 1;
  for (const structure of field.structures) {
    // A mapped path is an intentional passage where surveyed geometry overlaps a footprint.
    if (structure.id.startsWith('building:')) continue;
    if (
      (structure.minY !== undefined && playerY < structure.minY) ||
      (structure.maxY !== undefined && playerY > structure.maxY) ||
      x < structure.minX - PLAYER_RADIUS || x > structure.maxX + PLAYER_RADIUS ||
      z < structure.minZ - PLAYER_RADIUS || z > structure.maxZ + PLAYER_RADIUS
    ) continue;
    if (!polygonClearance(x, z, structure.polygon, PLAYER_RADIUS)) return false;
  }
  return true;
}

/** Prevents a fast frame from cutting across a corner, grass, or a non-walkable area. */
export function isCampusPathMoveClear(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  field: CampusPathField
): boolean {
  const distance = Math.hypot(toX - fromX, toZ - fromZ);
  const steps = Math.max(1, Math.ceil(distance / 0.35));
  for (let index = 1; index <= steps; index += 1) {
    const t = index / steps;
    if (!isCampusPathPointClear(fromX + (toX - fromX) * t, fromZ + (toZ - fromZ) * t, field)) return false;
  }
  return true;
}

export function buildWorldCollisionField(campus: CampusData): WorldCollisionField {
  const surveyedPaths = buildCampusPathField(campus);
  const field: WorldCollisionField = { cells: new Map(), elevation: campus.elevation, surveyedPaths };
  for (const structure of surveyedPaths.structures) addCollider(field, structure);
  for (const prop of campus.props) {
    const radius = prop.kind === 'bench' ? 1.28 : 0.68;
    addCollider(field, {
      id: `prop:${prop.kind}:${prop.x.toFixed(1)}:${prop.z.toFixed(1)}`,
      kind: 'circle',
      x: prop.x,
      z: prop.z,
      radius,
      minY: sampleElevation(campus.elevation, prop.x, prop.z) - 0.2,
      maxY: sampleElevation(campus.elevation, prop.x, prop.z) + 2.2,
    });
  }
  // Tree trunks and large shrubs are solid; crowns remain visual-only.
  for (const item of campus.foliage) {
    if (item.kind === 'hedge') continue;
    const radius = item.kind === 'shrub' ? 0.92 : item.kind === 'palm' ? 0.48 : 0.62;
    addCollider(field, {
      id: `foliage:${item.id}`,
      kind: 'circle',
      x: item.x,
      z: item.z,
      radius,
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
  const groundY = sampleElevation(field.elevation, x, z);
  const playerY = y ?? groundY + 1;
  const onSurveyedGroundPath = playerY >= groundY - 0.3 &&
    playerY <= groundY + 2.2 &&
    isOnCampusPath(x, z, field.surveyedPaths);
  const visited = new Set<string>();
  for (let cx = cellX - 1; cx <= cellX + 1; cx += 1) {
    for (let cz = cellZ - 1; cz <= cellZ + 1; cz += 1) {
      for (const collider of field.cells.get(cellKey(cx, cz)) ?? []) {
        if (visited.has(collider.id) || ignoredIds?.has(collider.id)) continue;
        visited.add(collider.id);
        if ((collider.minY !== undefined && playerY < collider.minY) || (collider.maxY !== undefined && playerY > collider.maxY)) continue;
        if (onSurveyedGroundPath && (
          collider.id.startsWith('building:') ||
          collider.id.startsWith('prop:') ||
          collider.id.startsWith('foliage:')
        )) continue;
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
