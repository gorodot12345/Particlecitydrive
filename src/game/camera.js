// Cinematic follow camera: third person, hood and first person.
import * as THREE from "three";

export const MODES = ["Третье лицо", "Капот", "От первого лица"];

export class ChaseCamera {
  constructor() {
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.08, 1400);
    this.camera.layers.enable(1);
    this.mode = 0;
    this.yaw = 0;
    this.x = 0;
    this.pos = new THREE.Vector3(0, 3, 8);
    this.look = new THREE.Vector3();
    this.shake = 0;
    this.lag = 0;
    this.t = 0;
  }

  next() {
    this.mode = (this.mode + 1) % 3;
    return MODES[this.mode];
  }

  update(dt, car, phys, inTunnel, intro) {
    this.t += dt;
    const cam = this.camera;
    const p = car.root.position;
    const speed = Math.abs(phys.speed);
    const s01 = Math.min(1, speed / 85);
    const k = 1 - Math.exp(-dt * 6);
    this.yaw += (phys.heading - this.yaw) * k;
    this.lag += (THREE.MathUtils.clamp(phys.accel * 0.035, -0.6, 0.9) - this.lag) * (1 - Math.exp(-dt * 3));
    this.shake = Math.max(0, this.shake - dt * 2.5);
    let fov = 60 + s01 * 20 + Math.max(0, phys.accel) * 0.25;
    const portrait = cam.aspect < 1;

    if (this.mode === 0) {
      this.x += (p.x - this.x) * (1 - Math.exp(-dt * 9));
      const dist = (portrait ? 8.6 : 6.6) + this.lag;
      const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
      this.pos.set(this.x + sin * dist, (portrait ? 3.1 : 2.35) - s01 * 0.35, p.z + cos * dist);
      this.look.set(this.x - sin * 7, 0.9, p.z - cos * 7);
      if (intro < 1) {
        // orbiting fly-in while the car assembles
        const e = 1 - Math.pow(1 - intro, 3);
        const a = (1 - e) * 2.5;
        const d = 6.6 + (1 - e) * 1.5;
        this.pos.set(p.x + Math.sin(a) * d, 2.35 + (1 - e) * 0.6, p.z + Math.cos(a) * d);
        this.look.set(p.x, 0.9 - (1 - e) * 0.3, p.z - 7 * e);
      }
      cam.position.copy(this.pos);
    } else {
      const local = this.mode === 1 ? new THREE.Vector3(0, 1.22, -0.75) : new THREE.Vector3(-0.4, 1.2, 0.3);
      car.root.updateMatrixWorld();
      cam.position.copy(local.applyMatrix4(car.chassis.matrixWorld));
      const sin = Math.sin(phys.heading - phys.steer * 0.05), cos = Math.cos(phys.heading - phys.steer * 0.05);
      this.look.set(cam.position.x - sin * 10, cam.position.y - (this.mode === 1 ? 0.75 : 1.1), cam.position.z - cos * 10);
      fov += this.mode === 2 ? 10 : 6;
    }

    const vib = (s01 * s01 * 0.022 + this.shake * 0.18) * (this.mode === 0 ? 1 : 0.45);
    cam.position.x += Math.sin(this.t * 47) * vib * 0.6 + Math.sin(this.t * 23) * this.shake * 0.1;
    cam.position.y += Math.sin(this.t * 61) * vib * 0.5;
    if (inTunnel) cam.position.y = Math.min(cam.position.y, 7);
    cam.lookAt(this.look);
    cam.rotateZ(-phys.steer * s01 * 0.025);

    if (portrait) fov += 10;
    cam.fov += (fov - cam.fov) * (1 - Math.exp(-dt * 4));
    cam.updateProjectionMatrix();
  }

  shift(dz) {
    this.pos.z += dz;
    this.camera.position.z += dz;
  }

  reset() {
    this.yaw = 0;
    this.x = 1.9;
    this.lag = 0;
    this.shake = 0;
  }
}
