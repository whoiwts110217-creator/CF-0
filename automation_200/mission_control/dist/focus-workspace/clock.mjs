/** Local office clock. One real second is one simulated second at 1x. */

export const SPEEDS = [1, 10, 60];
export const MINUTE_MS = 60 * 1000;
export const DAY_MS = 24 * 60 * MINUTE_MS;
export const MAX_CATCHUP_MS = 48 * 60 * 60 * 1000;

export function hashSeed(text) {
  let h = 2166136261;
  const s = String(text);
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function dayKeyFromDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function minuteOfDay(date) {
  return date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60 + date.getMilliseconds() / 60000;
}

export function startOfLocalDay(date) {
  const d = new Date(date.getTime());
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function formatClock(minute) {
  const m = ((minute % 1440) + 1440) % 1440;
  const h = Math.floor(m);
  const hh = Math.floor(h / 60);
  const mm = Math.floor(h % 60);
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function phaseForMinute(minute) {
  const m = ((minute % 1440) + 1440) % 1440;
  if (m >= 5 * 60 && m < 7.5 * 60) return "dawn";
  if (m >= 7.5 * 60 && m < 17.5 * 60) return "day";
  if (m >= 17.5 * 60 && m < 21 * 60) return "dusk";
  return "night";
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpColor(a, b, t) {
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  const r = Math.round(lerp(ar, br, t));
  const g = Math.round(lerp(ag, bg, t));
  const bl = Math.round(lerp(ab, bb, t));
  return (r << 16) | (g << 8) | bl;
}

const KEYS = [
  { m: 0, sun: 0x1a2744, sky: 0x0e1730, hemiSky: 0x22263a, hemiGround: 0x1a120c, window: 0x1a2744, sunIntensity: 0.05, interior: 1, exposure: 0.92 },
  { m: 5 * 60, sun: 0x243058, sky: 0x1a2744, hemiSky: 0x2c3348, hemiGround: 0x2a1a12, window: 0x243456, sunIntensity: 0.08, interior: 0.85, exposure: 0.94 },
  { m: 6 * 60, sun: 0xffb07a, sky: 0xf2b48a, hemiSky: 0xffc8a0, hemiGround: 0x6a5040, window: 0xffc2a0, sunIntensity: 1.1, interior: 0.4, exposure: 1.02 },
  { m: 8 * 60, sun: 0xfff4e0, sky: 0xc5d8ef, hemiSky: 0xd6e6f8, hemiGround: 0x8a7a68, window: 0xd5e6f8, sunIntensity: 2.4, interior: 0.16, exposure: 1.08 },
  { m: 12 * 60, sun: 0xfffaf2, sky: 0xb7d4f2, hemiSky: 0xe7f2ff, hemiGround: 0x9a8874, window: 0xcfe6ff, sunIntensity: 2.8, interior: 0.08, exposure: 1.12 },
  { m: 16 * 60, sun: 0xfff0d4, sky: 0xf0c9a0, hemiSky: 0xffe2c4, hemiGround: 0x8a7058, window: 0xffd8b0, sunIntensity: 2.2, interior: 0.18, exposure: 1.05 },
  { m: 18.5 * 60, sun: 0xff8a4a, sky: 0xe07a5f, hemiSky: 0xffb090, hemiGround: 0x5a4030, window: 0xff9a6a, sunIntensity: 1.15, interior: 0.5, exposure: 0.98 },
  { m: 20.5 * 60, sun: 0x6a4a88, sky: 0x2a2450, hemiSky: 0x4a3a68, hemiGround: 0x2a1c14, window: 0x3a3060, sunIntensity: 0.25, interior: 0.85, exposure: 0.9 },
  { m: 22 * 60, sun: 0x1a2744, sky: 0x12182e, hemiSky: 0x1c2848, hemiGround: 0x1a120c, window: 0x182038, sunIntensity: 0.06, interior: 1, exposure: 0.9 },
  { m: 24 * 60, sun: 0x1a2744, sky: 0x0e1730, hemiSky: 0x22263a, hemiGround: 0x1a120c, window: 0x1a2744, sunIntensity: 0.05, interior: 1, exposure: 0.92 },
];

export function lightingForMinute(minute) {
  const m = ((minute % 1440) + 1440) % 1440;
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].m <= m) i += 1;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const t = (m - a.m) / (b.m - a.m || 1);
  const sunAngle = ((m - 6 * 60) / (14 * 60)) * Math.PI;
  return {
    phase: phaseForMinute(m),
    sun: lerpColor(a.sun, b.sun, t),
    sky: lerpColor(a.sky, b.sky, t),
    hemiSky: lerpColor(a.hemiSky, b.hemiSky, t),
    hemiGround: lerpColor(a.hemiGround, b.hemiGround, t),
    window: lerpColor(a.window, b.window, t),
    sunIntensity: lerp(a.sunIntensity, b.sunIntensity, t),
    interior: lerp(a.interior, b.interior, t),
    exposure: lerp(a.exposure, b.exposure, t),
    azimuth: sunAngle,
    elevation: Math.sin(Math.max(0, Math.min(Math.PI, sunAngle))),
  };
}

export function clampSpeed(speed) {
  return SPEEDS.includes(speed) ? speed : 1;
}
