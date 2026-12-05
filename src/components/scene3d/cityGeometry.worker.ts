import type { City } from "../../data/cityTypes.ts";
import { createProjection } from "../../utils/projection.ts";
import { buildCity } from "./buildCity.ts";
import { packCity, type CityBuildRequest, type CityBuildResponse } from "./cityGeometryTransfer.ts";

const scope = self as unknown as {
  onmessage: (event: MessageEvent<CityBuildRequest>) => void;
  postMessage: (message: CityBuildResponse, transfers?: ArrayBuffer[]) => void;
};
const cache = new Map<string, City>();
let latestNear = 0;
const emptyCity = (): City => ({ buildings: { type: "FeatureCollection", features: [] }, roads: { type: "FeatureCollection", features: [] },
  green: { type: "FeatureCollection", features: [] }, trees: { type: "FeatureCollection", features: [] } });

scope.onmessage = ({ data: request }) => {
  if (request.kind === "near") latestNear = request.id;
  void build(request);
};

async function build(request: CityBuildRequest) {
  try {
    const projection = createProjection(request.origin);
    let city = emptyCity();
    if (request.kind === "near") {
      const queue = [...request.tiles];
      await Promise.all(Array.from({ length: 4 }, async () => {
        while (queue.length) {
          const tile = queue.shift()!;
          if (cache.has(tile.url)) continue;
          const response = await fetch(tile.url);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          cache.set(tile.url, await response.json() as City);
        }
      }));
      if (request.id !== latestNear) return;
      const seen = new Set<string>();
      for (const tile of request.tiles) {
        const source = cache.get(tile.url)!;
        for (const feature of source.buildings.features) if (!seen.has(feature.properties.id)) {
          seen.add(feature.properties.id); city.buildings.features.push(feature);
        }
        for (const feature of source.roads.features) if (!seen.has(`${feature.properties.id}:road`)) {
          seen.add(`${feature.properties.id}:road`); city.roads.features.push(feature);
        }
        city.trees.features.push(...source.trees.features);
      }
      // Project once per tree, rather than repeatedly inside the sorting comparator.
      city.trees.features = city.trees.features.map(feature => {
        const [x, z] = projection.project(feature.geometry.coordinates as [number, number]);
        return { feature, distance: (x - request.target[0]) ** 2 + (z - request.target[1]) ** 2 };
      }).sort((a, b) => a.distance - b.distance).slice(0, request.treeLimit).map(t => t.feature);
    }
    const started = performance.now();
    const built = buildCity(city, projection, request.kind === "near" ? request.exclusions : [], request.kind === "context" ? request.context : undefined);
    const packed = packCity(built);
    scope.postMessage({ id: request.id, kind: request.kind, city: packed.city, buildMs: performance.now() - started }, packed.transfers);
    if (request.kind === "near") {
      const keep = new Set(request.tiles.map(tile => tile.url));
      for (const key of cache.keys()) if (cache.size > 64 && !keep.has(key)) cache.delete(key);
    }
  } catch (error) {
    scope.postMessage({ id: request.id, kind: request.kind, error: error instanceof Error ? error.message : String(error) });
  }
}
