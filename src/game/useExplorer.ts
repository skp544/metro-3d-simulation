import { useCallback, useEffect } from "react";
import { boardTrain, canBoard, canExit, changePlatform, discoverPlace, exitTrain, nearBoardingGate, observeRide, type Mission } from "./explorer";
import { useExplorerStore, skipWait } from "../store/useExplorerStore";
import { simSeconds, useMapStore } from "../store/useMapStore";
import { useSimNow } from "../store/useSimNow";
import type { Service } from "../utils/trainSim";

export function useExplorer(mission: Mission, service: Service) {
  const game = useExplorerStore();
  const controls = useMapStore(s => s.trainControls);
  const now = useSimNow(100);
  const run = game.run!;
  const leg = mission.journey.legs[run.legIndex];
  const train = service.trains.find(t => t.id === run.trainId);
  const riding = train ? service.stateAt(train, now, controls) : null;
  const arrival = run.stage === "platform" ? service.nextArrivals(run.stationId, now, controls)
    .find(a => a.routeId === leg.routeId && a.terminusId === leg.towardsId) : undefined;
  const candidate = arrival && service.trains.find(t => t.id === arrival.trainId);
  const candidateState = candidate ? service.stateAt(candidate, now, controls) : null;
  const nearGate = nearBoardingGate(game.player);
  const boardable = !!candidateState && canBoard(run, mission, candidateState, nearGate);
  const exitable = !!riding && canExit(run, mission, riding);

  useEffect(() => {
    const pressed = new Set<string>();
    const keys = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]") || document.activeElement?.matches("input,textarea,select,[contenteditable=true]")) return;
      if (keys.includes(e.code)) { e.preventDefault(); pressed.add(e.code); }
    };
    const up = (e: KeyboardEvent) => pressed.delete(e.code);
    const clear = () => { pressed.clear(); useExplorerStore.getState().setMovement(0, 0); };
    let last = performance.now();
    // Input advances independently of GPU frames, including on slower browser renderers.
    const timer = setInterval(() => {
      const now = performance.now(), dt = Math.min((now - last) / 1000, .25); last = now;
      const g = useExplorerStore.getState();
      if (g.run?.stage !== "platform" || document.hidden || document.querySelector("dialog[open]")) { pressed.clear(); return; }
      const along = Math.max(-1, Math.min(1, g.movement.along + Number(pressed.has("KeyW") || pressed.has("ArrowUp")) - Number(pressed.has("KeyS") || pressed.has("ArrowDown"))));
      const across = Math.max(-1, Math.min(1, g.movement.across + Number(pressed.has("KeyA") || pressed.has("ArrowLeft")) - Number(pressed.has("KeyD") || pressed.has("ArrowRight"))));
      if (along || across) { const length = Math.hypot(along, across); g.move(along / length * dt * 4, across / length * dt * 4); }
    }, 33);
    window.addEventListener("keydown", down); window.addEventListener("keyup", up); window.addEventListener("blur", clear);
    return () => { clearInterval(timer); window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", clear); };
  }, []);

  useEffect(() => {
    if (!riding) return;
    const current = useExplorerStore.getState().run;
    if (!current) return;
    const next = observeRide(current, riding);
    if (next !== current) useExplorerStore.getState().applyRun(next, mission);
    // Arrival assist: keep the doors available while the player reads the exit prompt.
    if (canExit(current, mission, riding) && useMapStore.getState().playing) useMapStore.getState().togglePlay();
  }, [riding, mission]);

  useEffect(() => {
    const pauseWhenHidden = () => {
      if (document.hidden && useMapStore.getState().playing) useMapStore.getState().togglePlay();
      useExplorerStore.getState().setMovement(0, 0);
    };
    document.addEventListener("visibilitychange", pauseWhenHidden);
    return () => document.removeEventListener("visibilitychange", pauseWhenHidden);
  }, []);

  const interact = useCallback(() => {
    const g = useExplorerStore.getState(), r = g.run;
    if (!r || r.stage === "complete") return;
    const s = useMapStore.getState(), time = simSeconds(s);
    let next = r;
    if (r.stage === "platform") {
      const arrival = service.nextArrivals(r.stationId, time, s.trainControls).find(a => a.routeId === leg.routeId && a.terminusId === leg.towardsId);
      const t = service.trains.find(t => t.id === arrival?.trainId);
      if (t) next = boardTrain(r, mission, service.stateAt(t, time, s.trainControls), nearBoardingGate(g.player));
    } else if (r.stage === "riding") {
      const t = service.trains.find(t => t.id === r.trainId);
      if (t) next = exitTrain(r, mission, service.stateAt(t, time, s.trainControls), time);
    } else if (r.stage === "transfer") {
      next = changePlatform(r); g.resetPlayer();
    } else if (r.stage === "discovery") {
      if (!g.visitingPlace) { g.visitPlace(); return; }
      next = discoverPlace(r, mission, mission.placeId!, time);
    }
    g.applyRun(next, mission);
    if (next !== r) {
      g.recenter();
      if (next.stage === "complete") { if (s.playing) s.togglePlay(); }
      else if (!useMapStore.getState().playing) useMapStore.getState().togglePlay();
      if (next.stage === "transfer" || next.stage === "discovery") g.resetPlayer();
    }
  }, [leg.routeId, leg.towardsId, mission, service]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code !== "KeyE" || e.repeat || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]") ||
        document.activeElement?.matches("input,textarea,select,[contenteditable=true]")) return;
      e.preventDefault(); interact();
    };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, [interact]);
  return { run, leg, riding, arrival, nearGate, boardable, exitable, now, interact,
    wait: () => { if (arrival) { skipWait(arrival.inS); game.recenter(); } } };
}
