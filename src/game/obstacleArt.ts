import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ObstacleKind, PickupKind } from './procedural';

/**
 * Soft radial blob-shadow texture (canvas gradient). Shared by obstacle
 * shadows, trees, and the player/chaser contact shadows so grounding reads
 * soft and photographic instead of hard-edged discs. RGB is warm near-black;
 * the alpha falls off to zero at the rim.
 */
export function makeSoftShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(24, 18, 12, 0.62)');
    grad.addColorStop(0.55, 'rgba(24, 18, 12, 0.34)');
    grad.addColorStop(1, 'rgba(24, 18, 12, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Composed, vertex-coloured low-poly props for the runner.
 *
 * Each kind is merged into ONE BufferGeometry (meshoptimizer-style: merge
 * static parts, instance the result) so the whole pool stays a single draw
 * call while reading as a built prop instead of a primitive box. Colours are
 * baked into a per-vertex `color` attribute; one shared material renders all
 * painted pools.
 */

type Painted = THREE.BufferGeometry;

function paint(geo: THREE.BufferGeometry, hex: string): Painted {
  const flat = geo.index ? geo.toNonIndexed() : geo;
  const color = new THREE.Color(hex);
  const count = flat.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return flat;
}

function part(geo: THREE.BufferGeometry, hex: string, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): Painted {
  if (rx) geo.rotateX(rx);
  if (ry) geo.rotateY(ry);
  if (rz) geo.rotateZ(rz);
  geo.translate(x, y, z);
  return paint(geo, hex);
}

function box(w: number, h: number, d: number, hex: string, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): Painted {
  return part(new THREE.BoxGeometry(w, h, d), hex, x, y, z, rx, ry, rz);
}

function cyl(rt: number, rb: number, h: number, seg: number, hex: string, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): Painted {
  return part(new THREE.CylinderGeometry(rt, rb, h, seg), hex, x, y, z, rx, ry, rz);
}

function ball(r: number, hex: string, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1): Painted {
  const geo = new THREE.SphereGeometry(r, 6, 4);
  geo.scale(sx, sy, sz);
  geo.translate(x, y, z);
  return paint(geo, hex);
}

function merge(parts: Painted[]): Painted {
  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error('obstacleArt: geometry merge failed');
  parts.forEach((p) => p.dispose());
  return merged;
}

/* ---------------------------------- props ---------------------------------- */

const RED = '#d0452f';
const CREAM = '#f7ead0';
const WOOD = '#9a6238';
const WOOD_DARK = '#6e4525';
const STEEL = '#5d6670';
const STEEL_DARK = '#394048';

/** Striped road hurdle: red/white board, feet, reflectors. Width along X. */
function barrierGeo(): Painted {
  const parts: Painted[] = [];
  const slatW = 1.72 / 5;
  for (let i = 0; i < 5; i += 1) {
    parts.push(box(slatW - 0.015, 0.2, 0.07, i % 2 ? CREAM : RED, -0.86 + slatW * (i + 0.5), 0.66, 0));
  }
  parts.push(box(1.72, 0.1, 0.06, WOOD_DARK, 0, 0.44, 0));
  for (const sx of [-0.72, 0.72]) {
    parts.push(box(0.09, 0.6, 0.09, STEEL_DARK, sx, 0.3, 0));
    parts.push(box(0.34, 0.07, 0.5, STEEL_DARK, sx, 0.035, 0));
    parts.push(cyl(0.055, 0.055, 0.03, 8, '#ffd34b', sx, 0.66, 0.05, Math.PI / 2));
  }
  return merge(parts);
}

/** Park bench: slatted seat/back on iron sides. */
function benchGeo(): Painted {
  const parts: Painted[] = [];
  for (let i = 0; i < 3; i += 1) parts.push(box(1.72, 0.05, 0.16, WOOD, 0, 0.46, -0.16 + i * 0.19));
  for (let i = 0; i < 2; i += 1) parts.push(box(1.72, 0.14, 0.045, WOOD, 0, 0.72 + i * 0.24, -0.3 - i * 0.05, -0.22));
  for (const sx of [-0.78, 0.78]) {
    parts.push(box(0.07, 0.46, 0.55, STEEL_DARK, sx, 0.23, 0));
    parts.push(box(0.07, 0.62, 0.07, STEEL_DARK, sx, 0.72, -0.34, -0.22));
    parts.push(box(0.07, 0.05, 0.6, STEEL_DARK, sx, 0.68, 0.02));
  }
  return merge(parts);
}

/** Banner poles + crossbar + finials (the cloth itself is textured separately). */
function bannerFrameGeo(): Painted {
  const parts: Painted[] = [];
  for (const sx of [-1.32, 1.32]) {
    parts.push(cyl(0.045, 0.06, 2.7, 6, STEEL, sx, 1.35, 0));
    parts.push(cyl(0.16, 0.2, 0.08, 8, STEEL_DARK, sx, 0.04, 0));
    parts.push(ball(0.09, '#ffd34b', sx, 2.76, 0));
  }
  parts.push(cyl(0.035, 0.035, 2.72, 6, STEEL, 0, 2.62, 0, 0, 0, Math.PI / 2));
  return merge(parts);
}

/** One mini student figure (static), origin at feet, facing +Z. */
function miniStudent(x: number, z: number, ry: number, shirt: string, trousers: string, skin: string, hair: string): Painted {
  const parts: Painted[] = [];
  const push = (geo: Painted) => { geo.rotateY(ry); geo.translate(x, 0, z); parts.push(geo); };
  // Mid-stride legs + shoes.
  push(box(0.11, 0.42, 0.13, trousers, -0.09, 0.24, 0.1, 0.5));
  push(box(0.11, 0.42, 0.13, trousers, 0.09, 0.24, -0.1, -0.45));
  push(box(0.12, 0.08, 0.24, '#e8e2d2', -0.09, 0.05, 0.22, 0.2));
  push(box(0.12, 0.08, 0.24, '#c84c38', 0.09, 0.09, -0.2, -0.3));
  // Torso, counter-swing arms.
  push(box(0.36, 0.52, 0.26, shirt, 0, 0.68, 0, 0.12));
  push(cyl(0.045, 0.062, 0.38, 4, shirt, -0.24, 0.62, -0.1, -0.5));
  push(cyl(0.045, 0.062, 0.38, 4, skin, 0.24, 0.62, 0.1, 0.5));
  // Head + hair cap.
  push(ball(0.17, skin, 0, 1.08, 0.02));
  const hairGeo = new THREE.SphereGeometry(0.18, 6, 4, 0, Math.PI * 2, 0, Math.PI * 0.55);
  hairGeo.translate(0, 1.12, 0);
  push(paint(hairGeo, hair));
  return merge(parts);
}

/** Three-student crowd cluster (single instanced geometry). */
function crowdGeo(): Painted {
  return merge([
    miniStudent(-0.62, 0.05, 0.3, '#6c4b80', '#2e2a3a', '#a06a48', '#2b1d16'),
    miniStudent(0.02, -0.08, -0.15, '#3d6e8f', '#4a3b2c', '#8a5638', '#1f1712'),
    miniStudent(0.64, 0.04, 0.5, '#b35a3c', '#33455a', '#b07a52', '#3a261a'),
  ]);
}

/** Vendor cart: bin, wheels, handle, crate load and parasol stub. */
function cartGeo(): Painted {
  const parts: Painted[] = [];
  parts.push(box(1.25, 0.62, 0.85, '#7d8b74', 0, 0.72, 0));
  parts.push(box(1.33, 0.09, 0.93, STEEL_DARK, 0, 1.05, 0));
  parts.push(box(0.8, 0.34, 0.6, '#c78a4b', -0.15, 1.27, 0, 0, 0.15));
  parts.push(box(0.5, 0.26, 0.45, '#a86838', 0.42, 1.22, 0.1, 0, -0.3));
  for (const sx of [-0.55, 0.55]) {
    parts.push(cyl(0.27, 0.27, 0.09, 10, '#2c2c30', sx, 0.28, 0.46, 0, 0, Math.PI / 2));
    parts.push(cyl(0.09, 0.09, 0.12, 6, STEEL, sx, 0.28, 0.46, 0, 0, Math.PI / 2));
    parts.push(box(0.06, 0.45, 0.06, STEEL_DARK, sx, 0.22, -0.35));
  }
  parts.push(cyl(0.03, 0.03, 0.7, 6, STEEL, -0.5, 0.95, -0.72, 0.9));
  parts.push(cyl(0.03, 0.03, 0.7, 6, STEEL, 0.5, 0.95, -0.72, 0.9));
  parts.push(cyl(0.03, 0.03, 0.5, 6, STEEL_DARK, 0, 1.12, -0.98, 0, 0, Math.PI / 2));
  return merge(parts);
}

/** Puddle: layered discs with a bright ripple ring (transparent material). */
function puddleGeo(): Painted {
  const parts: Painted[] = [];
  const outer = new THREE.CircleGeometry(1.3, 12);
  outer.rotateX(-Math.PI / 2);
  parts.push(paint(outer, '#4f93a8'));
  const inner = new THREE.CircleGeometry(0.92, 11);
  inner.rotateX(-Math.PI / 2);
  inner.translate(0.12, 0.012, 0.08);
  parts.push(paint(inner, '#79c3d9'));
  const ring = new THREE.RingGeometry(0.42, 0.52, 14);
  ring.rotateX(-Math.PI / 2);
  ring.translate(-0.3, 0.02, -0.2);
  parts.push(paint(ring, '#cfeef7'));
  const glint = new THREE.CircleGeometry(0.2, 7);
  glint.rotateX(-Math.PI / 2);
  glint.translate(0.45, 0.022, -0.35);
  parts.push(paint(glint, '#eaf9ff'));
  return merge(parts);
}

/** Traffic cone: base, white band, squashed tip. */
function coneGeo(): Painted {
  const parts: Painted[] = [];
  parts.push(box(0.52, 0.05, 0.52, '#c85a2e', 0, 0.025, 0));
  parts.push(cyl(0.05, 0.3, 0.82, 9, '#ec743c', 0, 0.46, 0));
  parts.push(cyl(0.16, 0.215, 0.2, 9, '#fbf4e2', 0, 0.48, 0));
  parts.push(ball(0.055, '#ec743c', 0, 0.88, 0, 1, 0.7, 1));
  return merge(parts);
}

/** Delivery crate: planked box with frame battens and a diagonal brace. */
function crateGeo(): Painted {
  const parts: Painted[] = [];
  parts.push(box(0.92, 0.72, 0.92, '#c78a4b', 0, 0.36, 0));
  parts.push(box(0.98, 0.09, 0.98, WOOD_DARK, 0, 0.7, 0));
  parts.push(box(0.98, 0.09, 0.98, WOOD_DARK, 0, 0.05, 0));
  for (const sx of [-0.44, 0.44]) {
    parts.push(box(0.09, 0.66, 0.09, WOOD_DARK, sx, 0.37, -0.44));
    parts.push(box(0.09, 0.66, 0.09, WOOD_DARK, sx, 0.37, 0.44));
  }
  parts.push(box(1.06, 0.1, 0.04, WOOD, 0, 0.37, 0.48, 0, 0, 0.62));
  parts.push(box(1.06, 0.1, 0.04, WOOD, 0, 0.37, -0.48, 0, 0, -0.62));
  return merge(parts);
}

export type ObstacleVisualKind = Exclude<ObstacleKind, 'crate'> | 'crate' | 'bannerFrame';

export function buildObstacleGeometries(): Record<ObstacleVisualKind, Painted> {
  return {
    barrier: barrierGeo(),
    bench: benchGeo(),
    banner: (() => {
      const g = new THREE.BoxGeometry(2.42, 1.05, 0.06);
      g.translate(0, 2.02, 0);
      return g;
    })(),
    bannerFrame: bannerFrameGeo(),
    crowd: crowdGeo(),
    cart: cartGeo(),
    puddle: puddleGeo(),
    cone: coneGeo(),
    crate: crateGeo(),
  };
}

/* ---------------------------------- pickups --------------------------------- */

function starShape(points = 5, outer = 0.42, inner = 0.19): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function boltShape(): THREE.Shape {
  const pts: [number, number][] = [
    [0.14, 0.46], [-0.2, -0.02], [-0.02, -0.02], [-0.14, -0.46], [0.22, 0.06], [0.03, 0.06],
  ];
  const shape = new THREE.Shape();
  pts.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  return shape;
}

function extruded(shape: THREE.Shape, depth: number, hex: string): Painted {
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1 });
  geo.translate(0, 0, -depth / 2);
  return paint(geo, hex);
}

/** Gold campus coin: disc + raised rim + inner star. Faces +Z, spins on Y. */
function coinGeo(): Painted {
  const parts: Painted[] = [];
  parts.push(part(new THREE.CylinderGeometry(0.36, 0.36, 0.09, 10), '#ffc94d', 0, 0, 0, Math.PI / 2));
  parts.push(part(new THREE.TorusGeometry(0.3, 0.045, 4, 10), '#f5a623', 0, 0, 0.045));
  parts.push(part(new THREE.TorusGeometry(0.3, 0.045, 4, 10), '#f5a623', 0, 0, -0.045));
  const star = extruded(starShape(5, 0.17, 0.075), 0.1, '#ffe08a');
  parts.push(star);
  return merge(parts);
}

/** OD slip: stamped paper card. */
function odGeo(): Painted {
  const parts: Painted[] = [];
  parts.push(box(0.52, 0.68, 0.035, '#eaf7ff', 0, 0, 0, 0, 0, -0.08));
  parts.push(box(0.52, 0.12, 0.04, '#3f8fd2', 0, 0.27, 0.005, 0, 0, -0.08));
  parts.push(box(0.2, 0.2, 0.045, '#ff70c4', 0.1, -0.08, 0.01, 0, 0, -0.2));
  parts.push(box(0.36, 0.04, 0.045, '#5b7d94', -0.03, 0.05, 0.01, 0, 0, -0.08));
  parts.push(box(0.3, 0.04, 0.045, '#5b7d94', -0.06, -0.16, 0.01, 0, 0, -0.08));
  return merge(parts);
}

/** Club-event star badge. */
function clubGeo(): Painted {
  return merge([extruded(starShape(5, 0.44, 0.2), 0.12, '#ff70c4'), ball(0.11, '#ffd6ec', 0, 0, 0.07)]);
}

/** Hackathon bolt badge. */
function hackGeo(): Painted {
  return merge([extruded(boltShape(), 0.12, '#78f1a0')]);
}

export function buildPickupGeometries(): Record<PickupKind, Painted> {
  return { coin: coinGeo(), od: odGeo(), club: clubGeo(), hackathon: hackGeo() };
}

/* ------------------------------- route dressing ------------------------------ */

/** Single cheering student (instanced along landmark straights). */
export function cheerStudentGeometry(): Painted {
  return miniStudent(0, 0, 0, '#e8ddc4', '#40516b', '#a06a48', '#2b1d16');
}

/** Pennant flag: one triangle, origin at its top-left corner, hangs down -Y. */
export function pennantGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const verts = new Float32Array([0, 0, 0, 0.62, 0, 0, 0.31, -0.52, 0]);
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array([1, 1, 1, 1, 1, 1, 1, 1, 1]), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 1, 1, 1, 0.5, 0]), 2));
  geo.computeVertexNormals();
  return geo;
}

/** Bunting pole with finial ball. */
export function buntingPoleGeometry(): Painted {
  return merge([
    cyl(0.05, 0.07, 4.4, 6, '#6e4525', 0, 2.2, 0),
    ball(0.11, '#ffd34b', 0, 4.45, 0),
    cyl(0.22, 0.26, 0.12, 8, '#394048', 0, 0.06, 0),
  ]);
}

/** Start/finish arch frame (pillars, beam, balloon clusters) — width along X. */
export function startArchGeometry(): Painted {
  const parts: Painted[] = [];
  for (const sx of [-3.4, 3.4]) {
    parts.push(box(0.42, 4.6, 0.42, '#4a1c73', sx, 2.3, 0));
    parts.push(box(0.62, 0.3, 0.62, '#ffd34b', sx, 0.15, 0));
    parts.push(box(0.56, 0.22, 0.56, '#ffd34b', sx, 4.55, 0));
  }
  parts.push(box(7.4, 0.5, 0.4, '#4a1c73', 0, 4.85, 0));
  parts.push(box(7.4, 0.12, 0.44, '#ffd34b', 0, 4.58, 0));
  const balloonColors = ['#ff6b57', '#ffd34b', '#6bcbef', '#ff8fd2', '#7be495'];
  [-3.4, 3.4].forEach((sx, side) => {
    for (let i = 0; i < 4; i += 1) {
      const bx = sx + (side === 0 ? 0.1 : -0.1) * (i + 1);
      const by = 4.1 - i * 0.42;
      parts.push(ball(0.3, balloonColors[(i + side) % balloonColors.length], bx, by, 0.28, 1, 1.18, 1));
      parts.push(part(new THREE.ConeGeometry(0.07, 0.14, 5), balloonColors[(i + side) % balloonColors.length], bx, by - 0.38, 0.28, Math.PI));
    }
  });
  for (let i = 0; i < 5; i += 1) {
    parts.push(ball(0.26, balloonColors[i % balloonColors.length], -2 + i, 5.32, 0, 1, 1.15, 1));
  }
  return merge(parts);
}

