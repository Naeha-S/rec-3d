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
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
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
    const runSwing = phase === 'paused' || phase === 'caught' ? 0 : Math.sin(runPhase) * 0.64;
    const slide = !chaser && state.slideTimer > 0 ? 1 : 0;
    const groundY = sampleWorldHeight(campus, x, z);

    root.position.set(x, groundY + jumpY, z);
    root.rotation.y = Math.atan2(fx, fz);
    const chaserScale = 0.48 + ((100 - state.careMeter) / 100) * 0.42;
    root.scale.setScalar(chaser ? chaserScale : 1);

    const lowering = slide * 0.65;
    if (leftLegRef.current) leftLegRef.current.rotation.x = runSwing * (1 - slide * 0.72);
    if (rightLegRef.current) rightLegRef.current.rotation.x = -runSwing * (1 - slide * 0.72);
    if (leftArmRef.current) {
      leftArmRef.current.rotation.x = -runSwing * 0.72;
      leftArmRef.current.position.y = (chaser ? 1.35 : 1.34) - lowering * 0.78;
    }
    if (rightArmRef.current) {
      rightArmRef.current.rotation.x = runSwing * 0.72;
      rightArmRef.current.position.y = (chaser ? 1.35 : 1.34) - lowering * 0.78;
    }
    if (torsoRef.current) {
      torsoRef.current.position.y = (chaser ? 1.05 : 1.12) - lowering;
      torsoRef.current.rotation.z = !chaser && slide ? 0.08 : 0;
    }
    if (headRef.current) headRef.current.position.y = (chaser ? 1.72 : 1.8) - lowering * 0.95;
  });

  const tag = chaser ? { hex: '#f4bc3f', ink: '#382052' } : YEAR_TAGS[profile.year];
  const shirt = chaser ? '#5e3976' : '#eee9dd';
  const trousers = chaser ? '#252032' : '#28443b';

  return (
    <group ref={rootRef} name={chaser ? 'student-care-chaser' : 'student-runner'}>
      {!chaser && (
        <mesh position={[0, 1.12, -0.24]} castShadow={false}>
          <boxGeometry args={[0.42, 0.54, 0.19]} />
          <meshStandardMaterial color="#8b4b3e" roughness={0.92} />
        </mesh>
      )}

      <group ref={torsoRef} position={[0, chaser ? 1.05 : 1.12, 0]}>
        <mesh position={[0, 0.04, 0]} castShadow={false}>
          <boxGeometry args={chaser ? [0.78, 0.76, 0.44] : [0.54, 0.73, 0.36]} />
          <meshStandardMaterial color={shirt} roughness={0.84} />
        </mesh>
        {chaser ? (
          <>
            <mesh position={[0, -0.34, 0.006]} castShadow={false}>
              <boxGeometry args={[0.8, 0.11, 0.46]} />
              <meshStandardMaterial color="#101216" roughness={0.74} />
            </mesh>
            <mesh position={[0, -0.34, 0.244]} castShadow={false}>
              <boxGeometry args={[0.12, 0.105, 0.035]} />
              <meshStandardMaterial color="#d5b66e" metalness={0.55} roughness={0.42} />
            </mesh>
          </>
        ) : (
          <mesh position={[0, -0.33, 0.004]} castShadow={false}>
            <boxGeometry args={[0.55, 0.09, 0.37]} />
            <meshStandardMaterial color="#ddd7ca" roughness={0.9} />
          </mesh>
        )}
        <mesh position={chaser ? [0.23, 0.1, 0.244] : [0.17, 0.1, 0.198]} rotation={[0, 0, chaser ? -0.08 : -0.12]} castShadow={false}>
          <boxGeometry args={[0.19, 0.24, 0.035]} />
          <meshStandardMaterial color={tag.hex} roughness={0.55} />
        </mesh>
        <mesh position={chaser ? [0.23, 0.16, 0.266] : [0.17, 0.16, 0.22]} castShadow={false}>
          <boxGeometry args={[0.09, 0.025, 0.012]} />
          <meshStandardMaterial color={tag.ink} roughness={0.5} />
        </mesh>
      </group>

      <mesh position={chaser ? [0, 1.25, -0.235] : [0, 1.19, -0.351]} castShadow={false}>
        <boxGeometry args={chaser ? [0.34, 0.22, 0.035] : [0.17, 0.22, 0.026]} />
        <meshStandardMaterial color={tag.hex} roughness={0.58} />
      </mesh>
      <mesh position={chaser ? [0, 1.3, -0.258] : [0, 1.24, -0.368]} castShadow={false}>
        <boxGeometry args={chaser ? [0.22, 0.025, 0.012] : [0.075, 0.02, 0.01]} />
        <meshStandardMaterial color={tag.ink} roughness={0.55} />
      </mesh>

      <group ref={headRef} position={[0, chaser ? 1.72 : 1.8, 0]}>
        <mesh position={[0, 0, 0]} castShadow={false}>
          <sphereGeometry args={[chaser ? 0.28 : 0.23, 10, 8]} />
          <meshStandardMaterial color={SKIN} roughness={0.88} />
        </mesh>
        <mesh position={[0, chaser ? 0.15 : 0.14, -0.015]} castShadow={false}>
          <sphereGeometry args={[chaser ? 0.285 : 0.235, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.52]} />
          <meshStandardMaterial color={HAIR} roughness={0.96} />
        </mesh>
        {!chaser && profile.gender === 'woman' && (
          <mesh position={[0.16, -0.08, -0.16]} castShadow={false}>
            <sphereGeometry args={[0.11, 7, 6]} />
            <meshStandardMaterial color={HAIR} roughness={0.96} />
          </mesh>
        )}
        {!chaser && profile.gender === 'nonbinary' && (
          <mesh position={[0, -0.09, -0.18]} castShadow={false}>
            <sphereGeometry args={[0.1, 7, 6]} />
            <meshStandardMaterial color={HAIR} roughness={0.96} />
          </mesh>
        )}
        <mesh position={[-0.075, -0.015, 0.199]} castShadow={false}>
          <sphereGeometry args={[0.018, 5, 4]} />
          <meshBasicMaterial color="#251b19" />
        </mesh>
        <mesh position={[0.075, -0.015, 0.199]} castShadow={false}>
          <sphereGeometry args={[0.018, 5, 4]} />
          <meshBasicMaterial color="#251b19" />
        </mesh>
      </group>

      <group ref={leftArmRef} position={[chaser ? -0.46 : -0.36, chaser ? 1.35 : 1.34, 0]}>
        <mesh position={[0, -0.18, 0]} rotation={[0, 0, -0.16]} castShadow={false}>
          <cylinderGeometry args={[chaser ? 0.13 : 0.095, chaser ? 0.15 : 0.11, chaser ? 0.5 : 0.48, 7]} />
          <meshStandardMaterial color={shirt} roughness={0.88} />
        </mesh>
        <mesh position={[0, -0.44, 0.025]} castShadow={false}>
          <sphereGeometry args={[0.105, 7, 6]} />
          <meshStandardMaterial color={SKIN} roughness={0.9} />
        </mesh>
      </group>
      <group ref={rightArmRef} position={[chaser ? 0.46 : 0.36, chaser ? 1.35 : 1.34, 0]}>
        <mesh position={[0, -0.18, 0]} rotation={[0, 0, 0.16]} castShadow={false}>
          <cylinderGeometry args={[chaser ? 0.13 : 0.095, chaser ? 0.15 : 0.11, chaser ? 0.5 : 0.48, 7]} />
          <meshStandardMaterial color={shirt} roughness={0.88} />
        </mesh>
        <mesh position={[0, -0.44, 0.025]} castShadow={false}>
          <sphereGeometry args={[0.105, 7, 6]} />
          <meshStandardMaterial color={SKIN} roughness={0.9} />
        </mesh>
      </group>

      <group ref={leftLegRef} position={[chaser ? -0.2 : -0.16, 0.74, 0]}>
        <mesh position={[0, -0.24, 0]} castShadow={false}>
          <cylinderGeometry args={[chaser ? 0.16 : 0.115, chaser ? 0.17 : 0.12, 0.57, 7]} />
          <meshStandardMaterial color={trousers} roughness={0.9} />
        </mesh>
        <mesh position={[0, -0.53, 0.075]} castShadow={false}>
          <boxGeometry args={[chaser ? 0.29 : 0.23, 0.14, 0.38]} />
          <meshStandardMaterial color={chaser ? '#111317' : '#c84c38'} roughness={0.86} />
        </mesh>
      </group>
      <group ref={rightLegRef} position={[chaser ? 0.2 : 0.16, 0.74, 0]}>
        <mesh position={[0, -0.24, 0]} castShadow={false}>
          <cylinderGeometry args={[chaser ? 0.16 : 0.115, chaser ? 0.17 : 0.12, 0.57, 7]} />
          <meshStandardMaterial color={trousers} roughness={0.9} />
        </mesh>
        <mesh position={[0, -0.53, 0.075]} castShadow={false}>
          <boxGeometry args={[chaser ? 0.29 : 0.23, 0.14, 0.38]} />
          <meshStandardMaterial color={chaser ? '#111317' : '#c84c38'} roughness={0.86} />
        </mesh>
      </group>
    </group>
  );
}

export function idTagForProfile(profile: RunnerProfile): string {
  return YEAR_TAGS[profile.year].colorName.toUpperCase();
}
