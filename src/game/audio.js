// Fully synthesized WebAudio: engine, turbo, tyres, brakes, wind, city, spatial traffic.
export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.hornAt = 3;
  }

  start() {
    if (this.ctx) return this.ctx.resume();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);

    const len = ctx.sampleRate * 2;
    const noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const brown = ctx.createBuffer(1, len, ctx.sampleRate);
    const n = noise.getChannelData(0), b = brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      n[i] = Math.random() * 2 - 1;
      last = (last + 0.02 * n[i]) / 1.02;
      b[i] = last * 3.5;
    }
    const loop = (buf, type, freq, q, dest = this.master) => {
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      s.connect(f).connect(g).connect(dest);
      s.start(0, Math.random());
      return { f, g };
    };
    const osc = (type, freq, dest) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.connect(dest);
      o.start();
      return o;
    };

    // engine
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = "lowpass";
    this.engineFilter.Q.value = 3;
    this.engineFilter.connect(this.engineGain).connect(this.master);
    this.oscs = [osc("sawtooth", 60, this.engineFilter), osc("square", 30, this.engineFilter), osc("sawtooth", 90, this.engineFilter)];
    const tg = ctx.createGain();
    tg.gain.value = 0;
    tg.connect(this.master);
    this.turbo = { o: osc("sine", 900, tg), g: tg };

    this.tyres = loop(noise, "bandpass", 500, 0.8);
    this.skid = loop(noise, "bandpass", 1300, 7);
    this.brake = loop(noise, "bandpass", 3100, 18);
    this.wind = loop(noise, "highpass", 900, 0.3);
    this.city = loop(brown, "lowpass", 320, 0.5);
    this.city.g.gain.value = 0.16;

    // spatial voices for passing cars
    this.voices = Array.from({ length: 5 }, () => {
      const p = ctx.createPanner();
      p.panningModel = "HRTF";
      p.distanceModel = "inverse";
      p.refDistance = 4;
      p.rolloffFactor = 1.4;
      p.connect(this.master);
      const whoosh = loop(noise, "bandpass", 420, 0.7, p);
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(p);
      return { p, whoosh, g, o: osc("sawtooth", 80, g) };
    });
  }

  set(param, value, t = 0.05) {
    param.setTargetAtTime(value, this.ctx.currentTime, t);
  }

  update(phys, traffic, inTunnel, paused) {
    if (!this.ctx) return;
    const av = Math.abs(phys.speed);
    const live = paused ? 0 : 1;
    const f = (phys.rpm / 60) * 1.5;
    this.set(this.oscs[0].frequency, f);
    this.set(this.oscs[1].frequency, f * 0.502);
    this.set(this.oscs[2].frequency, f * 1.51);
    this.set(this.engineFilter.frequency, 250 + phys.rpm * (phys.throttle ? 0.34 : 0.14));
    this.set(this.engineGain.gain, live * (0.07 + phys.throttle * 0.09 + (inTunnel ? 0.05 : 0)));
    this.set(this.turbo.o.frequency, 600 + phys.rpm * 0.35);
    this.set(this.turbo.g.gain, live * phys.throttle * Math.min(1, av / 40) * 0.012, 0.2);
    this.set(this.tyres.g.gain, live * Math.min(0.22, av * 0.003));
    this.set(this.skid.g.gain, live * (phys.slip > 0.3 && av > 8 ? phys.slip * 0.22 : 0));
    this.set(this.brake.g.gain, live * (phys.braking && av > 12 ? 0.09 : 0));
    this.set(this.wind.g.gain, live * Math.pow(av / 88, 2) * 0.16);
    this.set(this.city.g.gain, live * (inTunnel ? 0.3 : 0.16));

    const near = traffic
      .map((t) => ({ t, d: Math.hypot(t.x - phys.x, t.z - phys.z) }))
      .sort((a, b) => a.d - b.d);
    this.voices.forEach((v, i) => {
      const c = near[i];
      if (!c || !live || c.d > 80) {
        this.set(v.g.gain, 0);
        this.set(v.whoosh.g.gain, 0);
        return;
      }
      const rx = c.t.x - phys.x, rz = c.t.z - phys.z;
      this.set(v.p.positionX, rx, 0.03);
      this.set(v.p.positionY, 0, 0.03);
      this.set(v.p.positionZ, rz, 0.03);
      // doppler approximation
      const closing = (-rz / (c.d + 0.1)) * (phys.speed + c.t.dir * c.t.speed);
      const doppler = 1 + Math.max(-0.3, Math.min(0.35, closing / 200));
      this.set(v.o.frequency, (60 + c.t.speed * 2.6) * doppler);
      this.set(v.g.gain, 0.12);
      this.set(v.whoosh.g.gain, Math.min(1.2, Math.abs(phys.speed + c.t.dir * c.t.speed) / 60));
      this.set(v.whoosh.f.frequency, 420 * doppler);
    });

    this.hornAt -= 1 / 60;
    if (live && this.hornAt < 0) {
      this.hornAt = 5 + Math.random() * 12;
      const freq = 280 + Math.random() * 200;
      this.blip(freq, 0.4, 0.025, "square");
      this.blip(freq * 1.26, 0.4, 0.018, "square");
    }
  }

  blip(freq, dur, vol, type = "sine", delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  crash(impact) {
    if (!this.ctx) return;
    const v = Math.min(0.5, 0.12 + impact * 0.012);
    this.blip(70, 0.35, v, "square");
    this.blip(137, 0.22, v * 0.7, "sawtooth");
    this.blip(1900, 0.09, v * 0.25, "sawtooth");
  }

  toggle() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.55;
    return this.muted;
  }

  suspend(v) {
    if (!this.ctx) return;
    if (v) this.ctx.suspend();
    else this.ctx.resume();
  }

  dispose() {
    this.ctx?.close();
    this.ctx = null;
  }
}
