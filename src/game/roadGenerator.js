// Multi-lane highway: wet asphalt surface, barriers, lamps, signs, signals,
// tunnels, bridges and interchanges.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CHUNK, ROAD_HALF } from "./config.js";
import { PartList } from "./parts.js";
import { makeSurface } from "./materials.js";
import { buildVehicleGeometry } from "./car.js";
import { ledPanel } from "./cityGenerator.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const STEEL = [0.45, 0.48, 0.52];
const POLE = [0.14, 0.15, 0.18];

/** Pole shell made of ring panels. */
function tube(P, mat, x, z, y0, y1, r, rings, seg, color) {
  for (let i = 0; i < rings; i++) {
    const a = y0 + ((y1 - y0) * i) / rings, b = y0 + ((y1 - y0) * (i + 1)) / rings;
    const ra = r * (1 - (0.35 * i) / rings), rb = r * (1 - (0.35 * (i + 1)) / rings);
    for (let j = 0; j < seg; j++) {
      const u = (j / seg) * Math.PI * 2, v = ((j + 1) / seg) * Math.PI * 2;
      P.quad(mat, V(x + Math.cos(u) * ra, a, z + Math.sin(u) * ra), V(x + Math.cos(v) * ra, a, z + Math.sin(v) * ra),
        V(x + Math.cos(v) * rb, b, z + Math.sin(v) * rb), V(x + Math.cos(u) * rb, b, z + Math.sin(u) * rb), color, V(x, (a + b) / 2, z), 0.02);
    }
  }
}

function lampModel(hi) {
  const P = new PartList();
  tube(P, "metal", 0, 0, 0, 8.6, 0.19, hi ? 62 : 5, hi ? 12 : 5, POLE);
  const arm = hi ? 30 : 5;
  for (let i = 0; i < arm; i++) {
    const t = (i + 0.5) / arm;
    const x = t * 2.4, y = 8.6 + Math.sin(t * Math.PI * 0.5) * 0.65;
    const rz = Math.cos(t * Math.PI * 0.5) * 0.4;
    if (hi) for (let j = 0; j < 6; j++) {
      const a = (j / 6) * Math.PI * 2;
      P.box("metal", x, y + Math.sin(a) * 0.055, Math.cos(a) * 0.055, 2.4 / arm, 0.05, 0.05, POLE, 0, 0, rz);
    } else P.box("metal", x, y, 0, 2.4 / arm + 0.05, 0.12, 0.12, POLE, 0, 0, rz);
  }
  const n = hi ? 10 : 2, m = hi ? 5 : 1;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) {
      const x = 2.15 + (i + 0.5) * (0.75 / n), z = -0.18 + (j + 0.5) * (0.36 / m);
      P.box("metal", x, 9.34, z, 0.75 / n - 0.008, 0.1, 0.36 / m - 0.008, POLE);
      P.box("lit", x, 9.26, z, 0.7 / n - 0.012, 0.035, 0.34 / m - 0.015, [4.2, 2.8, 1.4]);
    }
  const geos = P.build();
  return { geos, parts: P.count };
}

function railModel(hi) {
  const P = new PartList();
  const segs = hi ? 160 : 4;
  const profile = [[0.0, 0.5], [0.09, 0.58], [0.0, 0.66], [0.0, 0.7], [0.09, 0.78], [0.0, 0.86], [-0.03, 0.86]];
  for (let i = 0; i < segs; i++) {
    const a = -10 * (i / segs), b = -10 * ((i + 1) / segs);
    for (let j = 0; j < profile.length - 1; j++)
      for (const s of [1, -1]) {
        if (s < 0 && (j > 3 || !hi)) continue;
        const [x0, y0] = profile[j], [x1, y1] = profile[j + 1];
        P.quad("metal", V(x0 * s, y0, a), V(x1 * s, y1, a), V(x1 * s, y1, b), V(x0 * s, y0, b), STEEL, V(-s, (y0 + y1) / 2, (a + b) / 2), 0.015);
      }
  }
  for (let i = 0; i < 5; i++) {
    const z = -1 - i * 2;
    for (let k = 0; k < (hi ? 9 : 1); k++) P.box("metal", 0, hi ? 0.05 + k * 0.09 : 0.4, z, 0.07, hi ? 0.085 : 0.8, 0.14, POLE);
    P.box("metal", 0, 0.93, z, 0.12, 0.09, 0.05, [1.6, 0.7, 0.1]);
  }
  return { geo: P.build().metal, parts: P.count };
}

function parkedModel(vehicle) {
  const paint = [], rest = [];
  const add = (geo, key, dx = 0, dz = 0) => {
    const g = geo.clone();
    g.translate(dx, dx || dz ? 0.36 : 0, dz);
    (key === "paint" ? paint : rest).push(g);
  };
  for (const [k, g] of Object.entries(vehicle.body)) add(g, k);
  for (const z of [-1, 1])
    for (const side of [0, 1])
      for (const [k, g] of Object.entries(vehicle.wheels[side])) add(g, k, side ? 0.87 : -0.87, z * vehicle.style.wheelZ);
  return {
    paint: mergeGeometries(paint),
    rest: mergeGeometries(rest),
    paintMat: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.65, roughness: 0.3 }),
    restMat: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.5, roughness: 0.35 }),
    parts: vehicle.parts,
  };
}

function signalModel() {
  const metal = new PartList();
  const lamps = [new PartList(), new PartList(), new PartList()]; // red, yellow, green
  const colors = [[4, 0.15, 0.1], [4, 2.2, 0.1], [0.1, 4, 1.2]];
  for (const side of [-1, 1]) {
    tube(metal, "metal", side * 12.4, 0, 0, 7.4, 0.2, 30, 10, POLE);
    for (let i = 0; i < 80; i++) metal.box("metal", side * (12.4 - (i + 0.5) * 0.14), 7.2, 0, 0.135, 0.16, 0.16, POLE);
    for (const x of [3.7, 8.8]) {
      for (let i = 0; i < 6; i++)
        for (let j = 0; j < 14; j++) metal.box("metal", side * x - 0.25 + i * 0.1, 5.65 + j * 0.105, -0.12, 0.095, 0.1, 0.2, [0.03, 0.03, 0.035]);
      colors.forEach((c, n) => {
        for (let i = -4; i <= 4; i++)
          for (let j = -4; j <= 4; j++)
            if (i * i + j * j <= 17) lamps[n].box("lit", side * x + i * 0.045, 6.85 - n * 0.45 + j * 0.045, 0.0, 0.036, 0.036, 0.03, c);
      });
    }
  }
  return { metal: metal.build().metal, lamps: lamps.map((l) => l.build().lit) };
}

export function createRoadModels(vehicleLo) {
  const lh = lampModel(true), ll = lampModel(false);
  const rh = railModel(true), rl = railModel(false);
  const sig = signalModel();
  const sigMetal = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.4 });
  return {
    lamp: { hi: lh.geos, lo: ll.geos, parts: lh.parts },
    rail: { hi: rh.geo, lo: rl.geo, parts: rh.parts },
    parked: parkedModel(vehicleLo),
    createSignal() {
      const root = new THREE.Group();
      root.add(new THREE.Mesh(sig.metal, sigMetal));
      const mats = sig.lamps.map((g) => {
        const m = new THREE.MeshBasicMaterial({ vertexColors: true });
        const mesh = new THREE.Mesh(g, m);
        mesh.layers.enable(1);
        root.add(mesh);
        return m;
      });
      return {
        root,
        set(state) {
          const on = state === 0 ? 2 : state === 1 ? 1 : 0;
          mats.forEach((m, i) => m.color.setScalar(i === on ? 1 : 0.04));
        },
      };
    },
  };
}

/** Per-chunk road infrastructure, written into the chunk part buffers. */
export function buildRoadSection(W, k, type, r) {
  const L = CHUNK;

  // barriers and lamps
  for (let i = 0; i < 10; i++) {
    W.rails.push([-(ROAD_HALF + 0.35), -i * 10, 0]);
    W.rails.push([ROAD_HALF + 0.35, -i * 10, Math.PI]);
  }
  if (type !== "tunnel")
    for (let i = 0; i < 3; i++) {
      for (const side of [-1, 1]) {
        const z = -10 - i * 33 - (side > 0 ? 16 : 0);
        if (type === "crosswalk" && Math.abs(z + 50) < 12) continue;
        W.lampModels.push([side * 13.3, z, side > 0 ? Math.PI : 0]);
        W.lamps.push([side * 10.8, 8.9, z, 0]);
      }
    }

  // ground: tiled sidewalks, curbs and plazas
  if (type !== "bridge") {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 50; i++) {
        for (let j = 0; j < 5; j++) {
          const v = 0.16 + ((i * 7 + j * 3) % 5) * 0.014;
          W.box("concrete", side * (13.1 + j * 1.62), 0.02, -1 - i * 2, 1.58, 0.14, 1.96, 0, [v, v, v * 1.06]);
        }
        W.box("concrete", side * 12.05, 0.06, -1 - i * 2, 0.4, 0.22, 1.9, 0, i % 2 ? [0.5, 0.5, 0.5] : [0.24, 0.24, 0.26]);
      }
      W.box("concrete", side * 110, -0.28, -L / 2, 178, 0.5, L, 0, [0.045, 0.048, 0.062]);
    }
  } else {
    // bridge: pylons, suspension cables, deck girders
    const red = [0.5, 0.1, 0.07];
    for (const side of [-1, 1]) {
      const x = side * 13.2;
      for (let i = 0; i < 50; i++) {
        W.box("metal", side * 12.3, -0.9, -1 - i * 2, 0.5, 1.8, 1.9, 0, red);
        W.box("lit", side * 12.6, -0.15, -1 - i * 2, 0.08, 0.1, 0.7, 0, [0.2, 1.4, 2.2]);
        W.box("concrete", side * 11.95, 0.05, -1 - i * 2, 0.5, 0.2, 1.96, 0, [0.3, 0.3, 0.32]);
      }
      for (let y = 0; y < 60; y++)
        for (let q = 0; q < 4; q++)
          W.box("metal", x + (q % 2) * 0.62, -9 + y * 0.72 + 0.36, -50 + Math.floor(q / 2) * 0.9, 0.6, 0.68, 0.86, 0, red);
      W.box("lit", x + 0.3, 34.6, -49.5, 0.5, 0.8, 0.5, 0, [4, 0.2, 0.1]);
      // catenary cable
      let prev = [x, 33.6, -50];
      for (const dir of [-1, 1]) {
        prev = [x, 33.6, -50];
        for (let i = 1; i <= 25; i++) {
          const t = i / 25;
          const p = [x, 2.2 + 31.4 * (1 - t) * (1 - t), -50 + dir * 50 * t];
          W.beam("metal", prev, p, 0.24, red);
          if (i % 2 === 0) W.beam("metal", [x, 0.4, p[2]], p, 0.07, STEEL);
          W.edge(prev[0], prev[1], prev[2], p[0], p[1], p[2], 5, [2, 0.5, 0.2]);
          prev = p;
        }
      }
    }
    for (const y of [17, 31]) for (let i = 0; i < 40; i++) W.box("metal", -13 + i * 0.67, y, -50, 0.65, 1.2, 0.8, 0, red);
  }

  if (type === "tunnel") buildTunnel(W, k);

  if (type === "interchange") {
    const z = -50;
    for (let i = 0; i < 80; i++) {
      const x = -79 + i * 2;
      for (let j = 0; j < 7; j++) W.box("concrete", x, 9.2, z - 6 + j * 2, 1.96, 0.8, 1.96, 0, [0.22, 0.23, 0.26]);
      for (const s of [-1, 1]) {
        W.box("metal", x, 10.1, z + s * 7, 1.9, 0.9, 0.15, 0, STEEL);
        W.box("lit", x, 8.85, z + s * 7.05, 1.4, 0.12, 0.08, 0, [0.2, 1.4, 2.4]);
      }
    }
    for (const x of [-14.5, 14.5, -45, 45])
      for (let y = 0; y < 18; y++)
        for (let q = 0; q < 6; q++) W.box("concrete", x + (q % 3) * 0.75 - 0.75, y * 0.48 + 0.24, z + (q < 3 ? -2.5 : 2.5), 0.72, 0.46, 0.9, 0, [0.3, 0.3, 0.33]);
    for (let i = 0; i < 12; i++) W.parked.push([-70 + i * 12 + r() * 4, 9.62, z + (i % 2 ? 3 : -3), i % 2 ? Math.PI / 2 : -Math.PI / 2, Math.floor(r() * 8)]);
    // ramps beside the highway
    for (const side of [-1, 1])
      for (let i = 0; i < 22; i++) {
        const t0 = i / 22, t1 = (i + 1) / 22;
        const p = (t) => [side * (27 - 7 * Math.sin(t * Math.PI)), 9.2 * t * t * (3 - 2 * t) + 0.1, (side > 0 ? -2 : -98) + side * -41 * t];
        W.beam("concrete", p(t0), p(t1), 5, [0.2, 0.2, 0.23], 0.5);
        const a = p(t0), b = p(t1);
        for (const e of [-2.5, 2.5]) W.beam("metal", [a[0] + e, a[1] + 0.7, a[2]], [b[0] + e, b[1] + 0.7, b[2]], 0.14, STEEL);
        W.edge(a[0] - side * 2.5, a[1] + 0.9, a[2], b[0] - side * 2.5, b[1] + 0.9, b[2], 6, [0.2, 1.2, 2.2]);
      }
  }

  if (type === "crosswalk") {
    W.signal = { z: -50 };
    for (let x = -10.8; x <= 10.8; x += 1.2)
      for (let j = 0; j < 8; j++) W.box("concrete", x, 0.03, -43.4 - j * 0.5, 0.62, 0.02, 0.48, 0, [1.4, 1.4, 1.35]);
    for (let i = 0; i < 44; i++) W.box("lit", -10.75 + i * 0.5, 0.03, -42.4, 0.4, 0.02, 0.22, 0, [0.9, 0.9, 0.9]);
  }

  // overhead gantry signs built from LED elements
  if (((k % 3) + 3) % 3 === 1 && (type === "city" || type === "parking")) {
    const z = -70;
    const texts = ["ЦЕНТР  2 КМ", "МОСТ  1 КМ", "PARTICLE CITY", "ТОННЕЛЬ ▲", "АЭРОПОРТ ➜"];
    for (const side of [-1, 1])
      for (let y = 0; y < 18; y++) W.box("metal", side * 12.6, y * 0.44 + 0.22, z, 0.34, 0.42, 0.34, 0, STEEL);
    for (let i = 0; i < 42; i++) {
      const x = -12.6 + i * 0.6;
      W.box("metal", x + 0.3, 7.9, z, 0.6, 0.12, 0.12, 0, STEEL);
      W.box("metal", x + 0.3, 7.2, z, 0.6, 0.12, 0.12, 0, STEEL);
      W.beam("metal", [x, 7.2, z], [x + 0.6, 7.9, z], 0.07, STEEL);
    }
    ledPanel(W, 5.4, 8.95, z + 0.12, 0, 9.8, 1.9, 88, 15, texts[Math.floor(r() * texts.length)], [1.9, 2.1, 2.2], [0.005, 0.09, 0.07]);
    ledPanel(W, -5.4, 8.95, z + 0.12, 0, 9.8, 1.9, 88, 15, "СКОРОСТЬ 300", [2.4, 1.3, 0.15], [0.03, 0.018, 0.004]);
  }
}

function buildTunnel(W, k) {
  const first = (((k % 24) + 24) % 24) === 8;
  const last = (((k % 24) + 24) % 24) === 10;
  const N = 28;
  const pt = (i) => {
    const a = (i / N) * Math.PI;
    const c = Math.cos(a), s = Math.sin(a);
    return [Math.sign(c) * Math.pow(Math.abs(c), 0.45) * 13.9, Math.pow(s, 0.6) * 10.2];
  };
  for (let j = 0; j < 50; j++) {
    const z = -1 - j * 2;
    const rib = j % 10 === 0;
    for (let i = 0; i < N; i++) {
      const p = pt(i), q = pt(i + 1);
      const v = 0.2 + ((i + j) % 3) * 0.025;
      const mat = rib ? "metal" : i % 13 === 3 && j % 2 === 0 ? "lit" : "concrete";
      const color = mat === "lit" ? (i < N / 2 ? [2.6, 1.7, 0.8] : [2.6, 1.7, 0.8]) : rib ? [0.5, 0.52, 0.56] : [v, v, v * 1.12];
      W.beam(mat, [p[0], p[1], z], [q[0], q[1], z], 1.96, color, 0.32);
    }
    for (const side of [-1, 1]) W.box("lit", side * 13.4, 1.3, z, 0.12, 0.12, 1.5, 0, [0.15, 1.5, 2.2]);
    if (j % 8 === 4) W.lamps.push([0, 8.6, z, 1]);
  }
  for (const [on, z] of [[first, 0.2], [last, -100.2]]) {
    if (!on) continue;
    for (let x = -22; x <= 22; x += 1.4)
      for (let y = 0.5; y < 16; y += 1) {
        const a = Math.abs(x) / 14;
        const inside = a < 1 && y < 10.2 * Math.pow(Math.max(0, 1 - Math.pow(a, 4.4)), 0.3) + 0.4;
        if (!inside) W.box("concrete", x, y, z, 1.36, 0.96, 1.2, 0, [0.2, 0.2, 0.24]);
      }
    for (let i = 0; i < N; i++) {
      const p = pt(i), q = pt(i + 1);
      W.beam("lit", [p[0], p[1] + 0.2, z + 0.65], [q[0], q[1] + 0.2, z + 0.65], 0.12, [0.2, 2, 2.8], 0.16);
      W.edge(p[0], p[1] + 0.5, z + 0.8, q[0], q[1] + 0.5, z + 0.8, 8, [0.3, 1.5, 2.5]);
    }
  }
}

/** Single long road deck that follows the player; markings & puddles are procedural. */
export function createRoadSurface() {
  const tex = makeSurface(256, 32, 2.2, 5);
  const uniforms = {
    uOffset: { value: 0 },
    uReflect: { value: null },
    uReflectMatrix: { value: new THREE.Matrix4() },
    uReflectOn: { value: 0 },
    uHalf: { value: ROAD_HALF },
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.0, normalMap: tex.normal, normalScale: new THREE.Vector2(0.5, 0.5), envMapIntensity: 0.8 });
  tex.normal.repeat.set(5, 240);
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vW; uniform mat4 uReflectMatrix; varying vec4 vRef;")
      .replace("#include <fog_vertex>", "#include <fog_vertex>\nvW = (modelMatrix * vec4(transformed,1.0)).xyz; vRef = uReflectMatrix * vec4(vW,1.0);");
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vW; varying vec4 vRef;
        uniform float uOffset; uniform sampler2D uReflect; uniform float uReflectOn; uniform float uHalf;
        float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
        float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
        float stripe(float x, float c, float w){ float aa = fwidth(x); return 1.0 - smoothstep(w-aa, w+aa, abs(x-c)); }
        float gWet, gPaint, gGrain;`,
      )
      .replace(
        "#include <map_fragment>",
        `float az = mod(vW.z - uOffset, 2400.0);
        vec2 rp = vec2(vW.x, az);
        gGrain = h21(floor(rp*38.0));
        float gFade = 1.0 - smoothstep(8.0, 45.0, length(vViewPosition));
        float big = vn(rp*vec2(0.22,0.07))*0.7 + vn(rp*0.6)*0.3;
        gWet = smoothstep(0.42, 0.66, big);
        float ax = abs(vW.x);
        float tyre = exp(-pow((mod(ax,3.6)-1.9-0.85)*2.2,2.0)) + exp(-pow((mod(ax,3.6)-1.9+0.85)*2.2,2.0));
        vec3 asphalt = vec3(0.036,0.038,0.044) * (0.8 + 0.4*vn(rp*2.5)) * (1.0 + (gGrain-0.5)*0.9*gFade);
        asphalt *= 1.0 - tyre*0.22;
        float crack = 1.0 - smoothstep(0.0, 0.025, abs(vn(rp*vec2(0.9,0.35))-0.5));
        asphalt *= 1.0 - crack*0.35*step(0.62, vn(rp*0.11));
        float dash = step(mod(az, 9.0), 4.2);
        float white = (stripe(ax, 3.7, 0.08) + stripe(ax, 7.3, 0.08))*dash + stripe(ax, uHalf-0.45, 0.11);
        float yellow = stripe(ax, 0.17, 0.065);
        gPaint = clamp(white+yellow,0.0,1.0) * (0.75 + 0.25*vn(rp*7.0));
        vec3 col = mix(asphalt, vec3(0.62,0.64,0.66), clamp(white,0.0,1.0)*0.9);
        col = mix(col, vec3(0.75,0.45,0.04), yellow*0.9);
        col *= 1.0 - 0.45*gWet*(1.0-gPaint);
        col *= mix(0.55, 1.0, smoothstep(uHalf+0.5, uHalf-0.9, ax));
        float stud = stripe(ax, 3.7, 0.07) * step(abs(mod(az,18.0)-7.0), 0.09);
        diffuseColor.rgb = col;`,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(0.72, 0.1, gWet); roughnessFactor = mix(roughnessFactor, 0.35, gPaint);")
      .replace(
        "#include <normal_fragment_maps>",
        `vec3 baseNormal = normal;
        #include <normal_fragment_maps>
        normal = normalize(mix(normal, baseNormal, gWet*0.92));`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `totalEmissiveRadiance += vec3(1.6,0.9,0.2)*stud + vec3(gPaint*0.018);
        if (uReflectOn > 0.5) {
          vec2 uv = vRef.xy / vRef.w;
          vec2 dist = vec2(vn(rp*3.0)-0.5, vn(rp*3.0+17.0)-0.5) * mix(0.03, 0.004, gWet);
          float blur = mix(0.03, 0.006, gWet);
          vec3 ref = vec3(0.0);
          for (int i = -3; i <= 3; i++) ref += texture2D(uReflect, uv + dist + vec2(0.0, float(i)*blur)).rgb * (1.0 - abs(float(i))*0.22);
          ref /= 4.36;
          vec3 V = normalize(cameraPosition - vW);
          float fres = 0.12 + 0.88*pow(1.0 - clamp(V.y,0.0,1.0), 3.0);
          totalEmissiveRadiance += min(ref, vec3(6.0)) * fres * mix(0.2, 0.85, gWet) * (1.0 - gPaint*0.5);
        }`,
      );
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(23.9, 1200).rotateX(-Math.PI / 2), mat);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}
