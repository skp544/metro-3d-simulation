// Pure game rules. Geographic facts are supplied by the existing processed network.
import type { LandmarksFC, RoutesFC, SegmentsFC, StationsFC, TransfersFC } from "../data/types.ts";
import { buildRoutePlanner, type Journey } from "../utils/routePlanner.ts";
import type { TrainState } from "../utils/trainSim.ts";

export interface ExplorerNetwork {
  stations: StationsFC;
  routes: RoutesFC;
  segments: SegmentsFC;
  transfers: TransfersFC;
  landmarks: LandmarksFC;
}
export interface Mission {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  fromId: string;
  toId: string;
  placeId?: string;
  journey: Journey;
}

export function buildMissions(network: ExplorerNetwork): Mission[] {
  const planner = buildRoutePlanner(network.routes, network.segments, undefined, network.transfers);
  const definitions = [
    { id: "first-ride", title: "The first ride", subtitle: "LEARN THE RHYTHM", description: "Find your platform, catch the Red Line and make your first stop.", fromId: "stn_tzi", toId: "stn_pbgh" },
    { id: "change-lines", title: "Make the connection", subtitle: "A CHANGE OF SCENERY", description: "Ride to Kashmere Gate, change lines and arrive at Lal Quila.", fromId: "stn_pbgh", toId: "stn_llqa" },
    { id: "red-fort", title: "A little history", subtitle: "BEYOND THE PLATFORM", description: "Take the Violet Line to Lal Quila and discover Red Fort’s Lahori Gate.", fromId: "stn_kg", toId: "stn_llqa", placeId: "red-fort" },
  ];
  return definitions.flatMap((d) => {
    const journey = planner.plan(d.fromId, d.toId);
    if (!journey || journey.walks.length || journey.legs.some(l => l.stationIds.some(id => !network.stations.features.some(f => f.properties.id === id))) ||
      (d.placeId && !network.landmarks.features.some(f => f.properties.id === d.placeId && f.properties.nearestStation.stationId === d.toId))) return [];
    return [{ ...d, journey }];
  });
}

export type RunStage = "platform" | "riding" | "transfer" | "discovery" | "complete";
export interface ExplorerRun {
  missionId: string;
  stage: RunStage;
  legIndex: number;
  stationId: string;
  trainId: string | null;
  startedAt: number;
  finishedAt: number | null;
  visited: string[];
}
export const startRun = (mission: Mission, now: number): ExplorerRun => ({
  missionId: mission.id, stage: "platform", legIndex: 0, stationId: mission.fromId,
  trainId: null, startedAt: now, finishedAt: null, visited: [mission.fromId],
});

export function canBoard(run: ExplorerRun, mission: Mission, train: TrainState, nearGate: boolean) {
  const leg = mission.journey.legs[run.legIndex];
  return run.stage === "platform" && nearGate && !train.held &&
    train.atStationId === run.stationId && train.train.routeId === leg.routeId &&
    train.terminusId === leg.towardsId;
}

export function boardTrain(run: ExplorerRun, mission: Mission, train: TrainState, nearGate: boolean): ExplorerRun {
  return canBoard(run, mission, train, nearGate) ? { ...run, stage: "riding", trainId: train.train.id } : run;
}

export function observeRide(run: ExplorerRun, train: TrainState): ExplorerRun {
  if (run.stage !== "riding" || train.train.id !== run.trainId || !train.atStationId || run.visited.includes(train.atStationId)) return run;
  return { ...run, visited: [...run.visited, train.atStationId] };
}

export function canExit(run: ExplorerRun, mission: Mission, train: TrainState) {
  return run.stage === "riding" && train.train.id === run.trainId &&
    train.atStationId === mission.journey.legs[run.legIndex].stationIds.at(-1);
}

export function exitTrain(run: ExplorerRun, mission: Mission, train: TrainState, now: number): ExplorerRun {
  if (!canExit(run, mission, train)) return run;
  const stationId = train.atStationId!;
  const visited = [...new Set([...run.visited, stationId])];
  if (run.legIndex + 1 < mission.journey.legs.length)
    return { ...run, stage: "transfer", stationId, trainId: null, visited };
  return { ...run, stage: mission.placeId ? "discovery" : "complete", stationId, trainId: null, visited,
    finishedAt: mission.placeId ? null : now };
}

export function changePlatform(run: ExplorerRun): ExplorerRun {
  return run.stage === "transfer" ? { ...run, stage: "platform", legIndex: run.legIndex + 1 } : run;
}
export function discoverPlace(run: ExplorerRun, mission: Mission, placeId: string, now: number): ExplorerRun {
  return run.stage === "discovery" && placeId === mission.placeId && run.stationId === mission.toId
    ? { ...run, stage: "complete", finishedAt: now } : run;
}

export type Medal = "gold" | "silver" | "bronze";
export interface MissionResult { elapsedS: number; medal: Medal; points: number }
export function resultFor(run: ExplorerRun, mission: Mission): MissionResult | null {
  if (run.stage !== "complete" || run.finishedAt === null) return null;
  const elapsedS = Math.max(0, run.finishedAt - run.startedAt);
  // Game targets include a generous nominal waiting allowance. They are not operator schedules.
  const target = mission.journey.timeS + 360;
  const medal: Medal = elapsedS <= target ? "gold" : elapsedS <= target * 1.6 ? "silver" : "bronze";
  return { elapsedS, medal, points: medal === "gold" ? 300 : medal === "silver" ? 200 : 100 };
}

export interface ExplorerProgress {
  version: 1;
  best: Record<string, MissionResult>;
  stations: string[];
  places: string[];
}
export const emptyProgress = (): ExplorerProgress => ({ version: 1, best: {}, stations: [], places: [] });
export function recordResult(progress: ExplorerProgress, run: ExplorerRun, mission: Mission): ExplorerProgress {
  const result = resultFor(run, mission);
  if (!result) return progress;
  const old = progress.best[mission.id];
  return { version: 1, best: { ...progress.best, [mission.id]: !old || result.elapsedS < old.elapsedS ? result : old },
    stations: [...new Set([...progress.stations, ...run.visited])],
    places: [...new Set([...progress.places, ...(mission.placeId ? [mission.placeId] : [])])] };
}

export function parseProgress(raw: string | null): ExplorerProgress {
  try {
    const value = JSON.parse(raw ?? "null");
    if (!value || value.version !== 1 || !value.best || typeof value.best !== "object" || Array.isArray(value.best)) return emptyProgress();
    const best: ExplorerProgress["best"] = {};
    for (const id of ["first-ride", "change-lines", "red-fort"]) {
      const r = value.best[id];
      if (r && Number.isFinite(r.elapsedS) && r.elapsedS >= 0 && ["gold", "silver", "bronze"].includes(r.medal))
        best[id] = { elapsedS: r.elapsedS, medal: r.medal, points: r.medal === "gold" ? 300 : r.medal === "silver" ? 200 : 100 };
    }
    const strings = (a: unknown) => Array.isArray(a) ? [...new Set(a.filter((s): s is string => typeof s === "string" && s.length < 100))].slice(0, 1000) : [];
    return { version: 1, best, stations: strings(value.stations), places: strings(value.places) };
  } catch { return emptyProgress(); }
}

// A deliberately small nominal platform lane, clear of tracks and outer stairwells.
export const PLATFORM_ZONE = { along: 18, minAcross: 4.8, maxAcross: 7, gateAlong: 0, gateAcross: 5.8 };
export function clampPlayer(along: number, across: number) {
  return { along: Math.max(-PLATFORM_ZONE.along, Math.min(PLATFORM_ZONE.along, along)),
    across: Math.max(PLATFORM_ZONE.minAcross, Math.min(PLATFORM_ZONE.maxAcross, across)) };
}
export const nearBoardingGate = (p: { along: number; across: number }) => Math.hypot(p.along, p.across - PLATFORM_ZONE.gateAcross) <= 3;
