// AI traffic: lanes, car following, lane changes, traffic lights. Pooled vehicles.
import * as THREE from "three";
import { LANES_SAME, LANES_ONCOMING } from "./config.js";
import { createVehicle } from "./car.js";

const PAINTS = [0x1a4fd0, 0xd8dde6, 0x111116, 0xe8a010, 0x0f7d6c, 0x8b1e9e, 0xb81820, 0x5d6672, 0xf2f2ee];
const HALF = { sedan: 2.3, suv: 2.25, sports: 2.28, van: 2.52 };
const rnd = (a, b) => a + Math.random() * (b - a);

export class Traffic {
  constructor(scene, geometries, count = 22) {
    const types = Object.keys(geometries);
    this.cars = [];
    const streakGeo = new THREE.PlaneGeometry(0.09, 7).rotateX(-Math.PI / 2).translate(0, 0, 3.5);
    const streakMat = (c) =>
      new THREE.ShaderMaterial({
        uniforms: { uC: { value: new THREE.Color(...c) } },
        vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
        fragmentShader: `uniform vec3 uC; varying vec2 vUv; void main(){ gl_FragColor=vec4(uC*vUv.y*vUv.y*sin(vUv.x*3.14159),1.0); }`,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
    const red = streakMat([1.5, 0.05, 0.02]);
    for (let i = 0; i < count; i++) {
      const type = types[i % types.length];
      const v = createVehicle(geometries[type], PAINTS[i % PAINTS.length]);
      v.mats.head.color.setScalar(0.45);
      const streaks = [-0.65, 0.65].map((x) => {
        const s = new THREE.Mesh(streakGeo, red);
        s.position.set(x, 0.75, HALF[type]);
        s.layers.enable(1);
        v.root.add(s);
        return s;
      });
      scene.add(v.root);
      this.cars.push({ v, type, streaks, halfLength: HALF[type], x: 0, z: 0, speed: 0, base: 0, lane: 0, dir: -1, targetX: 0, passed: false, missed: false, parts: geometries[type].parts });
    }
    this.count = count;
  }

  spawn(c, z, oncoming) {
    c.dir = oncoming ? 1 : -1;
    const lanes = oncoming ? LANES_ONCOMING : LANES_SAME;
    for (let tries = 0; tries < 8; tries++) {
      c.lane = Math.floor(Math.random() * 3);
      c.x = c.targetX = lanes[c.lane];
      c.z = z - tries * 22;
      if (!this.cars.some((o) => o !== c && o.x === c.x && Math.abs(o.z - c.z) < 18)) break;
    }
    c.base = oncoming ? rnd(16, 25) : rnd(19, 31) - c.lane * -2;
    c.speed = c.base;
    c.passed = c.missed = false;
    c.v.root.rotation.y = oncoming ? Math.PI : 0;
    c.v.root.position.set(c.x, 0, c.z);
  }

  reset(playerZ) {
    this.cars.forEach((c, i) => {
      c.x = 99;
      c.z = 99999;
      c.lane = i;
    });
    this.cars.forEach((c, i) => {
      const oncoming = i % 5 >= 3;
      this.spawn(c, playerZ - 30 - (i / this.count) * 420 - rnd(0, 20), oncoming);
    });
  }

  update(dt, player, signals, time) {
    for (const c of this.cars) {
      const behind = c.z - player.z;
      if (behind > 70 || behind < -620) {
        const oncoming = c.dir > 0;
        // fast traffic may also catch up from behind when the player is slow
        if (!oncoming && behind < -620) this.spawn(c, player.z + 55, false);
        else this.spawn(c, player.z - rnd(330, 520), oncoming);
        if (!oncoming && c.z > player.z && (player.speed > 15 || Math.abs(c.x - player.x) < 3)) this.spawn(c, player.z - rnd(330, 520), false);
        c.passed = c.z > player.z;
      }
      let target = c.base;
      // keep distance
      for (const o of this.cars) {
        if (o === c || o.dir !== c.dir || Math.abs(o.x - c.x) > 2.4) continue;
        const gap = (o.z - c.z) * c.dir;
        if (gap > 0 && gap < 26) {
          target = Math.min(target, o.speed * Math.max(0, (gap - 7) / 12));
          if (Math.random() < dt * 0.6) this.changeLane(c);
        }
      }
      // the player is an obstacle too
      const pg = (player.z - c.z) * c.dir;
      if (Math.abs(player.x - c.x) < 2.2 && pg > 0 && pg < 30 && c.dir < 0) target = Math.min(target, Math.max(0, player.speed) + (pg - 9) * 0.6);
      // traffic lights
      for (const s of signals) {
        const stop = s.z - c.dir * 9;
        const d = (stop - c.z) * c.dir;
        if (s.state > 0 && d > -1 && d < 55 && (s.state === 2 || d > 18)) target = Math.min(target, d < 2 ? 0 : Math.sqrt(2 * 7 * (d - 1.5)));
      }
      if (Math.random() < dt * 0.025) this.changeLane(c);
      target = Math.max(0, target);
      c.speed += Math.max(-16 * dt, Math.min(5 * dt, target - c.speed));
      c.z += c.dir * c.speed * dt;
      const lanes = c.dir > 0 ? LANES_ONCOMING : LANES_SAME;
      c.targetX = lanes[c.lane];
      const dx = c.targetX - c.x;
      const step = Math.max(-2.4 * dt, Math.min(2.4 * dt, dx)) * Math.min(1, c.speed / 8);
      c.x += step;
      c.v.root.position.set(c.x, 0, c.z);
      c.v.root.rotation.y = (c.dir > 0 ? Math.PI : 0) + Math.max(-0.08, Math.min(0.08, dx * 0.04)) * (c.dir > 0 ? 1 : -1);
      for (const w of c.v.wheels) w.spin.rotation.x -= (c.speed / 0.36) * dt;
      for (const s of c.streaks) s.visible = c.speed > 10;
      
      // Handle destroyed cars: disperse into particles
      if (c.destroyed) {
        c.destroyTimer = (c.destroyTimer || 0) + dt;
        // Shrink and scatter the car over 0.5s
        const fadeT = Math.min(1, c.destroyTimer / 0.5);
        const scale = 1 - fadeT;
        c.v.root.scale.set(scale, scale, scale);
        // Scatter children outward
        for (const child of c.v.chassis.children) {
          if (child.position.y === 0) {
            child.position.y += dt * 3;
            child.rotation.x += dt * 4;
            child.rotation.z += (Math.random() - 0.5) * dt * 3;
          }
        }
        if (fadeT >= 1) {
          // Reset and respawn
          c.v.root.visible = false;
          c.v.root.scale.set(1, 1, 1);
          for (const child of c.v.chassis.children) {
            child.position.set(0, 0, 0);
            child.rotation.set(0, 0, 0);
          }
          c.destroyed = false;
          c.destroyTimer = 0;
          const oncoming = c.dir > 0;
          this.spawn(c, (oncoming ? player.z + 55 : player.z - (330 + Math.random() * 190)), oncoming);
        }
        continue;
      }
      
      // only nearby vehicles draw separate wheels
      const vis = behind < 30 && behind > -520;
      c.v.root.visible = vis;
      for (const w of c.v.wheels) w.pivot.visible = behind > -160;
    }
  }

  changeLane(c) {
    const next = c.lane + (c.lane === 0 ? 1 : c.lane === 2 ? -1 : Math.random() < 0.5 ? 1 : -1);
    const x = (c.dir > 0 ? LANES_ONCOMING : LANES_SAME)[next];
    if (!this.cars.some((o) => o !== c && Math.abs(o.x - x) < 2.4 && Math.abs(o.z - c.z) < 16)) {
      if (!this.playerNear || !this.playerNear(x, c.z)) c.lane = next;
    }
  }

  shift(dz) {
    for (const c of this.cars) {
      c.z += dz;
      c.v.root.position.z += dz;
    }
  }
}
