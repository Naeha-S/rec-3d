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
  getRoutePoseAtDistance,
  minimumHazardSpacing,
} from '../src/game/circuits';
import { advancePathCursor } from '../src/game/pathMovement';
import {
  HAZARD_SPACING_METRES,
  MAX_SPEED_WITH_BURST,
  OBSTACLE_KINDS,
  REACTION_SECONDS,
} from '../src/game/procedural';
import {
  buildCampusPathField,
  isCampusPathMoveClear,
  isCampusPathPointClear,
  PLAYER_RADIUS,
} from '../src/game/world';
import type { CircuitRoute } from '../src/game/circuits';

const campus = JSON.parse(fs.readFileSync('public/campus.json', 'utf8'));
const graph = buildPathGraph(campus);
const pathField = buildCampusPathField(campus);
const circuitSet = buildCircuitSet(campus, graph);
const SEED_COUNT = 50;
const collisionMargin = PLAYER_RADIUS + 0.3 + 0.08;
const seenKinds = new Set<string>();
const selectedCircuits = new Set<number>();
let totalHazards = 0;
let totalPickups = 0;
let minimumObservedGap = Infinity;

assert.equal(circuitSet.circuits.length, 3, 'REC RUN must keep exactly three authored circuits.');
assert.ok(HAZARD_SPACING_METRES >= minimumHazardSpacing(), 'event spacing must retain the max-speed reaction buffer.');
assert.ok(minimumHazardSpacing() >= MAX_SPEED_WITH_BURST * REACTION_SECONDS, 'the route spacing includes a full reaction window.');

function validateRoute(route: CircuitRoute) {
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
  for (let index = 0; index < route.nodeIndices.length - 1; index += 1) {
    const from = route.nodeIndices[index];
    const to = route.nodeIndices[index + 1];
    assert.ok(graph.adj[from].some((edge) => edge.to === to), `${route.id} leaves the surveyed graph.`);
    assert.ok(isCampusPathMoveClear(...graph.nodes[from], ...graph.nodes[to], pathField), `${route.id} has an unsafe path edge.`);
  }
  for (let distance = 0; distance < route.length; distance += 10) {
    for (const lane of [-1, 0, 1] as const) {
      const pose = getRoutePoseAtDistance(graph, pathField, route, distance, lane);
      assert.ok(pose && isCampusPathPointClear(pose.x, pose.z, pathField), `${route.id} lane ${lane} leaves the mapped path at ${distance} m.`);
    }
  }

  // Sweep a control lane through every edge: the route cursor must only follow the authored node sequence.
  let cursor = {
    fromNode: route.nodeIndices[0],
    toNode: route.nodeIndices[1],
    progress: 0,
    turnBlendIn: route.turnBlendIns[0],
  };
  let routeIndex = 0;
  let walked = 0;
  let frame = 0;
  while (walked < route.length + 1) {
    const lane = ([-1, 0, 1] as const)[frame % 3];
    const advance = advancePathCursor(
      graph,
      pathField,
      cursor,
      lane,
      Math.min(1, route.length - walked),
      route.nodeIndices,
      routeIndex
    );
    assert.ok(advance.distance > 0, `${route.id} stalled at ${walked.toFixed(1)} m.`);
    walked += advance.distance;
    cursor = advance.cursor;
    routeIndex = advance.routeIndex;
    assert.equal(cursor.fromNode, route.nodeIndices[routeIndex]);
    assert.equal(cursor.toNode, route.nodeIndices[routeIndex + 1]);
    if (advance.routeComplete) break;
    frame += 1;
  }
  assert.ok(Math.abs(walked - route.length) < 0.05, `${route.id} did not finish at its gate node.`);
}

for (const circuit of circuitSet.circuits) {
  assert.equal(circuit.nodeIndices[0], circuit.nodeIndices.at(-1), `${circuit.id} must close at the gate.`);
  assert.ok(circuit.length >= 700 && circuit.length <= 1800, `${circuit.id} is outside the designed lap range.`);
  validateRoute(circuit);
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
    const first = getCircuitHazards(runSeed, route, graph, pathField, instance);
    const replay = getCircuitHazards(runSeed, route, graph, pathField, instance);
    assert.deepEqual(first, replay, `${route.id} hazard placement must be deterministic for seed ${runSeed}.`);
    const hazards = [...first].sort((a, b) => a.routeDistance - b.routeDistance);
    totalHazards += hazards.length;
    for (let index = 0; index < hazards.length; index += 1) {
      const hazard = hazards[index];
      seenKinds.add(hazard.kind);
      assert.ok(isCampusPathPointClear(hazard.x, hazard.z, pathField), `${hazard.id} was placed off a mapped road.`);
      assert.ok(hazard.routeDistance >= 48, `${hazard.id} breaks the gate warm-up.`);
      if (index > 0) {
        const gap = hazard.routeDistance - hazards[index - 1].routeDistance;
        minimumObservedGap = Math.min(minimumObservedGap, gap);
        assert.ok(gap >= HAZARD_SPACING_METRES, `${route.id} has a ${gap.toFixed(2)} m hazard gap.`);
      }
      const alternateLanes = ([-1, 0, 1] as const).filter((lane) => lane !== hazard.lane);
      for (const lane of alternateLanes) {
        const pose = getRoutePoseAtDistance(graph, pathField, route, hazard.routeDistance, lane);
        assert.ok(pose && Math.hypot(pose.x - hazard.x, pose.z - hazard.z) >= hazard.radius + collisionMargin,
          `${hazard.id} blocks its clear lane ${lane}.`);
      }
    }

    const pickups = getCircuitPickups(runSeed, route, graph, pathField, instance);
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
  `✅ CIRCUIT FAIRNESS: ${completedRuns} seeds × 3 fixed circuits; ${totalHazards.toLocaleString()} road-aligned hazards across ${seenKinds.size} types, ${totalPickups.toLocaleString()} pickups; min gap ${minimumObservedGap.toFixed(2)} m vs ${minimumHazardSpacing().toFixed(2)} m required; ${HAZARD_SPACING_METRES} m scheduled at ${MAX_SPEED_WITH_BURST.toFixed(2)} m/s burst speed.`
);
