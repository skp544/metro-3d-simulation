import { useMemo, useRef, useState } from "react";
import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { AreasFC } from "../../data/cityTypes";
import type { Projection } from "../../utils/projection";
import { areaPolygons } from "./buildCity";
import { useMapStore } from "../../store/useMapStore";

export function WaterLabels({data,land,projection}:{data:AreasFC;land?:AreasFC;projection:Projection}){
  const candidates=useMemo(()=>{
    const rivers=data.features.filter(f=>f.properties.kind==="river"&&f.properties.name).flatMap(f=>areaPolygons(f.geometry).flatMap(p=>p[0].filter((_,i)=>i%8===0).map(q=>({name:f.properties.name,kind:"water" as const,position:projection.project(q as [number,number])}))));
    const airports=(land?.features??[]).filter(f=>f.properties.kind==="aerodrome"&&f.properties.name).flatMap(f=>{
      const pts=areaPolygons(f.geometry).flatMap(p=>p[0]).map(q=>projection.project(q as [number,number]));
      if(!pts.length)return [];
      const cx=pts.reduce((a,p)=>a+p[0],0)/pts.length,cz=pts.reduce((a,p)=>a+p[1],0)/pts.length;
      return [{name:f.properties.name,kind:"airport" as const,position:[cx,cz] as [number,number]}];
    });
    return [...rivers,...airports];
  },[data,land,projection]);
  const [label,setLabel]=useState<(typeof candidates)[number]|null>(null),last=useRef(0),labels=useMapStore(s=>s.labels);
  useFrame(({camera,controls})=>{if(performance.now()-last.current<600)return;last.current=performance.now();const target=(controls as unknown as {target?:THREE.Vector3})?.target;if(!target)return;
    let nearest:typeof label=null,distance=2800;
    if(camera.position.distanceTo(target)<12000)for(const c of candidates){const d=Math.hypot(c.position[0]-target.x,c.position[1]-target.z);if(d<distance){nearest=c;distance=d;}}
    setLabel(old=>old===nearest?old:nearest);
  });
  if(!label||labels==="off")return null;
  const cls=label.kind==="airport"?"border-slate-300 bg-white/95 text-slate-800":"border-sky-200 bg-sky-50/90 text-sky-800";
  return <Html position={[label.position[0],label.kind==="airport"?18:3,label.position[1]]} center zIndexRange={[420,0]}><span className={`pointer-events-none whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold shadow-sm ${cls}`}>{label.name}</span></Html>;
}
