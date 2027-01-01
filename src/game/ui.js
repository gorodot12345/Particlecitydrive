// Futuristic HUD, menus, minimap, keyboard + touch input + tilt controls + settings.
import { ROAD_HALF, CHUNK, chunkType, QUALITY_LEVELS, QUALITY_LABELS, CONTROL } from "./config.js";

const KEYS = {
  KeyW: "gas", ArrowUp: "gas", KeyS: "brake", ArrowDown: "brake",
  KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right", Space: "handbrake",
};

const fmt = (n) => Math.floor(n).toLocaleString("ru-RU");

// Draw stylized pedal/button textures on canvas
function drawGasPedal(canvas) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  // Pedal shape
  const cx = w / 2, cy = h / 2;
  const grd = ctx.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, "#1a3a2a");
  grd.addColorStop(0.5, "#0d2818");
  grd.addColorStop(1, "#0a1f14");
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.roundRect(w * 0.1, h * 0.05, w * 0.8, h * 0.9, 12);
  ctx.fill();
  // Glow border
  ctx.strokeStyle = "#7dffc4";
  ctx.lineWidth = 3;
  ctx.shadowColor = "#7dffc4";
  ctx.shadowBlur = 15;
  ctx.stroke();
  ctx.shadowBlur = 0;
  // Arrow up
  ctx.fillStyle = "#7dffc4";
  ctx.font = "bold " + Math.floor(w * 0.35) + "px system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("▲", cx, cy - h * 0.05);
  ctx.font = "bold " + Math.floor(w * 0.14) + "px system-ui";
  ctx.fillText("ГАЗ", cx, cy + h * 0.22);
}

function drawBrakePedal(canvas) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2;
  const grd = ctx.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, "#3a1a1a");
  grd.addColorStop(0.5, "#280d0d");
  grd.addColorStop(1, "#1f0a0a");
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.roundRect(w * 0.1, h * 0.05, w * 0.8, h * 0.9, 12);
  ctx.fill();
  ctx.strokeStyle = "#ff4f5c";
  ctx.lineWidth = 3;
  ctx.shadowColor = "#ff4f5c";
  ctx.shadowBlur = 15;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#ff4f5c";
  ctx.font = "bold " + Math.floor(w * 0.35) + "px system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("▼", cx, cy - h * 0.05);
  ctx.font = "bold " + Math.floor(w * 0.11) + "px system-ui";
  ctx.fillText("ТОРМОЗ", cx, cy + h * 0.22);
}

function drawSteerBtn(canvas, dir) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2;
  const grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, w * 0.5);
  grd.addColorStop(0, "rgba(10, 40, 60, 0.9)");
  grd.addColorStop(1, "rgba(5, 15, 30, 0.7)");
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.44, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#33e1ff";
  ctx.lineWidth = 3;
  ctx.shadowColor = "#33e1ff";
  ctx.shadowBlur = 12;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#33e1ff";
  ctx.font = "bold " + Math.floor(w * 0.4) + "px system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(dir === "left" ? "◀" : "▶", cx, cy);
}

function drawHandbrakeBtn(canvas) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2;
  const grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, w * 0.5);
  grd.addColorStop(0, "rgba(50, 25, 10, 0.9)");
  grd.addColorStop(1, "rgba(25, 10, 5, 0.7)");
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.arc(cx, cy, w * 0.44, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ffb23e";
  ctx.lineWidth = 2.5;
  ctx.shadowColor = "#ffb23e";
  ctx.shadowBlur = 10;
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#ffb23e";
  ctx.font = "bold " + Math.floor(w * 0.3) + "px system-ui";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("P", cx, cy);
}

export class UI {
  constructor(root, actions) {
    this.actions = actions;
    this.input = { gas: false, brake: false, left: false, right: false, handbrake: false };
    this.tiltSteer = 0;
    this.tiltPermission = false;
    this.settingsOpen = false;
    this.el = document.createElement("div");
    this.el.className = "hud";
    this.el.innerHTML = `
      <div class="panel top-left">
        <div class="label">СЧЁТ</div><div class="big" data-score>0</div>
        <div class="row"><span>Дистанция</span><b data-dist>0.00 км</b></div>
        <div class="row"><span>Рекорд</span><b data-best>0</b></div>
        <div class="combo" data-combo></div>
      </div>
      <div class="top-right">
        <canvas class="minimap" width="150" height="200" data-map></canvas>
        <div class="panel stats">
          <div class="row"><span>FPS</span><b data-fps>0</b></div>
          <div class="row extra"><span>Деталей</span><b data-parts>0</b></div>
          <div class="row extra"><span>Draw calls</span><b data-calls>0</b></div>
          <div class="row extra"><span>Полигоны</span><b data-tris>0</b></div>
        </div>
      </div>
      <div class="toolbar">
        <button data-act="camera" title="Камера (C)">🎥 <span data-cam>Камера</span></button>
        <button data-act="settings" title="Настройки">⚙ <span>Настройки</span></button>
        <button data-act="mute" title="Звук (M)" data-mute>🔊</button>
        <button data-act="pause" title="Пауза (P)">⏸</button>
        <button data-act="restart" title="Заново (R)">↻</button>
      </div>
      <div class="toast" data-toast></div>
      <div class="cluster">
        <canvas width="300" height="300" data-tacho></canvas>
        <div class="readout">
          <div class="gear" data-gear>1</div>
          <div class="speed" data-speed>0</div>
          <div class="unit">КМ/Ч</div>
          <div class="rpm"><span data-rpm>900</span> об/мин</div>
        </div>
      </div>
      <div class="touch">
        <div class="pad left-pad">
          <button data-key="left" class="steer-btn"><canvas class="btn-tex" width="128" height="128"></canvas></button>
          <button data-key="right" class="steer-btn"><canvas class="btn-tex" width="128" height="128"></canvas></button>
        </div>
        <div class="pad right-pad">
          <button data-key="handbrake" class="small hb-btn"><canvas class="btn-tex" width="96" height="96"></canvas></button>
          <button data-key="brake" class="brake-btn"><canvas class="btn-tex" width="140" height="140"></canvas></button>
          <button data-key="gas" class="gas-btn"><canvas class="btn-tex" width="140" height="140"></canvas></button>
        </div>
      </div>
      <div class="tilt-indicator" data-tilt-indicator hidden>
        <span>📱 НАКЛОН</span>
      </div>
      <div class="overlay" data-start>
        <div class="card">
          <div class="kicker">CINEMATIC PROCEDURAL RACING</div>
          <h1>PARTICLE CITY <em>DRIVE 3D</em></h1>
          <p>Бесконечный мегаполис, собранный из сотен тысяч деталей и частиц. Обгоняйте машины, проходите впритирку и не врезайтесь.</p>
          <div class="keys">
            <span><kbd>W</kbd><kbd>↑</kbd> газ</span><span><kbd>S</kbd><kbd>↓</kbd> тормоз / назад</span>
            <span><kbd>A</kbd><kbd>D</kbd> руль</span><span><kbd>Space</kbd> ручник</span>
            <span><kbd>C</kbd> камера</span><span><kbd>R</kbd> заново</span>
            <span><kbd>P</kbd> пауза</span><span><kbd>⚙</kbd> настройки</span><span><kbd>M</kbd> звук</span>
          </div>
          <button class="start" data-act="start" disabled data-startbtn>Сборка мира…</button>
        </div>
      </div>
      <div class="overlay pause" data-pause hidden><div class="card"><h1>ПАУЗА</h1><button class="start" data-act="pause">Продолжить</button></div></div>
      <div class="overlay settings-overlay" data-settings hidden>
        <div class="card settings-card">
          <h2>⚙ НАСТРОЙКИ</h2>
          <div class="setting-group">
            <label>Качество графики</label>
            <div class="slider-row">
              <input type="range" min="0" max="3" step="1" value="1" data-quality-slider>
              <span data-quality-label>Среднее</span>
            </div>
          </div>
          <div class="setting-group">
            <label>Управление</label>
            <div class="control-toggle">
              <button data-control="buttons" class="ctrl-btn active">🎮 Кнопки</button>
              <button data-control="tilt" class="ctrl-btn">📱 Наклон</button>
            </div>
          </div>
          <div class="setting-group" data-tilt-group hidden>
            <label>Чувствительность наклона</label>
            <div class="slider-row">
              <input type="range" min="0.3" max="3" step="0.1" value="1" data-tilt-slider>
              <span data-tilt-label>1.0×</span>
            </div>
          </div>
          <button class="start close-settings" data-act="settings">Закрыть</button>
        </div>
      </div>
    `;
    root.appendChild(this.el);
    this.q = (s) => this.el.querySelector(`[data-${s}]`);
    this.refs = {};
    for (const k of ["score", "dist", "best", "combo", "fps", "parts", "calls", "tris", "cam", "mute", "toast", "gear", "speed", "rpm", "start", "pause", "startbtn", "settings", "tilt-indicator"]) this.refs[k] = this.q(k);
    this.map = this.q("map").getContext("2d");
    this.tacho = this.q("tacho").getContext("2d");

    // Draw button textures
    this.drawButtonTextures();

    // Settings elements
    this.qualitySlider = this.q("quality-slider");
    this.qualityLabel = this.q("quality-label");
    this.tiltSlider = this.q("tilt-slider");
    this.tiltLabel = this.q("tilt-label");
    this.tiltGroup = this.q("tilt-group");
    this.controlBtns = this.el.querySelectorAll(".ctrl-btn");

    this.onClick = (e) => {
      const b = e.target.closest("[data-act]");
      if (!b) return;
      b.blur();
      actions[b.dataset.act]?.();
    };
    this.el.addEventListener("click", this.onClick);

    // Settings slider handlers
    this.qualitySlider.addEventListener("input", () => {
      const level = QUALITY_LEVELS[this.qualitySlider.value];
      this.qualityLabel.textContent = QUALITY_LABELS[level];
    });
    this.qualitySlider.addEventListener("change", () => {
      const level = QUALITY_LEVELS[this.qualitySlider.value];
      actions.setQuality?.(level);
      this.qualityLabel.textContent = QUALITY_LABELS[level];
    });

    this.tiltSlider.addEventListener("input", () => {
      const v = parseFloat(this.tiltSlider.value);
      this.tiltLabel.textContent = v.toFixed(1) + "×";
      actions.setTiltSensitivity?.(v);
    });

    // Control mode toggle
    this.controlBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.control;
        this.controlBtns.forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        actions.setControl?.(mode);
        if (mode === CONTROL.tilt) {
          this.requestTiltPermission();
          this.refs["tilt-indicator"]?.removeAttribute("hidden");
        } else {
          this.refs["tilt-indicator"]?.setAttribute("hidden", "");
        }
      });
    });

    this.onKey = (e) => {
      const down = e.type === "keydown";
      const k = KEYS[e.code];
      if (k) {
        this.input[k] = down;
        e.preventDefault();
        return;
      }
      if (!down || e.repeat || e.ctrlKey || e.metaKey) return;
      const act = { KeyC: "camera", KeyR: "restart", KeyP: "pause", Escape: "pause", KeyM: "mute" }[e.code];
      if (act) actions[act]();
      if (e.code === "Enter" && !this.refs.start.hidden && !this.refs.startbtn.disabled) actions.start();
    };
    this.onBlur = () => Object.keys(this.input).forEach((k) => (this.input[k] = false));
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKey);
    window.addEventListener("blur", this.onBlur);

    // Touch controls
    for (const b of this.el.querySelectorAll("[data-key]")) {
      const k = b.dataset.key;
      const set = (v) => (e) => {
        e.preventDefault();
        this.input[k] = v;
        b.classList.toggle("on", v);
        if (v) b.setPointerCapture?.(e.pointerId);
      };
      b.addEventListener("pointerdown", set(true));
      b.addEventListener("pointerup", set(false));
      b.addEventListener("pointercancel", set(false));
      b.addEventListener("lostpointercapture", set(false));
      b.addEventListener("contextmenu", (e) => e.preventDefault());
    }

    // Tilt (DeviceOrientation) handler
    this.onDeviceOrientation = (e) => {
      if (e.gamma == null) return;
      // gamma: left-right tilt (-90 to 90)
      // Normalize to -1..1 range for steering
      this.tiltSteer = Math.max(-1, Math.min(1, (e.gamma || 0) / 30));
    };
  }

  drawButtonTextures() {
    // Draw textures on canvas elements inside buttons
    const steerBtns = this.el.querySelectorAll(".steer-btn canvas");
    if (steerBtns[0]) drawSteerBtn(steerBtns[0], "left");
    if (steerBtns[1]) drawSteerBtn(steerBtns[1], "right");
    const hbBtn = this.el.querySelector(".hb-btn canvas");
    if (hbBtn) drawHandbrakeBtn(hbBtn);
    const brakeBtn = this.el.querySelector(".brake-btn canvas");
    if (brakeBtn) drawBrakePedal(brakeBtn);
    const gasBtn = this.el.querySelector(".gas-btn canvas");
    if (gasBtn) drawGasPedal(gasBtn);
  }

  requestTiltPermission() {
    if (this.tiltPermission) return;
    if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
      DeviceOrientationEvent.requestPermission().then((response) => {
        if (response === "granted") {
          window.addEventListener("deviceorientation", this.onDeviceOrientation);
          this.tiltPermission = true;
        }
      }).catch(() => {});
    } else if (typeof DeviceOrientationEvent !== "undefined") {
      window.addEventListener("deviceorientation", this.onDeviceOrientation);
      this.tiltPermission = true;
    }
  }

  applyControlMode(mode) {
    if (mode === CONTROL.tilt) {
      this.requestTiltPermission();
      this.refs["tilt-indicator"]?.removeAttribute("hidden");
    } else {
      window.removeEventListener("deviceorientation", this.onDeviceOrientation);
      this.tiltPermission = false;
      this.tiltSteer = 0;
      this.refs["tilt-indicator"]?.setAttribute("hidden", "");
    }
  }

  toggleSettings() {
    this.settingsOpen = !this.settingsOpen;
    const panel = this.q("settings");
    panel.hidden = !this.settingsOpen;
    if (this.settingsOpen) {
      // Sync slider to current quality
      const currentLevel = this.actions.getQuality?.();
      if (currentLevel) {
        const idx = QUALITY_LEVELS.indexOf(currentLevel);
        this.qualitySlider.value = idx;
        this.qualityLabel.textContent = QUALITY_LABELS[currentLevel];
      }
      // Sync control mode
      const currentControl = this.actions.getControl?.();
      this.controlBtns.forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.control === currentControl);
      });
      if (currentControl === CONTROL.tilt) {
        this.tiltGroup.hidden = false;
        const sens = this.actions.getTiltSensitivity?.() || 1;
        this.tiltSlider.value = sens;
        this.tiltLabel.textContent = sens.toFixed(1) + "×";
      } else {
        this.tiltGroup.hidden = true;
      }
    }
  }

  ready() {
    this.refs.startbtn.disabled = false;
    this.refs.startbtn.textContent = "СТАРТ";
  }

  toast(text, tone = "") {
    const t = this.refs.toast;
    t.textContent = text;
    t.className = "toast show " + tone;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (t.className = "toast"), 1400);
  }

  update(s) {
    const r = this.refs;
    r.speed.textContent = Math.round(Math.abs(s.phys.speed) * 3.6);
    r.gear.textContent = s.phys.gear < 0 ? "R" : Math.abs(s.phys.speed) < 0.3 ? "N" : s.phys.gear;
    r.rpm.textContent = Math.round(s.phys.rpm / 50) * 50;
    r.score.textContent = fmt(s.score);
    r.best.textContent = fmt(s.best);
    r.dist.textContent = (s.phys.distance / 1000).toFixed(2) + " км";
    r.combo.textContent = s.combo > 1 ? `КОМБО ×${s.combo}` : s.phys.x < -0.3 && s.phys.speed > 15 ? "ВСТРЕЧКА ×3" : "";
    this.drawTacho(s.phys);
    this.drawMap(s);
  }

  stats(fps, parts, calls, tris) {
    this.refs.fps.textContent = fps;
    this.refs.parts.textContent = fmt(parts);
    this.refs.calls.textContent = fmt(calls);
    this.refs.tris.textContent = (tris / 1e6).toFixed(2) + " M";
  }

  drawTacho(p) {
    const g = this.tacho;
    g.clearRect(0, 0, 300, 300);
    const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
    const k = p.rpm / 9000;
    g.lineWidth = 12;
    for (let i = 0; i < 54; i++) {
      const t = i / 54;
      g.beginPath();
      g.strokeStyle = t < k ? (t > 0.82 ? "#ff3b5c" : t > 0.65 ? "#ffb23e" : "#33e1ff") : t > 0.82 ? "rgba(255,59,92,.25)" : "rgba(255,255,255,.12)";
      g.arc(150, 150, 132, a0 + (a1 - a0) * t, a0 + (a1 - a0) * (t + 0.013));
      g.stroke();
    }
    g.fillStyle = "rgba(220,240,255,.6)";
    g.font = "600 13px system-ui";
    g.textAlign = "center";
    for (let i = 0; i <= 9; i++) {
      const a = a0 + ((a1 - a0) * i) / 9;
      g.fillText(i, 150 + Math.cos(a) * 112, 155 + Math.sin(a) * 112);
    }
  }

  drawMap(s) {
    const g = this.map;
    const W = 150, H = 200, py = 155, sc = 0.55;
    g.clearRect(0, 0, W, H);
    const X = (x) => W / 2 + x * 3.2;
    const Y = (z) => py + (z - s.phys.z) * sc;
    const abs = -(s.phys.z - s.offset);
    const first = Math.floor((abs - 90) / CHUNK), last = Math.floor((abs + 290) / CHUNK);
    for (let k = first; k <= last; k++) {
      const type = chunkType(k);
      const z0 = -k * CHUNK + s.offset, y = Y(z0 - CHUNK), h = CHUNK * sc;
      g.fillStyle = type === "bridge" ? "rgba(30,90,170,.55)" : "rgba(255,255,255,.04)";
      g.fillRect(0, y, W, h + 1);
      g.fillStyle = type === "tunnel" ? "#3a3158" : "#1c2433";
      g.fillRect(X(-ROAD_HALF), y, ROAD_HALF * 6.4, h + 1);
      if (type === "interchange") {
        g.fillStyle = "#5a6a88";
        g.fillRect(0, Y(z0 - 55), W, 6);
      }
    }
    g.fillStyle = "#e8b030";
    g.fillRect(X(0) - 1, 0, 2, H);
    for (const sig of s.signals) {
      g.fillStyle = ["#35e08a", "#ffc23c", "#ff3b5c"][sig.state];
      g.fillRect(X(-ROAD_HALF), Y(sig.z) - 1.5, ROAD_HALF * 6.4, 3);
    }
    for (const c of s.traffic) {
      g.fillStyle = c.dir > 0 ? "#ff7a59" : "#9fb4d8";
      g.fillRect(X(c.x) - 3, Y(c.z) - 3, 6, 7);
    }
    g.save();
    g.translate(X(s.phys.x), Y(s.phys.z));
    g.rotate(-s.phys.heading);
    g.fillStyle = "#33e1ff";
    g.beginPath();
    g.moveTo(0, -8);
    g.lineTo(5, 6);
    g.lineTo(-5, 6);
    g.fill();
    g.restore();
  }

  dispose() {
    clearTimeout(this.toastTimer);
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKey);
    window.removeEventListener("blur", this.onBlur);
    window.removeEventListener("deviceorientation", this.onDeviceOrientation);
    this.el.remove();
  }
}
