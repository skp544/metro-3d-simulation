# CHANGES v1 — Realism Upgrade Roadmap & Tracker

Started: 2026-12-05  
Approach: One item implemented, visually verified (`scripts/screenshot.mjs`), and tested (`tsc -b`, `oxlint`, `npm test`) before moving to the next.

## Progress Tracker

| # | Item | Status | Scope / Key Files | Verification |
|---:|---|---|---|---|
| 1 | **Sky gradient + subtle environment reflections & fill light** | `Done` | `SceneAtmosphere.tsx`, `MetroScene.tsx`, `Trains.tsx` | `oxlint` (0/0), `vite build`, 17 scene3d tests pass, verified `app-sky-blue-train.png` & `app-sky-low.png` |
| 2 | **Time-of-day IST lighting & light winter mist** | `Done` | `daylight.ts`, `SceneAtmosphere.tsx`, `SceneRig.tsx`, `City.tsx`, `UrbanLife.tsx`, `environmentTextures.ts`, `TopBar.tsx`, `useMapStore.ts` | `daylight.test.ts`, `tsc -b`, `oxlint` (0/0), verified `dawn-low.png`, `dusk-low.png`, `night-low.png` |
| 3 | **Night-duty Metro Depots (`23:30–05:30` IST stabling)** | `Done` | `depots.ts`, `depots.test.ts`, `trainSim.ts`, `Structures.tsx`, `Trains.tsx`, `SceneRig.tsx`, `KpiCards.tsx`, `FollowCard.tsx`, `TrainControlManager.tsx`, `StationPanel.tsx`, `MapPage.tsx` | `depots.test.ts` + `trainSim.test.ts` curfew test pass, verified `depot-low.png` |
| 4 | **Yamuna & canal surface detail** | `Done` | `environmentTextures.ts`, `buildCity.ts`, `City.tsx` | `tsc -b`, `oxlint` (0/0), `vite build`, `buildCity.test.ts` (5/5), verified `yamuna-day.png` & `yamuna-bank-dusk.png` |
| 5 | **Smooth viaduct/rail curve geometry** | `Done` | `geometry.ts`, `geometry.test.ts` | `geometry.test.ts` (5/5; steepest grade `3.43%`, total `823,880` tris `< 1M`), verified `curve-day.png` |
| 6 | **Tunnel portals & ramp headwalls** | `Done` | `buildStructures.ts`, `Structures.tsx`, `buildStructures.test.ts` | `tsc -b`, `oxlint` (0/0), `vite build`, `buildStructures.test.ts` (11/11), `geometry.test.ts` (6/6), verified `portal-blue.png` |
| 7 | **Station door animation & glowing train lights** | `Done` | `trainSim.ts`, `Trains.tsx`, `trainSim.test.ts` | `tsc -b`, `oxlint` (0/0), `vite build`, `trainSim.test.ts` (6/6), verified `station-doors-night.png` |
| 8 | **Custom Blender models for Aqua & Meerut Metro** | `Done` | `model-aqua-and-meerut.py`, `public/models/aqua/`, `public/models/meerut/`, `trainFleet.ts` | Blender QA pass (`2,840`/`2,896` Aqua, `2,836`/`2,800` Meerut), `trainFleet.test.ts` (2/2), verified `app-aqua-train.png` & `app-meerut-train.png` |
| 9 | **Platform Screen Doors (PSDs), signage & station people** | `Done` | `buildStructures.ts`, `Structures.tsx`, `stationCirculation.test.ts` | `tsc -b`, `oxlint` (0/0), `vite build`, `stationCirculation.test.ts` (4/4), verified `station-psd-people.png` |
| 10 | **Smooth road traffic & flyover bridges** | `Done` | `UrbanLife.tsx`, `buildCity.ts`, `City.tsx`, `buildCity.test.ts` | `tsc -b`, `oxlint` (0/0), `vite build`, `buildCity.test.ts` (5/5), verified `flyover-day.png` |

---

## Detailed Change Log

### 1. Sky Gradient, Ambient/Bounce Fill & PMREM Reflections
- **Problem observed:** `SceneAtmosphere.tsx` used only flat `Fog` + solid background color, shaded OSM building facades (`City.tsx`) looked nearly black in close-ups (`app-blue-train.png`), and `MeshStandardMaterial` trains had no `scene.environment` cubemap for metallic/glass reflections.
- **Planned changes:**
  - Add a procedural GLSL sky gradient dome (`BackSide` sphere centered on camera, horizon matched to `PALETTE.background` `#dce8ed`, zenith `#7ab3dc`, ground bounce `#b8bea6`).
  - Bake a one-time lightweight `PMREMGenerator` environment map from a procedural sky/sun/ground scene onto `scene.environment` (`environmentIntensity = 0.65`) with proper cleanup on unmount.
  - Add soft sky `ambientLight` (`0.38`) and boost `hemisphereLight` (`1.05`) in `MetroScene.tsx` so shaded building sides retain crisp architectural readability.
  - Tune train `MeshStandardMaterial` (`roughness: 0.42`, `metalness: 0.35`) in `Trains.tsx` so stainless-steel bodies and tinted windows pick up subtle sky reflections.

### 2. Time-of-Day IST Lighting & Light Winter Mist *(Done)*
- Created `src/utils/daylight.ts` (`atmosphereAtIst`, `istSecondsOfDay`, `istPeriodLabel`, `unixForIstTime`) modelling December Delhi sunrise, clear winter noon, golden-amber sunset, and crisp night lighting keyframes.
- Animated sky dome gradient uniforms, distance fog colors/ranges, sun direction & intensities (`SceneAtmosphere.tsx`, `SceneRig.tsx`), warm building window emissive map (`facadeEmissiveTexture()` in `environmentTextures.ts` + `City.tsx`), glowing streetlamp bulbs (`UrbanLife.tsx`), and non-obstructive patchy ground winter mist (`WinterMist` shader in `SceneAtmosphere.tsx`, peak alpha `<= 0.16`).
- Added TopBar quick IST time-of-day presets (`Live`, `Dawn`, `Day`, `Dusk`, `Night`, `23:45 Depot`), period/winter indicator in `LiveClock`, and `?ist=HH:MM` URL support in `useMapStore.ts`.

### 3. Night-Duty Metro Depots (`23:30–05:30` IST) *(Done)*
- Added `src/components/scene3d/depots.ts` deriving one nominal stabling yard per line off an outer route terminus (`Scene3DData.paths` without modifying generated station/route geojson), with parallel ballast/rail/OHE bays, inspection shed with line-coloured fascia, and dusk/night floodlights (`Structures.tsx`).
- Extended `src/utils/trainSim.ts` with opt-in `nightCurfew: true` schedule (`depotScheduleAt`, enabled in `MapPage.tsx`): trains park cleanly in stabling bays from `23:30` to `05:30 IST` (`Trains.tsx` + `SceneRig.tsx`), pull out in staggered waves (`05:30–05:38 IST`), pull in (`23:24–23:30 IST`), and report accurate status across `KpiCards.tsx`, `FollowCard.tsx`, `TrainControlManager.tsx`, and `StationPanel.tsx`.

### 4. Yamuna & Canal Surface Detail *(Done)*
- Added `waterNormalTexture()` (`256×256` tileable tangent-space normal map with multi-harmonic wave slopes) and upgraded `waterTexture()` in `environmentTextures.ts`.
- Switched `City.tsx` water meshes to a shared animated `MeshStandardMaterial` (`roughness: 0.16`, `metalness: 0.42`, `envMapIntensity: 1.35`) with counter-drifting `map`/`normalMap` offsets and subtle time-of-day horizon color reflections.
- Expanded `buildCity.ts` shoreline banks (`c.banks`) into a two-tier sandy shoal (`4.6 m`, `#c8be9b`) and turf/earth embankment berm (`10.5 m`, `#939c79`).

### 5. Smooth Viaduct & Rail Curve Geometry *(Done)*
- Added `smoothSegmentCorners(pts, kms)` in `src/components/scene3d/geometry.ts`, applying quadratic Bezier filleting (`2–4` subdivisions, adaptive `<= 24 m` arm clamped inside segment lengths) on interior corners `>= ~8°` while keeping station platform zones (`60 m` around segment joints) straight and maintaining monotonic `km`.
- Both `RoutePath3D` (viaduct deck, girders, parapets, platforms, `pointAt`/`carPose`) and `TrackRun3D` (rails, plinth trackBed, ballast, OHE wires) share the filleted curve vertices within the 1M triangle network budget (`~823,880` triangles vs `763,540` baseline).

### 6. Tunnel Portals & Ramp Headwalls *(Done)*
- Added `tunnelPortalsAndRamps(paths, colors)` in `src/components/scene3d/buildStructures.ts`, locating deduplicated underground portal crossings (`y = -4.2 m`) across routes while keeping `at_grade` stretches untouched.
- Added concrete portal side piers, top lintel arch slabs clearing the OHE messenger wire (`+2.52 m..+4.10 m`), line-coloured portal fascia brows, and continuous concrete retaining U-trough ramp walls (`rampWalls`, curb top `>= +1.05 m` down to the descending track slab), rendered cleanly in `Structures.tsx`.

### 7. Station Door Animation & Glowing Train Lights *(Done)*
- Added `doorOpen` (`0..1` smooth `2 s` open/close envelope while dwelling on revenue service) onto `TrainState` in `src/utils/trainSim.ts`, verified by unit tests in `trainSim.test.ts`.
- Added 5 instanced detail layers in `src/components/scene3d/Trains.tsx` (zero Blender changes): glowing warm-white front headlights & upper LED destination boards, dusk/night/tunnel rail headlight beams, ruby-red rear cab tail lights, and animated sliding steel door leaves parting over warm interior doorway thresholds on the left-hand station platform side of every dwelling car.
- Added shared-trunk headway staggering (`+headwayS/2`) and moving-block CBTC/ATP separation (`src/utils/trainSignalling.ts`, enabled via `signalling: true` in `MapPage.tsx`) maintaining `>= 260 m` headway across shared corridors (`rrts_main`, `rrts_duhai_depot`, `meerut_metro_main`, `blue_vaishali`, `green_kirti_nagar`, `pink_main`) and halting followers behind manually stopped leaders (`signalHoldBy` shown in `FollowCard` & `TrainControlManager`).

### 8. Custom Blender Models for Aqua Line & Meerut Metro *(Done)*
- Added `scripts/model-aqua-and-meerut.py` importing shared bogie/pantograph/QA primitives from `model-namo-bharat.py` to generate bespoke Aqua Line (`public/models/aqua/{aqua-cab,aqua-middle}.glb`, `2,840`/`2,896` tris) and Meerut Metro (`public/models/meerut/{meerut-cab,meerut-middle}.glb`, `2,836`/`2,800` tris) rolling stock, plus `.blend` sources, QA reports, and studio Cycles renders (`assets/trains/renders/{aqua,meerut}-*.png`).
- Updated `src/components/scene3d/trainFleet.ts` to point `FLEETS.aqua` and `FLEETS.meerut_metro` at the new custom GLBs.

### 9. Platform Screen Doors (PSDs), Signage & Station People *(Done)*
- Added `stationPsdAndSignParts(stations, colors)` in `src/components/scene3d/buildStructures.ts`, installing translucent half-height glass PSDs (`across = ±3.88 m`, steel mullions, rails) on `PSD_LINES` (`pink`, `magenta`, `rrts`, `meerut_metro`, `aqua`, `airport_express`) and suspended backlit platform direction boards (`across = ±5.85 m`) under station roofs.
- Added `commuterTransforms(stations, crowdScale)` placing stylized low-poly instanced commuters along the safe `circulationLayout` platform walking lanes (`±4.85..7.0 m`), tapering crowds cleanly at night and clearing platforms when stations close (`23:30–05:30 IST`), rendered via `StationDetails` in `Structures.tsx`.

### 10. Smooth Road Traffic & Flyover Bridges *(Done)*
- Switched road traffic in `src/components/scene3d/UrbanLife.tsx` onto `frameSimSeconds` with evenly slotted multi-lane vehicle spacing, pitch-aligned ramp traversal (`streetPose.pitch` about local `+Z`), and zero per-frame object allocations.
- Upgraded `streetPath` / `streetPose` and added `flyoverStructure` inside `src/components/scene3d/buildCity.ts` (rendered shadow-casting via `c.curbs` in `City.tsx`), giving every OSM `bridge=yes` flyover concrete side box-girders, continuous concrete crash barriers, and support piers spaced every `28 m`.
