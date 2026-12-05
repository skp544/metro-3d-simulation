import * as THREE from "three";

/** Original procedural facade tile: dimensioned UVs repeat one window bay every 3 m / floor every 3.2 m. */
export function facadeTexture(){
  const canvas=document.createElement("canvas");canvas.width=128;canvas.height=128;
  const c=canvas.getContext("2d")!;
  c.fillStyle="#ffffff";c.fillRect(0,0,128,128);
  c.fillStyle="#b6bab7";c.fillRect(29,24,70,74);
  const g=c.createLinearGradient(0,24,0,94);g.addColorStop(0,"#4b697b");g.addColorStop(.55,"#7d9da8");g.addColorStop(1,"#425761");
  c.fillStyle=g;c.fillRect(33,28,62,66);
  c.fillStyle="#c5ccca";c.fillRect(62,28,3,66);c.fillRect(33,60,62,3);
  c.fillStyle="#ecece7";c.fillRect(26,98,76,5);
  c.fillStyle="#d6d6d0";c.fillRect(0,126,128,2);
  const texture=new THREE.CanvasTexture(canvas);texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;
  return texture;
}
/** Matching night-time warm window emissive map: black outside panes so only lit windows glow at dusk/night. */
export function facadeEmissiveTexture(){
  const canvas=document.createElement("canvas");canvas.width=128;canvas.height=128;
  const c=canvas.getContext("2d")!;
  c.fillStyle="#000000";c.fillRect(0,0,128,128);
  const g=c.createLinearGradient(0,28,0,94);g.addColorStop(0,"#ffe3a8");g.addColorStop(0.6,"#f2b966");g.addColorStop(1,"#b87c38");
  c.fillStyle=g;c.fillRect(35,30,26,62);c.fillRect(67,30,26,62);
  const texture=new THREE.CanvasTexture(canvas);texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;
  return texture;
}
export function waterTexture(){
  const canvas=document.createElement("canvas");canvas.width=256;canvas.height=256;const c=canvas.getContext("2d")!;
  c.fillStyle="#dff0f2";c.fillRect(0,0,256,256);
  for(let y=0;y<256;y+=10){c.strokeStyle=y%20===0?"#b8d8de":"#f4fbfb";c.lineWidth=1.1;c.beginPath();for(let x=0;x<=256;x+=4){const yy=y+Math.sin(x*.049+y)*1.8+Math.cos(x*.098-y*.5)*.9;if(x)c.lineTo(x,yy);else c.moveTo(x,yy);}c.stroke();}
  const texture=new THREE.CanvasTexture(canvas);texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;return texture;
}
/** Tileable tangent-space normal map for gentle flowing river & canal ripples. */
export function waterNormalTexture(){
  const size=256, data=new Uint8Array(size*size*4);
  const k=Math.PI*2/size;
  for(let y=0;y<size;y++){
    for(let x=0;x<size;x++){
      const u=x*k, v=y*k;
      const dhdx=
        0.22*Math.cos(2*u+v)*2+
        0.16*Math.cos(3*u-2*v)*3+
        0.10*Math.cos(5*u+4*v)*5;
      const dhdy=
        0.22*Math.cos(2*u+v)*1-
        0.16*Math.cos(3*u-2*v)*2+
        0.10*Math.cos(5*u+4*v)*4;
      const nx=-dhdx*0.35, ny=-dhdy*0.35, nz=1;
      const inv=1/Math.hypot(nx,ny,nz);
      const i=(y*size+x)*4;
      data[i]=Math.round((nx*inv*0.5+0.5)*255);
      data[i+1]=Math.round((ny*inv*0.5+0.5)*255);
      data[i+2]=Math.round((nz*inv*0.5+0.5)*255);
      data[i+3]=255;
    }
  }
  const texture=new THREE.DataTexture(data,size,size,THREE.RGBAFormat);
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.needsUpdate=true;
  texture.anisotropy=4;
  return texture;
}
