// Nominal line-end metro & RRTS depots for night-duty stabling (23:30–05:30 IST).
// Derived algorithmically from existing route terminal geometry in Scene3DData (never invents real station/OSM coordinates).
// Explicit .ts imports: also tested directly under Node's test runner.
import * as THREE from "three";
import { STRUCTURE as S } from "../../constants/scene.ts";
import type { SimTrain } from "../../utils/trainSim.ts";
import { extrudeRect, offsetPath } from "./buildStructures.ts";
import type { RoutePath3D, Scene3DData } from "./geometry.ts";

export type V3 = [number, number, number];

export interface DepotBay {
  depotId: string;
  lineId: string;
  bayIndex: number;
  trackStart: V3; // depot throat (entry side)
  trackEnd: V3; // buffer-stop end
  parkCenter: V3; // parked train center
  yaw: number; // train nose heading along outward bay vector
}

export interface DepotLayout {
  depotId: string;
  lineId: string;
  routeId: string;
  atRouteEnd: "start" | "end";
  anchor: V3; // route terminal coordinate
  yaw: number; // atan2(dx, dz) pointing along yard length from anchor
  apron: { center: V3; length: number; width: number };
  shedRoof: { center: V3; length: number; width: number; y: number };
  shedWalls: { center: V3; length: number; width: number; height: number; y: number }[];
  shedFascia: { center: V3; length: number; width: number; height: number; y: number };
  tracks: V3[][]; // parallel yard stabling tracks + throat ramp leads
  floodlightPoles: THREE.Matrix4[];
  floodlightBulbs: THREE.Matrix4[];
  bays: DepotBay[];
}

const LEAD_RAMP_M = 120;
const BAY_TRACK_SPACING_M = 6.2;
const BAY_SLOT_PITCH_M = 152; // fits 6-car DMRC (~130 m) and 6-car RRTS (~136 m) trains cleanly
const YARD_GROUND_Y = 0.22;
const SHED_HEIGHT_M = 8.4;

function xzNorm(dx: number, dz: number): [number, number] {
  const len = Math.hypot(dx, dz) || 1;
  return [dx / len, dz / len];
}

function terminalScore(path: RoutePath3D, end: "start" | "end"): number {
  const p = end === "start" ? path.points[0] : path.points[path.points.length - 1];
  const distFromHub = Math.hypot(p[0], p[2]);
  // Strongly prefer surface/elevated outer suburbs over deep underground central portals.
  const surfaceBonus = p[1] >= -1 ? 50_000 : 0;
  return surfaceBonus + distFromHub;
}

/** Pick one outer terminus per line for a nominal stabling depot without modifying real geo data. */
function selectDepotAnchor(paths: RoutePath3D[]): { path: RoutePath3D; end: "start" | "end" } | null {
  let best: { path: RoutePath3D; end: "start" | "end"; score: number } | null = null;
  for (const path of paths) {
    if (path.points.length < 2) continue;
    for (const end of ["start", "end"] as const) {
      const score = terminalScore(path, end);
      if (!best || score > best.score) best = { path, end, score };
    }
  }
  return best ? { path: best.path, end: best.end } : null;
}

/** Build nominal stabling depot yards and bay assignments for each line in the 3D scene. */
export function buildDepots(
  scene: Pick<Scene3DData, "paths">,
  trains: Pick<SimTrain, "id" | "lineId" | "routeId">[],
): DepotLayout[] {
  const pathsByLine = new Map<string, RoutePath3D[]>();
  for (const p of scene.paths) {
    const arr = pathsByLine.get(p.lineId) ?? [];
    arr.push(p);
    pathsByLine.set(p.lineId, arr);
  }
  const trainsByLine = new Map<string, number>();
  for (const t of trains) {
    trainsByLine.set(t.lineId, (trainsByLine.get(t.lineId) ?? 0) + 1);
  }

  const depots: DepotLayout[] = [];
  const usedCoords: [number, number][] = [];

  for (const [lineId, linePaths] of pathsByLine) {
    const picked = selectDepotAnchor(linePaths);
    if (!picked) continue;
    const { path, end } = picked;
    const pts = path.points;
    const anchor = end === "start" ? pts[0] : pts[pts.length - 1];
    const neighbor = end === "start" ? pts[Math.min(2, pts.length - 1)] : pts[Math.max(0, pts.length - 3)];
    // Outward tangent from terminus into open ground beyond the last station.
    let [tx, tz] = xzNorm(anchor[0] - neighbor[0], anchor[2] - neighbor[2]);
    // Nudge slightly laterally if an existing line depot shares almost the same outer terminus (e.g. Meerut / Aqua).
    let lateralShift = 0;
    for (const [ux, uz] of usedCoords) {
      if (Math.hypot(anchor[0] + tx * 220 - ux, anchor[2] + tz * 220 - uz) < 120) {
        lateralShift += 95;
      }
    }
    const [rx, rz] = [-tz, tx];
    const depotId = `depot_${lineId}`;
    const trainCount = Math.max(4, trainsByLine.get(lineId) ?? 6);
    const slotsPerTrack = trainCount > 14 ? 3 : 2;
    const trackCount = Math.max(4, Math.ceil(trainCount / slotsPerTrack));
    const yardWidth = (trackCount - 1) * BAY_TRACK_SPACING_M + 14;
    const bayLen = slotsPerTrack * BAY_SLOT_PITCH_M + 26;

    const toYard = (along: number, side: number, y: number): V3 => [
      anchor[0] + tx * along + rx * (side + lateralShift),
      y,
      anchor[2] + tz * along + rz * (side + lateralShift),
    ];

    const startY = anchor[1] >= -1 ? anchor[1] : YARD_GROUND_Y;
    const apronCenter = toYard(LEAD_RAMP_M + bayLen * 0.5, 0, YARD_GROUND_Y - 0.14);
    usedCoords.push([apronCenter[0], apronCenter[2]]);

    const tracks: V3[][] = [];
    const bays: DepotBay[] = [];
    const bayYaw = Math.atan2(tx, tz);

    for (let i = 0; i < trackCount; i++) {
      const side = (i - (trackCount - 1) / 2) * BAY_TRACK_SPACING_M;
      const throat = toYard(LEAD_RAMP_M, side, YARD_GROUND_Y);
      const midRamp = toYard(LEAD_RAMP_M * 0.52, side * 0.55, (startY + YARD_GROUND_Y) * 0.5);
      const endPt = toYard(LEAD_RAMP_M + bayLen, side, YARD_GROUND_Y);
      tracks.push([
        [anchor[0], startY, anchor[2]],
        midRamp,
        throat,
        endPt,
      ]);

      for (let slot = 0; slot < slotsPerTrack; slot++) {
        // Fill rear inspection bays first, then forward bays so parked fleet clusters inside & outside the shed.
        const distIntoYard = LEAD_RAMP_M + 20 + (slotsPerTrack - 1 - slot + 0.5) * BAY_SLOT_PITCH_M;
        const parkCenter = toYard(distIntoYard, side, YARD_GROUND_Y);
        bays.push({
          depotId,
          lineId,
          bayIndex: slot * trackCount + i,
          trackStart: throat,
          trackEnd: endPt,
          parkCenter,
          yaw: bayYaw,
        });
      }
    }
    bays.sort((a, b) => a.bayIndex - b.bayIndex);

    // Inspection & maintenance shed covering the rear ~155 m of the central 3 tracks.
    const shedTracks = Math.min(trackCount, 3);
    const shedWidth = shedTracks * BAY_TRACK_SPACING_M + 5;
    const shedLength = 152;
    const shedAlong = LEAD_RAMP_M + bayLen - shedLength * 0.5 - 6;
    const shedRoofCenter = toYard(shedAlong, 0, YARD_GROUND_Y + SHED_HEIGHT_M);
    const shedWalls = [-shedWidth * 0.5 + 0.3, shedWidth * 0.5 - 0.3].map((s) => ({
      center: toYard(shedAlong, s, YARD_GROUND_Y + SHED_HEIGHT_M * 0.5),
      length: shedLength,
      width: 0.6,
      height: SHED_HEIGHT_M,
      y: YARD_GROUND_Y + SHED_HEIGHT_M * 0.5,
    }));
    const shedFascia = {
      center: toYard(shedAlong, 0, YARD_GROUND_Y + SHED_HEIGHT_M + 0.55),
      length: shedLength + 0.8,
      width: shedWidth + 0.8,
      height: 0.9,
      y: YARD_GROUND_Y + SHED_HEIGHT_M + 0.55,
    };

    // High-mast yard floodlight towers along both sides of the stabling apron.
    const floodlightPoles: THREE.Matrix4[] = [];
    const floodlightBulbs: THREE.Matrix4[] = [];
    const mastQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), bayYaw);
    for (const sideSign of [-1, 1]) {
      const sideOffset = sideSign * (yardWidth * 0.5 - 2.0);
      for (let m = 0; m < 3; m++) {
        const along = LEAD_RAMP_M + (bayLen * (m + 0.5)) / 3;
        const p = toYard(along, sideOffset, YARD_GROUND_Y);
        floodlightPoles.push(
          new THREE.Matrix4().compose(new THREE.Vector3(p[0], YARD_GROUND_Y + 9, p[2]), mastQuat, new THREE.Vector3(0.45, 18, 0.45)),
        );
        floodlightBulbs.push(
          new THREE.Matrix4().compose(new THREE.Vector3(p[0], YARD_GROUND_Y + 18.1, p[2]), mastQuat, new THREE.Vector3(1.6, 0.7, 1.0)),
        );
      }
    }

    depots.push({
      depotId,
      lineId,
      routeId: path.routeId,
      atRouteEnd: end,
      anchor,
      yaw: bayYaw,
      apron: { center: apronCenter, length: bayLen + 24, width: yardWidth },
      shedRoof: { center: shedRoofCenter, length: shedLength, width: shedWidth, y: YARD_GROUND_Y + SHED_HEIGHT_M },
      shedWalls,
      shedFascia,
      tracks,
      floodlightPoles,
      floodlightBulbs,
      bays,
    });
  }

  return depots;
}

/** Build a box transform centered at `center` rotated around Y by `yaw` (local +Z aligns with yard forward axis). */
export function depotBoxMatrix(center: V3, yaw: number, widthX: number, heightY: number, lengthZ: number): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(center[0], center[1], center[2]),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
    new THREE.Vector3(widthX, heightY, lengthZ),
  );
}

/** Blend a railcar pose between mainline track coordinates and a parked stabling bay inside the depot. */
export function depotCarPose(
  bay: DepotBay,
  carOffsetM: number,
  depotProgress: number,
  mainline: { position: V3; yaw: number; pitch: number },
): { position: V3; yaw: number; pitch: number } {
  const dirX = Math.sin(bay.yaw);
  const dirZ = Math.cos(bay.yaw);
  const bayPos: V3 = [
    bay.parkCenter[0] + dirX * carOffsetM,
    bay.parkCenter[1],
    bay.parkCenter[2] + dirZ * carOffsetM,
  ];
  if (depotProgress >= 0.999) {
    return { position: bayPos, yaw: bay.yaw, pitch: 0 };
  }
  const s = depotProgress * depotProgress * (3 - 2 * depotProgress);
  const yawDiff = Math.atan2(Math.sin(bay.yaw - mainline.yaw), Math.cos(bay.yaw - mainline.yaw));
  return {
    position: [
      mainline.position[0] + (bayPos[0] - mainline.position[0]) * s,
      mainline.position[1] + (bayPos[1] - mainline.position[1]) * s,
      mainline.position[2] + (bayPos[2] - mainline.position[2]) * s,
    ],
    yaw: mainline.yaw + yawDiff * s,
    pitch: mainline.pitch * (1 - s),
  };
}

/** Build instanced boxes and merged ballast/rails/OHE geometry for visible nominal depots. */
export function buildDepotMeshes(
  depots: DepotLayout[],
  colors: Map<string, string>,
  hiddenLines: string[],
) {
  const visible = depots.filter((d) => !hiddenLines.includes(d.lineId));
  const plain: [number, number, number] = [1, 1, 1];
  const aprons: THREE.Matrix4[] = [];
  const shedWalls: THREE.Matrix4[] = [];
  const shedRoofs: THREE.Matrix4[] = [];
  const shedFascias: THREE.Matrix4[] = [];
  const fasciaColors: THREE.Color[] = [];
  const floodPoles: THREE.Matrix4[] = [];
  const floodBulbs: THREE.Matrix4[] = [];
  const trackPaths: { points: V3[]; color: [number, number, number] }[] = [];
  const railsPaths: { points: V3[]; color: [number, number, number] }[] = [];
  const wirePaths: { points: V3[]; color: [number, number, number] }[] = [];

  for (const d of visible) {
    aprons.push(depotBoxMatrix(d.apron.center, d.yaw, d.apron.width, 0.24, d.apron.length));
    shedRoofs.push(depotBoxMatrix(d.shedRoof.center, d.yaw, d.shedRoof.width, 0.45, d.shedRoof.length));
    for (const w of d.shedWalls) {
      shedWalls.push(depotBoxMatrix(w.center, d.yaw, w.width, w.height, w.length));
    }
    shedFascias.push(depotBoxMatrix(d.shedFascia.center, d.yaw, d.shedFascia.width, d.shedFascia.height, d.shedFascia.length));
    fasciaColors.push(new THREE.Color(colors.get(d.lineId) ?? "#3b82f6"));
    floodPoles.push(...d.floodlightPoles);
    floodBulbs.push(...d.floodlightBulbs);

    for (const t of d.tracks) {
      trackPaths.push({ points: t, color: plain });
      railsPaths.push({ points: offsetPath(t, S.railHalfGauge), color: plain });
      railsPaths.push({ points: offsetPath(t, -S.railHalfGauge), color: plain });
      wirePaths.push({ points: t, color: plain });
    }
  }

  return {
    aprons,
    shedWalls,
    shedRoofs,
    shedFascias,
    fasciaColors,
    floodPoles,
    floodBulbs,
    ballast: trackPaths.length ? extrudeRect(trackPaths, 1.9, -0.1, S.sleeper.top - 0.05, ["top", "left", "right"]) : null,
    rails: railsPaths.length ? extrudeRect(railsPaths, S.railHalfWidth, S.sleeper.top, S.railTop, ["top", "left", "right"]) : null,
    oheWires: wirePaths.length ? extrudeRect(wirePaths, S.ohe.wireHalfWidth, S.ohe.contactHeight - 0.03, S.ohe.contactHeight + 0.03, ["top", "left", "right"]) : null,
  };
}
