import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { CampusData } from '../types';
import type { LightingState } from '../logic/solar';
import { getElevationBounds } from '../logic/elevation';
import { Buildings } from '../scene/Buildings';
import { CampusProps } from '../scene/Props';
import { Foliage } from '../scene/Foliage';
import { Ground } from '../scene/Ground';
import { Lamps } from '../scene/Lamps';
import { Paths } from '../scene/Paths';
import { Sky } from '../scene/Sky';
import { Windows } from '../scene/Windows';
import { PostFX } from '../scene/PostFX';
import { RunnerAvatar } from './RunnerAvatar';
import { CHUNK_SIZE, STREAM_RADIUS, generateProceduralChunk, type PickupKind } from './procedural';
import {
  getCircuitHazards,
  getCircuitPickups,
  getRoutePoseAtDistance,
  type CircuitRoute,
  type CircuitSet,
} from './circuits';
import {
  buildObstacleGeometries,
  buildPickupGeometries,
  cheerStudentGeometry,
  makeSoftShadowTexture,
  pennantGeometry,
  buntingPoleGeometry,
  startArchGeometry,
  type ObstacleVisualKind,
} from './obstacleArt';
import type { PathGraph } from '../logic/route';
import type { GamePhase, GameRuntime, RunnerProfile } from './types';
import { isWorldPositionClear, sampleWorldHeight, type CampusPathField, type WorldCollisionField } from './world';

interface GameWorldProps {
  campus: CampusData;
  lighting: LightingState;
  runtime: React.MutableRefObject<GameRuntime>;
  phase: GamePhase;
  profile: RunnerProfile | null;
  collisionField: WorldCollisionField;
  campusPathField: CampusPathField;
  pathGraph: PathGraph;
  circuitSet: CircuitSet;
  openingRoutes: CircuitRoute[];
}

const MAX_CELLS = (STREAM_RADIUS * 2 + 1) ** 2;
const MAX_TREES = MAX_CELLS * 4;
type ObstacleInstance = { x: number; y: number; z: number; scale?: number; rotationY?: number };
type PickupInstance = { x: number; y: number; z: number; headingY: number; seed: number };
const PICKUP_KINDS: PickupKind[] = ['coin', 'od', 'club', 'hackathon'];
const OBSTACLE_POOL_KINDS: ObstacleVisualKind[] = [
  'barrier', 'bench', 'banner', 'bannerFrame', 'crowd', 'cart', 'puddle', 'cone', 'crate',
];
const MAX_OBSTACLE_POOL = 24;
const MAX_PICKUP_POOL = 20;
const MAX_SHADOW_POOL = 40;
export const STREAMED_DRAW_CALLS = 25;

const noopBuilding = () => {};

function makeBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 144;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f7ead0';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#d0452f';
    ctx.fillRect(0, 0, 18, canvas.height);
    ctx.fillRect(canvas.width - 18, 0, 18, canvas.height);
    ctx.fillStyle = '#4a1c73';
    ctx.font = '900 62px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('EXAM WEEK!', canvas.width / 2, 58);
    ctx.fillStyle = '#b07a1e';
    ctx.font = '800 26px Arial, sans-serif';
    ctx.fillText('* REC CAMPUS *', canvas.width / 2, 112);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** Vertical REC banner for the bunting poles — plum field, gold R, swallowtail cut. */
function makePoleBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 336;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#4a1c73';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(canvas.width, 0);
    ctx.lineTo(canvas.width, canvas.height);
    ctx.lineTo(canvas.width / 2, canvas.height - 44);
    ctx.lineTo(0, canvas.height);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffc94d';
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 66);
    ctx.fillStyle = '#ffc94d';
    ctx.font = '900 92px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('R', canvas.width / 2, 118);
    ctx.font = '800 19px Arial, sans-serif';
    ctx.fillText('REC', canvas.width / 2, 196);
    ctx.fillStyle = '#ff6b57';
    ctx.beginPath();
    ctx.arc(canvas.width / 2, 246, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeArchBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#4a1c73';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ffd34b';
    ctx.fillRect(0, canvas.height - 12, canvas.width, 12);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 64px Arial, sans-serif';
    ctx.fillText('REC RUN', canvas.width / 2, 52);
    ctx.font = '700 24px Arial, sans-serif';
    ctx.fillStyle = '#f7ead0';
    ctx.fillText('R A J A L A K S H M I   E N G I N E E R I N G   C O L L E G E', canvas.width / 2, 98);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeDashTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 64, 64);
    const grad = ctx.createLinearGradient(0, 0, 64, 0);
    grad.addColorStop(0, 'rgba(255,196,64,0)');
    grad.addColorStop(0.5, 'rgba(255,196,64,0.95)');
    grad.addColorStop(1, 'rgba(255,196,64,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(14, 0, 36, 40);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeDotTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.6, 'rgba(255,255,255,0.85)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  return new THREE.CanvasTexture(canvas);
}

function updateInstanced(
  mesh: THREE.InstancedMesh | null,
  entries: ObstacleInstance[],
  dummy: THREE.Object3D
) {
  if (!mesh) return;
  mesh.count = entries.length;
  entries.forEach((entry, index) => {
    dummy.position.set(entry.x, entry.y, entry.z);
    dummy.rotation.set(0, entry.rotationY ?? 0, 0);
    dummy.scale.setScalar(entry.scale ?? 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
}

function activeRoute(state: GameRuntime, circuitSet: CircuitSet, openingRoutes: CircuitRoute[]): CircuitRoute | null {
  return state.circuitsCompleted === 0
    ? (openingRoutes[state.circuitIndex] ?? circuitSet.circuits[state.circuitIndex])
    : circuitSet.circuits[state.circuitIndex];
}

/* --------------------------- streamed props world --------------------------- */

function ProceduralWorld({
  campus,
  runtime,
  campusPathField,
  pathGraph,
  circuitSet,
  openingRoutes,
}: {
  campus: CampusData;
  runtime: React.MutableRefObject<GameRuntime>;
  campusPathField: CampusPathField;
  pathGraph: PathGraph;
  circuitSet: CircuitSet;
  openingRoutes: CircuitRoute[];
}) {
  const groundRef = useRef<THREE.InstancedMesh>(null);
  const roadRef = useRef<THREE.InstancedMesh>(null);
  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const crownRef = useRef<THREE.InstancedMesh>(null);
  const obstacleRefs = useRef<Record<ObstacleVisualKind, THREE.InstancedMesh | null>>({
    barrier: null, bench: null, banner: null, bannerFrame: null, crowd: null, cart: null, puddle: null, cone: null, crate: null,
  });
  const pickupRefs = useRef<Record<PickupKind, THREE.InstancedMesh | null>>({ coin: null, od: null, club: null, hackathon: null });
  const shadowRef = useRef<THREE.InstancedMesh>(null);
  const pickupEntries = useRef<Record<PickupKind, PickupInstance[]>>({ coin: [], od: [], club: [], hackathon: [] });
  const dirtyKey = useRef('');
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const bounds = useMemo(() => getElevationBounds(campus.elevation), [campus.elevation]);
  const bannerTexture = useMemo(() => makeBannerTexture(), []);
  const softShadowTex = useMemo(() => makeSoftShadowTexture(), []);
  const geos = useMemo(() => {
    const trunk = new THREE.CylinderGeometry(0.17, 0.32, 3.2, 5);
    trunk.translate(0, 1.6, 0);
    const crown = new THREE.ConeGeometry(1.9, 6.2, 5);
    crown.translate(0, 5.3, 0);
    const road = new THREE.PlaneGeometry(CHUNK_SIZE, 6);
    const ground = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE);
    ground.rotateX(-Math.PI / 2);
    const shadow = new THREE.CircleGeometry(1, 12);
    shadow.rotateX(-Math.PI / 2);
    return {
      trunk, crown, road, ground, shadow,
      obstacles: buildObstacleGeometries(),
      pickups: buildPickupGeometries(),
    };
  }, []);
  const paintedMat = useMemo(
    () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.02, flatShading: true }),
    []
  );
  const puddleMat = useMemo(
    () => new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.85, roughness: 0.25, depthWrite: false }),
    []
  );
  const bannerMat = useMemo(
    () => new THREE.MeshBasicMaterial({ map: bannerTexture, side: THREE.DoubleSide }),
    [bannerTexture]
  );

  useFrame(() => {
    const state = runtime.current;
    const centerX = Math.floor(state.positionX / CHUNK_SIZE);
    const centerZ = Math.floor(state.positionZ / CHUNK_SIZE);
    const route = activeRoute(state, circuitSet, openingRoutes);
    if (!route) return;
    const positionBucketX = Math.floor(state.positionX / 6);
    const positionBucketZ = Math.floor(state.positionZ / 6);
    const headingBucket = Math.floor((state.heading + Math.PI) / 0.16);
    const distanceBucket = Math.floor(state.routeDistance / 6);
    const key = `${centerX}:${centerZ}:${route.id}:${state.circuitsCompleted}:${state.runSeed}:${positionBucketX}:${positionBucketZ}:${headingBucket}:${distanceBucket}:${state.collectedPickups.size}:${state.skippedHazards.size}`;

    if (dirtyKey.current !== key) {
      dirtyKey.current = key;
      const grounds: ObstacleInstance[] = [];
      const roads: { x: number; y: number; z: number; rotationY: number }[] = [];
      const trunks: ObstacleInstance[] = [];
      const crowns: ObstacleInstance[] = [];
      const obstacles: Record<ObstacleVisualKind, ObstacleInstance[]> = {
        barrier: [], bench: [], banner: [], bannerFrame: [], crowd: [], cart: [], puddle: [], cone: [], crate: [],
      };
      const shadows: ObstacleInstance[] = [];
      const pickups: Record<PickupKind, PickupInstance[]> = { coin: [], od: [], club: [], hackathon: [] };

      for (let dx = -STREAM_RADIUS; dx <= STREAM_RADIUS; dx += 1) {
        for (let dz = -STREAM_RADIUS; dz <= STREAM_RADIUS; dz += 1) {
          const cx = centerX + dx;
          const cz = centerZ + dz;
          const originX = cx * CHUNK_SIZE;
          const originZ = cz * CHUNK_SIZE;
          const chunk = generateProceduralChunk(state.runSeed, cx, cz);
          const isOutside =
            originX < bounds.minX || originX + CHUNK_SIZE > bounds.minX + bounds.width ||
            originZ < bounds.minZ || originZ + CHUNK_SIZE > bounds.minZ + bounds.depth;
          if (isOutside) {
            const centerWorldX = originX + CHUNK_SIZE / 2;
            const centerWorldZ = originZ + CHUNK_SIZE / 2;
            grounds.push({ x: centerWorldX, y: sampleWorldHeight(campus, centerWorldX, centerWorldZ) - 0.11, z: centerWorldZ });
            roads.push({ x: centerWorldX, y: sampleWorldHeight(campus, centerWorldX, originZ) + 0.12, z: originZ, rotationY: 0 });
            roads.push({ x: originX, y: sampleWorldHeight(campus, originX, centerWorldZ) + 0.12, z: centerWorldZ, rotationY: Math.PI / 2 });
            chunk.trees.forEach((tree) => {
              const y = sampleWorldHeight(campus, tree.x, tree.z);
              trunks.push({ x: tree.x, y, z: tree.z, scale: tree.scale });
              crowns.push({ x: tree.x, y, z: tree.z, scale: tree.scale });
            });
          }
        }
      }

      const routeInstance = state.circuitsCompleted;
      const fx = Math.sin(state.heading);
      const fz = -Math.cos(state.heading);
      const rightX = Math.cos(state.heading);
      const rightZ = Math.sin(state.heading);
      for (const obstacle of getCircuitHazards(state.runSeed, route, pathGraph, campusPathField, routeInstance)) {
        if (state.skippedHazards.has(obstacle.id)) continue;
        const rx = obstacle.x - state.positionX;
        const rz = obstacle.z - state.positionZ;
        const forward = rx * fx + rz * fz;
        const lateral = Math.abs(rx * rightX + rz * rightZ);
        if (forward < -10 || forward > 132 || lateral > 20) continue;
        const gy = sampleWorldHeight(campus, obstacle.x, obstacle.z);
        const roadYaw = Math.PI - obstacle.heading;
        const place = (kind: ObstacleVisualKind, y: number, ry: number) => {
          obstacles[kind].push({ x: obstacle.x, y: gy + y, z: obstacle.z, rotationY: ry });
        };
        if (obstacle.kind === 'banner') {
          place('bannerFrame', 0, roadYaw + Math.PI);
          place('banner', 0, roadYaw + Math.PI);
        } else if (obstacle.kind === 'puddle') {
          place('puddle', 0.03, roadYaw + (obstacle.routeDistance % 3));
          shadows.push({ x: obstacle.x, y: gy + 0.015, z: obstacle.z, scale: 1.5, rotationY: 0 });
        } else {
          place(obstacle.kind, 0, roadYaw);
        }
        if (obstacle.kind !== 'puddle') {
          const s = obstacle.kind === 'crowd' ? 1.15 : obstacle.kind === 'cart' ? 1.05 : 0.95;
          shadows.push({ x: obstacle.x, y: gy + 0.015, z: obstacle.z, scale: s, rotationY: 0 });
        }
      }
      for (const pickup of getCircuitPickups(state.runSeed, route, pathGraph, campusPathField, routeInstance)) {
        const rx = pickup.x - state.positionX;
        const rz = pickup.z - state.positionZ;
        const forward = rx * fx + rz * fz;
        const lateral = Math.abs(rx * rightX + rz * rightZ);
        if (forward < -10 || forward > 132 || lateral > 20 || state.collectedPickups.has(pickup.id)) continue;
        pickups[pickup.kind].push({
          x: pickup.x,
          y: sampleWorldHeight(campus, pickup.x, pickup.z) + 0.98,
          z: pickup.z,
          headingY: Math.atan2(fx, fz),
          seed: pickup.routeDistance * 0.37,
        });
      }
      pickupEntries.current = pickups;

      updateInstanced(groundRef.current, grounds, dummy);
      if (roadRef.current) {
        roadRef.current.count = roads.length;
        roads.forEach((entry, index) => {
          dummy.position.set(entry.x, entry.y, entry.z);
          dummy.rotation.set(-Math.PI / 2, entry.rotationY, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          roadRef.current?.setMatrixAt(index, dummy.matrix);
        });
        roadRef.current.instanceMatrix.needsUpdate = true;
        roadRef.current.computeBoundingSphere();
      }
      updateInstanced(trunkRef.current, trunks, dummy);
      updateInstanced(crownRef.current, crowns, dummy);
      for (const kind of OBSTACLE_POOL_KINDS) {
        updateInstanced(obstacleRefs.current[kind], obstacles[kind], dummy);
      }
      updateInstanced(shadowRef.current, shadows, dummy);
      for (const kind of PICKUP_KINDS) {
        if (pickupRefs.current[kind]) pickupRefs.current[kind]!.count = pickups[kind].length;
      }
    }

    // Pickups animate every frame (spin + bob) from the cached entries.
    const t = state.elapsed;
    for (const kind of PICKUP_KINDS) {
      const mesh = pickupRefs.current[kind];
      if (!mesh) continue;
      const entries = pickupEntries.current[kind];
      mesh.count = entries.length;
      entries.forEach((entry, index) => {
        dummy.position.set(entry.x, entry.y + Math.sin(t * 2.4 + entry.seed) * 0.09, entry.z);
        const spin = kind === 'coin' ? t * 3.1 + entry.seed : entry.headingY + Math.sin(t * 1.9 + entry.seed) * 0.3;
        dummy.rotation.set(0, spin, kind === 'coin' ? 0 : Math.sin(t * 2.2 + entry.seed) * 0.08);
        dummy.scale.setScalar(kind === 'coin' ? 1 : 1.15);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (entries.length) mesh.computeBoundingSphere();
    }
  });

  return (
    <group name="streamed-campus-props">
      <instancedMesh ref={groundRef} args={[geos.ground, undefined, MAX_CELLS]} frustumCulled={false}>
        <meshStandardMaterial color="#6f9166" roughness={0.97} />
      </instancedMesh>
      <instancedMesh ref={roadRef} args={[geos.road, undefined, MAX_CELLS * 2]} frustumCulled={false}>
        <meshStandardMaterial color="#72777a" roughness={0.94} />
      </instancedMesh>
      <instancedMesh ref={trunkRef} args={[geos.trunk, undefined, MAX_TREES]} frustumCulled={false}>
        <meshStandardMaterial color="#69503b" roughness={0.96} />
      </instancedMesh>
      <instancedMesh ref={crownRef} args={[geos.crown, undefined, MAX_TREES]} frustumCulled={false}>
        <meshStandardMaterial color="#4f8350" flatShading roughness={0.92} />
      </instancedMesh>
      <instancedMesh ref={shadowRef} args={[geos.shadow, undefined, MAX_SHADOW_POOL]} frustumCulled={false} renderOrder={1}>
        <meshBasicMaterial map={softShadowTex} transparent opacity={0.6} depthWrite={false} />
      </instancedMesh>
      {OBSTACLE_POOL_KINDS.map((kind) => (
        <instancedMesh
          key={kind}
          ref={(mesh: THREE.InstancedMesh | null) => { obstacleRefs.current[kind] = mesh; }}
          args={[geos.obstacles[kind], kind === 'puddle' ? puddleMat : kind === 'banner' ? bannerMat : paintedMat, MAX_OBSTACLE_POOL]}
          frustumCulled={false}
          renderOrder={kind === 'puddle' ? 2 : 0}
        />
      ))}
      {PICKUP_KINDS.map((kind) => (
        <instancedMesh
          key={kind}
          ref={(mesh: THREE.InstancedMesh | null) => { pickupRefs.current[kind] = mesh; }}
          args={[geos.pickups[kind], paintedMat, MAX_PICKUP_POOL]}
          frustumCulled={false}
        />
      ))}
    </group>
  );
}

/* ------------------------------ sky dressing ------------------------------ */

/**
 * Drifting low-poly clouds above the campus — the gradient dome alone reads
 * flat from the chase cam. One instanced mesh (15 flattened icosahedron
 * blobs = 1,200 tris), slowly orbiting the campus centre. Budget-counted
 * in scripts/check-budget.mjs `dressingTris`.
 */
const CLOUD_BLOBS: { pos: [number, number, number]; scale: [number, number, number]; rot: number }[] = [
  { pos: [-150, 70, -170], scale: [30, 7, 15], rot: 0.4 },
  { pos: [-122, 65, -158], scale: [20, 6, 12], rot: 1.1 },
  { pos: [-172, 66, -184], scale: [17, 5, 11], rot: 2.0 },
  { pos: [140, 76, -120], scale: [34, 8, 16], rot: 0.9 },
  { pos: [168, 71, -104], scale: [21, 6, 12], rot: 0.2 },
  { pos: [118, 72, -138], scale: [16, 5, 10], rot: 1.7 },
  { pos: [190, 64, 90], scale: [28, 7, 14], rot: 1.4 },
  { pos: [166, 60, 108], scale: [18, 5, 11], rot: 2.3 },
  { pos: [210, 62, 74], scale: [15, 5, 9], rot: 0.7 },
  { pos: [-190, 74, 120], scale: [32, 8, 15], rot: 2.8 },
  { pos: [-164, 69, 138], scale: [19, 6, 11], rot: 0.5 },
  { pos: [-208, 70, 102], scale: [15, 5, 10], rot: 1.9 },
  { pos: [-40, 82, -230], scale: [36, 8, 17], rot: 1.0 },
  { pos: [-12, 77, -214], scale: [22, 6, 12], rot: 2.5 },
  { pos: [60, 68, 200], scale: [27, 7, 14], rot: 0.3 },
];

function SkyDressing() {
  const groupRef = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const mat = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const eul = new THREE.Euler();
    CLOUD_BLOBS.forEach((blob, i) => {
      eul.set(0, blob.rot, 0);
      quat.setFromEuler(eul);
      mat.compose(
        new THREE.Vector3(...blob.pos),
        quat,
        new THREE.Vector3(...blob.scale)
      );
      mesh.setMatrixAt(i, mat);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, []);

  useFrame((state) => {
    const g = groupRef.current;
    if (g) g.rotation.y = state.clock.elapsedTime * 0.004;
  });

  return (
    <group ref={groupRef} position={[25, 0, 15]} name="sky-clouds">
      <instancedMesh ref={meshRef} args={[undefined, undefined, CLOUD_BLOBS.length]} frustumCulled={false}>
        <icosahedronGeometry args={[1, 1]} />
        <meshStandardMaterial
          color="#f6faff"
          emissive="#cfdde8"
          emissiveIntensity={0.38}
          roughness={1}
          flatShading
          transparent
          opacity={0.92}
          depthWrite={false}
          fog={false}
        />
      </instancedMesh>
    </group>
  );
}

/* ------------------------------ route dressing ------------------------------ */

interface CheerBase { x: number; z: number; y: number; yaw: number; seed: number; landmarkDistance: number }

function RouteDressing({
  campus,
  runtime,
  campusPathField,
  pathGraph,
  circuitSet,
  openingRoutes,
}: {
  campus: CampusData;
  runtime: React.MutableRefObject<GameRuntime>;
  campusPathField: CampusPathField;
  pathGraph: PathGraph;
  circuitSet: CircuitSet;
  openingRoutes: CircuitRoute[];
}) {
  const ribbonRef = useRef<THREE.Mesh>(null);
  const archRef = useRef<THREE.Group>(null);
  const pennantRef = useRef<THREE.InstancedMesh>(null);
  const poleRef = useRef<THREE.InstancedMesh>(null);
  const poleBannerRef = useRef<THREE.InstancedMesh>(null);
  const cheerRef = useRef<THREE.InstancedMesh>(null);
  const builtKey = useRef('');
  const cheerBase = useRef<CheerBase[]>([]);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const dashTexture = useMemo(() => makeDashTexture(), []);
  const archBannerTexture = useMemo(() => makeArchBannerTexture(), []);
  const poleBannerTex = useMemo(() => makePoleBannerTexture(), []);
  const geos = useMemo(() => {
    const poleBanner = new THREE.PlaneGeometry(0.85, 2.2);
    poleBanner.translate(0, -1.1, 0); // hang below the pole top
    return {
      arch: startArchGeometry(),
      pennant: pennantGeometry(),
      pole: buntingPoleGeometry(),
      cheer: cheerStudentGeometry(),
      bannerPlane: new THREE.PlaneGeometry(5.9, 0.72),
      poleBanner,
    };
  }, []);
  const flagColors = useMemo(() => ['#ff6b57', '#ffd34b', '#4fb8a5', '#ff8fd2', '#8b5cc7', '#6bcbef'].map((c) => new THREE.Color(c)), []);

  useEffect(() => () => {
    Object.values(geos).forEach((g) => g.dispose());
    dashTexture.dispose();
    archBannerTexture.dispose();
    poleBannerTex.dispose();
  }, [geos, dashTexture, archBannerTexture, poleBannerTex]);

  useFrame(() => {
    const state = runtime.current;
    const route = activeRoute(state, circuitSet, openingRoutes);
    if (!route) return;
    const key = route.id;
    if (builtKey.current !== key) {
      builtKey.current = key;
      const poseAt = (d: number) => getRoutePoseAtDistance(pathGraph, campusPathField, route, d, 0);

      // Glowing centre-line ribbon (the Recast corridor, player-friendly).
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      let vi = 0;
      for (let d = 0; d <= route.length; d += 5) {
        const pose = poseAt(Math.min(d, route.length));
        if (!pose) continue;
        const fx = Math.sin(pose.heading);
        const fz = -Math.cos(pose.heading);
        const rx = Math.cos(pose.heading);
        const rz = Math.sin(pose.heading);
        const y = sampleWorldHeight(campus, pose.x, pose.z) + 0.09;
        positions.push(pose.x - rx * 0.6, y, pose.z - rz * 0.6, pose.x + rx * 0.6, y, pose.z + rz * 0.6);
        uvs.push(0, d / 7, 1, d / 7);
        if (vi >= 2) {
          const a = vi - 2;
          indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
        vi += 2;
        void fx; void fz;
      }
      const ribbonGeo = new THREE.BufferGeometry();
      ribbonGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      ribbonGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      ribbonGeo.setIndex(indices);
      ribbonGeo.computeBoundingSphere();
      if (ribbonRef.current) {
        ribbonRef.current.geometry.dispose();
        ribbonRef.current.geometry = ribbonGeo;
      }

      // Start arch at distance 0.
      const startPose = poseAt(0);
      if (archRef.current && startPose) {
        archRef.current.position.set(startPose.x, sampleWorldHeight(campus, startPose.x, startPose.z), startPose.z);
        archRef.current.rotation.y = Math.atan2(Math.sin(startPose.heading), -Math.cos(startPose.heading));
      }

      // Bunting + cheer squads at every landmark past the start.
      const pennants: { x: number; y: number; z: number; yaw: number; color: THREE.Color }[] = [];
      const poles: { x: number; y: number; z: number }[] = [];
      const poleBanners: { x: number; y: number; z: number; yaw: number }[] = [];
      const cheer: CheerBase[] = [];
      let flagIndex = 0;
      for (const cue of route.landmarkCues) {
        if (cue.routeDistance < 30 || cue.routeDistance > route.length - 20) continue;
        const pose = poseAt(cue.routeDistance);
        if (!pose) continue;
        const hw = 3.3;
        const rx = Math.cos(pose.heading);
        const rz = Math.sin(pose.heading);
        const fx = Math.sin(pose.heading);
        const fz = -Math.cos(pose.heading);
        const left = { x: pose.x - rx * hw, z: pose.z - rz * hw };
        const right = { x: pose.x + rx * hw, z: pose.z + rz * hw };
        const leftTopY = sampleWorldHeight(campus, left.x, left.z) + 4.3;
        const rightTopY = sampleWorldHeight(campus, right.x, right.z) + 4.3;
        poles.push({ x: left.x, y: sampleWorldHeight(campus, left.x, left.z), z: left.z });
        poles.push({ x: right.x, y: sampleWorldHeight(campus, right.x, right.z), z: right.z });
        // REC banners hang from each pole, facing the road (signature dressing)
        poleBanners.push({
          x: left.x + rx * 0.1, y: sampleWorldHeight(campus, left.x, left.z) + 4.22, z: left.z + rz * 0.1,
          yaw: Math.atan2(rx, rz),
        });
        poleBanners.push({
          x: right.x - rx * 0.1, y: sampleWorldHeight(campus, right.x, right.z) + 4.22, z: right.z - rz * 0.1,
          yaw: Math.atan2(-rx, -rz),
        });
        const spanYaw = Math.atan2(-(right.z - left.z), right.x - left.x);
        for (let i = 0; i < 9; i += 1) {
          const t = i / 8;
          const x = left.x + (right.x - left.x) * t;
          const z = left.z + (right.z - left.z) * t;
          const y = leftTopY + (rightTopY - leftTopY) * t - Math.sin(Math.PI * t) * 0.7 - 0.15;
          pennants.push({ x, y, z, yaw: spanYaw, color: flagColors[(flagIndex++) % flagColors.length] });
        }
        for (const [side, along] of [[-1, -2.1], [1, -0.4], [-1, 1.7]] as const) {
          if (cheer.length >= 18) break;
          const x = pose.x + rx * 3.75 * side + fx * along;
          const z = pose.z + rz * 3.75 * side + fz * along;
          cheer.push({
            x, z,
            y: sampleWorldHeight(campus, x, z),
            yaw: Math.atan2(-rx * side, -rz * side),
            seed: cue.routeDistance * 0.13 + side * 2.1 + along,
            landmarkDistance: cue.routeDistance,
          });
        }
      }
      if (poleRef.current) {
        poleRef.current.count = poles.length;
        poles.forEach((p, i) => {
          dummy.position.set(p.x, p.y, p.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          poleRef.current?.setMatrixAt(i, dummy.matrix);
        });
        poleRef.current.instanceMatrix.needsUpdate = true;
        poleRef.current.computeBoundingSphere();
      }
      if (poleBannerRef.current) {
        poleBannerRef.current.count = poleBanners.length;
        poleBanners.forEach((p, i) => {
          dummy.position.set(p.x, p.y, p.z);
          dummy.rotation.set(0, p.yaw, 0);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          poleBannerRef.current?.setMatrixAt(i, dummy.matrix);
        });
        poleBannerRef.current.instanceMatrix.needsUpdate = true;
        poleBannerRef.current.computeBoundingSphere();
      }
      if (pennantRef.current) {
        pennantRef.current.count = pennants.length;
        pennants.forEach((p, i) => {
          dummy.position.set(p.x, p.y, p.z);
          dummy.rotation.set(0, p.yaw, 0);
          dummy.scale.setScalar(1.25);
          dummy.updateMatrix();
          pennantRef.current?.setMatrixAt(i, dummy.matrix);
          pennantRef.current?.setColorAt(i, p.color);
        });
        pennantRef.current.instanceMatrix.needsUpdate = true;
        if (pennantRef.current.instanceColor) pennantRef.current.instanceColor.needsUpdate = true;
        pennantRef.current.computeBoundingSphere();
      }
      cheerBase.current = cheer;
      if (cheerRef.current) cheerRef.current.count = cheer.length;
    }

    // Dash flow is locked to travel distance — speed you can read.
    dashTexture.offset.y = -((state.routeDistance / 7) % 1);

    // Cheering students bounce harder as you approach their landmark.
    const mesh = cheerRef.current;
    if (mesh) {
      cheerBase.current.forEach((base, i) => {
        const dist = Math.abs(state.routeDistance - base.landmarkDistance);
        const near = dist < 70;
        const amp = near ? 0.16 : 0.035;
        const bounce = Math.abs(Math.sin(state.elapsed * (near ? 6.5 : 2.4) + base.seed));
        dummy.position.set(base.x, base.y + bounce * amp, base.z);
        dummy.rotation.set(0, base.yaw + Math.sin(state.elapsed * 2 + base.seed) * 0.18, 0);
        dummy.scale.setScalar(0.92);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      if (cheerBase.current.length) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
      }
    }
  });

  return (
    <group name="route-dressing">
      <mesh ref={ribbonRef} frustumCulled={false} renderOrder={1}>
        <bufferGeometry />
        <meshBasicMaterial
          map={dashTexture}
          transparent
          opacity={0.85}
          depthWrite={false}
          color="#ffcf5e"
          side={THREE.DoubleSide}
        />
      </mesh>
      <group ref={archRef}>
        <mesh geometry={geos.arch}>
          <meshStandardMaterial vertexColors roughness={0.85} />
        </mesh>
        <mesh geometry={geos.bannerPlane} position={[0, 4.85, 0.22]}>
          <meshBasicMaterial map={archBannerTexture} toneMapped={false} />
        </mesh>
        <mesh geometry={geos.bannerPlane} position={[0, 4.85, -0.22]} rotation={[0, Math.PI, 0]}>
          <meshBasicMaterial map={archBannerTexture} toneMapped={false} />
        </mesh>
      </group>
      <instancedMesh ref={poleRef} args={[geos.pole, undefined, 40]} frustumCulled={false}>
        <meshStandardMaterial vertexColors roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={poleBannerRef} args={[geos.poleBanner, undefined, 16]} frustumCulled={false}>
        <meshBasicMaterial map={poleBannerTex} transparent alphaTest={0.4} side={THREE.DoubleSide} toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={pennantRef} args={[geos.pennant, undefined, 90]} frustumCulled={false}>
        <meshBasicMaterial vertexColors side={THREE.DoubleSide} />
      </instancedMesh>
      <instancedMesh ref={cheerRef} args={[geos.cheer, undefined, 40]} frustumCulled={false}>
        <meshStandardMaterial vertexColors roughness={0.9} />
      </instancedMesh>
    </group>
  );
}

/* ---------------------------------- particles --------------------------------- */

const MAX_PARTICLES = 280;
const PICKUP_FX_COLORS: Record<PickupKind, string> = {
  coin: '#ffc94d', od: '#5ec8f2', club: '#ff70c4', hackathon: '#78f1a0',
};

function GameFX({ campus, runtime, phase }: {
  campus: CampusData;
  runtime: React.MutableRefObject<GameRuntime>;
  phase: GamePhase;
}) {
  const pointsRef = useRef<THREE.Points>(null);
  const stateRef = useRef({
    vel: new Float32Array(MAX_PARTICLES * 3),
    grav: new Float32Array(MAX_PARTICLES),
    life: new Float32Array(MAX_PARTICLES),
    cursor: 0,
    lastStrideStep: -1,
    lastLandAt: -1,
    lastStumbleAt: -1,
    lastPickupAt: -1,
    lastLandmarkAt: -1,
    lastCelebrationAt: -1,
  });
  const geoData = useMemo(() => {
    const positions = new Float32Array(MAX_PARTICLES * 3).fill(-999);
    const colors = new Float32Array(MAX_PARTICLES * 3).fill(1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 5000);
    return { geo, positions, colors };
  }, []);
  const dotTexture = useMemo(() => makeDotTexture(), []);
  const tmpColor = useMemo(() => new THREE.Color(), []);

  useEffect(() => () => {
    geoData.geo.dispose();
    dotTexture.dispose();
  }, [geoData, dotTexture]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const s = stateRef.current;
    const state = runtime.current;
    const { positions, colors } = geoData;
    const fx = Math.sin(state.heading);
    const fz = -Math.cos(state.heading);
    const rx = Math.cos(state.heading);
    const rz = Math.sin(state.heading);
    const groundY = sampleWorldHeight(campus, state.positionX, state.positionZ);

    const emit = (x: number, y: number, z: number, count: number, hex: string, spread: number, up: number, life: number, grav: number) => {
      tmpColor.set(hex);
      for (let n = 0; n < count; n += 1) {
        const i = s.cursor;
        s.cursor = (s.cursor + 1) % MAX_PARTICLES;
        positions[i * 3] = x + (Math.random() - 0.5) * spread;
        positions[i * 3 + 1] = y + Math.random() * 0.15;
        positions[i * 3 + 2] = z + (Math.random() - 0.5) * spread;
        s.vel[i * 3] = (Math.random() - 0.5) * spread * 1.6;
        s.vel[i * 3 + 1] = up * (0.5 + Math.random() * 0.8);
        s.vel[i * 3 + 2] = (Math.random() - 0.5) * spread * 1.6;
        s.grav[i] = grav;
        s.life[i] = life * (0.7 + Math.random() * 0.6);
        colors[i * 3] = tmpColor.r;
        colors[i * 3 + 1] = tmpColor.g;
        colors[i * 3 + 2] = tmpColor.b;
      }
    };

    if (phase === 'playing') {
      const step = Math.floor(state.stridePhase / Math.PI);
      if (step !== s.lastStrideStep && state.jumpTimer <= 0 && state.slideTimer <= 0) {
        s.lastStrideStep = step;
        emit(
          state.positionX - fx * 0.25 + rx * (step % 2 ? 0.14 : -0.14),
          groundY + 0.06,
          state.positionZ - fz * 0.25 + rz * (step % 2 ? 0.14 : -0.14),
          2, '#dcc9a0', 0.35, 0.5, 0.42, -0.5
        );
      }
      if (state.slideTimer > 0 && Math.random() < 0.55) {
        emit(state.positionX + fx * 0.5, groundY + 0.08, state.positionZ + fz * 0.5, 1, '#cdbb96', 0.5, 0.7, 0.4, -0.8);
      }
    }

    if (state.landedAt !== s.lastLandAt && state.landedAt > 0) {
      s.lastLandAt = state.landedAt;
      if (phase === 'playing') {
        emit(state.positionX, groundY + 0.08, state.positionZ, 12, '#e6d5ab', 1.1, 0.9, 0.5, -0.7);
        if (state.slideTimer > 0) emit(state.positionX, groundY + 0.15, state.positionZ, 8, '#ffd34b', 0.9, 1.8, 0.55, -2.4);
      }
    }
    if (state.stumbleAt !== s.lastStumbleAt && state.stumbleAt > 0) {
      s.lastStumbleAt = state.stumbleAt;
      emit(state.positionX, groundY + 1.1, state.positionZ, 12, '#ff7a3c', 0.8, 1.6, 0.5, -2.6);
    }
    if (state.lastPickupAt !== s.lastPickupAt && state.lastPickupAt > 0 && state.lastPickupKind) {
      s.lastPickupAt = state.lastPickupAt;
      emit(
        state.lastPickupX, sampleWorldHeight(campus, state.lastPickupX, state.lastPickupZ) + 1.0, state.lastPickupZ,
        16, PICKUP_FX_COLORS[state.lastPickupKind], 0.7, 2.4, 0.7, -2.2
      );
    }
    if (state.landmarkPassAt !== s.lastLandmarkAt && state.landmarkPassAt > 0) {
      s.lastLandmarkAt = state.landmarkPassAt;
      const cols = ['#ffd34b', '#ff70c4', '#4fb8a5', '#6bcbef'];
      cols.forEach((c) => emit(state.positionX + fx * 2, groundY + 2.6, state.positionZ + fz * 2, 7, c, 1.6, 1.4, 1.1, -2.0));
    }
    if (state.celebrationAt !== s.lastCelebrationAt && state.celebrationAt > 0) {
      s.lastCelebrationAt = state.celebrationAt;
      const cols = ['#ffd34b', '#ff6b57', '#ff70c4', '#4fb8a5', '#6bcbef', '#f7ead0'];
      cols.forEach((c) => emit(state.positionX + fx * 3, groundY + 3, state.positionZ + fz * 3, 10, c, 3, 3.2, 1.5, -2.2));
    }

    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      if (s.life[i] <= 0) continue;
      s.life[i] -= dt;
      if (s.life[i] <= 0) {
        positions[i * 3 + 1] = -999;
        continue;
      }
      s.vel[i * 3 + 1] += s.grav[i] * dt;
      const drag = Math.max(0, 1 - 1.4 * dt);
      s.vel[i * 3] *= drag;
      s.vel[i * 3 + 2] *= drag;
      positions[i * 3] += s.vel[i * 3] * dt;
      positions[i * 3 + 1] += s.vel[i * 3 + 1] * dt;
      positions[i * 3 + 2] += s.vel[i * 3 + 2] * dt;
    }
    (geoData.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (geoData.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  });

  return (
    <points ref={pointsRef} geometry={geoData.geo} frustumCulled={false} renderOrder={5}>
      <pointsMaterial
        size={0.17}
        map={dotTexture}
        transparent
        depthWrite={false}
        vertexColors
        sizeAttenuation
        opacity={0.95}
      />
    </points>
  );
}

/* --------------------------------- camera ---------------------------------- */

function FollowCamera({
  campus,
  runtime,
  collisionField,
  phase,
}: {
  campus: CampusData;
  runtime: React.MutableRefObject<GameRuntime>;
  collisionField: WorldCollisionField;
  phase: GamePhase;
}) {
  const { camera } = useThree();
  const lookTarget = useRef(new THREE.Vector3());
  const smoothLookDir = useRef(new THREE.Vector3(0, 0, -1));
  const initialized = useRef(false);
  const candidate = useMemo(() => new THREE.Vector3(), []);
  const clearPosition = useMemo(() => new THREE.Vector3(), []);
  const playerPosition = useMemo(() => new THREE.Vector3(), []);
  const desiredLook = useMemo(() => new THREE.Vector3(), []);

  useFrame((state3, delta) => {
    const state = runtime.current;
    const dt = Math.min(delta, 0.05);
    const fx = Math.sin(state.heading);
    const fz = -Math.cos(state.heading);
    const rx = Math.cos(state.heading);
    const rz = Math.sin(state.heading);
    const y = sampleWorldHeight(campus, state.positionX, state.positionZ);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    // Smoothed look direction gives turns a gentle anticipation lead.
    smoothLookDir.current.lerp(new THREE.Vector3(fx, 0, fz), reduced ? 1 : 1 - Math.exp(-dt * 3.2)).normalize();

    if (phase === 'intro') {
      const sway = reduced ? 0 : Math.sin(state3.clock.elapsedTime * 0.35) * 0.6;
      candidate.set(
        state.positionX + fx * 4.4 + rx * (1.1 + sway),
        y + 1.75,
        state.positionZ + fz * 4.4 + rz * (1.1 + sway)
      );
      desiredLook.set(state.positionX, y + 1.15, state.positionZ);
    } else if (phase === 'countdown') {
      const total = 2.1;
      const t = THREE.MathUtils.clamp(1 - state.countdownT / total, 0, 1);
      const ease = t * t * (3 - 2 * t);
      const theta = ease * Math.PI; // sweep from front, around the side, to chase
      const radius = THREE.MathUtils.lerp(4.6, 7.4, ease);
      const height = THREE.MathUtils.lerp(1.8, 3.1, ease);
      const dirX = fx * Math.cos(theta) + rx * Math.sin(theta);
      const dirZ = fz * Math.cos(theta) + rz * Math.sin(theta);
      candidate.set(state.positionX + dirX * radius, y + height, state.positionZ + dirZ * radius);
      desiredLook.set(state.positionX + fx * 3, y + 1.2, state.positionZ + fz * 3);
    } else if (phase === 'caught') {
      candidate.set(state.positionX + fx * 3.4 + rx * 2.2, y + 1.9, state.positionZ + fz * 3.4 + rz * 2.2);
      desiredLook.set(state.positionX, y + 1.1, state.positionZ);
    } else {
      // Chase: shoulder follows the lane. Portrait phones get a wider, higher
      // framing so the road ahead dominates and the runner stays small —
      // in portrait the horizontal FOV collapses, so distance restores it.
      const portrait = state3.viewport.aspect < 0.85;
      const options = portrait
        ? [
            { back: 9.4, height: 3.7 },
            { back: 8.0, height: 4.8 },
            { back: 6.6, height: 6.0 },
          ]
        : [
            { back: 7.4, height: 3.0 },
            { back: 6.2, height: 4.1 },
            { back: 5.2, height: 5.4 },
          ];
      let foundClear = false;
      const shoulder = state.pathLanePosition * 0.55;
      for (const option of options) {
        candidate.set(
          state.positionX - fx * option.back + rx * shoulder,
          y + option.height,
          state.positionZ - fz * option.back + rz * shoulder
        );
        let pathClear = true;
        playerPosition.set(state.positionX, y + 1.4, state.positionZ);
        for (let step = 2; step <= 5; step += 1) {
          clearPosition.lerpVectors(playerPosition, candidate, step / 5);
          if (!isWorldPositionClear(clearPosition.x, clearPosition.z, collisionField, undefined, clearPosition.y)) {
            pathClear = false;
            break;
          }
        }
        if (pathClear) {
          foundClear = true;
          break;
        }
      }
      if (!foundClear) candidate.set(state.positionX - fx * 4.6, y + 7.6, state.positionZ - fz * 4.6);
      const lookAhead = portrait ? 13.5 : 11;
      desiredLook.set(
        state.positionX + smoothLookDir.current.x * lookAhead,
        y + 1.35,
        state.positionZ + smoothLookDir.current.z * lookAhead
      );
    }

    if (!initialized.current) {
      camera.position.copy(candidate);
      lookTarget.current.copy(desiredLook);
      initialized.current = true;
    }
    const posRate = phase === 'playing' ? 5.2 : 3.2;
    const posBlend = reduced ? 1 : 1 - Math.exp(-dt * posRate);
    const lookBlend = reduced ? 1 : 1 - Math.exp(-dt * 7);
    camera.position.lerp(candidate, posBlend);
    lookTarget.current.lerp(desiredLook, lookBlend);

    // Juice: landing dip + stumble shake (skipped for reduced motion).
    if (!reduced && phase === 'playing') {
      const sinceLand = state.elapsed - state.landedAt;
      if (sinceLand < 0.28) camera.position.y -= Math.sin((sinceLand / 0.28) * Math.PI) * 0.13;
      const sinceStumble = state.elapsed - state.stumbleAt;
      if (sinceStumble < 0.45) {
        const amp = Math.exp(-sinceStumble * 7) * 0.09;
        const tt = state3.clock.elapsedTime;
        camera.position.x += Math.sin(tt * 71) * amp;
        camera.position.y += Math.cos(tt * 83) * amp;
      }
    }
    camera.lookAt(lookTarget.current);

    // Speed FOV: 55 cruise -> 66 at cap, +kick on boost, dip on hit.
    const speedRatio = THREE.MathUtils.clamp((state.speed - 11.5) / 11.5, 0, 1);
    const kickT = state.elapsed - state.boostKickAt;
    const boostKick = kickT < 0.6 ? Math.sin((kickT / 0.6) * Math.PI) * 5 : 0;
    const hitDip = state.hitFlashUntil > performance.now() ? 2.2 : 0;
    const perspective = camera as THREE.PerspectiveCamera;
    const desiredFov = phase === 'playing' ? 55 + speedRatio * 11 + boostKick - hitDip : 50;
    const fovBlend = reduced ? 1 : 1 - Math.exp(-dt * 5);
    const nextFov = THREE.MathUtils.lerp(perspective.fov, desiredFov, fovBlend);
    if (Math.abs(nextFov - perspective.fov) > 0.02) {
      perspective.fov = nextFov;
      perspective.updateProjectionMatrix();
    }
  });
  return null;
}

function FrameTimeMonitor({ onLowQuality }: { onLowQuality: () => void }) {
  const slowFor = useRef(0);
  const activated = useRef(false);
  useFrame((_, delta) => {
    if (activated.current) return;
    if (delta > 0.028) slowFor.current += delta;
    else slowFor.current = Math.max(0, slowFor.current - delta * 1.5);
    if (slowFor.current >= 3) {
      activated.current = true;
      onLowQuality();
    }
  });
  return null;
}

function GameWorldComponent({
  campus,
  lighting,
  runtime,
  phase,
  profile,
  collisionField,
  campusPathField,
  pathGraph,
  circuitSet,
  openingRoutes,
}: GameWorldProps) {
  const [lowQuality, setLowQuality] = useState(false);
  const displayProfile = profile ?? { gender: 'aadhi' as const, year: 1 as const };
  const isSmallScreen = typeof window !== 'undefined' && window.innerWidth < 720;
  const dpr: [number, number] = lowQuality ? [1, 1] : isSmallScreen ? [1, 1.25] : [1, 1.75];

  return (
    <Canvas
      dpr={dpr}
      frameloop={phase === 'paused' || phase === 'caught' ? 'always' : 'always'}
      shadows={false}
      gl={{
        antialias: !isSmallScreen && !lowQuality,
        powerPreference: 'high-performance',
        toneMapping: THREE.ACESFilmicToneMapping,
        preserveDrawingBuffer: false,
      }}
      camera={{ fov: 50, near: 0.4, far: 1800, position: [0, 4, -16] }}
      onCreated={({ gl }) => {
        gl.toneMappingExposure = 1.12;
        gl.setClearColor('#a9c5ce', 1);
      }}
    >
      <FrameTimeMonitor onLowQuality={() => setLowQuality(true)} />
      <Sky lighting={lighting} shadowsEnabled={false} />
      {/* After Sky so the game fog (warm haze, nearer falloff) wins over the dome's wide fog */}
      <fog attach="fog" args={[lighting.fogColor, 85, 430]} />
      <Ground elevation={campus.elevation} areas={campus.areas} paths={campus.paths} receiveShadow={false} />
      <Paths paths={campus.paths} elevation={campus.elevation} route={null} laneGrammar />
      <Buildings
        buildings={campus.buildings}
        elevation={campus.elevation}
        selectedId={null}
        hoveredId={null}
        activeCategory="all"
        castShadow={false}
        nightFactor={0}
        onHover={() => {}}
        onSelect={noopBuilding}
      />
      <Windows buildings={campus.buildings} elevation={campus.elevation} nightFactor={0} />
      <Foliage
        foliage={campus.foliage}
        elevation={campus.elevation}
        castShadow={false}
        lowQuality={lowQuality}
        fadeRunner={runtime}
      />
      <Lamps lamps={campus.lamps} elevation={campus.elevation} nightFactor={0} lowQuality />
      <CampusProps items={campus.props} elevation={campus.elevation} castShadow={false} />
      <ProceduralWorld campus={campus} runtime={runtime} campusPathField={campusPathField} pathGraph={pathGraph} circuitSet={circuitSet} openingRoutes={openingRoutes} />
      <RouteDressing campus={campus} runtime={runtime} campusPathField={campusPathField} pathGraph={pathGraph} circuitSet={circuitSet} openingRoutes={openingRoutes} />
      <SkyDressing />
      <RunnerAvatar campus={campus} runtime={runtime} phase={phase} profile={displayProfile} lowQuality={lowQuality} />
      <RunnerAvatar campus={campus} runtime={runtime} phase={phase} profile={displayProfile} chaser lowQuality={lowQuality} />
      <GameFX campus={campus} runtime={runtime} phase={phase} />
      {!lowQuality && <PostFX effectiveQuality="medium" nightFactor={lighting.nightFactor} />}
      <FollowCamera campus={campus} runtime={runtime} collisionField={collisionField} phase={phase} />
    </Canvas>
  );
}

export const GameWorld = memo(GameWorldComponent);
