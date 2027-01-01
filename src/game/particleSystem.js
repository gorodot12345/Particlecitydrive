// GPU particle systems. Motion is computed in vertex shaders; the turbulence swarm
// uses GPGPU float textures (GPUComputationRenderer).
import * as THREE from "three";
import { GPUComputationRenderer } from "three/examples/jsm/misc/GPUComputationRenderer.js";
import { shared } from "./materials.js";

const pixel = { value: 1 };
export const setParticlePixelRatio = (v) => (pixel.value = v);

const FRAG = `varying vec3 vC; varying float vA;
void main(){
  vec2 p = gl_PointCoord - 0.5; float d = length(p);
  float a = smoothstep(0.5, 0.05, d) * vA;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vC * a, a);
}`;

function pointsMaterial(vertexShader, uniforms = {}, additive = true) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uPR: pixel, ...uniforms },
    vertexShader: "uniform float uTime; uniform float uPR; varying vec3 vC; varying float vA;\n" + vertexShader,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

function randomPoints(count, fill, material) {
  const pos = new Float32Array(count * 3), rnd = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const p = fill(i);
    pos.set(p, i * 3);
    rnd.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aRnd", new THREE.BufferAttribute(rnd, 4));
  const pts = new THREE.Points(g, material);
  pts.frustumCulled = false;
  pts.userData.max = count;
  return pts;
}

// ---------- building assembly ----------
let assemblyMat;
export function createAssemblyPoints(cap) {
  assemblyMat ||= pointsMaterial(
    `uniform float uAsmFar; uniform float uAsmRange; uniform float uIntro; attribute vec3 aColor;
    void main(){
      float h = fract(sin(dot(position.xz + position.y, vec2(12.9898,78.233)))*43758.5453);
      vec4 t0 = modelViewMatrix * vec4(position,1.0);
      float viewDist = -t0.z;
      // Particles only visible far away, smoothly fade out near camera/objects
      float distFade = smoothstep(30.0, 120.0, viewDist);
      float t = clamp((uAsmFar + 50.0 + t0.z - h*uAsmRange*0.5 - position.y*0.35)/(uAsmRange*0.65), 0.0, 1.0);
      t = min(t, clamp(uIntro*2.2 - h - position.y*0.006, 0.0, 1.0));
      // Make assembly transition happen further from camera so objects look smooth up close
      float assemblyT = clamp((uAsmFar - 20.0 + t0.z - h*uAsmRange*0.3)/(uAsmRange*0.5), 0.0, 1.0);
      float e = assemblyT*assemblyT*(3.0-2.0*assemblyT);
      e = max(e, distFade);
      vec3 p = position + (1.0-e)*vec3(sin(h*90.0+uTime)*18.0, -position.y*0.8 + h*6.0, cos(h*50.0+uTime*0.7)*18.0);
      float moving = e*(1.0-e)*4.0;
      float twinkle = 0.5 + 0.5*sin(uTime*2.0 - position.y*0.22 + h*6.0);
      vec4 mv = modelViewMatrix * vec4(p,1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = clamp((0.3 + moving*0.4) * 420.0 / -mv.z, 1.0, 9.0) * uPR;
      vC = aColor * (0.45 + moving*0.9);
      // Only show particles at distance, hide near objects
      vA = (0.16 + 0.3*pow(twinkle,6.0) + moving*0.8) * step(0.001, t) * distFade * exp(-pow(-mv.z*0.0022,2.0));
    }`,
    { uAsmFar: shared.uAsmFar, uAsmRange: shared.uAsmRange, uIntro: shared.uIntro },
  );
  const g = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(cap * 3), 3);
  const col = new THREE.BufferAttribute(new Float32Array(cap * 3), 3);
  g.setAttribute("position", pos);
  g.setAttribute("aColor", col);
  const pts = new THREE.Points(g, assemblyMat);
  pts.userData.fill = (p, c) => {
    pos.array.set(p);
    col.array.set(c);
    pos.needsUpdate = col.needsUpdate = true;
    g.setDrawRange(0, p.length / 3);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 40, -50), 180);
  };
  pts.layers.enable(1);
  return pts;
}

// ---------- ring-buffer emitter (dust, exhaust, sparks) ----------
class Emitter {
  constructor(count, { gravity, grow, size, color, alpha, drag, additive }) {
    this.count = count;
    this.head = 0;
    const attr = (n) => new THREE.BufferAttribute(new Float32Array(count * n), n).setUsage(THREE.DynamicDrawUsage);
    this.start = attr(3);
    this.vel = attr(3);
    this.data = attr(3); // birth, life, seed
    for (let i = 0; i < count; i++) this.data.array[i * 3] = -100;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", this.start);
    g.setAttribute("aVel", this.vel);
    g.setAttribute("aData", this.data);
    this.points = new THREE.Points(
      g,
      pointsMaterial(
        `attribute vec3 aVel; attribute vec3 aData; uniform float uG, uGrow, uSize, uAlpha, uDrag; uniform vec3 uColor;
        void main(){
          float age = uTime - aData.x; float k = age / max(aData.y, 0.01);
          float dt = (1.0 - exp(-uDrag*age)) / uDrag;
          vec3 p = position + aVel*dt + vec3(0.0, uG*age*age*0.5, 0.0);
          p.x += sin(aData.z*40.0 + age*3.0)*age*0.3;
          p.y = max(p.y, 0.04);
          vec4 mv = modelViewMatrix * vec4(p,1.0);
          gl_Position = projectionMatrix * mv;
          float alive = step(0.0, age) * step(k, 1.0);
          gl_PointSize = min(uSize*(1.0 + k*uGrow)*(0.6+aData.z*0.8) * 500.0 / max(-mv.z, 0.6), 90.0) * uPR * alive;
          vC = uColor; vA = uAlpha * (1.0-k) * smoothstep(0.0,0.08,k) * alive * smoothstep(0.8, 3.0, -mv.z);
        }`,
        { uG: { value: gravity }, uGrow: { value: grow }, uSize: { value: size }, uColor: { value: new THREE.Color(...color) }, uAlpha: { value: alpha }, uDrag: { value: drag } },
        additive,
      ),
    );
    this.points.frustumCulled = false;
    this.dirty = [];
  }

  emit(x, y, z, vx, vy, vz, life) {
    const i = this.head;
    this.head = (i + 1) % this.count;
    this.start.array.set([x, y, z], i * 3);
    this.vel.array.set([vx, vy, vz], i * 3);
    this.data.array.set([shared.uTime.value, life, Math.random()], i * 3);
    this.changed = true;
  }

  flush() {
    if (!this.changed) return;
    this.start.needsUpdate = this.vel.needsUpdate = this.data.needsUpdate = true;
    this.changed = false;
  }

  clear() {
    for (let i = 0; i < this.count; i++) this.data.array[i * 3] = -100;
    this.data.needsUpdate = true;
  }
}

// ---------- ribbon light trail ----------
class Ribbon {
  constructor(color) {
    this.n = 22;
    this.pts = [];
    this.pos = new THREE.BufferAttribute(new Float32Array(this.n * 6), 3);
    const a = new Float32Array(this.n * 2);
    const side = new Float32Array(this.n * 2);
    const idx = [];
    for (let i = 0; i < this.n; i++) {
      a[i * 2] = a[i * 2 + 1] = 1 - i / (this.n - 1);
      side[i * 2] = 0;
      side[i * 2 + 1] = 1;
      if (i < this.n - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", this.pos);
    g.setAttribute("aA", new THREE.BufferAttribute(a, 1));
    g.setAttribute("aS", new THREE.BufferAttribute(side, 1));
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uC: { value: new THREE.Color(...color) }, uI: { value: 0 } },
      vertexShader: `attribute float aA; attribute float aS; varying float vA; varying float vS; void main(){ vA=aA; vS=aS; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 uC; uniform float uI; varying float vA; varying float vS; void main(){ float e = sin(vS*3.14159); gl_FragColor = vec4(uC * vA*vA * e * uI, 1.0); }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.layers.enable(1);
  }

  update(p, intensity) {
    this.pts.unshift(p.clone());
    if (this.pts.length > this.n) this.pts.pop();
    for (let i = 0; i < this.n; i++) {
      const q = this.pts[Math.min(i, this.pts.length - 1)];
      this.pos.setXYZ(i * 2, q.x, q.y - 0.05, q.z);
      this.pos.setXYZ(i * 2 + 1, q.x, q.y + 0.05, q.z);
    }
    this.pos.needsUpdate = true;
    this.mat.uniforms.uI.value = intensity;
  }
}

// ---------- GPGPU wake turbulence swarm ----------
function createSwarm(renderer) {
  const S = 96;
  const gpu = new GPUComputationRenderer(S, S, renderer);
  gpu.setDataType(THREE.HalfFloatType);
  const p0 = gpu.createTexture(), v0 = gpu.createTexture();
  for (let i = 0; i < S * S; i++) {
    p0.image.data.set([(Math.random() - 0.5) * 24, Math.random() * 5, -Math.random() * 70 + 12, Math.random()], i * 4);
    v0.image.data.set([0, 0, 0, 0], i * 4);
  }
  const pv = gpu.addVariable("tPos", `uniform float uDt; uniform float uSpeed;
    float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec2 uv = gl_FragCoord.xy / resolution.xy;
      vec4 p = texture2D(tPos, uv); vec4 v = texture2D(tVel, uv);
      p.xyz += (v.xyz + vec3(0.0, 0.0, uSpeed)) * uDt;
      if (p.z > 14.0 || p.z < -62.0 || abs(p.x) > 16.0) {
        vec2 s = uv + fract(p.w + uDt);
        p.xyz = vec3((h(s)-0.5)*24.0, pow(h(s+0.3),2.0)*4.5, -45.0 - h(s+0.7)*17.0);
      }
      gl_FragColor = p;
    }`, p0);
  const vv = gpu.addVariable("tVel", `uniform float uDt; uniform float uSpeed; uniform float uTime;
    void main(){
      vec2 uv = gl_FragCoord.xy / resolution.xy;
      vec3 p = texture2D(tPos, uv).xyz; vec3 v = texture2D(tVel, uv).xyz;
      vec3 curl = vec3(sin(p.y*1.3+uTime)+cos(p.z*0.31), sin(p.x*0.7+uTime*0.6)*0.5, cos(p.x*0.9-uTime));
      v += curl * uDt * 0.8;
      vec3 d = (p - vec3(0.0, 0.7, 0.0)) * vec3(1.0, 1.4, 0.45);
      float r = length(d);
      float push = smoothstep(2.4, 0.4, r) * min(uSpeed, 70.0);
      v += normalize(d + 0.001) * push * uDt * 5.0;
      v += vec3(-d.y, d.x, 0.0) * push * uDt * 1.6;
      v *= pow(0.35, uDt);
      v.y -= (p.y < 0.1 ? v.y*uDt*20.0 : 0.12*uDt);
      gl_FragColor = vec4(v, 1.0);
    }`, v0);
  gpu.setVariableDependencies(pv, [pv, vv]);
  gpu.setVariableDependencies(vv, [pv, vv]);
  for (const v of [pv, vv]) Object.assign(v.material.uniforms, { uDt: { value: 0 }, uSpeed: { value: 0 }, uTime: shared.uTime });
  if (gpu.init() !== null) return null;

  const ref = new Float32Array(S * S * 2);
  for (let i = 0; i < S * S; i++) ref.set([((i % S) + 0.5) / S, (Math.floor(i / S) + 0.5) / S], i * 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(S * S * 3), 3));
  g.setAttribute("aRef", new THREE.BufferAttribute(ref, 2));
  const mat = pointsMaterial(
    `uniform sampler2D tPos; uniform sampler2D tVel; attribute vec2 aRef;
    void main(){
      vec3 p = texture2D(tPos, aRef).xyz; float sp = length(texture2D(tVel, aRef).xyz);
      vec4 mv = modelViewMatrix * vec4(p,1.0); gl_Position = projectionMatrix * mv;
      gl_PointSize = clamp((0.022 + sp*0.002)*500.0 / -mv.z, 1.0, 5.0)*uPR;
      vC = mix(vec3(0.5,0.6,0.9), vec3(0.2,1.6,2.4), clamp(sp*0.12,0.0,1.0));
      vA = (0.12 + clamp(sp*0.07,0.0,0.7)) * smoothstep(1.0,5.0,-mv.z);
    }`,
    { tPos: { value: null }, tVel: { value: null } },
  );
  const points = new THREE.Points(g, mat);
  points.frustumCulled = false;
  return {
    points,
    update(dt, speed, x, z) {
      for (const v of [pv, vv]) {
        v.material.uniforms.uDt.value = dt;
        v.material.uniforms.uSpeed.value = speed;
      }
      gpu.compute();
      mat.uniforms.tPos.value = gpu.getCurrentRenderTarget(pv).texture;
      mat.uniforms.tVel.value = gpu.getCurrentRenderTarget(vv).texture;
      points.position.set(x, 0, z);
    },
    dispose: () => gpu.dispose(),
  };
}

export class ParticleWorld {
  constructor(scene, renderer) {
    const cam = { uCam: { value: new THREE.Vector3() } };
    this.camU = cam.uCam;

    // 1. environment motes (wrap around the camera)
    this.environment = randomPoints(7000, () => [Math.random() * 60, Math.random() * 20, Math.random() * 80], pointsMaterial(
      `uniform vec3 uCam; attribute vec4 aRnd;
      void main(){
        vec3 box = vec3(60.0, 20.0, 80.0);
        vec3 p = position + vec3(sin(uTime*0.3+aRnd.x*6.0), -uTime*(0.15+aRnd.y*0.3), cos(uTime*0.2+aRnd.z*6.0));
        p.xz = mod(p.xz - uCam.xz + box.xz*0.5, box.xz) - box.xz*0.5 + uCam.xz;
        p.y = mod(p.y, box.y);
        vec4 mv = viewMatrix * vec4(p,1.0); gl_Position = projectionMatrix*mv;
        gl_PointSize = clamp(0.035*500.0/-mv.z, 0.0, 5.0)*uPR;
        vC = mix(vec3(1.0,0.65,0.35), vec3(0.35,0.7,1.0), aRnd.w); vA = (0.15+0.45*aRnd.x)*smoothstep(1.0,6.0,-mv.z);
      }`, cam));

    // 2. wet road glints
    this.glints = randomPoints(4000, () => [(Math.random() - 0.5) * 22, 0.025, Math.random() * 80], pointsMaterial(
      `uniform vec3 uCam; attribute vec4 aRnd;
      void main(){
        vec3 p = position; p.z = mod(p.z - uCam.z + 60.0, 80.0) - 60.0 + uCam.z;
        vec4 mv = viewMatrix * vec4(p,1.0); gl_Position = projectionMatrix*mv;
        gl_PointSize = clamp(0.03*500.0/-mv.z, 0.0, 4.0)*uPR;
        float tw = pow(0.5+0.5*sin(aRnd.x*90.0 + p.x*3.0 + uCam.z*(0.6+aRnd.y)), 12.0);
        vC = vec3(0.7,0.8,1.0); vA = tw*0.55;
      }`, cam));

    // 3. ambient city lights / drones far away
    this.cityAir = randomPoints(3500, () => [(Math.random() < 0.5 ? -1 : 1) * (28 + Math.random() * 190), 2 + Math.random() ** 2 * 120, Math.random() * 600], pointsMaterial(
      `uniform vec3 uCam; attribute vec4 aRnd;
      void main(){
        vec3 p = position;
        float drone = step(0.93, aRnd.w);
        p.z += uTime * drone * (aRnd.x-0.5)*40.0;
        p.y += sin(uTime*0.4 + aRnd.y*20.0)*2.0;
        p.z = mod(p.z - uCam.z + 550.0, 600.0) - 550.0 + uCam.z;
        vec4 mv = viewMatrix * vec4(p,1.0); gl_Position = projectionMatrix*mv;
        gl_PointSize = clamp((0.4+drone*0.7)*420.0/-mv.z, 1.0, 6.0)*uPR;
        vec3 c = aRnd.z < 0.4 ? vec3(1.0,0.6,0.25) : aRnd.z < 0.7 ? vec3(0.25,0.75,1.0) : vec3(1.0,0.2,0.65);
        float blink = drone > 0.5 ? step(0.5, fract(uTime*1.5 + aRnd.y)) : 0.7+0.3*sin(uTime + aRnd.y*30.0);
        vC = c*(1.0+drone*2.0); vA = 0.55*blink*exp(-pow(-mv.z*0.0025,2.0));
      }`, cam));

    // 4. decorative energy streams along the roadside
    this.streams = randomPoints(6000, () => [0, 0, Math.random() * 300], pointsMaterial(
      `uniform vec3 uCam; attribute vec4 aRnd;
      void main(){
        float id = floor(aRnd.x*4.0); float side = mod(id,2.0)*2.0-1.0; float hi = step(2.0,id);
        float z = mod(position.z + uTime*(9.0+id*4.0) - uCam.z + 260.0, 300.0) - 260.0 + uCam.z;
        float ph = z*0.11 + uTime*1.7 + id*2.0 + floor(aRnd.y*3.0)*2.094;
        vec3 p = vec3(side*(15.0+hi*6.0) + cos(ph)*(0.5+hi), 1.3 + hi*13.0 + sin(ph)*(0.5+hi) + sin(z*0.027+id)*(0.5+hi*2.0), z);
        p.xy += (aRnd.zw-0.5)*0.18;
        vec4 mv = viewMatrix * vec4(p,1.0); gl_Position = projectionMatrix*mv;
        gl_PointSize = clamp(0.09*500.0/-mv.z, 1.0, 5.0)*uPR;
        vC = side > 0.0 ? vec3(0.1,1.0,1.8) : vec3(1.8,0.2,1.2);
        vA = 0.55*pow(0.5+0.5*sin(z*0.16 + uTime*5.0 + id), 2.0)*exp(-pow(-mv.z*0.006,2.0))*smoothstep(3.0,10.0,-mv.z);
      }`, cam));

    this.dust = new Emitter(1400, { gravity: 0.25, grow: 4, size: 0.22, color: [0.22, 0.24, 0.32], alpha: 0.22, drag: 1.6, additive: false });
    this.exhaust = new Emitter(500, { gravity: 0.7, grow: 5, size: 0.09, color: [0.32, 0.36, 0.48], alpha: 0.25, drag: 2.2, additive: false });
    this.sparks = new Emitter(600, { gravity: -9, grow: -0.5, size: 0.06, color: [4, 1.8, 0.4], alpha: 1, drag: 0.6, additive: true });
    this.trails = [new Ribbon([1.3, 0.05, 0.03]), new Ribbon([1.3, 0.05, 0.03])];
    for (const p of [this.sparks, this.environment, this.glints, this.cityAir, this.streams]) (p.points || p).layers.enable(1);
    scene.add(this.environment, this.glints, this.cityAir, this.streams, this.dust.points, this.exhaust.points, this.sparks.points, ...this.trails.map((t) => t.mesh));

    this.swarm = null;
    const gl = renderer.getContext();
    if (gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float")) {
      this.swarm = createSwarm(renderer);
      if (this.swarm) scene.add(this.swarm.points);
    }
    this.useSwarm = true;
    this.acc = 0;
  }

  setQuality(q) {
    for (const p of [this.environment, this.glints, this.cityAir, this.streams]) p.geometry.setDrawRange(0, Math.floor(p.userData.max * q.particles));
    this.useSwarm = q.gpgpu;
    if (this.swarm) this.swarm.points.visible = q.gpgpu;
  }

  update(dt, camera, car, phys) {
    this.camU.value.copy(camera.position);
    const m = car.root.matrixWorld;
    const local = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(m);
    const speed = Math.abs(phys.speed);
    this.acc += dt;
    if (this.acc > 1 / 60) {
      this.acc = 0;
      const fx = -Math.sin(phys.heading), fz = -Math.cos(phys.heading);
      for (const s of [-1, 1]) {
        const slip = phys.slip > 0.25;
        const n = slip ? 5 : speed > 8 ? Math.min(3, Math.ceil(speed / 28)) : 0;
        for (let i = 0; i < n; i++) {
          const p = local(s * 0.9 + (Math.random() - 0.5) * 0.3, 0.08, 1.6 + Math.random() * 0.6);
          this.dust.emit(p.x, p.y, p.z, (Math.random() - 0.5) * 2 + fx * speed * 0.35, Math.random() * (slip ? 2 : 0.9), fz * speed * 0.35 + (Math.random() - 0.5) * 2, slip ? 1.3 : 0.8);
        }
        const p = local(s * 0.5, 0.4, 2.36);
        if (speed < 35 || phys.throttle > 0) this.exhaust.emit(p.x, p.y, p.z, fx * (speed * 0.75 - 2.5), 0.15, fz * (speed * 0.75 - 2.5), 0.7);
      }
    }
    this.dust.flush();
    this.exhaust.flush();
    this.sparks.flush();
    const k = THREE.MathUtils.clamp((speed - 12) / 45, 0, 1) * 0.5 + (phys.braking ? 0.4 : 0);
    this.trails.forEach((t, i) => t.update(local(i ? 0.72 : -0.72, 0.88, 2.3), k));
    if (this.swarm && this.useSwarm) this.swarm.update(Math.min(dt, 0.033), speed, car.root.position.x, car.root.position.z);
  }

  burst(pos, n = 40) {
    for (let i = 0; i < n; i++)
      this.sparks.emit(pos.x, pos.y, pos.z, (Math.random() - 0.5) * 9, Math.random() * 5, (Math.random() - 0.5) * 9 - 6, 0.35 + Math.random() * 0.5);
  }

  reset() {
    this.dust.clear();
    this.exhaust.clear();
    this.sparks.clear();
    for (const t of this.trails) t.pts.length = 0;
  }

  shift(dz) {
    for (const e of [this.dust, this.exhaust, this.sparks]) {
      for (let i = 0; i < e.count; i++) e.start.array[i * 3 + 2] += dz;
      e.start.needsUpdate = true;
    }
    for (const t of this.trails) for (const p of t.pts) p.z += dz;
  }
}
