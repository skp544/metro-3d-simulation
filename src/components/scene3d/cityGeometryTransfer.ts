// Transfer the existing builder's exact buffers; do not triangulate again on the rendering thread.
import * as THREE from "three";
import type { CityTile, EnvironmentContext } from "../../data/cityTypes.ts";
import type { buildCity, landmarkExclusions } from "./buildCity.ts";

export type BuiltCity = ReturnType<typeof buildCity>;
const geometryKeys = ["walls", "roofs", "roads", "curbs", "markings", "land", "water", "banks"] as const;
interface PackedGeometry {
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  uv: Float32Array;
  min: number[];
  max: number[];
  center: number[];
  radius: number;
}
export interface PackedCity {
  chunks: ({ key: string } & Record<typeof geometryKeys[number], PackedGeometry | null>)[];
  trees: Float32Array[];
  paths: BuiltCity["paths"];
  stats: BuiltCity["stats"];
}
export type CityBuildRequest = {
  id: number;
  origin: [number, number];
} & ({ kind: "context"; context: EnvironmentContext } | {
  kind: "near";
  tiles: CityTile[];
  target: [number, number];
  treeLimit: number;
  exclusions: ReturnType<typeof landmarkExclusions>;
});
export type CityBuildResponse = { id: number; kind: CityBuildRequest["kind"] } &
  ({ city: PackedCity; buildMs: number } | { error: string });

export function packCity(city: BuiltCity): { city: PackedCity; transfers: ArrayBuffer[] } {
  const transfers: ArrayBuffer[] = [];
  const pack = (geometry: THREE.BufferGeometry | null): PackedGeometry | null => {
    if (!geometry) return null;
    const attributes = Object.fromEntries(["position", "normal", "color", "uv"].map(key => {
      const data = geometry.getAttribute(key).array as Float32Array;
      transfers.push(data.buffer as ArrayBuffer);
      return [key, data];
    })) as Pick<PackedGeometry, "position" | "normal" | "color" | "uv">;
    return { ...attributes, min: geometry.boundingBox!.min.toArray(), max: geometry.boundingBox!.max.toArray(),
      center: geometry.boundingSphere!.center.toArray(), radius: geometry.boundingSphere!.radius };
  };
  const chunks = city.chunks.map(chunk => ({ key: chunk.key,
    ...Object.fromEntries(geometryKeys.map(key => [key, pack(chunk[key])])) })) as PackedCity["chunks"];
  const trees = city.trees.map(matrices => {
    const data = new Float32Array(matrices.length * 16);
    matrices.forEach((matrix, i) => matrix.toArray(data, i * 16));
    transfers.push(data.buffer);
    return data;
  });
  return { city: { chunks, trees, paths: city.paths, stats: city.stats }, transfers };
}

export function unpackCity(city: PackedCity): BuiltCity {
  const unpack = (data: PackedGeometry | null) => {
    if (!data) return null;
    const geometry = new THREE.BufferGeometry();
    for (const key of ["position", "normal", "color", "uv"] as const)
      geometry.setAttribute(key, new THREE.BufferAttribute(data[key], key === "uv" ? 2 : 3));
    geometry.boundingBox = new THREE.Box3(new THREE.Vector3().fromArray(data.min), new THREE.Vector3().fromArray(data.max));
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3().fromArray(data.center), data.radius);
    return geometry;
  };
  return {
    chunks: city.chunks.map(chunk => ({ key: chunk.key,
      ...Object.fromEntries(geometryKeys.map(key => [key, unpack(chunk[key])])) })) as BuiltCity["chunks"],
    trees: city.trees.map(data => Array.from({ length: data.length / 16 }, (_, i) => new THREE.Matrix4().fromArray(data, i * 16))),
    paths: city.paths, stats: city.stats,
  };
}

export function disposeCity(city: BuiltCity | null) {
  for (const chunk of city?.chunks ?? []) for (const key of geometryKeys) chunk[key]?.dispose();
}
