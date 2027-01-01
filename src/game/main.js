// Game bootstrap and main loop: wires every system together.
import * as THREE from "three";
import { QUALITY, REBASE, signalState, QUALITY_LEVELS as LEVELS, QUALITY_LABELS as LABELS, CONTROL } from "./config.js";
import { createMaterials, shared } from "./materials.js";
import { createPlayerCar, buildVehicleGeometry } from "./car.js";
import { CityManager } from "./cityGenerator.js";
import { createRoadSurface } from "./roadGenerator.js";
import { createLighting } from "./lighting.js";
import { ParticleWorld, setParticlePixelRatio } from "./particleSystem.js";
import { PostFX } from "./postprocessing.js";
import { ChaseCamera } from "./camera.js";
import { VehiclePhysics } from "./physics.js";
import { Traffic } from "./traffic.js";
import { GameAudio } from "./audio.js";
import { UI } from "./ui.js";
const store = {
  get: (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* storage unavailable */
    }
  },
};

class Game {
  constructor(root) {
    this.root = root;
    this.ui = new UI(root, {
      start: () => this.start(),
      camera: () => {
        const name = this.cam?.next();
        if (name) {
          this.ui.refs.cam.textContent = name;
          this.post.resetHistory();
        }
      },
      settings: () => this.ui.toggleSettings(),
      mute: () => (this.ui.refs.mute.textContent = this.audio.toggle() ? "🔇" : "🔊"),
      pause: () => this.togglePause(),
      restart: () => this.restart(),
      setQuality: (level) => {
        this.userQuality = true;
        this.setQuality(level);
      },
      setControl: (mode) => {
        this.controlMode = mode;
        try { store.set("pcd-control", mode); } catch {}
        this.ui.applyControlMode(mode);
      },
      setTiltSensitivity: (v) => {
        this.tiltSensitivity = v;
        try { store.set("pcd-tilt-sens", v); } catch {}
      },
      getQuality: () => this.level,
      getControl: () => this.controlMode,
      getTiltSensitivity: () => this.tiltSensitivity,
    });
    this.audio = new GameAudio();
  }

  init() {
    const canvas = (this.canvas = document.createElement("canvas"));
    canvas.className = "game-canvas";
    this.root.prepend(canvas);
    const renderer = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" }));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.info.autoReset = false;
    renderer.toneMapping = THREE.NoToneMapping;

    const scene = (this.scene = new THREE.Scene());
    this.materials = createMaterials();
    this.lighting = createLighting(scene, renderer);
    this.cam = new ChaseCamera();
    this.post = new PostFX(renderer);
    this.phys = new VehiclePhysics();

    this.car = createPlayerCar();
    this.car.root.add(...this.lighting.beams);
    scene.add(this.car.root);

    const lo = {};
    for (const s of ["sedan", "suv", "sports", "van"]) lo[s] = buildVehicleGeometry(s, false);
    this.city = new CityManager(scene, this.materials, lo.sedan);
    this.road = createRoadSurface();
    scene.add(this.road.mesh);
    this.traffic = new Traffic(scene, lo);
    this.particles = new ParticleWorld(scene, renderer);

    this.reflectRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    this.mirror = new THREE.PerspectiveCamera();
    this.mirror.layers.set(1);
    this.road.uniforms.uReflect.value = this.reflectRT.texture;

    const mobile = matchMedia("(pointer: coarse)").matches || window.innerWidth < 700;
    const saved = store.get("pcd-quality");
    this.level = QUALITY[saved] ? saved : mobile ? "low" : "high";
    this.userQuality = !!QUALITY[saved];
    this.controlMode = store.get("pcd-control") || CONTROL.buttons;
    this.tiltSensitivity = Number(store.get("pcd-tilt-sens")) || 1.0;
    this.slow = 0;
    this.best = Number(store.get("pcd-best")) || 0;
    this.dynScale = 1;
    this.running = false;
    this.paused = false;
    this.time = 0;
    this.frames = 0;
    this.fpsTime = 0;

    this.resetState();
    this.setQuality(this.level, true);
    this.onResize = () => this.resize();
    window.addEventListener("resize", this.onResize);
    this.onVis = () => {
      if (document.hidden && this.running && !this.paused) this.togglePause();
    };
    document.addEventListener("visibilitychange", this.onVis);

    this.city.update(0, 0, 99);
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
    this.ui.ready();
  }

  resetState() {
    this.phys.reset();
    this.city.reset();
    this.particles.reset();
    this.cam.reset();
    this.score = 0;
    this.combo = 1;
    this.comboT = 0;
    this.intro = 0;
    this.redPassed = new Set();
    this.traffic.reset(0);
    this.phys.apply(this.car, 0);
    shared.uIntro.value = 0;
    this.car.assemble.value = 0;
  }

  restart() {
    if (!this.running) return;
    this.saveBest();
    this.resetState();
    this.city.update(0, this.time, 99);
    this.post.resetHistory();
    this.paused = false;
    this.ui.refs.pause.hidden = true;
    this.audio.suspend(false);
    this.ui.toast("НОВЫЙ ЗАЕЗД");
  }

  start() {
    this.audio.start();
    this.running = true;
    this.intro = 0;
    this.car.assemble.value = 0;
    this.ui.refs.start.hidden = true;
    this.ui.el.classList.add("playing");
    this.ui.toast("ГАЗ — W или ↑");
  }

  togglePause() {
    if (!this.running) return;
    this.paused = !this.paused;
    this.ui.refs.pause.hidden = !this.paused;
    this.audio.suspend(this.paused);
    this.ui.onBlur();
  }

  setQuality(level, initial = false) {
    this.level = level;
    this.q = QUALITY[level];
    this.dynScale = 1;
    if (this.userQuality) store.set("pcd-quality", level);
    this.city.ahead = this.q.ahead;
    this.city.lod = this.q.lod;
    shared.uAsmFar.value = Math.min(430, this.q.ahead * 80);
    shared.uAsmRange.value = 140;
    this.lighting.setQuality(this.q);
    this.particles.setQuality(this.q);
    this.road.uniforms.uReflectOn.value = this.q.reflect ? 1 : 0;
    this.resize();
    if (!initial) this.ui.toast("КАЧЕСТВО: " + LABELS[level].toUpperCase());
  }

  resize() {
    const w = this.root.clientWidth || window.innerWidth;
    const h = this.root.clientHeight || window.innerHeight;
    let pr = Math.min(this.q.pr, Math.max(1, window.devicePixelRatio || 1));
    if (this.q.pr < 1) pr = this.q.pr;
    pr *= this.dynScale;
    // cap the internal resolution for very large screens
    const maxPixels = this.level === "ultra" ? 8.3e6 : 3.7e6;
    pr = Math.min(pr, Math.sqrt(maxPixels / (w * h)));
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    const bw = Math.max(2, Math.floor(w * pr)), bh = Math.max(2, Math.floor(h * pr));
    this.post.setSize(bw, bh, this.q);
    const s = this.q.reflect || 0.1;
    this.reflectRT.setSize(Math.max(2, Math.floor(bw * s)), Math.max(2, Math.floor(bh * s)));
    this.cam.camera.aspect = w / h;
    this.cam.camera.updateProjectionMatrix();
    setParticlePixelRatio(pr);
  }

  /** Planar reflection of emissive objects (layer 1) for the wet road. */
  renderReflection() {
    const c = this.cam.camera, m = this.mirror;
    c.updateMatrixWorld();
    const dir = c.getWorldDirection(new THREE.Vector3());
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(c.quaternion);
    m.position.set(c.position.x, -c.position.y, c.position.z);
    m.up.set(up.x, -up.y, up.z);
    m.lookAt(c.position.x + dir.x, -c.position.y - dir.y, c.position.z + dir.z);
    m.projectionMatrix.copy(c.projectionMatrix);
    m.projectionMatrixInverse.copy(c.projectionMatrixInverse);
    m.updateMatrixWorld();
    this.road.uniforms.uReflectMatrix.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(m.projectionMatrix)
      .multiply(m.matrixWorldInverse);
    const r = this.renderer;
    this.road.mesh.visible = false;
    r.setRenderTarget(this.reflectRT);
    r.setClearColor(0x000000, 1);
    r.clear();
    r.render(this.scene, m);
    this.road.mesh.visible = true;
  }

  gameplay(dt) {
    const p = this.phys;
    const rawInput = this.intro > 0.55 ? this.ui.input : {};
    // Apply tilt steering if enabled
    const input = { ...rawInput };
    if (this.controlMode === CONTROL.tilt && this.ui.tiltSteer !== 0) {
      const tilt = this.ui.tiltSteer * this.tiltSensitivity;
      // Tilt maps to steering: left/right
      if (tilt < -0.1) { input.left = true; input.right = false; }
      else if (tilt > 0.1) { input.right = true; input.left = false; }
      else { input.left = false; input.right = false; }
    }
    p.update(dt, input);
    const signals = this.city.signals(this.time);
    this.traffic.update(dt, p, signals, this.time);

    for (const e of p.collide(this.traffic.cars)) {
      if (e.type === "car") {
        // Car collision: disperse target into particles, big burst
        this.particles.burst(new THREE.Vector3(e.x, 0.7, e.z), Math.min(150, 40 + e.impact * 6));
        // Extra sparks from the dispersed car
        for (let i = 0; i < 3; i++) {
          this.particles.burst(new THREE.Vector3(e.x + (Math.random() - 0.5) * 2, 0.5 + Math.random(), e.z + (Math.random() - 0.5) * 3), 30);
        }
        this.cam.shake = Math.min(0.6, 0.15 + e.impact * 0.02);
        this.audio.crash(e.impact * 0.5);
        // No combo reset for car hits — reward aggressive driving
        const pts = 200 + Math.floor(e.impact * 10);
        this.score += pts;
        this.ui.toast(`РАЗБИТА! +${pts}`, "good");
      } else {
        // Barrier collision
        this.particles.burst(new THREE.Vector3(e.x, 0.7, e.z), Math.min(60, 20 + e.impact * 3));
        this.cam.shake = Math.min(1, 0.25 + e.impact * 0.04);
        this.audio.crash(e.impact);
        this.combo = 1;
        this.score = Math.max(0, this.score - 150);
        this.ui.toast("УДАР ОБ ОТБОЙНИК  −150", "bad");
      }
    }

    // scoring: distance, overtakes, near misses, red lights
    this.score += Math.max(0, p.speed) * dt * (p.x < -0.3 ? 3 : 1) * (p.speed > 40 ? 1.5 : 1);
    this.comboT -= dt;
    if (this.comboT <= 0) this.combo = 1;
    for (const c of this.traffic.cars) {
      const dz = c.z - p.z;
      if (!c.passed && dz > 2.5) {
        c.passed = true;
        if (p.speed > 14 && p.hitCooldown <= 0 && dz < 20) {
          const dx = Math.abs(c.x - p.x);
          if (dx < 3.3) {
            this.combo = Math.min(9, this.combo + 1);
            this.comboT = 5;
            const pts = 150 * this.combo * (c.dir > 0 ? 2 : 1);
            this.score += pts;
            this.audio.blip(880, 0.15, 0.09);
            this.audio.blip(1320, 0.2, 0.07, "sine", 0.06);
            this.ui.toast(`ВПРИТИРКУ!  +${pts}`, "good");
          } else this.score += 50;
        }
      }
    }
    for (const s of signals) {
      if (!this.redPassed.has(s.k) && p.z < s.z - 7 && p.z > s.z - 20 && p.speed > 0) {
        this.redPassed.add(s.k);
        if (signalState(s.k, this.time) === 2) {
          this.score = Math.max(0, this.score - 300);
          this.combo = 1;
          this.audio.blip(220, 0.4, 0.12, "square");
          this.ui.toast("КРАСНЫЙ СВЕТ  −300", "bad");
        }
      }
    }
    if (this.score > this.best) this.best = this.score;

    // floating origin keeps coordinates small on endless drives
    if (p.z < -REBASE) {
      p.z += REBASE;
      this.city.shift(REBASE);
      this.traffic.shift(REBASE);
      this.particles.shift(REBASE);
      this.cam.shift(REBASE);
      this.post.resetHistory();
    }
    return signals;
  }

  saveBest() {
    store.set("pcd-best", Math.floor(this.best));
  }

  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const raw = (now - this.last) / 1000;
    this.last = now;
    const dt = Math.min(0.05, Math.max(0.001, raw));

    if (!this.paused) {
      this.time += dt;
      shared.uTime.value = this.time;
      shared.uIntro.value = Math.min(1, shared.uIntro.value + dt / 2.6);
      if (this.running) {
        this.intro = Math.min(1, this.intro + dt / 2.8);
        this.car.assemble.value = Math.min(1, this.intro * 1.25);
        this.signals = this.gameplay(dt);
      } else {
        this.car.assemble.value = Math.min(1, shared.uIntro.value);
        this.signals = this.city.signals(this.time);
        this.traffic.update(dt, this.phys, this.signals, this.time);
      }
      this.phys.apply(this.car, dt);
      this.city.update(this.phys.z, this.time, 1);

      // road deck follows the player; markings stay anchored to world space
      this.road.mesh.position.z = this.phys.z - 520;
      this.road.uniforms.uOffset.value = this.city.offset;
      this.inTunnel = this.city.typeAt(this.phys.z) === "tunnel";
      const camTunnel = this.city.typeAt(this.cam.camera.position.z) === "tunnel";
      this.cam.update(dt, this.car, this.phys, camTunnel, this.running ? this.intro : 0.45);
      this.cam.camera.updateMatrixWorld();
      // hide headlight volumes when looking from inside the car
      for (const b of this.lighting.beams) b.visible = this.cam.mode === 0 && this.car.assemble.value > 0.9;
      this.lighting.update(this.cam.camera, this.car, this.city, this.phys.braking);
      this.particles.update(dt, this.cam.camera, this.car, this.phys);
    }

    this.renderer.info.reset();
    if (this.q.reflect) this.renderReflection();
    this.post.render(this.scene, this.cam.camera, this.time, Math.min(1, Math.abs(this.phys.speed) / 85), dt);

    this.audio.update(this.phys, this.traffic.cars, this.inTunnel, this.paused || !this.running);
    this.ui.update({ phys: this.phys, score: this.score, best: this.best, combo: this.combo, traffic: this.traffic.cars, signals: this.signals || [], offset: this.city.offset });

    this.frames++;
    this.fpsTime += raw;
    if (this.fpsTime >= 0.6) {
      const fps = Math.round(this.frames / this.fpsTime);
      const parts = this.city.totalParts + this.car.geo.parts + this.traffic.cars.reduce((a, c) => a + (c.v.root.visible ? c.parts : 0), 0);
      this.ui.stats(fps, parts, this.renderer.info.render.calls, this.renderer.info.render.triangles);
      this.frames = 0;
      this.fpsTime = 0;
      this.saveBest();
      // adaptive resolution
      if (this.running && !this.paused && !document.hidden) {
        const prev = this.dynScale;
        if (fps < 40) this.dynScale = Math.max(0.55, this.dynScale - 0.1);
        else if (fps > 57) this.dynScale = Math.min(1, this.dynScale + 0.05);
        if (Math.abs(prev - this.dynScale) > 0.001) this.resize();
        // still slow at reduced resolution: step the preset down (unless chosen by hand)
        this.slow = fps < 30 && this.dynScale < 0.75 ? this.slow + 1 : 0;
        if (this.slow > 5 && !this.userQuality && this.level !== "low") {
          this.slow = 0;
          this.setQuality(LEVELS[LEVELS.indexOf(this.level) - 1]);
        }
      }
    }
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.onResize);
    document.removeEventListener("visibilitychange", this.onVis);
    this.ui.dispose();
    this.audio.dispose();
    this.post?.dispose();
    this.reflectRT?.dispose();
    this.scene?.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [].concat(o.material || [])) m.dispose();
    });
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.canvas?.remove();
  }
}

/** Mounts the game into `root`; returns a disposer. */
export function createGame(root) {
  const game = new Game(root);
  let disposed = false;
  // let the loading screen paint before the heavy procedural build
  const timer = setTimeout(() => {
    if (disposed) return;
    try {
      game.init();
    } catch (err) {
      console.error(err);
      game.ui.refs.startbtn.textContent = "Не удалось запустить WebGL2: " + err.message;
    }
  }, 60);
  return () => {
    disposed = true;
    clearTimeout(timer);
    game.dispose();
  };
}

