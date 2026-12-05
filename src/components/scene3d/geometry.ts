// Network GeoJSON → 3D track runs, continuous route paths and station points (metres; x east, y up, z south).
// Explicit .ts imports: this module is also loaded directly by Node's test runner.
import { VERTICAL_EXAGGERATION } from "../../constants/scene.ts";
import type { InfraType, LinesFC, RoutesFC, SegmentsFC, StationsFC } from "../../data/types.ts";
import { boundsCentre, createProjection, type Projection } from "../../utils/projection.ts";
import { heightProfile, type Run } from "../../utils/trackProfile.ts";

export type V3 = [number, number, number];

/** Consecutive segments of one route with the same track type, as one polyline. */
export interface TrackRun3D {
  id: string;
  lineId: string;
  type: InfraType;
  points: V3[];
}

/** A whole route as one polyline (for structures that follow height rather than type, e.g. viaducts on ramps). */
export interface RoutePath3D {
  routeId: string;
  lineId: string;
  points: V3[];
  /** Distance of each point from the route's first stop (km): the same measure as stopKm and the train simulation. */
  km: number[];
}

export interface StationPoint3D {
  stationId: string;
  lineId: string | null; // null = the interchange marker itself
  stationType: string;
  position: V3;
  /** Track heading at the platform, radians about +y (0 = +x). Null for interchange markers. */
  yaw: number | null;
}

export interface Scene3DData {
  projection: Projection;
  runs: TrackRun3D[];
  paths: RoutePath3D[];
  stations: StationPoint3D[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

/** The parts of the loaded network the 3D scene needs (a full `Network` fits). */
export interface NetworkGeometry {
  lines: LinesFC;
  routes: RoutesFC;
  segments: SegmentsFC;
  stations: StationsFC;
}

export function buildScene3D(network: NetworkGeometry): Scene3DData {
  const projection = createProjection(boundsCentre(network.lines));
  const runs: TrackRun3D[] = [];
  const paths: RoutePath3D[] = [];
  const platforms = new Map<string, { position: V3; yaw: number }>(); // `${stationId}|${lineId}`
  const bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };

  for (const route of network.routes.features) {
    const r = route.properties;
    const segs = network.segments.features.filter((s) => s.properties.routeId === r.id).sort((a, b) => a.properties.id.localeCompare(b.properties.id));

    // Distance along the route (km from the first stop) where each segment starts.
    const starts: number[] = [];
    let km = 0;
    for (const s of segs) {
      starts.push(km);
      km += s.properties.lengthKm;
    }
    const typeRuns: Run[] = [];
    segs.forEach((s, i) => {
      const last = typeRuns.at(-1);
      const end = starts[i] + s.properties.lengthKm;
      if (last?.type === s.properties.trackType) last.toKm = end;
      else typeRuns.push({ type: s.properties.trackType, fromKm: starts[i], toKm: end });
    });
    const heightAt = heightProfile(typeRuns);

    const path: RoutePath3D = { routeId: r.id, lineId: r.lineId, points: [], km: [] };
    const pathKm = path.km;
    let current: TrackRun3D | null = null;
    segs.forEach((s, i) => {
      const xz = s.geometry.coordinates.map((c) => projection.project(c as [number, number]));
      // Spread the segment's length over its vertices in proportion to planar distance.
      const cum = [0];
      for (let j = 1; j < xz.length; j++) cum.push(cum[j - 1] + Math.hypot(xz[j][0] - xz[j - 1][0], xz[j][1] - xz[j - 1][1]));
      const kms = cum.map((c) => starts[i] + (cum.at(-1)! ? (c / cum.at(-1)!) * s.properties.lengthKm : 0));
      const rawPts: V3[] = xz.map(([x, z], j) => {
        bounds.minX = Math.min(bounds.minX, x);
        bounds.maxX = Math.max(bounds.maxX, x);
        bounds.minZ = Math.min(bounds.minZ, z);
        bounds.maxZ = Math.max(bounds.maxZ, z);
        return [x, heightAt(kms[j]) * VERTICAL_EXAGGERATION, z];
      });
      const { points: pts, km: segKms } = smoothSegmentCorners(rawPts, kms);
      const skip = path.points.length ? 1 : 0; // consecutive segments share their joint point
      path.points.push(...pts.slice(skip));
      pathKm.push(...segKms.slice(skip));
      if (current?.type === s.properties.trackType) current.points.push(...pts.slice(1));
      else {
        current = { id: `${r.id}:${runs.length}`, lineId: r.lineId, type: s.properties.trackType, points: pts.slice() };
        runs.push(current);
      }
    });
    paths.push(path);

    // Platforms sit on the track at each stop, facing along it. A station shared by two branches of
    // one line (Yamuna Bank) takes the first branch.
    r.stationIds.forEach((id, i) => {
      const key = `${id}|${r.lineId}`;
      if (!platforms.has(key)) platforms.set(key, pointAt(path.points, pathKm, r.stopKm[i] - r.stopKm[0]));
    });
  }

  const stations: StationPoint3D[] = [];
  for (const f of network.stations.features) {
    const p = f.properties;
    const placed = p.platforms.map((pl) => platforms.get(`${p.id}|${pl.lineId}`));
    p.platforms.forEach((pl, i) => {
      const at = placed[i];
      // Fallback (should not happen: every platform's line stops there) keeps the 2D position on the ground.
      const [x, z] = projection.project(pl.coordinates);
      stations.push({ stationId: p.id, lineId: pl.lineId, stationType: p.stationType, position: at?.position ?? [x, 0, z], yaw: at?.yaw ?? 0 });
    });
    if (p.isInterchange) {
      const [x, z] = projection.project(f.geometry.coordinates as [number, number]);
      const top = Math.max(...placed.map((a) => a?.position[1] ?? 0));
      stations.push({ stationId: p.id, lineId: null, stationType: p.stationType, position: [x, top + 2, z], yaw: null });
    }
  }
  return { projection, runs, paths, stations, bounds };
}

/**
 * Fillet noticeable interior corners (`>= ~8°` turn) with a quadratic Bezier arc while preserving
 * station endpoints and already-dense OSM curves, keeping triangle count within the 1M network budget.
 */
export function smoothSegmentCorners(pts: V3[], kms: number[]): { points: V3[]; km: number[] } {
  if (pts.length < 3) return { points: pts, km: kms };
  const outPts: V3[] = [pts[0]];
  const outKm: number[] = [kms[0]];
  const segStartKm = kms[0];
  const segEndKm = kms[kms.length - 1];

  for (let i = 1; i < pts.length - 1; i++) {
    const pPrev = pts[i - 1];
    const p = pts[i];
    const pNext = pts[i + 1];
    const dx1 = p[0] - pPrev[0];
    const dz1 = p[2] - pPrev[2];
    const l1 = Math.hypot(dx1, dz1);
    const dx2 = pNext[0] - p[0];
    const dz2 = pNext[2] - p[2];
    const l2 = Math.hypot(dx2, dz2);

    // Leave platform clearances (~60 m), densely digitized OSM arcs (< 8 m), and mild bends (< ~8°) untouched.
    const nearStation = kms[i] - segStartKm < 0.06 || segEndKm - kms[i] < 0.06;
    const cos = l1 > 1e-6 && l2 > 1e-6 ? (dx1 * dx2 + dz1 * dz2) / (l1 * l2) : 1;
    if (nearStation || l1 < 8 || l2 < 8 || cos > 0.99) {
      outPts.push(p);
      outKm.push(kms[i]);
      continue;
    }

    const arm = Math.min(24, l1 * 0.34, l2 * 0.34);
    if (arm < 3) {
      outPts.push(p);
      outKm.push(kms[i]);
      continue;
    }

    const fa = 1 - arm / l1;
    const fb = arm / l2;
    const a: V3 = [
      pPrev[0] + (p[0] - pPrev[0]) * fa,
      pPrev[1] + (p[1] - pPrev[1]) * fa,
      pPrev[2] + (p[2] - pPrev[2]) * fa,
    ];
    const b: V3 = [
      p[0] + (pNext[0] - p[0]) * fb,
      p[1] + (pNext[1] - p[1]) * fb,
      p[2] + (pNext[2] - p[2]) * fb,
    ];
    const ka = kms[i - 1] + (kms[i] - kms[i - 1]) * fa;
    const kb = kms[i] + (kms[i + 1] - kms[i]) * fb;
    const steps = cos < 0.85 ? 4 : 2;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const omt = 1 - t;
      outPts.push([
        omt * omt * a[0] + 2 * omt * t * p[0] + t * t * b[0],
        omt * omt * a[1] + 2 * omt * t * p[1] + t * t * b[1],
        omt * omt * a[2] + 2 * omt * t * p[2] + t * t * b[2],
      ]);
      outKm.push(ka + (kb - ka) * t);
    }
  }

  outPts.push(pts[pts.length - 1]);
  outKm.push(kms[kms.length - 1]);
  return { points: outPts, km: outKm };
}

/** Horizontal unit normals to the left of travel at each point (averaged over the neighbouring segments). */
export function leftNormals(points: V3[]): [number, number][] {
  return points.map((_, i) => {
    const [a, b] = [points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]];
    const [dx, dz] = [b[0] - a[0], b[2] - a[2]];
    const len = Math.hypot(dx, dz) || 1;
    return [dz / len, -dx / len];
  });
}

/** Point and heading at distance `km` along a polyline whose vertices sit at `kms` (ascending). Binary search: trains call this per car per frame. */
export function pointAt(points: V3[], kms: number[], km: number) {
  let [lo, hi] = [1, points.length - 1];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (kms[mid] < km) lo = mid + 1;
    else hi = mid;
  }
  const i = lo;
  const [a, b] = [points[i - 1], points[i]];
  const t = kms[i] > kms[i - 1] ? Math.min(1, Math.max(0, (km - kms[i - 1]) / (kms[i] - kms[i - 1]))) : 0;
  return {
    position: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])] as V3,
    yaw: Math.atan2(-(b[2] - a[2]), b[0] - a[0]),
  };
}
