/* ---------------------------------------------------------------------------
   Procedural isometric garden renderer (Canvas 2D, zero external assets).

   Why canvas and not a 3D engine: the app is offline-first and ships without
   external model/texture assets, so the garden is drawn procedurally from the
   species catalogue. The scene is a living garden plot: a walled lawn with an
   earthen rim, a winding stepping-stone path, tilled raised beds, an organic
   pond with lily pads and reeds, a wooden back fence, wildflower verges and a
   little garden shed on the surrounding meadow. Every species in the catalogue
   has its own silhouette and renders all six growth stages, and the scene
   supports sunrise/day/sunset/night lighting plus desktop (drag, wheel,
   buttons) and touch (drag, pinch) camera controls, planting, moving and
   inspecting plants.
   --------------------------------------------------------------------------- */
import { useEffect, useMemo, useRef, type PointerEvent as ReactPointerEvent } from "react";
import {
  GROWTH_STAGES,
  clampPlantPosition,
  getSpecies,
  stageFor,
  type GardenSettings,
  type Plant,
  type Species,
  type SpeciesPalette,
  type TimeMode,
} from "../lib/garden";
import { I, type IconName } from "./ui";

type Phase = "sunrise" | "day" | "sunset" | "night";

interface PhasePalette {
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  sun: string;
  sunGlow: string;
  hillFar: string;
  hillNear: string;
  treeline: string;
  grassLight: string;
  grassDark: string;
  grassEdge: string;
  meadowLight: string;
  meadowDark: string;
  soilLight: string;
  soilDark: string;
  soilDeep: string;
  pathLight: string;
  pathDark: string;
  stoneLight: string;
  stoneDark: string;
  wood: string;
  woodDark: string;
  woodLight: string;
  waterLight: string;
  waterDark: string;
  waterEdge: string;
  roof: string;
  roofDark: string;
  wall: string;
  wallDark: string;
  glass: string;
  glow: string;
  shadow: string;
  ambient: string;
  night: boolean;
}

const PHASES: Record<Phase, PhasePalette> = {
  sunrise: {
    skyTop: "#2f3c74",
    skyMid: "#d9786a",
    skyBottom: "#ffd08f",
    sun: "#fff1c4",
    sunGlow: "rgba(255,190,120,0.55)",
    hillFar: "#6b6f9c",
    hillNear: "#48586d",
    treeline: "#334b52",
    grassLight: "#7dac6c",
    grassDark: "#427c55",
    grassEdge: "#a9cd8b",
    meadowLight: "#6f9d68",
    meadowDark: "#457558",
    soilLight: "#7f5c42",
    soilDark: "#543929",
    soilDeep: "#382519",
    pathLight: "#cdb18d",
    pathDark: "#967754",
    stoneLight: "#c9c2b1",
    stoneDark: "#8f8775",
    wood: "#a9815b",
    woodDark: "#6c4e33",
    woodLight: "#cba67d",
    waterLight: "#e9b699",
    waterDark: "#547aa0",
    waterEdge: "#ffe3c6",
    roof: "#b55f46",
    roofDark: "#7f4031",
    wall: "#c9a67e",
    wallDark: "#957759",
    glass: "#f3cba5",
    glow: "#ffd58a",
    shadow: "rgba(25,30,60,0.28)",
    ambient: "rgba(255,160,110,0.08)",
    night: false,
  },
  day: {
    skyTop: "#6fb8e6",
    skyMid: "#a9d8f2",
    skyBottom: "#e6f4fb",
    sun: "#fff9e0",
    sunGlow: "rgba(255,246,200,0.6)",
    hillFar: "#a3c4d0",
    hillNear: "#74a48a",
    treeline: "#48796a",
    grassLight: "#90cc72",
    grassDark: "#529d5c",
    grassEdge: "#bbdf98",
    meadowLight: "#84ba6a",
    meadowDark: "#559260",
    soilLight: "#8d6544",
    soilDark: "#5c3f2a",
    soilDeep: "#3d291b",
    pathLight: "#dcc69d",
    pathDark: "#a7895e",
    stoneLight: "#dcd6c4",
    stoneDark: "#a19985",
    wood: "#bb9263",
    woodDark: "#7c5a39",
    woodLight: "#ddb98c",
    waterLight: "#93d6ee",
    waterDark: "#3e90c2",
    waterEdge: "#d9f2fc",
    roof: "#cd6d4c",
    roofDark: "#994b35",
    wall: "#dcbc8d",
    wallDark: "#ab8c62",
    glass: "#c3e5f3",
    glow: "#ffe39a",
    shadow: "rgba(20,50,30,0.2)",
    ambient: "rgba(255,255,255,0)",
    night: false,
  },
  sunset: {
    skyTop: "#3a2a68",
    skyMid: "#d7605f",
    skyBottom: "#ffb56e",
    sun: "#ffe3a8",
    sunGlow: "rgba(255,140,90,0.55)",
    hillFar: "#775483",
    hillNear: "#493c60",
    treeline: "#3a3152",
    grassLight: "#8e9d5e",
    grassDark: "#4e7548",
    grassEdge: "#c4b478",
    meadowLight: "#7c8c58",
    meadowDark: "#4a6442",
    soilLight: "#83583e",
    soilDark: "#543627",
    soilDeep: "#37221a",
    pathLight: "#d2ac86",
    pathDark: "#986d57",
    stoneLight: "#d0c2b0",
    stoneDark: "#917e6e",
    wood: "#a77351",
    woodDark: "#6c4631",
    woodLight: "#c99c73",
    waterLight: "#f3aa82",
    waterDark: "#506092",
    waterEdge: "#ffd4a8",
    roof: "#b85341",
    roofDark: "#7e352c",
    wall: "#c89f7f",
    wallDark: "#916d57",
    glass: "#f8b98c",
    glow: "#ffd080",
    shadow: "rgba(40,20,50,0.3)",
    ambient: "rgba(255,120,70,0.1)",
    night: false,
  },
  night: {
    skyTop: "#070c22",
    skyMid: "#111d3d",
    skyBottom: "#1f3054",
    sun: "#e8eefc",
    sunGlow: "rgba(190,210,255,0.35)",
    hillFar: "#1c2748",
    hillNear: "#131c33",
    treeline: "#0d1628",
    grassLight: "#3b7460",
    grassDark: "#224c43",
    grassEdge: "#4e8d72",
    meadowLight: "#306054",
    meadowDark: "#1d413b",
    soilLight: "#4c3c31",
    soilDark: "#2d231d",
    soilDeep: "#1c1613",
    pathLight: "#716c62",
    pathDark: "#4b4740",
    stoneLight: "#7e8189",
    stoneDark: "#4d515a",
    wood: "#615347",
    woodDark: "#3d332b",
    woodLight: "#7f6f5f",
    waterLight: "#507fb6",
    waterDark: "#1f3864",
    waterEdge: "#a3c6ec",
    roof: "#5e3c3c",
    roofDark: "#3d272a",
    wall: "#6d5e52",
    wallDark: "#493f38",
    glass: "#ffd884",
    glow: "#ffd884",
    shadow: "rgba(0,0,10,0.4)",
    ambient: "rgba(20,40,110,0.16)",
    night: true,
  },
};

function phaseFor(mode: TimeMode, date: Date): Phase {
  if (mode !== "auto") return mode;
  const h = date.getHours() + date.getMinutes() / 60;
  if (h >= 5 && h < 8) return "sunrise";
  if (h >= 8 && h < 17) return "day";
  if (h >= 17 && h < 20) return "sunset";
  return "night";
}

const ISO_Y = 0.52;
const TAU = Math.PI * 2;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ----------------------------- colour helpers ----------------------------- */

type RGB = [number, number, number];
const rgbCache = new Map<string, RGB>();

function parseColor(color: string): RGB {
  const hit = rgbCache.get(color);
  if (hit) return hit;
  let out: RGB = [128, 128, 128];
  const c = color.trim();
  if (c.startsWith("#")) {
    const h = c.slice(1);
    if (h.length === 3 || h.length === 4) {
      out = [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
    } else if (h.length >= 6) {
      out = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }
  } else {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (m) {
      const p = m[1].split(",").map((s) => Number(s.trim()));
      if (p.length >= 3 && p.slice(0, 3).every((n) => Number.isFinite(n))) out = [p[0], p[1], p[2]];
    }
  }
  if (out.some((n) => !Number.isFinite(n))) out = [128, 128, 128];
  rgbCache.set(color, out);
  return out;
}

const shadeCache = new Map<string, string>();

/** amt > 0 lightens toward white, amt < 0 darkens toward black. Returns rgb(). */
function shade(color: string, amt: number): string {
  const p = Math.max(-1, Math.min(1, amt));
  const key = `${color}|${p.toFixed(2)}`;
  const hit = shadeCache.get(key);
  if (hit) return hit;
  const [r, g, b] = parseColor(color);
  const target = p >= 0 ? 255 : 0;
  const a = Math.abs(p);
  const res = `rgb(${Math.round(r + (target - r) * a)},${Math.round(g + (target - g) * a)},${Math.round(b + (target - b) * a)})`;
  shadeCache.set(key, res);
  return res;
}

const mixCache = new Map<string, string>();

function mix(colorA: string, colorB: string, t: number): string {
  const k = Math.max(0, Math.min(1, t));
  const key = `${colorA}|${colorB}|${k.toFixed(2)}`;
  const hit = mixCache.get(key);
  if (hit) return hit;
  const a = parseColor(colorA);
  const b = parseColor(colorB);
  const res = `rgb(${Math.round(a[0] + (b[0] - a[0]) * k)},${Math.round(a[1] + (b[1] - a[1]) * k)},${Math.round(a[2] + (b[2] - a[2]) * k)})`;
  mixCache.set(key, res);
  return res;
}

function rgba(color: string, alpha: number): string {
  const [r, g, b] = parseColor(color);
  return `rgba(${r},${g},${b},${alpha})`;
}

/* ------------------------------ primitives -------------------------------- */

function ellipse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  fill: string | CanvasGradient | CanvasPattern,
  rotation = 0,
) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rotation, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

function leaf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  len: number,
  wid: number,
  color: string,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.42, -wid, len, 0);
  ctx.quadraticCurveTo(len * 0.42, wid, 0, 0);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

/** A leaf with a lighter midrib for larger foliage (banana, crop, hosta-like). */
function bigLeaf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  len: number,
  wid: number,
  color: string,
  dark: string,
  rib = true,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.38, -wid, len, 0);
  ctx.quadraticCurveTo(len * 0.38, wid, 0, 0);
  ctx.fillStyle = color;
  ctx.fill();
  if (rib) {
    ctx.strokeStyle = rgba(dark, 0.55);
    ctx.lineWidth = Math.max(1, wid * 0.12);
    ctx.beginPath();
    ctx.moveTo(len * 0.04, 0);
    ctx.quadraticCurveTo(len * 0.5, -wid * 0.08, len * 0.94, 0);
    ctx.stroke();
    /* side veins */
    ctx.strokeStyle = rgba(dark, 0.24);
    ctx.lineWidth = Math.max(0.7, wid * 0.07);
    for (let i = 1; i <= 4; i++) {
      const f = i / 5;
      ctx.beginPath();
      ctx.moveTo(len * f, 0);
      ctx.lineTo(len * (f + 0.1), -wid * 0.62 * Math.sin(f * Math.PI));
      ctx.moveTo(len * f, 0);
      ctx.lineTo(len * (f + 0.1), wid * 0.62 * Math.sin(f * Math.PI));
      ctx.stroke();
    }
  }
  ctx.restore();
}

function trunk(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  tw: number,
  th: number,
  light: string,
  dark: string,
) {
  ctx.beginPath();
  ctx.moveTo(px - tw * 0.78, py);
  ctx.quadraticCurveTo(px - tw * 0.46, py - th * 0.22, px - tw * 0.34, py - th * 0.62);
  ctx.quadraticCurveTo(px - tw * 0.3, py - th * 0.86, px - tw * 0.24, py - th);
  ctx.lineTo(px + tw * 0.24, py - th);
  ctx.quadraticCurveTo(px + tw * 0.3, py - th * 0.86, px + tw * 0.34, py - th * 0.62);
  ctx.quadraticCurveTo(px + tw * 0.46, py - th * 0.22, px + tw * 0.78, py);
  ctx.closePath();
  ctx.fillStyle = light;
  ctx.fill();
  /* shaded side */
  ctx.beginPath();
  ctx.moveTo(px + tw * 0.04, py);
  ctx.quadraticCurveTo(px + tw * 0.08, py - th * 0.4, px + tw * 0.06, py - th * 0.8);
  ctx.lineTo(px + tw * 0.24, py - th);
  ctx.quadraticCurveTo(px + tw * 0.3, py - th * 0.86, px + tw * 0.34, py - th * 0.62);
  ctx.quadraticCurveTo(px + tw * 0.46, py - th * 0.22, px + tw * 0.78, py);
  ctx.closePath();
  ctx.fillStyle = dark;
  ctx.fill();
}

/** Simple branch stroke growing from the trunk top into the canopy. */
function branch(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  cx: number,
  cy: number,
  width: number,
  color: string,
) {
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.2, width);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(cx, cy, x1, y1);
  ctx.stroke();
}

interface Pt {
  x: number;
  y: number;
}

function quadPoint(p0: Pt, c: Pt, p1: Pt, t: number): Pt {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x,
    y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y,
  };
}

function quadTangent(p0: Pt, c: Pt, p1: Pt, t: number): Pt {
  return {
    x: 2 * (1 - t) * (c.x - p0.x) + 2 * t * (p1.x - c.x),
    y: 2 * (1 - t) * (c.y - p0.y) + 2 * t * (p1.y - c.y),
  };
}

/** Catmull-Rom sample through a polyline of world-space points. */
function splinePoint(pts: Array<{ x: number; z: number }>, t: number): { x: number; z: number } {
  const n = pts.length;
  if (n === 1) return pts[0];
  const f = Math.max(0, Math.min(0.9999, t)) * (n - 1);
  const i = Math.floor(f);
  const lt = f - i;
  const p0 = pts[Math.max(0, i - 1)];
  const p1 = pts[i];
  const p2 = pts[Math.min(n - 1, i + 1)];
  const p3 = pts[Math.min(n - 1, i + 2)];
  const t2 = lt * lt;
  const t3 = t2 * lt;
  const cr = (a: number, b: number, c: number, d: number) =>
    0.5 * (2 * b + (-a + c) * lt + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return { x: cr(p0.x, p1.x, p2.x, p3.x), z: cr(p0.z, p1.z, p2.z, p3.z) };
}

/* ---------------------------- foliage utilities ---------------------------- */

function tones(pal: SpeciesPalette) {
  return {
    deep: shade(pal.leaf, -0.46),
    dark: shade(pal.leaf, -0.27),
    mid: pal.leaf,
    soft: mix(pal.leaf, pal.leafAlt, 0.55),
    light: pal.leafAlt,
    bright: shade(pal.leafAlt, 0.24),
  };
}

/** Layered, rounded mass of foliage — the base of most trees and shrubs. */
function drawFoliageMass(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  pal: SpeciesPalette,
  rnd: () => number,
  quality: number,
  count = 8,
) {
  const t = tones(pal);
  /* dark underside mass */
  ellipse(ctx, cx + rx * 0.04, cy + ry * 0.24, rx * 0.94, ry * 0.72, t.deep);
  const n = quality === 0 ? Math.min(6, count) : count;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rnd() * 0.7;
    const dist = i === 0 ? 0 : 0.48 + rnd() * 0.16;
    const bx = cx + Math.cos(a) * rx * 0.62 * dist;
    const by = cy + Math.sin(a) * ry * 0.58 * dist + (i === 0 ? 0 : ry * 0.05);
    const br = (i === 0 ? 1 : 0.5 + rnd() * 0.16) * Math.min(rx * 0.74, ry * 1.08);
    const tone = i % 3 === 0 ? t.mid : i % 3 === 1 ? t.soft : t.light;
    /* silhouette + lit + sunlit faces */
    ellipse(ctx, bx + br * 0.06, by + br * 0.14, br, br * 0.9, i % 2 === 0 ? t.dark : t.mid);
    ellipse(ctx, bx - br * 0.05, by - br * 0.1, br * 0.86, br * 0.78, tone);
    ellipse(ctx, bx - br * 0.28, by - br * 0.34, br * 0.46, br * 0.4, t.bright);
  }
  if (quality >= 1) {
    const dots = quality === 2 ? n * 5 : n * 2;
    for (let k = 0; k < dots; k++) {
      const a = rnd() * TAU;
      const rr = Math.sqrt(rnd());
      const dx = cx + Math.cos(a) * rx * 0.82 * rr;
      const dy = cy + Math.sin(a) * ry * 0.76 * rr;
      ctx.globalAlpha = 0.2 + rnd() * 0.22;
      ellipse(
        ctx,
        dx,
        dy,
        Math.max(1, rx * 0.034),
        Math.max(1, ry * 0.04),
        rnd() > 0.45 ? t.bright : t.deep,
      );
    }
    ctx.globalAlpha = 1;
  }
}

function scatterBlossoms(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  count: number,
  radius: number,
  colors: string[],
  rnd: () => number,
  quality: number,
  centerDot?: string,
) {
  const n = quality === 0 ? Math.ceil(count * 0.6) : count;
  for (let i = 0; i < n; i++) {
    const a = rnd() * TAU;
    const rr = Math.sqrt(rnd());
    const bx = cx + Math.cos(a) * rx * rr;
    const by = cy + Math.sin(a) * ry * rr;
    const col = colors[Math.floor(rnd() * colors.length) % colors.length];
    const r = radius * (0.78 + rnd() * 0.48);
    /* small cluster of petals */
    const petals = quality >= 1 ? 4 : 1;
    for (let p = 0; p < petals; p++) {
      const pa = (p / petals) * TAU + i;
      ellipse(ctx, bx + Math.cos(pa) * r * 0.42, by + Math.sin(pa) * r * 0.36, r * (petals > 1 ? 0.62 : 1), r * (petals > 1 ? 0.5 : 0.86), col);
    }
    ellipse(ctx, bx - r * 0.16, by - r * 0.2, r * 0.36, r * 0.3, rgba("#ffffff", 0.3));
    if (centerDot) ellipse(ctx, bx, by, r * 0.26, r * 0.24, centerDot);
  }
}

/** Draws flowers clustered along a stem, used by many flower habits. */
function flowerHead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  petals: number,
  petalColor: string,
  centerColor: string,
  opts: { layers?: number; petalWidth?: number; rotation?: number; centerScale?: number } = {},
) {
  const layers = opts.layers ?? 1;
  const rot = opts.rotation ?? 0;
  const pw = opts.petalWidth ?? 0.42;
  for (let layer = layers - 1; layer >= 0; layer--) {
    const lf = layers > 1 ? 1 - layer * 0.26 : 1;
    const col = layer === 0 ? petalColor : layer === 1 ? shade(petalColor, 0.18) : shade(petalColor, -0.14);
    for (let i = 0; i < petals; i++) {
      const a = rot + (i / petals) * TAU + layer * 0.33;
      ellipse(
        ctx,
        x + Math.cos(a) * r * 0.62 * lf,
        y + Math.sin(a) * r * 0.55 * lf,
        r * pw * lf,
        r * 0.23 * lf,
        col,
        a,
      );
    }
  }
  const cs = opts.centerScale ?? 0.3;
  ellipse(ctx, x, y, r * cs, r * cs * 0.92, centerColor);
  ellipse(ctx, x - r * cs * 0.25, y - r * cs * 0.28, r * cs * 0.4, r * cs * 0.34, rgba("#ffffff", 0.22));
}

/* ------------------------------ plant drawing ----------------------------- */

interface DrawOpts {
  px: number;
  py: number;
  /** pixels per world unit */
  s: number;
  plantScale: number;
  seed: number;
  sway: number;
  t: number;
  phase: Phase;
  quality: number; // 0 low, 1 medium, 2 high
}


/* ------------------------------- sprouts ---------------------------------- */

function drawSprout(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const t = tones(pal);
  /* little mound of turned soil */
  ellipse(ctx, o.px, o.py, Math.max(6, spread * 0.36), Math.max(2.6, spread * 0.13), shade(pal.trunkDark, -0.25));
  ellipse(ctx, o.px - spread * 0.05, o.py - 1, Math.max(3.6, spread * 0.22), Math.max(1.4, spread * 0.07), shade(pal.trunk, -0.13));
  ellipse(ctx, o.px - spread * 0.1, o.py - 1.4, Math.max(1.6, spread * 0.1), Math.max(0.8, spread * 0.03), shade(pal.trunk, 0.2));

  if (st === 0) {
    /* seed resting on the soil */
    const sr = Math.max(2.4, spread * 0.1);
    ellipse(ctx, o.px, o.py - 2, sr, sr * 0.72, pal.accent);
    ellipse(ctx, o.px - sr * 0.25, o.py - 2.6, sr * 0.42, sr * 0.26, rgba("#ffffff", 0.35));
    ctx.strokeStyle = rgba(pal.trunkDark, 0.6);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(o.px - sr * 0.5, o.py - 1.4);
    ctx.quadraticCurveTo(o.px, o.py - 0.4, o.px + sr * 0.5, o.py - 1.4);
    ctx.stroke();
    return;
  }

  const stemH = Math.max(5, h * (st === 1 ? 0.72 : 1));
  const topX = o.px + stemH * 0.07;
  ctx.strokeStyle = pal.trunk;
  ctx.lineWidth = Math.max(1.4, Math.min(3.4, stemH * 0.11));
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(o.px, o.py - 1);
  ctx.quadraticCurveTo(o.px + stemH * 0.14, o.py - stemH * 0.55, topX, o.py - stemH);
  ctx.stroke();

  const len = Math.max(5, spread * (st === 1 ? 0.27 : 0.35));
  /* cotyledon pair at the top */
  leaf(ctx, topX, o.py - stemH + 1, -0.45, len, len * 0.4, pal.leafAlt);
  leaf(ctx, topX, o.py - stemH + 1, Math.PI + 0.45, len, len * 0.4, pal.leafAlt);
  leaf(ctx, topX, o.py - stemH + 1, -0.8, len * 0.78, len * 0.3, pal.leaf);
  leaf(ctx, topX, o.py - stemH + 1, Math.PI + 0.8, len * 0.78, len * 0.3, pal.leaf);
  if (st === 2) {
    /* second leaf pair lower on the stem + an emerging bud */
    const yy = o.py - stemH * 0.58;
    leaf(ctx, o.px + stemH * 0.06, yy, -0.3, len * 0.92, len * 0.34, mix(pal.leaf, pal.leafAlt, 0.4));
    leaf(ctx, o.px + stemH * 0.06, yy, Math.PI + 0.3, len * 0.92, len * 0.34, mix(pal.leaf, pal.leafAlt, 0.6));
    const budR = Math.max(1.8, len * 0.22);
    ellipse(ctx, topX, o.py - stemH - budR * 0.35, budR, budR * 1.15, sp.kind === "tree" ? t.light : pal.accent);
    ellipse(ctx, topX - budR * 0.3, o.py - stemH - budR * 0.7, budR * 0.34, budR * 0.3, rgba("#ffffff", 0.3));
  }
}

/* ------------------------------- trees ------------------------------------ */

function drawRoundTree(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const t = tones(pal);
  const full = st === 5;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 7);
  const baobab = sp.id === "baobab";
  const banyan = sp.id === "banyan";
  const trunkH = h * (baobab ? 0.46 : 0.5);
  const tw = baobab ? Math.max(7, h * 0.19) : Math.max(3.5, h * 0.08);

  /* branches reaching into the canopy */
  if (!baobab && st >= 4) {
    const branches = o.quality >= 1 ? 4 : 2;
    for (let i = 0; i < branches; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const f = 0.7 + Math.floor(i / 2) * 0.22;
      branch(
        ctx,
        o.px + side * tw * 0.1,
        o.py - trunkH * 0.86,
        o.px + side * spread * (0.2 + 0.12 * Math.floor(i / 2)),
        o.py - trunkH - h * 0.22 * f,
        o.px + side * spread * 0.12,
        o.py - trunkH - h * 0.06,
        Math.max(1.5, tw * 0.34),
        pal.trunkDark,
      );
    }
  }

  if (baobab) {
    /* bottle-shaped trunk */
    ellipse(ctx, o.px + tw * 0.12, o.py - trunkH * 0.42, tw * 1.35, trunkH * 0.44, pal.trunk);
    ellipse(ctx, o.px + tw * 0.55, o.py - trunkH * 0.42, tw * 0.82, trunkH * 0.42, pal.trunkDark);
    ellipse(ctx, o.px - tw * 0.45, o.py - trunkH * 0.52, tw * 0.34, trunkH * 0.28, shade(pal.trunk, 0.26));
    trunk(ctx, o.px, o.py, tw * 0.62, trunkH * 1.04, pal.trunk, pal.trunkDark);
    ellipse(ctx, o.px, o.py - trunkH * 0.98, tw * 0.34, trunkH * 0.06, pal.trunkDark);
  } else {
    trunk(ctx, o.px, o.py, tw, trunkH, pal.trunk, pal.trunkDark);
    if (o.quality >= 1 && trunkH > 16) {
      ctx.strokeStyle = rgba(pal.trunkDark, 0.5);
      ctx.lineWidth = 1;
      for (let i = 0; i < 2; i++) {
        const bx = o.px - tw * 0.18 + i * tw * 0.28;
        ctx.beginPath();
        ctx.moveTo(bx, o.py - trunkH * 0.12);
        ctx.quadraticCurveTo(bx + tw * 0.1, o.py - trunkH * 0.45, bx - tw * 0.04, o.py - trunkH * 0.72);
        ctx.stroke();
      }
    }
  }

  const rx = spread * (full ? 0.57 : 0.53) * (banyan ? 1.12 : baobab ? 0.86 : 1);
  const ry = rx * (banyan ? 0.76 : 0.8);
  const cy = o.py - trunkH - ry * 0.62;
  drawFoliageMass(ctx, o.px, cy, rx, ry, pal, rnd, o.quality, st === 3 ? 7 : st === 4 ? 9 : 11);

  /* banyan: hanging aerial roots at maturity */
  if (banyan && st >= 4) {
    const roots = full ? 7 : 4;
    ctx.strokeStyle = pal.trunkDark;
    ctx.lineCap = "round";
    for (let i = 0; i < roots; i++) {
      const f = (i / (roots - 1) - 0.5) * 1.7;
      const rx0 = o.px + f * rx * 0.5;
      const topY = cy + ry * 0.22 + Math.abs(f) * ry * 0.1;
      const len = Math.max(10, (o.py - topY) * (0.72 + rnd() * 0.24));
      ctx.lineWidth = Math.max(1.2, rx * 0.034);
      ctx.beginPath();
      ctx.moveTo(rx0, topY);
      ctx.quadraticCurveTo(rx0 + f * 5, topY + len * 0.55, rx0 + f * 3, topY + len);
      ctx.stroke();
    }
  }

  /* blossoms */
  if (sp.blooms) {
    const cols = [pal.accent, shade(pal.accent, 0.24), mix(pal.accent, "#ffffff", 0.35)];
    scatterBlossoms(ctx, o.px, cy, rx * 0.8, ry * 0.72, full ? 18 : 9, Math.max(1.8, rx * 0.075), cols, rnd, o.quality);
  }

  /* fruit */
  if (pal.fruit && st >= 4) {
    const fr = Math.max(2.2, rx * 0.085);
    const n = full ? (sp.kind === "tree" ? 10 : 6) : 4;
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU;
      const rr = 0.22 + rnd() * 0.58;
      const fx = o.px + Math.cos(a) * rx * rr;
      const fy = cy + Math.sin(a) * ry * rr * 0.85 + ry * 0.2;
      const lemon = sp.id === "lemon";
      ellipse(ctx, fx, fy, fr * (lemon ? 1.22 : 1), fr * (lemon ? 0.9 : 1), pal.fruit);
      ellipse(ctx, fx - fr * 0.3, fy - fr * 0.32, fr * 0.32, fr * 0.28, rgba("#ffffff", 0.38));
      ellipse(ctx, fx + fr * 0.15, fy - fr * 0.82, fr * 0.22, fr * 0.16, pal.trunkDark);
    }
  }
}

function drawUmbrellaTree(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 17);
  const trunkH = h * 0.64;
  const tw = Math.max(3.5, h * 0.075);
  /* spreading limbs */
  for (const side of [-1, 1]) {
    branch(
      ctx,
      o.px,
      o.py - trunkH * 0.82,
      o.px + side * spread * 0.42,
      o.py - trunkH - h * 0.08,
      o.px + side * spread * 0.14,
      o.py - trunkH - h * 0.2,
      Math.max(1.6, tw * 0.4),
      pal.trunkDark,
    );
  }
  trunk(ctx, o.px, o.py, tw, trunkH, pal.trunk, pal.trunkDark);
  const rx = spread * (full ? 0.64 : 0.58);
  const ry = rx * 0.4;
  const cy = o.py - trunkH - ry * 0.42;
  drawFoliageMass(ctx, o.px, cy, rx, ry, pal, rnd, o.quality, st === 3 ? 8 : 11);
  /* feathery leaf flecks */
  if (o.quality >= 1) {
    const t = tones(pal);
    for (let i = 0; i < (o.quality === 2 ? 18 : 9); i++) {
      const a = rnd() * TAU;
      const rr = Math.sqrt(rnd());
      leaf(
        ctx,
        o.px + Math.cos(a) * rx * 0.78 * rr,
        cy + Math.sin(a) * ry * 0.74 * rr,
        a + 0.8,
        Math.max(3, rx * 0.14),
        Math.max(1.2, rx * 0.045),
        i % 2 === 0 ? t.soft : t.light,
      );
    }
  }
  if (sp.blooms) {
    scatterBlossoms(
      ctx,
      o.px,
      cy,
      rx * 0.84,
      ry * 0.8,
      full ? 26 : 12,
      Math.max(2, rx * 0.065),
      [pal.accent, shade(pal.accent, 0.22), "#f8c15c", "#ff8a3d"],
      rnd,
      o.quality,
      "#ffd66b",
    );
  }
}

function drawWeepingTree(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const cherry = sp.id === "cherry";
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 23);
  const trunkH = h * 0.46;
  const tw = Math.max(3.5, h * 0.075);
  for (const side of [-1, 1]) {
    branch(
      ctx,
      o.px,
      o.py - trunkH * 0.84,
      o.px + side * spread * 0.44,
      o.py - trunkH - h * 0.06,
      o.px + side * spread * 0.2,
      o.py - trunkH - h * 0.22,
      Math.max(1.6, tw * 0.36),
      pal.trunkDark,
    );
  }
  trunk(ctx, o.px, o.py, tw, trunkH, pal.trunk, pal.trunkDark);
  const rx = spread * (full ? 0.5 : 0.44);
  const ry = rx * 0.62;
  const cy = o.py - trunkH - ry * 0.7;
  drawFoliageMass(ctx, o.px, cy, rx, ry * 0.88, pal, rnd, o.quality, st === 3 ? 7 : 9);

  const strands = o.quality === 0 ? 9 : o.quality === 1 ? 13 : 17;
  for (let i = 0; i < strands; i++) {
    const f = i / (strands - 1) - 0.5;
    const sx = o.px + f * rx * 1.9 + (rnd() - 0.5) * rx * 0.12;
    const arch = Math.sqrt(Math.max(0.06, 1 - Math.pow(f * 2, 2) * 0.74));
    const topY = cy - ry * arch * 0.56 + ry * 0.22;
    const len = (cherry ? h * 0.5 + rnd() * h * 0.26 : h * 0.68 + rnd() * h * 0.3) * (0.5 + 0.5 * arch);
    const endX = sx + f * rx * 0.36 + (rnd() - 0.5) * rx * 0.14;
    const endY = Math.min(o.py - 2, topY + len);
    const c1x = sx + f * rx * 0.14;
    const c1y = topY + len * 0.56;
    ctx.strokeStyle = rgba(cherry ? shade(pal.leaf, -0.08) : pal.leaf, 0.85);
    ctx.lineWidth = Math.max(1, rx * 0.034);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(sx, topY);
    ctx.quadraticCurveTo(c1x, c1y, endX, endY);
    ctx.stroke();
    const p0 = { x: sx, y: topY };
    const c1 = { x: c1x, y: c1y };
    const p1 = { x: endX, y: endY };
    if (cherry) {
      const beads = o.quality === 0 ? 5 : o.quality === 1 ? 8 : 12;
      for (let b = 0; b < beads; b++) {
        const tt = (b + 0.5) / beads;
        const pt = quadPoint(p0, c1, p1, tt);
        const col = b % 4 === 0 ? mix(pal.accent, "#ffffff", 0.5) : b % 4 === 1 ? pal.accent : b % 4 === 2 ? pal.leafAlt : shade(pal.accent, -0.08);
        const rr = Math.max(1.6, rx * (0.055 + rnd() * 0.035));
        ellipse(ctx, pt.x + (rnd() - 0.5) * rx * 0.12, pt.y + (rnd() - 0.5) * rx * 0.06, rr, rr * 0.85, col);
      }
    } else {
      const leaves = o.quality === 0 ? 4 : o.quality === 1 ? 6 : 9;
      for (let b = 0; b < leaves; b++) {
        const tt = (b + 0.6) / (leaves + 0.4);
        const pt = quadPoint(p0, c1, p1, tt);
        leaf(
          ctx,
          pt.x,
          pt.y,
          Math.PI / 2 + (b % 2 === 0 ? 0.5 : -0.5) + f * 0.4,
          Math.max(4, rx * 0.34),
          Math.max(1.2, rx * 0.07),
          b % 2 === 0 ? pal.leafAlt : pal.leaf,
        );
      }
    }
  }
  if (full && cherry) {
    scatterBlossoms(ctx, o.px, cy, rx * 0.86, ry * 0.8, 14, Math.max(2, rx * 0.075), [pal.accent, shade(pal.accent, 0.25), "#ffe1ec"], rnd, o.quality);
  }
}

function drawConical(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const t = tones(pal);
  const full = st === 5;
  const heavy = sp.id === "spruce";
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 31);
  const trunkH = h * (st === 3 ? 0.2 : 0.16);
  trunk(ctx, o.px, o.py, Math.max(3, h * 0.075), trunkH * 1.5, pal.trunk, pal.trunkDark);
  const baseY = o.py - trunkH * 0.9;
  const totalH = h - trunkH * 0.8;
  const tiers = st === 3 ? 3 : st === 4 ? 4 : 5;
  const teeth = o.quality === 0 ? 5 : 7;

  for (let i = 0; i < tiers; i++) {
    const frac = i / tiers;
    const y = baseY - totalH * (0.04 + frac * 0.7);
    const tierH = totalH * (0.3 - frac * 0.035);
    const w = spread * (0.6 - frac * 0.34) * (heavy ? 1.06 : 1);
    ctx.beginPath();
    ctx.moveTo(o.px, y - tierH);
    ctx.quadraticCurveTo(o.px + w * 0.42, y - tierH * 0.42, o.px + w, y);
    for (let k = 1; k <= teeth; k++) {
      const fx = o.px + w - (k / teeth) * 2 * w;
      const dip = (k % 2 === 0 ? 1 : 0.42) * tierH * 0.17;
      ctx.lineTo(fx + (w / teeth) * 0.3, y + dip * 0.5);
      ctx.lineTo(fx, y + dip);
    }
    ctx.quadraticCurveTo(o.px - w * 0.42, y - tierH * 0.42, o.px, y - tierH);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? t.mid : mix(t.mid, t.light, 0.42);
    ctx.fill();
    /* shaded right face */
    ctx.beginPath();
    ctx.moveTo(o.px, y - tierH);
    ctx.quadraticCurveTo(o.px + w * 0.2, y - tierH * 0.55, o.px + w * 0.58, y - tierH * 0.14);
    ctx.lineTo(o.px + w, y);
    ctx.lineTo(o.px + w * 0.22, y + tierH * 0.08);
    ctx.quadraticCurveTo(o.px + w * 0.18, y - tierH * 0.42, o.px, y - tierH);
    ctx.closePath();
    ctx.fillStyle = rgba(t.dark, 0.42);
    ctx.fill();
    /* sunlit left edge */
    ctx.beginPath();
    ctx.moveTo(o.px - w * 0.1, y - tierH * 0.88);
    ctx.quadraticCurveTo(o.px - w * 0.42, y - tierH * 0.38, o.px - w * 0.74, y - tierH * 0.02);
    ctx.quadraticCurveTo(o.px - w * 0.4, y - tierH * 0.3, o.px - w * 0.2, y - tierH * 0.6);
    ctx.closePath();
    ctx.fillStyle = rgba(t.light, 0.38);
    ctx.fill();
    if (o.quality >= 1) {
      ctx.strokeStyle = rgba(t.bright, 0.32);
      ctx.lineWidth = 1;
      const strokes = o.quality === 2 ? 7 : 4;
      for (let k = 0; k < strokes; k++) {
        const fx = o.px + (rnd() - 0.5) * w * 1.1;
        const fy = y - tierH * (0.1 + rnd() * 0.45);
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(fx + (rnd() - 0.5) * 3, fy + tierH * 0.16);
        ctx.stroke();
      }
    }
  }
  /* pointed tip */
  const tipY = baseY - totalH * 0.96;
  ctx.beginPath();
  ctx.moveTo(o.px, tipY - totalH * 0.07);
  ctx.lineTo(o.px + spread * 0.065, tipY + totalH * 0.08);
  ctx.lineTo(o.px - spread * 0.065, tipY + totalH * 0.08);
  ctx.closePath();
  ctx.fillStyle = t.light;
  ctx.fill();

  /* hanging cones */
  if (pal.fruit && st >= 4) {
    const n = full ? 6 : 3;
    for (let i = 0; i < n; i++) {
      const frac = 0.12 + rnd() * 0.55;
      const side = rnd() > 0.5 ? 1 : -1;
      const w = spread * (0.52 - frac * 0.3);
      const cx = o.px + side * w * (0.3 + rnd() * 0.35);
      const cy = baseY - totalH * (0.1 + frac) + (rnd() - 0.5) * 5;
      ellipse(ctx, cx, cy, Math.max(2, spread * 0.045), Math.max(2.8, spread * 0.062), pal.fruit);
      ellipse(ctx, cx - 0.8, cy - 1.2, Math.max(0.8, spread * 0.018), Math.max(1, spread * 0.022), rgba("#ffffff", 0.28));
    }
  }
}

function drawColumnar(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const t = tones(pal);
  const full = st === 5;
  const ashoka = sp.id === "ashoka";
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 41);
  const trunkH = h * 0.14;
  trunk(ctx, o.px, o.py, Math.max(2.5, h * 0.055), trunkH * 1.25, pal.trunk, pal.trunkDark);
  const baseY = o.py - trunkH * 0.7;
  const totalH = h - trunkH * 0.6;
  const halfW = spread * (full ? 0.36 : 0.32);
  const clumps = st === 3 ? 7 : st === 4 ? 9 : 11;
  for (let i = 0; i < clumps; i++) {
    const f = i / (clumps - 1);
    const w = halfW * (1 - f * 0.74) * (0.9 + 0.14 * Math.sin(f * 9));
    const cx = o.px + (rnd() - 0.5) * halfW * 0.3 + (ashoka ? Math.sin(f * 3.2) * halfW * 0.14 : 0);
    const cy = baseY - totalH * (0.06 + f * 0.86);
    const ch = (totalH / clumps) * 1.55;
    ellipse(ctx, cx + w * 0.08, cy + ch * 0.08, w, ch, t.deep);
    ellipse(ctx, cx - w * 0.12, cy - ch * 0.04, w * 0.84, ch * 0.86, i % 2 === 0 ? t.mid : t.soft);
    ellipse(ctx, cx - w * 0.36, cy - ch * 0.18, w * 0.4, ch * 0.55, t.light);
    if (o.quality >= 1) {
      ctx.strokeStyle = rgba(t.bright, 0.4);
      ctx.lineWidth = 1;
      const n = o.quality === 2 ? 4 : 2;
      for (let k = 0; k < n; k++) {
        const lx = cx + (rnd() - 0.5) * w * 1.1;
        const ly = cy + (rnd() - 0.5) * ch;
        ctx.beginPath();
        ctx.moveTo(lx, ly + 3);
        ctx.lineTo(lx + (rnd() - 0.5) * 3, ly - 4);
        ctx.stroke();
      }
    }
  }
  ellipse(ctx, o.px, baseY - totalH * 0.97, halfW * 0.26, totalH * 0.055, t.light);
  /* ashoka: copper flush of new leaves at the crown */
  if (ashoka && st >= 4) {
    const cols = [pal.accent, shade(pal.accent, 0.22), mix(pal.accent, pal.leafAlt, 0.35)];
    for (let i = 0; i < (full ? 16 : 8); i++) {
      const f = 0.42 + rnd() * 0.58;
      const w = halfW * (1 - f * 0.74) * 0.9;
      const cx = o.px + (rnd() - 0.5) * w * 1.7;
      const cy = baseY - totalH * (0.05 + f * 0.86) + (rnd() - 0.5) * totalH * 0.08;
      leaf(ctx, cx, cy, -Math.PI / 2 + (rnd() - 0.5) * 1.2, Math.max(4, halfW * 0.42), Math.max(1.6, halfW * 0.13), cols[i % cols.length]);
    }
  }
}

function drawPalm(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const t = tones(pal);
  const full = st === 5;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 53);
  const stems = sp.clustered ? (st === 3 ? 3 : st === 4 ? 4 : 5) : 1;

  for (let s = 0; s < stems; s++) {
    const fan = stems === 1 ? 0 : (s / (stems - 1) - 0.5) * 2;
    const sh = h * (stems === 1 ? 0.92 : 0.6 + 0.32 * (1 - Math.abs(fan) * 0.55) + (s % 2) * 0.05);
    const baseX = o.px + fan * spread * 0.2;
    const topX = baseX + (stems === 1 ? h * 0.07 : fan * spread * 0.46);
    const topY = o.py - sh;
    const ctrlX = baseX + (topX - baseX) * 0.22;
    const ctrlY = o.py - sh * 0.55;
    /* trunk */
    ctx.strokeStyle = pal.trunk;
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(3, h * (stems === 1 ? 0.064 : 0.042));
    ctx.beginPath();
    ctx.moveTo(baseX, o.py);
    ctx.quadraticCurveTo(ctrlX, ctrlY, topX, topY);
    ctx.stroke();
    /* shaded edge + leaf-scar rings */
    ctx.strokeStyle = rgba(pal.trunkDark, 0.72);
    ctx.lineWidth = Math.max(1.2, h * 0.02);
    const rings = o.quality === 0 ? 3 : 5;
    for (let k = 1; k <= rings; k++) {
      const tt = k / (rings + 1);
      const pt = quadPoint({ x: baseX, y: o.py }, { x: ctrlX, y: ctrlY }, { x: topX, y: topY }, tt);
      const wr = h * (stems === 1 ? 0.034 : 0.022) * (1 - tt * 0.28);
      ctx.beginPath();
      ctx.moveTo(pt.x - wr, pt.y);
      ctx.quadraticCurveTo(pt.x, pt.y + 2.2, pt.x + wr, pt.y);
      ctx.stroke();
    }
    ellipse(ctx, topX, topY + 2, spread * 0.09, spread * 0.07, pal.trunkDark);

    /* fronds */
    const fronds = st === 3 ? 6 : st === 4 ? 8 : 10;
    const fs = stems === 1 ? 1 : 0.66;
    for (let i = 0; i < fronds; i++) {
      const a = -Math.PI * 1.12 + (i / (fronds - 1)) * Math.PI * 1.24;
      const len = spread * (full ? 0.84 : 0.74) * fs * (0.86 + (i % 2) * 0.16);
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const p0 = { x: topX, y: topY };
      const c1 = { x: topX + dx * len * 0.55, y: topY + dy * len * 0.7 - len * 0.22 };
      const p1 = { x: topX + dx * len, y: topY + dy * len * 0.62 + len * 0.28 };
      /* shaft */
      ctx.strokeStyle = i % 2 === 0 ? pal.leaf : t.dark;
      ctx.lineWidth = Math.max(2, len * 0.055);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.quadraticCurveTo(c1.x, c1.y, p1.x, p1.y);
      ctx.stroke();
      /* leaflets */
      const pairs = o.quality === 0 ? 5 : o.quality === 1 ? 7 : 9;
      for (let k = 2; k <= pairs; k++) {
        const tt = k / (pairs + 1);
        const pt = quadPoint(p0, c1, p1, tt);
        const tan = quadTangent(p0, c1, p1, tt);
        const ta = Math.atan2(tan.y, tan.x);
        const ll = len * 0.27 * (1 - tt * 0.3);
        const lw = Math.max(1.2, len * 0.045);
        leaf(ctx, pt.x, pt.y, ta + 1.02, ll, lw, i % 2 === 0 ? pal.leafAlt : t.soft);
        leaf(ctx, pt.x, pt.y, ta - 1.02, ll, lw, i % 2 === 0 ? mix(pal.leafAlt, pal.leaf, 0.4) : pal.leafAlt);
      }
      const endTan = quadTangent(p0, c1, p1, 1);
      leaf(ctx, p1.x, p1.y, Math.atan2(endTan.y, endTan.x), len * 0.2, Math.max(1.2, len * 0.04), pal.leafAlt);
    }

    /* coconuts / dates */
    if (st >= 4 && pal.fruit) {
      const count = full ? 4 : 2;
      for (let k = 0; k < count; k++) {
        const fx = topX + (k - (count - 1) / 2) * spread * 0.085 * fs + (rnd() - 0.5) * 2;
        const fy = topY + spread * (0.11 + (k % 2) * 0.035) * fs;
        ellipse(ctx, fx, fy, Math.max(2.2, spread * 0.065) * fs, Math.max(2.8, spread * 0.085) * fs, pal.fruit);
        ellipse(ctx, fx - 1, fy - 1.5, Math.max(0.9, spread * 0.022), Math.max(0.9, spread * 0.026), rgba("#ffffff", 0.3));
      }
    }
  }
}

function drawBanana(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const papaya = sp.id === "papaya";
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 59);
  const stemH = h * (papaya ? 0.78 : 0.62);
  const tw = Math.max(4, h * (papaya ? 0.055 : 0.105));

  /* soft stem */
  ctx.beginPath();
  ctx.moveTo(o.px - tw * 0.8, o.py);
  ctx.quadraticCurveTo(o.px - tw * 0.46, o.py - stemH * 0.5, o.px - tw * 0.34, o.py - stemH);
  ctx.lineTo(o.px + tw * 0.34, o.py - stemH);
  ctx.quadraticCurveTo(o.px + tw * 0.46, o.py - stemH * 0.5, o.px + tw * 0.8, o.py);
  ctx.closePath();
  ctx.fillStyle = pal.trunk;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(o.px + tw * 0.05, o.py);
  ctx.quadraticCurveTo(o.px + tw * 0.1, o.py - stemH * 0.5, o.px + tw * 0.16, o.py - stemH);
  ctx.lineTo(o.px + tw * 0.34, o.py - stemH);
  ctx.quadraticCurveTo(o.px + tw * 0.46, o.py - stemH * 0.5, o.px + tw * 0.8, o.py);
  ctx.closePath();
  ctx.fillStyle = rgba(pal.trunkDark, 0.65);
  ctx.fill();
  ctx.strokeStyle = rgba(shade(pal.trunk, 0.32), 0.5);
  ctx.lineWidth = Math.max(1, tw * 0.15);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(o.px - tw * 0.2, o.py - stemH * 0.1);
  ctx.quadraticCurveTo(o.px - tw * 0.12, o.py - stemH * 0.6, o.px - tw * 0.08, o.py - stemH * 0.94);
  ctx.stroke();

  const topY = o.py - stemH;
  if (papaya) {
    /* crown of palmate, lobed leaves */
    const leafCount = st === 3 ? 5 : st === 4 ? 7 : 9;
    for (let i = 0; i < leafCount; i++) {
      const a = -Math.PI * 1.05 + (i / (leafCount - 1)) * Math.PI * 1.1;
      const len = spread * (full ? 0.6 : 0.52) * (0.85 + (i % 2) * 0.2);
      const dir = { x: Math.cos(a), y: Math.sin(a) * 0.55 + 0.16 };
      const ex = o.px + dir.x * len;
      const ey = topY + dir.y * len;
      const mid = { x: o.px + dir.x * len * 0.56, y: topY + dir.y * len * 0.42 };
      const da = Math.atan2(dir.y, dir.x);
      /* petiole */
      ctx.strokeStyle = pal.leaf;
      ctx.lineWidth = Math.max(1.8, len * 0.075);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(o.px, topY);
      ctx.quadraticCurveTo(mid.x, mid.y - len * 0.12, ex, ey);
      ctx.stroke();
      /* three main lobes */
      const col = i % 2 === 0 ? pal.leaf : pal.leafAlt;
      leaf(ctx, mid.x, mid.y, da, len * 0.56, len * 0.22, col);
      leaf(ctx, mid.x, mid.y, da + 0.68, len * 0.42, len * 0.17, i % 2 === 0 ? pal.leafAlt : pal.leaf);
      leaf(ctx, mid.x, mid.y, da - 0.68, len * 0.42, len * 0.17, i % 2 === 0 ? pal.leafAlt : pal.leaf);
      leaf(ctx, ex, ey, da, len * 0.22, len * 0.1, col);
    }
    /* hanging fruit */
    if (st >= 4 && pal.fruit) {
      const n = full ? 6 : 3;
      for (let k = 0; k < n; k++) {
        const fx = o.px + ((k % 3) - 1) * spread * 0.13;
        const fy = topY + spread * (0.22 + Math.floor(k / 3) * 0.22) + (rnd() - 0.5) * 3;
        ellipse(ctx, fx, fy, Math.max(3, spread * 0.085), Math.max(4, spread * 0.115), pal.fruit);
        ellipse(ctx, fx - 1.2, fy - 1.6, Math.max(1, spread * 0.03), Math.max(1.2, spread * 0.045), rgba("#ffffff", 0.35));
      }
    }
    if (full) {
      scatterBlossoms(ctx, o.px, topY - 2, spread * 0.22, spread * 0.12, 5, Math.max(2, spread * 0.055), [pal.accent, mix(pal.accent, "#fff4d0", 0.4)], rnd, o.quality, "#f5e6a8");
    }
    return;
  }

  /* banana: big paddle leaves fanning from the crown */
  const allAngles = [-1.75, -1.39, -2.05, -1.09, -2.45, -0.69, -2.85, -0.29, -1.57];
  const leafCount = st === 3 ? 5 : st === 4 ? 7 : 8;
  for (let i = 0; i < leafCount; i++) {
    const a = allAngles[i % allAngles.length];
    const len = spread * (full ? 0.7 : 0.6) * (i >= 5 ? 0.86 : 1);
    const wid = len * 0.28;
    const col = i % 3 === 0 ? pal.leaf : i % 3 === 1 ? pal.leafAlt : mix(pal.leaf, pal.leafAlt, 0.55);
    /* petiole from the crown */
    const bx = o.px + Math.cos(a) * len * 0.16;
    const by = topY + Math.sin(a) * len * 0.12;
    ctx.strokeStyle = pal.trunkDark;
    ctx.lineWidth = Math.max(2, len * 0.1);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(o.px, topY + 2);
    ctx.lineTo(bx, by);
    ctx.stroke();
    bigLeaf(ctx, bx, by, a, len * 0.9, wid, col, pal.leaf, o.quality >= 1);
    if (o.quality >= 2) {
      /* wind tears */
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      ctx.strokeStyle = rgba(pal.trunkDark, 0.35);
      ctx.lineWidth = 1;
      for (let k = 1; k <= 3; k++) {
        const f = 0.32 + k * 0.16;
        const px0 = bx + dx * len * 0.9 * f;
        const py0 = by + dy * len * 0.9 * f;
        ctx.beginPath();
        ctx.moveTo(px0, py0);
        ctx.lineTo(px0 + Math.cos(a + 1.5) * wid * 0.5, py0 + Math.sin(a + 1.5) * wid * 0.5);
        ctx.stroke();
      }
    }
  }
  /* central bud */
  ellipse(ctx, o.px, topY - 2, Math.max(2, spread * 0.06), Math.max(5, spread * 0.14), pal.leafAlt);
  /* hanging bunch of bananas */
  if (st >= 4 && pal.fruit) {
    const count = full ? 5 : 2;
    for (let k = 0; k < count; k++) {
      const fx = o.px + (k - (count - 1) / 2) * spread * 0.075 + 2;
      const fy = topY + spread * (0.2 + (k % 2) * 0.05);
      ellipse(ctx, fx, fy, Math.max(2.4, spread * 0.06), Math.max(5, spread * 0.13), pal.fruit, 0.28);
      ellipse(ctx, fx + 1.5, fy + 1, Math.max(2, spread * 0.05), Math.max(4.4, spread * 0.12), shade(pal.fruit, -0.22), 0.28);
      ellipse(ctx, fx - 1.4, fy - 2, Math.max(0.8, spread * 0.02), Math.max(2, spread * 0.05), rgba("#ffffff", 0.22), 0.28);
    }
    ellipse(ctx, o.px + 2, topY + spread * 0.11, Math.max(2, spread * 0.045), Math.max(3, spread * 0.075), pal.trunkDark);
  }
}


/* ------------------------------- flowers ---------------------------------- */

function stemLine(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  bend: number,
  width: number,
  color: string,
) {
  const cx = (x0 + x1) / 2 + bend;
  const cy = (y0 + y1) / 2;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(cx, cy, x1, y1);
  ctx.stroke();
}

function drawDiscFlower(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const bloom = st >= 4;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 61);
  const lean = spread * 0.1;
  const topX = o.px + lean;
  const topY = o.py - h * 0.9;
  const leafN = st === 3 ? 3 : st === 4 ? 4 : 5;
  for (let i = 0; i < leafN; i++) {
    const f = 0.16 + i * (0.42 / leafN);
    const side = i % 2 === 0 ? -1 : 1;
    const ly = o.py - h * 0.9 * f;
    const lx = o.px + lean * f * 0.6;
    const ll = spread * (0.44 + 0.1 * (i % 2));
    bigLeaf(
      ctx,
      lx,
      ly,
      side > 0 ? -0.35 : Math.PI + 0.35,
      ll,
      ll * 0.36,
      i % 2 === 0 ? pal.leaf : pal.leafAlt,
      pal.trunkDark,
      o.quality >= 1,
    );
  }
  stemLine(ctx, o.px, o.py, topX, topY, -lean * 0.4, Math.max(2.4, h * 0.05), pal.trunk);
  const headR = spread * (full ? 0.46 : 0.34);
  if (bloom) {
    const petals = full ? 16 : 10;
    for (let layer = 1; layer >= 0; layer--) {
      const lf = layer === 1 ? 1.08 : 0.94;
      for (let i = 0; i < petals; i++) {
        const a = (i / petals) * TAU + layer * 0.2;
        ellipse(
          ctx,
          topX + Math.cos(a) * headR * 0.72 * lf,
          topY + Math.sin(a) * headR * 0.68 * lf,
          headR * 0.44 * lf,
          headR * 0.19 * lf,
          layer === 1 ? shade(pal.accent, -0.1) : pal.accent,
          a,
        );
      }
    }
    const centerCol = pal.fruit ?? pal.trunkDark;
    ellipse(ctx, topX, topY, headR * 0.48, headR * 0.44, shade(centerCol, 0.04));
    ellipse(ctx, topX - headR * 0.08, topY - headR * 0.08, headR * 0.34, headR * 0.3, centerCol);
    if (o.quality >= 1) {
      const dots = o.quality === 2 ? 18 : 9;
      for (let k = 0; k < dots; k++) {
        const a = rnd() * TAU;
        const rr = Math.sqrt(rnd()) * headR * 0.34;
        ellipse(
          ctx,
          topX + Math.cos(a) * rr,
          topY + Math.sin(a) * rr * 0.9,
          Math.max(0.9, headR * 0.035),
          Math.max(0.9, headR * 0.035),
          rgba("#ffe9a8", 0.42),
        );
      }
    }
  } else {
    ellipse(ctx, topX, topY, headR * 0.36, headR * 0.42, pal.leafAlt);
    ellipse(ctx, topX - headR * 0.1, topY - headR * 0.12, headR * 0.18, headR * 0.2, mix(pal.leafAlt, "#ffffff", 0.2));
    leaf(ctx, topX, topY + headR * 0.34, -0.7, headR * 0.5, headR * 0.16, pal.leaf);
    leaf(ctx, topX, topY + headR * 0.34, Math.PI + 0.7, headR * 0.5, headR * 0.16, pal.leaf);
  }
}

function drawRose(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const bloom = st >= 4;
  const stemsN = st === 3 ? 2 : st === 4 ? 3 : 4;
  const heads: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < stemsN; i++) {
    const f = (i / (stemsN - 1) - 0.5) * 2;
    const baseX = o.px + f * spread * 0.08;
    const tx = o.px + f * spread * 0.5;
    const ty = o.py - h * (0.68 + 0.24 * (1 - Math.abs(f)) + (i % 2) * 0.05);
    const bend = -f * spread * 0.14;
    stemLine(ctx, baseX, o.py, tx, ty, bend, Math.max(2, h * 0.045), pal.trunk);
    const pairs = st === 3 ? 2 : 3;
    for (let p = 0; p < pairs; p++) {
      const ff = 0.24 + p * 0.24;
      const lx = baseX + (tx - baseX) * ff + bend * 0.5 * Math.sin(ff * Math.PI);
      const ly = o.py - h * 0.8 * ff;
      const side = p % 2 === 0 ? -1 : 1;
      const ll = spread * 0.32;
      leaf(ctx, lx, ly, side > 0 ? -0.5 : Math.PI + 0.5, ll, ll * 0.38, pal.leaf);
      leaf(ctx, lx, ly, side > 0 ? -0.9 : Math.PI + 0.9, ll * 0.82, ll * 0.32, pal.leafAlt);
    }
    heads.push({ x: tx, y: ty });
  }
  for (let i = 0; i < heads.length; i++) {
    const { x, y } = heads[i];
    const r = spread * (full ? 0.26 : 0.2) * (i === 0 ? 1 : 0.86);
    if (bloom && (st === 5 || i === 0)) {
      leaf(ctx, x, y + r * 0.3, -0.5, r * 0.8, r * 0.3, pal.leaf);
      leaf(ctx, x, y + r * 0.3, Math.PI + 0.5, r * 0.8, r * 0.3, pal.leaf);
      ellipse(ctx, x, y, r, r * 0.9, pal.fruit ?? pal.accent);
      ellipse(ctx, x - r * 0.12, y - r * 0.12, r * 0.82, r * 0.74, pal.accent);
      ellipse(ctx, x - r * 0.2, y - r * 0.24, r * 0.5, r * 0.44, shade(pal.accent, 0.22));
      /* spiral of petals */
      ctx.strokeStyle = rgba(shade(pal.accent, -0.28), 0.55);
      ctx.lineWidth = Math.max(1, r * 0.1);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(x, y, r * 0.42, 0.4, 3.7);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x - r * 0.06, y - r * 0.06, r * 0.2, 1.2, 4.9);
      ctx.stroke();
      ellipse(ctx, x - r * 0.36, y - r * 0.4, r * 0.16, r * 0.1, rgba("#ffffff", 0.3), -0.6);
    } else {
      ellipse(ctx, x, y, r * 0.5, r * 0.66, pal.leafAlt);
      ellipse(ctx, x - r * 0.12, y - r * 0.18, r * 0.24, r * 0.34, mix(pal.leafAlt, "#ffffff", 0.2));
      leaf(ctx, x, y + r * 0.3, -0.6, r * 0.7, r * 0.26, pal.leaf);
      leaf(ctx, x, y + r * 0.3, Math.PI + 0.6, r * 0.7, r * 0.26, pal.leaf);
    }
  }
}

function drawTulip(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const bloom = st >= 4;
  const ll = h * 0.7;
  bigLeaf(ctx, o.px, o.py, -Math.PI / 2 - 0.42, ll, Math.max(3, spread * 0.2), pal.leaf, pal.trunkDark, o.quality >= 1);
  bigLeaf(ctx, o.px, o.py, -Math.PI / 2 + 0.46, ll * 0.86, Math.max(3, spread * 0.19), pal.leafAlt, pal.trunkDark, o.quality >= 1);
  const topX = o.px + spread * 0.06;
  const topY = o.py - h * 0.9;
  stemLine(ctx, o.px, o.py, topX, topY, spread * 0.05, Math.max(2, h * 0.055), pal.trunk);
  const r = spread * (full ? 0.3 : 0.24);
  if (bloom) {
    const baseY = topY + r * 0.3;
    /* back petal */
    ctx.fillStyle = shade(pal.accent, -0.12);
    ctx.beginPath();
    ctx.moveTo(topX - r * 0.55, baseY - r * 0.2);
    ctx.quadraticCurveTo(topX - r * 0.9, topY - r * 1.5, topX, topY - r * 2.05);
    ctx.quadraticCurveTo(topX + r * 0.9, topY - r * 1.5, topX + r * 0.55, baseY - r * 0.2);
    ctx.closePath();
    ctx.fill();
    /* side petals */
    ellipse(ctx, topX - r * 0.5, topY - r * 0.72, r * 0.42, r * 0.86, pal.accent, 0.22);
    ellipse(ctx, topX + r * 0.5, topY - r * 0.72, r * 0.42, r * 0.86, shade(pal.accent, -0.08), -0.22);
    /* front petal */
    ctx.fillStyle = pal.accent;
    ctx.beginPath();
    ctx.moveTo(topX - r * 0.42, baseY - r * 0.22);
    ctx.quadraticCurveTo(topX - r * 0.56, topY - r * 1.2, topX, topY - r * 1.65);
    ctx.quadraticCurveTo(topX + r * 0.56, topY - r * 1.2, topX + r * 0.42, baseY - r * 0.22);
    ctx.quadraticCurveTo(topX, baseY + r * 0.2, topX - r * 0.42, baseY - r * 0.22);
    ctx.closePath();
    ctx.fill();
    ellipse(ctx, topX - r * 0.18, topY - r * 1.18, r * 0.14, r * 0.42, rgba("#ffffff", 0.28), 0.12);
    if (full) ellipse(ctx, topX + r * 0.18, topY - r * 0.9, r * 0.1, r * 0.3, rgba("#ffffff", 0.16), -0.2);
  } else {
    ellipse(ctx, topX, topY - r * 0.45, r * 0.44, r * 0.78, pal.leafAlt);
    ellipse(ctx, topX - r * 0.14, topY - r * 0.6, r * 0.18, r * 0.36, mix(pal.leafAlt, "#ffffff", 0.24));
    leaf(ctx, topX, topY + r * 0.2, -0.6, r * 0.6, r * 0.22, pal.leaf);
    leaf(ctx, topX, topY + r * 0.2, Math.PI + 0.6, r * 0.6, r * 0.22, pal.leaf);
  }
}

function drawPomFlower(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const bloom = st >= 4;
  const stems = st === 3 ? 1 : st === 4 ? 2 : sp.id === "dahlia" ? 2 : 3;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 71);
  for (let i = 0; i < stems; i++) {
    const off = stems === 1 ? 0 : (i - (stems - 1) / 2) * spread * 0.42;
    const baseX = o.px + off * 0.3;
    const tx = o.px + off + (rnd() - 0.5) * 3;
    const ty = o.py - h * (stems === 1 ? 0.9 : 0.66 + (i === 1 ? 0.2 : 0.02));
    stemLine(ctx, baseX, o.py, tx, ty, off * 0.25, Math.max(2, h * 0.05), pal.trunk);
    const pairs = sp.id === "marigold" ? 3 : 2;
    for (let p = 0; p < pairs; p++) {
      const ff = 0.22 + p * 0.26;
      const lx = baseX + (tx - baseX) * ff;
      const ly = o.py - h * 0.82 * ff;
      const side = p % 2 === 0 ? -1 : 1;
      const ll = spread * 0.36;
      /* pinnate-looking leaves: two leaflets per node */
      leaf(ctx, lx, ly, side > 0 ? -0.4 : Math.PI + 0.4, ll, ll * 0.3, side > 0 ? pal.leaf : pal.leafAlt);
      leaf(ctx, lx, ly, side > 0 ? -0.95 : Math.PI + 0.95, ll * 0.8, ll * 0.24, side > 0 ? pal.leafAlt : pal.leaf);
    }
    const r = spread * (full ? 0.32 : 0.25) * (sp.id === "dahlia" ? 1.12 : 1);
    if (bloom) {
      const outer = sp.id === "dahlia" ? 10 : sp.id === "chrysanthemum" ? 16 : 12;
      const layers = o.quality === 0 ? 2 : 3;
      for (let layer = layers - 1; layer >= 0; layer--) {
        const lf = 1 - layer * 0.24;
        const pr = outer + layer * 4;
        const col = layer === 0 ? pal.accent : layer === 1 ? shade(pal.accent, 0.2) : shade(pal.accent, -0.14);
        for (let p = 0; p < pr; p++) {
          const a = (p / pr) * TAU + layer * 0.3;
          ellipse(
            ctx,
            tx + Math.cos(a) * r * 0.62 * lf,
            ty + Math.sin(a) * r * 0.56 * lf,
            r * 0.36 * lf,
            r * 0.2 * lf,
            col,
            a,
          );
        }
      }
      ellipse(
        ctx,
        tx,
        ty,
        r * 0.36,
        r * 0.34,
        sp.id === "dahlia" ? pal.fruit ?? shade(pal.accent, -0.3) : shade(pal.accent, 0.16),
      );
      ellipse(ctx, tx - r * 0.08, ty - r * 0.1, r * 0.2, r * 0.18, rgba("#ffffff", 0.26));
      if (o.quality >= 2) {
        for (let k = 0; k < 8; k++) {
          const a = rnd() * TAU;
          const rr = Math.sqrt(rnd()) * r * 0.36;
          ellipse(ctx, tx + Math.cos(a) * rr, ty + Math.sin(a) * rr, r * 0.055, r * 0.05, "rgba(122,58,18,0.3)");
        }
      }
    } else {
      ellipse(ctx, tx, ty, r * 0.44, r * 0.52, pal.leafAlt);
      ellipse(ctx, tx - r * 0.12, ty - r * 0.14, r * 0.2, r * 0.24, mix(pal.leafAlt, "#ffffff", 0.22));
      leaf(ctx, tx, ty + r * 0.3, -0.7, r * 0.6, r * 0.22, pal.leaf);
      leaf(ctx, tx, ty + r * 0.3, Math.PI + 0.7, r * 0.6, r * 0.22, pal.leaf);
    }
  }
}

function drawSpikeFlower(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const bloom = st >= 4;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 73);

  if (sp.id === "lavender") {
    const stems = st === 3 ? 4 : st === 4 ? 6 : 8;
    for (let i = 0; i < stems; i++) {
      const f = (i / (stems - 1) - 0.5) * 2;
      const baseX = o.px + f * spread * 0.18;
      const topX = o.px + f * spread * 0.6 + (rnd() - 0.5) * 3;
      const topY = o.py - h * (0.68 + 0.3 * (1 - Math.abs(f) * 0.72));
      stemLine(ctx, baseX, o.py, topX, topY, f * spread * 0.08, Math.max(1.3, h * 0.03), pal.leaf);
      if (i < 4) {
        leaf(ctx, baseX, o.py - 1, -Math.PI / 2 + f * 0.9, h * 0.4, Math.max(1.4, spread * 0.045), i % 2 === 0 ? pal.leafAlt : pal.leaf);
      }
      if (bloom) {
        const beads = full ? 7 : 4;
        for (let b = 0; b < beads; b++) {
          const tt = (b + 0.4) / beads;
          const bx = topX - (topX - baseX) * (1 - tt) * 0.32;
          const by = topY + (1 - tt) * h * 0.2;
          const br = Math.max(1.6, spread * (full ? 0.075 : 0.06));
          ellipse(ctx, bx - (b % 2 === 0 ? br * 0.7 : 0), by, br, br * 0.9, b % 3 === 0 ? pal.leafAlt : pal.accent);
          ellipse(ctx, bx + (b % 2 === 0 ? br * 0.7 : 0), by - br * 0.2, br * 0.9, br * 0.85, b % 3 === 0 ? pal.accent : shade(pal.accent, 0.2));
          if (o.quality >= 1 && b % 2 === 0) {
            ellipse(ctx, bx - br * 0.2, by - br * 0.35, br * 0.3, br * 0.26, rgba("#ffffff", 0.35));
          }
        }
      }
    }
    return;
  }

  if (sp.id === "bluebell") {
    const stems = st === 3 ? 2 : st === 4 ? 3 : 4;
    bigLeaf(ctx, o.px, o.py, -Math.PI / 2 - 0.35, h * 0.5, Math.max(2.4, spread * 0.1), pal.leaf, pal.trunkDark, o.quality >= 1);
    bigLeaf(ctx, o.px, o.py, -Math.PI / 2 + 0.5, h * 0.42, Math.max(2.4, spread * 0.1), pal.leafAlt, pal.trunkDark, o.quality >= 1);
    for (let i = 0; i < stems; i++) {
      const f = (i / (stems - 1) - 0.5) * 2;
      const baseX = o.px + f * spread * 0.12;
      const topX = o.px + f * spread * 0.55;
      const topY = o.py - h * (0.64 + 0.26 * (1 - Math.abs(f) * 0.6));
      const c1x = baseX + f * spread * 0.05;
      const c1y = o.py - h * 0.55;
      ctx.strokeStyle = pal.trunk;
      ctx.lineWidth = Math.max(1.6, h * 0.035);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(baseX, o.py);
      ctx.quadraticCurveTo(c1x, c1y, topX, topY);
      ctx.stroke();
      if (bloom) {
        const bells = full ? 5 : 3;
        for (let b = 0; b < bells; b++) {
          const tt = 0.6 + (b / bells) * 0.38;
          const pt = quadPoint({ x: baseX, y: o.py }, { x: c1x, y: c1y }, { x: topX, y: topY }, tt);
          const br = Math.max(2.6, spread * (full ? 0.1 : 0.085));
          const bx = pt.x + br * 0.9;
          const by = pt.y + br * 0.7;
          ctx.strokeStyle = pal.leaf;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(pt.x, pt.y);
          ctx.lineTo(bx, by);
          ctx.stroke();
          /* nodding bell */
          ctx.fillStyle = b % 2 === 0 ? pal.accent : shade(pal.accent, 0.16);
          ctx.beginPath();
          ctx.moveTo(bx - br, by);
          ctx.quadraticCurveTo(bx - br * 1.15, by + br * 1.5, bx - br * 0.28, by + br * 1.72);
          ctx.lineTo(bx, by + br * 1.15);
          ctx.lineTo(bx + br * 0.28, by + br * 1.72);
          ctx.quadraticCurveTo(bx + br * 1.15, by + br * 1.5, bx + br, by);
          ctx.closePath();
          ctx.fill();
          ellipse(ctx, bx - br * 0.25, by + br * 0.55, br * 0.28, br * 0.5, rgba("#ffffff", 0.26));
        }
      }
    }
    return;
  }

  if (sp.id === "gladiolus") {
    for (const side of [-1, 1]) {
      bigLeaf(ctx, o.px, o.py, -Math.PI / 2 + side * 0.32, h * 0.7, Math.max(3, spread * 0.13), side < 0 ? pal.leaf : pal.leafAlt, pal.trunkDark, o.quality >= 1);
    }
    const stems = st === 3 ? 1 : 2;
    for (let i = 0; i < stems; i++) {
      const f = stems === 1 ? 0 : i === 0 ? -1 : 1;
      const tx = o.px + f * spread * 0.26;
      const ty = o.py - h * 0.94;
      stemLine(ctx, o.px + f * spread * 0.08, o.py, tx, ty, f * spread * 0.1, Math.max(2.2, h * 0.05), pal.trunk);
      if (bloom) {
        const florets = full ? 6 : 3;
        for (let b = 0; b < florets; b++) {
          const tt = b / florets;
          const fy = ty + h * 0.12 + tt * h * (full ? 0.5 : 0.28);
          const fx = tx + (b % 2 === 0 ? -1 : 1) * spread * (0.05 + tt * 0.1);
          const fr = spread * (full ? 0.16 : 0.13) * (1 - tt * 0.25);
          ellipse(ctx, fx - fr * 0.42, fy, fr * 0.78, fr * 0.52, pal.accent, -0.4);
          ellipse(ctx, fx + fr * 0.42, fy, fr * 0.78, fr * 0.52, shade(pal.accent, -0.08), 0.4);
          ellipse(ctx, fx, fy + fr * 0.2, fr * 0.56, fr * 0.64, shade(pal.accent, 0.14));
          if (o.quality >= 1) ellipse(ctx, fx - fr * 0.12, fy - fr * 0.12, fr * 0.18, fr * 0.2, rgba("#ffffff", 0.3));
        }
      }
    }
    return;
  }

  /* orchid */
  for (const side of [-1, 1]) {
    bigLeaf(ctx, o.px, o.py, -Math.PI / 2 + side * 0.75, h * 0.42, Math.max(4, spread * 0.24), side < 0 ? pal.leaf : pal.leafAlt, pal.trunkDark, o.quality >= 1);
  }
  const stems = st === 3 ? 1 : 2;
  for (let i = 0; i < stems; i++) {
    const f = stems === 1 ? 0 : i === 0 ? -1 : 1;
    const topX = o.px + f * spread * 0.38;
    const topY = o.py - h * (0.72 + (i === 0 ? 0.2 : 0));
    const c1x = o.px + f * spread * 0.05;
    const c1y = o.py - h * 0.8;
    ctx.strokeStyle = pal.trunk;
    ctx.lineWidth = Math.max(1.8, h * 0.035);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(o.px, o.py);
    ctx.quadraticCurveTo(c1x, c1y, topX, topY);
    ctx.stroke();
    if (bloom) {
      const flowers = full ? 5 : 3;
      for (let b = 0; b < flowers; b++) {
        const tt = 0.55 + (b / flowers) * 0.45;
        const pt = quadPoint({ x: o.px, y: o.py }, { x: c1x, y: c1y }, { x: topX, y: topY }, tt);
        const fx = pt.x + (b % 2 === 0 ? 1 : -1) * spread * 0.13;
        const fy = pt.y + spread * 0.06;
        const fr = spread * (full ? 0.18 : 0.15);
        flowerHead(ctx, fx, fy, fr, 5, b % 2 === 0 ? pal.accent : shade(pal.accent, 0.1), pal.fruit ?? pal.accent, {
          rotation: b,
          petalWidth: 0.36,
          centerScale: 0.26,
        });
        ellipse(ctx, fx, fy + fr * 0.08, fr * 0.2, fr * 0.26, shade(pal.accent, 0.3));
      }
    }
  }
}

function drawStarFlower(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const bloom = st >= 4;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 79);
  const daisy = sp.id === "daisy";
  const poppy = sp.id === "poppy";
  const stems = st === 3 ? (poppy ? 1 : 2) : st === 4 ? 3 : poppy ? 3 : 4;
  if (o.quality >= 1) {
    for (const side of [-1, 1]) {
      bigLeaf(ctx, o.px, o.py, -Math.PI / 2 + side * 0.8, h * 0.4, Math.max(2, spread * 0.09), side < 0 ? pal.leaf : pal.leafAlt, pal.trunkDark, false);
    }
  }
  for (let i = 0; i < stems; i++) {
    const f = (i / (stems - 1) - 0.5) * 2;
    const baseX = o.px + f * spread * 0.06;
    const tx = o.px + f * spread * 0.48 + (rnd() - 0.5) * 3;
    const ty = o.py - h * (0.64 + 0.32 * (1 - Math.abs(f) * 0.55));
    stemLine(ctx, baseX, o.py, tx, ty, f * spread * 0.14, Math.max(1.6, h * (poppy ? 0.06 : 0.04)), pal.trunk);
    for (let p = 0; p < 2; p++) {
      const ff = 0.25 + p * 0.3;
      const lx = baseX + (tx - baseX) * ff;
      const ly = o.py - h * 0.8 * ff;
      const side = p % 2 === 0 ? -1 : 1;
      const ll = spread * 0.3;
      leaf(ctx, lx, ly, side > 0 ? -0.5 : Math.PI + 0.5, ll, ll * 0.3, side > 0 ? pal.leaf : pal.leafAlt);
    }
    if (bloom) {
      const r = spread * (full ? 0.3 : 0.24);
      if (poppy) {
        for (let p = 0; p < 5; p++) {
          const a = (p / 5) * TAU + 0.3;
          ellipse(
            ctx,
            tx + Math.cos(a) * r * 0.42,
            ty + Math.sin(a) * r * 0.38,
            r * 0.62,
            r * 0.46,
            p % 2 === 0 ? pal.accent : shade(pal.accent, 0.1),
            a,
          );
        }
        ellipse(ctx, tx, ty, r * 0.3, r * 0.28, pal.fruit ?? "#2e211c");
        ellipse(ctx, tx - r * 0.08, ty - r * 0.08, r * 0.12, r * 0.1, rgba("#ffffff", 0.2));
        if (o.quality >= 1) {
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * TAU;
            ellipse(ctx, tx + Math.cos(a) * r * 0.16, ty + Math.sin(a) * r * 0.16, Math.max(1, r * 0.05), Math.max(1, r * 0.05), shade(pal.fruit ?? "#3a2a22", 0.3));
          }
        }
      } else if (daisy) {
        flowerHead(ctx, tx, ty, r, 14, pal.accent, pal.fruit ?? pal.accent, {
          petalWidth: 0.3,
          centerScale: 0.34,
          rotation: i,
        });
        if (o.quality >= 1) {
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * TAU + 0.4;
            ellipse(ctx, tx + Math.cos(a) * r * 0.14, ty + Math.sin(a) * r * 0.14, Math.max(1, r * 0.045), Math.max(1, r * 0.045), rgba("#e2a92e", 0.7));
          }
        }
      } else {
        /* periwinkle */
        flowerHead(ctx, tx, ty, r, 5, pal.accent, shade(pal.accent, 0.28), {
          petalWidth: 0.56,
          centerScale: 0.3,
          rotation: i * 0.7,
        });
        ellipse(ctx, tx, ty, r * 0.16, r * 0.15, pal.fruit ?? "#f5e27a");
        if (o.quality >= 1) {
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * TAU;
            ellipse(ctx, tx + Math.cos(a) * r * 0.34, ty + Math.sin(a) * r * 0.32, r * 0.06, r * 0.05, rgba("#ffffff", 0.5));
          }
        }
      }
    } else {
      const r = spread * 0.2;
      ellipse(ctx, tx, ty, r * 0.5, r * 0.62, pal.leafAlt);
      ellipse(ctx, tx - r * 0.12, ty - r * 0.16, r * 0.22, r * 0.3, mix(pal.leafAlt, "#ffffff", 0.2));
      leaf(ctx, tx, ty + r * 0.3, -0.6, r * 0.6, r * 0.22, pal.leaf);
      leaf(ctx, tx, ty + r * 0.3, Math.PI + 0.6, r * 0.6, r * 0.22, pal.leaf);
    }
  }
}

function drawTrumpetFlower(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 83);
  const stems = st === 3 ? 2 : st === 4 ? 3 : 4;
  for (let i = 0; i < stems; i++) {
    const f = (i / (stems - 1) - 0.5) * 2;
    branch(
      ctx,
      o.px + f * spread * 0.1,
      o.py,
      o.px + f * spread * 0.42,
      o.py - h * (0.56 + 0.2 * (1 - Math.abs(f) * 0.5)),
      o.px + f * spread * 0.12,
      o.py - h * 0.4,
      Math.max(2.2, h * 0.055),
      i % 2 === 0 ? pal.trunk : pal.trunkDark,
    );
  }
  const spots = [
    { x: o.px, y: o.py - h * 0.62, r: spread * 0.36 },
    { x: o.px - spread * 0.34, y: o.py - h * 0.45, r: spread * 0.28 },
    { x: o.px + spread * 0.34, y: o.py - h * 0.43, r: spread * 0.28 },
  ];
  for (let i = 0; i < spots.length; i++) {
    if (st === 3 && i > 1) continue;
    const s = spots[i];
    drawFoliageMass(ctx, s.x, s.y, s.r * 1.12, s.r * 0.8, pal, rnd, o.quality, o.quality === 0 ? 4 : 6);
    if (o.quality >= 1) {
      for (let k = 0; k < 6; k++) {
        const a = -Math.PI * 0.9 + (k / 5) * Math.PI * 0.8;
        const ll = s.r * 0.7;
        leaf(ctx, s.x + Math.cos(a) * s.r * 0.5, s.y + Math.sin(a) * s.r * 0.35, a, ll, ll * 0.4, k % 2 === 0 ? pal.leafAlt : pal.leaf);
      }
    }
  }
  const bloomCount = st === 3 ? 0 : st === 4 ? 1 : 3;
  for (let i = 0; i < bloomCount; i++) {
    const bx = o.px + (i === 0 ? -spread * 0.34 : i === 1 ? spread * 0.36 : spread * 0.02);
    const by = o.py - h * (i === 2 ? 0.78 : 0.66) + (i === 2 ? -spread * 0.05 : 0);
    const r = spread * (full ? 0.33 : 0.27);
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * TAU - 0.3 + i * 0.4;
      ellipse(
        ctx,
        bx + Math.cos(a) * r * 0.5,
        by + Math.sin(a) * r * 0.44,
        r * 0.6,
        r * 0.46,
        p % 2 === 0 ? pal.accent : shade(pal.accent, 0.1),
        a,
      );
    }
    ellipse(ctx, bx, by, r * 0.34, r * 0.3, mix(pal.accent, pal.fruit ?? "#f2c24a", 0.5));
    ellipse(ctx, bx - r * 0.08, by - r * 0.07, r * 0.16, r * 0.14, shade(pal.accent, -0.35));
    /* long stamen */
    ctx.strokeStyle = pal.fruit ?? "#f2c24a";
    ctx.lineWidth = Math.max(1.4, r * 0.11);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx + r * 0.4, by - r * 0.7, bx + r * 0.95, by - r * 0.85);
    ctx.stroke();
    ellipse(ctx, bx + r * 0.95, by - r * 0.85, Math.max(1.4, r * 0.1), Math.max(1.4, r * 0.1), pal.fruit ?? "#f2c24a");
    if (o.quality >= 1) {
      for (let k = 0; k < 4; k++) {
        ellipse(ctx, bx + r * (0.66 + k * 0.07), by - r * (0.66 + k * 0.05), Math.max(1, r * 0.055), Math.max(1, r * 0.055), "#ffe07a");
      }
    }
    if (o.quality >= 2) {
      ctx.strokeStyle = rgba(shade(pal.accent, -0.3), 0.3);
      ctx.lineWidth = 1;
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * TAU - 0.3 + i * 0.4;
        ctx.beginPath();
        ctx.moveTo(bx + Math.cos(a) * r * 0.2, by + Math.sin(a) * r * 0.18);
        ctx.lineTo(bx + Math.cos(a) * r * 0.86, by + Math.sin(a) * r * 0.76);
        ctx.stroke();
      }
    }
  }
  if (st === 3 || (st === 4 && !full)) {
    ellipse(ctx, o.px + spread * 0.2, o.py - h * 0.82, spread * 0.07, spread * 0.14, pal.leafAlt);
    ellipse(ctx, o.px - spread * 0.26, o.py - h * 0.74, spread * 0.06, spread * 0.12, mix(pal.leafAlt, pal.accent, 0.25));
  }
}

function drawLotus(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const bloom = st >= 4;
  const waterL = o.phase === "night" ? "#2d4f86" : o.phase === "sunset" ? "#8a86b8" : o.phase === "sunrise" ? "#b3a6c4" : "#6fb8dc";
  const waterD = o.phase === "night" ? "#182f5c" : "#3f86b8";
  /* its own little pool so the lotus can sit anywhere in the garden */
  ellipse(ctx, o.px, o.py, spread * 0.66, spread * 0.66 * ISO_Y, shade(waterD, -0.08));
  ellipse(ctx, o.px, o.py - 0.6, spread * 0.62, Math.max(2, spread * 0.62 * ISO_Y - 0.6), waterL);
  ctx.strokeStyle = rgba("#ffffff", 0.4);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(o.px - spread * 0.1, o.py - spread * 0.1, spread * 0.4, spread * 0.4 * ISO_Y * 0.8, 0, Math.PI * 1.05, Math.PI * 1.6);
  ctx.stroke();
  /* lily pads */
  const pads = st === 3 ? 2 : st === 4 ? 3 : 4;
  for (let i = 0; i < pads; i++) {
    const a = (i / pads) * TAU + 0.4;
    const dist = spread * (0.22 + (i % 2) * 0.16);
    const px = o.px + Math.cos(a) * dist;
    const py = o.py + Math.sin(a) * dist * ISO_Y - spread * 0.04;
    const pr = spread * (0.17 + (i % 2) * 0.035);
    ellipse(ctx, px, py + 1, pr, pr * ISO_Y * 0.9, shade(pal.leaf, -0.25));
    ellipse(ctx, px, py, pr * 0.96, pr * ISO_Y * 0.82, i % 2 === 0 ? pal.leaf : pal.leafAlt);
    ctx.fillStyle = rgba(waterL, 0.9);
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + Math.cos(a + 0.2) * pr, py + Math.sin(a + 0.2) * pr * ISO_Y * 0.85);
    ctx.lineTo(px + Math.cos(a + 0.5) * pr, py + Math.sin(a + 0.5) * pr * ISO_Y * 0.85);
    ctx.closePath();
    ctx.fill();
    if (o.quality >= 2) {
      ctx.strokeStyle = rgba(pal.leafAlt, 0.4);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px - pr * 0.8, py);
      ctx.lineTo(px + pr * 0.8, py);
      ctx.moveTo(px, py - pr * ISO_Y * 0.7);
      ctx.lineTo(px, py + pr * ISO_Y * 0.7);
      ctx.stroke();
    }
  }
  /* flower stem */
  const topX = o.px + spread * 0.05;
  const topY = o.py - h * (st === 3 ? 0.62 : 0.84);
  stemLine(ctx, o.px - spread * 0.1, o.py - spread * 0.02, topX, topY, spread * 0.08, Math.max(2, h * 0.06), pal.trunk);
  if (bloom) {
    const r = spread * (full ? 0.36 : 0.27);
    const outer = full ? 10 : 7;
    for (let layer = 2; layer >= 0; layer--) {
      const lf = 1 - layer * 0.22;
      const cnt = layer === 0 ? outer : layer === 1 ? Math.max(5, outer - 3) : 5;
      const col = layer === 0 ? pal.accent : layer === 1 ? shade(pal.accent, 0.2) : mix(pal.accent, "#ffffff", 0.42);
      for (let p = 0; p < cnt; p++) {
        const a = (p / cnt) * TAU - Math.PI / 2 + layer * 0.3;
        ctx.save();
        ctx.translate(topX, topY - r * 0.1 * layer);
        ctx.rotate(a);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(r * 0.5 * lf, -r * 0.34 * lf, r * 0.95 * lf, 0);
        ctx.quadraticCurveTo(r * 0.5 * lf, r * 0.34 * lf, 0, 0);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.restore();
      }
    }
    ellipse(ctx, topX, topY - r * 0.08, r * 0.3, r * 0.24, pal.fruit ?? "#f7d35c");
    if (o.quality >= 1) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU;
        ellipse(
          ctx,
          topX + Math.cos(a) * r * 0.16,
          topY - r * 0.08 + Math.sin(a) * r * 0.12,
          Math.max(1, r * 0.045),
          Math.max(1, r * 0.045),
          shade(pal.fruit ?? "#f7d35c", -0.2),
        );
      }
    }
  } else {
    ellipse(ctx, topX, topY, spread * 0.1, spread * 0.24, pal.accent);
    ellipse(ctx, topX - spread * 0.03, topY - spread * 0.04, spread * 0.04, spread * 0.14, shade(pal.accent, 0.24));
    leaf(ctx, topX, topY + spread * 0.12, -Math.PI / 2 - 0.5, spread * 0.26, spread * 0.07, pal.leaf);
    leaf(ctx, topX, topY + spread * 0.12, -Math.PI / 2 + 0.5, spread * 0.26, spread * 0.07, pal.leafAlt);
  }
}


/* --------------------------- small plants & vines ------------------------- */

/** Long, tapered, bending blade — grasses, crops, snake plant, aloe. */
function blade(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  len: number,
  wid: number,
  color: string,
  curve = 0,
  vein?: string,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.42, -wid + curve * len * 0.25, len, curve * len);
  ctx.quadraticCurveTo(len * 0.44, wid + curve * len * 0.5, 0, 0);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  if (vein) {
    ctx.strokeStyle = rgba(vein, 0.45);
    ctx.lineWidth = Math.max(0.7, wid * 0.12);
    ctx.beginPath();
    ctx.moveTo(len * 0.06, 0);
    ctx.quadraticCurveTo(len * 0.5, curve * len * 0.24, len * 0.92, curve * len * 0.9);
    ctx.stroke();
  }
  ctx.restore();
}

/** Small cluster of florets that reads as a hydrangea mophead. */
function mophead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  colors: string[],
  rnd: () => number,
  quality: number,
) {
  ellipse(ctx, x + r * 0.08, y + r * 0.12, r, r * 0.86, rgbshade(colors[0], -0.28));
  const n = quality === 0 ? 9 : quality === 1 ? 14 : 20;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rnd() * 0.6;
    const rr = Math.sqrt(rnd()) * r * 0.8;
    const fx = x + Math.cos(a) * rr;
    const fy = y + Math.sin(a) * rr * 0.84;
    const pr = Math.max(1.6, r * 0.27);
    const col = colors[i % colors.length];
    for (let p = 0; p < 4; p++) {
      const pa = (p / 4) * TAU + i * 0.7;
      ellipse(ctx, fx + Math.cos(pa) * pr * 0.42, fy + Math.sin(pa) * pr * 0.36, pr * 0.56, pr * 0.44, col);
    }
    ellipse(ctx, fx, fy, pr * 0.24, pr * 0.22, rgba("#ffffff", 0.42));
  }
}

function rgbshade(color: string, amt: number): string {
  return shade(color, amt);
}

/* -------- flowering shrubs, garden shrub, wildflower patch ---------------- */

function drawShrubPlant(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const t = tones(pal);
  const full = st === 5;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 89);

  if (sp.id === "decorative") {
    /* wildflower patch — a little drift of mixed blooms at ground level */
    const count = st === 3 ? 4 : st === 4 ? 7 : 11;
    const palette = [pal.accent, "#ffffff", "#f08fb4", "#f6d05a", "#b591ea", "#f27a5e"];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + rnd() * 0.7;
      const rr = Math.sqrt(rnd()) * spread * 0.56;
      const bx = o.px + Math.cos(a) * rr;
      const by = o.py + Math.sin(a) * rr * 0.42;
      const hh = h * (0.5 + rnd() * 0.5);
      const tx = bx + (rnd() - 0.5) * spread * 0.18;
      const ty = by - hh;
      ctx.strokeStyle = i % 2 === 0 ? pal.leaf : pal.trunk;
      ctx.lineWidth = Math.max(1.1, spread * 0.02);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo((bx + tx) / 2, by - hh * 0.5, tx, ty);
      ctx.stroke();
      if (i % 2 === 0 && o.quality >= 1) {
        leaf(ctx, bx + (tx - bx) * 0.35, by - hh * 0.36, -0.4, spread * 0.2, spread * 0.05, pal.leafAlt);
      }
      const fr = Math.max(2.2, spread * (full ? 0.085 : 0.07));
      const col = palette[i % palette.length];
      if (i % 3 === 0) {
        /* tiny daisy-like face */
        flowerHead(ctx, tx, ty, fr * 1.1, 7, col, "#f5c542", { petalWidth: 0.44, centerScale: 0.3, rotation: i });
      } else {
        for (let p = 0; p < 5; p++) {
          const pa = (p / 5) * TAU + i;
          ellipse(ctx, tx + Math.cos(pa) * fr * 0.56, ty + Math.sin(pa) * fr * 0.5, fr * 0.56, fr * 0.42, col, pa);
        }
        ellipse(ctx, tx, ty, fr * 0.26, fr * 0.24, "#f5c542");
      }
    }
    /* a few grass blades at the base */
    for (let i = 0; i < 4; i++) {
      const a = rnd() * Math.PI - Math.PI / 2;
      blade(ctx, o.px + (rnd() - 0.5) * spread * 0.7, o.py, -Math.PI / 2 + a * 0.5, h * (0.3 + rnd() * 0.3), spread * 0.035, i % 2 === 0 ? pal.leaf : pal.leafAlt, a * 0.3);
    }
    return;
  }

  /* woody stems under the foliage */
  const stems = st === 3 ? 2 : st === 4 ? 3 : 4;
  for (let i = 0; i < stems; i++) {
    const f = (i / (stems - 1) - 0.5) * 2;
    branch(
      ctx,
      o.px + f * spread * 0.12,
      o.py,
      o.px + f * spread * 0.34,
      o.py - h * (0.5 + 0.12 * (1 - Math.abs(f))),
      o.px + f * spread * 0.1,
      o.py - h * 0.3,
      Math.max(1.8, h * 0.035),
      pal.trunkDark,
    );
  }

  const cy = o.py - h * 0.48;
  const rx = spread * (st === 3 ? 0.36 : st === 4 ? 0.46 : 0.52);
  const ry = h * (st === 3 ? 0.34 : st === 4 ? 0.4 : 0.42);
  drawFoliageMass(ctx, o.px, cy, rx, ry, pal, rnd, o.quality, st === 3 ? 6 : 9);
  /* secondary mound for a less symmetrical silhouette */
  if (st >= 4) {
    const ox = (rnd() - 0.5) * rx * 0.7;
    drawFoliageMass(ctx, o.px + ox, cy + ry * 0.18, rx * 0.62, ry * 0.68, pal, rnd, o.quality, 6);
  }

  if (sp.id === "shrub") return;

  if (sp.id === "hydrangea") {
    /* big mophead clusters sitting proud of the leaves */
    const heads = st === 3 ? 2 : st === 4 ? 3 : 4;
    const spots = [
      { x: -rx * 0.46, y: cy - ry * 0.32, s: 0.92 },
      { x: rx * 0.44, y: cy - ry * 0.24, s: 0.88 },
      { x: -rx * 0.04, y: cy - ry * 0.68, s: 1 },
      { x: rx * 0.1, y: cy + ry * 0.02, s: 0.86 },
    ];
    const cols = [pal.accent, pal.fruit ?? shade(pal.accent, 0.24), mix(pal.accent, "#cfd6ff", 0.4), shade(pal.accent, 0.16)];
    for (let i = 0; i < heads; i++) {
      const s = spots[i];
      mophead(ctx, o.px + s.x, s.y, spread * (full ? 0.23 : 0.19) * s.s, cols, rnd, o.quality);
    }
    return;
  }

  /* jasmine & bougainvillea: scatters of blossoms over the foliage */
  const accentMix = [pal.accent, pal.fruit ?? shade(pal.accent, 0.2), mix(pal.accent, "#ffffff", 0.3)];
  if (st >= 4) {
    if (sp.id === "bougainvillea") {
      scatterBlossoms(ctx, o.px, cy, rx * 0.86, ry * 0.78, full ? 24 : 12, Math.max(2.6, spread * 0.1), accentMix, rnd, o.quality, pal.fruit);
    } else {
      scatterBlossoms(ctx, o.px, cy, rx * 0.84, ry * 0.78, full ? 22 : 11, Math.max(2.2, spread * 0.085), accentMix, rnd, o.quality, pal.fruit ?? "#f2d27a");
    }
  } else {
    ellipse(ctx, o.px - rx * 0.2, cy - ry * 0.5, spread * 0.06, spread * 0.09, pal.accent);
    ellipse(ctx, o.px + rx * 0.24, cy - ry * 0.35, spread * 0.05, spread * 0.075, pal.fruit ?? pal.accent);
  }
}

/* --------------------- herbs, vegetables & berry bushes -------------------- */

function drawStrawberry(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 93);
  const cy = o.py - h * 0.42;
  drawFoliageMass(ctx, o.px, cy, spread * 0.48, h * 0.4, pal, rnd, o.quality, st === 3 ? 5 : 7);
  /* trifoliate leaf clusters */
  const clusters = st === 3 ? 3 : st === 4 ? 5 : 6;
  for (let i = 0; i < clusters; i++) {
    const a = (i / clusters) * TAU + 0.5;
    const cx = o.px + Math.cos(a) * spread * 0.34;
    const cyy = cy + Math.sin(a) * h * 0.22 - h * 0.06;
    for (let l = -1; l <= 1; l++) {
      leaf(
        ctx,
        cx,
        cyy + 2,
        -Math.PI / 2 + l * 0.72 + (rnd() - 0.5) * 0.2,
        spread * 0.27,
        spread * 0.095,
        l === 0 ? pal.leafAlt : i % 2 === 0 ? pal.leaf : mix(pal.leaf, pal.leafAlt, 0.5),
      );
    }
  }
  /* white blossoms */
  const blooms = st === 3 ? 2 : st === 4 ? 4 : 6;
  if (st >= 3) {
    for (let i = 0; i < blooms; i++) {
      const a = rnd() * TAU;
      const rr = spread * (0.12 + rnd() * 0.34);
      flowerHead(ctx, o.px + Math.cos(a) * rr, cy - h * 0.12 + Math.sin(a) * rr * 0.3, spread * (full ? 0.085 : 0.075), 5, pal.accent, pal.fruit, {
        petalWidth: 0.5,
        centerScale: 0.34,
        rotation: i,
      });
    }
  }
  /* hanging berries */
  if (st >= 4) {
    const n = full ? 6 : 3;
    for (let i = 0; i < n; i++) {
      const f = (i / (n - 1) - 0.5) * 2;
      const bx = o.px + f * spread * 0.62 + (rnd() - 0.5) * spread * 0.1;
      const by = o.py - h * (0.16 + rnd() * 0.14);
      const br = spread * (full ? 0.1 : 0.085);
      /* berry body */
      ctx.fillStyle = pal.fruit;
      ctx.beginPath();
      ctx.moveTo(bx, by - br * 0.7);
      ctx.quadraticCurveTo(bx + br * 1.15, by - br * 0.3, bx, by + br * 1.15);
      ctx.quadraticCurveTo(bx - br * 1.15, by - br * 0.3, bx, by - br * 0.7);
      ctx.closePath();
      ctx.fill();
      ellipse(ctx, bx - br * 0.3, by, br * 0.24, br * 0.42, rgba("#ffffff", 0.32), 0.3);
      /* seeds */
      if (o.quality >= 1) {
        for (let k = 0; k < 4; k++) ellipse(ctx, bx + (k - 1.5) * br * 0.3, by + br * (0.05 + (k % 2) * 0.28), Math.max(0.6, br * 0.06), Math.max(0.9, br * 0.09), rgba("#ffe9a8", 0.7));
      }
      /* leafy cap */
      leaf(ctx, bx, by - br * 0.72, -Math.PI / 2 - 0.8, br * 0.7, br * 0.26, pal.leaf);
      leaf(ctx, bx, by - br * 0.72, -Math.PI / 2 + 0.8, br * 0.7, br * 0.26, pal.leaf);
      leaf(ctx, bx, by - br * 0.72, -Math.PI / 2, br * 0.62, br * 0.24, pal.leafAlt);
    }
  }
}

function drawBush(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  if (sp.id === "strawberry") {
    drawStrawberry(ctx, sp, st, h, spread, o);
    return;
  }
  const pal = sp.palette;
  const full = st === 5;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 91);
  const id = sp.id;
  const upright = id === "tomato" || id === "chilli" || id === "brinjal";
  const stems = st === 3 ? (upright ? 2 : 3) : st === 4 ? (upright ? 3 : 5) : upright ? 4 : 6;
  const leafSize = spread * (id === "mint" ? 0.25 : id === "brinjal" ? 0.42 : id === "tomato" ? 0.35 : 0.3);
  const tips: Array<{ x: number; y: number; f: number }> = [];

  for (let i = 0; i < stems; i++) {
    const f = (i / (stems - 1) - 0.5) * 2;
    const bx = o.px + f * spread * 0.12;
    const tx = o.px + f * spread * (upright ? 0.46 : 0.54) + (rnd() - 0.5) * spread * 0.08;
    const ty = o.py - h * (upright ? 0.96 - Math.abs(f) * 0.26 : 0.78 - Math.abs(f) * 0.2);
    stemLine(ctx, bx, o.py, tx, ty, f * spread * 0.12, Math.max(1.6, h * 0.034), i % 2 === 0 ? pal.trunk : pal.trunkDark);
    tips.push({ x: tx, y: ty, f });
    const pairs = st === 3 ? 2 : upright ? 4 : 3;
    for (let p = 0; p < pairs; p++) {
      const ff = (p + 0.7) / (pairs + 0.6);
      const lx = bx + (tx - bx) * ff + f * spread * 0.1 * Math.sin(ff * Math.PI);
      const ly = o.py - h * (upright ? 0.86 : 0.72) * ff;
      const dir = p % 2 === 0 ? 1 : -1;
      const ll = leafSize * (1 - ff * 0.25) * 1.06;
      const wf = id === "mint" ? 0.5 : id === "brinjal" ? 0.44 : 0.38;
      leaf(ctx, lx, ly, dir > 0 ? -0.48 : Math.PI + 0.48, ll, ll * wf, p % 2 === 0 ? pal.leaf : pal.leafAlt);
      leaf(ctx, lx, ly, dir > 0 ? -0.98 : Math.PI + 0.98, ll * 0.8, ll * 0.3, p % 2 === 0 ? pal.leafAlt : pal.leaf);
    }
    leaf(ctx, tx, ty, -0.6, leafSize * 0.76, leafSize * 0.3, pal.leafAlt);
    leaf(ctx, tx, ty, Math.PI + 0.6, leafSize * 0.76, leafSize * 0.3, pal.leafAlt);
  }

  if (id === "mint") {
    /* pale lilac whorls at the stem tips once mature */
    if (st >= 4) {
      for (const tip of tips) {
        const n = full ? 5 : 3;
        for (let k = 0; k < n; k++) {
          ellipse(ctx, tip.x + (rnd() - 0.5) * spread * 0.14, tip.y - 2 - k * spread * 0.07, Math.max(1.2, spread * 0.035), Math.max(1.2, spread * 0.035), k % 2 === 0 ? pal.accent : mix(pal.accent, "#e7d4f5", 0.6));
        }
      }
    }
    return;
  }

  if (id === "basil") {
    /* Tulsi: slender flower spikes on the central stems */
    if (st >= 4) {
      for (let i = 0; i < Math.min(2, tips.length); i++) {
        const tip = tips[i];
        const spikeH = spread * (full ? 0.42 : 0.3);
        stemLine(ctx, tip.x, tip.y, tip.x + tip.f * spread * 0.04, tip.y - spikeH, tip.f * spread * 0.05, Math.max(1.4, h * 0.025), pal.trunkDark);
        const beads = full ? 7 : 4;
        for (let b = 0; b < beads; b++) {
          const tt = b / beads;
          ellipse(
            ctx,
            tip.x + tip.f * spread * 0.04 * tt + (b % 2 === 0 ? -1 : 1) * spread * 0.025,
            tip.y - spikeH * tt,
            Math.max(1.5, spread * 0.045),
            Math.max(1.6, spread * 0.05),
            b % 3 === 0 ? pal.accent : mix(pal.accent, "#ffffff", 0.35),
          );
        }
      }
    }
    return;
  }

  if (st >= 3) {
    /* star flowers (tomato yellow, chilli white, brinjal violet) */
    const fCount = st === 3 ? 2 : st === 4 ? 4 : 6;
    const fCol = id === "tomato" ? pal.accent : id === "chilli" ? pal.accent : pal.accent;
    for (let i = 0; i < fCount; i++) {
      const tip = tips[i % tips.length];
      const fx = tip.x + (rnd() - 0.5) * spread * 0.26;
      const fy = tip.y + h * (0.08 + rnd() * 0.26);
      const r = spread * (id === "tomato" ? 0.085 : 0.09);
      flowerHead(ctx, fx, fy, r, 5, fCol, id === "brinjal" ? "#f5d45a" : pal.fruit, { petalWidth: 0.52, centerScale: 0.34, rotation: i });
      if (id === "brinjal") ellipse(ctx, fx, fy, r * 0.3, r * 0.28, "#f5d45a");
    }
  }

  if (st >= 4) {
    if (id === "tomato") {
      const n = full ? 5 : 3;
      for (let i = 0; i < n; i++) {
        const f = (i / (n - 1) - 0.5) * 2;
        const bx = o.px + f * spread * 0.56 + (rnd() - 0.5) * spread * 0.1;
        const by = o.py - h * (0.3 + rnd() * 0.28);
        const r = spread * (full ? 0.135 : 0.11);
        ellipse(ctx, bx, by, r, r * 0.94, pal.fruit);
        ellipse(ctx, bx - r * 0.3, by - r * 0.32, r * 0.32, r * 0.28, rgba("#ffffff", 0.36));
        ellipse(ctx, bx + r * 0.24, by + r * 0.3, r * 0.46, r * 0.36, rgba(shade(pal.fruit, -0.4), 0.4));
        /* calyx star */
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * TAU - Math.PI / 2;
          leaf(ctx, bx, by - r * 0.82, a, r * 0.62, r * 0.2, pal.leafAlt);
        }
        ellipse(ctx, bx, by - r * 0.86, r * 0.12, r * 0.2, pal.trunkDark);
      }
    } else if (id === "chilli") {
      const n = full ? 5 : 2;
      for (let i = 0; i < n; i++) {
        const tip = tips[i % tips.length];
        const f = tip.f;
        const side = i % 2 === 0 ? 1 : -1;
        const bx = tip.x + side * spread * 0.16 + (rnd() - 0.5) * spread * 0.1;
        const by = tip.y + h * (0.16 + rnd() * 0.2);
        const len = spread * (full ? 0.24 : 0.2);
        ellipse(ctx, bx + side * len * 0.16, by + len * 0.3, Math.max(2, len * 0.2), len * 0.56, pal.fruit, side * 0.45);
        ellipse(ctx, bx + side * len * 0.34, by + len * 0.44, Math.max(1.2, len * 0.07), len * 0.36, shade(pal.fruit, -0.22), side * 0.45);
        ellipse(ctx, bx + side * len * 0.12 - 1, by + len * 0.2, Math.max(0.8, len * 0.045), len * 0.22, rgba("#ffffff", 0.34), side * 0.45);
        /* green cap */
        leaf(ctx, bx, by, -Math.PI / 2 + f * 0.4, len * 0.34, len * 0.14, pal.leafAlt);
      }
    } else if (id === "brinjal") {
      const n = full ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const side = i === 0 ? -1 : 1;
        const bx = o.px + side * spread * (0.34 + rnd() * 0.08);
        const by = o.py - h * (0.34 + rnd() * 0.12);
        const r = spread * (full ? 0.22 : 0.18);
        /* glossy teardrop */
        ctx.fillStyle = pal.fruit;
        ctx.beginPath();
        ctx.moveTo(bx, by - r * 1.0);
        ctx.bezierCurveTo(bx + r * 1.1, by - r * 0.1, bx + r * 0.9, by + r * 1.25, bx, by + r * 1.3);
        ctx.bezierCurveTo(bx - r * 0.9, by + r * 1.25, bx - r * 1.1, by - r * 0.1, bx, by - r * 1.0);
        ctx.closePath();
        ctx.fill();
        ellipse(ctx, bx - r * 0.36, by + r * 0.06, r * 0.2, r * 0.64, rgba("#ffffff", 0.34), 0.22);
        ellipse(ctx, bx + r * 0.4, by + r * 0.4, r * 0.34, r * 0.6, rgba(shade(pal.fruit, -0.4), 0.35), 0.2);
        /* calyx */
        for (let k = 0; k < 5; k++) {
          const a = -Math.PI / 2 + (k - 2) * 0.55;
          leaf(ctx, bx, by - r * 0.86, a, r * 0.52, r * 0.22, pal.leafAlt);
        }
        ellipse(ctx, bx, by - r * 0.96, r * 0.14, r * 0.3, pal.trunkDark);
      }
    }
  }
}

/* ------------------------------- succulents -------------------------------- */

function drawCactus(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const w = Math.max(8, spread * (st === 3 ? 0.24 : 0.3));
  const bodyH = h * (st === 3 ? 0.62 : st === 4 ? 0.86 : 0.95);
  const topY = o.py - bodyH;

  /* side arms on mature plants */
  if (st >= 4) {
    const arms = full ? 2 : 1;
    for (let i = 0; i < arms; i++) {
      const side = i === 0 ? -1 : 1;
      const ay = o.py - bodyH * (0.36 + i * 0.14);
      const reach = w * (1.5 + i * 0.2);
      const up = bodyH * (full ? 0.34 : 0.24);
      const col = i === 0 ? pal.leaf : shade(pal.leaf, 0.06);
      const drawArm = (style: string, lw: number, dx: number, dy: number) => {
        ctx.strokeStyle = style;
        ctx.lineWidth = lw;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(o.px + side * w * 0.3 + dx, ay + dy);
        ctx.quadraticCurveTo(o.px + side * reach * 1.12 + dx, ay + w * 0.16 + dy, o.px + side * reach + dx, ay - w * 0.34 + dy);
        ctx.lineTo(o.px + side * reach + dx, ay - up + dy);
        ctx.stroke();
      };
      drawArm(pal.trunkDark, w * 0.66, 0, 0);
      drawArm(col, w * 0.52, 0, 0);
      drawArm(rgba(pal.leafAlt, 0.5), w * 0.16, -2, -1);
      /* rib ticks */
      if (o.quality >= 1) {
        ctx.strokeStyle = rgba(pal.trunkDark, 0.4);
        ctx.lineWidth = 1;
        const ticks = full ? 4 : 2;
        for (let k = 0; k < ticks; k++) {
          const ty = ay - w * 0.34 - (up * (k + 0.5)) / ticks;
          ctx.beginPath();
          ctx.moveTo(o.px + side * reach - w * 0.16, ty);
          ctx.lineTo(o.px + side * reach + w * 0.16, ty);
          ctx.stroke();
        }
      }
    }
  }

  /* main ribbed column */
  ctx.beginPath();
  ctx.moveTo(o.px - w * 0.5, o.py);
  ctx.lineTo(o.px - w * 0.5, topY + w * 0.5);
  ctx.quadraticCurveTo(o.px - w * 0.48, topY - w * 0.12, o.px, topY - w * 0.16);
  ctx.quadraticCurveTo(o.px + w * 0.48, topY - w * 0.12, o.px + w * 0.5, topY + w * 0.5);
  ctx.lineTo(o.px + w * 0.5, o.py);
  ctx.closePath();
  ctx.fillStyle = pal.leaf;
  ctx.fill();
  /* shaded right flank */
  ctx.save();
  ctx.clip();
  ctx.fillStyle = rgba(pal.trunkDark, 0.42);
  ctx.beginPath();
  ctx.moveTo(o.px + w * 0.12, topY - w * 0.2);
  ctx.quadraticCurveTo(o.px + w * 0.34, topY + w * 0.4, o.px + w * 0.3, o.py);
  ctx.lineTo(o.px + w * 0.62, o.py);
  ctx.lineTo(o.px + w * 0.62, topY - w * 0.3);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = rgba(pal.leafAlt, 0.5);
  ctx.beginPath();
  ctx.moveTo(o.px - w * 0.36, topY + w * 0.2);
  ctx.quadraticCurveTo(o.px - w * 0.3, topY + bodyH * 0.4, o.px - w * 0.3, o.py);
  ctx.lineTo(o.px - w * 0.14, o.py);
  ctx.lineTo(o.px - w * 0.18, topY + w * 0.3);
  ctx.closePath();
  ctx.fill();
  /* ribs */
  const ribs = [-0.3, -0.1, 0.1, 0.3];
  ctx.lineWidth = Math.max(1, w * 0.06);
  for (let i = 0; i < ribs.length; i++) {
    ctx.strokeStyle = rgba(pal.trunkDark, i > 1 ? 0.5 : 0.3);
    ctx.beginPath();
    ctx.moveTo(o.px + w * ribs[i], topY + w * (0.36 - Math.abs(ribs[i]) * 0.4));
    ctx.quadraticCurveTo(o.px + w * (ribs[i] * 1.15 + 0.03), topY + bodyH * 0.5, o.px + w * ribs[i], o.py);
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = rgba(pal.trunkDark, 0.55);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(o.px - w * 0.5, o.py);
  ctx.lineTo(o.px - w * 0.5, topY + w * 0.5);
  ctx.quadraticCurveTo(o.px - w * 0.48, topY - w * 0.12, o.px, topY - w * 0.16);
  ctx.quadraticCurveTo(o.px + w * 0.48, topY - w * 0.12, o.px + w * 0.5, topY + w * 0.5);
  ctx.lineTo(o.px + w * 0.5, o.py);
  ctx.stroke();

  /* spines */
  if (o.quality >= 1) {
    const rows = Math.max(3, Math.round(bodyH / (w * 0.7)));
    ctx.strokeStyle = rgba(pal.accent, 0.55);
    ctx.lineWidth = 1;
    for (let r = 0; r < rows; r++) {
      const yy = topY + w * 0.5 + ((bodyH - w * 0.5) * (r + 0.5)) / rows;
      for (let c = 0; c < 4; c++) {
        const xx = o.px + w * (-0.36 + c * 0.24);
        ctx.beginPath();
        ctx.moveTo(xx - 1.6, yy - 1.2);
        ctx.lineTo(xx + 1.6, yy + 1.2);
        ctx.moveTo(xx + 1.6, yy - 1.2);
        ctx.lineTo(xx - 1.6, yy + 1.2);
        ctx.stroke();
      }
    }
  }

  /* crown of flowers */
  if (st === 4) {
    ellipse(ctx, o.px + w * 0.16, topY - w * 0.3, w * 0.2, w * 0.26, pal.accent);
    ellipse(ctx, o.px + w * 0.12, topY - w * 0.38, w * 0.08, w * 0.1, rgba("#ffffff", 0.4));
  } else if (full) {
    const heads = [
      { x: o.px - w * 0.22, y: topY - w * 0.34, s: 0.94 },
      { x: o.px + w * 0.26, y: topY - w * 0.26, s: 0.86 },
      { x: o.px + w * 0.02, y: topY - w * 0.5, s: 1 },
    ];
    for (let i = 0; i < heads.length; i++) {
      const hd = heads[i];
      flowerHead(ctx, hd.x, hd.y, w * 0.36 * hd.s, 7, pal.accent, pal.fruit, { petalWidth: 0.42, centerScale: 0.32, rotation: i * 0.8 });
    }
  }
}

function drawRosette(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const layers = st === 3 ? 2 : st === 4 ? 3 : 4;
  for (let r = layers - 1; r >= 0; r--) {
    const off = 0.34 + r * 0.42; // angle from vertical, outer layers flatter
    const len = h * (0.96 - r * 0.11);
    const wid = Math.max(3.2, spread * (0.2 - r * 0.018));
    for (const side of [-1, 1]) {
      const a = -Math.PI / 2 + side * off;
      const col = r % 2 === 0 ? pal.leaf : pal.leafAlt;
      const bx = o.px + side * spread * 0.05 * (layers - r) * 0.5;
      bigLeaf(ctx, bx, o.py, a, len, wid, col, pal.trunkDark, o.quality >= 1);
      /* marginal teeth */
      if (o.quality >= 1) {
        ctx.strokeStyle = rgba(pal.leafAlt, 0.5);
        ctx.lineWidth = 1;
        const teeth = 5;
        for (let k = 1; k <= teeth; k++) {
          const f = k / (teeth + 1);
          const px = bx + Math.cos(a) * len * f;
          const py = o.py + Math.sin(a) * len * f;
          const nx = -Math.sin(a);
          const ny = Math.cos(a);
          const wHere = wid * Math.sin(Math.PI * Math.min(1, f * 1.15));
          for (const s of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(px + nx * wHere * s, py + ny * wHere * s);
            ctx.lineTo(px + nx * (wHere + 2.2) * s + (s * 0.5), py + ny * (wHere + 2.2) * s - 1.5);
            ctx.stroke();
          }
        }
      }
      if (o.quality >= 2) {
        for (let k = 0; k < 4; k++) {
          const f = 0.14 + k * 0.13;
          ellipse(ctx, bx + Math.cos(a) * len * f - 1, o.py + Math.sin(a) * len * f, 1.1, 0.9, rgba("#ffffff", 0.22));
        }
      }
    }
  }
  /* tall bloom spike */
  if (st >= 4) {
    const tx = o.px + spread * 0.1;
    const ty = o.py - h * (full ? 1.18 : 1.06);
    stemLine(ctx, o.px, o.py, tx, ty, spread * 0.08, Math.max(2, h * 0.045), pal.trunk);
    if (full) {
      const bells = 7;
      for (let b = 0; b < bells; b++) {
        const tt = 0.52 + (b / bells) * 0.48;
        const bx = tx - spread * 0.08 * (1 - tt);
        const by = ty + (1 - tt) * h * 0.36;
        const side = b % 2 === 0 ? 1 : -1;
        ellipse(ctx, bx + side * spread * 0.06, by, spread * 0.055, spread * 0.11, b % 3 === 0 ? pal.fruit ?? pal.accent : pal.accent, side * 0.5);
        ellipse(ctx, bx + side * spread * 0.055, by + spread * 0.06, spread * 0.03, spread * 0.045, shade(pal.accent, -0.25), side * 0.5);
      }
      ellipse(ctx, tx, ty, spread * 0.04, spread * 0.09, pal.accent);
    } else {
      ellipse(ctx, tx, ty + h * 0.06, spread * 0.06, spread * 0.14, pal.leafAlt);
      ellipse(ctx, tx - 1, ty + h * 0.02, spread * 0.03, spread * 0.07, mix(pal.leafAlt, pal.accent, 0.5));
    }
  }
}

function patternedBlade(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  len: number,
  wid: number,
  base: string,
  band: string,
  edge: string,
  bands: number,
  curve: number,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(len * 0.42, -wid + curve * len * 0.25, len, curve * len);
    ctx.quadraticCurveTo(len * 0.44, wid + curve * len * 0.5, 0, 0);
    ctx.closePath();
  };
  path();
  ctx.fillStyle = base;
  ctx.fill();
  ctx.save();
  ctx.clip();
  /* wavy horizontal bands, like a sansevieria */
  for (let b = 0; b < bands; b++) {
    const bx = (len * (b + 0.6)) / bands;
    ctx.strokeStyle = b % 2 === 0 ? rgba(band, 0.62) : rgba(edge, 0.42);
    ctx.lineWidth = Math.max(1.4, len * 0.02);
    ctx.beginPath();
    ctx.moveTo(bx - wid * 0.5, -wid * 1.3);
    ctx.quadraticCurveTo(bx + wid * 0.9, 0, bx - wid * 0.5, wid * 1.3 + curve * len * 0.4);
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = rgba(edge, 0.9);
  ctx.lineWidth = Math.max(1.2, wid * 0.09);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.42, -wid + curve * len * 0.25, len, curve * len);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.44, wid + curve * len * 0.5, len, curve * len);
  ctx.stroke();
  ctx.restore();
}

function drawSword(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 107);
  const n = st === 3 ? 3 : st === 4 ? 4 : 5;
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1) - 0.5;
    const bx = o.px + f * spread * 0.42 + (rnd() - 0.5) * 2;
    const len = h * (0.72 + 0.28 * (1 - Math.abs(f) * 0.8)) * (0.92 + rnd() * 0.12);
    const lean = f * 0.5 + (rnd() - 0.5) * 0.16;
    const curve = -f * 0.14 + (rnd() - 0.5) * 0.06;
    patternedBlade(
      ctx,
      bx,
      o.py,
      -Math.PI / 2 + lean,
      len,
      Math.max(3.2, spread * 0.095),
      i % 2 === 0 ? pal.leaf : mix(pal.leaf, pal.trunkDark, 0.22),
      pal.leafAlt,
      pal.accent,
      n >= 4 ? 6 : 4,
      curve,
    );
  }
}

/* ---------------------------------- crops ---------------------------------- */

function drawWheat(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 97);
  const n = o.quality === 0 ? 8 : o.quality === 1 ? 13 : 18;
  const golden = st >= 4;
  for (let i = 0; i < n; i++) {
    const f = (i / (n - 1) - 0.5) * 2;
    const bx = o.px + f * spread * 0.3 + (rnd() - 0.5) * spread * 0.1;
    const tx = o.px + f * spread * 0.88 + (rnd() - 0.5) * spread * 0.16;
    const ty = o.py - h * (0.72 + rnd() * 0.28) * (1 - Math.abs(f) * 0.18);
    ctx.strokeStyle = i % 3 === 0 ? pal.leafAlt : golden ? mix(pal.leaf, pal.accent, 0.36) : pal.leaf;
    ctx.lineWidth = Math.max(1.2, spread * 0.028);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(bx, o.py);
    ctx.quadraticCurveTo((bx + tx) / 2 - f * spread * 0.1, (o.py + ty) / 2, tx, ty);
    ctx.stroke();
    if (i % 2 === 0) {
      leaf(ctx, bx, o.py, -Math.PI / 2 - f * 0.5, h * 0.36, spread * 0.035, pal.leaf);
    }
    if (st >= 3) {
      const headLen = h * (full ? 0.3 : 0.24) * (0.8 + rnd() * 0.25);
      const kernels = full ? 7 : 4;
      const col = golden ? (st === 4 ? pal.accent : pal.fruit) : pal.leafAlt;
      for (let k = 0; k < kernels; k++) {
        const tt = k / (kernels - 1);
        const hx = tx + f * tt * spread * 0.16 + (k % 2 === 0 ? -1 : 1) * spread * 0.045;
        const hy = ty + tt * headLen;
        const rot = (k % 2 === 0 ? -0.5 : 0.5) + f * 0.25;
        ellipse(ctx, hx, hy, Math.max(1.8, spread * 0.055), Math.max(2.6, spread * 0.092), col, rot);
        ellipse(ctx, hx - 0.5, hy - 0.8, Math.max(0.7, spread * 0.018), Math.max(1, spread * 0.03), rgba("#ffffff", 0.3), rot);
        if (o.quality >= 1) {
          ctx.strokeStyle = rgba(golden ? pal.fruit : pal.accent, 0.75);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(hx, hy - spread * 0.05);
          ctx.lineTo(hx + f * spread * 0.08 + (k % 2 ? 2 : -2), hy - spread * 0.24);
          ctx.stroke();
        }
      }
    }
  }
}

function drawRice(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 103);
  const n = o.quality === 0 ? 8 : o.quality === 1 ? 12 : 16;
  for (let i = 0; i < n; i++) {
    const f = (i / (n - 1) - 0.5) * 2;
    const bx = o.px + f * spread * 0.22 + (rnd() - 0.5) * spread * 0.08;
    const len = h * (0.7 + rnd() * 0.3) * (1 - Math.abs(f) * 0.22);
    const lean = f * 0.55 + (rnd() - 0.5) * 0.2;
    const curve = f * 0.26 + (f >= 0 ? 0.08 : -0.08) + (rnd() - 0.5) * 0.06;
    const col = i % 3 === 0 ? pal.leafAlt : i % 3 === 1 ? pal.leaf : mix(pal.leaf, pal.leafAlt, 0.45);
    blade(ctx, bx, o.py, -Math.PI / 2 + lean, len, Math.max(2, spread * 0.045), col, curve, pal.trunkDark);
    /* drooping panicle */
    if (st >= 4 && i % 3 === 0) {
      const tx = bx + Math.cos(-Math.PI / 2 + lean) * len * 0.9 + Math.sin(curve) * len * 0.6;
      const ty = o.py + Math.sin(-Math.PI / 2 + lean) * len * 0.9 + curve * len * 0.85;
      const dir = f >= 0 ? 1 : -1;
      const plen = spread * (full ? 0.42 : 0.34);
      const droop = { x: tx + dir * plen * 0.5, y: ty - plen * 0.08 };
      const end = { x: tx + dir * plen, y: ty + plen * 0.5 };
      ctx.strokeStyle = full ? pal.fruit : pal.accent;
      ctx.lineWidth = Math.max(1.1, spread * 0.03);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.quadraticCurveTo(droop.x, droop.y, end.x, end.y);
      ctx.stroke();
      const grains = full ? 8 : 5;
      for (let g = 0; g < grains; g++) {
        const tt = (g + 0.5) / grains;
        const pt = quadPoint({ x: tx, y: ty }, droop, end, tt);
        const col2 = g % 3 === 0 ? pal.accent : g % 3 === 1 ? pal.fruit : mix(pal.accent, pal.fruit, 0.5);
        ellipse(ctx, pt.x + (g % 2 === 0 ? 1.6 : -1.2), pt.y + 1.8, Math.max(1.6, spread * 0.045), Math.max(2, spread * 0.058), col2, dir * 0.5);
        ellipse(ctx, pt.x - 0.4, pt.y + 1.2, Math.max(0.6, spread * 0.016), Math.max(0.8, spread * 0.02), rgba("#ffffff", 0.32));
      }
    }
  }
}

function drawMustard(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 109);
  /* broad basal leaves */
  const baseLeaves = st === 3 ? 3 : st === 4 ? 4 : 5;
  for (let i = 0; i < baseLeaves; i++) {
    const f = (i / (baseLeaves - 1) - 0.5) * 2;
    const side = f < 0 ? -1 : 1;
    bigLeaf(
      ctx,
      o.px + f * spread * 0.08,
      o.py,
      -Math.PI / 2 + side * (0.5 + Math.abs(f) * 0.62),
      spread * (0.5 + (1 - Math.abs(f)) * 0.14),
      spread * 0.21,
      i % 2 === 0 ? pal.leaf : pal.leafAlt,
      pal.trunkDark,
      o.quality >= 1,
    );
  }
  /* flowering stems */
  const stems = st === 3 ? 2 : st === 4 ? 3 : 4;
  for (let i = 0; i < stems; i++) {
    const f = (i / (stems - 1) - 0.5) * 2;
    const bx = o.px + f * spread * 0.12;
    const tx = o.px + f * spread * 0.58 + (rnd() - 0.5) * spread * 0.08;
    const ty = o.py - h * (0.9 + (1 - Math.abs(f)) * 0.1);
    stemLine(ctx, bx, o.py, tx, ty, f * spread * 0.14, Math.max(1.6, h * 0.03), i % 2 === 0 ? pal.trunk : pal.leaf);
    if (st >= 4) {
      const n = full ? 6 : 3;
      for (let k = 0; k < n; k++) {
        const tt = 0.64 + (k / Math.max(1, n - 1)) * 0.36;
        const fx = bx + (tx - bx) * tt + (rnd() - 0.5) * spread * 0.1;
        const fy = o.py - (o.py - ty) * tt * 0.94;
        const fr = Math.max(2.2, spread * (full ? 0.082 : 0.07));
        flowerHead(ctx, fx, fy, fr, 4, k % 2 === 0 ? pal.accent : shade(pal.accent, 0.16), pal.fruit, {
          petalWidth: 0.56,
          centerScale: 0.3,
          rotation: k * 0.7 + i,
        });
        /* slender seed pods below the flowers */
        if (o.quality >= 1 && k < n - 2) {
          ellipse(ctx, fx + 2, fy + fr * 1.6, Math.max(1, fr * 0.22), fr * 1.15, i % 2 === 0 ? pal.leafAlt : pal.leaf, 0.28);
        }
      }
    } else if (st === 3) {
      ellipse(ctx, tx, ty - spread * 0.02, spread * 0.075, spread * 0.11, pal.leafAlt);
      ellipse(ctx, tx - 1, ty - spread * 0.04, spread * 0.03, spread * 0.05, mix(pal.leafAlt, "#ffffff", 0.25));
      ellipse(ctx, tx + spread * 0.08, ty - spread * 0.1, spread * 0.04, spread * 0.06, pal.accent);
    }
  }
}

function drawCorn(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 113);
  const stalks = st === 3 ? 1 : st === 4 ? 2 : 3;
  for (let s = 0; s < stalks; s++) {
    const f = stalks === 1 ? 0 : (s / (stalks - 1) - 0.5) * 2;
    const bx = o.px + f * spread * 0.34;
    const tx = o.px + f * spread * 0.42 + (rnd() - 0.5) * spread * 0.08;
    const ty = o.py - h * (0.92 + 0.08 * (1 - Math.abs(f) * 0.5));
    const col = s % 2 === 0 ? pal.leaf : mix(pal.leaf, pal.leafAlt, 0.4);
    /* stalk */
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(3, spread * (stalks === 1 ? 0.11 : 0.085));
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(bx, o.py);
    ctx.quadraticCurveTo((bx + tx) / 2, (o.py + ty) / 2, tx, ty);
    ctx.stroke();
    /* nodes + arching leaves */
    const nodes = st === 3 ? 3 : 5;
    for (let k = 0; k < nodes; k++) {
      const tt = 0.2 + (k / nodes) * 0.68;
      const nx = bx + (tx - bx) * tt;
      const ny = o.py + (ty - o.py) * tt;
      const side = (k + s) % 2 === 0 ? -1 : 1;
      const ll = spread * (0.62 + rnd() * 0.24) * (1 - tt * 0.28);
      blade(
        ctx,
        nx,
        ny,
        -Math.PI / 2 + side * (0.86 + rnd() * 0.22),
        ll,
        Math.max(2.6, spread * 0.085),
        k % 2 === 0 ? col : pal.leafAlt,
        side * (0.22 + rnd() * 0.1),
        pal.trunkDark,
      );
      if (o.quality >= 1) {
        ctx.fillStyle = rgba(pal.trunkDark, 0.45);
        ellipse(ctx, nx, ny + 1, Math.max(2, spread * 0.07), Math.max(1, spread * 0.022), rgba(pal.trunkDark, 0.4));
      }
    }
    /* tassel */
    for (let k = -2; k <= 2; k++) {
      const a = -Math.PI / 2 + k * 0.28;
      ctx.strokeStyle = k % 2 === 0 ? pal.accent : pal.leafAlt;
      ctx.lineWidth = Math.max(1.2, spread * 0.032);
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.quadraticCurveTo(tx + Math.cos(a) * spread * 0.14, ty + Math.sin(a) * h * 0.1, tx + Math.cos(a) * spread * 0.24, ty + Math.sin(a) * h * 0.16);
      ctx.stroke();
      ellipse(ctx, tx + Math.cos(a) * spread * 0.18, ty + Math.sin(a) * h * 0.12, Math.max(1.2, spread * 0.03), Math.max(2, spread * 0.05), pal.accent, a + Math.PI / 2);
    }
    /* cobs */
    if (st >= 4) {
      const cobs = full && s === 0 ? 2 : 1;
      for (let c = 0; c < cobs; c++) {
        const side = (c % 2 === 0) === (s % 2 === 0) ? 1 : -1;
        const cy = o.py - h * (0.36 + c * 0.16);
        const cx = bx + (tx - bx) * 0.42 + side * spread * 0.12;
        const len = spread * (full ? 0.3 : 0.24);
        ellipse(ctx, cx + side * len * 0.2, cy, Math.max(3, len * 0.26), len * 0.72, pal.fruit, side * 0.42);
        ellipse(ctx, cx + side * len * 0.3, cy + len * 0.08, Math.max(1.4, len * 0.1), len * 0.6, rgba(shade(pal.fruit, -0.28), 0.5), side * 0.42);
        if (o.quality >= 1) {
          for (let k = 0; k < 4; k++) {
            ellipse(ctx, cx + side * len * (0.06 + k * 0.05) - 1.2, cy - len * 0.2 + k * len * 0.16, Math.max(1, len * 0.055), len * 0.09, rgba("#fff2b0", 0.5), side * 0.42);
          }
        }
        /* husk leaves */
        leaf(ctx, cx, cy + len * 0.5, side > 0 ? -1.1 : Math.PI + 1.1, len * 0.96, len * 0.22, pal.leafAlt);
        leaf(ctx, cx, cy + len * 0.5, side > 0 ? -1.7 : Math.PI + 1.7, len * 0.82, len * 0.2, pal.leaf);
        /* silk */
        if (o.quality >= 1) {
          ctx.strokeStyle = rgba(pal.accent, 0.85);
          ctx.lineWidth = 1;
          for (let k = -1; k <= 1; k++) {
            ctx.beginPath();
            ctx.moveTo(cx + side * len * 0.1, cy - len * 0.66);
            ctx.quadraticCurveTo(cx + side * len * 0.26 + k * 2, cy - len * 0.86, cx + side * len * 0.22 + k * 3, cy - len * 0.72);
            ctx.stroke();
          }
        }
      }
    }
  }
}

function drawCrop(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  if (sp.id === "wheat") drawWheat(ctx, sp, st, h, spread, o);
  else if (sp.id === "rice") drawRice(ctx, sp, st, h, spread, o);
  else if (sp.id === "mustard") drawMustard(ctx, sp, st, h, spread, o);
  else drawCorn(ctx, sp, st, h, spread, o);
}

/* ---------------------------------- vines ---------------------------------- */

function roundLeaf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  dark: string,
  light: string,
  lobes = true,
) {
  ellipse(ctx, x + r * 0.08, y + r * 0.12, r, r * 0.86, shade(color, -0.32));
  if (lobes) {
    ellipse(ctx, x - r * 0.36, y + r * 0.06, r * 0.64, r * 0.56, color, -0.5);
    ellipse(ctx, x + r * 0.36, y + r * 0.06, r * 0.64, r * 0.56, shade(color, -0.08), 0.5);
    ellipse(ctx, x, y - r * 0.32, r * 0.66, r * 0.6, light);
    ellipse(ctx, x - r * 0.05, y + r * 0.2, r * 0.72, r * 0.62, color);
  } else {
    ellipse(ctx, x, y, r * 0.94, r * 0.84, color);
    ellipse(ctx, x - r * 0.24, y - r * 0.26, r * 0.42, r * 0.36, light);
  }
  /* veins */
  ctx.strokeStyle = rgba(dark, 0.4);
  ctx.lineWidth = Math.max(0.8, r * 0.055);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x - r * 0.72, y + r * 0.18);
  ctx.quadraticCurveTo(x, y - r * 0.14, x + r * 0.72, y + r * 0.18);
  ctx.moveTo(x, y + r * 0.1);
  ctx.lineTo(x, y - r * 0.56);
  ctx.moveTo(x, y + r * 0.06);
  ctx.lineTo(x - r * 0.46, y - r * 0.3);
  ctx.moveTo(x, y + r * 0.06);
  ctx.lineTo(x + r * 0.46, y - r * 0.3);
  ctx.stroke();
}

function drawPumpkin(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 127);
  const runners = st === 3 ? 3 : st === 4 ? 4 : 5;
  const items: Array<{ x: number; y: number; r: number; a: number }> = [];

  for (let i = 0; i < runners; i++) {
    const a = (i / runners) * TAU + 0.55 + (rnd() - 0.5) * 0.3;
    const len = spread * (0.62 + rnd() * 0.3);
    const dx = Math.cos(a) * len;
    const dy = Math.sin(a) * len * 0.42 + Math.abs(Math.cos(a)) * len * 0.06;
    const ex = o.px + dx;
    const ey = o.py + dy;
    const c1 = { x: o.px + dx * 0.46 + Math.cos(a + 1.4) * len * 0.16, y: o.py + dy * 0.32 - len * 0.04 };
    ctx.strokeStyle = i % 2 === 0 ? pal.trunk : pal.leaf;
    ctx.lineWidth = Math.max(2, spread * 0.05);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(o.px, o.py);
    ctx.quadraticCurveTo(c1.x, c1.y, ex, ey);
    ctx.stroke();
    /* curly tendril at the tip */
    if (o.quality >= 1) {
      ctx.strokeStyle = rgba(pal.leafAlt, 0.8);
      ctx.lineWidth = Math.max(1, spread * 0.024);
      ctx.beginPath();
      ctx.moveTo(ex, ey);
      ctx.quadraticCurveTo(ex + 5, ey - 7, ex + 9, ey - 3);
      ctx.quadraticCurveTo(ex + 11, ey + 1, ex + 6, ey + 1);
      ctx.stroke();
    }
    const leafCount = st === 3 ? 2 : 3;
    for (let k = 0; k < leafCount; k++) {
      const tt = 0.34 + (k / leafCount) * 0.62;
      const pt = quadPoint({ x: o.px, y: o.py }, c1, { x: ex, y: ey }, tt);
      const side = k % 2 === 0 ? 1 : -1;
      items.push({
        x: pt.x + side * spread * 0.08 + (rnd() - 0.5) * 6,
        y: pt.y - spread * 0.05 + (rnd() - 0.5) * 5,
        r: spread * (full ? 0.27 : st === 4 ? 0.24 : 0.2) * (0.88 + rnd() * 0.24),
        a,
      });
      if (o.quality >= 1) {
        ctx.strokeStyle = pal.trunk;
        ctx.lineWidth = Math.max(1.4, spread * 0.03);
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y + 1);
        ctx.lineTo(pt.x + side * spread * 0.06, pt.y - spread * 0.05);
        ctx.stroke();
      }
    }
  }
  items.sort((a, b) => a.y - b.y);
  for (const it of items) {
    roundLeaf(ctx, it.x, it.y, it.r, it.a % 2.2 > 1.1 ? pal.leaf : pal.leafAlt, pal.trunkDark, mix(pal.leafAlt, "#ffffff", 0.14));
  }
  /* blossoms */
  if (st >= 3) {
    const blooms = st === 3 ? 2 : st === 4 ? 3 : 4;
    for (let i = 0; i < blooms; i++) {
      const a = (i / blooms) * TAU + 1.2;
      const bx = o.px + Math.cos(a) * spread * 0.46;
      const by = o.py - h * 0.42 + Math.sin(a) * spread * 0.2;
      flowerHead(ctx, bx, by, spread * (full ? 0.13 : 0.11), 5, pal.accent, pal.fruit, {
        petalWidth: 0.5,
        centerScale: 0.3,
        rotation: i,
      });
    }
  }
  /* pumpkins */
  if (st >= 4) {
    const spots = full
      ? [
          { x: -spread * 0.36, y: spread * 0.1, s: 1 },
          { x: spread * 0.4, y: spread * 0.16, s: 0.86 },
          { x: spread * 0.06, y: spread * 0.4, s: 0.72 },
        ]
      : [{ x: spread * 0.3, y: spread * 0.2, s: 0.86 }];
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      const r = spread * 0.26 * s.s;
      const px = o.px + s.x;
      const py = o.py + s.y - r * 0.2;
      /* stem + tendril */
      ctx.strokeStyle = pal.trunk;
      ctx.lineWidth = Math.max(2, r * 0.16);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(px + r * 0.08, py - r * 0.66);
      ctx.quadraticCurveTo(px + r * 0.26, py - r * 0.98, px + r * 0.1, py - r * 1.12);
      ctx.stroke();
      /* body */
      ellipse(ctx, px + r * 0.1, py + r * 0.2, r * 1.14, r * 0.86, shade(pal.fruit, -0.3));
      ellipse(ctx, px, py, r * 1.1, r * 0.82, pal.fruit);
      /* ribs */
      for (const f of [-0.52, 0, 0.52]) {
        ctx.strokeStyle = rgba(shade(pal.fruit, -0.36), 0.55);
        ctx.lineWidth = Math.max(1.4, r * 0.09);
        ctx.beginPath();
        ctx.ellipse(px + f * r, py, r * (0.36 - Math.abs(f) * 0.14), r * 0.8, 0, -Math.PI / 2, Math.PI / 2);
        ctx.stroke();
      }
      ellipse(ctx, px - r * 0.42, py - r * 0.36, r * 0.28, r * 0.18, rgba("#ffffff", 0.3), -0.3);
      ellipse(ctx, px - r * 0.06, py - r * 0.58, r * 0.26, r * 0.1, rgba(shade(pal.fruit, 0.3), 0.7));
    }
  }
  /* a soft ground shadow to sit the patch on the lawn */
  if (o.quality >= 1) {
    ellipse(ctx, o.px, o.py + 2, spread * 0.36, spread * 0.11, rgba(pal.trunkDark, 0.16));
  }
}

function drawGrapeBunch(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  fruit: string,
  rnd: () => number,
) {
  ctx.strokeStyle = rgba("#5a4030", 0.8);
  ctx.lineWidth = Math.max(1.2, r * 0.28);
  ctx.beginPath();
  ctx.moveTo(x, y - r * 0.9);
  ctx.lineTo(x, y - r * 0.2);
  ctx.stroke();
  for (let row = 0; row < 5; row++) {
    const cols = row + 1;
    for (let c = 0; c < cols; c++) {
      const bx = x + (c - (cols - 1) / 2) * r * 1.05 + (rnd() - 0.5) * r * 0.1;
      const by = y + row * r * 0.86;
      const col = (c + row) % 3 === 0 ? shade(fruit, 0.2) : (c + row) % 3 === 1 ? fruit : shade(fruit, -0.16);
      ellipse(ctx, bx + 0.6, by + 0.8, r * 0.64, r * 0.6, shade(fruit, -0.36));
      ellipse(ctx, bx, by, r * 0.62, r * 0.58, col);
      ellipse(ctx, bx - r * 0.2, by - r * 0.2, r * 0.2, r * 0.16, rgba("#ffffff", 0.34));
    }
  }
}

function drawGrape(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 131);
  const w = spread * 0.96;
  const top = o.py - h * 0.84;
  const woodLight = shade(pal.trunk, 0.22);
  const woodDark = pal.trunkDark;

  /* rear cross beam */
  const beam = (y: number, hw: number, thick: number, col: string) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = thick;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(o.px - hw, y);
    ctx.lineTo(o.px + hw, y + 1);
    ctx.stroke();
  };

  /* posts */
  for (const side of [-1, 1]) {
    const px = o.px + side * w * 0.46;
    ctx.strokeStyle = woodDark;
    ctx.lineWidth = Math.max(3.4, spread * 0.085);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(px, o.py);
    ctx.lineTo(px + side * 3, top);
    ctx.stroke();
    ctx.strokeStyle = pal.trunk;
    ctx.lineWidth = Math.max(2, spread * 0.05);
    ctx.beginPath();
    ctx.moveTo(px - 1.2, o.py);
    ctx.lineTo(px - 1.5 + side * 3, top);
    ctx.stroke();
    ellipse(ctx, px + side * 3, top - 1, Math.max(2.2, spread * 0.055), Math.max(2.2, spread * 0.055), woodLight);
  }

  /* top pergola slats */
  beam(top - spread * 0.02, w * 0.56, Math.max(3.4, spread * 0.08), woodDark);
  beam(top - spread * 0.02 - 1.2, w * 0.56, Math.max(1.6, spread * 0.034), woodLight);
  beam(top - spread * 0.2, w * 0.5, Math.max(2.6, spread * 0.06), pal.trunk);
  for (let k = -1; k <= 1; k++) {
    const sx = o.px + k * w * 0.3;
    ctx.strokeStyle = woodDark;
    ctx.lineWidth = Math.max(1.8, spread * 0.045);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(sx - 2, top - spread * 0.24);
    ctx.lineTo(sx + 3, top + spread * 0.02);
    ctx.stroke();
  }

  /* vine climbing the arbour */
  ctx.strokeStyle = woodDark;
  ctx.lineWidth = Math.max(2, spread * 0.06);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(o.px - w * 0.04, o.py);
  ctx.bezierCurveTo(o.px - w * 0.42, o.py - h * 0.2, o.px + w * 0.14, o.py - h * 0.42, o.px - w * 0.42, top + 4);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(o.px - w * 0.42, top);
  ctx.quadraticCurveTo(o.px, top - spread * 0.2, o.px + w * 0.4, top + 2);
  ctx.stroke();

  /* foliage draped over the top */
  const clusters = [
    { x: -w * 0.42, y: top - spread * 0.06, rx: spread * 0.32, ry: spread * 0.24, first: true },
    { x: w * 0.32, y: top - spread * 0.08, rx: spread * 0.34, ry: spread * 0.24 },
    { x: -w * 0.04, y: top - spread * 0.16, rx: spread * 0.34, ry: spread * 0.22 },
  ];
  for (const c of clusters) {
    drawFoliageMass(ctx, o.px + c.x, c.y, c.rx, c.ry, pal, rnd, o.quality, st === 3 ? 5 : 7);
  }
  /* trailing side shoots */
  for (const side of [-1, 1]) {
    const sx = o.px + side * w * 0.46;
    const sy = top + 2;
    stemLine(ctx, sx, sy, sx + side * spread * 0.18, sy + spread * 0.34, side * spread * 0.08, Math.max(1.6, spread * 0.04), pal.trunkDark);
    drawFoliageMass(ctx, sx + side * spread * 0.14, sy + spread * 0.24, spread * 0.17, spread * 0.16, pal, rnd, o.quality, 4);
  }
  /* individual grape leaves for texture */
  for (let i = 0; i < (o.quality >= 1 ? 9 : 5); i++) {
    const c = clusters[i % clusters.length];
    const lx = o.px + c.x + (rnd() - 0.5) * c.rx * 1.6;
    const ly = c.y + (rnd() - 0.5) * c.ry * 1.3;
    const r = spread * (0.085 + rnd() * 0.04);
    ellipse(ctx, lx, ly, r, r * 0.78, i % 2 === 0 ? pal.leaf : pal.leafAlt, (rnd() - 0.5) * 0.8);
    ellipse(ctx, lx - r * 0.2, ly - r * 0.2, r * 0.36, r * 0.24, rgba("#ffffff", 0.18));
  }

  /* fruit */
  if (st >= 4) {
    const bunches = full ? 4 : 2;
    const spots = [
      { x: -w * 0.36, y: top + spread * 0.1 },
      { x: w * 0.3, y: top + spread * 0.12 },
      { x: -w * 0.02, y: top + spread * 0.2 },
      { x: w * 0.46, y: top + spread * 0.28 },
    ];
    for (let i = 0; i < bunches; i++) {
      drawGrapeBunch(ctx, o.px + spots[i].x, spots[i].y, Math.max(2, spread * (full ? 0.065 : 0.06)), pal.fruit ?? "#6f4aa8", rnd);
    }
  }
}

function drawMoneyPlant(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 137);
  const topY = o.py - h * 0.86;
  const tx = o.px + spread * 0.06;

  /* bamboo stake wrapped with coir */
  ctx.strokeStyle = pal.trunkDark;
  ctx.lineWidth = Math.max(3.2, spread * 0.09);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(o.px, o.py);
  ctx.lineTo(tx, topY);
  ctx.stroke();
  ctx.strokeStyle = pal.trunk;
  ctx.lineWidth = Math.max(1.4, spread * 0.034);
  ctx.beginPath();
  ctx.moveTo(o.px - 1, o.py);
  ctx.lineTo(tx - 1, topY);
  ctx.stroke();
  /* stake nodes */
  const nodes = 5;
  for (let n = 1; n < nodes; n++) {
    const tt = n / nodes;
    const nx = o.px + (tx - o.px) * tt;
    const ny = o.py + (topY - o.py) * tt;
    ellipse(ctx, nx - spread * 0.02, ny, spread * 0.085, Math.max(1.2, spread * 0.022), pal.trunkDark);
  }

  /* climbing stem spiralling upward */
  const turns = 2.4;
  const steps = 26;
  ctx.strokeStyle = pal.trunkDark;
  ctx.lineWidth = Math.max(1.8, spread * 0.05);
  ctx.lineCap = "round";
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const tt = i / steps;
    const sx = o.px + (tx - o.px) * tt + Math.sin(tt * turns * TAU + 0.4) * spread * (0.15 - tt * 0.02);
    const sy = o.py + (topY - o.py) * tt;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.stroke();

  /* heart-shaped glossy leaves along the stem */
  const leaves = st === 3 ? 6 : st === 4 ? 11 : 16;
  for (let i = 0; i < leaves; i++) {
    const tt = (i + 0.6) / (leaves + 0.4);
    const cycle = Math.sin(tt * turns * TAU + 0.4);
    const side = cycle >= 0 ? 1 : -1;
    const bx = o.px + (tx - o.px) * tt + cycle * spread * 0.14;
    const by = o.py + (topY - o.py) * tt;
    const ll = spread * (full ? 0.36 : 0.3) * (0.82 + rnd() * 0.3);
    const ang = -Math.PI / 2 + side * (0.96 + rnd() * 0.3);
    const col = i % 3 === 0 ? pal.leafAlt : i % 3 === 1 ? pal.leaf : mix(pal.leaf, pal.leafAlt, 0.45);
    bigLeaf(ctx, bx, by, ang, ll, ll * 0.54, col, pal.trunkDark, o.quality >= 1);
    if (o.quality >= 1) {
      /* glossy sheen */
      ellipse(ctx, bx + Math.cos(ang) * ll * 0.52 - 1.5, by + Math.sin(ang) * ll * 0.52 - 1.2, ll * 0.14, ll * 0.055, rgba("#ffffff", 0.24), ang);
    }
  }

  /* trailing vines at maturity */
  if (st >= 4) {
    const trails = full ? 3 : 2;
    for (let i = 0; i < trails; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const sy = topY + h * (0.04 + i * 0.1);
      const sx = tx + side * spread * 0.06;
      const ex = sx + side * spread * (0.62 + i * 0.1);
      const ey = sy + h * (0.3 + rnd() * 0.16);
      const c1 = { x: sx + side * spread * 0.32, y: sy - h * 0.06 };
      ctx.strokeStyle = pal.leaf;
      ctx.lineWidth = Math.max(1.6, spread * 0.04);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(c1.x, c1.y, ex, ey);
      ctx.stroke();
      const n = o.quality === 0 ? 2 : 4;
      for (let k = 1; k <= n; k++) {
        const tt = (k + 0.4) / (n + 0.8);
        const pt = quadPoint({ x: sx, y: sy }, c1, { x: ex, y: ey }, tt);
        const ll = spread * (0.24 - tt * 0.05);
        const ang = -Math.PI / 2 + side * (0.5 + (k % 2) * 0.5);
        bigLeaf(ctx, pt.x, pt.y, ang, ll, ll * 0.54, k % 2 === 0 ? pal.leafAlt : pal.leaf, pal.trunkDark, false);
      }
    }
  }
}

function drawVine(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  if (sp.id === "grape") drawGrape(ctx, sp, st, h, spread, o);
  else if (sp.id === "pumpkin") drawPumpkin(ctx, sp, st, h, spread, o);
  else drawMoneyPlant(ctx, sp, st, h, spread, o);
}

/* ------------------------------ grass & ferns ------------------------------ */

function drawBamboo(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const rnd = mulberry32(Math.floor(o.seed * 1000) + 11);
  const stalks = st === 3 ? 2 : st === 4 ? 4 : 6;
  for (let i = 0; i < stalks; i++) {
    const f = (i / (stalks - 1) - 0.5) * 2;
    const off = f * spread * 0.62 + (rnd() - 0.5) * 3;
    const sh = h * (0.7 + rnd() * 0.3) * (1 - Math.abs(f) * 0.12);
    const sx = o.px + off * 0.42;
    const ex = o.px + off + f * spread * 0.12;
    const col = i % 2 === 0 ? pal.leafAlt : mix(pal.leafAlt, pal.leaf, 0.45);
    const mid = { x: sx + (ex - sx) * 0.4 + f * 2, y: o.py - sh * 0.55 };
    /* stalk */
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(2.2, spread * 0.075);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(sx, o.py);
    ctx.quadraticCurveTo(mid.x, mid.y, ex, o.py - sh);
    ctx.stroke();
    /* shaded flank */
    ctx.strokeStyle = rgba(pal.trunkDark, 0.34);
    ctx.lineWidth = Math.max(1, spread * 0.024);
    ctx.beginPath();
    ctx.moveTo(sx + spread * 0.034, o.py);
    ctx.quadraticCurveTo(mid.x + spread * 0.034, mid.y, ex + spread * 0.034, o.py - sh);
    ctx.stroke();
    /* nodes */
    const nodes = Math.max(3, Math.round(sh / Math.max(9, h * 0.2)));
    for (let n = 1; n < nodes; n++) {
      const tt = n / nodes;
      const pt = quadPoint({ x: sx, y: o.py }, mid, { x: ex, y: o.py - sh }, tt);
      ctx.strokeStyle = pal.trunkDark;
      ctx.lineWidth = Math.max(1.2, spread * 0.032);
      ctx.beginPath();
      ctx.moveTo(pt.x - spread * 0.065, pt.y);
      ctx.lineTo(pt.x + spread * 0.065, pt.y);
      ctx.stroke();
    }
    /* leaf sprays from the upper nodes */
    const sprays = st === 3 ? 2 : 3;
    for (let k = 0; k < sprays; k++) {
      const tt = 0.52 + (k / sprays) * 0.42;
      const pt = quadPoint({ x: sx, y: o.py }, mid, { x: ex, y: o.py - sh }, tt);
      const side = (k + i) % 2 === 0 ? 1 : -1;
      const ll = spread * (0.5 + rnd() * 0.2) * (1 - tt * 0.3);
      leaf(ctx, pt.x, pt.y, side > 0 ? -0.28 : Math.PI + 0.28, ll, ll * 0.2, k % 2 === 0 ? pal.leafAlt : pal.leaf);
      leaf(ctx, pt.x, pt.y, side > 0 ? 0.22 : Math.PI - 0.22, ll * 0.86, ll * 0.17, pal.leaf);
      if (o.quality >= 1) {
        leaf(ctx, pt.x, pt.y, side > 0 ? -0.7 : Math.PI + 0.7, ll * 0.66, ll * 0.14, mix(pal.leafAlt, pal.leaf, 0.5));
      }
    }
    /* crown tuft */
    for (let k = -2; k <= 2; k++) {
      leaf(ctx, ex, o.py - sh, -Math.PI / 2 + k * 0.42 + f * 0.3, spread * (0.44 - Math.abs(k) * 0.05), spread * 0.085, k % 2 === 0 ? pal.leafAlt : pal.leaf);
    }
    if (full && o.quality >= 1) ellipse(ctx, ex + spread * 0.06, o.py - sh - spread * 0.03, spread * 0.035, spread * 0.05, pal.accent);
  }
}

function drawFern(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  st: number,
  h: number,
  spread: number,
  o: DrawOpts,
) {
  const pal = sp.palette;
  const full = st === 5;
  const fronds = st === 3 ? 4 : st === 4 ? 6 : 8;
  for (let i = 0; i < fronds; i++) {
    const f = i / (fronds - 1) - 0.5;
    const a = -Math.PI / 2 + f * 2.3 + (o.seed % 1) * 0.2;
    const len = spread * (0.76 + (i % 2) * 0.2);
    const c1 = { x: o.px + Math.cos(a) * len * 0.5, y: o.py - h * 0.78 };
    const end = { x: o.px + Math.cos(a) * len * 0.94, y: o.py - h * 0.34 + Math.abs(Math.cos(a)) * len * 0.34 };
    const col = i % 2 === 0 ? pal.leaf : pal.leafAlt;
    /* rachis */
    ctx.strokeStyle = i % 2 === 0 ? pal.trunkDark : pal.leaf;
    ctx.lineWidth = Math.max(1.4, spread * 0.035);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(o.px, o.py);
    ctx.quadraticCurveTo(c1.x, c1.y, end.x, end.y);
    ctx.stroke();
    /* pinnae */
    const pairs = o.quality === 0 ? 5 : 7;
    for (let k = 1; k <= pairs; k++) {
      const tt = k / (pairs + 0.6);
      const pt = quadPoint({ x: o.px, y: o.py }, c1, end, tt);
      const tan = quadTangent({ x: o.px, y: o.py }, c1, end, tt);
      const ta = Math.atan2(tan.y, tan.x);
      const pl = len * 0.3 * Math.sin(Math.PI * Math.min(1, tt * 1.1 + 0.18)) + 2;
      leaf(ctx, pt.x, pt.y, ta + 1.18, pl, pl * 0.3, col);
      leaf(ctx, pt.x, pt.y, ta - 1.18, pl, pl * 0.3, k % 2 === 0 ? pal.leafAlt : col);
      if (o.quality >= 2) {
        leaf(ctx, pt.x, pt.y, ta + 1.46, pl * 0.72, pl * 0.2, mix(col, pal.leafAlt, 0.5));
        leaf(ctx, pt.x, pt.y, ta - 1.46, pl * 0.72, pl * 0.2, mix(col, pal.leafAlt, 0.5));
      }
    }
    leaf(ctx, end.x, end.y, Math.atan2(end.y - c1.y, end.x - c1.x), len * 0.16, len * 0.05, col);
  }
  /* unfurling fiddlehead on mature ferns */
  if (full) {
    const fx = o.px + spread * 0.2;
    const fy = o.py - h * 0.9;
    ctx.strokeStyle = pal.leafAlt;
    ctx.lineWidth = Math.max(1.6, spread * 0.045);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(o.px, o.py - h * 0.1);
    ctx.quadraticCurveTo(o.px + spread * 0.34, o.py - h * 0.82, fx, fy);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(fx + spread * 0.01, fy - spread * 0.055, spread * 0.06, Math.PI / 2, Math.PI * 2.1);
    ctx.stroke();
  }
}

/* ------------------------------ master drawing ----------------------------- */

export interface DrawInfo {
  h: number;
  spread: number;
}

const STAGE_GROWTH = [0.08, 0.22, 0.44, 0.65, 0.85, 1];
const STAGE_MIN_H = [8, 15, 24, 30, 34, 36];

function drawPlant(
  ctx: CanvasRenderingContext2D,
  sp: Species,
  months: number,
  o: DrawOpts,
): DrawInfo {
  const info = stageFor(sp, months);
  const st = info.index;
  const ratio = info.ratio;
  /* continuous growth inside each stage so every qualifying day visibly moves */
  const g0 = STAGE_GROWTH[st];
  const g1 = STAGE_GROWTH[Math.min(5, st + 1)];
  const growth = st < 5 ? g0 + (g1 - g0) * info.progress * 0.9 : 1;
  const h = Math.max(STAGE_MIN_H[st], sp.maxHeight * o.s * growth * o.plantScale);
  const spread = Math.max(10, sp.spread * o.s * (0.3 + 0.7 * Math.min(1, ratio * 1.12 + 0.14)) * o.plantScale);

  ctx.save();
  ctx.translate(o.px, o.py);
  if (o.sway !== 0) ctx.rotate(o.sway);
  ctx.translate(-o.px, -o.py);

  /* soft contact shadow */
  ellipse(ctx, o.px + spread * 0.07, o.py + spread * 0.03, spread * 0.46, spread * 0.16, PHASES[o.phase].shadow);

  if (st <= 2) {
    drawSprout(ctx, sp, st, h, spread, o);
  } else {
    switch (sp.habit) {
      case "round":
        drawRoundTree(ctx, sp, st, h, spread, o);
        break;
      case "umbrella":
        drawUmbrellaTree(ctx, sp, st, h, spread, o);
        break;
      case "weeping":
        drawWeepingTree(ctx, sp, st, h, spread, o);
        break;
      case "columnar":
        drawColumnar(ctx, sp, st, h, spread, o);
        break;
      case "conical":
        drawConical(ctx, sp, st, h, spread, o);
        break;
      case "palm":
        drawPalm(ctx, sp, st, h, spread, o);
        break;
      case "banana":
        drawBanana(ctx, sp, st, h, spread, o);
        break;
      case "disc":
        drawDiscFlower(ctx, sp, st, h, spread, o);
        break;
      case "rose":
        drawRose(ctx, sp, st, h, spread, o);
        break;
      case "tulip":
        drawTulip(ctx, sp, st, h, spread, o);
        break;
      case "pom":
        drawPomFlower(ctx, sp, st, h, spread, o);
        break;
      case "spike":
        drawSpikeFlower(ctx, sp, st, h, spread, o);
        break;
      case "star":
        drawStarFlower(ctx, sp, st, h, spread, o);
        break;
      case "trumpet":
        drawTrumpetFlower(ctx, sp, st, h, spread, o);
        break;
      case "lotus":
        drawLotus(ctx, sp, st, h, spread, o);
        break;
      case "shrub":
        drawShrubPlant(ctx, sp, st, h, spread, o);
        break;
      case "fern":
        drawFern(ctx, sp, st, h, spread, o);
        break;
      case "bamboo":
        drawBamboo(ctx, sp, st, h, spread, o);
        break;
      case "bush":
        drawBush(ctx, sp, st, h, spread, o);
        break;
      case "cactus":
        drawCactus(ctx, sp, st, h, spread, o);
        break;
      case "rosette":
        drawRosette(ctx, sp, st, h, spread, o);
        break;
      case "sword":
        drawSword(ctx, sp, st, h, spread, o);
        break;
      case "crop":
        drawCrop(ctx, sp, st, h, spread, o);
        break;
      case "vine":
        drawVine(ctx, sp, st, h, spread, o);
        break;
      default:
        drawShrubPlant(ctx, sp, st, h, spread, o);
    }
  }
  ctx.restore();

  return { h, spread };
}


/* ------------------------------ scene layout ------------------------------- */

type Projector = (x: number, y: number, z: number) => { x: number; y: number; rz: number };

/** Zoom-to-fit constants: the walled plot fills most of the frame while sky, hills and meadow stay visible. */
const SCALE_X = 3.05;
const SCALE_Y = 2.7;
const MEADOW_HALF = 1.44;
const SHED_POS = { x: 1.22, z: -0.58 };

interface GardenLayout {
  k: number;
  lawnH: number;
  plazaR: number;
  pond: { x: number; z: number; rx: number; rz: number };
  beds: Array<{ x: number; z: number; w: number; d: number; seed: number }>;
  path: Array<{ x: number; z: number }>;
  stones: Array<{ x: number; z: number; a: number; R: number; p: number }>;
}

const PATH_CTRL = [
  { x: 0.84, z: 0.84 },
  { x: 0.6, z: 0.66 },
  { x: 0.34, z: 0.4 },
  { x: 0.12, z: 0.14 },
  { x: 0, z: 0 },
];

function buildLayout(b: number): GardenLayout {
  const k = b / 9;
  const ctrl = PATH_CTRL.map((p) => ({ x: p.x * b, z: p.z * b }));
  const path: Array<{ x: number; z: number }> = [];
  for (let i = 0; i <= 64; i++) path.push(splinePoint(ctrl, i / 64));
  const plazaR = 1.2 * k;
  const stones: GardenLayout["stones"] = [];
  const rnd = mulberry32(808);
  let accum = 0.35;
  let prev = path[0];
  for (let i = 1; i < path.length; i++) {
    const cur = path[i];
    accum += Math.hypot(cur.x - prev.x, cur.z - prev.z);
    if (accum >= 0.74) {
      accum = 0;
      if (Math.hypot(cur.x, cur.z) > plazaR + 0.4) {
        const ang = Math.atan2(cur.z - prev.z, cur.x - prev.x);
        const nx = -Math.sin(ang);
        const nz = Math.cos(ang);
        const jit = (rnd() - 0.5) * 0.34;
        stones.push({ x: cur.x + nx * jit, z: cur.z + nz * jit, a: (rnd() - 0.5) * 0.5, R: 0.32 + rnd() * 0.085, p: rnd() });
      }
    }
    prev = cur;
  }
  return {
    k,
    lawnH: b - 0.66 * k,
    plazaR,
    pond: { x: -0.56 * b, z: -0.56 * b, rx: 1.82 * k, rz: 1.42 * k },
    beds: [
      { x: 4.35 * k, z: -3.8 * k, w: 3.4, d: 2.25, seed: 1337 },
      { x: -3.8 * k, z: 4.35 * k, w: 3.4, d: 2.25, seed: 7331 },
    ],
    path,
    stones,
  };
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/** Rounded-square blob with a gentle organic wobble (world-plane coordinates). */
function roundBlobPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cz: number,
  half: number,
  wobble: number,
  phase: number,
  segs = 84,
) {
  ctx.beginPath();
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * TAU;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const ex = Math.sign(c) * Math.pow(Math.abs(c), 0.46);
    const ez = Math.sign(s) * Math.pow(Math.abs(s), 0.46);
    const m = 1 + wobble * (Math.sin(a * 3 + phase) * 0.6 + Math.sin(a * 5 + phase * 2.1) * 0.4);
    const x = cx + ex * half * m;
    const z = cz + ez * half * m;
    if (i === 0) ctx.moveTo(x, z);
    else ctx.lineTo(x, z);
  }
  ctx.closePath();
}

/** Organic pond / mud blob. */
function blobPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  wobble: number,
  phase: number,
  segs = 36,
) {
  ctx.beginPath();
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * TAU;
    const m = 1 + wobble * (Math.sin(a * 3 + phase) * 0.6 + Math.sin(a * 5 + phase * 2.3) * 0.4);
    const x = cx + Math.cos(a) * rx * m;
    const z = cz + Math.sin(a) * rz * m;
    if (i === 0) ctx.moveTo(x, z);
    else ctx.lineTo(x, z);
  }
  ctx.closePath();
}

/* --------------------------- ground-plane painting ------------------------- */

function paintStone(
  ctx: CanvasRenderingContext2D,
  x: number,
  z: number,
  R: number,
  a: number,
  parity: number,
  pal: PhasePalette,
  base = 1,
) {
  ctx.save();
  ctx.translate(x, z);
  ctx.rotate(a);
  ellipse(ctx, 0.06, 0.075, R * 1.02 * base, R * 0.84 * base, "rgba(8,14,8,0.24)");
  ellipse(ctx, 0, 0.035 * base, R * base, R * 0.8 * base, pal.stoneDark);
  ellipse(
    ctx,
    -0.02,
    -0.03 * base,
    R * 0.93 * base,
    R * 0.72 * base,
    parity > 0.55 ? mix(pal.stoneLight, pal.stoneDark, 0.3) : parity > 0.25 ? pal.stoneLight : mix(pal.stoneLight, pal.soilLight, 0.25),
  );
  ellipse(ctx, -R * 0.26, -R * 0.24 * base, R * 0.42 * base, R * 0.2 * base, "rgba(255,255,255,0.2)");
  ctx.restore();
}

function paintPlaza(ctx: CanvasRenderingContext2D, R: number, pal: PhasePalette, quality: number) {
  ellipse(ctx, 0.07, 0.09, R * 1.05, R * 0.99, "rgba(8,14,8,0.22)");
  ellipse(ctx, 0, 0.03, R * 1.02, R * 0.97, pal.stoneDark);
  const rnd = mulberry32(404);
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * TAU + 0.1 + (rnd() - 0.5) * 0.05;
    const a1 = ((i + 1) / n) * TAU - 0.06 + (rnd() - 0.5) * 0.05;
    const r0 = R * (0.34 + rnd() * 0.03);
    const r1 = R * (0.88 + rnd() * 0.07);
    ctx.beginPath();
    ctx.arc(0, 0, r1, a0, a1);
    ctx.arc(0, 0, r0, a1, a0, true);
    ctx.closePath();
    const tone = rnd();
    ctx.fillStyle =
      tone > 0.62 ? pal.stoneLight : tone > 0.3 ? mix(pal.stoneLight, pal.stoneDark, 0.24) : mix(pal.stoneLight, pal.soilLight, 0.22);
    ctx.fill();
    ctx.strokeStyle = rgba(pal.stoneDark, 0.4);
    ctx.lineWidth = 0.03;
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.lineWidth = 0.04;
    ctx.beginPath();
    ctx.arc(0, 0, r1 - 0.06, a0 + 0.06, a1 - 0.06);
    ctx.stroke();
  }
  ellipse(ctx, 0, 0.03, R * 0.36, R * 0.35, pal.stoneDark);
  ellipse(ctx, 0, 0, R * 0.32, R * 0.31, mix(pal.stoneLight, "#ffffff", 0.12));
  ellipse(ctx, -R * 0.08, -R * 0.09, R * 0.14, R * 0.1, "rgba(255,255,255,0.24)");
  if (quality >= 1) {
    for (let i = 0; i < 5; i++) {
      const a = i * 1.6 + 0.4;
      ellipse(ctx, Math.cos(a) * R * 0.97, Math.sin(a) * R * 0.97, 0.07, 0.05, pal.grassDark);
    }
  }
}

function paintBed(
  ctx: CanvasRenderingContext2D,
  bed: { x: number; z: number; w: number; d: number; seed: number },
  pal: PhasePalette,
  quality: number,
) {
  const { x, z, w, d, seed } = bed;
  const hw = w / 2;
  const hd = d / 2;
  const rnd = mulberry32(seed);
  rr(ctx, x - hw + 0.08, z - hd + 0.12, w, d, 0.16);
  ctx.fillStyle = "rgba(6,10,6,0.25)";
  ctx.fill();
  /* timber side then top */
  rr(ctx, x - hw, z - hd + 0.14, w, d, 0.16);
  ctx.fillStyle = pal.woodDark;
  ctx.fill();
  rr(ctx, x - hw, z - hd, w, d, 0.16);
  ctx.fillStyle = pal.wood;
  ctx.fill();
  ctx.strokeStyle = rgba(pal.woodDark, 0.9);
  ctx.lineWidth = 0.055;
  ctx.stroke();
  ctx.strokeStyle = rgba(pal.woodLight, 0.7);
  ctx.lineWidth = 0.045;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x - hw + 0.22, z - hd + 0.095);
  ctx.lineTo(x + hw - 0.22, z - hd + 0.095);
  ctx.stroke();
  ctx.strokeStyle = rgba(pal.woodDark, 0.45);
  ctx.lineWidth = 0.032;
  for (let px = x - hw + 0.62; px < x + hw - 0.35; px += 0.62) {
    ctx.beginPath();
    ctx.moveTo(px, z - hd + 0.02);
    ctx.lineTo(px, z - hd + 0.2);
    ctx.moveTo(px, z + hd - 0.2);
    ctx.lineTo(px, z + hd - 0.02);
    ctx.stroke();
  }
  /* tilled soil */
  const ins = 0.22;
  rr(ctx, x - hw + ins, z - hd + ins, w - ins * 2, d - ins * 2, 0.1);
  const sg = ctx.createLinearGradient(0, z - hd, 0, z + hd);
  sg.addColorStop(0, mix(pal.soilDark, pal.soilDeep, 0.25));
  sg.addColorStop(1, pal.soilDeep);
  ctx.fillStyle = sg;
  ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.28)";
  ctx.lineWidth = 0.07;
  ctx.stroke();
  if (quality >= 1) {
    const clods = quality === 2 ? 26 : 14;
    for (let i = 0; i < clods; i++) {
      const px = x - hw + ins + 0.15 + rnd() * (w - ins * 2 - 0.3);
      const pz = z - hd + ins + 0.12 + rnd() * (d - ins * 2 - 0.24);
      ellipse(
        ctx,
        px,
        pz,
        0.05 + rnd() * 0.04,
        0.035 + rnd() * 0.025,
        rnd() > 0.5 ? rgba(pal.soilLight, 0.4) : "rgba(0,0,0,0.22)",
      );
    }
  }
  /* furrows with chitted seedlings */
  for (let r = 0; r < 3; r++) {
    const fz = z - hd + ins + 0.2 + ((r + 0.5) / 3) * (d - ins * 2 - 0.32);
    ctx.strokeStyle = rgba(pal.soilLight, 0.34);
    ctx.lineWidth = 0.075;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x - hw + ins + 0.24, fz - 0.08);
    ctx.lineTo(x + hw - ins - 0.24, fz - 0.08);
    ctx.stroke();
    ctx.strokeStyle = "rgba(0,0,0,0.2)";
    ctx.lineWidth = 0.055;
    ctx.beginPath();
    ctx.moveTo(x - hw + ins + 0.24, fz + 0.02);
    ctx.lineTo(x + hw - ins - 0.24, fz + 0.02);
    ctx.stroke();
    const cols = 6;
    for (let c = 0; c < cols; c++) {
      const sx = x - hw + ins + 0.4 + (c / (cols - 1)) * (w - ins * 2 - 0.8) + (rnd() - 0.5) * 0.08;
      const sz = fz - 0.07 + (rnd() - 0.5) * 0.04;
      const leafCol = rnd() > 0.5 ? pal.grassEdge : pal.grassLight;
      ellipse(ctx, sx - 0.06, sz - 0.02, 0.08, 0.045, leafCol, -0.45);
      ellipse(ctx, sx + 0.06, sz - 0.02, 0.08, 0.045, mix(leafCol, pal.grassDark, 0.3), 0.45);
      ellipse(ctx, sx, sz - 0.04, 0.028, 0.028, rgba("#ffffff", 0.3));
    }
  }
}

function paintPond(
  ctx: CanvasRenderingContext2D,
  pond: { x: number; z: number; rx: number; rz: number },
  pal: PhasePalette,
  quality: number,
) {
  const { x, z, rx, rz } = pond;
  const rnd = mulberry32(555);
  /* damp bank */
  blobPath(ctx, x, z, rx + 0.3, rz + 0.26, 0.06, 0.6);
  ctx.fillStyle = mix(pal.soilDark, pal.soilDeep, 0.35);
  ctx.fill();
  ctx.strokeStyle = rgba(pal.soilDeep, 0.5);
  ctx.lineWidth = 0.07;
  ctx.stroke();
  /* water */
  blobPath(ctx, x, z, rx, rz, 0.07, 0.6);
  const wg = ctx.createRadialGradient(x - rx * 0.28, z - rz * 0.3, rx * 0.06, x, z, rx * 1.08);
  wg.addColorStop(0, pal.waterLight);
  wg.addColorStop(0.52, mix(pal.waterLight, pal.waterDark, 0.6));
  wg.addColorStop(1, pal.waterDark);
  ctx.fillStyle = wg;
  ctx.fill();
  ctx.strokeStyle = rgba(pal.waterEdge, 0.55);
  ctx.lineWidth = 0.055;
  ctx.stroke();
  /* inner bank shadow + ripples */
  ctx.save();
  blobPath(ctx, x, z, rx, rz, 0.07, 0.6);
  ctx.clip();
  ctx.strokeStyle = rgba(pal.soilDeep, 0.42);
  ctx.lineWidth = 0.34;
  blobPath(ctx, x + 0.02, z + 0.2, rx, rz, 0.07, 0.6);
  ctx.stroke();
  const ripples = quality === 0 ? 2 : 4;
  for (let i = 0; i < ripples; i++) {
    const f = 0.3 + i * 0.14;
    ctx.strokeStyle = rgba("#ffffff", 0.16);
    ctx.lineWidth = 0.035;
    ctx.beginPath();
    ctx.ellipse(x - rx * (0.24 - i * 0.07), z - rz * (0.26 - i * 0.045), rx * f, rz * f * 0.72, 0.1, Math.PI * 1.02, Math.PI * 1.72);
    ctx.stroke();
  }
  ctx.restore();
  /* shoreline stones */
  const stones = quality === 0 ? 7 : 12;
  for (let i = 0; i < stones; i++) {
    const a = (i / stones) * TAU + 0.3 + (rnd() - 0.5) * 0.18;
    const sx = x + Math.cos(a) * (rx + 0.06 + (rnd() - 0.5) * 0.12);
    const sz = z + Math.sin(a) * (rz + 0.04 + (rnd() - 0.5) * 0.1);
    paintStone(ctx, sx, sz, 0.14 + rnd() * 0.1, rnd() * 0.8, rnd(), pal, 0.92);
  }
  /* lily pads with a couple of water lilies */
  const pads = quality === 0 ? 3 : quality === 1 ? 5 : 7;
  for (let i = 0; i < pads; i++) {
    const a = rnd() * TAU;
    const rr2 = Math.sqrt(rnd()) * 0.72;
    const px = x + Math.cos(a) * rx * rr2 * 0.86;
    const pz = z + Math.sin(a) * rz * rr2 * 0.82;
    const pr = 0.17 + rnd() * 0.11;
    const notch = rnd() * TAU;
    ellipse(ctx, px + 0.02, pz + 0.035, pr, pr * 0.86, rgba(pal.soilDeep, 0.3));
    ellipse(ctx, px, pz, pr, pr * 0.8, i % 3 === 0 ? pal.grassDark : mix(pal.grassDark, pal.grassLight, 0.45));
    ellipse(ctx, px - pr * 0.1, pz - pr * 0.08, pr * 0.8, pr * 0.62, i % 2 === 0 ? pal.grassLight : pal.grassEdge);
    ctx.fillStyle = mix(pal.waterLight, pal.waterDark, 0.45);
    ctx.beginPath();
    ctx.moveTo(px, pz);
    ctx.arc(px, pz, pr * 0.98, notch - 0.22, notch + 0.22);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = rgba(pal.grassDark, 0.5);
    ctx.lineWidth = 0.025;
    ctx.beginPath();
    ctx.moveTo(px, pz);
    ctx.lineTo(px + Math.cos(notch + Math.PI) * pr * 0.7, pz + Math.sin(notch + Math.PI) * pr * 0.56);
    ctx.stroke();
    if (i < 2 && quality >= 1) {
      const fr = pr * 0.52;
      for (let p = 0; p < 6; p++) {
        const pa = (p / 6) * TAU + i;
        ellipse(
          ctx,
          px + Math.cos(pa) * fr * 0.6,
          pz - fr * 0.3 + Math.sin(pa) * fr * 0.5,
          fr * 0.56,
          fr * 0.34,
          i === 0 ? "#f7c7dc" : "#fbe9f0",
          pa,
        );
      }
      ellipse(ctx, px, pz - fr * 0.3, fr * 0.32, fr * 0.28, "#f5d45a");
    }
  }
  if (quality >= 1) {
    ellipse(ctx, x - rx * 0.45, z - rz * 0.42, rx * 0.22, rz * 0.09, rgba("#ffffff", 0.25), 0.15);
  }
}

/** Paints the entire garden slab — soil rim, mown lawn, path, patio, beds and pond — in ground-plane space. */
function paintSlabGround(
  ctx: CanvasRenderingContext2D,
  pal: PhasePalette,
  b: number,
  L: GardenLayout,
  quality: number,
) {
  const { k, lawnH, plazaR, pond, beds, stones, path } = L;
  const hOut = b - 0.05 * k;

  /* soil slab with a stepped 3D lip along the near edges */
  rr(ctx, -hOut, -hOut + 0.24 * k, hOut * 2, hOut * 2, 0.95 * k);
  ctx.fillStyle = pal.soilDeep;
  ctx.fill();
  rr(ctx, -hOut, -hOut + 0.11 * k, hOut * 2, hOut * 2, 0.95 * k);
  ctx.fillStyle = mix(pal.soilDark, pal.soilDeep, 0.55);
  ctx.fill();
  rr(ctx, -hOut, -hOut, hOut * 2, hOut * 2, 0.95 * k);
  const soilGrad = ctx.createLinearGradient(0, -hOut, 0, hOut);
  soilGrad.addColorStop(0, pal.soilLight);
  soilGrad.addColorStop(0.45, pal.soilDark);
  soilGrad.addColorStop(1, mix(pal.soilDark, pal.soilDeep, 0.4));
  ctx.fillStyle = soilGrad;
  ctx.fill();
  ctx.strokeStyle = rgba(pal.soilDeep, 0.65);
  ctx.lineWidth = 0.075;
  ctx.stroke();

  /* clods & pebbles on the exposed earth rim */
  if (quality >= 1) {
    const rnd = mulberry32(777);
    const rim = (b - lawnH) / 2 + 0.05;
    const count = quality === 2 ? 46 : 24;
    for (let i = 0; i < count; i++) {
      const a = rnd() * TAU;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const ex = Math.sign(c) * Math.pow(Math.abs(c), 0.46);
      const ez = Math.sign(s) * Math.pow(Math.abs(s), 0.46);
      const off = lawnH + rim + (rnd() - 0.5) * rim * 0.9;
      ellipse(
        ctx,
        ex * off + (rnd() - 0.5) * 0.2,
        ez * off + (rnd() - 0.5) * 0.2,
        0.05 + rnd() * 0.07,
        0.035 + rnd() * 0.04,
        rnd() > 0.5 ? rgba(pal.soilLight, 0.55) : rgba(pal.soilDeep, 0.6),
      );
    }
  }

  /* lawn */
  rr(ctx, -lawnH, -lawnH, lawnH * 2, lawnH * 2, 0.68 * k);
  const lawnGrad = ctx.createLinearGradient(0, -lawnH, 0, lawnH);
  lawnGrad.addColorStop(0, pal.grassLight);
  lawnGrad.addColorStop(0.55, pal.grassDark);
  lawnGrad.addColorStop(1, mix(pal.grassDark, pal.grassLight, 0.2));
  ctx.fillStyle = lawnGrad;
  ctx.fill();

  ctx.save();
  ctx.clip();

  /* mowing stripes, cut on a gentle diagonal for a crafted lawn */
  ctx.save();
  ctx.rotate(-0.46);
  const stripeW = 1.45 * k;
  const stripeExt = lawnH * 1.75;
  for (let i = 0, zz = -stripeExt; zz < stripeExt; zz += stripeW, i++) {
    ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.055)" : "rgba(0,0,0,0.05)";
    ctx.fillRect(-stripeExt, zz, stripeExt * 2, stripeW);
  }
  ctx.restore();
  /* warm sun patch on the upper-left lawn */
  const sunPatch = ctx.createRadialGradient(-lawnH * 0.28, -lawnH * 0.34, lawnH * 0.05, -lawnH * 0.28, -lawnH * 0.34, lawnH * 0.9);
  sunPatch.addColorStop(0, "rgba(255,250,200,0.13)");
  sunPatch.addColorStop(1, "rgba(255,250,200,0)");
  ctx.fillStyle = sunPatch;
  ctx.fillRect(-lawnH, -lawnH, lawnH * 2, lawnH * 2);

  /* soft shade gathering at the near edge of the lawn */
  const edgeShade = ctx.createLinearGradient(0, lawnH * 0.58, 0, lawnH);
  edgeShade.addColorStop(0, "rgba(0,0,0,0)");
  edgeShade.addColorStop(1, "rgba(0,0,0,0.13)");
  ctx.fillStyle = edgeShade;
  ctx.fillRect(-lawnH, lawnH * 0.58, lawnH * 2, lawnH * 0.42);

  /* grass blade speckle */
  const speckN = quality === 0 ? 60 : quality === 1 ? 120 : 190;
  const srnd = mulberry32(2024);
  for (let i = 0; i < speckN; i++) {
    const sx = (srnd() * 2 - 1) * lawnH * 0.97;
    const sz = (srnd() * 2 - 1) * lawnH * 0.97;
    ctx.strokeStyle = srnd() > 0.5 ? rgba(pal.grassEdge, 0.36) : rgba(pal.grassDark, 0.42);
    ctx.lineWidth = 0.035 + srnd() * 0.03;
    ctx.lineCap = "round";
    const ll = 0.12 + srnd() * 0.1;
    ctx.beginPath();
    ctx.moveTo(sx, sz);
    ctx.lineTo(sx + (srnd() - 0.5) * 0.1, sz - ll);
    ctx.stroke();
  }

  /* soft clumps of longer grass for depth */
  const crnd = mulberry32(5150);
  const clumps = quality === 0 ? 12 : quality === 1 ? 26 : 40;
  for (let i = 0; i < clumps; i++) {
    const cx = (crnd() * 2 - 1) * lawnH * 0.94;
    const cz = (crnd() * 2 - 1) * lawnH * 0.94;
    if (onLawnFeature(cx, cz, L)) continue;
    const cs = (0.55 + crnd() * 0.6) * k;
    const blades = quality === 0 ? 4 : 7;
    for (let bl = 0; bl < blades; bl++) {
      const ba = -Math.PI / 2 + (bl - (blades - 1) / 2) * 0.24 + (crnd() - 0.5) * 0.14;
      const len = (0.26 + crnd() * 0.2) * cs;
      ctx.strokeStyle = rgba(
        bl % 3 === 0 ? pal.grassLight : bl % 2 === 0 ? pal.grassEdge : pal.grassDark,
        0.42,
      );
      ctx.lineWidth = Math.max(0.5, 0.022 * k);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(cx + (crnd() - 0.5) * 0.06 * cs, cz + (crnd() - 0.5) * 0.03 * cs);
      ctx.quadraticCurveTo(
        cx + Math.cos(ba) * len * 0.55,
        cz + Math.sin(ba) * len * 0.7,
        cx + Math.cos(ba) * len,
        cz + Math.sin(ba) * len,
      );
      ctx.stroke();
    }
  }

  /* a ribbon of small flowers hugging the lawn edge */
  const brnd = mulberry32(3312);
  const borderBlooms = quality === 0 ? 10 : quality === 1 ? 20 : 32;
  for (let i = 0; i < borderBlooms; i++) {
    const a = (i / borderBlooms) * TAU + brnd() * 0.12;
    const rad = lawnH * (0.87 + brnd() * 0.09);
    const bx = Math.cos(a) * rad;
    const bz = Math.sin(a) * rad;
    if (onLawnFeature(bx, bz, L)) continue;
    const raw = ["#fff8e8", "#ffe07a", "#f49ac1", "#cbb6f2"][i % 4];
    const col = pal.night ? mix(raw, pal.skyTop, 0.5) : raw;
    const bs = (0.6 + brnd() * 0.5) * k;
    const bh = 0.1 * bs;
    ctx.strokeStyle = rgba(pal.grassDark, 0.7);
    ctx.lineWidth = Math.max(0.5, 0.03 * k);
    ctx.beginPath();
    ctx.moveTo(bx, bz);
    ctx.lineTo(bx, bz - bh);
    ctx.stroke();
    if (quality >= 1) {
      for (let p = 0; p < 5; p++) {
        const pa = (p / 5) * TAU + i;
        ellipse(ctx, bx + Math.cos(pa) * 0.05 * bs, bz - bh + Math.sin(pa) * 0.04 * bs, 0.045 * bs, 0.034 * bs, col);
      }
      ellipse(ctx, bx, bz - bh, 0.026 * bs, 0.022 * bs, pal.night ? mix("#f5b83a", pal.skyTop, 0.3) : "#f5b83a");
    } else {
      ellipse(ctx, bx, bz - bh, 0.06 * bs, 0.05 * bs, col);
    }
  }

  /* dew glints catching the light */
  if (quality >= 2) {
    const drnd = mulberry32(8181);
    for (let i = 0; i < 40; i++) {
      const dx = (drnd() * 2 - 1) * lawnH * 0.93;
      const dz = (drnd() * 2 - 1) * lawnH * 0.93;
      if (onLawnFeature(dx, dz, L)) continue;
      ellipse(ctx, dx, dz, 0.035, 0.022, "rgba(255,255,255,0.28)");
    }
  }

  /* stepping-stone path from the front entrance to the central patio */
  for (const st of stones) paintStone(ctx, st.x, st.z, st.R, st.a, st.p, pal);
  paintPlaza(ctx, plazaR, pal, quality);

  /* raised beds */
  for (const bed of beds) paintBed(ctx, bed, pal, quality);

  /* pond */
  paintPond(ctx, pond, pal, quality);

  /* clipped path scatter accents: tiny fallen petals / daisies on the patio edge */
  if (quality >= 2) {
    const prnd = mulberry32(9091);
    for (let i = 0; i < 14; i++) {
      const a = prnd() * TAU;
      const rr2 = plazaR * (0.4 + prnd() * 0.75);
      ellipse(ctx, Math.cos(a) * rr2, Math.sin(a) * rr2, 0.05, 0.035, rgba(prnd() > 0.5 ? "#fff1c9" : "#ffd9e6", 0.8), prnd() * TAU);
    }
  }

  ctx.restore();

  /* crisp lawn border */
  rr(ctx, -lawnH, -lawnH, lawnH * 2, lawnH * 2, 0.68 * k);
  ctx.strokeStyle = rgba(pal.grassEdge, 0.5);
  ctx.lineWidth = 0.07;
  ctx.stroke();
  /* unused path variable guard */
  void path;
}


/* --------------------------- fence, reeds, shed ---------------------------- */

function drawFence(
  ctx: CanvasRenderingContext2D,
  project: Projector,
  scale: number,
  b: number,
  k: number,
  pal: PhasePalette,
  quality: number,
) {
  const edge = b - 0.24 * k;
  const end = 0.5 * b;
  const picketH = 0.94;
  const step = 0.44;
  const count = Math.max(4, Math.round((end + edge) / step));
  /* two rails, drawn along both back edges */
  for (const railY of [0.3, 0.64]) {
    for (const axis of [0, 1] as const) {
      const a = axis === 0 ? project(-edge, railY, -edge) : project(-edge, railY, -edge);
      const e = axis === 0 ? project(-edge, railY, end) : project(end, railY, -edge);
      ctx.strokeStyle = pal.woodDark;
      ctx.lineWidth = Math.max(2, 0.07 * scale);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(e.x, e.y);
      ctx.stroke();
      ctx.strokeStyle = rgba(pal.woodLight, 0.5);
      ctx.lineWidth = Math.max(1, 0.026 * scale);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y - 1);
      ctx.lineTo(e.x, e.y - 1);
      ctx.stroke();
    }
  }
  const pw = Math.max(2.6, 0.17 * k * scale);
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const along = -edge + (end + edge) * t;
    for (const axis of [0, 1]) {
      if (axis === 1 && i === 0) continue; /* corner picket drawn once */
      const wx = axis === 0 ? -edge : along;
      const wz = axis === 0 ? along : -edge;
      const base = project(wx, 0, wz);
      const top = project(wx, picketH, wz);
      const height = base.y - top.y;
      const cap = pw * 0.78;
      const body = i % 3 === 0 ? pal.wood : i % 3 === 1 ? pal.woodLight : mix(pal.wood, pal.woodLight, 0.45);
      ctx.beginPath();
      ctx.moveTo(base.x - pw / 2, base.y);
      ctx.lineTo(base.x - pw / 2, top.y + cap);
      ctx.lineTo(base.x, top.y);
      ctx.lineTo(base.x + pw / 2, top.y + cap);
      ctx.lineTo(base.x + pw / 2, base.y);
      ctx.closePath();
      ctx.fillStyle = body;
      ctx.fill();
      /* shaded right face */
      ctx.fillStyle = rgba(pal.woodDark, 0.36);
      ctx.fillRect(base.x + pw * 0.08, top.y + cap * 0.72, pw * 0.42, Math.max(0, height - cap * 0.72));
      /* sunlit edge */
      ctx.fillStyle = rgba("#ffffff", pal.night ? 0.07 : 0.22);
      ctx.fillRect(base.x - pw * 0.42, top.y + cap, Math.max(1, pw * 0.15), Math.max(0, height - cap - 1));
      /* soft outline */
      ctx.strokeStyle = rgba(pal.woodDark, 0.5);
      ctx.lineWidth = 1;
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(base.x - pw / 2, base.y);
      ctx.lineTo(base.x - pw / 2, top.y + cap);
      ctx.lineTo(base.x, top.y);
      ctx.lineTo(base.x + pw / 2, top.y + cap);
      ctx.lineTo(base.x + pw / 2, base.y);
      ctx.stroke();
      /* base grass tuft on high quality */
      if (quality >= 2 && i % 2 === 0) {
        ctx.fillStyle = rgba(pal.grassDark, 0.5);
        ellipse(ctx, base.x, base.y + 0.5, pw * 0.9, Math.max(1, pw * 0.3), rgba(pal.grassDark, 0.45));
      }
    }
  }
}

function drawReeds(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  k: number,
  pal: PhasePalette,
  rnd: () => number,
  quality: number,
) {
  const stems = quality === 0 ? 4 : 7;
  for (let i = 0; i < stems; i++) {
    const bx = x + (rnd() - 0.5) * 0.62 * k * scale;
    const hh = (0.5 + rnd() * 0.55) * k * scale;
    const lean = (rnd() - 0.5) * 0.5 * k * scale;
    const col = i % 2 === 0 ? pal.grassEdge : pal.grassDark;
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1.2, 0.045 * k * scale);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(bx, y);
    ctx.quadraticCurveTo(bx + lean * 0.25, y - hh * 0.6, bx + lean, y - hh);
    ctx.stroke();
    /* two narrow leaf blades */
    for (let l = 0; l < 2; l++) {
      const side = l === 0 ? -1 : 1;
      ctx.strokeStyle = rgba(pal.grassLight, 0.85);
      ctx.lineWidth = Math.max(1, 0.034 * k * scale);
      ctx.beginPath();
      ctx.moveTo(bx, y - hh * (0.12 + l * 0.1));
      ctx.quadraticCurveTo(bx + side * 0.24 * k * scale, y - hh * 0.72, bx + side * 0.44 * k * scale + lean * 0.3, y - hh * 0.84);
      ctx.stroke();
    }
    /* cattail */
    if (i % 2 === 0) {
      const hx = bx + lean;
      const hy = y - hh;
      ellipse(ctx, hx, hy - 0.2 * k * scale, Math.max(1.8, 0.065 * k * scale), Math.max(3.6, 0.22 * k * scale), pal.woodDark);
      ellipse(ctx, hx - 0.02 * k * scale, hy - 0.24 * k * scale, Math.max(0.8, 0.02 * k * scale), Math.max(1.6, 0.12 * k * scale), rgba(pal.woodLight, 0.7));
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(1, 0.03 * k * scale);
      ctx.beginPath();
      ctx.moveTo(hx, hy - 0.4 * k * scale);
      ctx.lineTo(hx + lean * 0.12, hy - 0.52 * k * scale);
      ctx.stroke();
    }
  }
}

/** A small clapboard garden shed with a shingled gable roof, door, window and flower box. */
function drawShed(
  ctx: CanvasRenderingContext2D,
  project: Projector,
  wx: number,
  wz: number,
  k: number,
  pal: PhasePalette,
) {
  const hw = 1.42 * k;
  const hd = 1.12 * k;
  const wallH = 1.74 * k;
  const roofH = 0.94 * k;
  const ov = 0.2 * k;
  const P = (dx: number, y: number, dz: number) => project(wx + dx, y, wz + dz);
  const pxPerWorld = P(0, 0, 0).y - P(0, 1, 0).y;
  if (pxPerWorld <= 0.5) return;

  /* gravel apron + drop shadow */
  const pad = [P(-hw - 0.35 * k, 0, -hd - 0.3 * k), P(hw + 0.4 * k, 0, -hd - 0.3 * k), P(hw + 0.45 * k, 0, hd + 0.42 * k), P(-hw - 0.4 * k, 0, hd + 0.42 * k)];
  ctx.fillStyle = rgba(pal.pathDark, 0.85);
  ctx.beginPath();
  ctx.moveTo(pad[0].x, pad[0].y + 2);
  for (let i = 1; i < 4; i++) ctx.lineTo(pad[i].x, pad[i].y + 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = rgba(pal.pathLight, 0.55);
  ctx.beginPath();
  ctx.moveTo(pad[0].x, pad[0].y - 1);
  for (let i = 1; i < 4; i++) ctx.lineTo(pad[i].x, pad[i].y - 1);
  ctx.closePath();
  ctx.fill();

  const wallDefs = [
    { a: { x: -hw, z: -hd }, b: { x: hw, z: -hd }, kind: "back" as const },
    { a: { x: hw, z: -hd }, b: { x: hw, z: hd }, kind: "right" as const },
    { a: { x: hw, z: hd }, b: { x: -hw, z: hd }, kind: "front" as const },
    { a: { x: -hw, z: hd }, b: { x: -hw, z: -hd }, kind: "left" as const },
  ];
  const walls = wallDefs.map((w) => ({ ...w, rz: (P(w.a.x, 0, w.a.z).rz + P(w.b.x, 0, w.b.z).rz) / 2 }));
  walls.sort((u, v) => u.rz - v.rz);

  for (const w of walls) {
    const near = w.rz > 0;
    const b0 = P(w.a.x, 0, w.a.z);
    const b1 = P(w.b.x, 0, w.b.z);
    const t0 = P(w.a.x, wallH, w.a.z);
    const t1 = P(w.b.x, wallH, w.b.z);
    ctx.beginPath();
    ctx.moveTo(b0.x, b0.y);
    ctx.lineTo(b1.x, b1.y);
    ctx.lineTo(t1.x, t1.y);
    ctx.lineTo(t0.x, t0.y);
    ctx.closePath();
    ctx.fillStyle = near ? pal.wall : pal.wallDark;
    ctx.fill();
    /* clapboards + board seams */
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = rgba(pal.wallDark, near ? 0.4 : 0.55);
    ctx.lineWidth = 1;
    for (const f of [0.28, 0.56, 0.82]) {
      ctx.beginPath();
      ctx.moveTo(b0.x + (t0.x - b0.x) * f, b0.y + (t0.y - b0.y) * f);
      ctx.lineTo(b1.x + (t1.x - b1.x) * f, b1.y + (t1.y - b1.y) * f);
      ctx.stroke();
    }
    ctx.strokeStyle = rgba(pal.wallDark, near ? 0.2 : 0.3);
    for (let i = 1; i < 6; i++) {
      const f = i / 6;
      ctx.beginPath();
      ctx.moveTo(b0.x + (b1.x - b0.x) * f, b0.y + (b1.y - b0.y) * f);
      ctx.lineTo(t0.x + (t1.x - t0.x) * f, t0.y + (t1.y - t0.y) * f);
      ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = rgba(pal.woodDark, 0.5);
    ctx.lineWidth = 1.4;
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(b0.x, b0.y);
    ctx.lineTo(b1.x, b1.y);
    ctx.lineTo(t1.x, t1.y);
    ctx.lineTo(t0.x, t0.y);
    ctx.closePath();
    ctx.stroke();
    /* corner board */
    ctx.strokeStyle = pal.woodLight;
    ctx.lineWidth = Math.max(1.6, 0.05 * k * pxPerWorld);
    ctx.beginPath();
    ctx.moveTo(t0.x, t0.y);
    ctx.lineTo(b0.x, b0.y);
    ctx.stroke();

    if (w.kind === "right" || w.kind === "left") {
      const sideX = w.kind === "right" ? hw : -hw;
      const ridge = P(sideX, wallH + roofH, 0);
      ctx.beginPath();
      ctx.moveTo(t0.x, t0.y);
      ctx.lineTo(t1.x, t1.y);
      ctx.lineTo(ridge.x, ridge.y);
      ctx.closePath();
      ctx.fillStyle = near ? pal.wall : pal.wallDark;
      ctx.fill();
      ctx.strokeStyle = rgba(pal.woodDark, 0.5);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      if (near) {
        /* round gable window */
        const gx = (t0.x + t1.x) / 2;
        const r = Math.max(3, 0.19 * k * pxPerWorld);
        const gy = (t0.y + t1.y) / 2 - r * 0.55;
        if (pal.night) ellipse(ctx, gx, gy, r * 2, r * 2, rgba(pal.glow, 0.2));
        ellipse(ctx, gx, gy, r * 1.24, r * 1.24, pal.woodLight);
        ellipse(ctx, gx, gy, r, r, pal.night ? pal.glow : pal.glass);
        ctx.strokeStyle = pal.woodDark;
        ctx.lineWidth = Math.max(1, r * 0.2);
        ctx.beginPath();
        ctx.moveTo(gx - r, gy);
        ctx.lineTo(gx + r, gy);
        ctx.moveTo(gx, gy - r);
        ctx.lineTo(gx, gy + r);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(gx, gy, r, 0, TAU);
        ctx.stroke();
      }
    }

    if (w.kind === "front" && near) {
      /* door */
      const dc = 0.2 * k;
      const dhalf = 0.56 * k;
      const dh = 1.3 * k;
      const d0 = P(dc - dhalf, 0.02, hd);
      const d1 = P(dc + dhalf, 0.02, hd);
      const dt0 = P(dc - dhalf, dh, hd);
      const dt1 = P(dc + dhalf, dh, hd);
      ctx.beginPath();
      ctx.moveTo(d0.x, d0.y);
      ctx.lineTo(d1.x, d1.y);
      ctx.lineTo(dt1.x, dt1.y);
      ctx.lineTo(dt0.x, dt0.y);
      ctx.closePath();
      ctx.fillStyle = pal.woodDark;
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = rgba(pal.wood, 0.55);
      ctx.lineWidth = 1;
      for (const f of [0.34, 0.67]) {
        const p0 = P(dc - dhalf + 2 * dhalf * f, 0, hd);
        const p1 = P(dc - dhalf + 2 * dhalf * f, dh, hd);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = pal.woodLight;
      ctx.lineWidth = Math.max(1.3, 0.05 * k * pxPerWorld);
      ctx.stroke();
      const knob = P(dc + dhalf * 0.62, 0.64 * k, hd);
      ellipse(ctx, knob.x, knob.y, Math.max(1.4, 0.045 * k * pxPerWorld), Math.max(1.4, 0.045 * k * pxPerWorld), pal.woodLight);
      /* window beside the door */
      const wc = -0.74 * k;
      const wh = 0.34 * k;
      const wy0 = 0.84 * k;
      const wy1 = 1.4 * k;
      const wa = P(wc - wh, wy0, hd);
      const wb = P(wc + wh, wy0, hd);
      const wc2 = P(wc + wh, wy1, hd);
      const wd2 = P(wc - wh, wy1, hd);
      if (pal.night) ellipse(ctx, (wa.x + wc2.x) / 2, (wa.y + wc2.y) / 2, 0.55 * k * pxPerWorld, 0.36 * k * pxPerWorld, rgba(pal.glow, 0.18));
      ctx.beginPath();
      ctx.moveTo(wa.x, wa.y);
      ctx.lineTo(wb.x, wb.y);
      ctx.lineTo(wc2.x, wc2.y);
      ctx.lineTo(wd2.x, wd2.y);
      ctx.closePath();
      ctx.fillStyle = pal.night ? pal.glow : pal.glass;
      ctx.fill();
      ctx.strokeStyle = pal.woodLight;
      ctx.lineWidth = Math.max(1.4, 0.05 * k * pxPerWorld);
      ctx.stroke();
      ctx.strokeStyle = pal.woodDark;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo((wa.x + wd2.x) / 2, (wa.y + wd2.y) / 2);
      ctx.lineTo((wb.x + wc2.x) / 2, (wb.y + wc2.y) / 2);
      ctx.moveTo((wa.x + wb.x) / 2, (wa.y + wb.y) / 2);
      ctx.lineTo((wd2.x + wc2.x) / 2, (wd2.y + wc2.y) / 2);
      ctx.stroke();
      /* flower box */
      const fb0 = P(wc - wh - 0.05 * k, wy0 - 0.11 * k, hd + 0.04 * k);
      const fb1 = P(wc + wh + 0.05 * k, wy0 - 0.11 * k, hd + 0.04 * k);
      const ft0 = P(wc - wh - 0.05 * k, wy0 + 0.02 * k, hd + 0.04 * k);
      const ft1 = P(wc + wh + 0.05 * k, wy0 + 0.02 * k, hd + 0.04 * k);
      ctx.beginPath();
      ctx.moveTo(fb0.x, fb0.y);
      ctx.lineTo(fb1.x, fb1.y);
      ctx.lineTo(ft1.x, ft1.y);
      ctx.lineTo(ft0.x, ft0.y);
      ctx.closePath();
      ctx.fillStyle = pal.woodDark;
      ctx.fill();
      ctx.strokeStyle = rgba(pal.woodLight, 0.7);
      ctx.lineWidth = 1;
      ctx.stroke();
      const frnd = mulberry32(31337);
      for (let i = 0; i < 8; i++) {
        const t = (i + 0.5) / 8;
        const fx = fb0.x + (fb1.x - fb0.x) * t + (frnd() - 0.5) * 2;
        const fy = fb0.y + (fb1.y - fb0.y) * t + (frnd() - 0.5) * 2;
        ellipse(ctx, fx, fy - 1.6, Math.max(1.5, 0.07 * k * pxPerWorld), Math.max(1.5, 0.06 * k * pxPerWorld), pal.grassEdge);
        ellipse(ctx, fx, fy - 2.6, Math.max(1.5, 0.06 * k * pxPerWorld), Math.max(1.4, 0.055 * k * pxPerWorld), i % 3 === 0 ? "#f7a8c4" : i % 3 === 1 ? "#ffd76a" : "#fff3e0");
      }
    }
  }

  /* roof slopes, far first */
  const eaveY = wallH - 0.04 * k;
  const ridgeY = wallH + roofH;
  const roofDefs = [
    { z: -hd - ov, near: false },
    { z: hd + ov, near: true },
  ].map((s) => ({ ...s, rz: (P(0, eaveY, s.z).rz + P(0, ridgeY, 0).rz) / 2 }));
  roofDefs.sort((u, v) => u.rz - v.rz);
  for (const s of roofDefs) {
    const e0 = P(-hw - ov, eaveY, s.z);
    const e1 = P(hw + ov, eaveY, s.z);
    const r0 = P(-hw - ov, ridgeY, 0);
    const r1 = P(hw + ov, ridgeY, 0);
    ctx.beginPath();
    ctx.moveTo(e0.x, e0.y);
    ctx.lineTo(e1.x, e1.y);
    ctx.lineTo(r1.x, r1.y);
    ctx.lineTo(r0.x, r0.y);
    ctx.closePath();
    const base = s.near ? pal.roof : pal.roofDark;
    ctx.fillStyle = base;
    ctx.fill();
    ctx.save();
    ctx.clip();
    const courses = 4;
    /* dashed shingle courses */
    ctx.strokeStyle = rgba(shade(base, -0.3), 0.5);
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 3]);
    for (let c = 1; c < courses; c++) {
      const f = c / courses;
      ctx.beginPath();
      ctx.moveTo(e0.x + (r0.x - e0.x) * f, e0.y + (r0.y - e0.y) * f);
      ctx.lineTo(e1.x + (r1.x - e1.x) * f, e1.y + (r1.y - e1.y) * f);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    /* staggered shingle tabs */
    ctx.strokeStyle = rgba(shade(base, 0.26), 0.42);
    for (let c = 0; c < courses; c++) {
      const f0 = c / courses;
      const f1 = (c + 1) / courses;
      const lx0 = e0.x + (r0.x - e0.x) * f0;
      const ly0 = e0.y + (r0.y - e0.y) * f0;
      const lx1 = e0.x + (r0.x - e0.x) * f1;
      const ly1 = e0.y + (r0.y - e0.y) * f1;
      const rx0 = e1.x + (r1.x - e1.x) * f0;
      const ry0 = e1.y + (r1.y - e1.y) * f0;
      const rx1 = e1.x + (r1.x - e1.x) * f1;
      const ry1 = e1.y + (r1.y - e1.y) * f1;
      for (let i = 1; i < 9; i++) {
        const g = (i + (c % 2 === 0 ? 0 : 0.5)) / 9;
        ctx.beginPath();
        ctx.moveTo(lx0 + (rx0 - lx0) * g, ly0 + (ry0 - ly0) * g);
        ctx.lineTo(lx1 + (rx1 - lx1) * g, ly1 + (ry1 - ly1) * g);
        ctx.stroke();
      }
    }
    /* sunlit left half */
    const lg = ctx.createLinearGradient(e0.x, 0, e1.x, 0);
    lg.addColorStop(0, "rgba(255,255,255,0.12)");
    lg.addColorStop(0.45, "rgba(255,255,255,0)");
    lg.addColorStop(1, "rgba(0,0,0,0.12)");
    ctx.fillStyle = lg;
    ctx.fillRect(Math.min(e0.x, r0.x, e1.x, r1.x) - 2, Math.min(e0.y, r0.y, e1.y, r1.y) - 2, Math.abs(e1.x - e0.x) + 8, Math.abs(r0.y - e0.y) + 60);
    ctx.restore();
    ctx.strokeStyle = s.near ? shade(pal.roof, 0.22) : rgba(pal.roofDark, 0.8);
    ctx.lineWidth = Math.max(1.6, 0.055 * k * pxPerWorld);
    ctx.lineJoin = "round";
    ctx.stroke();
  }
  /* ridge cap */
  const rl = P(-hw - ov, ridgeY, 0);
  const rr3 = P(hw + ov, ridgeY, 0);
  ctx.strokeStyle = shade(pal.roof, -0.32);
  ctx.lineWidth = Math.max(2, 0.1 * k * pxPerWorld);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(rl.x, rl.y);
  ctx.lineTo(rr3.x, rr3.y);
  ctx.stroke();
  ctx.strokeStyle = shade(pal.roof, 0.28);
  ctx.lineWidth = Math.max(1, 0.04 * k * pxPerWorld);
  ctx.beginPath();
  ctx.moveTo(rl.x, rl.y - 1);
  ctx.lineTo(rr3.x, rr3.y - 1);
  ctx.stroke();
}

/* ------------------- surrounding meadow: trees & tufts --------------------- */

interface OuterTree {
  id: string;
  nx: number;
  nz: number;
  scale: number;
  seed: number;
}

const OUTER_TREES: OuterTree[] = (() => {
  const rnd = mulberry32(9871);
  const ids = [
    "oak",
    "neem",
    "mango",
    "banyan",
    "eucalyptus",
    "pine",
    "jacaranda",
    "gulmohar",
    "willow",
    "cherry",
    "spruce",
    "maple",
    "peepal",
    "guava",
    "lemon",
    "cypress",
    "ashoka",
    "coconut",
    "papaya",
    "banana",
    "pomegranate",
    "chikoo",
    "areca",
  ];
  const out: OuterTree[] = [];
  let tries = 0;
  while (out.length < 18 && tries < 700) {
    tries++;
    const side = Math.floor(rnd() * 4);
    const along = (rnd() * 2 - 1) * 1.24;
    const off = 1.07 + rnd() * 0.26;
    let nx: number;
    let nz: number;
    if (side === 0) {
      nx = off;
      nz = along;
    } else if (side === 1) {
      nx = -off;
      nz = along;
    } else if (side === 2) {
      nx = along;
      nz = off;
    } else {
      nx = along;
      nz = -off;
    }
    if (Math.hypot(nx, nz) > 1.68) continue;
    if (Math.hypot(nx - SHED_POS.x, nz - SHED_POS.z) < 0.48) continue;
    if (out.some((t) => Math.hypot(t.nx - nx, t.nz - nz) < 0.36)) continue;
    out.push({
      id: ids[Math.floor(rnd() * ids.length)],
      nx,
      nz,
      scale: 0.58 + rnd() * 0.26,
      seed: rnd(),
    });
  }
  return out;
})();

interface MeadowSpeck {
  nx: number;
  nz: number;
  s: number;
  kind: number; /* 0 grass, 1 pale flower, 2 warm flower, 3 pink flower */
}

const MEADOW_SPECKS: MeadowSpeck[] = (() => {
  const rnd = mulberry32(6061);
  const out: MeadowSpeck[] = [];
  let tries = 0;
  while (out.length < 120 && tries < 800) {
    tries++;
    const nx = (rnd() * 2 - 1) * 1.38;
    const nz = (rnd() * 2 - 1) * 1.38;
    const cheb = Math.max(Math.abs(nx), Math.abs(nz));
    if (cheb < 1.05) continue;
    if (cheb > 1.36) continue;
    if (Math.hypot(nx - SHED_POS.x, nz - SHED_POS.z) < 0.24) continue;
    const kindRoll = rnd();
    out.push({
      nx,
      nz,
      s: 0.6 + rnd() * 0.9,
      kind: kindRoll > 0.86 ? (kindRoll > 0.95 ? 3 : kindRoll > 0.91 ? 2 : 1) : 0,
    });
  }
  return out;
})();

interface LawnSpeck {
  x: number;
  z: number;
  s: number;
  kind: number;
  hue: number;
}

const LAWN_SPECKS: LawnSpeck[] = (() => {
  const rnd = mulberry32(3131);
  return Array.from({ length: 84 }, () => {
    const roll = rnd();
    return {
      x: rnd() * 2 - 1,
      z: rnd() * 2 - 1,
      s: 0.65 + rnd() * 0.8,
      kind: roll > 0.87 ? 1 : 0,
      hue: rnd(),
    };
  });
})();

const PETALS = (() => {
  const rnd = mulberry32(505);
  return Array.from({ length: 14 }, () => ({
    x: rnd(),
    y: 0.16 + rnd() * 0.66,
    sp: 0.000016 + rnd() * 0.00002,
    ph: rnd() * 12,
    s: 1.3 + rnd() * 1.8,
    c: rnd(),
  }));
})();

/** Whether a lawn tuft at world (x, z) collides with path, patio, beds or pond. */
function onLawnFeature(x: number, z: number, L: GardenLayout): boolean {
  const { plazaR, pond, beds, path } = L;
  if (Math.hypot(x, z) < plazaR + 0.42) return true;
  const pdx = (x - pond.x) / (pond.rx + 0.42);
  const pdz = (z - pond.z) / (pond.rz + 0.38);
  if (pdx * pdx + pdz * pdz < 1) return true;
  for (const bed of beds) {
    if (Math.abs(x - bed.x) < bed.w / 2 + 0.3 && Math.abs(z - bed.z) < bed.d / 2 + 0.3) return true;
  }
  for (const pt of path) {
    if (Math.hypot(x - pt.x, z - pt.z) < 0.58) return true;
  }
  return false;
}


/* ------------------------------- backdrop -------------------------------- */

function hillY(base: number, amp: number, offset: number, x: number): number {
  return base - Math.sin(x * 0.006 + offset) * amp - Math.sin(x * 0.013 + offset * 2) * amp * 0.4;
}

interface Star {
  x: number;
  y: number;
  r: number;
  tw: number;
}
interface Cloud {
  x: number;
  y: number;
  s: number;
  v: number;
}
interface Firefly {
  x: number;
  z: number;
  p: number;
  s: number;
}

function paintBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  pal: PhasePalette,
  phase: Phase,
  time: number,
  quality: number,
  stars: Star[],
  clouds: Cloud[],
) {
  /* sky */
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.72);
  sky.addColorStop(0, pal.skyTop);
  sky.addColorStop(0.52, pal.skyMid);
  sky.addColorStop(1, pal.skyBottom);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  /* stars */
  if (pal.night) {
    const n = quality === 0 ? 44 : stars.length;
    for (let i = 0; i < n; i++) {
      const s = stars[i];
      const a = 0.4 + 0.5 * Math.sin(time * 0.0015 + s.tw);
      ctx.globalAlpha = Math.max(0.1, a);
      ctx.fillStyle = i % 9 === 0 ? "#ffe9c4" : "#eaf1ff";
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h * 0.62, s.r * (i % 9 === 0 ? 1.25 : 1), 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /* sun by day, glowing moon by night */
  const sunX =
    phase === "sunrise" ? w * 0.17 : phase === "sunset" ? w * 0.83 : phase === "day" ? w * 0.78 : w * 0.8;
  const sunY = phase === "day" ? h * 0.13 : phase === "night" ? h * 0.15 : h * 0.3;
  const halo = ctx.createRadialGradient(sunX, sunY, 2, sunX, sunY, h * 0.36);
  halo.addColorStop(0, pal.sunGlow);
  halo.addColorStop(0.45, rgba(pal.sun, pal.night ? 0.1 : 0.14));
  halo.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, w, h);
  const sunR = h * (phase === "night" ? 0.04 : 0.05);
  ellipse(ctx, sunX, sunY, sunR, sunR, pal.sun);
  if (phase === "night") {
    ellipse(ctx, sunX + sunR * 0.42, sunY - sunR * 0.28, sunR * 0.88, sunR * 0.88, pal.skyTop);
  } else if (phase === "day") {
    ellipse(ctx, sunX - sunR * 0.3, sunY - sunR * 0.3, sunR * 0.46, sunR * 0.42, "rgba(255,255,255,0.5)");
  }

  /* drifting clouds */
  if (quality >= 1) {
    const cloudCol = pal.night ? "#7f95cc" : phase === "day" ? "#ffffff" : "#ffe3d1";
    const litCol = pal.night ? "#a9bce8" : phase === "day" ? "#ffffff" : "#fff3e4";
    for (const c of clouds) {
      const cx = (((c.x + time * 0.0000055 * c.v) % 1.24) - 0.12) * w;
      const cy = c.y * h;
      const cs = c.s * h * 0.038;
      ctx.globalAlpha = pal.night ? 0.2 : phase === "day" ? 0.72 : 0.6;
      ellipse(ctx, cx - cs * 1.5, cy + cs * 0.2, cs * 1.5, cs * 0.62, cloudCol);
      ellipse(ctx, cx + cs * 1.4, cy + cs * 0.26, cs * 1.7, cs * 0.6, cloudCol);
      ellipse(ctx, cx - cs * 0.4, cy - cs * 0.1, cs * 1.25, cs * 0.84, litCol);
      ellipse(ctx, cx + cs * 0.55, cy - cs * 0.32, cs * 1.0, cs * 0.82, litCol);
      ellipse(ctx, cx - cs * 0.1, cy + cs * 0.24, cs * 2.4, cs * 0.6, cloudCol);
    }
    ctx.globalAlpha = 1;
  }

  /* layered distant hills */
  const ridge = (baseY: number, amp: number, offset: number, color: string, from = 0) => {
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, hillY(baseY, amp, offset, 0));
    for (let x = from; x <= w + 16; x += 12) ctx.lineTo(x, hillY(baseY, amp, offset, x));
    ctx.lineTo(w + 16, h);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  };
  ridge(h * 0.5, h * 0.06, 1.2, pal.hillFar);
  ridge(h * 0.575, h * 0.05, 2.3, mix(pal.hillFar, pal.hillNear, 0.55));
  /* soft mist between ridges */
  if (quality >= 1) {
    const mist = ctx.createLinearGradient(0, h * 0.48, 0, h * 0.66);
    mist.addColorStop(0, rgba(pal.skyBottom, 0));
    mist.addColorStop(0.5, rgba(pal.skyBottom, pal.night ? 0.08 : 0.24));
    mist.addColorStop(1, rgba(pal.skyBottom, 0));
    ctx.fillStyle = mist;
    ctx.fillRect(0, h * 0.48, w, h * 0.18);
  }
  /* distant tree line fringes on the near ridge */
  ridge(h * 0.645, h * 0.04, 3.1, pal.hillNear, -20);
  const trnd = mulberry32(4711);
  const bump = quality === 0 ? 18 : 12;
  for (let x = -bump; x <= w + bump; x += bump) {
    const y = hillY(h * 0.645, h * 0.04, 3.1, x) + 3;
    const s = h * (0.014 + trnd() * 0.014);
    ellipse(ctx, x + trnd() * bump * 0.5, y - s * 0.4, s * 0.95, s * 1.25, mix(pal.treeline, pal.hillNear, 0.25));
  }
}

/* ------------------------- meadow surrounding the plot -------------------- */

function paintMeadow(ctx: CanvasRenderingContext2D, b: number, pal: PhasePalette) {
  const half = b * MEADOW_HALF;
  rr(ctx, -half, -half, half * 2, half * 2, half * 0.58);
  const g = ctx.createLinearGradient(0, -half, 0, half);
  g.addColorStop(0, mix(pal.meadowLight, pal.skyBottom, 0.24));
  g.addColorStop(0.34, pal.meadowLight);
  g.addColorStop(1, pal.meadowDark);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.save();
  ctx.clip();
  /* dappled sunlight pools */
  const pools: Array<[number, number, number]> = [
    [-0.62, -0.78, 0.82],
    [0.86, 0.08, 0.7],
    [-0.1, 0.96, 0.62],
    [0.42, -0.9, 0.5],
  ];
  for (const [px, pz, pr] of pools) {
    const rg = ctx.createRadialGradient(px * b, pz * b, 0.05 * b, px * b, pz * b, pr * b);
    rg.addColorStop(0, pal.night ? "rgba(120,170,255,0.06)" : "rgba(255,247,190,0.12)");
    rg.addColorStop(1, "rgba(255,247,190,0)");
    ctx.fillStyle = rg;
    ctx.fillRect(-half, -half, half * 2, half * 2);
  }
  /* far field banding */
  const band = 1.45 * (b / 9) + 0.55;
  for (let zz = -half, i = 0; zz < half; zz += band, i++) {
    ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.045)";
    ctx.fillRect(-half, zz, half * 2, band);
  }
  /* a sweep of darker older grass along the far edge */
  const far = ctx.createLinearGradient(0, -half, 0, -half * 0.42);
  far.addColorStop(0, rgba(pal.meadowDark, 0.42));
  far.addColorStop(1, rgba(pal.meadowDark, 0));
  ctx.fillStyle = far;
  ctx.fillRect(-half, -half, half * 2, half * 0.6);
  ctx.restore();
  rr(ctx, -half, -half, half * 2, half * 2, half * 0.58);
  ctx.strokeStyle = rgba(pal.meadowDark, 0.45);
  ctx.lineWidth = 0.2;
  ctx.stroke();
}

function paintMeadowSpecks(ctx: CanvasRenderingContext2D, b: number, pal: PhasePalette, quality: number) {
  const dim = (c: string, amt = 0.42) => (pal.night ? mix(c, pal.skyTop, amt) : c);
  const k = b / 9;
  for (let i = 0; i < MEADOW_SPECKS.length; i++) {
    const spk = MEADOW_SPECKS[i];
    if (quality === 0 && i % 2 === 1) continue;
    const x = spk.nx * b;
    const z = spk.nz * b;
    const s = spk.s * (0.72 + k * 0.3);
    const hgt = (0.2 + spk.s * 0.14) * k;
    if (spk.kind === 0) {
      /* grass tuft */
      ctx.strokeStyle = rgba(i % 3 === 0 ? pal.grassEdge : i % 3 === 1 ? pal.meadowDark : pal.meadowLight, 0.8);
      ctx.lineWidth = 0.045 * k + 0.015;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x - 0.07 * s, z);
      ctx.lineTo(x - 0.15 * s, z - hgt);
      ctx.moveTo(x, z);
      ctx.lineTo(x + 0.02 * s, z - hgt * 1.25);
      ctx.moveTo(x + 0.08 * s, z);
      ctx.lineTo(x + 0.17 * s, z - hgt * 0.86);
      ctx.stroke();
    } else {
      /* meadow wildflower */
      const col =
        spk.kind === 1 ? dim("#f7f4ff") : spk.kind === 2 ? dim("#ffd166") : dim("#f49ac1");
      ctx.strokeStyle = rgba(pal.meadowDark, 0.85);
      ctx.lineWidth = 0.04 * k + 0.015;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x, z);
      ctx.quadraticCurveTo(x + 0.04 * s, z - hgt * 0.5, x + 0.02 * s, z - hgt * 0.9);
      ctx.stroke();
      const fx = x + 0.02 * s;
      const fz = z - hgt * 0.9;
      const fr = 0.085 * s * k + 0.035;
      if (quality >= 1) {
        for (let p = 0; p < 5; p++) {
          const pa = (p / 5) * TAU + i;
          ellipse(ctx, fx + Math.cos(pa) * fr * 0.62, fz + Math.sin(pa) * fr * 0.5, fr * 0.56, fr * 0.42, col);
        }
        ellipse(ctx, fx, fz, fr * 0.34, fr * 0.3, dim("#f5c542", 0.3));
      } else {
        ellipse(ctx, fx, fz, fr * 0.86, fr * 0.7, col);
      }
      /* companion blooms so wildflowers gather in little clumps */
      if (quality >= 1) {
        for (let c = 1; c <= 2; c++) {
          const ca = spk.s * 9 + c * 2.4;
          const cxp = fx + Math.cos(ca) * 0.18 * s;
          const czp = fz + Math.sin(ca) * 0.13 * s;
          const cr = fr * (0.6 + c * 0.09);
          ctx.strokeStyle = rgba(pal.meadowDark, 0.7);
          ctx.lineWidth = Math.max(0.5, 0.03 * k);
          ctx.beginPath();
          ctx.moveTo(cxp, czp + hgt * 0.9);
          ctx.lineTo(cxp, czp);
          ctx.stroke();
          for (let p = 0; p < 5; p++) {
            const pa = (p / 5) * TAU + c + i;
            ellipse(ctx, cxp + Math.cos(pa) * cr * 0.6, czp + Math.sin(pa) * cr * 0.5, cr * 0.52, cr * 0.4, col);
          }
          ellipse(ctx, cxp, czp, cr * 0.3, cr * 0.26, dim("#f5c542", 0.3));
        }
      }
    }
  }
}

/** Wildflower drifts, tonal grass patches and low shrubs on the surrounding meadow. */
function paintMeadowPatches(
  ctx: CanvasRenderingContext2D,
  b: number,
  pal: PhasePalette,
  quality: number,
) {
  const half = b * MEADOW_HALF;
  const k = b / 9;
  const lawnH = b - 0.66 * k;
  const rnd = mulberry32(6123);
  ctx.save();
  rr(ctx, -half, -half, half * 2, half * 2, half * 0.58);
  ctx.clip();

  /* broad tonal drifts, layered ellipses so the meadow is not a flat wash */
  const drifts = quality === 0 ? 8 : quality === 1 ? 14 : 20;
  for (let i = 0; i < drifts; i++) {
    const a = rnd() * TAU;
    const dist = lawnH + 0.5 + rnd() * (half - lawnH - 0.7);
    const x = Math.cos(a) * dist;
    const z = Math.sin(a) * dist * 0.94;
    const r = (0.5 + rnd() * 0.8) * b * 0.24;
    const col = i % 2 === 0 ? pal.meadowLight : pal.meadowDark;
    ellipse(ctx, x, z, r, r * 0.72, rgba(col, 0.13));
    ellipse(ctx, x, z, r * 0.68, r * 0.5, rgba(col, 0.1));
  }

  /* wildflower drifts in loose colour clumps */
  const patches = quality === 0 ? 4 : quality === 1 ? 8 : 12;
  const bloomCols = ["#fdf6ff", "#ffe27a", "#f6a8c8", "#c9b6f5", "#ff9e7a"];
  for (let i = 0; i < patches; i++) {
    const a = rnd() * TAU;
    const dist = lawnH + 0.9 + rnd() * (half - lawnH - 1.2);
    const cx = Math.cos(a) * dist;
    const cz = Math.sin(a) * dist * 0.92;
    const raw = bloomCols[i % bloomCols.length];
    const bloom = pal.night ? mix(raw, pal.skyTop, 0.42) : raw;
    const count = 5 + Math.floor(rnd() * 5);
    const spread = (0.5 + rnd() * 0.7) * k;
    for (let f = 0; f < count; f++) {
      const fa = rnd() * TAU;
      const fd = Math.sqrt(rnd()) * spread;
      const fx = cx + Math.cos(fa) * fd;
      const fz = cz + Math.sin(fa) * fd * 0.7;
      const hgt = (0.12 + rnd() * 0.14) * k;
      ctx.strokeStyle = rgba(pal.meadowDark, 0.7);
      ctx.lineWidth = Math.max(0.5, 0.03 * k);
      ctx.beginPath();
      ctx.moveTo(fx, fz);
      ctx.lineTo(fx, fz - hgt);
      ctx.stroke();
      const fr = (0.05 + rnd() * 0.04) * k;
      const fy = fz - hgt;
      if (quality >= 1) {
        for (let p = 0; p < 5; p++) {
          const pa = (p / 5) * TAU + f;
          ellipse(ctx, fx + Math.cos(pa) * fr * 0.6, fy + Math.sin(pa) * fr * 0.5, fr * 0.56, fr * 0.42, bloom);
        }
        ellipse(ctx, fx, fy, fr * 0.34, fr * 0.3, pal.night ? mix("#f5c542", pal.skyTop, 0.35) : "#f5c542");
      } else {
        ellipse(ctx, fx, fy, fr * 0.85, fr * 0.68, bloom);
      }
    }
  }

  /* shaggy grass along the far edge of the meadow */
  const fringe = quality === 0 ? 40 : quality === 1 ? 90 : 150;
  for (let i = 0; i < fringe; i++) {
    const x = (rnd() * 2 - 1) * half * 0.97;
    const z = -half * (0.62 + rnd() * 0.34);
    const hgt = (0.12 + rnd() * 0.2) * k;
    ctx.strokeStyle = rgba(i % 3 === 0 ? pal.grassEdge : pal.meadowDark, 0.4);
    ctx.lineWidth = Math.max(0.5, 0.035 * k);
    ctx.beginPath();
    ctx.moveTo(x, z);
    ctx.lineTo(x + (rnd() - 0.5) * 0.12 * k, z - hgt);
    ctx.stroke();
  }

  /* low shrubs dotted around the tree ring */
  if (quality >= 1) {
    const shrubs = quality === 1 ? 5 : 9;
    for (let i = 0; i < shrubs; i++) {
      const a = rnd() * TAU;
      const rad = b * (0.72 + rnd() * 0.18);
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad * 0.92;
      if (Math.abs(x) > half * 0.92 || Math.abs(z) > half * 0.92) continue;
      const s = (0.55 + rnd() * 0.5) * k;
      ellipse(ctx, x + 0.04 * s, z + 0.05 * s, 0.36 * s, 0.18 * s, rgba(pal.meadowDark, 0.5));
      for (let l = 0; l < 5; l++) {
        const la = (l / 5) * TAU + rnd() * 0.5;
        ellipse(
          ctx,
          x + Math.cos(la) * 0.2 * s,
          z + Math.sin(la) * 0.15 * s - 0.14 * s,
          0.26 * s,
          0.2 * s,
          mix(l % 2 === 0 ? pal.meadowLight : pal.grassDark, pal.meadowDark, 0.25),
          la,
        );
      }
    }
  }
  ctx.restore();
}

function paintLawnDetails(
  ctx: CanvasRenderingContext2D,
  b: number,
  L: GardenLayout,
  pal: PhasePalette,
  quality: number,
) {
  const { lawnH, k } = L;
  const dim = (c: string) => (pal.night ? mix(c, pal.grassDark, 0.5) : c);
  ctx.save();
  rr(ctx, -lawnH, -lawnH, lawnH * 2, lawnH * 2, 0.68 * k);
  ctx.clip();
  const n = quality === 0 ? 30 : quality === 1 ? 58 : LAWN_SPECKS.length;
  for (let i = 0; i < n; i++) {
    const spk = LAWN_SPECKS[i];
    const x = spk.x * lawnH * 0.94;
    const z = spk.z * lawnH * 0.94;
    if (onLawnFeature(x, z, L)) continue;
    const s = (0.7 + spk.s * 0.6) * k;
    if (spk.kind === 1) {
      /* tiny daisy or buttercup */
      const fx = x + 0.04 * s;
      const fz = z - 0.08 * s;
      ctx.strokeStyle = rgba(pal.grassDark, 0.8);
      ctx.lineWidth = 0.035 * k + 0.012;
      ctx.beginPath();
      ctx.moveTo(x, z);
      ctx.lineTo(fx, fz);
      ctx.stroke();
      const col = dim(spk.hue > 0.5 ? "#fff8e8" : "#ffe07a");
      if (quality >= 1) {
        for (let p = 0; p < 5; p++) {
          const pa = (p / 5) * TAU + spk.hue * 6;
          ellipse(ctx, fx + Math.cos(pa) * 0.06 * s, fz + Math.sin(pa) * 0.048 * s, 0.05 * s, 0.036 * s, col);
        }
        ellipse(ctx, fx, fz, 0.03 * s, 0.026 * s, dim("#f5b83a"));
      } else {
        ellipse(ctx, fx, fz, 0.075 * s, 0.06 * s, col);
      }
    } else {
      /* clover / grass tuft */
      const col = spk.hue > 0.5 ? pal.grassEdge : pal.grassDark;
      for (let p = 0; p < 3; p++) {
        const pa = -Math.PI / 2 + (p - 1) * 0.62;
        ellipse(ctx, x + Math.cos(pa) * 0.055 * s, z + Math.sin(pa) * 0.05 * s, 0.045 * s, 0.03 * s, col, pa);
      }
      /* a couple of fine blades so tufts do not read as blobs up close */
      ctx.strokeStyle = rgba(col, 0.75);
      ctx.lineWidth = Math.max(0.5, 0.02 * k);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x - 0.04 * s, z + 0.02 * s);
      ctx.lineTo(x - 0.09 * s, z - 0.12 * s);
      ctx.moveTo(x + 0.05 * s, z + 0.02 * s);
      ctx.lineTo(x + 0.1 * s, z - 0.1 * s);
      ctx.stroke();
      if (quality >= 2) ellipse(ctx, x - 0.03 * s, z - 0.03 * s, 0.032 * s, 0.02 * s, rgba(pal.grassLight, 0.7), -0.5);
    }
  }
  ctx.restore();
}

/* ----------------------- shared types of the component -------------------- */

export type GardenTool = "inspect" | "plant" | "move";

interface Props {
  plants: Plant[];
  settings: GardenSettings;
  bound: number;
  themeDark: boolean;
  growthBlocked: boolean;
  tool: GardenTool;
  plantSpeciesId: string;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onPlantAt: (x: number, z: number) => void;
  onMovePlant: (id: string, x: number, z: number) => void;
}

interface Hit {
  id: string;
  x: number;
  y: number;
  r: number;
}

const ZOOM_MIN = 0.6;
const ZOOM_MAX = 2.6;

function qualityLevel(q: GardenSettings["quality"], autoDpr: number): { level: number; dpr: number } {
  if (q === "low") return { level: 0, dpr: 1 };
  if (q === "medium") return { level: 1, dpr: Math.min(autoDpr, 1.5) };
  if (q === "high") return { level: 2, dpr: Math.min(autoDpr, 2) };
  return { level: autoDpr >= 1.5 ? 2 : 1, dpr: Math.min(autoDpr, 1.75) };
}

interface Actor {
  rz: number;
  draw: () => void;
}

interface SceneArgs {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  dpr: number;
  phase: Phase;
  pal: PhasePalette;
  time: number;
  cam: { yaw: number; zoom: number; panX: number; panY: number };
  bound: number;
  plants: Plant[];
  selectedId: string | null;
  hoverId: string | null;
  preview: { id: string; x: number; z: number } | null;
  plantTool: boolean;
  quality: number;
  reducedMotion: boolean;
  themeDark: boolean;
  blocked: boolean;
  stars: Star[];
  clouds: Cloud[];
  fireflies: Firefly[];
  hits: Hit[];
}

/* Keep newly planted flowers and trees out of the pond. */
function plantableSpot(x: number, z: number, b: number): { x: number; z: number } {
  const L = buildLayout(b);
  let pos = clampPlantPosition(x, z, b);
  const rx = L.pond.rx + 0.55;
  const rz = L.pond.rz + 0.5;
  for (let i = 0; i < 10; i++) {
    const dx = (pos.x - L.pond.x) / rx;
    const dz = (pos.z - L.pond.z) / rz;
    if (dx * dx + dz * dz >= 1) break;
    pos = clampPlantPosition(pos.x * 0.8, pos.z * 0.8, b);
  }
  return pos;
}

/* --------------------------------- frame ---------------------------------- */

function renderGarden(A: SceneArgs) {
  const { ctx, w, h, dpr, pal, phase, time, cam, bound: b, plants, quality, reducedMotion } = A;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = 1;

  paintBackdrop(ctx, w, h, pal, phase, time, quality, A.stars, A.clouds);

  /* projection */
  const baseScale = Math.min(w / (SCALE_X * b), h / (SCALE_Y * b));
  const scale = baseScale * cam.zoom;
  const cx = w / 2 + cam.panX;
  const cy = h / 2 + cam.panY;
  const cosY = Math.cos(cam.yaw);
  const sinY = Math.sin(cam.yaw);
  const project: Projector = (x, y, z) => {
    const rx = x * cosY - z * sinY;
    const rz = x * sinY + z * cosY;
    return { x: cx + rx * scale, y: cy + (rz * ISO_Y - y) * scale, rz };
  };
  const L = buildLayout(b);
  const k = L.k;

  /* ground plane (world units): meadow, then the garden slab */
  ctx.save();
  ctx.setTransform(dpr * scale * cosY, dpr * scale * sinY * ISO_Y, -dpr * scale * sinY, dpr * scale * cosY * ISO_Y, dpr * cx, dpr * cy);
  paintMeadow(ctx, b, pal);
  paintMeadowPatches(ctx, b, pal, quality);
  paintMeadowSpecks(ctx, b, pal, quality);
  paintSlabGround(ctx, pal, b, L, quality);
  paintLawnDetails(ctx, b, L, pal, quality);
  ctx.restore();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  /* boundary hint while planting */
  if (A.plantTool) {
    const ring = project(0, 0, 0);
    const radius = Math.max(0, (b - 1.2) * scale);
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.setLineDash([7, 7]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(ring.x, ring.y, radius, radius * ISO_Y, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  /* ------------------------- upright actors, depth sorted ------------------ */
  const actors: Actor[] = [];

  /* back fence along the two far edges */
  {
    const edge = b - 0.24 * k;
    const end = 0.5 * b;
    const corner = project(-edge, 0, -edge).rz;
    const endA = project(-edge, 0, end).rz;
    const endB = project(end, 0, -edge).rz;
    actors.push({
      rz: (corner + endA + endB) / 3,
      draw: () => drawFence(ctx, project, scale, b, k, pal, quality),
    });
  }

  /* shed on the side meadow */
  {
    const sx = SHED_POS.x * b;
    const sz = SHED_POS.z * b;
    const p = project(sx, 0, sz);
    actors.push({ rz: p.rz, draw: () => drawShed(ctx, project, sx, sz, k, pal) });
  }

  /* reeds around the pond */
  {
    const spots: Array<[number, number, number]> = [
      [-2.62, 1.0, 11],
      [-0.46, 1.0, 23],
      [Math.PI, 1.02, 37],
    ];
    for (const [ang, rim, seed] of spots) {
      const rx = L.pond.x + Math.cos(ang) * L.pond.rx * rim;
      const rzp = L.pond.z + Math.sin(ang) * L.pond.rz * rim;
      const p = project(rx, 0, rzp);
      actors.push({
        rz: p.rz - 0.02,
        draw: () => drawReeds(ctx, p.x, p.y, scale, k, pal, mulberry32(seed), quality),
      });
    }
  }

  /* tree line on the surrounding meadow */
  {
    const total = quality === 0 ? 12 : OUTER_TREES.length;
    for (let i = 0; i < total; i++) {
      const tr = OUTER_TREES[i];
      const sp = getSpecies(tr.id);
      if (!sp) continue;
      const wx = tr.nx * b;
      const wz = tr.nz * b;
      const p = project(wx, 0, wz);
      const sway = reducedMotion ? 0 : Math.sin(time * 0.0009 + tr.seed * 17 + i) * 0.014;
      actors.push({
        rz: p.rz,
        draw: () => {
          drawPlant(ctx, sp, sp.monthsToMature, {
            px: p.x,
            py: p.y,
            s: scale,
            plantScale: tr.scale,
            seed: tr.seed,
            sway,
            t: time,
            phase,
            quality,
          });
        },
      });
    }
  }

  /* the user's plants */
  const hits: Hit[] = [];
  for (const plant of plants) {
    const moved = A.preview && A.preview.id === plant.id ? A.preview : plant;
    const sp = getSpecies(plant.speciesId);
    if (!sp) continue;
    const p = project(moved.x, 0, moved.z);
    actors.push({
      rz: p.rz,
      draw: () => {
        const isSelected = A.selectedId === plant.id;
        const isHover = A.hoverId === plant.id;
        const moving = !!A.preview && A.preview.id === plant.id;
        if (isSelected || isHover || moving) {
          const ringPx = Math.max(20, sp.spread * scale * 0.46);
          ctx.save();
          if (isSelected) {
            ellipse(ctx, p.x, p.y, ringPx, ringPx * ISO_Y, "rgba(255,255,255,0.12)");
          }
          ctx.strokeStyle = isSelected ? "rgba(255,255,255,0.95)" : "rgba(255,255,255,0.55)";
          ctx.lineWidth = isSelected ? 2.5 : 1.5;
          ctx.setLineDash(isSelected ? [] : [4, 4]);
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, ringPx, ringPx * ISO_Y, 0, 0, TAU);
          ctx.stroke();
          ctx.restore();
        }
        const seed = plant.rotation + plant.scale * 0.37;
        const sway = reducedMotion
          ? 0
          : Math.sin(time * 0.0011 + seed * 5.3 + plant.x) * 0.022 + (moving ? Math.sin(time * 0.006) * 0.02 : 0);
        const info = drawPlant(ctx, sp, plant.monthsGrown, {
          px: p.x,
          py: p.y,
          s: scale,
          plantScale: plant.scale,
          seed,
          sway,
          t: time,
          phase,
          quality,
        });
        const hitR = Math.max(20, Math.max(info.spread * 0.62, info.h * 0.32));
        hits.push({ id: plant.id, x: p.x, y: p.y - Math.max(8, info.h * 0.35), r: hitR });
      },
    });
  }

  actors.sort((u, v) => u.rz - v.rz);
  for (const actor of actors) actor.draw();
  A.hits.push(...hits);

  /* ambient tint + vignette (screen space) */
  if (pal.ambient !== "rgba(255,255,255,0)") {
    ctx.fillStyle = pal.ambient;
    ctx.fillRect(0, 0, w, h);
  }
  const vig = ctx.createRadialGradient(w / 2, h * 0.48, Math.min(w, h) * 0.38, w / 2, h * 0.5, Math.max(w, h) * 0.76);
  vig.addColorStop(0, "rgba(0,0,0,0)");
  vig.addColorStop(1, A.themeDark ? "rgba(0,0,0,0.36)" : "rgba(10,25,20,0.2)");
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  /* drifting petals in daylight */
  if (!reducedMotion && quality >= 1 && !pal.night && phase !== "sunrise" && time > 0) {
    for (let i = 0; i < PETALS.length; i++) {
      const p = PETALS[i];
      if (i % 3 === 2 && phase === "sunset") continue;
      const px = (((p.x + time * 0.000012 * (0.5 + p.sp * 24000)) % 1.16) + 1.16) % 1.16 * w - w * 0.08;
      const py = ((p.y + Math.sin(time * 0.0005 + p.ph) * 0.022 + time * 0.000007) % 1) * h * 0.9;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(time * 0.0006 * (i % 2 === 0 ? 1 : -1) + p.ph);
      ctx.globalAlpha = phase === "sunset" ? 0.55 : 0.72;
      ellipse(ctx, 0, 0, p.s * 1.5, p.s * 0.72, p.c > 0.5 ? "#fff4e6" : "#ffd3e2");
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  /* fireflies at night */
  if (pal.night && quality >= 1) {
    const count = quality === 2 ? A.fireflies.length : 8;
    for (let i = 0; i < count; i++) {
      const f = A.fireflies[i];
      const fx = f.x * w + Math.sin(time * 0.0006 * f.s + f.p) * 26;
      const fy = h * (0.38 + f.z * 0.44) + Math.cos(time * 0.0009 * f.s + f.p) * 18;
      const a = Math.max(0, 0.32 + 0.5 * Math.sin(time * 0.003 * f.s + f.p * 2));
      const fr = 9 * f.s;
      const g = ctx.createRadialGradient(fx, fy, 0, fx, fy, fr);
      g.addColorStop(0, `rgba(255,236,150,${a})`);
      g.addColorStop(0.35, `rgba(255,222,120,${a * 0.45})`);
      g.addColorStop(1, "rgba(255,236,150,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(fx, fy, fr, 0, TAU);
      ctx.fill();
      ellipse(ctx, fx, fy, 1.4 * f.s, 1.4 * f.s, `rgba(255,250,210,${Math.min(1, a + 0.25)})`);
    }
  }

  /* paused badge */
  if (A.blocked) {
    ctx.save();
    ctx.globalAlpha = 0.92;
    const bw = 168;
    const bh = 28;
    const bx = w / 2 - bw / 2;
    const by = 12;
    ctx.fillStyle = "rgba(15,23,20,0.66)";
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 14);
    ctx.fill();
    ctx.fillStyle = "#ffe2a8";
    ctx.font = "600 12px ui-sans-serif, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Growth paused · recover first", w / 2, by + bh / 2 + 0.5);
    ctx.restore();
  }
}

/* -------------------------------- component ------------------------------- */

export function GardenCanvas({
  plants,
  settings,
  bound,
  themeDark,
  growthBlocked,
  tool,
  plantSpeciesId,
  selectedId,
  onSelect,
  onPlantAt,
  onMovePlant,
}: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const stateRef = useRef({ plants, settings, bound, themeDark, growthBlocked, tool, plantSpeciesId, selectedId });
  stateRef.current = { plants, settings, bound, themeDark, growthBlocked, tool, plantSpeciesId, selectedId };
  const cbRef = useRef({ onSelect, onPlantAt, onMovePlant });
  cbRef.current = { onSelect, onPlantAt, onMovePlant };

  const camRef = useRef({ yaw: Math.PI / 4, zoom: 1, panX: 0, panY: 0 });
  const hitsRef = useRef<Hit[]>([]);
  const hoverRef = useRef<string | null>(null);
  const previewRef = useRef<{ id: string; x: number; z: number } | null>(null);
  const sizeRef = useRef({ w: 0, h: 0 });
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const dragRef = useRef<
    | { kind: "pan"; startX: number; startY: number; panX: number; panY: number; moved: boolean; sx: number; sy: number }
    | { kind: "plant"; id: string; moved: boolean }
    | null
  >(null);
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);
  const downRef = useRef<{ x: number; y: number; hit: string | null } | null>(null);
  const reducedMotion = useMemo(
    () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    [],
  );

  /* deterministic star field */
  const stars = useMemo<Star[]>(() => {
    const rnd = mulberry32(1337);
    return Array.from({ length: 84 }, () => ({
      x: rnd(),
      y: rnd() * 0.6,
      r: 0.6 + rnd() * 1.5,
      tw: rnd() * Math.PI * 2,
    }));
  }, []);

  const clouds = useMemo<Cloud[]>(() => {
    const rnd = mulberry32(77);
    return Array.from({ length: 4 }, () => ({
      x: rnd(),
      y: 0.08 + rnd() * 0.2,
      s: 0.6 + rnd() * 0.6,
      v: 0.3 + rnd() * 0.5,
    }));
  }, []);

  const fireflies = useMemo<Firefly[]>(() => {
    const rnd = mulberry32(909);
    return Array.from({ length: 16 }, () => ({ x: rnd(), z: rnd(), p: rnd() * Math.PI * 2, s: 0.6 + rnd() * 0.8 }));
  }, []);

  const screenToWorld = (sx: number, sy: number) => {
    const { w, h } = sizeRef.current;
    const b = stateRef.current.bound;
    const cam = camRef.current;
    const baseScale = Math.min(w / (SCALE_X * b), h / (SCALE_Y * b));
    const scale = baseScale * cam.zoom;
    const cx = w / 2 + cam.panX;
    const cy = h / 2 + cam.panY;
    const cosY = Math.cos(cam.yaw);
    const sinY = Math.sin(cam.yaw);
    const rx = (sx - cx) / scale;
    const rz = (sy - cy) / (scale * ISO_Y);
    return {
      x: rx * cosY + rz * sinY,
      z: -rx * sinY + rz * cosY,
    };
  };

  const hitAt = (sx: number, sy: number): string | null => {
    const hits = hitsRef.current;
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i];
      if (Math.hypot(sx - h.x, sy - h.y) <= h.r) return h.id;
    }
    return null;
  };

  /* ------------------------------ draw loop ------------------------------ */
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let disposed = false;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const w = Math.max(200, Math.floor(rect.width));
      const h = Math.max(240, Math.floor(rect.height));
      sizeRef.current = { w, h };
      const q = qualityLevel(stateRef.current.settings.quality, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * q.dpr);
      canvas.height = Math.round(h * q.dpr);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const draw = (t: number) => {
      if (disposed) return;
      const st8 = stateRef.current;
      const { w, h } = sizeRef.current;
      if (w === 0 || h === 0) {
        raf = requestAnimationFrame(draw);
        return;
      }
      const q = qualityLevel(st8.settings.quality, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * q.dpr) || canvas.height !== Math.round(h * q.dpr)) {
        canvas.width = Math.round(w * q.dpr);
        canvas.height = Math.round(h * q.dpr);
      }
      const phase = phaseFor(st8.settings.timeMode, new Date(t));
      const pal = PHASES[phase];
      const cam = camRef.current;
      const hits: Hit[] = [];
      renderGarden({
        ctx,
        w,
        h,
        dpr: q.dpr,
        phase,
        pal,
        time: reducedMotion ? 0 : t,
        cam: { yaw: cam.yaw, zoom: cam.zoom, panX: cam.panX, panY: cam.panY },
        bound: st8.bound,
        plants: st8.plants,
        selectedId: st8.selectedId,
        hoverId: hoverRef.current,
        preview: previewRef.current,
        plantTool: st8.tool === "plant",
        quality: q.level,
        reducedMotion,
        themeDark: st8.themeDark,
        blocked: st8.growthBlocked,
        stars,
        clouds,
        fireflies,
        hits,
      });
      hitsRef.current = hits;
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reducedMotion, stars, clouds, fireflies, themeDark]);

  /* ------------------------------ interactions --------------------------- */
  const localPoint = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const pt = localPoint(e);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic or already-released pointers have nothing to capture */
    }
    pointersRef.current.set(e.pointerId, pt);
    if (pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      pinchRef.current = { dist: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), zoom: camRef.current.zoom };
      dragRef.current = null;
      downRef.current = null;
      return;
    }
    if (pointersRef.current.size > 2) return;

    const hit = hitAt(pt.x, pt.y);
    downRef.current = { x: pt.x, y: pt.y, hit };
    const toolNow = stateRef.current.tool;
    if (toolNow === "move" && hit) {
      dragRef.current = { kind: "plant", id: hit, moved: false };
      cbRef.current.onSelect(hit);
      return;
    }
    dragRef.current = {
      kind: "pan",
      startX: pt.x,
      startY: pt.y,
      panX: camRef.current.panX,
      panY: camRef.current.panY,
      moved: false,
      sx: pt.x,
      sy: pt.y,
    };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const pt = localPoint(e);
    if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, pt);

    /* pinch zoom */
    if (pointersRef.current.size === 2 && pinchRef.current) {
      const [a, b] = [...pointersRef.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const next = pinchRef.current.zoom * (dist / pinchRef.current.dist);
      camRef.current.zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next));
      return;
    }

    const drag = dragRef.current;
    if (!drag) {
      /* hover feedback */
      if (stateRef.current.tool === "inspect" || stateRef.current.tool === "move") {
        const h = hitAt(pt.x, pt.y);
        hoverRef.current = h;
        canvasRef.current!.style.cursor = h ? "pointer" : stateRef.current.tool === "move" ? "grab" : "default";
      }
      return;
    }

    if (drag.kind === "pan") {
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) > 4) drag.moved = true;
      if (drag.moved) {
        camRef.current.panX = drag.panX + dx;
        camRef.current.panY = drag.panY + dy;
        if (canvasRef.current) canvasRef.current.style.cursor = "grabbing";
      }
      return;
    }

    if (drag.kind === "plant") {
      drag.moved = true;
      const wpt = screenToWorld(pt.x, pt.y);
      const pos = clampPlantPosition(wpt.x, wpt.z, stateRef.current.bound);
      previewRef.current = { id: drag.id, x: pos.x, z: pos.z };
    }
  };

  const endPointer = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const pt = localPoint(e);
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;

    const drag = dragRef.current;
    dragRef.current = null;

    if (pointersRef.current.size > 0) return;

    if (drag && drag.kind === "plant") {
      const preview = previewRef.current;
      previewRef.current = null;
      if (drag.moved && preview && preview.id === drag.id) {
        cbRef.current.onMovePlant(drag.id, preview.x, preview.z);
      }
      return;
    }

    const down = downRef.current;
    downRef.current = null;
    const wasDrag = drag && drag.kind === "pan" && drag.moved;
    if (wasDrag || !down) return;

    const toolNow = stateRef.current.tool;
    const hit = down.hit;
    if (toolNow === "plant") {
      if (hit) {
        cbRef.current.onSelect(hit);
      } else {
        const wpt = screenToWorld(down.x, down.y);
        const pos = plantableSpot(wpt.x, wpt.z, stateRef.current.bound);
        cbRef.current.onPlantAt(pos.x, pos.z);
      }
    } else if (toolNow === "inspect" || toolNow === "move") {
      cbRef.current.onSelect(hit);
    }
  };

  /* wheel zoom (non-passive so we can preventDefault) */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * 0.0012);
      camRef.current.zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, camRef.current.zoom * factor));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  const rotate = (delta: number) => {
    camRef.current.yaw += delta;
  };
  const zoomBy = (factor: number) => {
    camRef.current.zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, camRef.current.zoom * factor));
  };
  const resetView = () => {
    camRef.current = { yaw: Math.PI / 4, zoom: 1, panX: 0, panY: 0 };
  };

  const ctrlBtn =
    "h-9 w-9 rounded-lg grid place-items-center bg-black/35 text-white/90 backdrop-blur-sm border border-white/15 hover:bg-black/50 active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70";

  const ctrls: Array<{ icon: IconName; label: string; fn: () => void }> = [
    { icon: "rotate", label: "Rotate garden left", fn: () => rotate(-Math.PI / 8) },
    { icon: "rotate", label: "Rotate garden right", fn: () => rotate(Math.PI / 8) },
    { icon: "plus", label: "Zoom in", fn: () => zoomBy(1.18) },
    { icon: "down", label: "Zoom out", fn: () => zoomBy(1 / 1.18) },
    { icon: "target", label: "Reset camera", fn: resetView },
  ];

  const cursor = tool === "plant" ? "crosshair" : tool === "move" ? "grab" : "default";
  const speciesName = getSpecies(plantSpeciesId)?.name ?? "a plant";

  return (
    <div ref={wrapRef} className="relative w-full h-[380px] sm:h-[520px] rounded-2xl overflow-hidden border border-line bg-raise select-none">
      <canvas
        ref={canvasRef}
        className="block w-full h-full"
        style={{ touchAction: "none", cursor }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onPointerLeave={() => {
          hoverRef.current = null;
        }}
        aria-label={`Interactive 3D garden with ${plants.length} plant${plants.length === 1 ? "" : "s"}. Drag to pan, scroll or pinch to zoom, use the camera buttons to rotate.`}
        role="img"
      />

      {/* camera controls */}
      <div className="absolute top-3 right-3 flex flex-col gap-1.5" role="group" aria-label="Garden camera controls">
        {ctrls.map((c, i) => (
          <button key={i} type="button" className={ctrlBtn} onClick={c.fn} title={c.label} aria-label={c.label}>
            <I n={c.icon} className={`h-[18px] w-[18px] ${c.icon === "rotate" && i === 0 ? "-scale-x-100" : ""}`} />
          </button>
        ))}
      </div>

      {/* tool hint */}
      <div className="absolute left-3 bottom-3 right-16 sm:right-auto pointer-events-none">
        <p className="inline-flex items-center gap-1.5 rounded-full bg-black/45 text-white/90 backdrop-blur-sm px-3 py-1.5 text-[11px] font-semibold">
          <I n={tool === "plant" ? "leaf" : tool === "move" ? "move" : "eye"} className="h-3.5 w-3.5" />
          {tool === "plant"
            ? `Click the garden to plant ${speciesName} · drag to pan`
            : tool === "move"
              ? "Drag a plant to a new spot · drag empty ground to pan"
              : "Tap a plant to inspect · drag to pan · scroll or pinch to zoom"}
        </p>
      </div>

      {/* empty hint */}
      {plants.length === 0 && (
        <div className="absolute inset-x-0 bottom-14 flex justify-center pointer-events-none px-4">
          <div className="rounded-xl bg-black/50 text-white/95 backdrop-blur-sm px-4 py-3 text-center max-w-[330px]">
            <p className="font-display font-bold text-[14px] flex items-center justify-center gap-1.5">
              <I n="leaf" className="h-4 w-4" /> Your garden is waiting
            </p>
            <p className="text-[12px] text-white/80 mt-1 leading-snug">
              Pick a species below and click the garden to plant it. Every qualifying study day grows every plant by
              one virtual month.
            </p>
          </div>
        </div>
      )}

      {/* stage legend chip */}
      <div className="absolute left-3 top-3 pointer-events-none hidden sm:flex items-center gap-1.5 rounded-full bg-black/40 text-white/85 backdrop-blur-sm px-3 py-1.5 text-[10.5px] font-semibold">
        <I n="sparkles" className="h-3.5 w-3.5" />
        {GROWTH_STAGES.length} growth stages · {plants.length} plant{plants.length === 1 ? "" : "s"}
        {growthBlocked && <span className="text-[#ffd58a]">· growth paused</span>}
      </div>
    </div>
  );
}

