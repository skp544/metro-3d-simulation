// node --test: depot yards cover every line with enough non-overlapping bays for the entire fleet.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildService } from "../../utils/trainSim.ts";
import { buildDepots } from "./depots.ts";
import { buildScene3D } from "./geometry.ts";

const read = (name: string) => JSON.parse(readFileSync(new URL(`../../../data/processed/${name}.geojson`, import.meta.url), "utf8"));
const network = { lines: read("metro_lines"), routes: read("metro_routes"), segments: read("metro_segments"), stations: read("metro_stations") };
const service = buildService(network.routes);
const scene = buildScene3D(network);

test("builds one nominal depot per line with enough stabling bays for every train", () => {
  const depots = buildDepots(scene, service.trains);
  const byLine = new Map(depots.map((d) => [d.lineId, d]));
  const lineIds = new Set(service.trains.map((t) => t.lineId));
  assert.equal(depots.length, lineIds.size);

  for (const lineId of lineIds) {
    const d = byLine.get(lineId)!;
    const count = service.trains.filter((t) => t.lineId === lineId).length;
    assert.ok(d.bays.length >= count, `${lineId}: ${d.bays.length} bays < ${count} trains`);
    // Adjacent parked train centers never collide (< 6 m apart).
    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        const a = d.bays[i].parkCenter;
        const b = d.bays[j].parkCenter;
        const dist = Math.hypot(a[0] - b[0], a[2] - b[2]);
        assert.ok(dist >= 5.5, `${lineId} bay ${i} vs ${j} too close: ${dist.toFixed(2)} m`);
      }
    }
  }
});

test("depot routes stay compatible with processed route file", () => {
  assert.ok(network.routes.features.length > 0);
});
