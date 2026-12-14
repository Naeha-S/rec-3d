export const CHUNK_SIZE = 40;
export const STREAM_RADIUS = 2;
export const MAX_SPEED_WITH_BURST = 25.52;
export const REACTION_SECONDS = 0.9;
export const MIN_PASSAGE_WIDTH = 2.2;
export const MIN_HAZARD_SPACING = MAX_SPEED_WITH_BURST * REACTION_SECONDS + 1;
export const HAZARD_SPACING_METRES = 26;

export type ObstacleKind = 'barrier' | 'bench' | 'banner' | 'crowd' | 'cart' | 'puddle' | 'cone' | 'crate';
export type PickupKind = 'coin' | 'od' | 'club' | 'hackathon';

export interface ChunkTree {
  x: number;
  z: number;
  scale: number;
}

export interface ChunkObstacle {
  id: string;
  kind: ObstacleKind;
  x: number;
  z: number;
  radius: number;
  unlockDistance: number;
}

export interface ChunkPickup {
  id: string;
  kind: PickupKind;
  x: number;
  z: number;
}

export interface ProceduralChunk {
  cx: number;
  cz: number;
  trees: ChunkTree[];
  obstacles: ChunkObstacle[];
  pickups: ChunkPickup[];
}

/** A platform-independent integer hash: the same run seed + cell always yields the same chunk. */
export function hashChunk(runSeed: number, cx: number, cz: number): number {
  let h = (runSeed >>> 0) ^ Math.imul(cx | 0, 0x9e3779b1) ^ Math.imul(cz | 0, 0x85ebca77);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

function makeRandom(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const OBSTACLE_KINDS: ObstacleKind[] = ['barrier', 'bench', 'banner', 'crowd', 'cart', 'puddle', 'cone', 'crate'];
const PICKUP_KINDS: PickupKind[] = ['coin', 'od', 'club', 'hackathon'];
const OBSTACLE_RADII: Record<ObstacleKind, number> = {
  barrier: 0.78,
  bench: 1.18,
  banner: 1.18,
  crowd: 0.88,
  cart: 0.92,
  puddle: 1.08,
  cone: 0.62,
  crate: 0.83,
};

/**
 * A chunk is a 40 m cell on a continuous, cross-connected road grid. The
 * positive-side shoulder remains a 2.6 m obstacle-free corridor; hazards use
 * a 26 m world-space cadence on the opposite shoulder, giving max-burst runs
 * a 3 m buffer beyond the 22.97 m reaction distance. A chunk can contain two
 * events, but the cadence never stacks them closer together.
 */
export function generateProceduralChunk(runSeed: number, cx: number, cz: number): ProceduralChunk {
  const random = makeRandom(hashChunk(runSeed, cx, cz));
  const originX = cx * CHUNK_SIZE;
  const originZ = cz * CHUNK_SIZE;
  const roadZ = originZ;
  const firstSlot = Math.ceil((originX - 10) / HAZARD_SPACING_METRES);
  const lastSlot = Math.ceil((originX + CHUNK_SIZE - 10) / HAZARD_SPACING_METRES) - 1;
  const obstacles: ChunkObstacle[] = [];

  for (let slot = firstSlot; slot <= lastSlot; slot += 1) {
    const hazardX = 10 + slot * HAZARD_SPACING_METRES;
    const kind = OBSTACLE_KINDS[Math.floor(random() * OBSTACLE_KINDS.length)];
    const kindIndex = OBSTACLE_KINDS.indexOf(kind);
    const unlockDistance = Math.max(Math.abs(slot % 4) === 1 ? 90 : 0, kindIndex >= 6 ? 220 : 0);
    obstacles.push({
      id: `hazard:${slot}:${cz}`,
      kind,
      x: hazardX,
      z: roadZ - 1.6,
      radius: OBSTACLE_RADII[kind],
      unlockDistance,
    });
  }

  const pickups: ChunkPickup[] = [];
  if (obstacles.length > 0 && random() > 0.22) {
    const pickupKind = PICKUP_KINDS[Math.floor(random() * PICKUP_KINDS.length)];
    pickups.push({
      id: `pickup:${cx}:${cz}`,
      kind: pickupKind,
      // This is deliberately on the hazard-side line: rewards ask for a risky steer.
      x: obstacles[0].x - 3.9,
      z: roadZ - 0.65,
    });
  }

  const treeCount = 2 + Math.floor(random() * 3);
  const trees: ChunkTree[] = [];
  for (let index = 0; index < treeCount; index += 1) {
    const nearWest = index % 2 === 0;
    const nearNorth = index < 2;
    const x = originX + (nearWest ? 4 + random() * 5 : 31 + random() * 5);
    const z = originZ + (nearNorth ? 8 + random() * 5 : 28 + random() * 6);
    trees.push({ x, z, scale: 0.74 + random() * 0.5 });
  }

  return { cx, cz, trees, obstacles, pickups };
}

export function getDifficultyTier(distance: number): number {
  if (distance < 160) return 0;
  if (distance < 520) return 1;
  if (distance < 1000) return 2;
  return 3;
}

export function isHazardActive(obstacle: ChunkObstacle, distance: number): boolean {
  return distance >= obstacle.unlockDistance;
}

export function getChunkKey(cx: number, cz: number): string {
  return `${cx}:${cz}`;
}
