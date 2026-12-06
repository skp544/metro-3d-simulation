import { TRAIN } from "../../constants/scene.ts";
import { leftNormals, pointAt, type RoutePath3D, type V3 } from "./geometry.ts";

export const UNDERGROUND_Y = -2;

const normalsCache = new WeakMap<V3[], [number, number][]>();
const cachedNormals = (points: V3[]) => {
  let n = normalsCache.get(points);
  if (!n) {
    n = leftNormals(points);
    normalsCache.set(points, n);
  }
  return n;
};

/** Keep a train consist centered inside [0, endKm] so terminal clamping never stacks coaches onto each other. */
export function clampedConsistCenterKm(
  stateKm: number,
  endKm: number,
  fleet: { formation: number[]; carLength: number },
): number {
  const halfConsistKm = (fleet.formation.length * fleet.carLength) / 2000;
  if (endKm <= halfConsistKm * 2) return endKm * 0.5;
  return Math.min(endKm - halfConsistKm, Math.max(halfConsistKm, stateKm));
}

/** Include both ends and every car: Auto X-ray stays on until the entire consist leaves the tunnel. */
export function consistUnderground(path: RoutePath3D, km: number, cars: number = TRAIN.cars, carLength: number = TRAIN.carLength) {
  const halfKm = cars * carLength / 2000;
  for (let i = 0; i <= cars; i++) {
    const at = km - halfKm + i * carLength / 1000;
    if (pointAt(path.points, path.km, at).position[1] < UNDERGROUND_Y) return true;
  }
  return false;
}

/** Grade across a car's wheelbase-sized sample; geographic coordinates never enter this function. */
export function trainPitch(path: RoutePath3D, km: number, dir: 1 | -1) {
  const a = pointAt(path.points, path.km, km - 0.005).position;
  const b = pointAt(path.points, path.km, km + 0.005).position;
  return Math.atan2((b[1] - a[1]) * dir, Math.hypot(b[0] - a[0], b[2] - a[2]));
}

/** Sample a point along the rendered left-hand rail centerline (continuous across polyline bends). */
export function trackPointAt(path: RoutePath3D, km: number, lateralOffset: number): V3 {
  const { points, km: kms } = path;
  let [lo, hi] = [1, points.length - 1];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (kms[mid] < km) lo = mid + 1;
    else hi = mid;
  }
  const i = lo;
  const [a, b] = [points[i - 1], points[i]];
  const t = kms[i] > kms[i - 1] ? Math.min(1, Math.max(0, (km - kms[i - 1]) / (kms[i] - kms[i - 1]))) : 0;
  const n = cachedNormals(points);
  const [na, nb] = [n[i - 1], n[i]];
  const ax = a[0] + na[0] * lateralOffset;
  const az = a[2] + na[1] * lateralOffset;
  const bx = b[0] + nb[0] * lateralOffset;
  const bz = b[2] + nb[1] * lateralOffset;
  return [ax + t * (bx - ax), a[1] + t * (b[1] - a[1]), az + t * (bz - az)];
}

/**
 * Smooth car pose by placing front and rear bogies on the continuous rail centerline (`bogieHalfM` = 7 m).
 * Eliminates both per-vertex yaw snapping and lateral rail jumps around curves.
 */
export function carPose(
  path: RoutePath3D,
  carKm: number,
  dir: 1 | -1,
  trackOffset: number,
  bogieHalfM = 7,
) {
  const end = path.km.at(-1)!;
  const lat = dir * trackOffset;
  const halfKm = bogieHalfM / 1000;
  let frontKm = Math.min(end, Math.max(0, carKm + dir * halfKm));
  let rearKm = Math.min(end, Math.max(0, carKm - dir * halfKm));
  const atTerminal = Math.abs(frontKm - rearKm) < 0.001;
  if (atTerminal) {
    // Near a terminal endpoint, orient from a 2*halfKm chord inside the end while centering at carKm.
    frontKm = dir > 0 ? Math.min(end, Math.max(rearKm + 2 * halfKm, frontKm)) : Math.max(0, Math.min(rearKm - 2 * halfKm, frontKm));
    rearKm = dir > 0 ? Math.max(0, frontKm - 2 * halfKm) : Math.min(end, frontKm + 2 * halfKm);
  }
  const front = trackPointAt(path, frontKm, lat);
  const rear = trackPointAt(path, rearKm, lat);
  const position: V3 = atTerminal
    ? trackPointAt(path, Math.min(end, Math.max(0, carKm)), lat)
    : [(front[0] + rear[0]) * 0.5, (front[1] + rear[1]) * 0.5, (front[2] + rear[2]) * 0.5];
  const dx = front[0] - rear[0];
  const dy = front[1] - rear[1];
  const dz = front[2] - rear[2];
  return {
    position,
    yaw: Math.atan2(dx, dz),
    pitch: Math.atan2(dy, Math.hypot(dx, dz)),
  };
}
