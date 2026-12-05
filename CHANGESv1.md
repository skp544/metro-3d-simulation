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
| 5 | **Smooth viaduct/rail curve geometry** | `Planned` | Fillet/subdivide sharp OSM polyline bends in `geometry.ts` so viaducts, rails, and OHE wires curve smoothly | — |
| 6 | **Tunnel portals & ramp headwalls** | `Planned` | Retaining U-trough walls and portal headwalls at ground transitions (`buildStructures.ts`) | — |
| 7 | **Station door animation & glowing train lights** | `Planned` | Open/animated doors when stopped at stations (`atStationId`) + emissive headlights/destination boards (`Trains.tsx`) | — |
| 8 | **Custom Blender models for Aqua & Meerut Metro** | `Planned` | Replace generic 3D Assets GLBs for `aqua` & `meerut_metro` with custom lightweight Blender GLBs | — |
| 9 | **Platform Screen Doors (PSDs), signage & station people** | `Planned` | Glass PSDs on Pink/Magenta/RRTS, physical station boards, instanced commuters using `circulationLayout` | — |
| 10 | **Smooth road traffic & flyover bridges** | `Planned` | `UrbanLife.tsx` switched to `frameSimSeconds` + elevated road deck layers for OSM `bridge=yes` flyovers | — |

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
