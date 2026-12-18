# Runner animation, camera feedback, and crowd-pose spec

> **Superseded (2026-12-18):** the runner is now a fully procedural cute
> chibi avatar with layered jump/slide/stumble animation — see
> `src/game/README.md` and `src/game/RunnerAvatar.tsx`. The GLB plan below
> was never shipped (no character assets in the repo) and has been removed.
> The crowd now uses the merged three-student silhouette in
> `src/game/obstacleArt.ts` (510 tris, budgeted in `scripts/check-budget.mjs`).

## Scope implemented in this pass

`RunnerAvatar` retains its procedural low-poly version as the loading, missing-asset, error, and low-quality fallback. Optional skinned GLBs are now selected by profile and requested only after the run starts; actual Quaternius GLB files are not present in this checkout yet, so primitive rendering remains the visible behavior until the exports are added. The fallback gait has an explicit stance/swing cycle for each leg, speed-scaled cadence/stride, knee flexion, foot pitch, mild bounce, counter-swinging arms, and restrained lane lean.

The game simulation applies a 70 ms hitstop window at 5% simulation speed after a registered obstacle collision. The pause is measured against wall-clock time so it still expires when game elapsed time is nearly frozen. `FollowCamera` now eases its perspective FOV from 48° toward 56° as speed rises, briefly dips FOV during the existing hit-flash window, and adds a capped ±2° roll impulse while lane position is changing. Reduced-motion preference bypasses the camera easing as it does for position/look easing.

## Crowd static-pose swap (follow-up spec)

Keep `crowd` hazards in the existing pooled `InstancedMesh`; do not create one React mesh per obstacle or add a mixer. Replace only the `CapsuleGeometry` assigned to `geos.crowd` with one centered, static low-poly mid-stride runner silhouette, composed into a single `BufferGeometry` before the instanced mesh is created.

**Pose and proportions**

- Preserve present footprint and origin: feet at y=0, body center around y=0.62, total height about 1.25 world units. Keep the current instance placement at y=0.64 until visual review confirms the geometry's origin.
- Use a three-quarter running pose: one thigh forward, the opposite thigh back; bent lead knee, trailing heel lifted; opposite arm counter-swing. Keep arms and legs close enough to the body that adjacent obstacle lanes remain readable.
- Use chunky flat-shaded shapes (low-sided torso/head, tapered limbs, simple shoes), with one muted purple outfit material. No facial details, textures, hair variants, per-instance materials, shadows, or animation.
- Target 180–300 triangles for the complete silhouette, with one material and one draw call for the whole crowd pool. Assemble component solids into one geometry at initialization (for example with Three's `BufferGeometryUtils.mergeGeometries`), then dispose the temporary source geometries. Avoid a hierarchy of separate meshes: `InstancedMesh` can instance only one geometry/material pair.

**Budget and verification gates**

1. Keep the `crowd` pool in `proceduralDrawCalls` and retain the existing 12-call cap; expected draw-call delta is zero.
2. Update the `crowd` geometry used by `scripts/check-budget.mjs` to the actual static pose geometry (rather than `CapsuleGeometry`) so the procedural worst-case triangle audit remains truthful. Since this static geometry replaces rather than adds to the capsule, expected scene-triangle delta should be small; record measured old/new counts in the PR.
3. Run `npm run build`, `npm run budget`, and verify the crowd silhouette at all three lanes on a narrow mobile viewport. Check that instanced bounds still include the full pose and that instance transforms remain unchanged.
4. Keep the crowd change independent from player/chaser skinned assets: the latter now use optional GLB files with a primitive fallback, as documented in `docs/character-assets.md`. Any bundled GLBs still need measured triangle and gzip-budget review; preserve the fallback when tuning either tier.
