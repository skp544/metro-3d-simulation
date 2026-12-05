import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { STRUCTURE, TRAIN } from "../../constants/scene";
import { PLATFORM_ZONE, type Mission } from "../../game/explorer";
import { useExplorerStore } from "../../store/useExplorerStore";
import { useMapStore } from "../../store/useMapStore";
import { frameSimSeconds } from "../../utils/simulationClock";
import type { Service } from "../../utils/trainSim";
import type { LandmarksFC } from "../../data/types";
import { pointAt, type Scene3DData } from "./geometry";

function markerTexture(label: string, background: string) {
  const canvas = document.createElement("canvas"); canvas.width = 384; canvas.height = 80;
  const context = canvas.getContext("2d")!;
  context.fillStyle = background; context.beginPath(); context.roundRect(3, 3, 378, 74, 12); context.fill();
  context.strokeStyle = "#ffbf85"; context.lineWidth = 3; context.stroke();
  context.fillStyle = "#fff8ec"; context.font = "600 29px sans-serif"; context.textAlign = "center"; context.textBaseline = "middle";
  context.fillText(label, 192, 42);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A code-native explorer in a nominal, bounded platform zone. No city-wide walking is implied. */
export function ExplorerPlayer({ scene, service, missions, landmarks }: { scene: Scene3DData; service: Service; missions: Mission[]; landmarks: LandmarksFC }) {
  const stage = useExplorerStore(s => s.run?.stage);
  const visitingPlace = useExplorerStore(s => s.visitingPlace);
  const labels = useMemo(() => ({ gate: markerTexture("BOARD HERE", "#593d25"), player: markerTexture("YOU", "#1d3447"),
    riding: markerTexture("YOU · ON BOARD", "#1d3447"), discovery: markerTexture("DISCOVERY", "#593d25") }), []);
  useEffect(() => () => Object.values(labels).forEach(t => t.dispose()), [labels]);
  const root = useRef<THREE.Group>(null);
  const gate = useRef<THREE.Group>(null);
  const initialized = useRef(false);
  const cameraKey = useRef(-1);
  const follow = useRef(true);
  const previousTarget = useRef(new THREE.Vector3());
  const paths = useMemo(() => new Map(scene.paths.map(p => [p.routeId, p])), [scene]);
  const trains = useMemo(() => new Map(service.trains.map(t => [t.id, t])), [service]);
  useFrame(({ camera, controls, clock }) => {
    const g = useExplorerStore.getState(), r = g.run;
    const c = controls as unknown as { target: THREE.Vector3; update: () => void } | null;
    if (!r || !root.current || !gate.current || !c) return;
    const mission = missions.find(m => m.id === r.missionId)!;
    const leg = mission.journey.legs[r.legIndex];
    // Stay on the arrival platform until the explicit Change platform action advances the leg.
    const nextLeg = leg;
    const path = paths.get(nextLeg.routeId)!;
    const direction = Math.sign(nextLeg.spans[0][1] - nextLeg.spans[0][0]) || 1;
    const platform = scene.stations.find(s => s.stationId === r.stationId && s.lineId === nextLeg.lineId)!;
    let position = new THREE.Vector3(...platform.position), yaw = platform.yaw ?? 0;
    const atPlace = g.visitingPlace && !!mission.placeId;
    let placeHeight = 0, placeDistance = 350;
    const riding = r.stage === "riding";
    gate.current.visible = r.stage === "platform";
    if (riding) {
      const train = trains.get(r.trainId!)!;
      const s = useMapStore.getState();
      const state = service.stateAt(train, frameSimSeconds(s, clock), s.trainControls);
      const at = pointAt(path.points, path.km, state.km);
      yaw = at.yaw;
      position.set(at.position[0] - Math.sin(yaw) * state.dir * TRAIN.trackOffset, at.position[1] + 6, at.position[2] - Math.cos(yaw) * state.dir * TRAIN.trackOffset);
    } else if (atPlace) {
      const place = landmarks.features.find(f => f.properties.id === mission.placeId)!;
      const [x, z] = scene.projection.project(place.geometry.coordinates as [number, number]);
      placeHeight = place.properties.heightM;
      placeDistance = Math.max(180, place.properties.widthM * 2.5, place.properties.depthM * 2.5);
      position.set(x, place.properties.heightM + 8, z);
    } else {
      const player = useExplorerStore.getState().player;
      const across = player.across * direction;
      position.x += Math.cos(yaw) * player.along - Math.sin(yaw) * across;
      position.z -= Math.sin(yaw) * player.along + Math.cos(yaw) * across;
      position.y += STRUCTURE.platform.top + .12;
      const gateAcross = PLATFORM_ZONE.gateAcross * direction;
      gate.current.position.set(platform.position[0] - Math.sin(yaw) * gateAcross, platform.position[1] + STRUCTURE.platform.top + .15, platform.position[2] - Math.cos(yaw) * gateAcross);
    }
    root.current.position.copy(position);
    root.current.rotation.y = yaw;
    // Underground platforms are shown as a nominal cutaway throughout the game.
    const underground = position.y < 0 && !atPlace;
    const map = useMapStore.getState();
    const mode = underground ? "underground" : "surface";
    if (map.undergroundMode !== mode) map.setUndergroundMode(mode);

    const newCommand = cameraKey.current !== g.cameraKey;
    if (newCommand) { cameraKey.current = g.cameraKey; follow.current = true; }
    const target = position.clone().add(new THREE.Vector3(0, riding || atPlace ? 0 : 1, 0));
    if (atPlace) target.y = placeHeight * .35;
    if (!initialized.current) {
      c.target.copy(target); camera.position.copy(target).add(new THREE.Vector3(55, 45, 65)); initialized.current = true;
    } else if (!newCommand && previousTarget.current.distanceTo(c.target) > 3) follow.current = false;
    if (follow.current) {
      const shift = target.clone().sub(c.target);
      if (newCommand) {
        const distance = atPlace ? placeDistance : riding ? 240 : 90;
        camera.position.copy(target).add(new THREE.Vector3(.65, .55, .75).normalize().multiplyScalar(distance));
        c.target.copy(target);
      } else {
        camera.position.add(shift); c.target.copy(target);
      }
    }
    previousTarget.current.copy(c.target); c.update();
  });

  return <>
    <group ref={gate}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[1.3, 1.65, 40]} /><meshBasicMaterial color="#f6a14a" side={THREE.DoubleSide} /></mesh>
      <sprite position={[0, 5, 0]} scale={[11, 2.3, 1]} renderOrder={1000}><spriteMaterial map={labels.gate} transparent depthTest={false} depthWrite={false} /></sprite>
    </group>
    <group ref={root}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, .03, 0]}><ringGeometry args={[.85, 1.1, 32]} /><meshBasicMaterial color="#ffb75d" side={THREE.DoubleSide} depthTest={false} /></mesh>
      <group visible={stage !== "riding" && !visitingPlace}>
      <mesh position={[0, 1.25, 0]} castShadow><capsuleGeometry args={[.32, .65, 4, 8]} /><meshStandardMaterial color="#273d58" /></mesh>
      <mesh position={[0, 2.02, 0]} castShadow><sphereGeometry args={[.28, 12, 8]} /><meshStandardMaterial color="#e2ae84" /></mesh>
      <mesh position={[0, 1.28, .3]} castShadow><boxGeometry args={[.48, .58, .22]} /><meshStandardMaterial color="#f5984b" /></mesh>
      {[-.18, .18].map(x => <mesh key={x} position={[x, .45, 0]}><boxGeometry args={[.2, .8, .24]} /><meshStandardMaterial color="#34465a" /></mesh>)}
      </group>
      <mesh visible={stage === "riding" || visitingPlace}><sphereGeometry args={[.65, 12, 8]} /><meshBasicMaterial color="#ffb75d" /></mesh>
      <sprite position={[0, 5, 0]} scale={[stage === "riding" ? 16 : 9, stage === "riding" ? 3.3 : 1.9, 1]} renderOrder={1000}><spriteMaterial map={stage === "riding" ? labels.riding : visitingPlace ? labels.discovery : labels.player} transparent depthTest={false} depthWrite={false} /></sprite>
    </group>
  </>;
}
