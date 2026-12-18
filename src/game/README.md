# REC RUN — game architecture (2026-12-18 overhaul)

The runner was rebuilt as a chapter-based, level-feel endless runner on the
real REC roads. Only game files changed (`src/App.tsx` runner section,
`src/game/*`); the campus map (`CampusMap`, `src/scene/*`, `src/logic/*`,
`src/ui/*`, `index.css`) is untouched.

## Files

| File | Role |
| --- | --- |
| `src/App.tsx` (CampusRunner) | Simulation loop, input buffering, combo/near-miss judging, countdown, HUD + menus |
| `src/game/GameWorld.tsx` | Chase/intro/countdown camera, streamed props, route ribbon, arch + bunting + cheer crowd, particle FX |
| `src/game/RunnerAvatar.tsx` | Cute chibi runner + Student Care chaser, layered procedural animation |
| `src/game/obstacleArt.ts` | Merged vertex-coloured prop geometries (one instanced pool per kind) |
| `src/game/run.css` | All runner UI styling (imported after `index.css`, scoped to `.run-*`) |
| `src/game/music.ts` | Procedural WebAudio band + synthesized SFX |
| `src/game/circuits.ts`, `pathMovement.ts`, `world.ts`, `procedural.ts` | Unchanged: surveyed circuits, hazard/pickup fairness (26 m cadence) |

## Game feel systems

- **Countdown start**: camera sweeps from a front three-quarter menu view
  around to the chase position while 3·2·1 pops; Space/Enter skips.
- **Input**: 160 ms jump/slide buffering, slide mid-air = slam, lane-change
  lean + camera roll, landing squash/dip, stumble shake + 70 ms hitstop.
- **Combo**: clean passes, coins and adjacent-lane near-misses build a
  ×2–×5 multiplier (bar drains in 4 s); stumbles break the chain.
- **Chapters**: each circuit is a chapter with a progress track, landmark
  dots, cheering students + bunting + confetti at every landmark, and a
  chapter-complete celebration at the loop.
- **Presentation (AAA pass)**: the world is the hero — HUD is text + hairlines
  only (small emblem, plain score/distance, thin chapter progress, coin +
  icon tools, small horizontal Student Care meter, one-line landmark hint,
  translucent circular touch controls, borderless toasts, subtle permanent
  vignette). The run is lit at golden hour (16:33) with nearer warm fog for
  atmospheric depth; blob shadows use a soft radial-gradient texture;
  portrait phones get a wider/higher chase framing; REC banners hang from
  the bunting poles. Purple/gold are accents now, not panels.
- **Student Care**: small horizontal proximity meter, red danger vignette under
  40 %, and the senior chaser visibly grows as the gap closes.

## Techniques borrowed from the reference repos

- **ozz-animation** — layered animation thinking, implemented procedurally:
  a base locomotion cycle with damped additive layers (jump tuck, slide,
  land squash, stumble wobble, lane/turn lean) plus spring-lagged secondary
  motion (ponytail, backpack, ribbon, head bobble). No skeletal clips or
  GLB assets required (the previous optional GLBs never shipped).
- **recastnavigation** — corridor guidance: the glowing dashed ribbon is the
  circuit centreline corridor sampled through the existing path graph
  (`getRoutePoseAtDistance`), locked to travel distance so speed is readable.
- **Terrain3D (TokisanGames)** — heightfield discipline: every grounded prop
  (ribbon, arch, cheering students, particles) samples the SRTM elevation
  grid via `sampleWorldHeight`.
- **meshoptimizer** — merge static parts, instance the result, measure:
  each obstacle/pickup kind is one merged geometry in one pooled draw call;
  triangle counts are measured and enforced by `scripts/check-budget.mjs`
  (163,240 / 165,000 tris, 25 pooled calls, 350.8 / 400 KB gzipped JS).
- **gamedev-skills/awesome-gamedev-agent-skills** — game-feel checklist
  (anticipation, squash & stretch, FOV kick, hitstop, particles, layered
  audio) applied systematically instead of ad-hoc tweaks.

## Controls

←/→ or A/D lanes · ↑/W/Space/tap jump · ↓/S slide · slide mid-air slams ·
Esc/P pause · swipe on touch.

## Device identity & leaderboard (`src/profile/identity.ts`)

No accounts: the browser mints a stable device id on first visit and the
player claims a runner name **once** — it is then locked to that device
(there is deliberately no rename flow; clearing site data is the only
reset). The map never asks for a name; the username is step 1 of the
setup wizard (skippable — guests play and file runs as "Guest").
Every caught run is filed via `submitRun()` — stored locally
(`rec3d:runs`, cap 120) and POSTed to `/api/stats` (`type:'run'`), which
keeps a KV sorted set (`rec3d:leaderboard`, trimmed to top 500).
`src/ui/Leaderboard.tsx` merges the global board with this device's runs
so your scores always show, even offline/on static hosting. Setup is a
3-step wizard (name → persona → ID colour); personas are The Sprinter,
The Speedster, and **Aadhi** — the blackbuck mascot statue in front of
A Block, rendered in bronze stone with horns. Ranks buttons live in the
setup panel, the game top bar, the caught overlay, and the map toolbar.
