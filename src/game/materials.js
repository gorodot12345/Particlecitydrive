// PBR material library with procedural albedo / roughness / normal textures
// and "assembly" vertex animation (parts fly together into shapes).
import * as THREE from "three";

export const shared = {
  uTime: { value: 0 },
  uAsmFar: { value: 300 },
  uAsmRange: { value: 150 },
  uIntro: { value: 0 },
};

function noiseField(size, cells, seed) {
  const g = [];
  let s = seed;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < cells * cells; i++) g.push(r());
  return (x, y) => {
    const fx = (x / size) * cells;
    const fy = (y / size) * cells;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    let tx = fx - ix;
    let ty = fy - iy;
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    const at = (a, b) => g[(((b % cells) + cells) % cells) * cells + (((a % cells) + cells) % cells)];
    const top = at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx;
    const bot = at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx;
    return top * (1 - ty) + bot * ty;
  };
}

function canvasTex(size, fn, srgb = false) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [r, g, b] = fn(x, y);
      const i = (y * size + x) * 4;
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeSurface(size, cells, strength, seed) {
  const a = noiseField(size, cells, seed);
  const b = noiseField(size, cells * 4, seed + 7);
  const h = (x, y) => a(x, y) * 0.5 + b(x, y) * 0.5;
  const normal = canvasTex(size, (x, y) => {
    const dx = (h(x + 1, y) - h(x - 1, y)) * strength;
    const dy = (h(x, y + 1) - h(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    return [(-dx / l) * 127 + 128, (dy / l) * 127 + 128, (1 / l) * 127 + 128];
  });
  const albedo = canvasTex(size, (x, y) => {
    const v = 180 + h(x, y) * 75;
    return [v, v, v];
  }, true);
  const rough = canvasTex(size, (x, y) => {
    const v = 150 + b(x, y) * 105;
    return [v, v, v];
  });
  return { normal, albedo, rough };
}

const ASM_HEAD = `
uniform float uAsmFar; uniform float uAsmRange; uniform float uIntro; uniform float uTime;
varying float vAO; varying float vBuild;
`;

const ASM_PROJECT = `
vec4 mvPosition = vec4(transformed, 1.0);
vAO = 1.0; vBuild = 0.0;
#ifdef USE_INSTANCING
  vec3 ip = instanceMatrix[3].xyz;
  vec4 vp = modelViewMatrix * vec4(ip, 1.0);
  float hh = fract(sin(dot(ip.xz + ip.y, vec2(12.9898, 78.233))) * 43758.5453);
  float viewDist = -vp.z;
  // Only show assembly particles at distance; objects are smooth near camera
  float distFade = smoothstep(25.0, 100.0, viewDist);
  float t = clamp((uAsmFar + vp.z - hh * uAsmRange * 0.5 - ip.y * 0.35) / (uAsmRange * 0.5), 0.0, 1.0);
  t = min(t, clamp(uIntro * 2.2 - hh - ip.y * 0.006, 0.0, 1.0));
  // Assembly transition: objects snap together further from camera
  float asmDist = clamp((uAsmFar - 10.0 + vp.z - hh * uAsmRange * 0.3) / (uAsmRange * 0.45), 0.0, 1.0);
  float e = asmDist * asmDist * (3.0 - 2.0 * asmDist);
  e = max(e, distFade);
  mvPosition.xyz *= mix(0.2, 1.0, e);
  mvPosition = instanceMatrix * mvPosition;
  mvPosition.xyz += (1.0 - e) * vec3(sin(hh * 40.0) * 12.0, 6.0 + hh * 24.0, cos(hh * 70.0) * 12.0);
  vAO = mix(0.38, 1.0, smoothstep(0.0, 14.0, mvPosition.y));
  vBuild = e * (1.0 - e) * 4.0 * distFade;
#endif
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;
`;

/** Instanced building materials: distance-driven assembly + height ambient occlusion. */
export function instancedAssembly(mat) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\n" + ASM_HEAD)
      .replace("#include <project_vertex>", ASM_PROJECT);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vAO; varying float vBuild;")
      .replace(
        "#include <opaque_fragment>",
        "outgoingLight = outgoingLight * vAO + vec3(0.1, 0.7, 1.4) * vBuild * 0.8;\n#include <opaque_fragment>",
      );
  };
  mat.customProgramCacheKey = () => "iasm-" + mat.type;
  return mat;
}

/** Merged-part models (cars): parts fly in from a cloud, driven by a uniform. */
export function partAssembly(mat, uniform) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uAssemble = uniform;
    sh.vertexShader = sh.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float uAssemble; attribute vec3 aCenter; attribute float aSeed; varying float vB;",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        float t = clamp(uAssemble * 2.0 - aSeed, 0.0, 1.0);
        float e = t * t * (3.0 - 2.0 * t);
        vec3 dir = vec3(sin(aSeed * 91.0), abs(cos(aSeed * 47.0)) + 0.2, sin(aSeed * 173.0));
        float a = (1.0 - e) * 5.0 * (aSeed - 0.5);
        vec3 rel = transformed - aCenter;
        rel.xz = mat2(cos(a), sin(a), -sin(a), cos(a)) * rel.xz;
        transformed = aCenter + rel + dir * (1.0 - e) * 3.2;
        vB = e * (1.0 - e) * 4.0;`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vB;")
      .replace("#include <opaque_fragment>", "outgoingLight = outgoingLight + vec3(0.1, 0.8, 1.6) * vB;\n#include <opaque_fragment>");
  };
  mat.customProgramCacheKey = () => "pasm-" + mat.type;
  return mat;
}

export function createMaterials() {
  const concrete = makeSurface(128, 8, 3, 11);
  const S = THREE.MeshStandardMaterial;
  return {
    textures: concrete,
    // instanced city materials (per-instance colour)
    city: {
      concrete: instancedAssembly(new S({ roughness: 0.85, metalness: 0.02, map: concrete.albedo, normalMap: concrete.normal, roughnessMap: concrete.rough })),
      glass: instancedAssembly(new S({ roughness: 0.07, metalness: 0.9, envMapIntensity: 1.5 })),
      metal: instancedAssembly(new S({ roughness: 0.35, metalness: 0.8 })),
      lit: instancedAssembly(new THREE.MeshBasicMaterial()),
      leaf: instancedAssembly(new S({ roughness: 0.75, metalness: 0 })),
    },
    // merged roadside models (vertex colours)
    model: {
      metal: new S({ vertexColors: true, roughness: 0.38, metalness: 0.75 }),
      lit: new THREE.MeshBasicMaterial({ vertexColors: true }),
    },
  };
}

/** Per-vehicle material set. `uniform` enables assembly animation. */
export function vehicleMaterials(color, uniform) {
  const P = THREE.MeshPhysicalMaterial;
  const S = THREE.MeshStandardMaterial;
  const set = {
    paint: new P({ color, vertexColors: true, metalness: 0.65, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.6 }),
    glass: new P({ vertexColors: true, metalness: 0.2, roughness: 0.03, transparent: true, opacity: 0.64, envMapIntensity: 2.2, depthWrite: false }),
    chrome: new S({ vertexColors: true, metalness: 1, roughness: 0.14, envMapIntensity: 1.6 }),
    plastic: new S({ vertexColors: true, metalness: 0.05, roughness: 0.5 }),
    rubber: new S({ vertexColors: true, metalness: 0, roughness: 0.92 }),
    head: new THREE.MeshBasicMaterial({ vertexColors: true }),
    tail: new THREE.MeshBasicMaterial({ vertexColors: true }),
  };
  if (uniform) for (const m of Object.values(set)) partAssembly(m, uniform);
  return set;
}
