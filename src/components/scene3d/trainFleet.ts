// Visual profiles only: service timing still comes from trainSim.
// Custom Blender GLBs supply DMRC, Namo Bharat RRTS, Noida Aqua Line, and Meerut Metro fleets.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { TRAIN } from "../../constants/scene.ts";

export interface Fleet {
  id: string;
  models: string[];
  formation: number[]; // model index per car, front to rear; final cab is rotated 180 degrees
  carLength: number;
  carWidth: number;
  bodyHeight: number;
  livery?: Record<string, string>;
}
export const FLEETS: Record<string, Fleet> = {
  dmrc: {
    id: "dmrc",
    models: ["/models/dmrc/dmrc-cab.glb", "/models/dmrc/dmrc-middle.glb"],
    formation: [0, 1, 1, 1, 1, 0],
    carLength: TRAIN.carLength,
    carWidth: TRAIN.carWidth,
    bodyHeight: TRAIN.carHeight,
  },
  rrts: {
    id: "rrts",
    models: ["/models/rrts/rrts-cab.glb", "/models/rrts/rrts-middle.glb"],
    formation: [0, 1, 1, 1, 1, 0],
    carLength: 22,
    carWidth: 3.2,
    bodyHeight: 3.9,
    livery: { shell: "#d5dce0", accent: "#ce242b", orange: "#f0631e" },
  },
  aqua: {
    id: "aqua",
    models: ["/models/aqua/aqua-cab.glb", "/models/aqua/aqua-middle.glb"],
    formation: [0, 1, 1, 0],
    carLength: TRAIN.carLength,
    carWidth: TRAIN.carWidth,
    bodyHeight: TRAIN.carHeight,
  },
  meerut_metro: {
    id: "meerut_metro",
    models: ["/models/meerut/meerut-cab.glb", "/models/meerut/meerut-middle.glb"],
    formation: [0, 1, 0],
    carLength: 22,
    carWidth: 3.2,
    bodyHeight: 3.9,
  },
  rapid_metro: {
    id: "rapid_metro",
    models: ["/models/rapid_metro/rapid-cab.glb", "/models/rapid_metro/rapid-middle.glb"],
    formation: [0, 1, 0],
    carLength: 20,
    carWidth: 3.0,
    bodyHeight: 3.8,
  },
};

export const fleetForLine = (lineId: string): Fleet => FLEETS[lineId] ?? FLEETS.dmrc;
export const FLEET_MODEL_URLS = [...new Set(Object.values(FLEETS).flatMap(f => f.models))];
export const carCapacity = (fleet: Fleet, type: number, trains: number) => fleet.formation.filter(t => t === type).length * trains;
export const carOffset = (fleet: Fleet, car: number) => ((fleet.formation.length - 1) / 2 - car) * fleet.carLength;

/** Bake the source's material colours (with optional per-line livery overrides) into vertex colours so each car needs one instanced draw call. */
export function regionalCarGeometry(
  scene: THREE.Object3D,
  fleet: Fleet,
  liveryOverride?: Record<string, string>,
) {
  scene.updateMatrixWorld(true);
  const livery = liveryOverride ? { ...fleet.livery, ...liveryOverride } : fleet.livery;
  const parts: THREE.BufferGeometry[] = [];
  const body = new THREE.Box3();
  scene.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const original = mesh.geometry;
    const source = original.index ? original.toNonIndexed() : original.clone();
    // glTF mesh quantization can use different typed/normalized attributes per primitive. Unpack them.
    const geometry = new THREE.BufferGeometry();
    for (const name of ["position", "normal"]) {
      const attr = source.getAttribute(name);
      if (!attr) continue;
      const array = new Float32Array(attr.count * 3);
      for (let i = 0; i < attr.count; i++) array.set([attr.getX(i), attr.getY(i), attr.getZ(i)], i * 3);
      geometry.setAttribute(name, new THREE.BufferAttribute(array, 3));
    }
    if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
    geometry.applyMatrix4(mesh.matrixWorld);
    const count = geometry.getAttribute("position").count;
    const colors = new Float32Array(count * 3);
    const materials = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshStandardMaterial[];
    const groups = source.groups.length ? source.groups : [{ start: 0, count, materialIndex: 0 }];
    for (const group of groups) {
      const material = materials[group.materialIndex ?? 0];
      const color = livery?.[material.name] ? new THREE.Color(livery[material.name]) : material.color;
      for (let i = group.start; i < Math.min(count, group.start + group.count); i++) {
        color.toArray(colors, i * 3);
        if (material.name === "shell") body.expandByPoint(new THREE.Vector3().fromBufferAttribute(geometry.getAttribute("position"), i));
      }
    }
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    parts.push(geometry);
    source.dispose();
  });
  const geometry = mergeGeometries(parts);
  parts.forEach(g => g.dispose());
  if (!geometry) throw new Error(`Could not merge ${fleet.id} train car`);
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox!;
  const size = bounds.getSize(new THREE.Vector3());
  const centre = bounds.getCenter(new THREE.Vector3());
  // Height is measured to the shell, preserving pantographs above it instead of squashing the body.
  const bodyTop = body.isEmpty() ? bounds.max.y : body.max.y;
  const scale = new THREE.Vector3(fleet.carWidth / size.x, fleet.bodyHeight / (bodyTop - bounds.min.y), (fleet.carLength - 0.4) / size.z);
  geometry.translate(-centre.x, -bounds.min.y, -centre.z);
  geometry.scale(scale.x, scale.y, scale.z);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
