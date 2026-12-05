# Phase 10: Metro Explorer

Completed 2026-11-15. Planning and owner authorization began 2026-11-14. Baseline: `v1-metro-setup` / `6fb7faa`. See `phase10-plan.md` and decisions #88–#91. Current checkout: `dev`. Changes are local for owner review; no commit or push by this implementation.

## Goal and result

Turn the existing map into a small browser adventure with a complete journey and polished UI. Three guided missions now support choose → spawn → move to the gate → board → ride the existing simulated service → exit → earn a medal. The interchange adds a separate platform-change interaction; discovery adds a labelled jump and passport stamp at the existing Lahori Gate model.

| Mission | Actual network journey | Additional interaction |
| --- | --- | --- |
| The first ride | Tis Hazari → Pul Bangash; Red, one stop | Reach the boarding ring, catch the correct direction, exit |
| Make the connection | Pul Bangash → Kashmere Gate → Lal Quila; Red then Violet, three stops | Exit first train, explicitly change platform, board second train |
| A little history | Kashmere Gate → Lal Quila; Violet, one stop | Discovery jump to Red Fort's **Lahori Gate only**, then stamp passport |

Every mission resolves existing IDs through the existing route planner. Missing station/place data suppresses the affected mission. No stations, lat/lng, colours, rail geometry or source data were created or changed.

## What was built

- A responsive dark navy / warm orange mission screen, actual-route SVG artwork, selectable adventure cards, saved XP and clear launch action. Phone launch controls remain visible while browsing cards.
- A quieter 3D HUD: location, mission itinerary, simulated journey timer, line/direction, speed, contextual E/button interaction, keyboard/touch movement, recenter, pause/speed controls, help and medal results. Native help dialog traps focus and supports Escape. Existing map deep links still open the map; Free Explore retains 2D/3D search, Places and map tools.
- One small code-native explorer with backpack and canvas-sprite labels. Movement uses a bounded nominal lane at the existing projected platform position. W/S or arrows move along the station; A/D move across. Input runs on a separate 33 ms timer so slower GPU frames do not determine walking speed. Boarding is allowed only near the gate and on a stopped, unheld train with the correct station, route and direction.
- Boarded position comes from the same service state, route path and left-hand track offset as the rendered train. The camera follows the player/train, permits orbit/pan/zoom and can recenter. The player stays on the arrival platform until the explicit change-platform action. Underground gameplay uses the existing nominal cutaway; no surveyed interior is claimed.
- A labelled wait skip advances the **shared simulated clock** to the selected arrival. Arrival assist pauses at the required exit; hidden tabs pause the journey. Completing or leaving a mission cannot award repeated XP. Map view, selection, filters, holds, clock speed/play state and underground preference are restored when leaving; simulated time is not rewound.
- Default **Smooth** graphics: DPR 1, shadows off, at most 12 nearby city tiles and 1,500 trees. **Detail on** restores shadows, DPR up to 2 and the existing 48-tile / 6,000-tree budgets. Free Explore retains its existing rendering budgets. Same source-derived scenery in both settings.
- Versioned localStorage progress (`metro-explorer.progress.v1`): best simulated time and medal per mission, visited stations and discoveries. XP is the sum of best medals (300/200/100), capped at 900 for these three missions. Invalid saves reset safely; storage failures leave in-memory play working and display a session-only save note. Active rides are intentionally not resumed after reload.

## Architecture

| File | Responsibility |
| --- | --- |
| `src/game/explorer.ts` | Pure mission construction, boarding/exiting/transfer/discovery rules, bounds, medals, save parsing and replay-safe progress |
| `src/game/explorer.test.ts` | Nine real-dataset tests for the complete rules and save boundaries |
| `src/game/useExplorer.ts` | Browser input, arrivals, shared-clock interactions, observation and arrival/visibility assistance |
| `src/store/useExplorerStore.ts` | UI mode, active session, nominal player offsets, graphics preference, progress persistence and map-state restoration |
| `src/components/game/ExplorerUI.tsx`, `explorer.css` | Menu, actual-network art, help, responsive HUD, movement pad and results |
| `src/components/scene3d/ExplorerPlayer.tsx` | Projected platform placement, train marker, camera, cutaway and code-native avatar/labels |
| `MapPage.tsx`, `MetroScene.tsx`, `City.tsx` | Mode integration, exclusive camera/input ownership and optional city budgets |
| `scripts/check-explorer.mjs` | Chrome integration checks; Vite dev module URLs supply exact service dwell times for test clock advancement |

No new packages, backend, accounts, generated images or downloaded assets.

## Verification and reproduction

TypeScript, lint, **90 tests** and production build pass. Existing real-dataset validation remains covered; rail data and generated outputs are unchanged. Production output: main/game/2D JS **487.80 KB / 147.81 KB gzip**, lazy 3D JS **1,103.46 KB / 300.12 KB gzip**, CSS **67.89 KB / 18.04 KB gzip**. The build retains the existing warning about the large lazy 3D chunk.

Browser checks complete all three missions using the real service, test wrong-gate boarding prevention, pointer and keyboard movement, automatic arrival pause, the explicit interchange, discovery/stamp gating, saved medals after reload, native help focus/Escape, 390×844 layout and return to Free Explore. The script advances time to actual service dwells for repeatability; it does not pretend to benchmark a full real-time trip. No browser exceptions were recorded. Full report and desktop/phone screenshots: `docs/review/metro-explorer/`. `production-menu.png` and `production-game-mobile.png` use the required `scripts/screenshot.mjs` against the production build.

```sh
npx tsc -b && npm run lint && npm test && npm run build
npm run dev -- --host localhost --port 4173
node scripts/check-explorer.mjs http://localhost:4173
```

While running integration checks, avoid editing app files or use a Vite server with `watch:null, hmr:false`; HMR can replace the session under test. Chrome focus emulation is enabled in the script so hidden-tab protections do not suppress automated input. Browser profiles are isolated in the system temp directory.

For production visual checks:

```sh
npm run preview -- --host localhost --port 4174
node scripts/screenshot.mjs 'http://localhost:4174/?mode=explorer' docs/review/metro-explorer/production-menu.png 1440 900 3000
```

Open `/` or `?mode=explorer` for the mission screen. `?mode=map` opens Free Explore. Existing `?view=3d`, `?place=…`, `?route=…`, camera links and 2D hashes continue to open geographic tools unless `mode=explorer` is explicit.

## Limits and next boundary

This is a guided prototype, not a city-wide walking or passenger simulation. The station lane is nominal; generic underground geometry is a cutaway, and changing platforms is an explicit jump. The place jump is not an entrance or walking route. Departures and game medal thresholds are simulated/nominal, not published timetables. Browser saves are local, not accounts or cloud sync.

Headless Chrome uses SwiftShader. Smooth mode reduces work, but real-GPU frame rate and physical phone input remain owner review items. Existing city/model limitations and sparse mapped context remain unchanged. Driver mode, crowds, more missions, station interiors, audio, economy and multiplayer are outside this phase. Stop here for owner review before Phase 11.
