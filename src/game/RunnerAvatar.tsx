import { Component, Suspense, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import * as THREE from 'three';
import type { CampusData } from '../types';
import { sampleWorldHeight } from './world';
import { JUMP_DURATION, YEAR_TAGS, type GamePhase, type GameRuntime, type RunnerProfile } from './types';

interface RunnerAvatarProps {
  campus: CampusData;
  runtime: React.MutableRefObject<GameRuntime>;
  phase: GamePhase;
  profile: RunnerProfile;
  chaser?: boolean;
  lowQuality?: boolean;
}

const SKIN = '#94684f';
const HAIR = '#34261f';
const MODEL_URLS: Record<RunnerProfile['gender'], string> = {
  woman: `${import.meta.env.BASE_URL}characters/student-f.glb`,
  man: `${import.meta.env.BASE_URL}characters/student-m.glb`,
  nonbinary: `${import.meta.env.BASE_URL}characters/student-m.glb`,
};

function chaseGapForCare(careMeter: number): number {
  const care = THREE.MathUtils.clamp(careMeter, 0, 100);
  return care >= 40
    ? THREE.MathUtils.lerp(4.8, 5.8, (care - 40) / 60)
    : THREE.MathUtils.lerp(2.6, 4.8, care / 40);
}

/** Primitive articulated avatar is retained as both the loading and low-tier fallback. */
function PrimitiveRunnerAvatar({ campus, runtime, phase, profile, chaser = false }: RunnerAvatarProps) {
  const rootRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const leftShinRef = useRef<THREE.Group>(null);
  const rightShinRef = useRef<THREE.Group>(null);
  const leftFootRef = useRef<THREE.Group>(null);
  const rightFootRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftForearmRef = useRef<THREE.Group>(null);
  const rightForearmRef = useRef<THREE.Group>(null);
  const torsoRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const elapsedRef = useRef(0);

  useFrame((_, delta) => {
    const root = rootRef.current;
    if (!root) return;
    const dt = Math.min(delta, 0.05);
    elapsedRef.current += dt;
    const state = runtime.current;
    const fx = Math.sin(state.heading);
    const fz = -Math.cos(state.heading);
    const care = THREE.MathUtils.clamp(state.careMeter, 0, 100);
    const chaseGap = chaseGapForCare(care);
    const x = state.positionX - (chaser ? fx * chaseGap : 0);
    const z = state.positionZ - (chaser ? fz * chaseGap : 0);
    const jumpProgress = state.jumpTimer > 0 ? 1 - state.jumpTimer / JUMP_DURATION : 0;
    const jumpY = !chaser && state.jumpTimer > 0 ? Math.sin(jumpProgress * Math.PI) * 1.8 : 0;
    const running = phase !== 'paused' && phase !== 'caught';
    const cadence = phase === 'playing' ? 5.4 + state.speed * 0.31 : 7.2;
    const cycle = (elapsedRef.current * cadence / (Math.PI * 2)) % 1;
    const strideScale = running ? THREE.MathUtils.clamp(0.72 + state.speed * 0.018, 0.78, 1.12) : 0;
    const slide = !chaser && state.slideTimer > 0 ? 1 : 0;
    const groundY = sampleWorldHeight(campus, x, z);
    const chaserScale = 0.44 + ((100 - care) / 100) * 0.1;
    const lowering = slide * 0.52;
    const laneLean = chaser ? 0 : THREE.MathUtils.clamp(-state.pathLanePosition * 0.09, -0.09, 0.09);

    const legPose = (offset: number) => {
      const p = (cycle + offset) % 1;
      const stance = 0.59;
      if (p < stance) {
        const t = p / stance;
        return { hip: (-0.2 + 0.4 * t) * strideScale, knee: 0.035 + Math.sin(t * Math.PI) * 0.1, foot: -0.035 };
      }
      const t = (p - stance) / (1 - stance);
      return {
        hip: (0.2 - 0.4 * Math.sin(t * Math.PI / 2)) * strideScale,
        knee: (0.12 + Math.sin(t * Math.PI) * 0.76) * strideScale,
        foot: Math.sin(t * Math.PI) * 0.28 - 0.04,
      };
    };
    const left = legPose(0);
    const right = legPose(0.48);
    const bob = running ? Math.abs(Math.sin(cycle * Math.PI * 2)) * 0.045 : 0;

    root.position.set(x, groundY + jumpY + bob, z);
    root.rotation.y = Math.atan2(fx, fz);
    root.rotation.z = laneLean;
    root.scale.setScalar(chaser ? chaserScale : 1);

    if (leftLegRef.current) leftLegRef.current.rotation.x = left.hip * (1 - slide * 0.72) + slide * 0.18;
    if (rightLegRef.current) rightLegRef.current.rotation.x = right.hip * (1 - slide * 0.72) + slide * 0.18;
    if (leftShinRef.current) leftShinRef.current.rotation.x = left.knee - slide * 0.12;
    if (rightShinRef.current) rightShinRef.current.rotation.x = right.knee - slide * 0.12;
    if (leftFootRef.current) leftFootRef.current.rotation.x = left.foot + jumpY * 0.08;
    if (rightFootRef.current) rightFootRef.current.rotation.x = right.foot + jumpY * 0.08;
    if (leftArmRef.current) {
      leftArmRef.current.rotation.x = -left.hip * 0.82 + slide * 0.3;
      leftArmRef.current.rotation.z = -0.07 + laneLean * 0.25;
      leftArmRef.current.position.y = 1.55 - lowering * 0.5;
    }
    if (rightArmRef.current) {
      rightArmRef.current.rotation.x = -right.hip * 0.82 + slide * 0.3;
      rightArmRef.current.rotation.z = 0.07 + laneLean * 0.25;
      rightArmRef.current.position.y = 1.55 - lowering * 0.5;
    }
    if (leftForearmRef.current) leftForearmRef.current.rotation.x = -0.3 - left.knee * 0.22;
    if (rightForearmRef.current) rightForearmRef.current.rotation.x = -0.3 - right.knee * 0.22;
    if (torsoRef.current) {
      torsoRef.current.position.y = 1.32 - lowering;
      torsoRef.current.rotation.x = 0.13 + (running ? Math.sin(cycle * Math.PI * 4) * 0.018 : 0) + slide * 0.3;
      torsoRef.current.rotation.z = (!chaser && slide ? 0.08 : 0) - laneLean * 0.45;
    }
    if (headRef.current) {
      headRef.current.position.y = 1.99 - lowering * 0.88 + bob * 0.3;
      headRef.current.rotation.x = slide * 0.14;
      headRef.current.rotation.z = -laneLean * 0.3;
    }
  });

  const tag = chaser ? { hex: '#f4bc3f', ink: '#382052' } : YEAR_TAGS[profile.year];
  const shirt = chaser ? '#5e3976' : '#eee9dd';
  const trousers = chaser ? '#252032' : '#28443b';
  const runnerShoe = chaser ? '#111317' : '#c84c38';
  const legRadius = chaser ? 0.13 : 0.105;
  const armRadius = chaser ? 0.11 : 0.082;

  return (
    <group ref={rootRef} name={chaser ? 'student-care-chaser' : 'student-runner'}>
      {!chaser && (
        <mesh position={[0, 1.21, -0.225]} castShadow={false}>
          <capsuleGeometry args={[0.135, 0.29, 3, 7]} />
          <meshStandardMaterial color="#8b4b3e" roughness={0.9} />
        </mesh>
      )}
      <mesh position={[0, 0.92, 0]} scale={[chaser ? 1.18 : 1, 0.68, 0.82]} castShadow={false}>
        <sphereGeometry args={[chaser ? 0.3 : 0.245, 8, 6]} />
        <meshStandardMaterial color={trousers} roughness={0.9} />
      </mesh>
      <group ref={torsoRef} position={[0, 1.32, 0]}>
        <mesh castShadow={false}>
          <capsuleGeometry args={[chaser ? 0.3 : 0.235, chaser ? 0.52 : 0.56, 4, 8]} />
          <meshStandardMaterial color={shirt} roughness={0.83} />
        </mesh>
        <mesh position={[0, -0.31, 0.015]} castShadow={false}>
          <capsuleGeometry args={[chaser ? 0.31 : 0.245, 0.12, 2, 7]} />
          <meshStandardMaterial color={trousers} roughness={0.9} />
        </mesh>
        {chaser ? (
          <>
            <mesh position={[0, -0.35, 0.01]} castShadow={false}>
              <boxGeometry args={[0.62, 0.07, 0.32]} />
              <meshStandardMaterial color="#101216" roughness={0.74} />
            </mesh>
            <mesh position={[0.18, 0.1, 0.267]} rotation={[0, 0, -0.12]} castShadow={false}>
              <boxGeometry args={[0.18, 0.22, 0.026]} />
              <meshStandardMaterial color={tag.hex} roughness={0.55} />
            </mesh>
            <mesh position={[0.18, 0.16, 0.284]} castShadow={false}>
              <boxGeometry args={[0.1, 0.025, 0.012]} />
              <meshStandardMaterial color={tag.ink} roughness={0.5} />
            </mesh>
          </>
        ) : (
          <>
            <mesh position={[0.15, 0.1, 0.205]} rotation={[0, 0, -0.12]} castShadow={false}>
              <boxGeometry args={[0.16, 0.22, 0.026]} />
              <meshStandardMaterial color={tag.hex} roughness={0.55} />
            </mesh>
            <mesh position={[0.15, 0.16, 0.222]} castShadow={false}>
              <boxGeometry args={[0.075, 0.02, 0.01]} />
              <meshStandardMaterial color={tag.ink} roughness={0.5} />
            </mesh>
            <mesh position={[-0.045, 0.02, 0.232]} rotation={[0, 0, -0.1]} castShadow={false}>
              <boxGeometry args={[0.045, 0.43, 0.014]} />
              <meshStandardMaterial color="#d7cbb6" roughness={0.8} />
            </mesh>
          </>
        )}
      </group>
      <mesh position={[0, 1.78, 0]} castShadow={false}>
        <capsuleGeometry args={[chaser ? 0.1 : 0.085, 0.12, 2, 6]} />
        <meshStandardMaterial color={SKIN} roughness={0.9} />
      </mesh>
      <group ref={headRef} position={[0, 1.99, 0]}>
        <mesh castShadow={false}>
          <sphereGeometry args={[chaser ? 0.245 : 0.215, 10, 8]} />
          <meshStandardMaterial color={SKIN} roughness={0.88} />
        </mesh>
        <mesh position={[0, 0.11, -0.015]} castShadow={false}>
          <sphereGeometry args={[chaser ? 0.255 : 0.22, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
          <meshStandardMaterial color={HAIR} roughness={0.96} />
        </mesh>
        {!chaser && profile.gender === 'woman' && (
          <mesh position={[0.15, -0.04, -0.12]} castShadow={false}>
            <capsuleGeometry args={[0.065, 0.24, 2, 6]} />
            <meshStandardMaterial color={HAIR} roughness={0.96} />
          </mesh>
        )}
        {!chaser && profile.gender === 'nonbinary' && (
          <mesh position={[0, -0.05, -0.15]} castShadow={false}>
            <capsuleGeometry args={[0.07, 0.18, 2, 6]} />
            <meshStandardMaterial color={HAIR} roughness={0.96} />
          </mesh>
        )}
        <mesh position={[-0.07, -0.01, 0.185]} castShadow={false}>
          <sphereGeometry args={[0.015, 5, 4]} />
          <meshBasicMaterial color="#251b19" />
        </mesh>
        <mesh position={[0.07, -0.01, 0.185]} castShadow={false}>
          <sphereGeometry args={[0.015, 5, 4]} />
          <meshBasicMaterial color="#251b19" />
        </mesh>
      </group>
      <group ref={leftArmRef} position={[-0.34, 1.55, 0]}>
        <mesh position={[0, -0.18, 0]} castShadow={false}>
          <capsuleGeometry args={[armRadius, 0.31, 3, 7]} />
          <meshStandardMaterial color={shirt} roughness={0.86} />
        </mesh>
        <group ref={leftForearmRef} position={[0, -0.34, 0]}>
          <mesh position={[0, -0.15, 0.015]} castShadow={false}>
            <capsuleGeometry args={[chaser ? 0.09 : 0.07, 0.22, 3, 7]} />
            <meshStandardMaterial color={shirt} roughness={0.87} />
          </mesh>
          <mesh position={[0, -0.32, 0.025]} castShadow={false}>
            <sphereGeometry args={[0.078, 7, 5]} />
            <meshStandardMaterial color={SKIN} roughness={0.9} />
          </mesh>
        </group>
      </group>
      <group ref={rightArmRef} position={[0.34, 1.55, 0]}>
        <mesh position={[0, -0.18, 0]} castShadow={false}>
          <capsuleGeometry args={[armRadius, 0.31, 3, 7]} />
          <meshStandardMaterial color={shirt} roughness={0.86} />
        </mesh>
        <group ref={rightForearmRef} position={[0, -0.34, 0]}>
          <mesh position={[0, -0.15, 0.015]} castShadow={false}>
            <capsuleGeometry args={[chaser ? 0.09 : 0.07, 0.22, 3, 7]} />
            <meshStandardMaterial color={shirt} roughness={0.87} />
          </mesh>
          <mesh position={[0, -0.32, 0.025]}>
            <sphereGeometry args={[0.078, 7, 5]} />
            <meshStandardMaterial color={SKIN} roughness={0.9} />
          </mesh>
        </group>
      </group>
      <group ref={leftLegRef} position={[chaser ? -0.18 : -0.145, 0.94, 0]}>
        <mesh position={[0, -0.22, 0]} castShadow={false}>
          <capsuleGeometry args={[legRadius, 0.32, 3, 7]} />
          <meshStandardMaterial color={trousers} roughness={0.9} />
        </mesh>
        <group ref={leftShinRef} position={[0, -0.44, 0]}>
          <mesh position={[0, -0.18, 0]} castShadow={false}>
            <capsuleGeometry args={[chaser ? 0.095 : 0.078, 0.27, 3, 7]} />
            <meshStandardMaterial color={trousers} roughness={0.91} />
          </mesh>
          <group ref={leftFootRef} position={[0, -0.37, 0]}>
            <mesh position={[0, -0.035, 0.085]} rotation={[Math.PI / 2, 0, 0]} castShadow={false}>
              <capsuleGeometry args={[0.082, chaser ? 0.23 : 0.2, 2, 7]} />
              <meshStandardMaterial color={runnerShoe} roughness={0.82} />
            </mesh>
            <mesh position={[0, -0.08, 0.09]} rotation={[Math.PI / 2, 0, 0]} castShadow={false}>
              <capsuleGeometry args={[0.035, chaser ? 0.22 : 0.2, 2, 6]} />
              <meshStandardMaterial color="#f0dfbd" roughness={0.75} />
            </mesh>
          </group>
        </group>
      </group>
      <group ref={rightLegRef} position={[chaser ? 0.18 : 0.145, 0.94, 0]}>
        <mesh position={[0, -0.22, 0]} castShadow={false}>
          <capsuleGeometry args={[legRadius, 0.32, 3, 7]} />
          <meshStandardMaterial color={trousers} roughness={0.9} />
        </mesh>
        <group ref={rightShinRef} position={[0, -0.44, 0]}>
          <mesh position={[0, -0.18, 0]} castShadow={false}>
            <capsuleGeometry args={[chaser ? 0.095 : 0.078, 0.27, 3, 7]} />
            <meshStandardMaterial color={trousers} roughness={0.91} />
          </mesh>
          <group ref={rightFootRef} position={[0, -0.37, 0]}>
            <mesh position={[0, -0.035, 0.085]} rotation={[Math.PI / 2, 0, 0]} castShadow={false}>
              <capsuleGeometry args={[0.082, chaser ? 0.23 : 0.2, 2, 7]} />
              <meshStandardMaterial color={runnerShoe} roughness={0.82} />
            </mesh>
            <mesh position={[0, -0.08, 0.09]} rotation={[Math.PI / 2, 0, 0]} castShadow={false}>
              <capsuleGeometry args={[0.035, chaser ? 0.22 : 0.2, 2, 6]} />
              <meshStandardMaterial color="#f0dfbd" roughness={0.75} />
            </mesh>
          </group>
        </group>
      </group>
    </group>
  );
}

function makeTagTexture(tag: { hex: string; ink: string }, label: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = tag.hex;
    ctx.fillRect(0, 0, 128, 160);
    ctx.strokeStyle = '#fff8e8';
    ctx.lineWidth = 8;
    ctx.strokeRect(5, 5, 118, 150);
    ctx.fillStyle = tag.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 25px Arial, sans-serif';
    ctx.fillText('REC', 64, 57);
    ctx.font = '900 37px Arial, sans-serif';
    ctx.fillText(label, 64, 110);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function RiggedRunnerAvatar({ campus, runtime, profile, chaser = false, modelUrl }: RunnerAvatarProps & { modelUrl: string }) {
  const { scene, animations } = useGLTF(modelUrl);
  const rig = useMemo(() => skeletonClone(scene), [scene]);
  const rootRef = useRef<THREE.Object3D>(null);
  const mixer = useMemo(() => new THREE.AnimationMixer(rig), [rig]);
  const actions = useMemo(() => {
    const result: Record<string, THREE.AnimationAction> = {};
    animations.forEach((clip) => { result[clip.name.trim().toLowerCase()] = mixer.clipAction(clip); });
    return result;
  }, [animations, mixer]);
  const currentAction = useRef<THREE.AnimationAction | null>(null);
  const tag = chaser ? { hex: '#f4bc3f', ink: '#382052' } : YEAR_TAGS[profile.year];

  useEffect(() => {
    const ownedMaterials: THREE.Material[] = [];
    rig.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      const sources = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const copies = sources.map((source) => {
        const material = source.clone() as THREE.MeshStandardMaterial;
        ownedMaterials.push(material);
        const name = material.name.toLowerCase();
        if (name === 'shirt') material.color.set(chaser ? '#5e3976' : '#eee9dd');
        else if (name === 'trousers') material.color.set(chaser ? '#252032' : '#28443b');
        else if (name === 'shoe') material.color.set(chaser ? '#111317' : '#c84c38');
        else if (name === 'tag') material.color.set(tag.hex);
        material.flatShading = true;
        material.roughness = 0.88;
        material.needsUpdate = true;
        return material;
      });
      mesh.material = Array.isArray(mesh.material) ? copies : copies[0];
    });
    return () => ownedMaterials.forEach((material) => material.dispose());
  }, [rig, chaser, tag.hex]);

  useEffect(() => {
    const texture = makeTagTexture(tag, chaser ? 'CARE' : `0${profile.year}`);
    const geometry = new THREE.PlaneGeometry(0.2, 0.26);
    const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, toneMapped: false });
    const label = new THREE.Mesh(geometry, material);
    label.name = 'runner-campus-id-tag';
    label.position.set(0.14, 1.39, 0.19);
    label.renderOrder = 3;
    rig.add(label);
    return () => {
      rig.remove(label);
      geometry.dispose();
      material.dispose();
      texture.dispose();
    };
  }, [rig, chaser, profile.year, tag.hex, tag.ink]);

  useEffect(() => () => {
    mixer.stopAllAction();
    mixer.uncacheRoot(rig);
  }, [mixer, rig]);

  useFrame((_, delta) => {
    const state = runtime.current;
    const nextName = chaser
      ? (state.careMeter < 25 ? 'stumble' : 'run')
      : state.slideTimer > 0 ? 'roll'
        : state.jumpTimer > 0 ? 'jump'
          : state.careMeter < 25 ? 'stumble' : 'run';
    const nextAction = actions[nextName] ?? actions.run;
    if (nextAction && nextAction !== currentAction.current) {
      const previous = currentAction.current;
      nextAction.reset().play();
      if (previous) previous.crossFadeTo(nextAction, 0.12, false);
      else nextAction.fadeIn(0.12);
      currentAction.current = nextAction;
    }
    if (nextAction) nextAction.setEffectiveTimeScale(THREE.MathUtils.clamp(0.8 + state.speed / 14, 0.8, 2.5));
    mixer.update(Math.min(delta, 0.05));

    const fx = Math.sin(state.heading);
    const fz = -Math.cos(state.heading);
    const care = THREE.MathUtils.clamp(state.careMeter, 0, 100);
    const gap = chaseGapForCare(care);
    const x = state.positionX - (chaser ? fx * gap : 0);
    const z = state.positionZ - (chaser ? fz * gap : 0);
    const jumpProgress = state.jumpTimer > 0 ? 1 - state.jumpTimer / JUMP_DURATION : 0;
    const jumpY = !chaser && state.jumpTimer > 0 ? Math.sin(jumpProgress * Math.PI) * 1.8 : 0;
    const groundY = sampleWorldHeight(campus, x, z);
    const laneLean = chaser ? 0 : THREE.MathUtils.clamp(-state.pathLanePosition * 0.09, -0.09, 0.09);
    const chaserScale = 0.44 + ((100 - care) / 100) * 0.1;
    if (rootRef.current) {
      rootRef.current.position.set(x, groundY + jumpY, z);
      rootRef.current.rotation.set(0, Math.atan2(fx, fz), laneLean);
      rootRef.current.scale.setScalar(chaser ? chaserScale : 1);
    }
  });

  return <primitive ref={rootRef} object={rig} name={chaser ? 'rigged-student-care-chaser' : 'rigged-student-runner'} />;
}

interface AvatarBoundaryProps {
  children: ReactNode;
  fallback: ReactNode;
}

class AvatarModelBoundary extends Component<AvatarBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function RunnerAvatar(props: RunnerAvatarProps) {
  const { phase, profile, lowQuality = false } = props;
  const modelUrl = MODEL_URLS[profile.gender];
  const fallback = <PrimitiveRunnerAvatar {...props} />;
  if (phase !== 'playing' || lowQuality) return fallback;

  return (
    <AvatarModelBoundary key={modelUrl} fallback={fallback}>
      <Suspense fallback={fallback}>
        <RiggedRunnerAvatar {...props} modelUrl={modelUrl} />
      </Suspense>
    </AvatarModelBoundary>
  );
}

export function idTagForProfile(profile: RunnerProfile): string {
  return YEAR_TAGS[profile.year].colorName.toUpperCase();
}
