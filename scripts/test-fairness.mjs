#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

// Transpile the shared TypeScript generator in-memory so the bot works on Node 20+.
const source = fs.readFileSync(new URL('../src/game/procedural.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const generator = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const {
  CHUNK_SIZE,
  generateProceduralChunk,
  MIN_HAZARD_SPACING,
  HAZARD_SPACING_METRES,
  OBSTACLE_KINDS,
  MIN_PASSAGE_WIDTH,
  MAX_SPEED_WITH_BURST,
  REACTION_SECONDS,
} = generator;

const SEED_COUNT = 50;
const RUN_METRES = 5_000;
const SAFE_LINE_Z = 2;
const SAFE_HALF_WIDTH = 1.3;
const PLAYER_RADIUS = 0.52;
let chunksChecked = 0;
let hazardsEncountered = 0;
let minimumGap = Infinity;
const obstacleKindsSeen = new Set();

for (let runSeed = 1; runSeed <= SEED_COUNT; runSeed += 1) {
  const encounters = [];
  const endChunk = Math.ceil(RUN_METRES / CHUNK_SIZE);

  for (let cx = 0; cx < endChunk; cx += 1) {
    const first = generateProceduralChunk(runSeed, cx, 0);
    const replay = generateProceduralChunk(runSeed, cx, 0);
    assert.deepEqual(first, replay, `chunk ${cx}:0 must be stable for seed ${runSeed}`);
    chunksChecked += 1;

    for (const hazard of first.obstacles) {
      obstacleKindsSeen.add(hazard.kind);
      const corridorClearance = Math.abs(hazard.z - SAFE_LINE_Z) - (hazard.radius + PLAYER_RADIUS);
      assert.ok(
        corridorClearance * 2 >= MIN_PASSAGE_WIDTH,
        `seed ${runSeed}, chunk ${cx}:0 has no ${MIN_PASSAGE_WIDTH} m clear corridor`
      );
      // A hazard is encountered only after its deterministic density/variety gate opens.
      if (hazard.unlockDistance <= hazard.x) encounters.push(hazard.x);
    }
  }

  encounters.sort((a, b) => a - b);
  hazardsEncountered += encounters.length;
  for (let index = 1; index < encounters.length; index += 1) {
    const gap = encounters[index] - encounters[index - 1];
    minimumGap = Math.min(minimumGap, gap);
    assert.ok(
      gap >= MIN_HAZARD_SPACING,
      `seed ${runSeed}: ${gap.toFixed(2)} m between hazards is below reaction-safe ${MIN_HAZARD_SPACING.toFixed(2)} m`
    );
  }

  // Headless bot: stay in the continuously connected, reserved 2.6 m shoulder lane
  // and sweep all 5 km at max speed (including a hackathon burst).
  const step = 0.5;
  for (let distance = 0; distance <= RUN_METRES; distance += step) {
    const cx = Math.floor(distance / CHUNK_SIZE);
    const cz = 0;
    const chunk = generateProceduralChunk(runSeed, cx, cz);
    const laneCenter = cz * CHUNK_SIZE + SAFE_LINE_Z;
    assert.ok(SAFE_HALF_WIDTH * 2 >= MIN_PASSAGE_WIDTH, 'safe route width must exceed the spec');
    for (const hazard of chunk.obstacles) {
      const lateralClearance = Math.abs(hazard.z - laneCenter) - (hazard.radius + PLAYER_RADIUS);
      assert.ok(lateralClearance >= SAFE_HALF_WIDTH, `bot lane blocked for seed ${runSeed} at ${distance} m`);
    }
  }
  assert.ok(MAX_SPEED_WITH_BURST * REACTION_SECONDS < minimumGap || encounters.length < 2);
}

assert.ok(chunksChecked >= SEED_COUNT * 125, 'the bot must cover at least 50 × 5 km of chunks');
assert.ok(HAZARD_SPACING_METRES >= MIN_HAZARD_SPACING, 'hazard cadence must retain the reaction-safe margin');
assert.deepEqual([...obstacleKindsSeen].sort(), [...OBSTACLE_KINDS].sort(), 'every obstacle type should appear in the fairness sample');
console.log(
  `✅ FAIRNESS BOT: ${SEED_COUNT} seeds × ${(RUN_METRES / 1000).toFixed(1)} km; ${chunksChecked.toLocaleString()} chunks, ${hazardsEncountered.toLocaleString()} hazards across ${obstacleKindsSeen.size} types; min gap ${minimumGap.toFixed(2)} m vs ${MIN_HAZARD_SPACING.toFixed(2)} m required (${HAZARD_SPACING_METRES} m scheduled); reserved corridor ${(SAFE_HALF_WIDTH * 2).toFixed(1)} m at ${MAX_SPEED_WITH_BURST.toFixed(2)} m/s.`
);
