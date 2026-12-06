import { useEffect, useMemo, useRef, useState } from "react";
import { Html, useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { STRUCTURE, TRAIN } from "../../constants/scene";
import { groundVisible, useMapStore } from "../../store/useMapStore";
import { atmosphereAtIst } from "../../utils/daylight";
import { frameSimSeconds } from "../../utils/simulationClock";
import type { Service, TrainState } from "../../utils/trainSim";
import { depotCarPose, type DepotLayout } from "./depots";
import { pointAt, type Scene3DData } from "./geometry";
import {
  carCapacity,
  carOffset,
  FLEET_MODEL_URLS,
  fleetForLine,
  regionalCarGeometry,
} from "./trainFleet";
import { carPose, clampedConsistCenterKm, UNDERGROUND_Y } from "./trainGeometry";
import { TrainSpeed } from "../ui/TrainSpeed";

const RENDER_RADIUS_M = 5000; // full models only near the view target; further away is sub-pixel anyway

/** Where each train is this frame; shared with the labels and the train dots. */
type Live = Map<
  string,
  { position: THREE.Vector3; state: TrainState; visible: boolean }
>;

export function Trains({
  scene,
  service,
  colors,
  stationNames,
  near,
  depots = [],
}: {
  scene: Scene3DData;
  service: Service;
  colors: Map<string, string>;
  stationNames: Map<string, string>;
  near: boolean;
  depots?: DepotLayout[];
}) {
  const models = useGLTF(FLEET_MODEL_URLS);
  const depotByLine = useMemo(
    () => new Map(depots.map((d) => [d.lineId, d])),
    [depots],
  );
  const lines = useMemo(() => [...colors.keys()], [colors]);
  const paths = useMemo(
    () => new Map(scene.paths.map((p) => [p.routeId, p])),
    [scene.paths],
  );
  const perLine = useMemo(() => {
    const n = new Map<string, number>();
    for (const t of service.trains) n.set(t.lineId, (n.get(t.lineId) ?? 0) + 1);
    return n;
  }, [service]);

  const renderCars = useMemo(
    () =>
      new Map(
        lines.map((lineId) => {
          const fleet = fleetForLine(lineId);
          // DMRC trains take their metro line's colour on the exterior accent bands and emblem.
          const liveryOverride =
            fleet.id === "dmrc" ? { accent: colors.get(lineId)! } : undefined;
          const material = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.42,
            metalness: 0.35,
            envMapIntensity: 0.9,
          });
          return [
            lineId,
            fleet.models.map((url) => ({
              geometry: regionalCarGeometry(
                models[FLEET_MODEL_URLS.indexOf(url)].scene,
                fleet,
                liveryOverride,
              ),
              material,
              scale: new THREE.Vector3(1, 1, 1),
            })),
          ] as const;
        }),
      ),
    [lines, colors, models],
  );

  useEffect(
    () => () => {
      for (const [, parts] of renderCars) {
        parts.forEach((p) => p.geometry.dispose());
        parts[0].material.dispose();
      }
    },
    [renderCars],
  );

  const meshes = useRef(new Map<string, (THREE.InstancedMesh | null)[]>());
  const headLightsRef = useRef<THREE.InstancedMesh>(null);
  const tailLightsRef = useRef<THREE.InstancedMesh>(null);
  const beamsRef = useRef<THREE.InstancedMesh>(null);
  const doorOpeningsRef = useRef<THREE.InstancedMesh>(null);
  const doorLeavesRef = useRef<THREE.InstancedMesh>(null);
  const beamMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#fff2c2",
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [],
  );
  const doorOpenMat = useMemo(
    () => new THREE.MeshBasicMaterial({ color: "#283340" }),
    [],
  );
  const beamMatRef = useRef(beamMat);
  const doorOpenMatRef = useRef(doorOpenMat);
  useEffect(
    () => () => {
      beamMat.dispose();
      doorOpenMat.dispose();
    },
    [beamMat, doorOpenMat],
  );
  const dots = useRef<THREE.Points>(null);
  const live = useRef<Live>(new Map());
  const dotPositions = useMemo(
    () => new Float32Array(service.trains.length * 3),
    [service],
  );
  const dotColors = useMemo(
    () => new Float32Array(service.trains.length * 3),
    [service],
  );
  const lineColors = useMemo(
    () =>
      new Map([...colors].map(([id, color]) => [id, new THREE.Color(color)])),
    [colors],
  );

  const tmp = useMemo(
    () => ({
      m: new THREE.Matrix4(),
      m2: new THREE.Matrix4(),
      q: new THREE.Quaternion(),
      qTravel: new THREE.Quaternion(),
      p: new THREE.Vector3(),
      p2: new THREE.Vector3(),
      s: new THREE.Vector3(),
      e: new THREE.Euler(0, 0, 0, "YXZ"),
      dayDoor: new THREE.Color("#25303d"),
      nightDoor: new THREE.Color("#f5d28c"),
    }),
    [],
  );
  useFrame(({ controls, clock }) => {
    const s = useMapStore.getState();
    const t = frameSimSeconds(s, clock);
    const night = atmosphereAtIst(t).nightFactor;
    beamMatRef.current.opacity = Math.max(0.06, night * 0.28);
    doorOpenMatRef.current.color
      .copy(tmp.dayDoor)
      .lerp(tmp.nightDoor, night * 0.85);
    const target = (controls as unknown as { target?: THREE.Vector3 } | null)
      ?.target;
    const counts = new Map<string, number[]>(
      lines.map((l) => [l, fleetForLine(l).models.map(() => 0)]),
    );
    let headCount = 0;
    let tailCount = 0;
    let beamCount = 0;
    let doorOpenCount = 0;
    let doorLeafCount = 0;
    let dot = 0;
    live.current.clear(); // hidden lines must not leave stale trains behind
    for (const train of service.trains) {
      if (s.hiddenLines.includes(train.lineId)) continue;
      const path = paths.get(train.routeId);
      if (!path) continue;
      const state = service.stateAt(train, t, s.trainControls);
      const fleet = fleetForLine(train.lineId);
      const end = path.km.at(-1)!;
      const trainKm = clampedConsistCenterKm(state.km, end, fleet);
      const depot = depotByLine.get(train.lineId);
      const bay =
        depot && depot.bays.length
          ? depot.bays[train.lineIndex % depot.bays.length]
          : null;
      const dp = state.depotProgress ?? 0;
      const head = pointAt(path.points, path.km, trainKm);
      const position = new THREE.Vector3(...head.position);
      if (bay && dp > 0) {
        position.lerp(new THREE.Vector3(...bay.parkCenter), dp);
      }
      const visible = dp > 0 || position.y > UNDERGROUND_Y || !groundVisible(s);
      live.current.set(train.id, { position, state, visible });
      if (visible) {
        dotPositions.set([position.x, position.y + 6, position.z], 3 * dot);
        lineColors.get(train.lineId)!.toArray(dotColors, 3 * dot++);
      }
      if (!near || !target || position.distanceTo(target) > RENDER_RADIUS_M)
        continue;

      const c = counts.get(train.lineId)!;
      const lineMeshes = meshes.current.get(train.lineId);
      for (let j = 0; j < fleet.formation.length; j++) {
        // Clamp at consist level (`trainKm`) rather than per car so trailing cars never telescope at termini.
        const off = carOffset(fleet, j);
        const carKm = trainKm + (state.dir * off) / 1000;
        const mainlinePose = carPose(
          path,
          carKm,
          state.dir,
          TRAIN.trackOffset,
          fleet.carLength * 0.32,
        );
        const pose =
          bay && dp > 0
            ? depotCarPose(bay, off, dp, mainlinePose)
            : mainlinePose;
        // Cull per car (unless stabled inside a depot bay) at tunnel portals.
        if (dp === 0 && groundVisible(s) && pose.position[1] < UNDERGROUND_Y)
          continue;
        const type = fleet.formation[j];
        const isRearCab = j === fleet.formation.length - 1;
        const yaw = pose.yaw + (isRearCab ? Math.PI : 0);
        tmp.p.set(
          pose.position[0],
          pose.position[1] + STRUCTURE.railTop,
          pose.position[2],
        );
        tmp.m.compose(
          tmp.p,
          tmp.q.setFromEuler(
            tmp.e.set(isRearCab ? pose.pitch : -pose.pitch, yaw, 0, "YXZ"),
          ),
          renderCars.get(train.lineId)![type].scale,
        );
        lineMeshes?.[type]?.setMatrixAt(c[type]++, tmp.m);

        // Active train lighting (headlights, destination board, tail lights) + station platform door openings.
        const placeLocal = (
          qBase: THREE.Quaternion,
          lx: number,
          ly: number,
          lz: number,
          sx: number,
          sy: number,
          sz: number,
        ) => {
          tmp.p2.set(lx, ly, lz).applyQuaternion(qBase).add(tmp.p);
          tmp.s.set(sx, sy, sz);
          return tmp.m2.compose(tmp.p2, qBase, tmp.s);
        };

        const activeRun = dp < 0.99;
        const halfLen = (fleet.carLength - 0.4) * 0.5;
        if (activeRun && j === 0 && headCount + 3 <= 192) {
          for (const sx of [-0.92, 0.92]) {
            headLightsRef.current?.setMatrixAt(
              headCount++,
              placeLocal(tmp.q, sx, 1.32, halfLen - 0.08, 0.34, 0.22, 0.14),
            );
          }
          // Upper LED headcode / destination board indicator.
          headLightsRef.current?.setMatrixAt(
            headCount++,
            placeLocal(tmp.q, 0, 3.12, halfLen - 0.18, 1.1, 0.22, 0.12),
          );
          if (
            (night > 0.15 || pose.position[1] < UNDERGROUND_Y) &&
            beamCount < 64
          ) {
            beamsRef.current?.setMatrixAt(
              beamCount++,
              placeLocal(tmp.q, 0, 0.08, halfLen + 7.5, 3.4, 0.02, 15),
            );
          }
        }
        if (activeRun && isRearCab && tailCount + 2 <= 128) {
          for (const sx of [-0.92, 0.92]) {
            tailLightsRef.current?.setMatrixAt(
              tailCount++,
              placeLocal(tmp.q, sx, 1.38, halfLen - 0.08, 0.34, 0.22, 0.14),
            );
          }
        }
        const doorOpen = state.doorOpen ?? 0;
        if (
          activeRun &&
          doorOpen > 0.02 &&
          doorOpenCount + 3 <= 768 &&
          doorLeafCount + 6 <= 1536
        ) {
          // Local +X in travel orientation faces the left-hand station platform on all cars.
          tmp.qTravel.setFromEuler(tmp.e.set(-pose.pitch, pose.yaw, 0, "YXZ"));
          const sideX = fleet.carWidth * 0.5 + 0.015;
          for (const zDoor of [
            -fleet.carLength * 0.29,
            0,
            fleet.carLength * 0.29,
          ]) {
            doorOpeningsRef.current?.setMatrixAt(
              doorOpenCount++,
              placeLocal(
                tmp.qTravel,
                sideX,
                1.36,
                zDoor,
                0.05,
                2.04,
                1.36 * doorOpen,
              ),
            );
            const leafSlide = 0.34 + 0.68 * doorOpen;
            for (const dirSign of [-1, 1]) {
              doorLeavesRef.current?.setMatrixAt(
                doorLeafCount++,
                placeLocal(
                  tmp.qTravel,
                  sideX + 0.025,
                  1.36,
                  zDoor + dirSign * leafSlide,
                  0.05,
                  2.0,
                  0.68,
                ),
              );
            }
          }
        }
      }
    }
    for (const [lineId, c] of counts)
      meshes.current.get(lineId)?.forEach((mesh, i) => {
        if (!mesh) return;
        mesh.count = c[i];
        mesh.instanceMatrix.needsUpdate = true;
      });
    for (const [mesh, count] of [
      [headLightsRef.current, headCount],
      [tailLightsRef.current, tailCount],
      [beamsRef.current, beamCount],
      [doorOpeningsRef.current, doorOpenCount],
      [doorLeavesRef.current, doorLeafCount],
    ] as const) {
      if (!mesh) continue;
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (dots.current) {
      dots.current.geometry.setDrawRange(0, near ? 0 : dot);
      dots.current.geometry.attributes.position.needsUpdate = true;
      dots.current.geometry.attributes.color.needsUpdate = true;
    }
  });

  return (
    <>
      {lines.map((lineId) =>
        renderCars.get(lineId)!.map((car, type) => (
          <instancedMesh
            key={`${lineId}-${type}`}
            ref={(m) => {
              const list = meshes.current.get(lineId) ?? [];
              list[type] = m;
              meshes.current.set(lineId, list);
            }}
            // Capacity follows each formation: RRTS needs four intermediate cars per train.
            args={[
              car.geometry,
              car.material,
              carCapacity(fleetForLine(lineId), type, perLine.get(lineId) ?? 0),
            ]}
            frustumCulled={false}
            castShadow
            receiveShadow
          />
        )),
      )}
      <instancedMesh
        ref={headLightsRef}
        args={[undefined, undefined, 192]}
        frustumCulled={false}
      >
        <boxGeometry />
        <meshBasicMaterial color="#fff3c4" />
      </instancedMesh>
      <instancedMesh
        ref={tailLightsRef}
        args={[undefined, undefined, 128]}
        frustumCulled={false}
      >
        <boxGeometry />
        <meshBasicMaterial color="#ff2d1f" />
      </instancedMesh>
      <instancedMesh
        ref={beamsRef}
        args={[undefined, beamMat, 64]}
        frustumCulled={false}
      >
        <boxGeometry />
      </instancedMesh>
      <instancedMesh
        ref={doorOpeningsRef}
        args={[undefined, doorOpenMat, 768]}
        frustumCulled={false}
      >
        <boxGeometry />
      </instancedMesh>
      <instancedMesh
        ref={doorLeavesRef}
        args={[undefined, undefined, 1536]}
        frustumCulled={false}
      >
        <boxGeometry />
        <meshStandardMaterial
          color="#cad2da"
          roughness={0.35}
          metalness={0.45}
        />
      </instancedMesh>
      <points ref={dots} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute
            attach="attributes-position"
            args={[dotPositions, 3]}
          />
          <bufferAttribute attach="attributes-color" args={[dotColors, 3]} />
        </bufferGeometry>
        <pointsMaterial vertexColors size={6} sizeAttenuation={false} />
      </points>
      <TrainLabels
        live={live}
        colors={colors}
        stationNames={stationNames}
        near={near}
      />
    </>
  );
}

/** Floating tags like the reference's vehicle labels, for the nearest trains only. */
function TrainLabels({
  live,
  colors,
  stationNames,
  near,
}: {
  live: React.RefObject<Live>;
  colors: Map<string, string>;
  stationNames: Map<string, string>;
  near: boolean;
}) {
  const labels = useMapStore((s) => s.labels);
  const followTrain = useMapStore((s) => s.followTrain);
  const [shown, setShown] = useState<{ id: string; state: TrainState }[]>([]);
  const groups = useRef(new Map<string, THREE.Group | null>());
  const targetRef = useRef<THREE.Vector3 | null>(null);
  useFrame(({ controls }) => {
    targetRef.current =
      (controls as unknown as { target?: THREE.Vector3 } | null)?.target ??
      null;
    for (const [id, g] of groups.current) {
      const p = live.current.get(id)?.position;
      if (g && p) g.position.set(p.x, p.y + 9, p.z);
    }
  });
  // Re-pick the nearest trains twice a second (cheap; positions themselves update every frame).
  useEffect(() => {
    const pick = () => {
      const target = targetRef.current;
      // The followed train always keeps its tag, whatever the label mode.
      const followed = useMapStore.getState().follow?.trainId;
      const own = followed && live.current.get(followed);
      const always = own ? [{ id: followed, state: own.state }] : [];
      if (!near || !target || (labels !== "trains" && labels !== "all"))
        return setShown(always);
      const near_ = [...live.current]
        .filter(
          ([, v]) =>
            v.visible &&
            v.state.serviceMode !== "depot" &&
            v.position.distanceTo(target) < TRAIN.labelRadiusM,
        )
        .sort(
          (a, b) =>
            a[1].position.distanceTo(target) - b[1].position.distanceTo(target),
        )
        .filter(([id]) => id !== followed)
        .slice(0, TRAIN.maxLabels)
        .map(([id, v]) => ({ id, state: v.state }));
      setShown([...always, ...near_]);
    };
    pick();
    const timer = setInterval(pick, 500);
    return () => clearInterval(timer);
  }, [live, near, labels]);

  return shown.map(({ id, state }) => (
    <group key={id} ref={(g) => void groups.current.set(id, g)}>
      <Html center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
        <button
          type="button"
          onClick={() => followTrain(id)}
          title="Follow this train"
          className="pointer-events-auto flex items-center gap-1.5 rounded-full bg-white/95 px-2 py-0.5 text-[11px] whitespace-nowrap text-slate-800 shadow-md hover:bg-white hover:ring-2 hover:ring-blue-500"
        >
          <span
            className="h-2 w-2 rounded-full"
            style={{ background: colors.get(state.train.lineId) }}
          />
          <span className="font-semibold">{state.train.id}</span>
          <TrainSpeed state={state} />
          <span
            className={
              state.atStationId ? "text-emerald-600" : "text-amber-600"
            }
          >
            {state.held
              ? "Stopped by operator"
              : state.atStationId
                ? `At ${stationNames.get(state.atStationId)}`
                : `→ ${stationNames.get(state.nextStationId)}`}
          </span>
        </button>
      </Html>
    </group>
  ));
}

FLEET_MODEL_URLS.forEach((u) => useGLTF.preload(u));
