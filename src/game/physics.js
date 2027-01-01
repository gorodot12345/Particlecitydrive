// Arcade-sim vehicle physics: engine / gearbox, grip, handbrake drift,
// spring suspension, barrier and traffic collisions.
import { ROAD_HALF } from "./config.js";

const GEAR_TOP = [0, 20, 33, 46, 59, 72, 86]; // m/s
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class VehiclePhysics {
  constructor() {
    this.reset();
  }

  reset() {
    Object.assign(this, {
      x: 1.9, z: 0, heading: 0, speed: 0, vx: 0, steer: 0, gear: 1, rpm: 900, accel: 0, slip: 0,
      throttle: 0, braking: false, handbrake: false, distance: 0, shiftT: 0, hitCooldown: 0,
      heave: 0, heaveV: 0, pitch: 0, pitchV: 0, roll: 0, rollV: 0,
    });
  }

  update(dt, input) {
    const prev = this.speed;
    const target = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    this.steer += (target - this.steer) * (1 - Math.exp(-dt * (target ? 5.5 : 9)));
    this.handbrake = !!input.handbrake;
    let v = this.speed;
    this.throttle = input.gas ? 1 : 0;
    this.braking = false;
    const reversing = v < -0.2 || (input.brake && v <= 0.3 && !input.gas);

    if (input.gas) {
      if (v < -0.5) v += 22 * dt;
      else {
        const power = 13.5 * (1 - Math.pow(clamp(v / 88, 0, 1), 2));
        v += power * (this.shiftT > 0 ? 0.25 : 1) * dt;
      }
    }
    if (input.brake) {
      if (v > 0.3) {
        v = Math.max(0, v - 30 * dt);
        this.braking = true;
      } else if (reversing) v = Math.max(-9, v - 6 * dt);
    }
    if (this.handbrake && Math.abs(v) > 0.5) {
      v -= Math.sign(v) * 11 * dt;
      this.braking = true;
    }
    // drag + rolling resistance
    const drag = 0.00045 * v * v + (input.gas ? 0.1 : 0.9);
    v = Math.abs(v) < drag * dt && !input.gas && !input.brake ? 0 : v - Math.sign(v) * drag * dt;
    this.speed = v;

    // steering: yaw follows input, self-aligns with the road
    const av = Math.abs(v);
    const grip = this.handbrake ? 2.2 : 9;
    const yawRate = this.steer * clamp(av / 7, 0, 1) * (1.5 / (1 + av / 32)) * (this.handbrake ? 1.9 : 1) * Math.sign(v || 1);
    this.heading -= yawRate * dt;
    if (!target) this.heading *= Math.exp(-dt * (this.handbrake ? 0.7 : 2.6));
    this.heading = clamp(this.heading, -0.55, 0.55);
    const wantVx = -Math.sin(this.heading) * v;
    this.vx += (wantVx - this.vx) * (1 - Math.exp(-dt * grip));
    this.slip = clamp(Math.abs(wantVx - this.vx) / 5 + (this.handbrake && av > 10 ? 0.4 : 0) + (this.braking && av > 30 ? 0.3 : 0), 0, 1);
    this.x += this.vx * dt;
    this.z -= Math.cos(this.heading) * v * dt;
    this.distance += Math.max(0, v) * dt;

    // gearbox
    this.shiftT = Math.max(0, this.shiftT - dt);
    if (v < -0.2) this.gear = -1;
    else {
      if (this.gear < 1) this.gear = 1;
      if (this.gear < 6 && v > GEAR_TOP[this.gear] * 0.93) {
        this.gear++;
        this.shiftT = 0.18;
      } else if (this.gear > 1 && v < GEAR_TOP[this.gear - 1] * 0.72) this.gear--;
    }
    const g = Math.max(1, this.gear);
    let rpm = 1100 + (av / GEAR_TOP[g]) * 6900;
    if (av < 4 && input.gas) rpm = Math.max(rpm, 3200);
    this.rpm += (clamp(rpm, 900, 8200) - this.rpm) * (1 - Math.exp(-dt * 12));

    this.accel = (this.speed - prev) / Math.max(dt, 0.001);
    this.hitCooldown = Math.max(0, this.hitCooldown - dt);
    this.suspension(dt);
  }

  suspension(dt) {
    const spring = (pos, vel, target, k, d) => {
      vel += ((target - pos) * k - vel * d) * dt;
      return [pos + vel * dt, vel];
    };
    const av = Math.abs(this.speed);
    const road = (Math.sin(this.z * 1.7) + Math.sin(this.z * 0.63 + this.x * 2)) * 0.004 * clamp(av / 30, 0, 1);
    [this.heave, this.heaveV] = spring(this.heave, this.heaveV, road, 160, 12);
    [this.pitch, this.pitchV] = spring(this.pitch, this.pitchV, clamp(this.accel * 0.0022, -0.05, 0.035), 90, 11);
    [this.roll, this.rollV] = spring(this.roll, this.rollV, clamp(-this.steer * av * 0.0011, -0.06, 0.06), 80, 10);
  }

  /** Returns a list of collision events. */
  collide(traffic) {
    const events = [];
    const edge = ROAD_HALF - 0.95;
    if (Math.abs(this.x) > edge) {
      const side = Math.sign(this.x);
      const impact = Math.abs(this.vx) + Math.abs(this.speed) * 0.05;
      this.x = side * edge;
      this.vx = -this.vx * 0.3;
      this.heading = side * 0.04;
      this.speed *= 0.992;
      if (impact > 2 && this.hitCooldown <= 0) {
        this.speed *= 0.85;
        this.hitCooldown = 0.4;
        events.push({ type: "barrier", x: side * ROAD_HALF, z: this.z, impact });
      }
    }
    for (const t of traffic) {
      const dx = this.x - t.x, dz = this.z - t.z;
      const lenZ = 2.25 + t.halfLength;
      if (Math.abs(dx) < 1.95 && Math.abs(dz) < lenZ) {
        const rel = Math.abs(this.speed - t.speed * -t.dir);
        // Player smashes through — other car disperses, player keeps speed
        if ((1.95 - Math.abs(dx)) < (lenZ - Math.abs(dz)) * 0.8) {
          // side swipe — slight lateral nudge only
          this.x = t.x + Math.sign(dx || 1) * 1.96;
          this.vx += Math.sign(dx || 1) * 0.5;
        } else {
          // front/rear — player barely slows, traffic car gets destroyed
          this.z = t.z + Math.sign(dz || 1) * (lenZ + 0.02);
          this.speed *= 0.97; // minimal speed loss
        }
        // Mark car as destroyed (disperses into particles)
        t.destroyed = true;
        if (this.hitCooldown <= 0) {
          this.hitCooldown = 0.3;
          events.push({ type: "car", x: (this.x + t.x) / 2, z: (this.z + t.z) / 2, impact: rel, target: t });
        }
      }
    }
    return events;
  }

  apply(car, dt) {
    car.root.position.set(this.x, 0, this.z);
    car.root.rotation.y = this.heading - this.vx * 0 - (this.handbrake ? this.steer * 0.22 * Math.min(1, Math.abs(this.speed) / 20) : 0);
    car.chassis.position.y = this.heave;
    car.chassis.rotation.set(this.pitch, 0, this.roll);
    for (const w of car.wheels) {
      w.spin.rotation.x -= (this.handbrake && !w.front ? 0 : this.speed / 0.36) * dt;
      if (w.front) w.pivot.rotation.y = -this.steer * 0.42 / (1 + Math.abs(this.speed) / 40);
    }
    if (car.steering) car.steering.rotation.z = -this.steer * 1.7;
    car.root.updateMatrixWorld(true);
  }
}
