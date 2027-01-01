// Futuristic HUD, menus, minimap, keyboard + touch input.
import { ROAD_HALF, CHUNK, chunkType } from "./config.js";

const KEYS = {
  KeyW: "gas", ArrowUp: "gas", KeyS: "brake", ArrowDown: "brake",
  KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right", Space: "handbrake",
};

const fmt = (n) => Math.floor(n).toLocaleString("ru-RU");

export class UI {
  constructor(root, actions) {
    this.actions = actions;
    this.input = { gas: false, brake: false, left: false, right: false, handbrake: false };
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
        <button data-act="quality" title="Качество графики (Q)">⚙ <span data-quality></span></button>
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
        <div class="pad left-pad"><button data-key="left">◀</button><button data-key="right">▶</button></div>
        <div class="pad right-pad"><button data-key="handbrake" class="small">P</button><button data-key="brake">ТОРМОЗ</button><button data-key="gas" class="gas">ГАЗ</button></div>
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
            <span><kbd>P</kbd> пауза</span><span><kbd>Q</kbd> качество</span><span><kbd>M</kbd> звук</span>
          </div>
          <button class="start" data-act="start" disabled data-startbtn>Сборка мира…</button>
        </div>
      </div>
      <div class="overlay pause" data-pause hidden><div class="card"><h1>ПАУЗА</h1><button class="start" data-act="pause">Продолжить</button></div></div>
    `;
    root.appendChild(this.el);
    this.q = (s) => this.el.querySelector(`[data-${s}]`);
    this.refs = {};
    for (const k of ["score", "dist", "best", "combo", "fps", "parts", "calls", "tris", "cam", "quality", "mute", "toast", "gear", "speed", "rpm", "start", "pause", "startbtn"]) this.refs[k] = this.q(k);
    this.map = this.q("map").getContext("2d");
    this.tacho = this.q("tacho").getContext("2d");

    this.onClick = (e) => {
      const b = e.target.closest("[data-act]");
      if (!b) return;
      b.blur();
      actions[b.dataset.act]?.();
    };
    this.el.addEventListener("click", this.onClick);
    this.onKey = (e) => {
      const down = e.type === "keydown";
      const k = KEYS[e.code];
      if (k) {
        this.input[k] = down;
        e.preventDefault();
        return;
      }
      if (!down || e.repeat || e.ctrlKey || e.metaKey) return;
      const act = { KeyC: "camera", KeyR: "restart", KeyP: "pause", Escape: "pause", KeyM: "mute", KeyQ: "quality" }[e.code];
      if (act) actions[act]();
      if (e.code === "Enter" && !this.refs.start.hidden && !this.refs.startbtn.disabled) actions.start();
    };
    this.onBlur = () => Object.keys(this.input).forEach((k) => (this.input[k] = false));
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKey);
    window.addEventListener("blur", this.onBlur);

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
    this.el.remove();
  }
}
