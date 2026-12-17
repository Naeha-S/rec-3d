import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildPathGraph } from '../src/logic/route';
import {
  buildCircuitSet,
  buildOpeningRoute,
  chooseNextCircuitIndex,
  chooseStartingCircuitIndex,
  getCircuitHazards,
  getCircuitLandmarkState,
  getCircuitPickups,
  type CircuitRoute,
} from '../src/game/circuits';
import { MAX_SPEED_WITH_BURST, OBSTACLE_KINDS } from '../src/game/procedural';
import { buildCampusPathField, isCampusPathPointClear, PLAYER_RADIUS } from '../src/game/world';
import { buildTrack, sampleTrack, type Track } from '../src/game/track';

const campus = JSON.parse(fs.readFileSync('public/campus.json', 'utf8'));
const graph = buildPathGraph(campus);
const pathField = buildCampusPathField(campus);
const circuitSet = buildCircuitSet(campus, graph);
const routes = [
  ...circuitSet.circuits,
  ...circuitSet.circuits.map((_, index) => buildOpeningRoute(graph, circuitSet, index)),
];
const tracks = new Map<string, Track>();
const SEED_COUNT = 50;
const seenKinds = new Set<string>();
const selectedCircuits = new Set<number>();
let totalHazards = 0;
let totalPickups = 0;
let minimumObservedGap = Infinity;
let maximumObservedGap = 0;

const expectedRouteLandmarks: Record<string, string[]> = {
  'north-circuit': ['A BLOCK', 'GARDEN ROAD', 'TRANSPORT ROAD'],
  'west-spine': ['A BLOCK', 'WORKSHOP AVENUE', 'MAIN SPINE'],
  'south-campus-loop': ['WEST CAMPUS', 'HOSTEL ROAD', 'EAST CAMPUS ROAD'],
};
const expectedCircuitLandmarks: Record<string, string[]> = {
  'north-circuit': ['main-gate', 'a-block-fountain', 'tech-lounge', 'rec-transport'],
  'west-spine': ['main-gate', 'rec-cafe', 'workshop-lab-1', 'rec-mart', 'a-block', 'tech-lounge', 'rec-transport'],
  'south-campus-loop': ['main-gate', 'rec-cafe', 'aadhi-statue', 'boys-hostel', 'ladies-hostel-3', 'j-block', 'a-block'],
};

assert.equal(circuitSet.circuits.length, 3, 'REC RUN must keep exactly three authored circuits.');
assert.ok(MAX_SPEED_WITH_BURST === 19.2, 'burst speed should reflect the 16 m/s cap × 1.2 multiplier.');

function validateRoute(route: CircuitRoute, track: Track) {
  assert.ok(route.nodeIndices.length > 2, `${route.id} should have a complete route.`);
  assert.ok(route.landmarkCues.length >= 3, `${route.id} needs circuit-specific landmarks.`);
  assert.equal(new Set(route.landmarkCues.map((cue) => cue.id)).size, route.landmarkCues.length, `${route.id} repeats a landmark cue.`);
  for (let index = 0; index < route.landmarkCues.length; index += 1) {
    const cue = route.landmarkCues[index];
    assert.ok(cue.routeDistance >= 0 && cue.routeDistance < route.length, `${cue.name} is outside ${route.id}.`);
    if (index > 0) assert.ok(cue.routeDistance > route.landmarkCues[index - 1].routeDistance, `${route.id} landmark order is not increasing.`);
    const state = getCircuitLandmarkState(route, cue.routeDistance + 0.01);
    assert.equal(state?.current.id, cue.id, `${route.id} should mark ${cue.name} as reached.`);
  }
  const wrapState = getCircuitLandmarkState(route, route.length - 0.1);
  assert.equal(wrapState?.next.id, route.landmarkCues[0].id, `${route.id} should cue the gate after the loop.`);
  assert.ok((wrapState?.nextDistance ?? 0) > 0, `${route.id} should keep a positive wrap distance.`);

  // Check each baked track at finer than lookup-table spacing and at every fixed lane center.
  for (let distance = 0; distance < track.length; distance += 0.25) {
    for (const lane of [-1, 0, 1] as const) {
      const pose = sampleTrack(track, distance, lane);
      assert.ok(isCampusPathPointClear(pose.x, pose.z, pathField), `${route.id} lane ${lane} leaves the mapped path at ${distance.toFixed(2)} m.`);
    }
  }
  if (!route.isOpening) {
    assert.deepEqual(route.landmarks, expectedRouteLandmarks[route.id], `${route.id} authored landmark order changed.`);
    assert.deepEqual(route.landmarkCues.map((cue) => cue.id), expectedCircuitLandmarks[route.id], `${route.id} landmark cue order changed.`);
    assert.equal(track.closed, true, `${route.id} should bake as a closed track.`);
    assert.equal(route.nodeIndices[0], route.nodeIndices.at(-1), `${route.id} must close at the gate.`);
  } else {
    assert.equal(track.closed, false, `${route.id} opening approach must remain an open track.`);
  }
}

for (const route of routes) {
  const track = buildTrack(route.nodeIndices, graph, pathField, route.id);
  tracks.set(route.id, track);
  validateRoute(route, track);
  console.log(
    `TRACK ${route.id}: worst lateral excursion ${track.diagnostics.worstExcursionBefore.toFixed(2)} m before smoothing → ${track.diagnostics.worstExcursionAfter.toFixed(2)} m after smoothing (${track.diagnostics.smoothingPasses} local passes).`
  );
}

for (const circuit of circuitSet.circuits) {
  assert.ok(circuit.length >= 700 && circuit.length <= 1800, `${circuit.id} is outside the designed lap range.`);
}

let completedRuns = 0;
for (let runSeed = 1; runSeed <= SEED_COUNT; runSeed += 1) {
  const initialIndex = chooseStartingCircuitIndex(runSeed, circuitSet.circuits.length);
  selectedCircuits.add(initialIndex);
  const opening = buildOpeningRoute(graph, circuitSet, initialIndex);
  assert.equal(getCircuitLandmarkState(opening, 0)?.current.id, 'opening-start', 'the opening route should identify its start line.');
  assert.equal(getCircuitLandmarkState(opening, 0)?.next.id, 'highway-entrance', 'the first opening cue should be the entrance arch.');
  const routePlan: { route: CircuitRoute; instance: number }[] = [
    { route: opening, instance: 0 },
    ...circuitSet.circuits.map((route) => ({ route, instance: 1 })),
  ];
  let previousIndex = initialIndex;
  for (let completion = 1; completion <= 12; completion += 1) {
    const nextIndex = chooseNextCircuitIndex(runSeed, previousIndex, completion, circuitSet.circuits.length);
    assert.notEqual(nextIndex, previousIndex, `seed ${runSeed} repeated a circuit immediately.`);
    previousIndex = nextIndex;
  }

  for (const { route, instance } of routePlan) {
    const track = tracks.get(route.id)!;
    const first = getCircuitHazards(runSeed, route, track, instance);
    const replay = getCircuitHazards(runSeed, route, track, instance);
    assert.deepEqual(first, replay, `${route.id} hazard placement must be deterministic for seed ${runSeed}.`);
    const hazards = [...first].sort((a, b) => a.trackDistance - b.trackDistance);
    totalHazards += hazards.length;
    for (let index = 0; index < hazards.length; index += 1) {
      const hazard = hazards[index];
      seenKinds.add(hazard.kind);
      assert.ok(isCampusPathPointClear(hazard.x, hazard.z, pathField), `${hazard.id} was placed off a mapped road.`);
      assert.ok(hazard.trackDistance >= 48, `${hazard.id} breaks the gate warm-up.`);
      if (index > 0) {
        const gap = hazard.trackDistance - hazards[index - 1].trackDistance;
        minimumObservedGap = Math.min(minimumObservedGap, gap);
        maximumObservedGap = Math.max(maximumObservedGap, gap);
        assert.ok(gap >= 14 - 1e-6 && gap <= 32 + 1e-6, `${route.id} has a ${gap.toFixed(2)} m hazard gap outside the 14–32 m cadence.`);
      }

      const alternatives = ([-1, 0, 1] as const).filter((lane) => lane !== hazard.lane);
      const clearAlternative = alternatives.find((alternative) => {
        for (let offset = -3; offset <= 3.001; offset += 0.25) {
          const pose = sampleTrack(track, hazard.trackDistance + offset, alternative);
          if (!isCampusPathPointClear(pose.x, pose.z, pathField)) return false;
          if (Math.hypot(pose.x - hazard.x, pose.z - hazard.z) < hazard.radius + PLAYER_RADIUS + 0.3) return false;
        }
        return true;
      });
      assert.ok(clearAlternative !== undefined, `${hazard.id} must leave one safe alternative lane for at least 6 m.`);
    }

    const pickups = getCircuitPickups(runSeed, route, track, instance);
    totalPickups += pickups.length;
    for (const pickup of pickups) {
      assert.ok(isCampusPathPointClear(pickup.x, pickup.z, pathField), `${pickup.id} was placed off the circuit.`);
    }
  }
  completedRuns += 1;
}

assert.equal(seenKinds.size, OBSTACLE_KINDS.length, 'all hazard silhouettes should appear across the route sample.');
assert.equal(selectedCircuits.size, circuitSet.circuits.length, 'all three circuits should be selectable.');
console.log(
  `✅ CIRCUIT FAIRNESS: ${completedRuns} seeds × 3 fixed circuits; ${totalHazards.toLocaleString()} deterministic hazards across ${seenKinds.size} types, ${totalPickups.toLocaleString()} pickups; cadence ${minimumObservedGap.toFixed(2)}–${maximumObservedGap.toFixed(2)} m (14–32 m) at ${MAX_SPEED_WITH_BURST.toFixed(2)} m/s burst speed.`
);
