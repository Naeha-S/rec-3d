# Rigged student avatar export and runtime fallback

The runtime has an optional GLB path at `public/characters/student-f.glb` and `public/characters/student-m.glb`. Those files are not checked into this checkout yet. Until they are supplied, the game continues to use the procedural avatar; missing or invalid GLBs are caught and also fall back cleanly. The streamed radius is reduced to one cell and the triangle gate is rebased to 165k with a reserved 3k for both characters; the budget checker still enforces the 12-call pool limit.

## Blender clip-strip/export step

Prepare one `.blend` per presentation. Import the Quaternius character and its animation clips, retarget the clips onto that character's armature, and verify the armature names match across the four actions. Before export:

- Apply transforms and normalize the rig so it is upright, faces local **+Z**, rests at ground level, and is about 2.1 Blender units tall.
- Keep only one skinned student body (or modular parts sharing the same armature). Rename the Principled materials exactly `shirt`, `trousers`, `shoe`, `skin`, and `hair`; the runtime clones materials per character, recolors the first three by profile, and leaves skin/hair authored.
- Place the chest/tag area around local `y=1.39`, facing +Z. The runtime adds one small REC ID plane at that location; the tag is a generated texture, so no extra image asset is required.
- Keep the combined skinned body at or below 1,500 triangles per character (and every individual mesh below that cap). The exporter reports component and total counts and fails over either limit; this keeps the two-instance reserve at 3,000 triangles.
- Remove root translation from the clips (in-place run); the game owns world position. Name/map the four clips `run`, `jump`, `roll`, `stumble`.

With Blender installed, run from the repository root after preparing the source blend:

```sh
blender --background student-m.blend --python scripts/export_student_glb.py -- \
  --armature Armature --output public/characters/student-m.glb \
  --map run=Run --map jump=Jump --map roll=Slide --map stumble=Stumble
```

Replace the right-hand action names with the exact names in the Action Editor. Repeat from the women's prepared blend, outputting `student-f.glb`. The script strips all non-selected actions from the in-memory export scene, writes GLB without saving over the source `.blend`, and exports each selected action as its own animation.

Install `gltfpack` and optionally compress each GLB:

```sh
npx gltfpack -i public/characters/student-m.glb -o public/characters/student-m.opt.glb -cc -tc
mv public/characters/student-m.opt.glb public/characters/student-m.glb
npx gltfpack -i public/characters/student-f.glb -o public/characters/student-f.opt.glb -cc -tc
mv public/characters/student-f.opt.glb public/characters/student-f.glb
```

Check the result with `npx gltf-transform inspect public/characters/student-m.glb` (and the matching `student-f` path), then run `npm run build` and `npm run budget`. Keep the two GLBs in the app's public assets if they are intended to ship; the service worker precaches them opportunistically and does not fail installation when either file is absent.

## Runtime behavior

- While onboarding, paused, caught, or low-quality, render the procedural articulated avatar only.
- After the player starts, use `SkeletonUtils.clone` for independent skeletons and one mixer per character. The model request is therefore deferred until a selected profile begins play.
- Cross-fade the canonical actions: `run`, `jump`, `roll` (slide), `stumble`. Run cadence follows speed. The chaser uses the same selected model with its own mixer/material clones/tag and spatial gap.
- If a GLB is missing or fails to parse, Suspense/error-boundary fallback shows the primitive avatar rather than breaking the run. `FrameTimeMonitor` flips both instances back to primitives on the low-quality tier.
- Skinned meshes disable frustum culling to avoid bind-pose bounds popping during the run. Geometry remains shared with the cached source; per-instance materials are cloned and disposed independently.
