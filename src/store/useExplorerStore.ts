import { create } from "zustand";
import { clampPlayer, emptyProgress, parseProgress, recordResult, startRun, type ExplorerProgress, type ExplorerRun, type Mission } from "../game/explorer";
import { simSeconds, useMapStore } from "./useMapStore";

const SAVE_KEY = "metro-explorer.progress.v1";
function readSave() {
  try { return parseProgress(localStorage.getItem(SAVE_KEY)); } catch { return emptyProgress(); }
}
const params = new URLSearchParams(location.search);
const mapLink = params.get("mode") === "map" || (params.get("mode") !== "explorer" &&
  (["view", "place", "route", "at", "cam"].some(key => params.has(key)) || !!location.hash));
type Mode = "menu" | "playing" | "map";
type MapSnapshot = Pick<ReturnType<typeof useMapStore.getState>, "view" | "selectedStationId" | "selectedLandmarkId" | "hiddenLines" | "hiddenTrackTypes" | "hiddenStationTypes" | "labels" | "routeFrom" | "routeTo" | "undergroundMode" | "trainControls" | "speed" | "playing">;
let restoreMap: MapSnapshot | null = null;

interface ExplorerState {
  mode: Mode;
  run: ExplorerRun | null;
  progress: ExplorerProgress;
  saveUnavailable: boolean;
  player: { along: number; across: number };
  movement: { along: number; across: number };
  cameraKey: number;
  visitingPlace: boolean;
  detail: boolean;
  toggleDetail: () => void;
  start: (mission: Mission) => void;
  leave: (mode: "menu" | "map") => void;
  applyRun: (run: ExplorerRun, mission: Mission) => void;
  move: (along: number, across: number) => void;
  setMovement: (along: number, across: number) => void;
  resetPlayer: () => void;
  recenter: () => void;
  visitPlace: () => void;
}

export const useExplorerStore = create<ExplorerState>((set, get) => ({
  mode: mapLink ? "map" : "menu", run: null, progress: readSave(), saveUnavailable: false, detail: false,
  toggleDetail: () => set(s => ({ detail: !s.detail })),
  player: { along: -12, across: 5.8 }, movement: { along: 0, across: 0 }, cameraKey: 0, visitingPlace: false,
  start: mission => {
    const s = useMapStore.getState();
    if (!restoreMap) restoreMap = { view: s.view, selectedStationId: s.selectedStationId, selectedLandmarkId: s.selectedLandmarkId,
      hiddenLines: s.hiddenLines, hiddenTrackTypes: s.hiddenTrackTypes, hiddenStationTypes: s.hiddenStationTypes,
      labels: s.labels, routeFrom: s.routeFrom, routeTo: s.routeTo, undergroundMode: s.undergroundMode,
      trainControls: s.trainControls, playing: s.playing, speed: s.speed };
    s.setView("3d");
    s.setSpeed(8);
    if (!s.playing) useMapStore.getState().togglePlay();
    useMapStore.setState({ hiddenLines: [], hiddenTrackTypes: [], hiddenStationTypes: [], labels: "off", selectedStationId: null,
      selectedLandmarkId: null, follow: null, routeFrom: mission.fromId, routeTo: mission.toId, trainControls: {} });
    set({ mode: "playing", run: startRun(mission, simSeconds(useMapStore.getState())),
      player: { along: -12, across: 5.8 }, movement: { along: 0, across: 0 }, visitingPlace: false, cameraKey: get().cameraKey + 1 });
    const url = new URL(location.href); url.searchParams.set("mode", "explorer"); history.replaceState(null, "", url);
  },
  leave: mode => {
    if (restoreMap) {
      const { playing, speed, view, ...rest } = restoreMap;
      const s = useMapStore.getState();
      s.setSpeed(speed);
      s.setView(view);
      if (useMapStore.getState().playing !== playing) useMapStore.getState().togglePlay();
      useMapStore.setState({ ...rest, follow: null });
      restoreMap = null;
    }
    set({ mode, run: null, movement: { along: 0, across: 0 }, visitingPlace: false });
    const url = new URL(location.href); url.searchParams.set("mode", mode === "map" ? "map" : "explorer"); history.replaceState(null, "", url);
  },
  applyRun: (run, mission) => {
    if (run === get().run) return;
    if (run.stage === "complete" && get().run?.stage !== "complete") {
      const progress = recordResult(get().progress, run, mission);
      let saveUnavailable = false;
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(progress)); } catch { saveUnavailable = true; }
      set({ run, progress, saveUnavailable });
    } else set({ run });
  },
  move: (along, across) => set(s => ({ player: clampPlayer(s.player.along + along, s.player.across + across) })),
  setMovement: (along, across) => set({ movement: { along, across } }),
  resetPlayer: () => set(s => ({ player: { along: -12, across: 5.8 }, movement: { along: 0, across: 0 }, cameraKey: s.cameraKey + 1 })),
  recenter: () => set(s => ({ cameraKey: s.cameraKey + 1 })),
  visitPlace: () => set(s => ({ visitingPlace: true, cameraKey: s.cameraKey + 1 })),
}));

/** Explicit game action: advance the shared simulated service to the selected arrival. */
export function skipWait(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return;
  const s = useMapStore.getState();
  useMapStore.setState({ clock: { simAtBase: simSeconds(s) + seconds + .1, realAtBase: performance.now() } });
}
