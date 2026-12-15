import { memo, useMemo, useRef, useState } from 'react';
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
import {
  CHUNK_SIZE,
  STREAM_RADIUS,
  OBSTACLE_KINDS,
  generateProceduralChunk,
  type PickupKind,
  type ProceduralChunk,
  type ObstacleKind,
} from './procedural';
import {
  getCircuitHazards,
  getCircuitPickups,
  type CircuitRoute,
  type CircuitSet,
} from './circuits';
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
const MAX_OBSTACLES_PER_CELL = 2;
const MAX_OBSTACLES = MAX_CELLS * MAX_OBSTACLES_PER_CELL;
type ObstacleVisualKind = Exclude<ObstacleKind, 'crate'>;
type ObstacleInstance = { x: number; y: number; z: number; scale?: number; color?: string; rotationY?: number };
const OBSTACLE_VISUAL_KINDS: ObstacleVisualKind[] = OBSTACLE_KINDS.filter(
  (kind): kind is ObstacleVisualKind => kind !== 'crate'
);
const PICKUP_COLORS: Record<PickupKind, string> = {
  coin: '#ffc94d',
  od: '#72e4ff',
  club: '#ff70c4',
  hackathon: '#78f1a0',
};

const noopBuilding = () => {};

function makeBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = '#f5ead3';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#c85a38';
    context.fillRect(0, 0, 22, canvas.height);
    context.fillRect(canvas.width - 22, 0, 22, canvas.height);
    context.fillStyle = '#4e256c';
    context.font = '800 48px Georgia, serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText('EXAM WEEK', canvas.width / 2, 52);
    context.fillStyle = '#615647';
    context.font = '700 18px Arial, sans-serif';
    context.fillText('REC CAMPUS', canvas.width / 2, 96);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function updateInstanced(
  mesh: THREE.InstancedMesh | null,
  entries: { x: number; y: number; z: number; scale?: number; rotationY?: number }[],
  dummy: THREE.Object3D
) {
  if (!mesh) return;
  mesh.count = entries.length;
  entries.forEach((entry, index) => {
    const scale = entry.scale ?? 1;
    dummy.position.set(entry.x, entry.y, entry.z);
    dummy.rotation.set(0, entry.rotationY ?? 0, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
}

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
    barrier: null,
    bench: null,
    banner: null,
    crowd: null,
    cart: null,
    puddle: null,
    cone: null,
  });
  const pickupRef = useRef<THREE.InstancedMesh>(null);
  const dirtyKey = useRef('');
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const bounds = useMemo(() => getElevationBounds(campus.elevation), [campus.elevation]);
  const bannerTexture = useMemo(() => makeBannerTexture(), []);
  const geos = useMemo(() => {
    const trunk = new THREE.CylinderGeometry(0.17, 0.32, 3.2, 5);
    trunk.translate(0, 1.6, 0);
    const crown = new THREE.ConeGeometry(1.9, 6.2, 5);
    crown.translate(0, 5.3, 0);
    const road = new THREE.PlaneGeometry(CHUNK_SIZE, 6);
    const ground = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE);
    ground.rotateX(-Math.PI / 2);
    const barrier = new THREE.BoxGeometry(0.34, 0.72, 1.58);
    const bench = new THREE.BoxGeometry(1.72, 0.72, 0.76);
    const banner = new THREE.BoxGeometry(0.18, 2.35, 2.42);
    const crowd = new THREE.CapsuleGeometry(0.34, 0.56, 3, 5);
    crowd.translate(0, 0.62, 0);
    const cart = new THREE.BoxGeometry(1.18, 0.9, 0.84);
    const puddle = new THREE.CircleGeometry(1.25, 10);
    puddle.rotateX(-Math.PI / 2);
    const cone = new THREE.ConeGeometry(0.38, 0.9, 6);
    const pickup = new THREE.TorusGeometry(0.38, 0.1, 5, 10);
    pickup.rotateX(Math.PI / 2);
    return { trunk, crown, road, ground, barrier, bench, banner, crowd, cart, puddle, cone, pickup };
  }, []);
  const obstacleY: Record<ObstacleKind, number> = {
    barrier: 0.38,
    bench: 0.37,
    banner: 1.18,
    crowd: 0.64,
    cart: 0.46,
    puddle: 0.025,
    cone: 0.46,
    crate: 0.21,
  };

  useFrame(() => {
    const state = runtime.current;
    const centerX = Math.floor(state.positionX / CHUNK_SIZE);
    const centerZ = Math.floor(state.positionZ / CHUNK_SIZE);
    const route = state.circuitsCompleted === 0
      ? openingRoutes[state.circuitIndex]
      : circuitSet.circuits[state.circuitIndex];
    if (!route) return;
    const positionBucketX = Math.floor(state.positionX / 6);
    const positionBucketZ = Math.floor(state.positionZ / 6);
    const headingBucket = Math.floor((state.heading + Math.PI) / 0.16);
    const distanceBucket = Math.floor(state.routeDistance / 6);
    const key = `${centerX}:${centerZ}:${route.id}:${state.circuitsCompleted}:${state.runSeed}:${positionBucketX}:${positionBucketZ}:${headingBucket}:${distanceBucket}:${state.collectedPickups.size}:${state.skippedHazards.size}`;
    if (dirtyKey.current === key) return;
    dirtyKey.current = key;

    const grounds: { x: number; y: number; z: number }[] = [];
    const roads: { x: number; y: number; z: number; rotationY: number }[] = [];
    const trunks: { x: number; y: number; z: number; scale: number }[] = [];
    const crowns: { x: number; y: number; z: number; scale: number }[] = [];
    const obstacles: Record<ObstacleVisualKind, ObstacleInstance[]> = {
      barrier: [], bench: [], banner: [], crowd: [], cart: [], puddle: [], cone: [],
    };
    const pickups: { x: number; y: number; z: number; kind: PickupKind }[] = [];

    for (let dx = -STREAM_RADIUS; dx <= STREAM_RADIUS; dx += 1) {
      for (let dz = -STREAM_RADIUS; dz <= STREAM_RADIUS; dz += 1) {
        const cx = centerX + dx;
        const cz = centerZ + dz;
        const originX = cx * CHUNK_SIZE;
        const originZ = cz * CHUNK_SIZE;
        const chunk: ProceduralChunk = generateProceduralChunk(state.runSeed, cx, cz);
        const isOutside =
          originX < bounds.minX || originX + CHUNK_SIZE > bounds.minX + bounds.width ||
          originZ < bounds.minZ || originZ + CHUNK_SIZE > bounds.minZ + bounds.depth;

        if (isOutside) {
          const centerWorldX = originX + CHUNK_SIZE / 2;
          const centerWorldZ = originZ + CHUNK_SIZE / 2;
          grounds.push({
            x: centerWorldX,
            y: sampleWorldHeight(campus, centerWorldX, centerWorldZ) - 0.11,
            z: centerWorldZ,
          });
          roads.push({
            x: centerWorldX,
            y: sampleWorldHeight(campus, centerWorldX, originZ) + 0.12,
            z: originZ,
            rotationY: 0,
          });
          roads.push({
            x: originX,
            y: sampleWorldHeight(campus, originX, centerWorldZ) + 0.12,
            z: centerWorldZ,
            rotationY: Math.PI / 2,
          });
          chunk.trees.forEach((tree) => {
            const y = sampleWorldHeight(campus, tree.x, tree.z);
            trunks.push({ x: tree.x, y, z: tree.z, scale: tree.scale });
            crowns.push({ x: tree.x, y, z: tree.z, scale: tree.scale });
          });
        }

      }
    }

    const routeInstance = state.circuitsCompleted;
    for (const obstacle of getCircuitHazards(state.runSeed, route, pathGraph, campusPathField, routeInstance)) {
      if (state.skippedHazards.has(obstacle.id)) continue;
      const rx = obstacle.x - state.positionX;
      const rz = obstacle.z - state.positionZ;
      const forward = rx * Math.sin(state.heading) - rz * Math.cos(state.heading);
      const lateral = Math.abs(rx * Math.cos(state.heading) + rz * Math.sin(state.heading));
      if (forward < -10 || forward > 126 || lateral > 19) continue;
      const visualKind: ObstacleVisualKind = obstacle.kind === 'crate' ? 'bench' : obstacle.kind;
      const roadYaw = Math.PI - obstacle.heading;
      obstacles[visualKind].push({
        x: obstacle.x,
        y: sampleWorldHeight(campus, obstacle.x, obstacle.z) + obstacleY[obstacle.kind],
        z: obstacle.z,
        scale: obstacle.kind === 'crate' ? 0.58 : 1,
        rotationY: obstacle.kind === 'bench' || obstacle.kind === 'cart' ? roadYaw : roadYaw + Math.PI / 2,
        color: visualKind === 'bench' ? (obstacle.kind === 'crate' ? '#c78a4b' : '#a86838') : undefined,
      });
    }
    for (const pickup of getCircuitPickups(state.runSeed, route, pathGraph, campusPathField, routeInstance)) {
      const rx = pickup.x - state.positionX;
      const rz = pickup.z - state.positionZ;
      const forward = rx * Math.sin(state.heading) - rz * Math.cos(state.heading);
      const lateral = Math.abs(rx * Math.cos(state.heading) + rz * Math.sin(state.heading));
      if (forward < -10 || forward > 126 || lateral > 19 || state.collectedPickups.has(pickup.id)) continue;
      pickups.push({
        x: pickup.x,
        y: sampleWorldHeight(campus, pickup.x, pickup.z) + 0.92,
        z: pickup.z,
        kind: pickup.kind,
      });
    }

    updateInstanced(groundRef.current, grounds, dummy);
    if (roadRef.current) {
      const roadEntries = roads.map((entry) => ({ ...entry, scale: 1 }));
      roadRef.current.count = roadEntries.length;
      roadEntries.forEach((entry, index) => {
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

    for (const kind of OBSTACLE_VISUAL_KINDS) {
      const mesh = obstacleRefs.current[kind];
      if (!mesh) continue;
      const items = obstacles[kind];
      mesh.count = items.length;
      items.forEach((entry, index) => {
        dummy.position.set(entry.x, entry.y, entry.z);
        dummy.rotation.set(0, entry.rotationY ?? 0, 0);
        dummy.scale.setScalar(entry.scale ?? 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
        if (entry.color) mesh.setColorAt(index, new THREE.Color(entry.color));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    }

    if (pickupRef.current) {
      pickupRef.current.count = pickups.length;
      pickups.forEach((entry, index) => {
        dummy.position.set(entry.x, entry.y + Math.sin(state.elapsed * 2 + index) * 0.08, entry.z);
        dummy.rotation.set(Math.PI / 2, state.elapsed * 0.65 + index, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        pickupRef.current?.setMatrixAt(index, dummy.matrix);
        pickupRef.current?.setColorAt(index, new THREE.Color(PICKUP_COLORS[entry.kind]));
      });
      pickupRef.current.instanceMatrix.needsUpdate = true;
      if (pickupRef.current.instanceColor) pickupRef.current.instanceColor.needsUpdate = true;
      pickupRef.current.computeBoundingSphere();
    }
  });

  return (
    <group name="infinite-procedural-chunks">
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
      <instancedMesh ref={(mesh) => { obstacleRefs.current.barrier = mesh; }} args={[geos.barrier, undefined, MAX_OBSTACLES]} frustumCulled={false}>
        <meshStandardMaterial color="#d04737" roughness={0.86} />
      </instancedMesh>
      <instancedMesh ref={(mesh) => { obstacleRefs.current.bench = mesh; }} args={[geos.bench, undefined, MAX_OBSTACLES]} frustumCulled={false}>
        <meshStandardMaterial color="#ffffff" roughness={0.88} />
      </instancedMesh>
      <instancedMesh ref={(mesh) => { obstacleRefs.current.banner = mesh; }} args={[geos.banner, undefined, MAX_OBSTACLES]} frustumCulled={false}>
        <meshBasicMaterial map={bannerTexture} side={THREE.DoubleSide} />
      </instancedMesh>
      <instancedMesh ref={(mesh) => { obstacleRefs.current.crowd = mesh; }} args={[geos.crowd, undefined, MAX_OBSTACLES]} frustumCulled={false}>
        <meshStandardMaterial color="#6c4b80" roughness={0.91} />
      </instancedMesh>
      <instancedMesh ref={(mesh) => { obstacleRefs.current.cart = mesh; }} args={[geos.cart, undefined, MAX_OBSTACLES]} frustumCulled={false}>
        <meshStandardMaterial color="#73685a" roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={(mesh) => { obstacleRefs.current.puddle = mesh; }} args={[geos.puddle, undefined, MAX_OBSTACLES]} frustumCulled={false}>
        <meshStandardMaterial color="#63a5b6" transparent opacity={0.82} roughness={0.28} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={(mesh) => { obstacleRefs.current.cone = mesh; }} args={[geos.cone, undefined, MAX_OBSTACLES]} frustumCulled={false}>
        <meshStandardMaterial color="#ec743c" roughness={0.88} />
      </instancedMesh>
      <instancedMesh ref={pickupRef} args={[geos.pickup, undefined, MAX_CELLS]} frustumCulled={false}>
        <meshStandardMaterial color="#ffffff" vertexColors metalness={0.04} roughness={0.34} emissive="#000000" emissiveIntensity={0} />
      </instancedMesh>
    </group>
  );
}

function FollowCamera({
  campus,
  runtime,
  collisionField,
}: {
  campus: CampusData;
  runtime: React.MutableRefObject<GameRuntime>;
  collisionField: WorldCollisionField;
}) {
  const { camera } = useThree();
  const lookTarget = useRef(new THREE.Vector3());
  const initialized = useRef(false);
  const clearPosition = useMemo(() => new THREE.Vector3(), []);
  const candidate = useMemo(() => new THREE.Vector3(), []);
  const playerPosition = useMemo(() => new THREE.Vector3(), []);
  const previousLanePosition = useRef(0);
  const laneRoll = useRef(0);
  const lookQuaternion = useMemo(() => new THREE.Quaternion(), []);
  const rollQuaternion = useMemo(() => new THREE.Quaternion(), []);
  const localForward = useMemo(() => new THREE.Vector3(0, 0, 1), []);

  useFrame((_, delta) => {
    const state = runtime.current;
    const fx = Math.sin(state.heading);
    const fz = -Math.cos(state.heading);
    const y = sampleWorldHeight(campus, state.positionX, state.positionZ);
    const desiredLook = new THREE.Vector3(
      state.positionX + fx * 12,
      y + 1.15,
      state.positionZ + fz * 12
    );
    const baseBack = 9;
    const cameraOptions = [
      { back: baseBack, height: 4.2 },
      { back: 8, height: 5.3 },
      { back: 6.8, height: 6.4 },
    ];
    let foundClear = false;
    for (const option of cameraOptions) {
      candidate.set(
        state.positionX - fx * option.back,
        y + option.height,
        state.positionZ - fz * option.back
      );
      let pathClear = true;
      playerPosition.set(state.positionX, y + 1.5, state.positionZ);
      for (let step = 2; step <= 5; step += 1) {
        const amount = step / 5;
        clearPosition.lerpVectors(playerPosition, candidate, amount);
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
    if (!foundClear) {
      candidate.set(state.positionX - fx * 4.8, y + 8.6, state.positionZ - fz * 4.8);
    }
    if (!initialized.current) {
      camera.position.copy(candidate);
      lookTarget.current.copy(desiredLook);
      initialized.current = true;
    }
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const positionBlend = reducedMotion ? 1 : 1 - Math.exp(-Math.min(delta, 0.05) * 4.7);
    const lookBlend = reducedMotion ? 1 : 1 - Math.exp(-Math.min(delta, 0.05) * 6.5);
    camera.position.lerp(candidate, positionBlend);
    lookTarget.current.lerp(desiredLook, lookBlend);
    camera.lookAt(lookTarget.current);
    // Preserve the exact look-at orientation, then apply roll around the
    // camera's local forward axis. Overwriting Euler.z corrupts the view yaw.
    lookQuaternion.copy(camera.quaternion);

    // Speed FOV kick (48° cruising → 56° at cap) with a small collision dip.
    const speedRatio = THREE.MathUtils.clamp((state.speed - 11.5) / (23 - 11.5), 0, 1);
    const hitDip = state.hitFlashUntil > performance.now() ? 1.5 : 0;
    const perspective = camera as THREE.PerspectiveCamera;
    const desiredFov = 48 + speedRatio * 8 - hitDip;
    const fovBlend = reducedMotion ? 1 : 1 - Math.exp(-Math.min(delta, 0.05) * 5.5);
    const nextFov = THREE.MathUtils.lerp(perspective.fov, desiredFov, fovBlend);
    if (Math.abs(nextFov - perspective.fov) > 0.015) {
      perspective.fov = nextFov;
      perspective.updateProjectionMatrix();
    }

    // A quick, capped camera roll echoes the player's lane transition; it
    // settles back to zero rather than holding a tilt while occupying a lane.
    const safeDt = Math.max(0.001, Math.min(delta, 0.05));
    const laneVelocity = (state.pathLanePosition - previousLanePosition.current) / safeDt;
    previousLanePosition.current = state.pathLanePosition;
    const targetRoll = THREE.MathUtils.clamp(-laneVelocity * 0.008, -0.035, 0.035);
    laneRoll.current = THREE.MathUtils.damp(laneRoll.current, targetRoll, 9, safeDt);
    rollQuaternion.setFromAxisAngle(localForward, laneRoll.current);
    camera.quaternion.copy(lookQuaternion).multiply(rollQuaternion);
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
  const displayProfile = profile ?? { gender: 'nonbinary' as const, year: 1 as const };
  const isSmallScreen = typeof window !== 'undefined' && window.innerWidth < 720;
  const dpr: [number, number] = lowQuality ? [1, 1] : isSmallScreen ? [1, 1] : [1, 1.5];

  return (
    <Canvas
      dpr={dpr}
      frameloop={phase === 'playing' || phase === 'intro' ? 'always' : 'demand'}
      shadows={false}
      gl={{
        antialias: !isSmallScreen && !lowQuality,
        powerPreference: 'high-performance',
        toneMapping: THREE.ACESFilmicToneMapping,
        preserveDrawingBuffer: false,
      }}
      camera={{ fov: 48, near: 0.4, far: 1800, position: [0, 8, -16] }}
      onCreated={({ gl }) => {
        gl.toneMappingExposure = 1.08;
        gl.setClearColor('#a9c5ce', 1);
      }}
    >
      <FrameTimeMonitor onLowQuality={() => setLowQuality(true)} />
      <Sky lighting={lighting} shadowsEnabled={false} />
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
      <RunnerAvatar campus={campus} runtime={runtime} phase={phase} profile={displayProfile} lowQuality={lowQuality} />
      <RunnerAvatar campus={campus} runtime={runtime} phase={phase} profile={displayProfile} chaser lowQuality={lowQuality} />
      {!lowQuality && <PostFX effectiveQuality="medium" nightFactor={lighting.nightFactor} />}
      <FollowCamera campus={campus} runtime={runtime} collisionField={collisionField} />
    </Canvas>
  );
}

export const GameWorld = memo(GameWorldComponent);
