import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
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
}

const SKIN = '#94684f';
const HAIR = '#34261f';

export function RunnerAvatar({ campus, runtime, phase, profile, chaser = false }: RunnerAvatarProps) {
  const rootRef = useRef<THREE.Group>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const leftShinRef = useRef<THREE.Group>(null);
  const rightShinRef = useRef<THREE.Group>(null);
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
    const chaseGap = 5.5 - Math.min(1.8, (100 - state.careMeter) * 0.018);
    const x = state.positionX - (chaser ? fx * chaseGap : 0);
    const z = state.positionZ - (chaser ? fz * chaseGap : 0);
    const jumpProgress = state.jumpTimer > 0 ? 1 - state.jumpTimer / JUMP_DURATION : 0;
    const jumpY = !chaser && state.jumpTimer > 0 ? Math.sin(jumpProgress * Math.PI) * 1.8 : 0;
    const runPhase = elapsedRef.current * (phase === 'playing' ? 10 + state.speed * 0.18 : 7.4);
    const running = phase !== 'paused' && phase !== 'caught';
    const stride = running ? Math.sin(runPhase) * 0.82 : 0;
    const slide = !chaser && state.slideTimer > 0 ? 1 : 0;
    const groundY = sampleWorldHeight(campus, x, z);
    const chaserScale = 0.48 + ((100 - state.careMeter) / 100) * 0.42;
    const lowering = slide * 0.52;

    root.position.set(x, groundY + jumpY, z);
    root.rotation.y = Math.atan2(fx, fz);
    root.scale.setScalar(chaser ? chaserScale : 1);

    if (leftLegRef.current) leftLegRef.current.rotation.x = stride * (1 - slide * 0.62);
    if (rightLegRef.current) rightLegRef.current.rotation.x = -stride * (1 - slide * 0.62);
    if (leftShinRef.current) leftShinRef.current.rotation.x = Math.max(0, -stride) * 0.95 - slide * 0.12;
    if (rightShinRef.current) rightShinRef.current.rotation.x = Math.max(0, stride) * 0.95 - slide * 0.12;
    if (leftArmRef.current) {
      leftArmRef.current.rotation.x = -stride * 0.76;
      leftArmRef.current.position.y = 1.55 - lowering * 0.5;
    }
    if (rightArmRef.current) {
      rightArmRef.current.rotation.x = stride * 0.76;
      rightArmRef.current.position.y = 1.55 - lowering * 0.5;
    }
    if (leftForearmRef.current) leftForearmRef.current.rotation.x = -0.34 - Math.max(0, stride) * 0.32;
    if (rightForearmRef.current) rightForearmRef.current.rotation.x = -0.34 - Math.max(0, -stride) * 0.32;
    if (torsoRef.current) {
      torsoRef.current.position.y = 1.32 - lowering;
      torsoRef.current.rotation.x = 0.13 + (running ? Math.sin(runPhase * 2) * 0.025 : 0) + slide * 0.3;
      torsoRef.current.rotation.z = !chaser && slide ? 0.08 : 0;
    }
    if (headRef.current) {
      headRef.current.position.y = 1.99 - lowering * 0.88 + (running ? Math.abs(stride) * 0.012 : 0);
      headRef.current.rotation.x = slide * 0.14;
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
          <mesh position={[0, -0.32, 0.025]} castShadow={false}>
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
          <mesh position={[0, -0.405, 0.085]} rotation={[Math.PI / 2, 0, 0]} castShadow={false}>
            <capsuleGeometry args={[0.082, chaser ? 0.23 : 0.2, 2, 7]} />
            <meshStandardMaterial color={runnerShoe} roughness={0.82} />
          </mesh>
          <mesh position={[0, -0.45, 0.09]} rotation={[Math.PI / 2, 0, 0]} castShadow={false}>
            <capsuleGeometry args={[0.035, chaser ? 0.22 : 0.2, 2, 6]} />
            <meshStandardMaterial color="#f0dfbd" roughness={0.75} />
          </mesh>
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
          <mesh position={[0, -0.405, 0.085]} rotation={[Math.PI / 2, 0, 0]} castShadow={false}>
            <capsuleGeometry args={[0.082, chaser ? 0.23 : 0.2, 2, 7]} />
            <meshStandardMaterial color={runnerShoe} roughness={0.82} />
          </mesh>
          <mesh position={[0, -0.45, 0.09]} rotation={[Math.PI / 2, 0, 0]} castShadow={false}>
            <capsuleGeometry args={[0.035, chaser ? 0.22 : 0.2, 2, 6]} />
            <meshStandardMaterial color="#f0dfbd" roughness={0.75} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

export function idTagForProfile(profile: RunnerProfile): string {
  return YEAR_TAGS[profile.year].colorName.toUpperCase();
}
