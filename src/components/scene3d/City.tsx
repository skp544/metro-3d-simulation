import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { PALETTE } from "../../constants/scene";
import { loadEnvironment } from "../../data/loadCity";
import type { CityManifest, CityTile, EnvironmentContext } from "../../data/cityTypes";
import type { Projection } from "../../utils/projection";
import { landmarkExclusions } from "./buildCity";
import { disposeCity, unpackCity, type BuiltCity, type CityBuildRequest, type CityBuildResponse } from "./cityGeometryTransfer";
import { facadeEmissiveTexture, facadeTexture, waterNormalTexture, waterTexture } from "./environmentTextures";
import { atmosphereAtIst } from "../../utils/daylight";
import { frameSimSeconds } from "../../utils/simulationClock";
import { citySelectionKey, selectCityTiles } from "../../utils/cityTiles";
import { groundVisible, useMapStore } from "../../store/useMapStore";
import { UrbanLife } from "./UrbanLife";
import { WaterLabels } from "./WaterLabels";
import type { LandmarksFC } from "../../data/types";

// Variant order matches scripts/build-city.ts `variant` (0..3): two autumn, two green.
const TREE_MODELS = [
  "/models/kenney/nature/tree_default_fall.glb",
  "/models/kenney/nature/tree_oak_fall.glb",
  "/models/kenney/nature/tree_default.glb",
  "/models/kenney/nature/tree_oak.glb",
];

/** Real OSM buildings, roads and green areas around the stations, plus Kenney trees inside the green areas. */
export function City({ projection, landmarks, onStatus, tileLimit = 48, treeLimit = 6000 }: { projection: Projection; landmarks: LandmarksFC; onStatus: (status:string)=>void; tileLimit?: number; treeLimit?: number }) {
  const [environment,setEnvironment]=useState<{manifest:CityManifest;context:EnvironmentContext}|null>(null);
  const [wanted,setWanted]=useState<CityTile[]>([]);
  const [built,setBuilt]=useState<BuiltCity>({chunks:[],trees:[[],[],[],[]],paths:[],stats:{buildings:0,trees:0}});
  const [backdrop,setBackdrop]=useState<BuiltCity|null>(null);
  const worker=useRef<Worker|null>(null);
  const requestIds=useRef({near:0,context:0});
  const last=useRef({time:0,key:""});
  const viewTarget=useRef(new THREE.Vector3());
  const showGround=useMapStore(groundVisible),showWater=useMapStore(s=>s.showWater);
  const [facade, facadeGlow, water, waterNormal] = useMemo(
    () => [facadeTexture(), facadeEmissiveTexture(), waterTexture(), waterNormalTexture()],
    [],
  );
  const wallMaterial = useMemo(
    () =>
      new THREE.MeshLambertMaterial({
        map: facade,
        emissiveMap: facadeGlow,
        emissive: new THREE.Color("#ffd085"),
        emissiveIntensity: 0,
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
    [facade, facadeGlow],
  );
  const waterMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: water,
        normalMap: waterNormal,
        normalScale: new THREE.Vector2(0.55, 0.55),
        vertexColors: true,
        roughness: 0.16,
        metalness: 0.42,
        envMapIntensity: 1.35,
        side: THREE.DoubleSide,
      }),
    [water, waterNormal],
  );
  const wallMatRef = useRef(wallMaterial);
  const waterMatRef = useRef(waterMaterial);
  const waterMap = useRef(water);
  const waterNormalMap = useRef(waterNormal);
  const exclusions=useMemo(()=>landmarkExclusions(landmarks),[landmarks]);
  useEffect(()=>{
    const builder=new Worker(new URL("./cityGeometry.worker.ts",import.meta.url),{type:"module"});
    worker.current=builder;
    builder.onmessage=({data}:MessageEvent<CityBuildResponse>)=>{
      if(data.id!==requestIds.current[data.kind])return;
      if("error" in data){onStatus("Some surroundings could not load. Move the view to retry.");return;}
      const next=unpackCity(data.city);
      if(data.kind==="context")setBackdrop(next);
      else {setBuilt(next);onStatus("");}
    };
    builder.onerror=()=>onStatus("Surroundings unavailable. The train simulation remains active.");
    return ()=>{builder.terminate();worker.current=null;};
  },[onStatus]);
  useEffect(() => {
    let active=true;onStatus("Loading surroundings…");
    loadEnvironment().then(e=>{if(active)setEnvironment(e);},(e:Error)=>{if(active)onStatus(`Surroundings unavailable: ${e.message}`);});
    return ()=>{active=false;};
  }, [onStatus]);
  useEffect(()=>()=>{facade.dispose();facadeGlow.dispose();water.dispose();waterNormal.dispose();wallMaterial.dispose();waterMaterial.dispose();},[facade,facadeGlow,water,waterNormal,wallMaterial,waterMaterial]);
  useFrame(({camera,controls,clock})=>{
    const s=useMapStore.getState();
    const atm=atmosphereAtIst(frameSimSeconds(s,clock));
    wallMatRef.current.emissiveIntensity=atm.nightFactor*0.65;
    waterMatRef.current.color.set("#ffffff").lerp(atm.horizon, 0.28);
    waterMap.current.offset.x=(performance.now()*.000011)%1;waterMap.current.offset.y=(performance.now()*.000005)%1;
    waterNormalMap.current.offset.x=(performance.now()*.000018)%1;waterNormalMap.current.offset.y=(1-(performance.now()*.000007)%1);
    if(!environment||performance.now()-last.current.time<600)return;
    last.current.time=performance.now();const t=(controls as unknown as {target?:THREE.Vector3})?.target;if(!t)return;viewTarget.current.copy(t);
    const next=selectCityTiles(environment.manifest,projection,[t.x,t.z],camera.position.distanceTo(t)).slice(0,tileLimit);
    const key=citySelectionKey(next);if(key!==last.current.key){last.current.key=key;setWanted(next);}
    else if(!next.length)onStatus("");
  });
  useEffect(()=>{
    if(!environment||!worker.current)return;
    const request:CityBuildRequest={kind:"context",id:++requestIds.current.context,origin:projection.origin,context:environment.context};
    worker.current.postMessage(request);
  },[environment,projection]);
  useEffect(()=>{
    if(!environment||!worker.current)return;
    const request:CityBuildRequest={kind:"near",id:++requestIds.current.near,origin:projection.origin,tiles:wanted,
      target:[viewTarget.current.x,viewTarget.current.z],treeLimit,exclusions};
    worker.current.postMessage(request);
  },[wanted,environment,projection,treeLimit,exclusions]);
  // Keep the previous scenery on screen until the latest worker result is ready.
  useEffect(()=>()=>disposeCity(built),[built]);
  useEffect(()=>()=>disposeCity(backdrop),[backdrop]);
  const trafficPaths = useMemo(() => {
    const seen = new Set(built.paths.map((p) => p.id));
    return [...built.paths, ...(backdrop?.paths ?? []).filter((p) => !seen.has(p.id))];
  }, [built.paths, backdrop?.paths]);
  return (
    <group>
      {showGround&&backdrop?.chunks.map(c=><group key={c.key}>
        {c.land&&<mesh geometry={c.land} receiveShadow><meshLambertMaterial vertexColors side={THREE.DoubleSide}/></mesh>}
        {c.curbs&&<mesh geometry={c.curbs} receiveShadow><meshLambertMaterial vertexColors side={THREE.DoubleSide}/></mesh>}
        {c.markings&&<mesh geometry={c.markings}><meshBasicMaterial vertexColors side={THREE.DoubleSide}/></mesh>}
        {c.roads&&<mesh geometry={c.roads} receiveShadow><meshLambertMaterial vertexColors side={THREE.DoubleSide}/></mesh>}
        {showWater&&c.banks&&<mesh geometry={c.banks}><meshLambertMaterial vertexColors side={THREE.DoubleSide}/></mesh>}
        {showWater&&c.water&&<mesh geometry={c.water} material={waterMaterial} receiveShadow />}
      </group>)}
      {showGround&&built.chunks.map((c) => (
        <group key={c.key}>
          {showGround&&c.curbs&&<mesh geometry={c.curbs} castShadow receiveShadow><meshLambertMaterial vertexColors side={THREE.DoubleSide}/></mesh>}
          {showGround&&c.markings&&<mesh geometry={c.markings}><meshBasicMaterial vertexColors side={THREE.DoubleSide}/></mesh>}
          {showGround&&c.roads && (
            <mesh geometry={c.roads} receiveShadow>
              <meshLambertMaterial vertexColors polygonOffset polygonOffsetFactor={-2} side={THREE.DoubleSide} />
            </mesh>
          )}
          {c.walls && (
            <mesh geometry={c.walls} material={wallMaterial} castShadow receiveShadow />
          )}
          {c.roofs&&<mesh geometry={c.roofs} castShadow receiveShadow><meshLambertMaterial vertexColors side={THREE.DoubleSide}/></mesh>}
        </group>
      ))}
      {showGround&&TREE_MODELS.map((url, i) => (
        <Trees key={url} url={url} matrices={built.trees[i]} />
      ))}
      {showGround&&<UrbanLife paths={trafficPaths} />}
      {showGround&&showWater&&environment&&<WaterLabels data={environment.context.water} land={environment.context.land} projection={projection}/>}
    </group>
  );
}

function Trees({ url, matrices }: { url: string; matrices: THREE.Matrix4[] }) {
  const { scene } = useGLTF(url);
  // A Kenney tree is a few meshes (trunk, leaves) with their own transforms: one instanced mesh each.
  const parts = useMemo(() => {
    scene.updateMatrixWorld(true);
    const out: { geometry: THREE.BufferGeometry; material: THREE.Material; local: THREE.Matrix4 }[] = [];
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        out.push({ geometry: m.geometry, material: m.material as THREE.Material, local: m.matrixWorld.clone() });
      }
    });
    return out;
  }, [scene]);
  return parts.map((p, i) => <TreePart key={i} part={p} matrices={matrices} />);
}

function TreePart({ part, matrices }: { part: { geometry: THREE.BufferGeometry; material: THREE.Material; local: THREE.Matrix4 }; matrices: THREE.Matrix4[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    matrices.forEach((t, i) => mesh.setMatrixAt(i, m.multiplyMatrices(t, part.local)));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [matrices, part]);
  if (!matrices.length) return null;
  return <instancedMesh ref={ref} args={[part.geometry, part.material, matrices.length]} castShadow receiveShadow />;
}

TREE_MODELS.forEach((u) => useGLTF.preload(u));
// Keep the ground colour in one place for MetroScene's plane.
export const CITY_GROUND = PALETTE.ground;
