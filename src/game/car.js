// Procedural sports car / traffic vehicles. Front of the car points to -Z.
import * as THREE from "three";
import { PartList } from "./parts.js";
import { vehicleMaterials } from "./materials.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const WHITE = [1, 1, 1];
const DARK = [0.25, 0.25, 0.27];
const GLASS = [0.06, 0.09, 0.12];
const CHROME = [0.75, 0.77, 0.8];
const BLACK = [0.025, 0.025, 0.03];
const RUBBER = [0.018, 0.018, 0.02];
const LEATHER = [0.16, 0.035, 0.03];

// Body stations: [z, halfWidth, bottomY, shoulderY, topY]
// Cabin stations: [z, halfBase, baseY, halfRoof, roofY]
export const STYLES = {
  sports: {
    wheelZ: 1.38,
    body: [[-2.28, 0.72, 0.27, 0.45, 0.5], [-2.05, 0.93, 0.2, 0.6, 0.66], [-1.4, 1.02, 0.2, 0.8, 0.82], [-0.8, 0.96, 0.2, 0.83, 0.92], [0, 0.94, 0.2, 0.85, 0.94], [0.8, 0.97, 0.2, 0.9, 0.96], [1.42, 1.04, 0.22, 0.95, 1.0], [2.0, 0.98, 0.27, 0.9, 1.0], [2.25, 0.86, 0.38, 0.82, 0.93]],
    cabin: [[-0.82, 0.82, 0.9, 0.76, 0.93], [-0.1, 0.85, 0.92, 0.63, 1.3], [0.38, 0.85, 0.93, 0.62, 1.35], [0.85, 0.84, 0.94, 0.58, 1.28], [1.6, 0.74, 0.98, 0.66, 1.0]],
    roofFrom: -0.1, roofTo: 0.85, spoiler: true,
  },
  sedan: {
    wheelZ: 1.4,
    body: [[-2.3, 0.8, 0.3, 0.6, 0.66], [-2.0, 0.92, 0.24, 0.75, 0.82], [-1.0, 0.93, 0.24, 0.9, 0.96], [0.6, 0.93, 0.24, 0.95, 1.0], [1.7, 0.93, 0.26, 0.98, 1.06], [2.3, 0.84, 0.36, 0.92, 1.0]],
    cabin: [[-1.0, 0.82, 0.95, 0.77, 0.98], [-0.35, 0.84, 0.98, 0.68, 1.45], [0.4, 0.84, 0.99, 0.68, 1.5], [1.05, 0.83, 1.0, 0.66, 1.42], [1.65, 0.76, 1.02, 0.7, 1.08]],
    roofFrom: -0.35, roofTo: 1.05,
  },
  suv: {
    wheelZ: 1.42,
    body: [[-2.25, 0.86, 0.36, 0.78, 0.86], [-1.9, 0.98, 0.3, 0.98, 1.06], [-0.9, 0.98, 0.3, 1.08, 1.14], [1.6, 0.98, 0.3, 1.12, 1.18], [2.25, 0.92, 0.42, 1.08, 1.14]],
    cabin: [[-0.95, 0.88, 1.12, 0.82, 1.16], [-0.45, 0.9, 1.14, 0.76, 1.82], [0.7, 0.9, 1.15, 0.76, 1.88], [1.85, 0.9, 1.16, 0.74, 1.82], [2.2, 0.86, 1.14, 0.8, 1.18]],
    roofFrom: -0.45, roofTo: 1.85,
  },
  van: {
    wheelZ: 1.55,
    body: [[-2.5, 0.88, 0.34, 0.86, 0.94], [-2.1, 1.0, 0.3, 1.04, 1.1], [2.4, 1.0, 0.3, 1.1, 1.16], [2.55, 0.96, 0.4, 1.08, 1.14]],
    cabin: [[-2.15, 0.92, 1.08, 0.86, 1.12], [-1.55, 0.97, 1.1, 0.88, 2.12], [0, 0.98, 1.12, 0.9, 2.2], [2.4, 0.98, 1.14, 0.9, 2.18], [2.52, 0.96, 1.14, 0.9, 2.1]],
    roofFrom: -1.55, roofTo: 2.52, solidFrom: -0.4,
  },
};

function sample(st, z) {
  let i = 0;
  while (i < st.length - 2 && z > st[i + 1][0]) i++;
  const a = st[i], b = st[i + 1];
  const t = THREE.MathUtils.clamp((z - a[0]) / (b[0] - a[0]), 0, 1);
  const s = t * 0.5 + t * t * (3 - 2 * t) * 0.5;
  return a.map((v, k) => v + (b[k] - v) * s);
}

function ringPoints(st, z, subs) {
  const [, w, bot, sh, top] = sample(st, z);
  const key = [[0, bot], [0.82 * w, bot], [w, bot + 0.14], [1.01 * w, (bot + sh) * 0.52], [0.97 * w, sh], [0.76 * w, top], [0, top + 0.03]];
  const right = [];
  for (let s = 0; s < key.length - 1; s++)
    for (let j = 0; j < subs[s]; j++) {
      const t = j / subs[s];
      right.push([key[s][0] + (key[s + 1][0] - key[s][0]) * t, key[s][1] + (key[s + 1][1] - key[s][1]) * t, s]);
    }
  right.push([0, top + 0.03, 5]);
  return right;
}

function buildBody(P, style, hi) {
  const st = style.body;
  const z0 = st[0][0], z1 = st[st.length - 1][0];
  const slices = hi ? 56 : 30;
  const subs = hi ? [2, 2, 3, 3, 3, 4] : [1, 1, 2, 2, 2, 2];
  const cabA = style.cabin[0][0] + 0.05, cabB = style.cabin[style.cabin.length - 1][0] - 0.25;
  const inWheel = (z, y) => Math.hypot(z - style.wheelZ, y - 0.36) < 0.43 || Math.hypot(z + style.wheelZ, y - 0.36) < 0.43;
  for (let i = 0; i < slices; i++) {
    const za = z0 + ((z1 - z0) * i) / slices;
    const zb = z0 + ((z1 - z0) * (i + 1)) / slices;
    const zm = (za + zb) / 2;
    const A = ringPoints(st, za, subs), B = ringPoints(st, zb, subs);
    for (const side of [1, -1]) {
      for (let j = 0; j < A.length - 1; j++) {
        const seg = A[j][2];
        const ym = (A[j][1] + A[j + 1][1]) / 2;
        if (seg >= 1 && seg <= 3 && inWheel(zm, ym)) continue;
        if (seg === 5 && zm > cabA && zm < cabB && !style.solidFrom) continue;
        const isLow = seg <= 1;
        P.quad(
          isLow ? "plastic" : "paint",
          V(A[j][0] * side, A[j][1], za), V(A[j + 1][0] * side, A[j + 1][1], za),
          V(B[j + 1][0] * side, B[j + 1][1], zb), V(B[j][0] * side, B[j][1], zb),
          isLow ? BLACK : WHITE, V(0, 0.55, zm), hi ? 0.018 : 0.01,
        );
      }
    }
  }
  // end caps
  for (const [z, inner] of [[z0, z0 + 1], [z1, z1 - 1]]) {
    const [, w, bot, sh] = sample(st, z);
    const nx = hi ? 16 : 8, ny = hi ? 6 : 3;
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++) {
        const xa = -w + (2 * w * i) / nx, xb = -w + (2 * w * (i + 1)) / nx;
        const ya = bot + ((sh - bot) * j) / ny, yb = bot + ((sh - bot) * (j + 1)) / ny;
        const grill = j < ny / 2 && Math.abs(xa + xb) < w * 1.4;
        P.quad(grill ? "plastic" : "paint", V(xa, ya, z), V(xb, ya, z), V(xb, yb, z), V(xa, yb, z), grill ? BLACK : WHITE, V(0, 0.55, inner), 0.04);
      }
  }
  // wheel arches
  for (const wz of [-style.wheelZ, style.wheelZ])
    for (const side of [1, -1]) {
      const n = hi ? 22 : 12;
      const w = sample(st, wz)[1];
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI;
        P.box("plastic", side * (w - 0.045), 0.36 + Math.sin(a) * 0.425, wz + Math.cos(a) * 0.425, 0.09, 0.05, (Math.PI * 0.5) / n, BLACK, Math.PI / 2 - a, 0, 0);
      }
      P.box("plastic", side * 0.5, 0.5, wz, 0.08, 0.34, 0.8, BLACK);
    }
}

function buildCabin(P, style, hi) {
  const st = style.cabin;
  const z0 = st[0][0], z1 = st[st.length - 1][0];
  const slices = hi ? 34 : 18;
  const NS = hi ? 7 : 3, NR = hi ? 14 : 6;
  const pillars = [style.roofFrom, (style.roofFrom + style.roofTo) / 2, style.roofTo];
  for (let i = 0; i < slices; i++) {
    const za = z0 + ((z1 - z0) * i) / slices, zb = z0 + ((z1 - z0) * (i + 1)) / slices;
    const zm = (za + zb) / 2;
    const a = sample(st, za), b = sample(st, zb);
    const isRoof = zm >= style.roofFrom && zm <= style.roofTo;
    const solid = style.solidFrom !== undefined && zm > style.solidFrom;
    const inner = V(0, a[2] - 0.2, zm);
    const pillar = solid || pillars.some((p) => Math.abs(zm - p) < (z1 - z0) / slices);
    for (const s of [1, -1])
      for (let j = 0; j < NS; j++) {
        const P1 = (c, t, z) => V(s * (c[1] + (c[3] - c[1]) * t), c[2] + (c[4] - c[2]) * t, z);
        const paint = pillar || j === NS - 1;
        P.quad(paint ? "paint" : "glass", P1(a, j / NS, za), P1(a, (j + 1) / NS, za), P1(b, (j + 1) / NS, zb), P1(b, j / NS, zb), paint ? WHITE : GLASS, inner, paint ? 0.012 : 0.004);
      }
    for (let j = 0; j < NR; j++) {
      const R = (c, u, z) => V(c[3] * (u * 2 - 1), c[4] + 0.035 * (1 - (u * 2 - 1) ** 2), z);
      const edge = j === 0 || j === NR - 1;
      const paint = isRoof || solid || edge;
      P.quad(paint ? "paint" : "glass", R(a, j / NR, za), R(a, (j + 1) / NR, za), R(b, (j + 1) / NR, zb), R(b, j / NR, zb), paint ? WHITE : GLASS, inner, paint ? 0.012 : 0.004);
    }
  }
}

function buildDetails(P, style, hi) {
  const st = style.body;
  const front = st[0], rear = st[st.length - 1];
  // headlights: LED matrix
  const nx = hi ? 9 : 4, ny = hi ? 3 : 2;
  for (const s of [1, -1]) {
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++) {
        P.box("head", s * (front[1] * 0.42 + i * (0.34 / nx)), front[3] - 0.09 + j * 0.032, front[0] - 0.012, (0.28 / nx), 0.022, 0.03, [3.2, 3.1, 2.7]);
      }
    P.box("plastic", s * (front[1] * 0.42 + 0.15), front[3] - 0.055, front[0] + 0.008, 0.42, 0.15, 0.02, BLACK);
  }
  // tail light bar
  const nt = hi ? 40 : 14;
  for (let i = 0; i < nt; i++) {
    const x = -rear[1] * 0.9 + ((rear[1] * 1.8) / (nt - 1)) * i;
    const side = Math.abs(x) > rear[1] * 0.45;
    for (let j = 0; j < (side ? 3 : 1); j++)
      P.box("tail", x, rear[3] - 0.08 - j * 0.035, rear[0] + 0.015, (rear[1] * 1.6) / nt, 0.025, 0.03, side ? [3, 0.05, 0.03] : [1.4, 0.02, 0.02]);
  }
  // grille, splitter, diffuser, plate, exhausts
  for (let i = 0; i < (hi ? 24 : 10); i++) {
    const n = hi ? 24 : 10;
    P.box("chrome", -0.5 + i / n, front[2] + 0.07, front[0] - 0.01, 0.012, 0.1, 0.02, CHROME);
    P.box("plastic", -0.85 + (1.7 * i) / n, front[2] - 0.02, front[0] + 0.05, 1.7 / n - 0.008, 0.035, 0.24, BLACK);
    P.box("plastic", -0.7 + (1.4 * i) / n, rear[2] - 0.06, rear[0] - 0.08, 0.018, 0.12, 0.26, BLACK);
  }
  P.box("chrome", 0, rear[2] + 0.18, rear[0] + 0.02, 0.44, 0.11, 0.015, [0.9, 0.9, 0.8]);
  for (const s of [1, -1])
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      P.box("chrome", s * 0.5 + Math.cos(a) * 0.085, rear[2] + Math.sin(a) * 0.085, rear[0] + 0.02, 0.04, 0.018, 0.12, CHROME, 0, 0, a + Math.PI / 2);
    }
  // mirrors
  const c = style.cabin[0];
  for (const s of [1, -1]) {
    P.box("plastic", s * (c[1] + 0.08), c[2] + 0.08, c[0] + 0.28, 0.2, 0.04, 0.06, BLACK);
    for (let i = 0; i < 5; i++)
      for (let j = 0; j < 3; j++)
        P.box("paint", s * (c[1] + 0.15 + i * 0.038), c[2] + 0.085 + j * 0.042, c[0] + 0.28, 0.037, 0.04, 0.13 - Math.abs(i - 2) * 0.015, WHITE);
    P.box("chrome", s * (c[1] + 0.23), c[2] + 0.127, c[0] + 0.352, 0.16, 0.1, 0.008, CHROME);
    // side skirts & door handles
    for (let i = 0; i < 12; i++) P.box("plastic", s * (sample(st, 0)[1] + 0.005), 0.24, -0.86 + i * 0.157, 0.06, 0.07, 0.15, BLACK);
    P.box("chrome", s * (sample(st, 0.35)[1] + 0.012), sample(st, 0.35)[3] - 0.13, 0.35, 0.015, 0.025, 0.18, CHROME);
  }
  if (style.spoiler) {
    for (let i = 0; i < (hi ? 32 : 12); i++) {
      const n = hi ? 32 : 12;
      P.box("paint", -0.9 + (1.8 * (i + 0.5)) / n, 1.17, 2.06, 1.8 / n - 0.004, 0.035, 0.28, WHITE, 0.09, 0, 0);
    }
    for (const s of [1, -1]) P.box("plastic", s * 0.62, 1.08, 2.04, 0.04, 0.18, 0.12, BLACK);
  }
}

function buildInterior(P, style) {
  const base = style.cabin[0][2] - 0.92;
  // floor tiles
  for (let i = 0; i < 10; i++)
    for (let j = 0; j < 12; j++) P.box("plastic", -0.72 + i * 0.16, 0.34, -0.72 + j * 0.16, 0.155, 0.03, 0.155, BLACK);
  // seats made of cushions
  for (const x of [-0.4, 0.4]) {
    for (let i = 0; i < 7; i++)
      for (let j = 0; j < 7; j++) {
        const bolster = i === 0 || i === 6 ? 0.05 : 0;
        P.box("plastic", x - 0.21 + i * 0.07, 0.48 + bolster + base, 0.15 + j * 0.07, 0.065, 0.1, 0.065, i === 3 ? LEATHER : DARK.map((v) => v * 0.3));
        P.box("plastic", x - 0.21 + i * 0.07, 0.55 + j * 0.068 + base, 0.62 + j * 0.017 - bolster, 0.065, 0.062, 0.1, i === 1 || i === 5 ? LEATHER : BLACK);
      }
  }
  // dashboard
  for (let i = 0; i < 30; i++) {
    const x = -0.75 + i * 0.0517;
    P.box("plastic", x, 0.86 + base, -0.62, 0.05, 0.09, 0.28, BLACK, -0.12, 0, 0);
    P.box("plastic", x, 0.74 + base, -0.55, 0.05, 0.13, 0.12, BLACK);
    P.box("head", x, 0.815 + base, -0.47, 0.045, 0.006, 0.006, [0.1, 0.9, 1.6]);
  }
  // digital cluster + centre screen
  for (let i = 0; i < 16; i++) {
    const h = 0.012 + (i / 15) * 0.045;
    P.box("head", -0.5 + i * 0.015, 0.915 + base + h / 2, -0.52, 0.01, h, 0.005, i > 12 ? [2, 0.15, 0.05] : [0.1, 1.2, 1.8]);
  }
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 5; j++) P.box("head", -0.09 + i * 0.026, 0.79 + base + j * 0.022, -0.485, 0.022, 0.018, 0.004, [0.03, 0.12 + Math.random() * 0.25, 0.3 + Math.random() * 0.4]);
  // centre console
  for (let j = 0; j < 14; j++) P.box("chrome", 0, 0.56 + base, -0.42 + j * 0.07, 0.15, 0.08, 0.065, [0.12, 0.12, 0.13]);
}

function buildSteering(P) {
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2;
    P.box("plastic", Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0, 0.028, 0.026, 0.035, BLACK, 0, 0, a);
  }
  for (const a of [0, Math.PI, -Math.PI / 2])
    for (let i = 1; i < 7; i++) P.box("chrome", Math.cos(a) * i * 0.024, Math.sin(a) * i * 0.024, 0, 0.026, 0.026, 0.018, CHROME, 0, 0, a);
  P.box("plastic", 0, 0, 0, 0.08, 0.06, 0.04, LEATHER);
}

function buildWheel(P, side, hi) {
  const R = 0.36, W = 0.3;
  const N = hi ? 44 : 20;
  const rows = hi ? [[-0.5, 0.93], [-0.36, 0.985], [-0.2, 1], [0, 1], [0.2, 1], [0.36, 0.985], [0.5, 0.93]] : [[-0.5, 0.94], [-0.25, 1], [0.25, 1], [0.5, 0.94]];
  const pt = (x, r, a) => V(x * W, Math.sin(a) * r, Math.cos(a) * r);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, b = ((i + 1) / N) * Math.PI * 2;
    for (let j = 0; j < rows.length - 1; j++)
      P.quad("rubber", pt(rows[j][0], R * rows[j][1], a), pt(rows[j + 1][0], R * rows[j + 1][1], a), pt(rows[j + 1][0], R * rows[j + 1][1], b), pt(rows[j][0], R * rows[j][1], b), RUBBER, V(0, 0, 0), i % 2 ? 0.05 : 0.09);
    for (const x of [-0.5, 0.5])
      P.quad("rubber", pt(x, R * 0.72, a), pt(x, R * 0.935, a), pt(x, R * 0.935, b), pt(x, R * 0.72, b), RUBBER, V(-x, 0, 0), 0.01);
    // rim lip
    const o = side * 0.5;
    P.quad("chrome", pt(o * 1.02, R * 0.64, a), pt(o * 0.98, R * 0.73, a), pt(o * 0.98, R * 0.73, b), pt(o * 1.02, R * 0.64, b), CHROME, V(-o, 0, 0), 0.01);
    P.quad("plastic", pt(o * 0.4, 0.05, a), pt(o * 0.4, R * 0.66, a), pt(o * 0.4, R * 0.66, b), pt(o * 0.4, 0.05, b), BLACK, V(-o, 0, 0), 0);
    if (i % 2 === 0) P.quad("chrome", pt(o * 0.55, R * 0.3, a), pt(o * 0.55, R * 0.56, a), pt(o * 0.55, R * 0.56, b), pt(o * 0.55, R * 0.3, b), [0.3, 0.3, 0.32], V(-o, 0, 0), 0.06);
  }
  const X = side * W * 0.47;
  for (let s = 0; s < 5; s++)
    for (const off of [-0.11, 0.11]) {
      const K = hi ? 9 : 3;
      for (let k = 0; k < K; k++) {
        const r = 0.05 + ((k + 0.5) / K) * 0.185;
        const a = (s / 5) * Math.PI * 2 + off * (0.4 + k / K);
        P.box("chrome", X - side * (k / K) * 0.012, Math.sin(a) * r, Math.cos(a) * r, 0.03, 0.022, 0.19 / K, CHROME, -a, 0, 0);
      }
    }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    P.box("chrome", X + side * 0.012, Math.sin(a) * 0.03, Math.cos(a) * 0.03, 0.03, 0.025, 0.018, CHROME, -a, 0, 0);
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.6;
    P.box("plastic", X + side * 0.03, Math.sin(a) * 0.055, Math.cos(a) * 0.055, 0.02, 0.015, 0.015, [0.4, 0.02, 0.02]);
  }
}

function meshesFrom(geos, mats, layerLights = true) {
  const g = new THREE.Group();
  for (const [k, geo] of Object.entries(geos)) {
    const m = new THREE.Mesh(geo, mats[k]);
    m.castShadow = k === "paint" || k === "plastic" || k === "rubber";
    if (k === "glass") m.renderOrder = 2;
    if (layerLights && (k === "head" || k === "tail")) m.layers.enable(1);
    g.add(m);
  }
  return g;
}

/** Build geometry set for a vehicle style. */
export function buildVehicleGeometry(styleName, hi) {
  const style = STYLES[styleName];
  const body = new PartList();
  if (!hi) body.map = (r) => (r === "rubber" || r === "chrome" ? "plastic" : r);
  buildBody(body, style, hi);
  buildCabin(body, style, hi);
  buildDetails(body, style, hi);
  if (hi) buildInterior(body, style);
  const wheels = [];
  let parts = body.count;
  for (const side of [-1, 1]) {
    const W = new PartList();
    if (!hi) W.map = (r) => (r === "rubber" ? "plastic" : r);
    buildWheel(W, side, hi);
    wheels.push(W.build());
    parts += W.count * 2;
  }
  let steering = null;
  if (hi) {
    const S = new PartList();
    buildSteering(S);
    steering = S.build();
    parts += S.count;
  }
  return { style, body: body.build(), wheels, steering, parts };
}

export function createVehicle(geo, color, uniform) {
  const mats = vehicleMaterials(color, uniform);
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  chassis.add(meshesFrom(geo.body, mats));
  root.add(chassis);
  const wheels = [];
  for (const [zSign, front] of [[-1, true], [1, false]])
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.87, 0.36, zSign * geo.style.wheelZ);
      const spin = meshesFrom(geo.wheels[side === -1 ? 0 : 1], mats);
      pivot.add(spin);
      root.add(pivot);
      wheels.push({ pivot, spin, front });
    }
  let steering = null;
  if (geo.steering) {
    const holder = new THREE.Group();
    holder.position.set(-0.4, geo.style.cabin[0][2] - 0.06, -0.34);
    holder.rotation.x = -0.25;
    steering = meshesFrom(geo.steering, mats);
    holder.add(steering);
    chassis.add(holder);
  }
  return { root, chassis, wheels, steering, mats, geo };
}

export function createPlayerCar(color = 0xc4121f) {
  const uniform = { value: 0 };
  const car = createVehicle(buildVehicleGeometry("sports", true), color, uniform);
  car.assemble = uniform;
  return car;
}
