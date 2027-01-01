export const CHUNK = 100;
export const ROAD_HALF = 11.4;
export const LANES_SAME = [1.9, 5.5, 9.1];
export const LANES_ONCOMING = [-1.9, -5.5, -9.1];
export const REBASE = 2000;

export const QUALITY = {
  low: { pr: 0.75, ahead: 4, ssao: false, dof: false, motion: false, reflect: 0, shadows: false, particles: 0.25, lod: 0, gpgpu: false, lights: 3, rays: false },
  medium: { pr: 1, ahead: 5, ssao: false, dof: false, motion: true, reflect: 0.25, shadows: false, particles: 0.55, lod: 1, gpgpu: false, lights: 4, rays: true },
  high: { pr: 1.25, ahead: 7, ssao: true, dof: true, motion: true, reflect: 0.4, shadows: true, particles: 0.8, lod: 2, gpgpu: true, lights: 6, rays: true },
  ultra: { pr: 2, ahead: 9, ssao: true, dof: true, motion: true, reflect: 0.5, shadows: true, particles: 1, lod: 3, gpgpu: true, lights: 8, rays: true },
};

export const QUALITY_LEVELS = ["low", "medium", "high", "ultra"];
export const QUALITY_LABELS = { low: "Низкое", medium: "Среднее", high: "Высокое", ultra: "Ультра" };

// Control settings
export const CONTROL = {
  buttons: "buttons",
  tilt: "tilt",
};

export function rng(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const chunkType = (k) => {
  const m = ((k % 24) + 24) % 24;
  if (m >= 8 && m <= 10) return "tunnel";
  if (m >= 15 && m <= 17) return "bridge";
  if (m === 4 || m === 20) return "interchange";
  if (m === 2 || m === 12) return "crosswalk";
  if (m === 6 || m === 22) return "parking";
  return "city";
};

/** Traffic light state for crosswalk chunk k at time t: 0 green, 1 yellow, 2 red */
export const signalState = (k, t) => {
  const p = (t + k * 3.7) % 18;
  return p < 11 ? 0 : p < 13 ? 1 : 2;
};
