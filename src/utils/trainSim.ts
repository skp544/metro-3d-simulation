// Simulated metro service: where every train is at a given time. Deterministic (a pure function of
// time), so pausing or speeding up the clock never drifts. No operator timetable or live-position feed
// is used: nominal motion/dwells/headway are combined with the sourced express speed caps.
// Explicit .ts imports: this module is also loaded directly by Node's test runner.
import { TRAIN } from "../constants/scene.ts";
import type { RoutesFC } from "../data/types.ts";
import { trainSpeedProfile } from "../constants/trainSpeeds.ts";
import { istSecondsOfDay } from "./daylight.ts";
import { blockingLeader, trainCorridorSpan, type CorridorSpan } from "./trainSignalling.ts";
import { buildRun, motionAt, type RunProfile } from "./trainMotion.ts";
import { isTrainHeld, trainTime, type TrainControls } from "./trainControl.ts";

/** One leg of a route's round trip: a dwell (fromKm === toKm) or a run between two stops. */
interface Leg {
  t0: number;
  t1: number;
  fromKm: number;
  toKm: number;
  dir: 1 | -1;
  stop: number; // dwell: index of the stop; run: index of the stop being approached
  motion: RunProfile | null;
}

export interface SimRoute {
  routeId: string;
  lineId: string;
  stationIds: string[];
  stopKm: number[]; // from the first stop
  cycleS: number; // full round trip including terminal dwells
  legs: Leg[];
  maxSpeedKmh: number; // simulation cap; published status is recorded in trainSpeeds.ts
}

export interface SimTrain {
  id: string; // e.g. "RD-07" (simulated identifier)
  routeId: string;
  lineId: string;
  lineIndex: number; // 0-based index within `lineId` (determines depot stabling bay & pull-out wave)
  offsetS: number;
}

export type ServiceMode = "revenue" | "stabling" | "depot" | "pullout";

export interface TrainState {
  held: boolean;
  train: SimTrain;
  km: number; // along the route from its first stop
  dir: 1 | -1; // 1 = towards the last stop
  atStationId: string | null; // dwelling here
  nextStationId: string; // next stop in the direction of travel (or current, while dwelling)
  terminusId: string; // where this trip ends
  progress: number; // 0..1 of the current one-way trip
  speedKmh: number; // instantaneous speed in simulated time; zero during station dwells
  doorOpen?: number; // 0..1 platform-side door opening while dwelling at station
  signalHoldBy?: string | null; // ID of leading train holding this train at a red signal
  serviceMode?: ServiceMode;
  depotProgress?: number; // 0 = mainline revenue track, 1 = stabled inside line depot
}

export const CURFEW_START_S = 23 * 3600 + 30 * 60; // 23:30 IST
export const CURFEW_END_S = 5 * 3600 + 30 * 60; // 05:30 IST

/** Morning pull-out (`05:30–05:38 IST`), daytime revenue, evening stabling (`23:25–23:30 IST`), and night depot parking (`23:30–05:30 IST`). */
export function depotScheduleAt(
  istSecOfDay: number,
  lineTrainIndex: number,
  lineTrainCount: number,
): { mode: ServiceMode; depotProgress: number } {
  if (istSecOfDay >= CURFEW_START_S || istSecOfDay < CURFEW_END_S) {
    return { mode: "depot", depotProgress: 1 };
  }
  const idxNorm = lineTrainCount > 1 ? lineTrainIndex / (lineTrainCount - 1) : 0;
  // Staggered morning departure out of depot from 05:30 to ~05:37 IST.
  const launchEnd = CURFEW_END_S + 45 + idxNorm * 360;
  const launchStart = launchEnd - 45;
  if (istSecOfDay < launchStart) return { mode: "depot", depotProgress: 1 };
  if (istSecOfDay < launchEnd) return { mode: "pullout", depotProgress: 1 - (istSecOfDay - launchStart) / 45 };

  // Staggered night pull-in between ~23:24:35 and 23:30:00 IST.
  const parkStart = CURFEW_START_S - 45 - (1 - idxNorm) * 280;
  const parkEnd = parkStart + 45;
  if (istSecOfDay >= parkEnd) return { mode: "depot", depotProgress: 1 };
  if (istSecOfDay >= parkStart) return { mode: "stabling", depotProgress: (istSecOfDay - parkStart) / 45 };

  return { mode: "revenue", depotProgress: 0 };
}

const LINE_CODE: Record<string, string> = {
  red: "RD",
  yellow: "YL",
  blue: "BL",
  green: "GN",
  violet: "VT",
  pink: "PK",
  magenta: "MG",
  grey: "GY",
  airport_express: "AX",
  aqua: "AQ",
  rrts: "NB",
  meerut_metro: "MM",
  rapid_metro: "RM",
};

export function buildService(
  routes: RoutesFC,
  cfg = TRAIN,
  options?: { nightCurfew?: boolean; signalling?: boolean },
) {
  const nightCurfew = options?.nightCurfew ?? false;
  const signalling = options?.signalling ?? false;
  const simRoutes: SimRoute[] = routes.features.map((f) => {
    const p = f.properties;
    const maxSpeedKmh = trainSpeedProfile(
      p.lineId,
      cfg.cruiseKmh,
    ).simulationMaxKmh;
    const stopKm = p.stopKm.map((k) => k - p.stopKm[0]);
    const legs: Leg[] = [];
    let t = 0;
    const trip = (order: number[], dir: 1 | -1) =>
      order.forEach((s, j) => {
        const dwell = j === 0 ? cfg.terminalDwellS : cfg.dwellS;
        legs.push({
          t0: t,
          t1: (t += dwell),
          fromKm: stopKm[s],
          toKm: stopKm[s],
          dir,
          stop: s,
          motion: null,
        });
        const next = order[j + 1];
        if (next !== undefined) {
          const motion = buildRun(
            Math.abs(stopKm[next] - stopKm[s]) * 1000,
            maxSpeedKmh,
            cfg.accelerationMps2,
            cfg.brakingMps2,
          );
          legs.push({
            t0: t,
            t1: (t += motion.durationS),
            fromKm: stopKm[s],
            toKm: stopKm[next],
            dir,
            stop: next,
            motion,
          });
        }
      });
    const forward = stopKm.map((_, i) => i);
    trip(forward, 1);
    trip([...forward].reverse(), -1);
    return {
      routeId: p.id,
      lineId: p.lineId,
      stationIds: p.stationIds,
      stopKm,
      cycleS: t,
      legs,
      maxSpeedKmh,
    };
  });

  // Trains evenly spaced around each round trip, one every `headwayS` per direction.
  // Stagger secondary branch/feeder routes sharing a trunk corridor cleanly to avoid simultaneous dispatches.
  const trains: SimTrain[] = [];
  const perLine = new Map<string, number>();
  const trunkSeen = new Set<string>();
  for (const r of simRoutes) {
    const count = Math.max(1, Math.round(r.cycleS / cfg.headwayS));
    const sharedShift = trunkSeen.has(r.lineId) || r.lineId === "meerut_metro" ? cfg.headwayS * 0.5 : 0;
    trunkSeen.add(r.lineId);
    for (let k = 0; k < count; k++) {
      const n = (perLine.get(r.lineId) ?? 0) + 1;
      perLine.set(r.lineId, n);
      trains.push({
        id: `${LINE_CODE[r.lineId] ?? r.lineId.slice(0, 2).toUpperCase()}-${String(n).padStart(2, "0")}`,
        routeId: r.routeId,
        lineId: r.lineId,
        lineIndex: n - 1,
        offsetS: (k * r.cycleS) / count + sharedShift,
      });
    }
  }
  const routeById = new Map(simRoutes.map((r) => [r.routeId, r]));

  function evalTrainAtPhase(
    train: SimTrain,
    timeS: number,
    phase: number,
    controls: TrainControls,
    signalHoldBy: string | null = null,
  ): { state: TrainState; span: CorridorSpan } {
    const r = routeById.get(train.routeId)!;
    let lo = 0;
    let hi = r.legs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (r.legs[mid].t1 <= phase) lo = mid + 1;
      else hi = mid;
    }
    const leg = r.legs[lo];
    const motion = leg.motion
      ? motionAt(leg.motion, phase - leg.t0)
      : { distanceM: 0, speedKmh: 0 };
    const km =
      leg.fromKm + (Math.sign(leg.toKm - leg.fromKm) * motion.distanceM) / 1000;
    const last = r.stationIds.length - 1;
    const total = r.stopKm[last] || 1;
    const held = isTrainHeld(controls[train.id]);
    const sched = nightCurfew
      ? depotScheduleAt(istSecondsOfDay(timeS), train.lineIndex, perLine.get(train.lineId) ?? 1)
      : { mode: "revenue" as const, depotProgress: 0 };

    if (sched.mode === "depot") {
      const state: TrainState = {
        held,
        train,
        km: 0,
        dir: 1,
        atStationId: null,
        nextStationId: r.stationIds[0],
        terminusId: r.stationIds[last],
        progress: 0,
        speedKmh: 0,
        doorOpen: 0,
        signalHoldBy: null,
        serviceMode: "depot",
        depotProgress: 1,
      };
      return {
        state,
        span: trainCorridorSpan(r, train.id, 0, 1, null, 0),
      };
    }

    const atStationId = leg.fromKm === leg.toKm ? r.stationIds[leg.stop] : null;
    const inDwell = !leg.motion && leg.fromKm === leg.toKm && leg.t1 > leg.t0;
    const doorOpen =
      inDwell && sched.mode === "revenue" && !signalHoldBy
        ? Math.max(0, Math.min(1, (phase - leg.t0) / 2, (leg.t1 - phase) / 2))
        : 0;
    const state: TrainState = {
      held,
      train,
      km,
      dir: leg.dir,
      atStationId,
      nextStationId: r.stationIds[leg.stop],
      terminusId: r.stationIds[leg.dir === 1 ? last : 0],
      progress: leg.dir === 1 ? km / total : 1 - km / total,
      speedKmh: held || signalHoldBy ? 0 : motion.speedKmh,
      doorOpen,
      signalHoldBy,
      serviceMode: sched.mode,
      depotProgress: sched.depotProgress,
    };
    return {
      state,
      span: trainCorridorSpan(r, train.id, km, leg.dir, atStationId, leg.stop),
    };
  }

  // Stateful moving-block ATP cache (active only when `signalling: true`).
  const sigPhases = new Map<string, number>();
  const sigHolds = new Map<string, string | null>();
  const sigStates = new Map<string, TrainState>();
  let sigLastTime: number | null = null;
  let sigLastControls: TrainControls | null = null;

  function stepSignalling(stepTimeS: number, dt: number, controls: TrainControls) {
    const active = new Map<string, { train: SimTrain; state: TrainState; span: CorridorSpan }>();
    for (const t of trains) {
      const p = sigPhases.get(t.id)!;
      const res = evalTrainAtPhase(t, stepTimeS, p, controls, sigHolds.get(t.id) ?? null);
      if (res.state.serviceMode !== "depot") active.set(t.id, { train: t, ...res });
    }
    const entries = [...active.values()];
    for (const cur of entries) {
      if (isTrainHeld(controls[cur.train.id])) {
        sigHolds.set(cur.train.id, null);
        continue;
      }
      const r = routeById.get(cur.train.routeId)!;
      const prevPhase = sigPhases.get(cur.train.id)!;
      const candPhase = (((prevPhase + dt) % r.cycleS) + r.cycleS) % r.cycleS;
      const cand = evalTrainAtPhase(cur.train, stepTimeS, candPhase, controls, null);
      let blocker: string | null = null;
      for (const other of entries) {
        if (other.train.id === cur.train.id) continue;
        if (other.span.corridor !== cand.span.corridor) continue;
        const b = blockingLeader(cand.span, other.span);
        if (b) {
          blocker = b;
          break;
        }
      }
      if (blocker) {
        sigHolds.set(cur.train.id, blocker);
      } else {
        sigPhases.set(cur.train.id, candPhase);
        sigHolds.set(cur.train.id, null);
        cur.state = cand.state;
        cur.span = cand.span;
      }
    }
  }

  function resolveSignalling(timeS: number, controls: TrainControls) {
    if (sigLastTime === timeS && sigLastControls === controls) return;
    const dt = sigLastTime === null ? 999 : timeS - sigLastTime;

    if (sigLastTime === null || dt < 0 || dt > 120) {
      // Seed nominal phases cleanly, then de-overlap any shared-corridor collisions on frame 0.
      for (const t of trains) {
        const r = routeById.get(t.routeId)!;
        const base = trainTime(timeS, controls[t.id]);
        sigPhases.set(t.id, (((base + t.offsetS) % r.cycleS) + r.cycleS) % r.cycleS);
        sigHolds.set(t.id, null);
      }
      for (let pass = 0; pass < 20; pass++) {
        let moved = false;
        const evals = trains.map((t) => ({
          train: t,
          ...evalTrainAtPhase(t, timeS, sigPhases.get(t.id)!, controls, null),
        }));
        for (const cur of evals) {
          if (cur.state.serviceMode === "depot" || isTrainHeld(controls[cur.train.id])) continue;
          const r = routeById.get(cur.train.routeId)!;
          for (const other of evals) {
            if (other.train.id === cur.train.id || other.state.serviceMode === "depot") continue;
            if (blockingLeader(cur.span, other.span)) {
              const p = sigPhases.get(cur.train.id)!;
              sigPhases.set(cur.train.id, (((p - 38) % r.cycleS) + r.cycleS) % r.cycleS);
              moved = true;
              break;
            }
          }
        }
        if (!moved) break;
      }
    } else if (dt > 0) {
      const subSteps = Math.max(1, Math.ceil(dt / 2));
      const stepDt = dt / subSteps;
      for (let s = 1; s <= subSteps; s++) {
        stepSignalling(sigLastTime + s * stepDt, stepDt, controls);
      }
    }

    sigStates.clear();
    for (const t of trains) {
      sigStates.set(
        t.id,
        evalTrainAtPhase(t, timeS, sigPhases.get(t.id)!, controls, sigHolds.get(t.id) ?? null).state,
      );
    }
    sigLastTime = timeS;
    sigLastControls = controls;
  }

  function stateAt(
    train: SimTrain,
    timeS: number,
    controls: TrainControls = {},
  ): TrainState {
    if (signalling) {
      resolveSignalling(timeS, controls);
      return sigStates.get(train.id)!;
    }
    const r = routeById.get(train.routeId)!;
    const time = trainTime(timeS, controls[train.id]);
    const phase = (((time + train.offsetS) % r.cycleS) + r.cycleS) % r.cycleS;
    return evalTrainAtPhase(train, timeS, phase, controls, null).state;
  }

  /** Soonest arrival per (route, direction) at a station, in seconds from `timeS`. */
  function nextArrivals(
    stationId: string,
    timeS: number,
    controls: TrainControls = {},
  ) {
    if (nightCurfew) {
      const ist = istSecondsOfDay(timeS);
      if (ist >= CURFEW_START_S || ist < CURFEW_END_S) return [];
    }
    const out: {
      lineId: string;
      routeId: string;
      terminusId: string;
      inS: number;
      trainId: string;
    }[] = [];
    for (const r of simRoutes) {
      const arrivals = r.legs.filter(
        (l) => l.fromKm === l.toKm && r.stationIds[l.stop] === stationId,
      );
      for (const dir of [1, -1] as const) {
        let best: (typeof out)[number] | null = null;
        for (const leg of arrivals.filter((l) => l.dir === dir))
          for (const t of trains.filter((x) => x.routeId === r.routeId)) {
            // A held or depot-stabled train has no active mainline arrival ETA.
            if (isTrainHeld(controls[t.id])) continue;
            if (
              nightCurfew &&
              depotScheduleAt(istSecondsOfDay(timeS), t.lineIndex, perLine.get(t.lineId) ?? 1).mode === "depot"
            ) {
              continue;
            }
            const time = trainTime(timeS, controls[t.id]);
            const phase =
              (((time + t.offsetS) % r.cycleS) + r.cycleS) % r.cycleS;
            const inS =
              phase >= leg.t0 && phase < leg.t1
                ? 0
                : (((leg.t0 - phase) % r.cycleS) + r.cycleS) % r.cycleS;
            if (!best || inS < best.inS)
              best = {
                lineId: r.lineId,
                routeId: r.routeId,
                terminusId:
                  r.stationIds[dir === 1 ? r.stationIds.length - 1 : 0],
                inS,
                trainId: t.id,
              };
          }
        if (best) out.push(best);
      }
    }
    return out.sort((a, b) => a.inS - b.inS);
  }

  return { routes: simRoutes, trains, stateAt, nextArrivals };
}

export type Service = ReturnType<typeof buildService>;
