import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { PALETTE, STRUCTURE } from "../../constants/scene";
import { groundVisible, useMapStore } from "../../store/useMapStore";
import { atmosphereAtIst } from "../../utils/daylight";
import { frameSimSeconds } from "../../utils/simulationClock";
import {
  buildStructures,
  commuterLayout,
  ohePortalMatrices,
  sleeperMatrices,
  stationDetailParts,
  stationPsdAndSignParts,
  walkerState,
} from "./buildStructures";
import { buildDepotMeshes, type DepotLayout } from "./depots";
import type { Scene3DData } from "./geometry";

/**
 * The metro's built structures, generic and nominal (DECISIONS #57):
 * - always: the concrete viaduct (deck slab with line-coloured edges, box girder, round piers with caps),
 *   tunnel shells in X-ray, and stations;
 * - close up only: parapets, the two tracks (concrete bed or ballast, sleepers near the view, rails). Far
 *   away, TrackLines draws the line colours instead.
 * Above-ground stations have side platforms, an open gabled glazed roof on columns and a concourse below.
 * Everything is merged or instanced (about 20 draw calls for the whole network); station parts are clickable.
 */
export function Structures({
  scene,
  colors,
  near,
  depots = [],
}: {
  scene: Scene3DData;
  colors: Map<string, string>;
  near: boolean;
  depots?: DepotLayout[];
}) {
  const hiddenLines = useMapStore((s) => s.hiddenLines);
  const hiddenTrackTypes = useMapStore((s) => s.hiddenTrackTypes);
  const hiddenStationTypes = useMapStore((s) => s.hiddenStationTypes);
  const showStations = useMapStore((s) => s.showStations);
  const showGround = useMapStore(groundVisible);
  const selectStation = useMapStore((s) => s.selectStation);
  const built = useMemo(
    () =>
      buildStructures(scene, colors, {
        hiddenLines,
        hiddenTrackTypes,
        hiddenStationTypes,
        showStations,
      }),
    [
      scene,
      colors,
      hiddenLines,
      hiddenTrackTypes,
      hiddenStationTypes,
      showStations,
    ],
  );
  const depotMeshes = useMemo(
    () => buildDepotMeshes(depots, colors, hiddenLines),
    [depots, colors, hiddenLines],
  );
  useEffect(
    () => () => {
      depotMeshes.ballast?.dispose();
      depotMeshes.rails?.dispose();
      depotMeshes.oheWires?.dispose();
    },
    [depotMeshes],
  );
  const pick = (ids: string[]) => (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (e.instanceId !== undefined) selectStation(ids[e.instanceId]);
  };

  return (
    <>
      <Swept geometry={built.deck} color={PALETTE.deck} />
      <Swept geometry={built.deckEdges} vertexColors />
      <Swept geometry={built.girder} color={PALETTE.deck} />
      <Swept geometry={built.rampWalls} color={PALETTE.deck} />
      <Instances matrices={built.portalConcrete} color={PALETTE.deck} />
      <Instances matrices={built.portalFascias} colors={built.portalFasciaColors} color="#ffffff" />
      <Instances
        matrices={built.piers}
        color={PALETTE.pillar}
        shape="cylinder"
      />
      <Instances matrices={built.pierCaps} color={PALETTE.pillar} />
      {near && (
        <>
          <Swept geometry={built.parapets} color={PALETTE.deck} />
          <Swept
            geometry={built.ballast}
            color={PALETTE.ballast}
            shadow={false}
          />
          <Swept
            geometry={built.trackBed}
            color={PALETTE.plinth}
            shadow={false}
          />
          <Sleepers tracks={built.tracks} />
          <Swept geometry={built.rails} color={PALETTE.rail} shadow={false} />
          <Swept geometry={built.oheContactWire} color={PALETTE.oheWire} shadow={false} />
          <Swept geometry={built.oheMessengerWire} color={PALETTE.oheWire} shadow={false} />
          <OheHardware runs={built.oheRuns} tracks={built.oheTracks} />
        </>
      )}
      {/* Underground is hidden by the opaque ground; "X-ray" (ground off) reveals it. */}
      {built.tunnel && !showGround && (
        <mesh geometry={built.tunnel} renderOrder={2}>
          <meshLambertMaterial
            color={PALETTE.tunnel}
            transparent
            opacity={0.3}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
      {built.aboveParts.map((p) => (
        <Instances
          key={p.key}
          matrices={p.matrices}
          colors={p.colors}
          color={p.color}
          shape={p.shape}
          opacity={p.opacity}
          onClick={pick(p.ids)}
        />
      ))}
      {near && (
        <StationDetails
          circulationStations={built.circulationStations}
          aboveStations={built.aboveStations}
          colors={colors}
        />
      )}
      {!showGround && (
        <Instances
          matrices={built.belowStations}
          color={PALETTE.stationBelow}
          opacity={0.55}
          onClick={pick(built.belowStationIds)}
        />
      )}
      <DepotYard structures={depotMeshes} near={near} />
    </>
  );
}

function DepotYard({
  structures,
  near,
}: {
  structures: ReturnType<typeof buildDepotMeshes>;
  near: boolean;
}) {
  const floodMat = useMemo(
    () => new THREE.MeshBasicMaterial({ color: "#ffe7ad", transparent: true, opacity: 0 }),
    [],
  );
  const floodMatRef = useRef(floodMat);
  const floodRef = useRef<THREE.InstancedMesh>(null);
  useEffect(() => () => floodMat.dispose(), [floodMat]);
  useLayoutEffect(() => {
    const mesh = floodRef.current;
    if (!mesh) return;
    structures.floodBulbs.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [structures.floodBulbs]);
  useFrame(({ clock }) => {
    const s = useMapStore.getState();
    const night = atmosphereAtIst(frameSimSeconds(s, clock)).nightFactor;
    floodMatRef.current.opacity = Math.min(1, night * 1.15);
    if (floodRef.current) floodRef.current.visible = night > 0.08;
  });

  return (
    <>
      <Instances matrices={structures.aprons} color="#8e8a82" />
      <Instances matrices={structures.shedWalls} color="#ccd1d6" />
      <Instances matrices={structures.shedRoofs} color="#9fa7af" />
      <Instances matrices={structures.shedFascias} colors={structures.fasciaColors} color="#ffffff" />
      <Instances matrices={structures.floodPoles} color="#6b7280" />
      {structures.floodBulbs.length > 0 && (
        <instancedMesh
          key={structures.floodBulbs.length}
          ref={floodRef}
          args={[undefined, floodMat, structures.floodBulbs.length]}
        >
          <boxGeometry />
        </instancedMesh>
      )}
      <Swept geometry={structures.ballast} color={PALETTE.ballast} shadow={false} />
      {near && <Swept geometry={structures.rails} color={PALETTE.rail} shadow={false} />}
      {near && <Swept geometry={structures.oheWires} color={PALETTE.oheWire} shadow={false} />}
    </>
  );
}

function commuterGeometry(): THREE.BufferGeometry {
  const parts: { box: [number, number, number]; pos: [number, number, number]; color: [number, number, number] }[] = [
    // Trousers / legs
    { box: [0.24, 0.78, 0.40], pos: [0, 0.39, 0], color: [0.18, 0.22, 0.28] },
    // Shirt / kurta torso (near-white base cleanly tinted per commuter instance)
    { box: [0.34, 0.64, 0.50], pos: [0, 1.09, 0], color: [0.96, 0.96, 0.96] },
    // Commuter backpack for clear silhouette against bright platforms
    { box: [0.14, 0.44, 0.32], pos: [-0.21, 1.08, 0], color: [0.24, 0.28, 0.34] },
    // Head
    { box: [0.24, 0.26, 0.24], pos: [0, 1.56, 0], color: [0.86, 0.66, 0.52] },
  ];
  const pos: number[] = [];
  const col: number[] = [];
  for (const { box, pos: offset, color } of parts) {
    const b = new THREE.BoxGeometry(...box).toNonIndexed();
    b.translate(...offset);
    const attr = b.getAttribute("position");
    for (let i = 0; i < attr.count; i++) {
      pos.push(attr.getX(i), attr.getY(i), attr.getZ(i));
      col.push(...color);
    }
    b.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

const MAX_COMMUTER_CAPACITY = 1800;

function StationDetails({
  circulationStations,
  aboveStations,
  colors,
}: {
  circulationStations: Scene3DData["stations"];
  aboveStations: Scene3DData["stations"];
  colors: Map<string, string>;
}) {
  const [nearby, setNearby] = useState<Scene3DData["stations"]>([]);
  const [nearbyAbove, setNearbyAbove] = useState<Scene3DData["stations"]>([]);
  const [nearbyCrowds, setNearbyCrowds] = useState<Scene3DData["stations"]>([]);
  const [crowdScale, setCrowdScale] = useState(1);
  const last = useRef({ time: 0, key: "", crowd: 1 });
  const peopleGeo = useMemo(() => commuterGeometry(), []);
  useEffect(() => () => peopleGeo.dispose(), [peopleGeo]);
  const animTmp = useMemo(
    () => ({
      m: new THREE.Matrix4(),
      p: new THREE.Vector3(),
      q: new THREE.Quaternion(),
      s: new THREE.Vector3(),
      up: new THREE.Vector3(0, 1, 0),
    }),
    [],
  );

  // Filters can change without a camera move. Never retain details for a hidden platform.
  const parts = useMemo(
    () => stationDetailParts(nearby.filter((s) => circulationStations.includes(s))),
    [nearby, circulationStations],
  );
  const furniture = useMemo(
    () => stationPsdAndSignParts(nearbyAbove.filter((s) => aboveStations.includes(s)), colors),
    [nearbyAbove, aboveStations, colors],
  );
  const people = useMemo(
    () => commuterLayout(nearbyCrowds.filter((s) => aboveStations.includes(s)), crowdScale, MAX_COMMUTER_CAPACITY),
    [nearbyCrowds, aboveStations, crowdScale],
  );
  const peopleRef = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = peopleRef.current;
    if (!mesh) return;
    const def = new THREE.Color("#1d4ed8");
    for (let i = 0; i < MAX_COMMUTER_CAPACITY; i++) mesh.setColorAt(i, def);
    mesh.count = 0;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, []);
  useLayoutEffect(() => {
    const mesh = peopleRef.current;
    if (!mesh) return;
    people.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    people.colors.forEach((c, i) => mesh.setColorAt(i, c));
    mesh.count = people.matrices.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [people]);

  useFrame(({ camera, controls, clock }) => {
    const s = useMapStore.getState();
    const simTimeS = frameSimSeconds(s, clock);

    // Smoothly advance walking passengers along platform corridors using zero-alloc scratch math.
    const mesh = peopleRef.current;
    if (mesh && people.specs.length > 0) {
      const span = (STRUCTURE.stationLength - 28) * 0.5;
      let moved = false;
      for (let i = 0; i < people.specs.length; i++) {
        const sp = people.specs[i];
        if (sp.walkSpeed === 0) continue;
        const { along, dirSign } = walkerState(sp.along0, sp.walkSpeed, span, simTimeS);
        const faceYaw = sp.stationYaw + (dirSign > 0 ? 0 : Math.PI);
        animTmp.p.set(sp.sx + along * sp.c - sp.across * sp.sn, sp.sy, sp.sz - along * sp.sn - sp.across * sp.c);
        animTmp.q.setFromAxisAngle(animTmp.up, faceYaw);
        animTmp.s.set(1, sp.scaleY, 1);
        animTmp.m.compose(animTmp.p, animTmp.q, animTmp.s);
        mesh.setMatrixAt(i, animTmp.m);
        moved = true;
      }
      if (moved) mesh.instanceMatrix.needsUpdate = true;
    }

    if (performance.now() - last.current.time < 300) return;
    last.current.time = performance.now();
    const atm = atmosphereAtIst(simTimeS);
    // Closed stations (23:30–05:30 IST) clear platform crowds.
    const nextCrowd =
      atm.istSeconds >= 23.5 * 3600 || atm.istSeconds < 5.5 * 3600
        ? 0
        : atm.nightFactor > 0.5
          ? 0.45
          : 1;
    if (nextCrowd !== last.current.crowd) {
      last.current.crowd = nextCrowd;
      setCrowdScale(nextCrowd);
    }
    const target = (controls as unknown as { target?: THREE.Vector3 })?.target;
    const camDist = target ? camera.position.distanceTo(target) : Infinity;
    const pickNear = (pool: Scene3DData["stations"], maxCam: number, radiusM: number, limit: number) =>
      target && camDist < maxCam
        ? pool
            .filter(
              (st) =>
                Math.hypot(st.position[0] - target.x, st.position[2] - target.z) < radiusM,
            )
            .sort(
              (a, b) =>
                Math.hypot(a.position[0] - target.x, a.position[2] - target.z) -
                Math.hypot(b.position[0] - target.x, b.position[2] - target.z),
            )
            .slice(0, limit)
        : [];
    const nextCirc = pickNear(circulationStations, 1600, 750, 8);
    const nextAbv = pickNear(aboveStations, 1600, 750, 8);
    const nextCrowds = pickNear(aboveStations, 4200, 3500, 36);
    const key = `${nextCirc.map((x) => `${x.stationId}:${x.lineId}`).join()}|${nextAbv.map((x) => `${x.stationId}:${x.lineId}`).join()}|${nextCrowds.map((x) => `${x.stationId}:${x.lineId}`).join()}`;
    if (key !== last.current.key) {
      last.current.key = key;
      setNearby(nextCirc);
      setNearbyAbove(nextAbv);
      setNearbyCrowds(nextCrowds);
    }
  });

  return (
    <>
      {[...parts, ...furniture].map((p) => (
        <Instances
          key={p.key}
          matrices={p.matrices}
          colors={p.colors}
          color={p.color}
          opacity={p.opacity}
        />
      ))}
      <instancedMesh
        ref={peopleRef}
        args={[peopleGeo, undefined, MAX_COMMUTER_CAPACITY]}
        frustumCulled={false}
        castShadow
      >
        <meshLambertMaterial vertexColors />
      </instancedMesh>
    </>
  );
}

const SLEEPER_CAPACITY = 40_000;
const SLEEPER_REFRESH_M = 200; // re-place when the view target has moved this far
const SLEEPER_MAX_DISTANCE_M = 1200; // camera further than this: sleepers are sub-pixel, skip them

/**
 * Concrete sleepers under the rails, every 0.65 m, but only within STRUCTURE.sleeper.radius of the view
 * target: about 2,800 per km of route, so the whole network would need over a million. One instanced mesh,
 * refilled as the view moves.
 */
function Sleepers({ tracks }: { tracks: [number, number, number][][] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const placedAt = useRef<{ x: number; z: number; tracks: unknown } | null>(
    null,
  );
  useLayoutEffect(() => void (ref.current && (ref.current.count = 0)), []); // empty until the first placement
  useFrame(({ camera, controls }) => {
    const mesh = ref.current;
    const target = (controls as unknown as { target?: THREE.Vector3 } | null)
      ?.target;
    if (!mesh || !target) return;
    mesh.visible = camera.position.distanceTo(target) < SLEEPER_MAX_DISTANCE_M;
    const last = placedAt.current;
    if (
      !mesh.visible ||
      (last &&
        last.tracks === tracks &&
        Math.hypot(target.x - last.x, target.z - last.z) < SLEEPER_REFRESH_M)
    )
      return;
    const ms = sleeperMatrices(
      tracks,
      [target.x, target.z],
      STRUCTURE.sleeper.radius,
      STRUCTURE.sleeper.spacing,
      SLEEPER_CAPACITY,
    );
    ms.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.count = ms.length;
    mesh.instanceMatrix.needsUpdate = true;
    placedAt.current = { x: target.x, z: target.z, tracks };
  });
  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, SLEEPER_CAPACITY]}
      receiveShadow
      frustumCulled={false}
    >
      <boxGeometry />
      <meshLambertMaterial color={PALETTE.sleeper} flatShading />
    </instancedMesh>
  );
}

const OHE_MAST_CAPACITY = 4_000;
const OHE_DROPPER_CAPACITY = 12_000;

/**
 * Nearby 25 kV AC OHE portal masts, dual cantilever arms, and vertical droppers within
 * STRUCTURE.ohe.radius of the camera target. Refills as the view moves, matching Sleepers.
 */
function OheHardware({
  runs,
  tracks,
}: {
  runs: [number, number, number][][];
  tracks: [number, number, number][][];
}) {
  const mastsRef = useRef<THREE.InstancedMesh>(null);
  const armsRef = useRef<THREE.InstancedMesh>(null);
  const steadyRef = useRef<THREE.InstancedMesh>(null);
  const droppersRef = useRef<THREE.InstancedMesh>(null);
  const placedAt = useRef<{ x: number; z: number; tracks: unknown } | null>(null);

  useLayoutEffect(() => {
    for (const r of [mastsRef, armsRef, steadyRef, droppersRef]) {
      if (r.current) r.current.count = 0;
    }
  }, []);

  useFrame(({ camera, controls }) => {
    const target = (controls as unknown as { target?: THREE.Vector3 } | null)?.target;
    if (!target || !mastsRef.current || !armsRef.current || !steadyRef.current || !droppersRef.current) return;
    const visible = camera.position.distanceTo(target) < SLEEPER_MAX_DISTANCE_M;
    for (const r of [mastsRef, armsRef, steadyRef, droppersRef]) {
      if (r.current) r.current.visible = visible;
    }
    const last = placedAt.current;
    if (
      !visible ||
      (last &&
        last.tracks === tracks &&
        Math.hypot(target.x - last.x, target.z - last.z) < SLEEPER_REFRESH_M)
    )
      return;

    const { masts, cantilevers, steadyArms, droppers } = ohePortalMatrices(
      runs,
      tracks,
      [target.x, target.z],
      STRUCTURE.ohe.radius,
      STRUCTURE.ohe.mastSpacing,
      STRUCTURE.ohe.dropperSpacing,
      OHE_MAST_CAPACITY,
      OHE_DROPPER_CAPACITY,
    );
    const apply = (mesh: THREE.InstancedMesh, list: THREE.Matrix4[]) => {
      list.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.count = list.length;
      mesh.instanceMatrix.needsUpdate = true;
    };
    apply(mastsRef.current, masts);
    apply(armsRef.current, cantilevers);
    apply(steadyRef.current, steadyArms);
    apply(droppersRef.current, droppers);
    placedAt.current = { x: target.x, z: target.z, tracks };
  });

  return (
    <>
      <instancedMesh ref={mastsRef} args={[undefined, undefined, OHE_MAST_CAPACITY]} frustumCulled={false}>
        <boxGeometry />
        <meshLambertMaterial color={PALETTE.oheMast} flatShading />
      </instancedMesh>
      <instancedMesh ref={armsRef} args={[undefined, undefined, OHE_MAST_CAPACITY]} frustumCulled={false}>
        <boxGeometry />
        <meshLambertMaterial color={PALETTE.oheMast} flatShading />
      </instancedMesh>
      <instancedMesh ref={steadyRef} args={[undefined, undefined, OHE_MAST_CAPACITY]} frustumCulled={false}>
        <boxGeometry />
        <meshLambertMaterial color={PALETTE.oheMast} flatShading />
      </instancedMesh>
      <instancedMesh ref={droppersRef} args={[undefined, undefined, OHE_DROPPER_CAPACITY]} frustumCulled={false}>
        <boxGeometry />
        <meshLambertMaterial color={PALETTE.oheWire} flatShading />
      </instancedMesh>
    </>
  );
}

/** A merged swept geometry (deck, rails, …) in one colour, or in its per-vertex line colours. */
function Swept({
  geometry,
  color,
  vertexColors = false,
  shadow = true,
}: {
  geometry: THREE.BufferGeometry | null;
  color?: string;
  vertexColors?: boolean;
  shadow?: boolean;
}) {
  if (!geometry) return null;
  return (
    <mesh geometry={geometry} castShadow={shadow} receiveShadow>
      <meshLambertMaterial
        color={color}
        vertexColors={vertexColors}
        flatShading
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

function Instances({
  matrices,
  color,
  colors,
  shape = "box",
  opacity = 1,
  onClick,
}: {
  matrices: THREE.Matrix4[];
  color: string;
  colors?: THREE.Color[];
  shape?: "box" | "cylinder";
  opacity?: number;
  onClick?: (e: ThreeEvent<MouseEvent>) => void;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    colors?.forEach((c, i) => mesh.setColorAt(i, c));
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere(); // needed for picking and culling across instances
  }, [matrices, colors]);
  if (!matrices.length) return null;
  const solid = opacity === 1;
  return (
    // key: the instance count is fixed at creation, so a new count needs a new mesh.
    <instancedMesh
      key={matrices.length}
      ref={ref}
      args={[undefined, undefined, matrices.length]}
      castShadow={solid}
      receiveShadow={solid}
      renderOrder={solid ? 0 : 2}
      onClick={onClick}
      onPointerOver={
        onClick && (() => (document.body.style.cursor = "pointer"))
      }
      onPointerOut={onClick && (() => (document.body.style.cursor = ""))}
    >
      {/* Unit sizes: the instance matrix scales them (a cylinder of diameter 1, eight flat-shaded sides, open ends: the cap and the ground hide them). */}
      {shape === "cylinder" ? (
        <cylinderGeometry args={[0.5, 0.5, 1, 8, 1, true]} />
      ) : (
        <boxGeometry />
      )}
      <meshLambertMaterial
        color={color}
        flatShading
        transparent={!solid}
        opacity={opacity}
        depthWrite={solid}
      />
    </instancedMesh>
  );
}
