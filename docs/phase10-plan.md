# Phase 10 plan: Metro Explorer

Approved direction: 2026-11-14. The owner accepted Metro Explorer, requested planning before implementation, and explicitly requested a polished UI. Baseline: branch `v1-metro-setup`, checkpoint `6fb7faa`. Implement this phase locally; no commit, push or later phase without direction.

## Experience

One complete loop: choose a mission → spawn at a mapped station → move within a nominal safe platform zone → board a stopped simulated train → ride the existing network → exit at the objective → earn a medal. Three replayable missions introduce one ride, an interchange, and Red Fort discovery. Free Explore retains the existing 2D/3D tools.

The first ride is Tis Hazari → Pul Bangash. The interchange is Pul Bangash → Lal Quila via Kashmere Gate. The discovery trip is Kashmere Gate → Lal Quila, then an explicit discovery jump to Red Fort's mapped Lahori Gate model. All names, coordinates, line colours, connections and place scopes come from the current processed dataset; mission definitions reference existing IDs only.

## Implementation order

1. Pure mission catalogue and run state machine; validate real routes, boarding direction, stopped-train checks, exits, transfers, timing, replay-safe rewards and corrupted saves.
2. Separate game state and versioned browser progress. Keep active rides session-only. Reuse the shared simulation clock and train controls. Allow a labelled wait skip and pause at the required exit so accelerated play stays usable.
3. Mission selection, journey HUD, route strip, controls/help, progress and result screen. Dark navy / warm orange, existing line colours, native SVG decoration, readable typography, visible focus and responsive touch targets. Keep map mode available.
4. Integrate a small code-native player marker/avatar in the existing 3D scene. Constrain movement to a nominal safe platform rectangle; use existing platform positions and heights. A boarded marker follows the same service state/path as its train. Preserve camera orbit and add recentering. Provide keyboard and touch movement.
5. Verify the full journey and transfer/discovery paths, desktop/mobile layout, saved progress and return to map. Run TypeScript, lint, all tests, production build and `scripts/screenshot.mjs`; inspect screenshots. Record actual results and limitations in the frozen phase report and update handoff/decisions/code summary/CLAUDE.

## Boundaries and acceptance

- The existing rail/city data, projection and rendering remain the geographic authority. No generated-data changes, new packages, external assets, real timetables or invented station interiors.
- Generic platform areas and the player are illustrative gameplay elements; underground use is a nominal cutaway. Station-to-landmark travel is an explicit jump, never presented as surveyed walking.
- Boarding requires the correct route/direction, a train currently dwelling at the player's station, and proximity to the boarding zone. Train holds and pause/speed controls use the existing shared clock.
- A mission completes only after actual boarding, destination exit, all required ride legs, and (for discovery) the explicit place interaction. Inspecting the map or clicking a landmark cannot award progress.
- Save completed medals, best simulated times, visited station IDs and discoveries locally. Invalid/blocked storage cannot break play. Replays replace best results rather than farming cumulative points.
- Desktop keyboard and mobile buttons can complete every mission. Game and map UI do not overlap. Keep OSM attribution and simulated/estimated/nominal labels.
- Driver mode, city-wide pedestrian collision, crowds, economy and multiplayer are later work requiring owner direction.
