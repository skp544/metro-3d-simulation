import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { PALETTE } from "../../constants/scene";
import { useMapStore } from "../../store/useMapStore";
import { atmosphereAtIst } from "../../utils/daylight";
import { frameSimSeconds } from "../../utils/simulationClock";

const SKY_RADIUS = 45_000;

const SKY_VERTEX = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uMidSky;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  varying vec3 vWorldDir;
  void main() {
    float h = normalize(vWorldDir).y;
    vec3 col;
    if (h >= 0.0) {
      float low = smoothstep(0.0, 0.22, h);
      float high = smoothstep(0.18, 0.85, h);
      col = mix(uHorizon, uMidSky, low);
      col = mix(col, uZenith, high);
    } else {
      col = mix(uHorizon, uGround, smoothstep(0.0, -0.25, h));
    }
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

function createSkyMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uZenith: { value: new THREE.Color("#79b1db") },
      uMidSky: { value: new THREE.Color("#b8d7eb") },
      uHorizon: { value: new THREE.Color(PALETTE.background) },
      uGround: { value: new THREE.Color(PALETTE.bounce) },
    },
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
}

const MIST_VERTEX = /* glsl */ `
  varying vec2 vWorldXZ;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldXZ = wp.xz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

// Patchy winter ground mist: light translucent puffs so roads, buildings and trains stay clearly legible.
const MIST_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uTime;
  uniform vec2 uCenterXZ;
  varying vec2 vWorldXZ;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  void main() {
    float n1 = noise2(vWorldXZ * 0.0020 + vec2(uTime * 0.014, uTime * 0.006));
    float n2 = noise2(vWorldXZ * 0.0052 - vec2(uTime * 0.011, -uTime * 0.008));
    float patchMask = smoothstep(0.38, 0.74, n1 * 0.65 + n2 * 0.35);
    float radialFade = 1.0 - smoothstep(1300.0, 3800.0, length(vWorldXZ - uCenterXZ));
    float alpha = patchMask * radialFade * uOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(uColor, alpha);
    #include <colorspace_fragment>
  }
`;

function createMistMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color("#e8eff5") },
      uOpacity: { value: 0.08 },
      uTime: { value: 0 },
      uCenterXZ: { value: new THREE.Vector2(0, 0) },
    },
    vertexShader: MIST_VERTEX,
    fragmentShader: MIST_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
}

/**
 * Scene atmosphere: distance-adaptive horizon fog, procedural sky gradient dome centered on the
 * camera, and a one-time PMREM environment map for metallic/glass reflections on trains and water.
 */
export function SceneAtmosphere() {
  const gl = useThree((s) => s.gl);
  const fog = useMemo(() => new THREE.Fog(PALETTE.background, 2500, 8000), []);
  const fogRef = useRef(fog);
  const skyRef = useRef<THREE.Mesh>(null);
  const mistRef = useRef<THREE.Mesh>(null);
  const skyMaterial = useMemo(() => createSkyMaterial(), []);
  const mistMaterial = useMemo(() => createMistMaterial(), []);
  const skyMatRef = useRef(skyMaterial);
  const mistMatRef = useRef(mistMaterial);

  useEffect(() => () => {
    skyMaterial.dispose();
    mistMaterial.dispose();
  }, [skyMaterial, mistMaterial]);

  // Bake a lightweight PMREM sky/sun/ground reflection map once at startup (zero per-frame cost).
  const envTarget = useMemo(() => {
    const envScene = new THREE.Scene();
    const domeGeo = new THREE.SphereGeometry(50, 24, 16);
    const domeMat = createSkyMaterial();
    envScene.add(new THREE.Mesh(domeGeo, domeMat));

    // Subtle warm solar highlight disk so stainless steel and glass catch directional glints.
    const sunGeo = new THREE.CircleGeometry(6, 16);
    const sunMat = new THREE.MeshBasicMaterial({ color: new THREE.Color("#fff5dc") });
    const sunDisc = new THREE.Mesh(sunGeo, sunMat);
    sunDisc.position.set(-22, 34, 17);
    sunDisc.lookAt(0, 0, 0);
    envScene.add(sunDisc);

    const pmrem = new THREE.PMREMGenerator(gl);
    const rt = pmrem.fromScene(envScene, 0.04);
    pmrem.dispose();
    domeGeo.dispose();
    domeMat.dispose();
    sunGeo.dispose();
    sunMat.dispose();
    return rt;
  }, [gl]);

  useEffect(() => () => envTarget.dispose(), [envTarget]);

  useFrame(({ camera, controls, clock }, delta) => {
    const s = useMapStore.getState();
    const atm = atmosphereAtIst(frameSimSeconds(s, clock));
    const sky = skyMatRef.current;
    sky.uniforms.uZenith.value.copy(atm.zenith);
    sky.uniforms.uMidSky.value.copy(atm.midSky);
    sky.uniforms.uHorizon.value.copy(atm.horizon);
    sky.uniforms.uGround.value.copy(atm.ground);
    fogRef.current.color.copy(atm.fogColor);

    if (skyRef.current) skyRef.current.position.copy(camera.position);
    const t = (controls as unknown as { target?: THREE.Vector3 })?.target;
    const mist = mistMatRef.current;
    if (t) {
      const d = camera.position.distanceTo(t);
      fogRef.current.near = Math.max(2500, d * 1.8) * atm.fogNearScale;
      fogRef.current.far = Math.max(8000, d * 4.5) * atm.fogFarScale;
      if (mistRef.current) mistRef.current.position.set(t.x, 5.5, t.z);
      mist.uniforms.uCenterXZ.value.set(t.x, t.z);
    }
    mist.uniforms.uColor.value.copy(atm.fogColor).lerp(atm.horizon, 0.35);
    mist.uniforms.uOpacity.value = atm.winterMistOpacity;
    mist.uniforms.uTime.value += Math.min(delta, 0.1);
  });

  return (
    <>
      <primitive attach="fog" object={fog} />
      <primitive attach="environment" object={envTarget.texture} />
      <mesh ref={skyRef} material={skyMaterial} renderOrder={-1} frustumCulled={false}>
        <sphereGeometry args={[SKY_RADIUS, 32, 20]} />
      </mesh>
      <mesh ref={mistRef} material={mistMaterial} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1} frustumCulled={false}>
        <planeGeometry args={[8000, 8000]} />
      </mesh>
    </>
  );
}

export function EnvironmentGround({ width, depth, x, z }: { width: number; depth: number; x: number; z: number }) {
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const c = canvas.getContext("2d")!;
    const data = c.createImageData(256, 256);
    let seed = 7919;
    for (let i = 0; i < data.data.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      const v = 228 + ((seed >>> 24) % 22);
      data.data[i] = v;
      data.data[i + 1] = v;
      data.data[i + 2] = v - 3;
      data.data[i + 3] = 255;
    }
    c.putImageData(data, 0, 0);
    const map = new THREE.CanvasTexture(canvas);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(width / 80, depth / 80);
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }, [width, depth]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <mesh rotation-x={-Math.PI / 2} position={[x, 0, z]} receiveShadow>
      <planeGeometry args={[width, depth]} />
      <meshLambertMaterial color={PALETTE.ground} map={texture} />
    </mesh>
  );
}
