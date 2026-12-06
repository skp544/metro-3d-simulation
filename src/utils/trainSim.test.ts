// node --test: the simulated service moves trains sensibly on the real routes.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { TRAIN } from "../constants/scene.ts";
import { controlTrains } from "./trainControl.ts";
import { buildService } from "./trainSim.ts";

const routes = JSON.parse(await readFile("data/processed/metro_routes.geojson", "utf8"));
const service = buildService(routes);

test("trains on every route, about one per headway per direction, unique ids", () => {
  assert.equal(new Set(service.trains.map((t) => t.routeId)).size, routes.features.length);
  assert.equal(new Set(service.trains.map((t) => t.id)).size, service.trains.length);
  for (const r of service.routes) {
    const n = service.trains.filter((t) => t.routeId === r.routeId).length;
    assert.ok(Math.abs(n - r.cycleS / TRAIN.headwayS) <= 1, `${r.routeId}: ${n} trains for a ${Math.round(r.cycleS / 60)} min cycle`);
  }
  console.log(`  ${service.trains.length} simulated trains`);
});

test("a train runs out and back, stays on its route, and dwells at stops", () => {
  const train = service.trains[0];
  const r = service.routes.find((x) => x.routeId === train.routeId)!;
  // Start a quarter-cycle in so both turnarounds fall inside the sampled cycle.
  const start = r.cycleS / 4;
  let prev = service.stateAt(train, start);
  let dwells = 0;
  let reversals = 0;
  for (let t = start + 5; t < start + r.cycleS; t += 5) {
    const s = service.stateAt(train, t);
    assert.ok(s.km >= -1e-9 && s.km <= r.stopKm.at(-1)! + 1e-9, "km within the route");
    // Eased departures preserve duration; peak nominal speed is at most 4/3 of the hop average.
    assert.ok(Math.abs(s.km - prev.km) * 1000 <= ((TRAIN.cruiseKmh * 1000) / 3600) * (4 / 3) * 5 + 1e-6, "no jumps");
    if (s.atStationId) dwells++;
    if (s.dir !== prev.dir) reversals++;
    prev = s;
  }
  assert.ok(dwells > 0);
  assert.equal(reversals, 2, "turns back at each terminus once per cycle");
});

test("average speed with dwells is close to DMRC's ~34 km/h", () => {
  const r = service.routes.find((x) => x.routeId === "blue_main")!;
  const kmh = ((r.stopKm.at(-1)! * 2) / r.cycleS) * 3600;
  assert.ok(kmh > 28 && kmh < 40, `${kmh.toFixed(1)} km/h`);
});

test("next arrivals at an interchange cover each line and direction, soonest first", () => {
  const a = service.nextArrivals("stn_rck", 0);
  assert.ok(a.some((x) => x.lineId === "blue") && a.some((x) => x.lineId === "yellow"));
  assert.ok(a.every((x, i) => i === 0 || a[i - 1].inS <= x.inS));
  assert.ok(a.every((x) => x.inS >= 0 && x.inS <= TRAIN.headwayS * 2));
});

test("nightCurfew parks all trains in depots after 23:30 IST and pulls out after 05:30 IST", () => {
  const curfewService = buildService(routes, TRAIN, { nightCurfew: true });
  const at2345 = Date.UTC(2026, 11, 5, 18, 15, 0) / 1000; // 23:45 IST
  const at0400 = Date.UTC(2026, 11, 5, 22, 30, 0) / 1000; // 04:00 IST next day
  const at0537 = Date.UTC(2026, 11, 6, 0, 7, 0) / 1000; // 05:37 IST (after morning pull-out)
  const at1230 = Date.UTC(2026, 11, 6, 7, 0, 0) / 1000; // 12:30 IST

  for (const t of curfewService.trains) {
    const late = curfewService.stateAt(t, at2345);
    assert.equal(late.serviceMode, "depot");
    assert.equal(late.depotProgress, 1);
    assert.equal(late.speedKmh, 0);

    const preDawn = curfewService.stateAt(t, at0400);
    assert.equal(preDawn.serviceMode, "depot");
    assert.equal(preDawn.depotProgress, 1);

    const morning = curfewService.stateAt(t, at0537);
    assert.equal(morning.serviceMode, "revenue");
    assert.equal(morning.depotProgress, 0);

    const day = curfewService.stateAt(t, at1230);
    assert.equal(day.serviceMode, "revenue");
  }
  assert.deepEqual(curfewService.nextArrivals("stn_rck", at2345), []);
  assert.ok(curfewService.nextArrivals("stn_rck", at1230).length > 0);
});

test("doorOpen opens and closes smoothly during station dwell and stays closed while running", () => {
  const train = service.trains[0];
  const r = service.routes.find((x) => x.routeId === train.routeId)!;
  const dwell = r.legs.find((l) => !l.motion && l.t1 - l.t0 >= 10)!;
  const run = r.legs.find((l) => l.motion)!;
  const midDwellT = (dwell.t0 + dwell.t1) / 2 - train.offsetS;
  const startDwellT = dwell.t0 + 1 - train.offsetS;
  const midRunT = (run.t0 + run.t1) / 2 - train.offsetS;

  assert.equal(service.stateAt(train, midDwellT).doorOpen, 1);
  assert.equal(service.stateAt(train, startDwellT).doorOpen, 0.5);
  assert.equal(service.stateAt(train, midRunT).doorOpen, 0);
});

test("signalling enforces safe block separation across shared corridors and behind held trains", () => {
  const sigService = buildService(routes, TRAIN, { signalling: true });
  const t0 = Date.UTC(2026, 11, 5, 10, 0, 0) / 1000;
  for (let dt = 0; dt <= 900; dt += 15) {
    const t = t0 + dt;
    const states = sigService.trains.map((tr) => sigService.stateAt(tr, t));
    // No two same-direction trains on the same route occupy the same 240 m track block.
    for (const r of sigService.routes) {
      const same = states.filter((s) => s.train.routeId === r.routeId);
      for (let i = 0; i < same.length; i++) {
        for (let j = i + 1; j < same.length; j++) {
          if (same[i].dir === same[j].dir) {
            assert.ok(
              Math.abs(same[i].km - same[j].km) >= 0.24,
              `overlap at dt=${dt}s on ${r.routeId}: ${same[i].train.id} & ${same[j].train.id}`,
            );
          }
        }
      }
    }
    // Shared same-direction stations never hold two trains at once across RRTS / Meerut / branches.
    const occupied = new Map<string, string>();
    for (const st of states) {
      if (!st.atStationId) continue;
      const corridor = st.train.lineId === "meerut_metro" ? "rrts" : st.train.lineId;
      const key = `${corridor}:${st.atStationId}:${st.dir}`;
      assert.equal(occupied.has(key), false, `station conflict at dt=${dt}s ${key}: ${occupied.get(key)} vs ${st.train.id}`);
      occupied.set(key, st.train.id);
    }
  }

  // Holding one RRTS train stops any approaching follower behind it via moving-block ATP (`signalHoldBy`).
  const rrtsTrains = sigService.trains.filter((t) => t.routeId === "rrts_main");
  const leader = rrtsTrains[0];
  let simT = t0 + 1000;
  const heldControls = controlTrains({}, [leader.id], true, simT);
  let sawSignalHold = false;
  for (let s = 5; s <= 600; s += 5) {
    const states = sigService.trains.map((t) => sigService.stateAt(t, simT + s, heldControls));
    const heldState = states.find((x) => x.train.id === leader.id)!;
    assert.equal(heldState.speedKmh, 0);
    for (const st of states) {
      if (st.signalHoldBy === leader.id) {
        sawSignalHold = true;
        assert.equal(st.speedKmh, 0);
      }
      if (st.train.routeId === "rrts_main" && st.train.id !== leader.id && st.dir === heldState.dir) {
        assert.ok(Math.abs(st.km - heldState.km) >= 0.23, `follower crept too close to held ${leader.id}`);
      }
    }
  }
  assert.ok(sawSignalHold, "expected approaching train to stop cleanly at a red signal behind held leader");
});
