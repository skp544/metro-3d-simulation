import assert from "node:assert/strict";
import { test } from "node:test";
import { carPose, clampedConsistCenterKm, consistUnderground, trainPitch } from "./trainGeometry.ts";
import { carOffset, FLEETS } from "./trainFleet.ts";
import type { RoutePath3D } from "./geometry.ts";
import { groundVisible } from "../../utils/underground.ts";

const path: RoutePath3D = { routeId: "test", lineId: "test", km: [0, 0.2, 0.4, 0.6], points: [[0, 10, 0], [200, 10, 0], [400, -10, 0], [600, -10, 0]] };

test("automatic X-ray includes the leading and trailing cars at a tunnel portal", () => {
  assert.equal(consistUnderground(path, 0.1), false);
  assert.equal(consistUnderground(path, 0.3), true, "centre is at surface, leading cars are below");
  assert.equal(consistUnderground(path, 0.5), true);
  assert.equal(consistUnderground(path, 0.24), false, "entire train is above the underground threshold");
});

test("car pitch follows grades and reverses correctly with travel direction", () => {
  assert.equal(trainPitch(path, 0.1, 1), 0);
  const down = trainPitch(path, 0.3, 1);
  assert.ok(Math.abs(down - Math.atan(-0.1)) < 1e-10);
  assert.ok(Math.abs(trainPitch(path, 0.3, -1) + down) < 1e-10);
  assert.ok(Number.isFinite(trainPitch(path, 0, 1)));
});

test("Auto X-ray uses the regional fleet's full length at portals", () => {
  assert.equal(consistUnderground(path, 0.26, 6, 22), true, "RRTS leading end crosses the portal");
  assert.equal(consistUnderground(path, 0.26, 3, 22), false, "short Meerut formation remains above ground");
  assert.equal(consistUnderground(path, 0.28, 4, 21.6), true, "Aqua leading end crosses the portal");
});

test("manual underground modes override Auto; Auto only trusts the currently followed train", () => {
  const s = { follow: { trainId: "A" }, undergroundFollow: { trainId: "A", underground: true } };
  assert.equal(groundVisible({ ...s, undergroundMode: "auto" }), false);
  assert.equal(groundVisible({ ...s, undergroundMode: "surface" }), true);
  assert.equal(groundVisible({ ...s, undergroundMode: "underground", follow: null }), false);
  assert.equal(groundVisible({ ...s, undergroundMode: "auto", follow: null }), true);
  assert.equal(groundVisible({ ...s, undergroundMode: "auto", follow: { trainId: "B" } }), true);
  assert.equal(groundVisible({ ...s, undergroundMode: "auto", undergroundFollow: { trainId: "A", underground: false } }), true);
});

test("carPose turns continuously around sharp polyline bends without yaw or lateral jumps", () => {
  // 90-degree corner at x=100, z=0 -> x=100, z=100 (each leg 0.1 km, total 0.2 km)
  const corner: RoutePath3D = {
    routeId: "corner",
    lineId: "red",
    km: [0, 0.1, 0.2],
    points: [[0, 12, 0], [100, 12, 0], [100, 12, 100]],
  };
  let prev = carPose(corner, 0.08, 1, 2);
  let maxYawStep = 0;
  let maxPosStep = 0;
  // Step 0.5 m at a time across the corner (from 80 m to 120 m)
  for (let m = 80.5; m <= 120; m += 0.5) {
    const cur = carPose(corner, m / 1000, 1, 2);
    const dyaw = Math.abs(Math.atan2(Math.sin(cur.yaw - prev.yaw), Math.cos(cur.yaw - prev.yaw)));
    const dpos = Math.hypot(cur.position[0] - prev.position[0], cur.position[2] - prev.position[2]);
    maxYawStep = Math.max(maxYawStep, dyaw);
    maxPosStep = Math.max(maxPosStep, dpos);
    prev = cur;
  }
  assert.ok(maxYawStep < 0.08, `yaw turns smoothly per 0.5 m step (got ${maxYawStep.toFixed(4)} rad)`);
  assert.ok(maxPosStep < 0.6, `no lateral teleport at vertex (max step ${maxPosStep.toFixed(3)} m)`);
  // Terminals remain finite
  for (const km of [0, 0.2]) {
    const end = carPose(corner, km, 1, 2);
    assert.ok(end.position.every(Number.isFinite) && Number.isFinite(end.yaw) && Number.isFinite(end.pitch));
  }
});

test("clampedConsistCenterKm preserves exact coach spacing at route terminals", () => {
  const endKm = 12.238;
  for (const fleet of [FLEETS.dmrc, FLEETS.rrts, FLEETS.aqua, FLEETS.rapid_metro]) {
    for (const rawKm of [0, endKm]) {
      for (const dir of [1, -1] as const) {
        const center = clampedConsistCenterKm(rawKm, endKm, fleet);
        const kms = fleet.formation.map((_, j) => center + (dir * carOffset(fleet, j)) / 1000);
        for (const k of kms) assert.ok(k >= 0 && k <= endKm, `${fleet.id} car inside [0, endKm] (${k})`);
        for (let j = 1; j < kms.length; j++) {
          assert.ok(Math.abs(Math.abs(kms[j - 1] - kms[j]) * 1000 - fleet.carLength) < 1e-6, `${fleet.id} adjacent coaches must stay ${fleet.carLength} m apart`);
        }
      }
    }
  }
});
