# REC RUN + REC 3D — Rajalakshmi Engineering College (Thandalam)

**REC RUN** is a campus-path endless runner set on the real Rajalakshmi Engineering College campus in Thandalam, Chennai (`13.0088° N, 80.0036° E`). Runner movement stays on the surveyed road and walkway network, while the full interactive **REC 3D campus map** remains available from the header. Both experiences share the measured roads, building footprints, landscape, and terrain.

The site opens on the full interactive **REC 3D campus map**; a compact **PLAY REC RUN** button takes visitors to the runner, which can return to the map from its header. Built with **Vite + React + TypeScript**, **Three.js / `@react-three/fiber` / `@react-three/drei`**, **Tailwind CSS**, and **`zod`**. Campus geometry is loaded from [`public/campus.json`](public/campus.json) and rendered procedurally—no external `.glb` downloads or API keys. The 3D experience uses midday lighting, terrain-aware elevation, instanced foliage, and a reduced-rendering mode (no real-time shadows or post-processing) to keep the runner responsive on phones.

### REC RUN — Campus Endless Runner

Choose a gender presentation and year before starting. The opening run starts just outside the REC entrance arch, with a compact score/coin HUD and Student Care pursuing from behind. The year sets the player's ID tag: **brown for year 1, red for year 2, yellow for year 3, and green for year 4**. The runner follows one of three fixed, closed circuits—**North Circuit**, **West Spine**, or **South Campus**—over surveyed campus roads. Each completed lap switches to a different circuit; the route stays authored while left/right steers between the **left, center, and right** path positions, with no grass shortcuts.

| Action | Touch | Keyboard |
| :--- | :--- | :--- |
| Change lane | Tap left/right buttons or swipe left/right | Tap `←` / `→` or `A` / `D` |
| Jump | Tap or swipe up | `↑`, `W`, or `Space` |
| Slide | Swipe down | `↓` or `S` |
| Pause | Pause button | `Esc` or `P` |
| Restart after a run | Run it back | `Space` or `Enter` |

Barricades, benches, exam banners, crowds, carts, puddles, traffic cones, and delivery crates are placed on the selected route; hazards arrive on a **26 m cadence**, preserve a clear alternate lane, and leave about **2 m beyond the 0.9-second reaction distance** at max burst pace. Coins, **OD slips** (one close-call cover), **club events** (2× score), and **hackathons** (speed bursts) sit on riskier lines. Circuit-specific landmark cues call out the next campus stop. Student Care closes the gap after stumbles as the pace ramps to its cap; difficulty then plateaus for long runs. Best score and distance are saved locally when browser storage is available.

### Standalone Blender Script (`rec_campus_blender.py`)
Want to render high-resolution Cycles/EEVEE stills or flythroughs in Blender?
1. Open **Blender 3.6 or 4.x** → **Scripting** tab → **Open** [`rec_campus_blender.py`](rec_campus_blender.py) → **Run Script (`Alt + P`)**.
2. Press **`Numpad 0`** to jump into `REC_Aerial_Camera` (all 8 campus collections, materials, Nishita sky, and sun lighting are generated automatically with zero external file dependencies).

---

## Guided Tour & Campus Preview

![9-Stop Guided Tour Recording](docs/tour-preview.gif)

- **Full HD Tour Recording (1280×720 VP9 WebM):** [`docs/tour.webm`](docs/tour.webm)

### Four Times of Day (Solar Formula @ `13.0088° N, 80.0036° E`)

| **06:45 IST — Dawn** | **12:30 IST — Midday** |
| :---: | :---: |
| ![Morning 06:45 IST](docs/screenshots/01-morning.png) | ![Midday 12:30 IST](docs/screenshots/02-noon.png) |
| **17:33 IST — Golden Hour** | **21:00 IST — Night Mode** |
| ![Golden Hour 17:33 IST](docs/screenshots/03-golden-hour.png) | ![Night 21:00 IST](docs/screenshots/04-night.png) |

### Room Search + A\* Walking Route & 360 px Mobile Layout

| **`"ECE HoD"` Search + A\* Route (`239 m · ~3 min`)** | **Responsive `360 px` Mobile Viewport** |
| :---: | :---: |
| ![Search and A* Walking Route](docs/screenshots/05-search-and-route.png) | ![360px Mobile Layout](docs/screenshots/06-mobile-360px.png) |

---

## Key Features

- **37 Authentic Campus Structures & 144 Searchable Rooms/Labs:** Exact physical heights (`height_m`) and floor counts (`levels`) across Academic blocks (`A Block` 12 m/3F with 3D red `"RAJALAKSHMI ENGINEERING COLLEGE"` rooftop sign, striped cylindrical rotundas & north Fountain loop, `B Block` 18 m/5F, `C Block` 14 m/3F, `D Block` 30 m/8F, `I Block` 20 m/5F, `J Block & Library` 16 m/4F, `Idea Factory` 15 m/2F, `Workshop Lab 1` & `Workshop Lab 2` 9 m/1F, `TPT Dept & EB Block` 16 m/4F, `Tech Lounge`), all 5 Hostels (`Boys Hostel` 26 m/7F, `Teachers Hostel` 26 m/7F, `Emerald` 25 m/7F, `Ladies Hostel 3` 24 m/6F, `Ruby` 20 m/5F), custom architectural landmarks (`Main Security Gate` arch, Blackbuck `Aadhi Statue` roundabout, 3-step `White Stairs`, open-pavilion `Hut Cafe`, square red `Maggi Hotspot`, `Garden Cafe · 6th Sense Garden`, high-bay `REC Cafe` & `Indoor Auditorium` sheds, enclosed `Swimming Pool Complex`), and the 4 courts (including the elevated `Basketball Court` & all-around fenced side court) bordering the grassy central ground.
- **Dense Vertex-Colored Instanced Foliage (`1,175` Trees across 4 Prototypes) & Campus Furniture (`111` Lamps, `81` Benches & Bins):** Tropical crowns, spreading rain trees, coconut/palmyra palms, and ornamental shrubs rendered via `THREE.InstancedMesh` alongside instanced street lights, wooden benches, and trash cans across campus avenues, courts, and plazas.
- **Architectural-Model Post-Processing (`PostFX.tsx`):** `EffectComposer` + `RenderPass` + `UnrealBloomPass` + `OutputPass` scaled automatically by quality tier (`off` on low, `0.5×` bloom buffer on medium, `0.85×` bloom + `4× MSAA` `HalfFloatType` target on high) for crisp daylight highlights and warm night glow on windows, street lamps, and rooftop signage.
- **Instant Room & HoD Search (`Ctrl+K`):** Sub-50 ms fuzzy search across all blocks, HoD cabins (`"ECE HoD"`), seminar halls (`"Purple Hall"`), labs (`"TIFAC-CORE"`, `"ISAAC ASIMOV"`, `"Fluid Mechanics"`), and hostels with full keyboard navigation (`↑`/`↓`, `Enter` flies & routes, `Esc` closes).
- **Terrain-Aware A\* Pedestrian Routing:** Weighted shortest-path graph over all 53 connected campus roads (including the northern A-Block Fountain carriageway and the `Garden Cafe` → `Teachers Hostel` → NE main road link), service lanes, and footpaths using edge cost `length * (1 + 0.4 * |slope|) * (lit ? 1 : 1.15)`.
- **9-Stop Fresher Orientation Tour:** Guided spherical camera fly-to tour (`1.2 s` cubic ease-out) from `Main Security Gate Arch` through `A Block & Fountain`, `Aadhi Statue`, `B Block`, `I Block`, `Hut Cafe & Workshops 1 & 2`, `J Block & Central Library`, `Indoor Auditorium & Pool`, and `Hostel Promenade` (`←`/`→` arrows, `Esc` exits).
- **Real Solar Trajectory & Night Mode:** Solar azimuth/altitude calculated for Thandalam (`13.0088° N, 80.0036° E`) across `05:00–23:00 IST` with 9 interpolated atmospheric keyframes, authentic shed vs multi-story night window lighting, `InstancedMesh` street lamps, and a procedural `THREE.Points` starfield.
- **Accessibility & Performance:** Respects `prefers-reduced-motion`, full `aria-label` / combobox / alert semantics, screen-reader `<h1>`, responsive down to `360 px` with zero horizontal scroll, pixel-ratio clamped (`1.75` max / `1.0` on low quality), and offline cache worker (`public/sw.js`).

---

## Quickstart (Local Development & Build)

### Prerequisites
- **Node.js** `>= 20` and **npm** `>= 10`
- **Python 3.10+** with `numpy` and `scipy` *(only needed if regenerating `public/campus.json` from raw KML/OSM/SRTM sources)*

### Install & Run

```bash
npm install
npm run dev
```

Open `http://localhost:5173` in any WebGL2-capable desktop or mobile browser.

### Production Build & Budget Verification

```bash
npx tsc -b
npm run build
npm run budget
npm run fairness
npm run preview
```

`npm run budget` executes [`scripts/check-budget.mjs`](scripts/check-budget.mjs), which enforces:
1. **Scene Triangle Ceiling (`<= 150,000` tris):** Includes the worst-case streamed-chunk window; current check is **`148,228` tris**.
2. **Gzipped JS Bundle Ceiling (`<= 400 KB`):** Current production build is **`340.0 KB` gzipped** across all JS chunks.
3. **Draw-call Ceiling:** The streamed world uses **12 / 12** pooled draw calls.
4. **Campus Data Integrity:** Validates verified footprints and searchable rooms.

`npm run fairness` executes [`scripts/test-fairness.mjs`](scripts/test-fairness.mjs): a 50-seed circuit bot verifies surveyed-route traversal, deterministic hazard/pickup placement, landmark ordering, alternate-lane clearance, hazard reaction spacing, and circuit transitions.

---

## Deploying to GitHub Pages (`base` Configuration)

Vite's base URL is controlled by **one single constant** in [`vite.config.ts`](vite.config.ts):

```ts
export const PAGES_BASE = process.env.PAGES_BASE || '/rec-3d/';
export const BASE_PATH = process.env.GITHUB_PAGES === 'true' ? PAGES_BASE : '/';
```

- **Root domain deploy** (Netlify, Cloudflare Pages, custom domain, local preview):
  ```bash
  npm run build
  ```
- **GitHub Pages project subpath deploy** (`https://<username>.github.io/rec-3d/`):
  ```bash
  GITHUB_PAGES=true npm run build
  ```
- **Automated CI/CD:** [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) automatically passes `PAGES_BASE="/${{ github.event.repository.name }}/"`, runs `npm run build`, verifies `node scripts/check-budget.mjs`, and deploys `./dist` to GitHub Pages on every push to `main`.

---

## Repository Structure

```text
rec-3d/
├── .github/workflows/deploy.yml  # GitHub Pages CI build + budget gate + deploy
├── rec_campus_blender.py         # Standalone Blender 3.6 / 4.x campus generator script
├── data/raw/                     # Cached REC.kml, OSM v0.6 JSON/GeoJSON, SRTM1 DEM subset
├── docs/
│   ├── screenshots/              # 4 times-of-day + search/route + 360px mobile renders
│   ├── tour-preview.gif          # Inline animated guided-tour preview
│   └── tour.webm                 # 1280x720 VP9 screen recording of the guided tour
├── public/
│   ├── campus.json               # Projected metric world dataset (origin at campus centroid)
│   ├── og.jpg                    # 1200x630 aerial OpenGraph social card
│   ├── favicon.svg               # Low-poly isometric REC mark
│   ├── robots.txt                # Search crawler configuration
│   └── sw.js                     # Offline-first asset & campus.json cache worker
├── scripts/
│   ├── fetch_osm.py              # Fetches/caches OSM footprints, roads & pitches (--offline supported)
│   ├── fetch_elevation.py        # Extracts & bare-earth filters NASA SRTM1 30 m DEM to 5 m grid
│   ├── project.py                # Reconciles REC.kml + OSM + DEM -> public/campus.json
│   ├── build_campus.py           # Optional headless Blender script -> low-poly .glb export
│   ├── check-budget.mjs          # Triangle, streamed draw-call, and bundle budget
│   └── test-fairness.mjs         # 50-seed fixed-circuit gameplay fairness bot
├── src/
│   ├── data/load.ts              # Progress-tracked fetch + strict Zod validation + 404/schema fallback
│   ├── logic/                    # elevation.ts, solar.ts, route.ts (A*), search.ts, tour.ts
│   ├── scene/                    # Ground, Buildings, Windows, Foliage, Lamps, Paths, Sky, CampusScene
│   ├── game/                     # Path-bound runner, streamed chunks, collisions, and campus characters
│   ├── ui/                       # Search, Toolbar, TimeControls, Chips, Loader, About (3D map)
│   ├── App.tsx                   # REC RUN onboarding, simulation, controls & game HUD
│   ├── CampusMap.tsx             # Original interactive campus map experience
│   └── main.tsx                  # Entry point & service worker registration
├── ATTRIBUTION.md                # Dated ODbL, SRTM & campus KML data provenance
├── LICENSE                       # MIT License (code)
├── PLAN.md                       # Architecture & engineering specification
└── vite.config.ts                # Single PAGES_BASE constant & chunk splitting
```

---

## Regenerating `public/campus.json`

All raw inputs are cached inside `data/raw/` for deterministic offline builds:

```bash
# Offline deterministic rebuild from cached raw inputs:
python3 scripts/fetch_osm.py --offline
python3 scripts/fetch_elevation.py --offline
python3 scripts/project.py

# Or refresh live from OpenStreetMap API v0.6 & AWS SRTM Skadi tiles:
python3 scripts/fetch_osm.py
python3 scripts/fetch_elevation.py
python3 scripts/project.py
```

---

## Data Provenance & License

- **Source Code:** Released under the [MIT License](LICENSE).
- **Map & Footprint Data:** `© OpenStreetMap contributors`, licensed under the [Open Database License (ODbL 1.0)](https://opendatacommons.org/licenses/odbl/), reconciled with first-hand campus boundary/block polygons (`data/raw/REC.kml`) and **NASA SRTMGL1 v3** 1-arc-second elevation data. Full dated citations are documented in [`ATTRIBUTION.md`](ATTRIBUTION.md).
