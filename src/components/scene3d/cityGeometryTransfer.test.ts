import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { City, CityManifest } from "../../data/cityTypes.ts";
import { boundsCentre, createProjection } from "../../utils/projection.ts";
import { citySelectionKey } from "../../utils/cityTiles.ts";
import { buildCity } from "./buildCity.ts";
import { disposeCity, packCity, unpackCity } from "./cityGeometryTransfer.ts";

const read = async (path: string) => JSON.parse(await readFile(path, "utf8"));
test("city worker: transferred real tile buffers preserve all geometry, bounds, roads and GPU tree transforms", async () => {
  const manifest: CityManifest = await read("data/processed/city_tiles.json");
  const tile = [...manifest.tiles].sort((a, b) => b.buildings - a.buildings)[0];
  const city: City = await read(`public${tile.url}`);
  const projection = createProjection(boundsCentre(await read("data/processed/metro_lines.geojson")));
  const original = buildCity(city, projection);
  const packed = packCity(original);
  assert.equal(new Set(packed.transfers).size, packed.transfers.length, "every buffer transfers exactly once");
  const restored = unpackCity(structuredClone(packed.city, { transfer: packed.transfers }));
  assert.equal(packed.city.trees[0].byteLength, 0, "ownership moved instead of copying buffers");
  assert.deepEqual(restored.stats, original.stats);
  assert.deepEqual(restored.paths, original.paths);
  for (let i = 0; i < original.chunks.length; i++) {
    const before = original.chunks[i], after = restored.chunks[i];
    assert.equal(before.key, after.key);
    for (const key of ["walls", "roofs", "roads", "curbs", "markings", "land", "water", "banks"] as const) {
      const a = before[key], b = after[key];
      assert.equal(!!a, !!b); if (!a || !b) continue;
      for (const attribute of ["position", "normal", "color", "uv"]) assert.deepEqual(b.getAttribute(attribute).array, a.getAttribute(attribute).array);
      assert.deepEqual(b.boundingBox, a.boundingBox); assert.deepEqual(b.boundingSphere, a.boundingSphere);
    }
  }
  original.trees.forEach((matrices, variant) => matrices.forEach((matrix, i) => assert.deepEqual(new Float32Array(restored.trees[variant][i].elements), new Float32Array(matrix.elements))));
  disposeCity(original); disposeCity(restored);
});

test("city selection: distance reorderings do not rebuild the same scenery; changed source sets do", async () => {
  const manifest: CityManifest = await read("data/processed/city_tiles.json");
  const tiles = manifest.tiles.slice(0, 12);
  assert.equal(citySelectionKey(tiles), citySelectionKey([...tiles].reverse()));
  assert.notEqual(citySelectionKey(tiles), citySelectionKey(tiles.slice(1)));
  assert.notEqual(citySelectionKey(tiles), citySelectionKey(tiles.map((t, i) => i === 0 ? { ...t, url: t.url + "new-source" } : t)));
});
