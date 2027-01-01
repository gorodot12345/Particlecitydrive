// Endless procedural city: pooled chunks built from instanced parts.
import * as THREE from "three";
import { CHUNK, rng, chunkType, signalState } from "./config.js";
import { buildRoadSection, createRoadModels } from "./roadGenerator.js";
import { createAssemblyPoints } from "./particleSystem.js";
import { createLightShaftMaterial, createConeMaterial } from "./lighting.js";

const CAP = { concrete: 10000, glass: 10000, metal: 11000, lit: 11000, leaf: 7200 };
const POINT_CAP = 5000;

const FACADES = [[0.32, 0.34, 0.38], [0.48, 0.42, 0.36], [0.2, 0.24, 0.32], [0.55, 0.54, 0.52], [0.3, 0.17, 0.13], [0.13, 0.15, 0.18], [0.36, 0.4, 0.42], [0.4, 0.3, 0.42]];
const WARM = [[1.0, 0.68, 0.34], [1.0, 0.82, 0.55], [0.6, 0.78, 1.0], [0.9, 0.95, 1.0]];
const ACCENTS = [[0.1, 1.8, 2.4], [2.4, 0.15, 1.4], [2.4, 1.0, 0.1], [0.4, 0.5, 2.8], [0.2, 2.2, 0.9]];
const ADS = ["NEON\nDRIVE", "PARTICLE\nCITY", "TURBO\nCOLA", "ORBIT\n2077", "HYPER\nSKY", "ВПЕРЁД!", "NOVA\nBANK", "ГОРОД\nСПИТ?"];

// ---------- shared scratch buffers ----------
const scratch = {};
for (const [k, n] of Object.entries(CAP))
  scratch[k] = [0, 1].map(() => ({ m: new Float32Array(n * 16), c: new Float32Array(n * 3), n: 0 }));

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _s = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0);

/** Writes parts of one chunk into the scratch buffers. */
class Writer {
  reset() {
    for (const pair of Object.values(scratch)) pair[0].n = pair[1].n = 0;
    this.points = [];
    this.pointColors = [];
    this.lamps = [];
    this.rails = [];
    this.lampModels = [];
    this.parked = [];
    this.shafts = [];
    this.signal = null;
    this.parts = 0;
  }

  slot(mat, detail) {
    const b = scratch[mat][detail ? 1 : 0];
    if (scratch[mat][0].n + scratch[mat][1].n >= CAP[mat]) return null;
    this.parts++;
    return b;
  }

  /** Fast path: yaw-rotated box. */
  box(mat, x, y, z, sx, sy, sz, yaw, c, detail = false) {
    const b = this.slot(mat, detail);
    if (!b) return;
    const o = b.n * 16, m = b.m;
    const co = yaw ? Math.cos(yaw) : 1, si = yaw ? Math.sin(yaw) : 0;
    m[o] = co * sx; m[o + 1] = 0; m[o + 2] = -si * sx; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = sy; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = si * sz; m[o + 9] = 0; m[o + 10] = co * sz; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    b.c.set(c, b.n * 3);
    b.n++;
  }

  /** Box stretched between two points (cables, ramps, trusses). */
  beam(mat, p1, p2, th, c, thY = th, detail = false) {
    const b = this.slot(mat, detail);
    if (!b) return;
    _a.fromArray(p1);
    _b.fromArray(p2).sub(_a);
    const len = _b.length();
    _q.setFromUnitVectors(X, _b.normalize());
    _a.addScaledVector(_b, len / 2);
    _m.compose(_a, _q, _s.set(len, thY, th));
    _m.toArray(b.m, b.n * 16);
    b.c.set(c, b.n * 3);
    b.n++;
  }

  /** Glowing contour particles along an edge. */
  edge(x1, y1, z1, x2, y2, z2, n, c) {
    for (let i = 0; i < n && this.points.length < POINT_CAP * 3; i++) {
      const t = i / Math.max(1, n - 1);
      this.points.push(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, z1 + (z2 - z1) * t);
      this.pointColors.push(c[0], c[1], c[2]);
    }
  }
}

// ---------- LED matrix text (billboards / road signs) ----------
const ledCache = new Map();
export function ledPixels(text, w, h) {
  const key = text + w + "x" + h;
  if (ledCache.has(key)) return ledCache.get(key);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#fff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  const lines = text.split("\n");
  const size = Math.floor(h / lines.length) - 1;
  g.font = `900 ${size}px Arial, sans-serif`;
  lines.forEach((l, i) => g.fillText(l, w / 2, (h / lines.length) * (i + 0.5) + 0.5, w - 2));
  const d = g.getImageData(0, 0, w, h).data;
  const out = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.push(d[(y * w + x) * 4 + 3] > 110);
  ledCache.set(key, out);
  return out;
}

export function ledPanel(W, x, y, z, yaw, width, height, cols, rows, text, fg, bg) {
  const px = ledPixels(text, cols, rows);
  const pw = width / cols, ph = height / rows;
  const co = Math.cos(yaw), si = Math.sin(yaw);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const u = -width / 2 + (i + 0.5) * pw;
      const on = px[j * cols + i];
      const edge = i === 0 || j === 0 || i === cols - 1 || j === rows - 1;
      W.box("lit", x + co * u, y + height / 2 - (j + 0.5) * ph, z - si * u, pw * 0.82, ph * 0.82, 0.06, yaw, on || edge ? fg : bg);
    }
}

// ---------- buildings ----------
function building(W, r, cx, cz, side, o) {
  const start = W.parts;
  const FH = 3.4;
  const style = o.style ?? Math.floor(r() * 6);
  const floors = o.floors;
  const H = floors * FH;
  const base = FACADES[Math.floor(r() * FACADES.length)];
  const dark = base.map((v) => v * 0.35);
  const light = base.map((v) => Math.min(1, v * 1.35));
  const accent = ACCENTS[Math.floor(r() * ACCENTS.length)];
  const winTone = WARM[Math.floor(r() * WARM.length)];
  const litRatio = 0.18 + r() * 0.42;
  const bay = o.bay ?? 2.1 + r() * 0.9;
  const toRoad = side > 0 ? -Math.PI / 2 : Math.PI / 2;

  let width = o.w, depth = o.d;
  const tierAt = (f) => (style === 2 ? (f > floors * 0.78 ? 0.56 : f > floors * 0.5 ? 0.76 : 1) : 1);

  const facesFor = (f) => {
    const k = tierAt(f);
    if (style === 3) {
      const R = (Math.min(width, depth) / 2) * k;
      const N = 18;
      const list = [];
      for (let i = 0; i < N; i++) {
        const th = (i / N) * Math.PI * 2;
        const vis = Math.sin(th) * -side > -0.2 || Math.cos(th) > 0.3;
        if (vis) list.push({ th, a: R, w: 2 * R * Math.tan(Math.PI / N), bays: 1 });
      }
      return list;
    }
    const tw = style === 4 ? (f - floors / 2) * 0.028 : 0;
    const w = width * k, d = depth * k;
    return [
      { th: toRoad + tw, a: w / 2, w: d, bays: Math.max(3, Math.round(d / bay)) },
      { th: tw, a: d / 2, w: w, bays: Math.max(3, Math.round(w / bay)) },
    ];
  };

  const put = (mat, face, u, y, out, w, h, d, c, detail) => {
    const s = Math.sin(face.th), co = Math.cos(face.th);
    W.box(mat, cx + s * (face.a + out) + co * u, y, cz + co * (face.a + out) - s * u, w, h, d, face.th, c, detail);
  };

  // solid core (real geometry behind the facade)
  if (style === 4) {
    for (let f = 0; f < floors; f += 2) W.box("concrete", cx, (f + 1) * FH, cz, width - 0.5, FH * 2, depth - 0.5, (f + 0.5 - floors / 2) * 0.028, dark);
  } else if (style === 3) {
    const R = Math.min(width, depth) / 2;
    for (let i = 0; i < 4; i++) W.box("concrete", cx, H / 2, cz, R * 1.96, H, R * 0.79, (i * Math.PI) / 4, dark);
  } else if (style === 2) {
    for (const [a, b, k] of [[0, 0.5, 1], [0.5, 0.78, 0.76], [0.78, 1, 0.56]])
      W.box("concrete", cx, ((a + b) / 2) * H, cz, width * k - 0.4, (b - a) * H, depth * k - 0.4, 0, dark);
  } else W.box("concrete", cx, H / 2, cz, width - 0.4, H, depth - 0.4, 0, dark);

  for (let f = 0; f < floors; f++) {
    const y = f * FH + FH / 2;
    const shop = f === 0;
    for (const face of facesFor(f)) {
      const bw = face.w / face.bays;
      for (let i = 0; i < face.bays; i++) {
        const u = -face.w / 2 + bw * (i + 0.5);
        const lit = shop ? r() < 0.75 : r() < litRatio;
        const k = 0.35 + r() * 0.85;
        const wc = lit ? (shop ? accent.map((v) => v * 0.35 + 0.25) : winTone.map((v) => v * k)) : [0.07 + base[0] * 0.15, 0.1 + base[1] * 0.15, 0.17 + base[2] * 0.15];
        const mat = lit ? "lit" : "glass";
        if (style === 0 || style === 4) {
          put(mat, face, u, y + 0.35, 0.02, bw * 0.92, FH * 0.72, 0.12, wc);
          put("metal", face, u - bw / 2, y, 0.08, 0.12, FH, 0.18, light, true);
          put("metal", face, u, y - FH * 0.35, 0.04, bw, FH * 0.24, 0.14, dark, true);
        } else if (style === 1) {
          put(mat, face, u, y + 0.15, 0.02, bw * 0.58, FH * 0.6, 0.12, wc);
          put("concrete", face, u, y - FH * 0.22, 0.1, bw * 0.72, 0.14, 0.25, light, true);
          put("metal", face, u, y + 0.15, 0.1, 0.07, FH * 0.6, 0.06, dark, true);
          if (i % 2 === 0 && f > 0) {
            put("concrete", face, u, y - FH * 0.46, 0.45, bw * 0.95, 0.14, 0.9, base);
            put("glass", face, u, y - FH * 0.3, 0.88, bw * 0.95, 0.5, 0.05, [0.3, 0.45, 0.55], true);
            put("metal", face, u, y - FH * 0.2, 0.9, bw * 0.97, 0.06, 0.08, light, true);
          }
        } else if (style === 2) {
          put(mat, face, u, y, 0.02, bw * 0.5, FH * 0.74, 0.12, wc);
          put("concrete", face, u - bw / 2, y, 0.16, bw * 0.24, FH, 0.34, light);
          put("concrete", face, u, y - FH * 0.44, 0.1, bw * 0.6, 0.35, 0.2, base, true);
        } else if (style === 3) {
          put(mat, face, u, y + 0.2, 0.02, bw * 0.9, FH * 0.7, 0.12, wc);
          put("metal", face, u, y - FH * 0.38, 0.12, bw * 1.04, 0.3, 0.3, light);
          put("metal", face, u - bw / 2, y, 0.1, 0.1, FH, 0.2, dark, true);
        } else {
          put(mat, face, u, y + 0.25, 0.02, bw * 0.96, FH * 0.52, 0.12, wc);
          put("concrete", face, u, y - FH * 0.3, 0.22, bw * 0.99, FH * 0.36, 0.45, base);
          put("metal", face, u - bw / 2, y + 0.25, 0.12, 0.08, FH * 0.52, 0.1, dark, true);
        }
      }
    }
  }

  // corner contour particles, accent strips
  const top = facesFor(floors - 1);
  const strip = r() < 0.35;
  if (style !== 3) {
    for (const [sx, sz] of [[-side, 1], [side, 1], [-side, -1]]) {
      const ex = cx + (sx * width) / 2, ez = cz + (sz * depth) / 2;
      const hh = style === 2 ? H * 0.5 : H;
      if (style !== 4) W.edge(ex, 0, ez, ex, hh, ez, Math.floor(hh * 0.75), accent);
      if (strip && style !== 4 && sz > 0)
        for (let y = 2; y < hh; y += 1.6) W.box("lit", ex, y, ez, 0.22, 1.35, 0.22, 0, accent);
    }
  } else {
    for (let i = 0; i < 160; i++) {
      const th = (i / 160) * Math.PI * 14;
      const R = Math.min(width, depth) / 2 + 0.6;
      W.edge(cx + Math.sin(th) * R, (i / 160) * H, cz + Math.cos(th) * R, cx, 0, cz, 1, accent);
    }
  }
  // roofline band + particles
  for (const face of top) {
    const n = Math.max(2, Math.round(face.w / 1.4));
    for (let i = 0; i < n; i++)
      put(strip || style === 2 ? "lit" : "metal", face, -face.w / 2 + (face.w / n) * (i + 0.5), H + 0.25, 0.1, (face.w / n) * 0.94, 0.4, 0.4, strip || style === 2 ? accent : light);
    const s = Math.sin(face.th), co = Math.cos(face.th), hw = face.w / 2;
    W.edge(cx + s * face.a - co * hw, H + 0.7, cz + co * face.a + s * hw, cx + s * face.a + co * hw, H + 0.7, cz + co * face.a - s * hw, Math.floor(face.w), accent);
  }

  // rooftop
  const k = style === 2 ? 0.56 : 1;
  const rw = (style === 3 ? Math.min(width, depth) * 0.66 : width * k) - 1, rd = (style === 3 ? Math.min(width, depth) * 0.66 : depth * k) - 1;
  if (style === 2 || r() < 0.4) {
    let y = H;
    for (let i = 0; i < 14; i++) {
      const s = 2.4 * (1 - i / 16);
      W.box("metal", cx, y + 0.5, cz, s * 0.6, 1, s * 0.6, i * 0.25, light);
      y += 1;
    }
    W.box("lit", cx, y + 0.5, cz, 0.35, 0.8, 0.35, 0, [4, 0.2, 0.1]);
    W.edge(cx, H, cz, cx, y + 4, cz, 30, accent);
  }
  for (let i = 0; i < 6; i++)
    W.box("metal", cx + (r() - 0.5) * rw * 0.7, H + 0.7, cz + (r() - 0.5) * rd * 0.7, 1 + r() * 2, 1.2, 1 + r() * 2, 0, dark, true);
  // roof tiles complete the model up to at least a thousand parts
  const need = Math.max(80, 1000 - (W.parts - start));
  const cols = Math.ceil(Math.sqrt(need)), rows = Math.ceil(need / cols);
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++)
      W.box("concrete", cx - rw / 2 + (rw / cols) * (i + 0.5), H + 0.08 + ((i + j) % 3) * 0.03, cz - rd / 2 + (rd / rows) * (j + 0.5), (rw / cols) * 0.9, 0.16, (rd / rows) * 0.9, 0, (i + j) % 2 ? dark : base, true);
}

function billboard(W, r, x, y, z, yaw) {
  const fg = ACCENTS[Math.floor(r() * ACCENTS.length)];
  const text = ADS[Math.floor(r() * ADS.length)];
  ledPanel(W, x, y, z, yaw, 11, 5.4, 52, 25, text, fg, fg.map((v) => v * 0.045));
  const co = Math.cos(yaw), si = Math.sin(yaw);
  for (const u of [-4, 4]) W.box("metal", x + co * u, (y - 2.7) / 2, z - si * u - 0.25 * co, 0.35, y - 2.7, 0.35, yaw, [0.2, 0.2, 0.23]);
  W.box("metal", x - si * 0.15, y, z - co * 0.15, 11.4, 5.8, 0.18, yaw, [0.08, 0.08, 0.1]);
}

function tree(W, r, x, z) {
  const trunk = [0.12, 0.08, 0.05];
  for (let i = 0; i < 12; i++) W.box("concrete", x, 0.15 + i * 0.28, z, 0.32 - i * 0.012, 0.28, 0.32 - i * 0.012, i * 0.5, trunk);
  const green = r() < 0.18 ? [0.5, 0.12, 0.28] : [0.04 + r() * 0.05, 0.16 + r() * 0.14, 0.08];
  const R = 1.5 + r() * 0.7, cy = 4.2 + r();
  for (let i = 0; i < 1000; i++) {
    const a = r() * Math.PI * 2, u = r() * 2 - 1, q = Math.cbrt(r()) * R, s = Math.sqrt(1 - u * u);
    const k = 0.7 + r() * 0.7;
    W.box("leaf", x + Math.cos(a) * s * q, cy + u * q * 0.85, z + Math.sin(a) * s * q, 0.3, 0.22, 0.3, a * 3, [green[0] * k, green[1] * k, green[2] * k], i % 2 === 1);
  }
}

function buildCity(W, k, type, r) {
  const L = CHUNK;
  for (const side of [-1, 1]) {
    if (type !== "bridge") {
      // front row
      const parkingHere = type === "parking" && side < 0;
      if (!parkingHere)
        for (let i = 0; i < 3; i++) {
          const z = -L / 6 - (i * L) / 3;
          if (type === "interchange" && i === 1) continue;
          const d = 20 + r() * 8, w = 13 + r() * 8;
          const tunnel = type === "tunnel";
          building(W, r, side * (24 + w / 2 + r() * 4 + (tunnel ? 5 : 0)), z + (r() - 0.5) * 3, side, { w, d, floors: 7 + Math.floor(r() * r() * 22) });
        }
      else {
        for (let i = 0; i < 40; i++) for (let j = 0; j < 8; j++) W.box("concrete", -(22 + j * 2.6), 0.02, -2 - i * 2.4, 2.55, 0.06, 2.35, 0, [0.09, 0.09, 0.1]);
        for (let i = 0; i < 14; i++)
          for (const col of [25, 36])
            if (r() < 0.72) W.parked.push([-col, 0.05, -8 - i * 6, Math.PI / 2, Math.floor(r() * 8)]);
        for (let i = 0; i < 15; i++) W.box("lit", -30.5, 0.1, -5 - i * 6, 14, 0.04, 0.14, 0, [0.5, 0.5, 0.55]);
        billboard(W, r, -46, 11, -50, Math.PI / 2);
      }
    }
    // back row skyline
    for (let i = 0; i < 3; i++) {
      const w = 15 + r() * 12, d = 16 + r() * 14;
      const far = type === "bridge" ? 85 : 56;
      building(W, r, side * (far + w / 2 + r() * 22), -L / 6 - (i * L) / 3 + (r() - 0.5) * 10, side, { w, d, floors: 14 + Math.floor(r() * r() * 34), bay: 3.4 });
    }
  }
  if (type === "city" || type === "parking") {
    const n = r() < 0.55 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const side = i === 0 ? (type === "parking" ? 1 : r() < 0.5 ? -1 : 1) : 1;
      billboard(W, r, side * 20, 9 + r() * 4, -20 - i * 45 - r() * 20, -side * 0.45);
    }
    for (let i = 0; i < 2; i++) W.shafts.push([(r() < 0.5 ? -1 : 1) * (22 + r() * 20), 22, -r() * L, r()]);
  }
  if (type !== "bridge" && type !== "tunnel") {
    for (let i = 0; i < 6; i++) {
      const side = i % 2 ? 1 : -1;
      if (type === "interchange") break;
      tree(W, r, side * (16.6 + r() * 1.5), -8 - Math.floor(i / 2) * 31 - r() * 6);
    }
  }
}

// ---------- chunk + manager ----------
export class CityManager {
  constructor(scene, materials, vehicleLo) {
    this.scene = scene;
    this.materials = materials;
    this.writer = new Writer();
    this.chunks = [];
    this.offset = 0;
    this.ahead = 7;
    this.lod = 2;
    this.totalParts = 0;

    this.geo = {
      box: new THREE.BoxGeometry(1, 1, 1),
      leaf: new THREE.TetrahedronGeometry(0.7),
      cone: new THREE.CylinderGeometry(0.15, 4.4, 9.2, 20, 1, true),
      shaft: new THREE.PlaneGeometry(9, 60),
    };
    this.models = createRoadModels(vehicleLo);
    this.coneMat = createConeMaterial(0xffc27a, 0.13);
    this.shaftMat = createLightShaftMaterial();
    this.waterMat = new THREE.MeshStandardMaterial({ color: 0x050b14, metalness: 0.9, roughness: 0.16, normalMap: materials.textures.normal.clone(), envMapIntensity: 1.8 });
    this.waterMat.normalMap.repeat.set(30, 12);
    this.waterMat.normalScale.set(0.6, 0.6);
  }

  createChunk() {
    const group = new THREE.Group();
    const meshes = {};
    for (const [name, cap] of Object.entries(CAP)) {
      const geo = name === "leaf" ? this.geo.leaf : this.geo.box;
      const m = new THREE.InstancedMesh(geo, this.materials.city[name], cap);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (name === "lit") m.layers.enable(1);
      m.receiveShadow = name === "concrete";
      meshes[name] = m;
      group.add(m);
    }
    const inst = (geo, mat, cap, layer) => {
      const m = new THREE.InstancedMesh(geo, mat, cap);
      m.count = 0;
      if (layer) m.layers.enable(1);
      group.add(m);
      return m;
    };
    const M = this.models, mm = this.materials.model;
    const chunk = {
      k: null,
      lamps: [],
      signal: null,
      group,
      meshes,
      rail: inst(M.rail.hi, mm.metal, 20),
      pole: inst(M.lamp.hi.metal, mm.metal, 10),
      head: inst(M.lamp.hi.lit, mm.lit, 10, true),
      cone: inst(this.geo.cone, this.coneMat, 10),
      parkedPaint: inst(M.parked.paint, M.parked.paintMat, 30),
      parkedRest: inst(M.parked.rest, M.parked.restMat, 30),
      points: createAssemblyPoints(POINT_CAP),
      shafts: [0, 1].map(() => {
        const s = new THREE.Mesh(this.geo.shaft, this.shaftMat);
        group.add(s);
        return s;
      }),
      water: new THREE.Mesh(new THREE.PlaneGeometry(700, CHUNK), this.waterMat),
      signalGroup: M.createSignal(),
    };
    chunk.water.rotation.x = -Math.PI / 2;
    chunk.water.position.set(0, -9, -CHUNK / 2);
    group.add(chunk.points, chunk.water, chunk.signalGroup.root);
    group.visible = false;
    this.scene.add(group);
    this.chunks.push(chunk);
    return chunk;
  }

  generate(chunk, k) {
    const W = this.writer;
    W.reset();
    const type = chunkType(k);
    const r = rng(k * 7919 + 1337);
    chunk.k = k;
    chunk.type = type;
    buildRoadSection(W, k, type, r);
    buildCity(W, k, type, r);

    for (const [name, mesh] of Object.entries(chunk.meshes)) {
      const [ess, det] = scratch[name];
      const arr = mesh.instanceMatrix.array, col = mesh.instanceColor.array;
      arr.set(ess.m.subarray(0, ess.n * 16), 0);
      arr.set(det.m.subarray(0, det.n * 16), ess.n * 16);
      col.set(ess.c.subarray(0, ess.n * 3), 0);
      col.set(det.c.subarray(0, det.n * 3), ess.n * 3);
      const total = ess.n + det.n;
      mesh.userData.ess = ess.n;
      mesh.userData.total = total;
      mesh.count = total;
      for (const a of [mesh.instanceMatrix, mesh.instanceColor]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, Math.max(1, total) * a.itemSize);
        a.needsUpdate = true;
      }
      if (total) mesh.computeBoundingSphere();
      mesh.visible = total > 0;
    }

    const place = (mesh, list, fn) => {
      mesh.count = list.length;
      list.forEach((d, i) => {
        fn(d);
        mesh.setMatrixAt(i, _m);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = list.length > 0;
      if (list.length) mesh.computeBoundingSphere();
    };
    const yawM = (x, y, z, yaw) => _m.makeRotationY(yaw).setPosition(x, y, z);
    place(chunk.rail, W.rails, (p) => yawM(p[0], 0, p[1], p[2]));
    place(chunk.pole, W.lampModels, (p) => yawM(p[0], 0, p[1], p[2]));
    place(chunk.head, W.lampModels, (p) => yawM(p[0], 0, p[1], p[2]));
    place(chunk.cone, W.lampModels, (p) => _m.identity().setPosition(p[0] + Math.cos(p[2]) * 2.5, 4.6, p[1]));
    const paints = [0x8a0f14, 0x0c1a3d, 0xcfd3da, 0x101014, 0x0d4f45, 0xb06a10, 0x3a1450, 0x606874];
    const col = new THREE.Color();
    place(chunk.parkedPaint, W.parked, (p) => yawM(p[0], p[1], p[2], p[3]));
    place(chunk.parkedRest, W.parked, (p) => yawM(p[0], p[1], p[2], p[3]));
    W.parked.forEach((p, i) => chunk.parkedPaint.setColorAt(i, col.setHex(paints[p[4]])));
    if (chunk.parkedPaint.instanceColor) chunk.parkedPaint.instanceColor.needsUpdate = true;

    chunk.points.userData.fill(W.points, W.pointColors);
    chunk.shafts.forEach((s, i) => {
      const d = W.shafts[i];
      s.visible = !!d;
      if (d) {
        s.position.set(d[0], d[1], d[2]);
        s.rotation.set(0, 0, (d[3] - 0.5) * 0.9);
      }
    });
    chunk.water.visible = type === "bridge";
    chunk.lamps = W.lamps.slice();
    chunk.signal = W.signal;
    chunk.signalGroup.root.visible = !!W.signal;
    if (W.signal) chunk.signalGroup.root.position.set(0, 0, W.signal.z);
    chunk.parts = W.parts + W.rails.length * this.models.rail.parts + W.lampModels.length * this.models.lamp.parts + W.parked.length * this.models.parked.parts;
    chunk.group.position.z = -k * CHUNK + this.offset;
    chunk.group.updateMatrixWorld(true);
  }

  /** Recycle chunks around the player. `budget` limits builds per call. */
  update(playerZ, time, budget = 1) {
    const cur = Math.floor(-(playerZ - this.offset) / CHUNK);
    const lo = cur - 1, hi = cur + this.ahead;
    while (this.chunks.length < hi - lo + 1) this.createChunk();
    for (let k = cur; k <= hi + 1 && budget > 0; k++) {
      const want = k > hi ? lo : k;
      if (this.chunks.some((c) => c.k === want)) continue;
      const free = this.chunks.find((c) => c.k === null || c.k < lo || c.k > hi);
      if (!free) break;
      this.generate(free, want);
      budget--;
    }
    let parts = 0;
    for (const c of this.chunks) {
      if (c.k === null) {
        c.group.visible = false;
        continue;
      }
      const dist = c.k - cur;
      const vis = c.k >= lo && c.k <= hi;
      c.group.visible = vis;
      if (!vis) continue;
      // LOD: distant chunks drop fine details and use light-weight models
      const near = dist <= this.lod;
      for (const mesh of Object.values(c.meshes)) mesh.count = dist <= this.lod + 1 ? mesh.userData.total : mesh.userData.ess;
      c.rail.geometry = near ? this.models.rail.hi : this.models.rail.lo;
      c.pole.geometry = near ? this.models.lamp.hi.metal : this.models.lamp.lo.metal;
      c.head.geometry = near ? this.models.lamp.hi.lit : this.models.lamp.lo.lit;
      parts += c.parts;
      if (c.signal) c.signalGroup.set(signalState(c.k, time));
    }
    this.totalParts = parts;
  }

  shift(dz) {
    this.offset += dz;
    for (const c of this.chunks) {
      c.group.position.z += dz;
      c.group.updateMatrixWorld(true);
    }
  }

  reset() {
    this.offset = 0;
    for (const c of this.chunks) c.k = null;
  }

  /** Lamp positions in world space near z (for the point-light pool). */
  lampsNear(z, out) {
    out.length = 0;
    for (const c of this.chunks) {
      if (!c.group.visible) continue;
      for (const l of c.lamps) {
        const wz = l[2] + c.group.position.z;
        const d = z - wz;
        if (d > -15 && d < 140) out.push([l[0], l[1], wz, Math.abs(d - 18), l[3]]);
      }
    }
    return out.sort((a, b) => a[3] - b[3]);
  }

  /** Nearest red/yellow traffic light ahead of position z going in direction dir. */
  signals(time) {
    const list = [];
    for (const c of this.chunks)
      if (c.k !== null && c.signal) list.push({ k: c.k, z: c.signal.z + c.group.position.z, state: signalState(c.k, time) });
    return list;
  }

  typeAt(z) {
    return chunkType(Math.floor(-(z - this.offset) / CHUNK));
  }
}
