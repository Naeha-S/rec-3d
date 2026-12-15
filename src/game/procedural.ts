export const CHUNK_SIZE = 40;
export const STREAM_RADIUS = 1;
export const MAX_SPEED_WITH_BURST = 26.68;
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

/** Route-specific hazards are authored on fixed circuits in circuits.ts. */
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
export const PICKUP_KINDS: PickupKind[] = ['coin', 'od', 'club', 'hackathon'];
export const OBSTACLE_RADII: Record<ObstacleKind, number> = {
  barrier: 0.78,
  bench: 1.18,
  banner: 1.18,
  crowd: 0.88,
  cart: 0.92,
  puddle: 1.08,
  cone: 0.62,
  crate: 0.83,
};

/** Environment-only chunk: obstacle placement is projected onto the selected route. */
export function generateProceduralChunk(runSeed: number, cx: number, cz: number): ProceduralChunk {
  const random = makeRandom(hashChunk(runSeed, cx, cz));
  const originX = cx * CHUNK_SIZE;
  const originZ = cz * CHUNK_SIZE;
  const treeCount = 2 + Math.floor(random() * 3);
  const trees: ChunkTree[] = [];
  for (let index = 0; index < treeCount; index += 1) {
    const nearWest = index % 2 === 0;
    const nearNorth = index < 2;
    const x = originX + (nearWest ? 4 + random() * 5 : 31 + random() * 5);
    const z = originZ + (nearNorth ? 8 + random() * 5 : 28 + random() * 6);
    trees.push({ x, z, scale: 0.74 + random() * 0.5 });
  }
  return { cx, cz, trees, obstacles: [], pickups: [] };
}
