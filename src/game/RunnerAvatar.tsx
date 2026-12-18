import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { CampusData } from '../types';
import { sampleWorldHeight } from './world';
import { JUMP_DURATION, YEAR_TAGS, type GamePhase, type GameRuntime, type RunnerProfile } from './types';
import { makeSoftShadowTexture } from './obstacleArt';

interface RunnerAvatarProps {
  campus: CampusData;
  runtime: React.MutableRefObject<GameRuntime>;
  phase: GamePhase;
  profile: RunnerProfile;
  chaser?: boolean;
  lowQuality?: boolean;
}

/**
 * Cute chibi REC student, built procedurally (ozz-style layered animation):
 * a base locomotion cycle (stridePhase from the simulation) with additive
 * jump / slide / land / stumble / lane-lean / turn-lean layers, spring-lagged
 * secondary motion (ponytail, backpack, ribbon, head bobble) and squash &
 * stretch. The year colour lives on the backpack + hanging ID card, which
 * the chase camera actually sees.
 */

const SKIN_TONES: Record<RunnerProfile['gender'], string> = {
  woman: '#a66844',
  man: '#96603c',
  // Aadhi is the campus blackbuck statue come to life — warm bronze stone.
  aadhi: '#a97c50',
};
const HAIR_TONES: Record<RunnerProfile['gender'], string> = {
  woman: '#2a1a10',
  man: '#1c120b',
  aadhi: '#6e6259',
};

function wrapAngle(a: number): number {
  const tau = Math.PI * 2;
  return ((a + Math.PI) % tau + tau) % tau - Math.PI;
}

function makeIdTexture(hex: string, ink: string, label: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = hex;
    ctx.fillRect(0, 0, 128, 160);
    ctx.strokeStyle = 'rgba(255,250,238,0.9)';
    ctx.lineWidth = 7;
    ctx.strokeRect(6, 6, 116, 148);
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.fillText('REC', 64, 52);
    ctx.font = '900 26px Arial, sans-serif';
    ctx.fillText('REC', 64, 54);
    ctx.font = '900 44px Arial, sans-serif';
    ctx.fillText(label, 64, 118);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

interface LimbRefs {
  hipL: THREE.Group | null;
  hipR: THREE.Group | null;
  kneeL: THREE.Group | null;
  kneeR: THREE.Group | null;
  shoL: THREE.Group | null;
  shoR: THREE.Group | null;
  elbL: THREE.Group | null;
  elbR: THREE.Group | null;
}

export function RunnerAvatar({ campus, runtime, phase, profile, chaser = false }: RunnerAvatarProps) {
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const packRef = useRef<THREE.Group>(null);
  const ribbonRef = useRef<THREE.Group>(null);
  const ponyRef = useRef<THREE.Group>(null);
  const puffRef = useRef<THREE.Group>(null);
  const shadowRef = useRef<THREE.Mesh>(null);
  const starsRef = useRef<THREE.Group>(null);
  const eyeLRef = useRef<THREE.Mesh>(null);
  const eyeRRef = useRef<THREE.Mesh>(null);
  const whistleRef = useRef<THREE.Group>(null);
  const limbs = useRef<LimbRefs>({ hipL: null, hipR: null, kneeL: null, kneeR: null, shoL: null, shoR: null, elbL: null, elbR: null });

  const anim = useRef({
    clock: 0,
    yaw: 0,
    yawInit: false,
    prevHeading: 0,
    turnLean: 0,
    laneLean: 0,
    prevLanePos: 0,
    slideAmt: 0,
    airAmt: 0,
    ponyX: 0,
    ponyZ: 0,
    packY: 0,
    headLagX: 0,
    blinkT: 2.4,
    whistleY: 0,
  });

  const tag = chaser ? { hex: '#f4bc3f', ink: '#382052' } : YEAR_TAGS[profile.year];
  const skin = chaser ? '#9a6242' : SKIN_TONES[profile.gender];
  const hair = chaser ? '#17100c' : HAIR_TONES[profile.gender];
  const shirt = chaser ? '#5b287c' : '#f3e9d2';
  const shorts = chaser ? '#2b2b33' : '#33455f';
  const shoe = chaser ? '#22222a' : '#e85d43';
  const idTexture = useMemo(
    () => makeIdTexture(tag.hex, tag.ink, chaser ? 'CARE' : `0${profile.year}`),
    [tag.hex, tag.ink, chaser, profile.year]
  );
  const softShadowTex = useMemo(() => makeSoftShadowTexture(), []);

  useFrame((_, delta) => {
    const root = rootRef.current;
    if (!root) return;
    const dt = Math.min(delta, 0.05);
    const a = anim.current;
    const active = phase === 'playing' || phase === 'intro' || phase === 'countdown' || phase === 'caught';
    if (active) a.clock += dt;
    const state = runtime.current;
    const fx = Math.sin(state.heading);
    const fz = -Math.cos(state.heading);
    const care = THREE.MathUtils.clamp(state.careMeter, 0, 100);
    const gap = THREE.MathUtils.lerp(3.1, 7.2, care / 100);
    const x = state.positionX - (chaser ? fx * gap : 0);
    const z = state.positionZ - (chaser ? fz * gap : 0);
    const groundY = sampleWorldHeight(campus, x, z);

    const jumpP = !chaser && state.jumpTimer > 0 ? 1 - state.jumpTimer / JUMP_DURATION : 0;
    const jumpY = !chaser && state.jumpTimer > 0 ? Math.sin(jumpP * Math.PI) * 1.55 : 0;
    const speedRatio = THREE.MathUtils.clamp((state.speed - 11.5) / 11.5, 0, 1);
    const running = phase === 'playing';
    const stride = running ? state.stridePhase : a.clock * 2.2;
    const strideAmp = running ? THREE.MathUtils.clamp(0.62 + speedRatio * 0.4, 0.62, 1.05) : 0;

    // Layer weights (damped toward their targets).
    a.slideAmt = THREE.MathUtils.damp(a.slideAmt, !chaser && state.slideTimer > 0 ? 1 : 0, 14, dt);
    a.airAmt = THREE.MathUtils.damp(a.airAmt, !chaser && state.jumpTimer > 0 ? 1 : 0, 10, dt);
    const sinceLand = state.elapsed - state.landedAt;
    const sinceJump = state.elapsed - state.jumpedAt;
    const sinceStumble = state.elapsed - state.stumbleAt;
    const landSquash = sinceLand < 0.4 ? Math.sin(sinceLand * 20) * Math.exp(-sinceLand * 8) * 0.16 : 0;
    const jumpStretch = sinceJump < 0.3 ? Math.sin(Math.min(1, sinceJump / 0.3) * Math.PI) * 0.07 : 0;
    const stumbleWobble = sinceStumble < 0.55 ? Math.sin(sinceStumble * 26) * Math.exp(-sinceStumble * 5) * 0.3 : 0;

    // Facing: face the camera in the menu, run forward in play, turn to the
    // chaser when caught.
    const forwardYaw = Math.atan2(fx, fz);
    const targetYaw = phase === 'caught' && !chaser ? forwardYaw + Math.PI : forwardYaw;
    if (!a.yawInit) {
      a.yaw = targetYaw;
      a.prevHeading = state.heading;
      a.yawInit = true;
    }
    a.yaw += wrapAngle(targetYaw - a.yaw) * (1 - Math.exp(-dt * (phase === 'playing' ? 22 : 5)));
    const turnRate = dt > 0 ? wrapAngle(state.heading - a.prevHeading) / dt : 0;
    a.prevHeading = state.heading;
    a.turnLean = THREE.MathUtils.damp(a.turnLean, THREE.MathUtils.clamp(-turnRate * 0.1, -0.4, 0.4), 7, dt);
    const laneVel = dt > 0 ? (state.pathLanePosition - a.prevLanePos) / dt : 0;
    a.prevLanePos = state.pathLanePosition;
    a.laneLean = THREE.MathUtils.damp(a.laneLean, THREE.MathUtils.clamp(-laneVel * 0.09 - (chaser ? 0 : state.pathLanePosition * 0.05), -0.32, 0.32), 9, dt);

    const slide = a.slideAmt;
    const air = a.airAmt;
    const idle = phase === 'intro' || phase === 'countdown' || phase === 'paused';
    const countdownCrouch = phase === 'countdown' ? 0.9 + Math.sin(a.clock * 9) * 0.035 : 1;
    const bob = running && state.jumpTimer <= 0 ? Math.abs(Math.sin(stride)) * 0.07 : idle ? Math.abs(Math.sin(a.clock * 3.2)) * 0.025 : 0;

    // Secondary motion springs.
    const ponyTargetX = 0.25 + speedRatio * 0.55 + air * 0.5 - slide * 0.7;
    a.ponyX = THREE.MathUtils.damp(a.ponyX, ponyTargetX + Math.sin(stride * 2) * 0.08, 6, dt);
    a.ponyZ = THREE.MathUtils.damp(a.ponyZ, Math.sin(stride) * 0.16 * strideAmp + a.laneLean * 0.8, 5, dt);
    a.packY = THREE.MathUtils.damp(a.packY, bob * -1.6 + Math.sin(stride * 2 + 0.7) * 0.02 * strideAmp, 8, dt);
    a.headLagX = THREE.MathUtils.damp(a.headLagX, -bob * 1.4 - a.turnLean * 0.3, 7, dt);
    a.whistleY = THREE.MathUtils.damp(a.whistleY, Math.sin(stride * 2 + 1.2) * -0.05, 9, dt);

    // Blink cycle.
    a.blinkT -= dt;
    const blinking = a.blinkT < 0.13;
    if (a.blinkT < -2.2 - Math.random() * 2) a.blinkT = 0.13;
    const eyeScaleY = blinking ? 0.12 : 1;

    root.position.set(x, groundY + jumpY + bob - slide * 0.3, z);
    root.rotation.set(0, a.yaw, a.laneLean + a.turnLean * 0.35 + stumbleWobble * (chaser ? 0.4 : 1));
    const chaserScale = chaser ? 1.1 + ((100 - care) / 100) * 0.2 : 1;
    const sy = (1 - landSquash + jumpStretch) * countdownCrouch * (1 - slide * 0.06);
    root.scale.set(chaserScale * (1 + landSquash * 0.55), chaserScale * sy, chaserScale * (1 + landSquash * 0.55));

    const L = limbs.current;
    const runLeg = (phaseOff: number) => {
      const s = Math.sin(stride + phaseOff);
      const c = Math.cos(stride + phaseOff);
      return {
        hip: s * 0.78 * strideAmp - 0.06,
        knee: Math.max(0, -c) * 0.95 * strideAmp + 0.12,
      };
    };
    const legL = runLeg(0);
    const legR = runLeg(Math.PI);

    if (bodyRef.current) {
      bodyRef.current.rotation.x =
        (running ? 0.16 + speedRatio * 0.13 : idle ? 0.04 : 0.1) * (1 - slide) - slide * 0.5 + air * 0.12;
      bodyRef.current.rotation.z = a.laneLean * 0.4 + stumbleWobble * 0.6;
      bodyRef.current.position.y = -slide * 0.12;
    }
    if (headRef.current) {
      headRef.current.rotation.x = -0.08 + a.headLagX + slide * 0.3 + (phase === 'caught' ? Math.sin(a.clock * 3) * 0.16 : 0);
      headRef.current.rotation.z = -a.laneLean * 0.5 - a.turnLean * 0.4 + (idle && !chaser ? Math.sin(a.clock * 1.7) * 0.07 : 0);
      headRef.current.rotation.y = idle ? Math.sin(a.clock * 0.9) * 0.14 : -a.laneLean * 0.4;
    }
    if (packRef.current) {
      packRef.current.position.y = a.packY * 0.05;
      packRef.current.rotation.x = 0.06 + Math.abs(Math.sin(stride)) * 0.05 * strideAmp;
    }
    if (ribbonRef.current) {
      ribbonRef.current.rotation.x = -0.5 - speedRatio * 0.7 + Math.sin(a.clock * 11) * 0.18 * (0.4 + speedRatio);
      ribbonRef.current.rotation.z = Math.sin(a.clock * 9.3) * 0.15;
    }
    if (ponyRef.current) {
      ponyRef.current.rotation.x = a.ponyX;
      ponyRef.current.rotation.z = a.ponyZ;
    }
    if (puffRef.current) {
      const s = 1 + Math.sin(stride * 2) * 0.035 * strideAmp;
      puffRef.current.scale.set(s, 2 - s > 1 ? 1 / s : s, s);
      puffRef.current.position.y = Math.abs(Math.sin(stride)) * 0.02 * strideAmp;
    }
    if (whistleRef.current) whistleRef.current.position.y = -0.02 + a.whistleY;

    if (eyeLRef.current) eyeLRef.current.scale.set(1, eyeScaleY, 1);
    if (eyeRRef.current) eyeRRef.current.scale.set(1, eyeScaleY, 1);

    // Legs: locomotion base, then jump tuck / slide reach layers overwrite.
    const applyLeg = (hip: THREE.Group | null, knee: THREE.Group | null, base: { hip: number; knee: number }, frontBias: number) => {
      if (!hip || !knee) return;
      let hipX = base.hip * (1 - slide) + slide * -1.28;
      let kneeX = base.knee * (1 - slide) + slide * 0.22;
      hipX += air * (-0.85 * frontBias + 0.3 * (1 - frontBias) - base.hip);
      kneeX += air * (frontBias > 0.5 ? 1.25 : 0.45);
      hip.rotation.x = hipX * (idle ? 0.15 : 1) + (idle ? Math.sin(a.clock * 3.2 + frontBias * 3) * 0.05 : 0);
      knee.rotation.x = kneeX * (idle ? 0.2 : 1) + 0.08;
    };
    applyLeg(L.hipL, L.kneeL, legL, 1);
    applyLeg(L.hipR, L.kneeR, legR, 0);

    // Arms: counter-swing base; wave in menu, reach in air, plant on slide.
    const applyArm = (
      sho: THREE.Group | null, elb: THREE.Group | null,
      swing: number, side: 1 | -1
    ) => {
      if (!sho || !elb) return;
      let sx = swing * (1 - slide) * (idle ? 0.12 : 1) + slide * 0.85 * side;
      let sz = side * 0.16;
      let ex = -0.55 - Math.max(0, -swing) * 0.5;
      sx += air * (side > 0 ? -0.7 : -2.2);
      sz += air * side * 0.85;
      ex += air * 0.3;
      if (idle && !chaser && side > 0) {
        // Menu wave with the right hand.
        sx = -0.3;
        sz = 2.45;
        ex = -0.5 + Math.sin(a.clock * 7) * 0.45;
      } else if (idle && chaser && side < 0) {
        // Chaser taps the clipboard impatiently.
        sx = -0.75;
        ex = -1.15 + Math.sin(a.clock * 3.4) * 0.12;
      }
      if (phase === 'caught' && !chaser) {
        sx = -2.4;
        sz = side * 0.7;
        ex = -0.4;
      }
      if (sinceStumble < 0.4 && !chaser) {
        sx += Math.sin(sinceStumble * 30 + side) * 0.7 * Math.exp(-sinceStumble * 4);
        sz += side * 0.5;
      }
      sho.rotation.x = sx;
      sho.rotation.z = sz;
      elb.rotation.x = ex;
    };
    applyArm(L.shoL, L.elbL, -legL.hip * 1.25, -1);
    applyArm(L.shoR, L.elbR, -legR.hip * 1.25, 1);

    if (shadowRef.current) {
      const shScale = THREE.MathUtils.clamp(1 - jumpY * 0.16, 0.4, 1);
      shadowRef.current.scale.set(shScale, shScale, shScale);
      shadowRef.current.position.y = -jumpY - bob + 0.03;
      const mat = shadowRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.9 * shScale;
    }
    if (starsRef.current) {
      starsRef.current.visible = phase === 'caught' && !chaser;
      starsRef.current.rotation.y = a.clock * 2.4;
    }
  });

  const setLimb = (key: keyof LimbRefs) => (node: THREE.Group | null) => {
    limbs.current[key] = node;
  };

  return (
    <group ref={rootRef} name={chaser ? 'student-care-chaser' : 'student-runner'}>
      {/* Soft contact shadow (counteracts jump height). */}
      <mesh ref={shadowRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]} renderOrder={2}>
        <circleGeometry args={[0.44, 14]} />
        <meshBasicMaterial map={softShadowTex} transparent opacity={0.9} depthWrite={false} />
      </mesh>

      {/* Legs */}
      {[(-1) as const, 1 as const].map((side) => (
        <group key={side} ref={setLimb(side < 0 ? 'hipL' : 'hipR')} position={[side * 0.14, 0.66, 0]}>
          <mesh position={[0, -0.12, 0]}>
            <capsuleGeometry args={[0.105, 0.16, 3, 7]} />
            <meshStandardMaterial color={shorts} roughness={0.9} />
          </mesh>
          <group ref={setLimb(side < 0 ? 'kneeL' : 'kneeR')} position={[0, -0.3, 0]}>
            <mesh position={[0, -0.13, 0]}>
              <capsuleGeometry args={[chaser ? 0.09 : 0.075, 0.17, 3, 7]} />
              <meshStandardMaterial color={chaser ? shorts : skin} roughness={0.85} />
            </mesh>
            {!chaser && (
              <>
                <mesh position={[0, -0.24, 0]}>
                  <cylinderGeometry args={[0.082, 0.086, 0.09, 8]} />
                  <meshStandardMaterial color="#fff6e6" roughness={0.85} />
                </mesh>
                <mesh position={[0, -0.2, 0]}>
                  <cylinderGeometry args={[0.088, 0.088, 0.035, 8]} />
                  <meshStandardMaterial color={tag.hex} roughness={0.8} />
                </mesh>
              </>
            )}
            {/* Oversized sneaker */}
            <group position={[0, -0.28, 0.03]}>
              <mesh position={[0, -0.01, 0.02]} scale={[1, 0.62, 1.85]}>
                <sphereGeometry args={[0.115, 8, 6]} />
                <meshStandardMaterial color={shoe} roughness={0.75} />
              </mesh>
              <mesh position={[0, -0.055, 0.03]}>
                <boxGeometry args={[0.21, 0.055, 0.4]} />
                <meshStandardMaterial color="#fff6e6" roughness={0.8} />
              </mesh>
              <mesh position={[0, 0.01, 0.2]} scale={[0.95, 0.55, 0.8]}>
                <sphereGeometry args={[0.105, 8, 6]} />
                <meshStandardMaterial color="#fff6e6" roughness={0.8} />
              </mesh>
            </group>
          </group>
        </group>
      ))}

      {/* Body */}
      <group ref={bodyRef} position={[0, 0.66, 0]}>
        <mesh position={[0, 0.1, -0.02]} scale={[1.06, 0.78, 0.92]}>
          <sphereGeometry args={[0.3, 10, 8]} />
          <meshStandardMaterial color={shorts} roughness={0.9} />
        </mesh>
        {/* Torso: chubby capsule */}
        <mesh position={[0, 0.34, 0]} scale={[1, 1.12, 0.88]}>
          <capsuleGeometry args={[0.27, 0.3, 4, 10]} />
          <meshStandardMaterial color={shirt} roughness={0.82} />
        </mesh>
        {!chaser && (
          <>
            <mesh position={[0, 0.54, 0.01]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.165, 0.04, 6, 12]} />
              <meshStandardMaterial color={tag.hex} roughness={0.8} />
            </mesh>
            {/* Neck ribbon */}
            <group ref={ribbonRef} position={[0, 0.52, 0.2]}>
              <mesh position={[-0.055, -0.09, 0.02]} rotation={[0.2, 0, 0.25]}>
                <coneGeometry args={[0.055, 0.18, 4]} />
                <meshStandardMaterial color="#e85d43" roughness={0.8} flatShading />
              </mesh>
              <mesh position={[0.055, -0.09, 0.02]} rotation={[0.2, 0, -0.25]}>
                <coneGeometry args={[0.055, 0.18, 4]} />
                <meshStandardMaterial color="#e85d43" roughness={0.8} flatShading />
              </mesh>
              <mesh>
                <sphereGeometry args={[0.05, 7, 5]} />
                <meshStandardMaterial color="#c8432b" roughness={0.8} />
              </mesh>
            </group>
          </>
        )}
        {chaser && (
          <>
            {/* White shirt front + plum blazer tails read from behind. */}
            <mesh position={[0, 0.36, 0.21]}>
              <boxGeometry args={[0.2, 0.42, 0.05]} />
              <meshStandardMaterial color="#f6efdf" roughness={0.85} />
            </mesh>
            <group ref={whistleRef} position={[0.1, 0.14, 0.26]}>
              <mesh rotation={[Math.PI / 2.4, 0, 0]}>
                <torusGeometry args={[0.13, 0.016, 5, 12]} />
                <meshStandardMaterial color="#c0392b" roughness={0.7} />
              </mesh>
              <mesh position={[0, -0.13, 0.02]}>
                <boxGeometry args={[0.09, 0.06, 0.05]} />
                <meshStandardMaterial color="#f4bc3f" roughness={0.45} metalness={0.35} />
              </mesh>
            </group>
            {/* CARE patch on the back (the camera-facing side). */}
            <mesh position={[0, 0.38, -0.245]}>
              <boxGeometry args={[0.34, 0.2, 0.03]} />
              <meshStandardMaterial color="#fff4da" roughness={0.85} />
            </mesh>
            <mesh position={[0, 0.42, -0.265]}>
              <boxGeometry args={[0.26, 0.045, 0.012]} />
              <meshStandardMaterial color="#5b287c" roughness={0.8} />
            </mesh>
          </>
        )}

        {/* Backpack (runner) with hanging REC ID card facing the camera. */}
        {!chaser && (
          <group ref={packRef} position={[0, 0.36, -0.3]}>
            <mesh>
              <boxGeometry args={[0.46, 0.54, 0.24]} />
              <meshStandardMaterial color={tag.hex} roughness={0.82} />
            </mesh>
            <mesh position={[0, 0.14, -0.13]}>
              <boxGeometry args={[0.4, 0.22, 0.04]} />
              <meshStandardMaterial color={tag.hex} roughness={0.75} />
            </mesh>
            <mesh position={[0, 0.14, -0.155]}>
              <boxGeometry args={[0.3, 0.07, 0.015]} />
              <meshStandardMaterial color="#fff6e6" roughness={0.8} />
            </mesh>
            <mesh position={[0.16, -0.12, -0.16]} rotation={[0, Math.PI, 0]}>
              <planeGeometry args={[0.17, 0.21]} />
              <meshBasicMaterial map={idTexture} side={THREE.DoubleSide} toneMapped={false} />
            </mesh>
            <mesh position={[-0.15, -0.1, -0.145]} rotation={[0, Math.PI, 0]}>
              <circleGeometry args={[0.07, 10]} />
              <meshStandardMaterial color="#fff6e6" roughness={0.8} />
            </mesh>
            {/* Straps over shoulders */}
            <mesh position={[-0.16, 0.1, 0.16]} rotation={[0.5, 0, 0.18]}>
              <boxGeometry args={[0.09, 0.4, 0.03]} />
              <meshStandardMaterial color={tag.hex} roughness={0.85} />
            </mesh>
            <mesh position={[0.16, 0.1, 0.16]} rotation={[0.5, 0, -0.18]}>
              <boxGeometry args={[0.09, 0.4, 0.03]} />
              <meshStandardMaterial color={tag.hex} roughness={0.85} />
            </mesh>
          </group>
        )}

        {/* Head */}
        <group ref={headRef} position={[0, 0.62, 0]}>
          <mesh position={[0, 0.1, 0]}>
            <cylinderGeometry args={[0.09, 0.11, 0.16, 8]} />
            <meshStandardMaterial color={skin} roughness={0.85} />
          </mesh>
          <group position={[0, 0.34, 0]}>
            <mesh scale={[1, 0.96, 0.94]}>
              <sphereGeometry args={[0.305, 14, 11]} />
              <meshStandardMaterial color={skin} roughness={0.78} />
            </mesh>
            {/* Ears */}
            <mesh position={[-0.3, -0.02, 0]} scale={[0.5, 1, 0.8]}>
              <sphereGeometry args={[0.075, 7, 5]} />
              <meshStandardMaterial color={skin} roughness={0.8} />
            </mesh>
            <mesh position={[0.3, -0.02, 0]} scale={[0.5, 1, 0.8]}>
              <sphereGeometry args={[0.075, 7, 5]} />
              <meshStandardMaterial color={skin} roughness={0.8} />
            </mesh>
            {/* Face */}
            <mesh ref={eyeLRef} position={[-0.115, 0.03, 0.265]} scale={[0.82, 1.3, 0.5]}>
              <sphereGeometry args={[0.052, 8, 6]} />
              <meshBasicMaterial color="#221310" />
            </mesh>
            <mesh ref={eyeRRef} position={[0.115, 0.03, 0.265]} scale={[0.82, 1.3, 0.5]}>
              <sphereGeometry args={[0.052, 8, 6]} />
              <meshBasicMaterial color="#221310" />
            </mesh>
            <mesh position={[-0.13, 0.055, 0.3]}>
              <sphereGeometry args={[0.017, 5, 4]} />
              <meshBasicMaterial color="#fff8ec" />
            </mesh>
            <mesh position={[0.1, 0.055, 0.3]}>
              <sphereGeometry args={[0.017, 5, 4]} />
              <meshBasicMaterial color="#fff8ec" />
            </mesh>
            {chaser ? (
              <>
                <mesh position={[-0.115, 0.13, 0.27]} rotation={[0, 0, 0.5]}>
                  <boxGeometry args={[0.13, 0.028, 0.02]} />
                  <meshBasicMaterial color="#17100c" />
                </mesh>
                <mesh position={[0.115, 0.13, 0.27]} rotation={[0, 0, -0.5]}>
                  <boxGeometry args={[0.13, 0.028, 0.02]} />
                  <meshBasicMaterial color="#17100c" />
                </mesh>
                <mesh position={[-0.115, 0.02, 0.28]}>
                  <torusGeometry args={[0.075, 0.011, 5, 12]} />
                  <meshStandardMaterial color="#2b2b33" roughness={0.5} />
                </mesh>
                <mesh position={[0.115, 0.02, 0.28]}>
                  <torusGeometry args={[0.075, 0.011, 5, 12]} />
                  <meshStandardMaterial color="#2b2b33" roughness={0.5} />
                </mesh>
                <mesh position={[0, 0.02, 0.29]}>
                  <boxGeometry args={[0.04, 0.012, 0.012]} />
                  <meshStandardMaterial color="#2b2b33" roughness={0.5} />
                </mesh>
                <mesh position={[0, -0.13, 0.27]} rotation={[0, 0, Math.PI]}>
                  <torusGeometry args={[0.045, 0.013, 4, 8, Math.PI]} />
                  <meshBasicMaterial color="#4a2418" />
                </mesh>
              </>
            ) : (
              <>
                <mesh position={[-0.19, -0.08, 0.24]} scale={[1, 0.65, 0.4]} rotation={[0, -0.5, 0]}>
                  <sphereGeometry args={[0.055, 7, 5]} />
                  <meshBasicMaterial color="#e8876b" transparent opacity={0.75} />
                </mesh>
                <mesh position={[0.19, -0.08, 0.24]} scale={[1, 0.65, 0.4]} rotation={[0, 0.5, 0]}>
                  <sphereGeometry args={[0.055, 7, 5]} />
                  <meshBasicMaterial color="#e8876b" transparent opacity={0.75} />
                </mesh>
                <mesh position={[0, -0.045, 0.295]}>
                  <sphereGeometry args={[0.026, 6, 5]} />
                  <meshStandardMaterial color={skin} roughness={0.8} />
                </mesh>
                <mesh position={[0, -0.11, 0.275]} rotation={[0.15, 0, Math.PI]}>
                  <torusGeometry args={[0.052, 0.014, 4, 8, Math.PI]} />
                  <meshBasicMaterial color="#5a2c1c" />
                </mesh>
              </>
            )}

            {/* Hair per persona */}
            {!chaser && profile.gender === 'woman' && (
              <>
                <mesh position={[0, 0.045, -0.025]} scale={[1.04, 1.0, 1.0]}>
                  <sphereGeometry args={[0.318, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.62]} />
                  <meshStandardMaterial color={hair} roughness={0.92} />
                </mesh>
                <mesh position={[-0.285, -0.14, -0.04]} rotation={[0.15, 0, 0.18]}>
                  <capsuleGeometry args={[0.07, 0.3, 3, 6]} />
                  <meshStandardMaterial color={hair} roughness={0.95} />
                </mesh>
                <mesh position={[0.285, -0.14, -0.04]} rotation={[0.15, 0, -0.18]}>
                  <capsuleGeometry args={[0.07, 0.3, 3, 6]} />
                  <meshStandardMaterial color={hair} roughness={0.95} />
                </mesh>
                <group ref={ponyRef} position={[0, 0.26, -0.26]}>
                  <mesh rotation={[Math.PI / 2.6, 0, 0]}>
                    <torusGeometry args={[0.85, 0.05, 6, 8, Math.PI * 0.7]} />
                    <meshStandardMaterial color="#ff8fb3" roughness={0.8} />
                  </mesh>
                  <mesh position={[0, -0.2, -0.12]} rotation={[0.5, 0, 0]}>
                    <capsuleGeometry args={[0.095, 0.42, 3, 7]} />
                    <meshStandardMaterial color={hair} roughness={0.95} />
                  </mesh>
                  <mesh position={[0, -0.52, -0.24]} rotation={[0.25, 0, 0]}>
                    <coneGeometry args={[0.085, 0.3, 6]} />
                    <meshStandardMaterial color={hair} roughness={0.95} />
                  </mesh>
                </group>
              </>
            )}
            {!chaser && profile.gender === 'man' && (
              <>
                <mesh position={[0, 0.06, -0.02]} scale={[1.03, 1, 1.0]}>
                  <sphereGeometry args={[0.315, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
                  <meshStandardMaterial color={hair} roughness={0.95} />
                </mesh>
                <mesh position={[-0.1, 0.34, 0.1]} rotation={[-0.5, 0, 0.35]}>
                  <coneGeometry args={[0.07, 0.2, 6]} />
                  <meshStandardMaterial color={hair} roughness={0.95} />
                </mesh>
                <mesh position={[0.08, 0.36, 0.06]} rotation={[-0.2, 0, -0.3]}>
                  <coneGeometry args={[0.065, 0.18, 6]} />
                  <meshStandardMaterial color={hair} roughness={0.95} />
                </mesh>
                <mesh position={[0.2, 0.3, -0.05]} rotation={[0.2, 0, -0.55]}>
                  <coneGeometry args={[0.06, 0.16, 6]} />
                  <meshStandardMaterial color={hair} roughness={0.95} />
                </mesh>
              </>
            )}
            {!chaser && profile.gender === 'aadhi' && (
              <>
                {/* Aadhi, the mascot statue: stone cap + carved curls */}
                <mesh position={[0, 0.05, -0.02]} scale={[1.03, 1, 1.0]}>
                  <sphereGeometry args={[0.315, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.6]} />
                  <meshStandardMaterial color={hair} roughness={0.62} />
                </mesh>
                <group ref={puffRef} position={[0, 0.3, -0.03]}>
                  <mesh>
                    <sphereGeometry args={[0.175, 9, 7]} />
                    <meshStandardMaterial color={hair} roughness={0.62} />
                  </mesh>
                  <mesh position={[-0.15, -0.05, 0.03]}>
                    <sphereGeometry args={[0.12, 8, 6]} />
                    <meshStandardMaterial color={hair} roughness={0.62} />
                  </mesh>
                  <mesh position={[0.15, -0.05, 0.03]}>
                    <sphereGeometry args={[0.12, 8, 6]} />
                    <meshStandardMaterial color={hair} roughness={0.62} />
                  </mesh>
                  <mesh position={[0, -0.04, -0.14]}>
                    <sphereGeometry args={[0.12, 8, 6]} />
                    <meshStandardMaterial color={hair} roughness={0.62} />
                  </mesh>
                  <mesh position={[0, 0.1, 0.12]}>
                    <sphereGeometry args={[0.1, 8, 6]} />
                    <meshStandardMaterial color={hair} roughness={0.62} />
                  </mesh>
                </group>
                {/* Swept-back blackbuck horns, like the real statue */}
                <mesh position={[-0.26, 0.44, -0.08]} rotation={[0.85, 0, 0.42]}>
                  <coneGeometry args={[0.045, 0.52, 5]} />
                  <meshStandardMaterial color="#44403c" roughness={0.55} />
                </mesh>
                <mesh position={[0.26, 0.44, -0.08]} rotation={[0.85, 0, -0.42]}>
                  <coneGeometry args={[0.045, 0.52, 5]} />
                  <meshStandardMaterial color="#44403c" roughness={0.55} />
                </mesh>
                {/* Pointed statue ears */}
                <mesh position={[-0.33, 0.16, 0]} rotation={[0, 0, 0.55]}>
                  <coneGeometry args={[0.055, 0.22, 5]} />
                  <meshStandardMaterial color={skin} roughness={0.6} />
                </mesh>
                <mesh position={[0.33, 0.16, 0]} rotation={[0, 0, -0.55]}>
                  <coneGeometry args={[0.055, 0.22, 5]} />
                  <meshStandardMaterial color={skin} roughness={0.6} />
                </mesh>
              </>
            )}
            {chaser && (
              <>
                <mesh position={[0, 0.05, -0.02]} scale={[1.03, 1, 1.0]}>
                  <sphereGeometry args={[0.315, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.6]} />
                  <meshStandardMaterial color={hair} roughness={0.9} />
                </mesh>
                <mesh position={[0, 0.22, -0.28]}>
                  <sphereGeometry args={[0.13, 8, 6]} />
                  <meshStandardMaterial color={hair} roughness={0.9} />
                </mesh>
                <mesh position={[0, 0.3, -0.32]}>
                  <sphereGeometry args={[0.055, 6, 5]} />
                  <meshBasicMaterial color="#f4bc3f" />
                </mesh>
              </>
            )}
            {/* Dizzy stars when caught */}
            {!chaser && (
              <group ref={starsRef} position={[0, 0.48, 0]} visible={false}>
                {[0, 1, 2].map((i) => {
                  const ang = (i / 3) * Math.PI * 2;
                  return (
                    <mesh key={i} position={[Math.cos(ang) * 0.3, Math.sin(ang * 2) * 0.05, Math.sin(ang) * 0.3]} rotation={[0.4, ang, 0.3]}>
                      <coneGeometry args={[0.055, 0.14, 5]} />
                      <meshBasicMaterial color="#ffd34b" />
                    </mesh>
                  );
                })}
              </group>
            )}
          </group>
        </group>

        {/* Arms */}
        {[(-1) as const, 1 as const].map((side) => (
          <group key={side} ref={setLimb(side < 0 ? 'shoL' : 'shoR')} position={[side * 0.3, 0.5, 0]}>
            <mesh scale={[1, 0.9, 1]}>
              <sphereGeometry args={[0.115, 8, 6]} />
              <meshStandardMaterial color={shirt} roughness={0.85} />
            </mesh>
            {!chaser && (
              <mesh position={[0, -0.09, 0]}>
                <cylinderGeometry args={[0.085, 0.09, 0.06, 8]} />
                <meshStandardMaterial color={tag.hex} roughness={0.8} />
              </mesh>
            )}
            <mesh position={[0, -0.16, 0]}>
              <capsuleGeometry args={[0.07, 0.17, 3, 7]} />
              <meshStandardMaterial color={chaser ? shirt : skin} roughness={0.85} />
            </mesh>
            <group ref={setLimb(side < 0 ? 'elbL' : 'elbR')} position={[0, -0.3, 0]}>
              <mesh position={[0, -0.13, 0]}>
                <capsuleGeometry args={[0.06, 0.16, 3, 7]} />
                <meshStandardMaterial color={skin} roughness={0.85} />
              </mesh>
              <mesh position={[0, -0.28, 0]} scale={[1, 0.85, 1]}>
                <sphereGeometry args={[0.075, 7, 5]} />
                <meshStandardMaterial color={skin} roughness={0.85} />
              </mesh>
              {chaser && side < 0 && (
                <group position={[-0.05, -0.3, 0.06]} rotation={[0.3, 0.2, 0.15]}>
                  <mesh>
                    <boxGeometry args={[0.3, 0.4, 0.03]} />
                    <meshStandardMaterial color="#8a5a33" roughness={0.85} />
                  </mesh>
                  <mesh position={[0, -0.01, 0.022]}>
                    <boxGeometry args={[0.24, 0.32, 0.012]} />
                    <meshStandardMaterial color="#fff8ea" roughness={0.9} />
                  </mesh>
                  <mesh position={[0, 0.16, 0.03]}>
                    <boxGeometry args={[0.1, 0.05, 0.02]} />
                    <meshStandardMaterial color="#c8ccd2" roughness={0.5} metalness={0.4} />
                  </mesh>
                </group>
              )}
            </group>
          </group>
        ))}
      </group>
    </group>
  );
}

export function idTagForProfile(profile: RunnerProfile): string {
  return YEAR_TAGS[profile.year].colorName.toUpperCase();
}
