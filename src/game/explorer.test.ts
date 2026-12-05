import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { boardTrain, buildMissions, canBoard, canExit, changePlatform, clampPlayer, discoverPlace, emptyProgress, exitTrain, nearBoardingGate, observeRide, parseProgress, recordResult, resultFor, startRun, type ExplorerNetwork, type Mission } from "./explorer.ts";
import { buildService, type TrainState } from "../utils/trainSim.ts";

const read = (name: string) => JSON.parse(readFileSync(new URL(`../../data/processed/${name}.geojson`, import.meta.url), "utf8"));
const network: ExplorerNetwork = { stations: read("metro_stations"), routes: read("metro_routes"), segments: read("metro_segments"), transfers: read("station_transfers"), landmarks: read("landmarks") };
const missions = buildMissions(network), service = buildService(network.routes);
function atStop(m: Mission, index: number, id: string): TrainState {
  const leg = m.journey.legs[index];
  const route = service.routes.find(r => r.routeId === leg.routeId)!;
  const train = service.trains.find(t => t.routeId === route.routeId)!;
  const dir = leg.spans[0][1] > leg.spans[0][0] ? 1 : -1;
  const dwell = route.legs.find(l => !l.motion && route.stationIds[l.stop] === id && l.dir === dir)!;
  return service.stateAt(train, dwell.t0 + 1 - train.offsetS);
}

test("explorer: three missions use real consecutive stations, valid directions and an existing place", () => {
  assert.equal(missions.length, 3);
  assert.equal(missions[0].journey.stops, 1);
  assert.equal(missions[1].journey.transfers, 1);
  assert.equal(missions[1].journey.legs[0].stationIds.at(-1), "stn_kg");
  for (const m of missions) for (const leg of m.journey.legs) {
    const route = network.routes.features.find(r => r.properties.id === leg.routeId)!.properties;
    const direction = Math.sign(leg.spans[0][1] - leg.spans[0][0]);
    leg.stationIds.forEach((id, i) => { assert.ok(network.stations.features.some(s => s.properties.id === id)); if (i) assert.equal(route.stationIds.indexOf(id) - route.stationIds.indexOf(leg.stationIds[i - 1]), direction); });
  }
  const place = network.landmarks.features.find(f => f.properties.id === missions[2].placeId)!;
  assert.equal(place.properties.nearestStation.stationId, missions[2].toId);
});
test("explorer: incomplete source data does not create a fictional landmark mission", () => {
  assert.equal(buildMissions({ ...network, landmarks: { type: "FeatureCollection", features: [] } }).length, 2);
});
test("explorer: boarding requires proximity, stopped service, exact route, station and direction", () => {
  const m = missions[0], run = startRun(m, 0), train = atStop(m, 0, m.fromId);
  assert.ok(canBoard(run, m, train, true));
  for (const [state, near] of [[train, false], [{ ...train, held: true }, true], [{ ...train, atStationId: null }, true], [{ ...train, atStationId: m.toId }, true], [{ ...train, terminusId: m.fromId }, true], [{ ...train, train: { ...train.train, routeId: "violet_main" } }, true]] as [TrainState, boolean][]) {
    assert.equal(canBoard(run, m, state, near), false); assert.equal(boardTrain(run, m, state, near), run);
  }
});
test("explorer: riding and exiting cannot be skipped or repeated", () => {
  const m = missions[0], run = startRun(m, 100), boarding = atStop(m, 0, m.fromId), arrived = atStop(m, 0, m.toId);
  assert.equal(exitTrain(run, m, arrived, 200), run);
  const riding = boardTrain(run, m, boarding, true);
  assert.equal(riding.stage, "riding");
  assert.equal(boardTrain(riding, m, boarding, true), riding);
  assert.equal(canExit(riding, m, boarding), false);
  assert.equal(canExit(riding, m, { ...arrived, train: { ...arrived.train, id: "other" } }), false);
  assert.equal(canExit(riding, m, { ...arrived, atStationId: null }), false);
  const seen = observeRide(riding, arrived);
  assert.deepEqual(seen.visited, [m.fromId, m.toId]);
  assert.equal(observeRide(seen, arrived), seen);
  const done = exitTrain(seen, m, arrived, 200);
  assert.equal(done.stage, "complete"); assert.equal(resultFor(done, m)?.elapsedS, 100);
  assert.equal(exitTrain(done, m, arrived, 300), done);
});
test("explorer: interchange requires exit and a separate platform change before the second ride", () => {
  const m = missions[1]; let run = startRun(m, 0);
  assert.equal(changePlatform(run), run);
  run = boardTrain(run, m, atStop(m, 0, m.fromId), true);
  run = exitTrain(run, m, atStop(m, 0, "stn_kg"), 200);
  assert.equal(run.stage, "transfer"); assert.equal(resultFor(run, m), null);
  assert.equal(canBoard(run, m, atStop(m, 1, "stn_kg"), true), false);
  run = changePlatform(run); assert.equal(run.legIndex, 1); assert.equal(run.stationId, "stn_kg");
  run = boardTrain(run, m, atStop(m, 1, "stn_kg"), true);
  run = exitTrain(run, m, atStop(m, 1, m.toId), 400);
  assert.equal(run.stage, "complete");
});
test("explorer: place discovery requires the actual ride and destination exit", () => {
  const m = missions[2]; let run = startRun(m, 0);
  assert.equal(discoverPlace(run, m, m.placeId!, 100), run);
  run = boardTrain(run, m, atStop(m, 0, m.fromId), true);
  assert.equal(discoverPlace(run, m, m.placeId!, 100), run);
  run = exitTrain(run, m, atStop(m, 0, m.toId), 200);
  assert.equal(run.stage, "discovery"); assert.equal(resultFor(run, m), null);
  assert.equal(discoverPlace(run, m, "india-gate", 300), run);
  const done = discoverPlace(run, m, m.placeId!, 300);
  assert.equal(done.stage, "complete");
  const saved = recordResult(emptyProgress(), done, m);
  assert.deepEqual(saved.places, ["red-fort"]);
});
test("explorer: replay saves best time and stable XP, only completed runs earn medals", () => {
  const m = missions[0], run = startRun(m, 0);
  assert.equal(recordResult(emptyProgress(), run, m).best[m.id], undefined);
  const done = { ...run, stage: "complete" as const, finishedAt: 200 };
  const saved = recordResult(emptyProgress(), done, m);
  const replay = recordResult(saved, { ...done, finishedAt: 5000 }, m);
  assert.equal(replay.best[m.id].elapsedS, 200); assert.equal(replay.best[m.id].points, 300);
  assert.equal(Object.keys(replay.best).length, 1);
  assert.equal(recordResult(replay, { ...done, finishedAt: 100 }, m).best[m.id].elapsedS, 100);
  assert.equal(resultFor({ ...done, finishedAt: (m.journey.timeS + 360) * 1.2 }, m)?.medal, "silver");
  assert.equal(resultFor({ ...done, finishedAt: 5000 }, m)?.medal, "bronze");
});
test("explorer: invalid saved data is isolated and derived points cannot be inflated", () => {
  for (const value of [null, "bad json", "null", "[]", '{"version":2}', '{"version":1,"best":[]}']) assert.deepEqual(parseProgress(value), emptyProgress());
  const parsed = parseProgress(JSON.stringify({ version: 1, best: { "first-ride": { elapsedS: 20, medal: "gold", points: 999999 }, unknown: { elapsedS: 1, medal: "gold" }, "red-fort": { elapsedS: -1, medal: "gold" } }, stations: [null, 3, "stn_tzi", "stn_tzi"], places: "bad" }));
  assert.deepEqual(parsed.best, { "first-ride": { elapsedS: 20, medal: "gold", points: 300 } });
  assert.deepEqual(parsed.stations, ["stn_tzi"]); assert.deepEqual(parsed.places, []);
});
test("explorer: bounded platform movement stays clear of the rails and requires reaching the gate", () => {
  assert.deepEqual(clampPlayer(900, -100), { along: 18, across: 4.8 });
  assert.deepEqual(clampPlayer(-900, 100), { along: -18, across: 7 });
  assert.equal(nearBoardingGate({ along: -12, across: 5.8 }), false);
  assert.equal(nearBoardingGate({ along: 0, across: 5.8 }), true);
});
