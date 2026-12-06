// Pure time-of-day lighting, sky gradient, and winter light-mist curve for Delhi (IST, UTC+05:30).
// Explicit .ts imports: tested directly under Node's test runner.
import * as THREE from "three";
import { PALETTE } from "../constants/scene.ts";

export const IST_OFFSET_S = 5.5 * 3600;
export const SECONDS_PER_DAY = 86_400;

export type DayPeriod = "Morning" | "Day" | "Evening" | "Night";

export interface AtmosphereState {
  istSeconds: number; // 0 .. 86400
  period: DayPeriod;
  nightFactor: number; // 0 = bright day, 1 = deep night
  winterMistOpacity: number; // light patchy winter mist alpha (0.05..0.16, stays clear for visibility)
  fogNearScale: number; // multiplier on distance fog near plane
  fogFarScale: number; // multiplier on distance fog far plane
  zenith: THREE.Color;
  midSky: THREE.Color;
  horizon: THREE.Color;
  ground: THREE.Color;
  fogColor: THREE.Color;
  sunDirection: [number, number, number]; // unit vector toward directional light
  sunColor: THREE.Color;
  sunIntensity: number;
  ambientColor: THREE.Color;
  ambientIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
}

interface Keyframe {
  hour: number; // IST hour 0..24
  nightFactor: number;
  winterMistOpacity: number;
  fogNearScale: number;
  fogFarScale: number;
  zenith: string;
  midSky: string;
  horizon: string;
  ground: string;
  fogColor: string;
  sunColor: string;
  sunIntensity: number;
  ambientColor: string;
  ambientIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
}

// Delhi winter (December) sky, sun & light haze keyframes: sunrise ~07:00, sunset ~17:30.
const KEYFRAMES: Keyframe[] = [
  {
    hour: 0.0,
    nightFactor: 1.0,
    winterMistOpacity: 0.12,
    fogNearScale: 0.9,
    fogFarScale: 0.88,
    zenith: "#040812",
    midSky: "#081224",
    horizon: "#111f38",
    ground: "#070c16",
    fogColor: "#0e192e",
    sunColor: "#80a3db",
    sunIntensity: 0.28,
    ambientColor: "#334d7a",
    ambientIntensity: 0.34,
    hemiSky: "#2a416b",
    hemiGround: "#0c121d",
    hemiIntensity: 0.38,
  },
  {
    hour: 5.25,
    nightFactor: 0.94,
    winterMistOpacity: 0.14,
    fogNearScale: 0.86,
    fogFarScale: 0.84,
    zenith: "#081124",
    midSky: "#152544",
    horizon: "#393e5c",
    ground: "#101622",
    fogColor: "#1d283f",
    sunColor: "#a2b9e3",
    sunIntensity: 0.34,
    ambientColor: "#405985",
    ambientIntensity: 0.38,
    hemiSky: "#3e5580",
    hemiGround: "#151c29",
    hemiIntensity: 0.45,
  },
  {
    hour: 6.75,
    nightFactor: 0.32,
    winterMistOpacity: 0.14,
    fogNearScale: 0.84,
    fogFarScale: 0.86,
    zenith: "#37679e",
    midSky: "#cc968f",
    horizon: "#f4b97e",
    ground: "#8c8178",
    fogColor: "#e3bfa1",
    sunColor: "#ffc27a",
    sunIntensity: 1.18,
    ambientColor: "#d9b9a3",
    ambientIntensity: 0.44,
    hemiSky: "#deb49e",
    hemiGround: "#6e625c",
    hemiIntensity: 0.88,
  },
  {
    hour: 8.75,
    nightFactor: 0.0,
    winterMistOpacity: 0.1,
    fogNearScale: 0.92,
    fogFarScale: 0.94,
    zenith: "#70aad8",
    midSky: "#b7d5e8",
    horizon: "#dce6ed",
    ground: PALETTE.bounce,
    fogColor: "#dce6ed",
    sunColor: "#fff1d6",
    sunIntensity: 1.42,
    ambientColor: PALETTE.sky,
    ambientIntensity: 0.4,
    hemiSky: PALETTE.sky,
    hemiGround: PALETTE.bounce,
    hemiIntensity: 1.02,
  },
  {
    hour: 12.5,
    nightFactor: 0.0,
    winterMistOpacity: 0.06,
    fogNearScale: 1.0,
    fogFarScale: 1.0,
    zenith: "#79b1db",
    midSky: "#b8d7eb",
    horizon: PALETTE.background,
    ground: PALETTE.bounce,
    fogColor: PALETTE.background,
    sunColor: "#fff6e5",
    sunIntensity: 1.5,
    ambientColor: PALETTE.sky,
    ambientIntensity: 0.38,
    hemiSky: PALETTE.sky,
    hemiGround: PALETTE.bounce,
    hemiIntensity: 1.05,
  },
  {
    hour: 16.0,
    nightFactor: 0.04,
    winterMistOpacity: 0.08,
    fogNearScale: 0.96,
    fogFarScale: 0.96,
    zenith: "#5d95c9",
    midSky: "#c4cfd9",
    horizon: "#ead0b3",
    ground: "#b8b4ad",
    fogColor: "#e3ceb8",
    sunColor: "#ffdda6",
    sunIntensity: 1.35,
    ambientColor: "#d9ceb8",
    ambientIntensity: 0.42,
    hemiSky: "#d6ceb9",
    hemiGround: "#8d867e",
    hemiIntensity: 0.98,
  },
  {
    hour: 17.5,
    nightFactor: 0.55,
    winterMistOpacity: 0.11,
    fogNearScale: 0.88,
    fogFarScale: 0.88,
    zenith: "#213a66",
    midSky: "#94566a",
    horizon: "#eb8347",
    ground: "#423442",
    fogColor: "#b06e5d",
    sunColor: "#ff8842",
    sunIntensity: 0.92,
    ambientColor: "#8c6b7a",
    ambientIntensity: 0.42,
    hemiSky: "#a86d75",
    hemiGround: "#332b36",
    hemiIntensity: 0.72,
  },
  {
    hour: 19.0,
    nightFactor: 0.94,
    winterMistOpacity: 0.12,
    fogNearScale: 0.9,
    fogFarScale: 0.88,
    zenith: "#060c1a",
    midSky: "#111f3b",
    horizon: "#292c47",
    ground: "#0c121e",
    fogColor: "#141f35",
    sunColor: "#80a1d6",
    sunIntensity: 0.32,
    ambientColor: "#38517d",
    ambientIntensity: 0.36,
    hemiSky: "#334b75",
    hemiGround: "#101724",
    hemiIntensity: 0.42,
  },
  {
    hour: 24.0,
    nightFactor: 1.0,
    winterMistOpacity: 0.12,
    fogNearScale: 0.9,
    fogFarScale: 0.88,
    zenith: "#040812",
    midSky: "#081224",
    horizon: "#111f38",
    ground: "#070c16",
    fogColor: "#0e192e",
    sunColor: "#80a3db",
    sunIntensity: 0.28,
    ambientColor: "#334d7a",
    ambientIntensity: 0.34,
    hemiSky: "#2a416b",
    hemiGround: "#0c121d",
    hemiIntensity: 0.38,
  },
];

const cA = new THREE.Color();
const cB = new THREE.Color();

function lerpColor(a: string, b: string, t: number): THREE.Color {
  cA.set(a);
  cB.set(b);
  return cA.clone().lerp(cB, t);
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function istSecondsOfDay(unixSeconds: number): number {
  const shifted = unixSeconds + IST_OFFSET_S;
  return ((shifted % SECONDS_PER_DAY) + SECONDS_PER_DAY) % SECONDS_PER_DAY;
}

export function istPeriodLabel(istSeconds: number): DayPeriod {
  const hour = istSeconds / 3600;
  if (hour >= 5.5 && hour < 8.5) return "Morning";
  if (hour >= 8.5 && hour < 16.5) return "Day";
  if (hour >= 16.5 && hour < 19.0) return "Evening";
  return "Night";
}

/** Sun (or night moonlight) directional vector pointing from scene target toward light source. */
function sunDirectionForHour(hour: number): [number, number, number] {
  // Sunrise ~06:30 (east +X), solar noon ~12:15 (south-overhead +Y/+Z), sunset ~17:45 (west -X).
  if (hour >= 6.0 && hour <= 18.25) {
    const u = (hour - 6.0) / 12.25; // 0..1
    const elevation = Math.max(0.18, Math.sin(u * Math.PI) * 0.85 + 0.14);
    const eastWest = Math.cos(u * Math.PI); // +1 east morning, -1 west evening
    const northSouth = 0.42; // winter southern sun in northern hemisphere (Delhi 28.6 N)
    const len = Math.hypot(eastWest, elevation, northSouth);
    return [eastWest / len, elevation / len, northSouth / len];
  }
  // At night use high oblique moonlight so dark rooftops & viaduct edges still show form.
  const len = Math.hypot(-0.45, 0.78, 0.35);
  return [-0.45 / len, 0.78 / len, 0.35 / len];
}

export function atmosphereAtIst(unixSeconds: number): AtmosphereState {
  const istSeconds = istSecondsOfDay(unixSeconds);
  const hour = istSeconds / 3600;
  let k0 = KEYFRAMES[0];
  let k1 = KEYFRAMES[KEYFRAMES.length - 1];
  for (let i = 0; i < KEYFRAMES.length - 1; i++) {
    if (hour >= KEYFRAMES[i].hour && hour <= KEYFRAMES[i + 1].hour) {
      k0 = KEYFRAMES[i];
      k1 = KEYFRAMES[i + 1];
      break;
    }
  }
  const span = Math.max(1e-6, k1.hour - k0.hour);
  const raw = Math.min(1, Math.max(0, (hour - k0.hour) / span));
  // Smoothstep keeps transitions gentle at twilight boundaries.
  const t = raw * raw * (3 - 2 * raw);

  return {
    istSeconds,
    period: istPeriodLabel(istSeconds),
    nightFactor: lerpNum(k0.nightFactor, k1.nightFactor, t),
    winterMistOpacity: lerpNum(k0.winterMistOpacity, k1.winterMistOpacity, t),
    fogNearScale: lerpNum(k0.fogNearScale, k1.fogNearScale, t),
    fogFarScale: lerpNum(k0.fogFarScale, k1.fogFarScale, t),
    zenith: lerpColor(k0.zenith, k1.zenith, t),
    midSky: lerpColor(k0.midSky, k1.midSky, t),
    horizon: lerpColor(k0.horizon, k1.horizon, t),
    ground: lerpColor(k0.ground, k1.ground, t),
    fogColor: lerpColor(k0.fogColor, k1.fogColor, t),
    sunDirection: sunDirectionForHour(hour),
    sunColor: lerpColor(k0.sunColor, k1.sunColor, t),
    sunIntensity: lerpNum(k0.sunIntensity, k1.sunIntensity, t),
    ambientColor: lerpColor(k0.ambientColor, k1.ambientColor, t),
    ambientIntensity: lerpNum(k0.ambientIntensity, k1.ambientIntensity, t),
    hemiSky: lerpColor(k0.hemiSky, k1.hemiSky, t),
    hemiGround: lerpColor(k0.hemiGround, k1.hemiGround, t),
    hemiIntensity: lerpNum(k0.hemiIntensity, k1.hemiIntensity, t),
  };
}

/** Return a Unix timestamp (s) on the same IST calendar date as `referenceUnixS`, at `hour:minute` IST. */
export function unixForIstTime(referenceUnixS: number, hour: number, minute = 0): number {
  const currentIst = referenceUnixS + IST_OFFSET_S;
  const istDayStart = Math.floor(currentIst / SECONDS_PER_DAY) * SECONDS_PER_DAY;
  return istDayStart + hour * 3600 + minute * 60 - IST_OFFSET_S;
}
