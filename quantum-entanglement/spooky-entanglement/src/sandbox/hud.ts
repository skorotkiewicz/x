import { BELL_THRESHOLD, type Vec3 } from "../quantum";

/** Minimal HUD for SPOOKY SANDBOX — reuses index.css classes from BELL RUN. */
export class SandboxHUD {
  private youCanvas: HTMLCanvasElement;
  private twinCanvas: HTMLCanvasElement;
  private youLabel: HTMLElement;
  private twinLabel: HTMLElement;
  private etaFill: HTMLElement;
  private etaText: HTMLElement;
  private etaRow: HTMLElement;
  private dialBox: HTMLElement;
  private dialCanvas: HTMLCanvasElement;
  private dialText: HTMLElement;
  private promptEl: HTMLElement;
  private toastEl: HTMLElement;
  private statsEl: HTMLElement;
  private winEl: HTMLElement;
  private toastTimer = 0;

  constructor(root: HTMLElement, seed: number) {
    const hud = document.createElement("div");
    hud.id = "hud";
    hud.innerHTML = `
      <div class="panel" id="statePanel">
        <div class="blochRow"><canvas id="youBloch" width="96" height="96"></canvas>
          <div><div class="tag you">YOU</div><div id="youLabel" class="stateLabel">|+&gt;</div></div></div>
        <div class="blochRow"><canvas id="twinBloch" width="96" height="96"></canvas>
          <div><div class="tag twin">TWIN</div><div id="twinLabel" class="stateLabel">no pair</div></div></div>
        <div id="etaRow"><div class="tag">ENTANGLEMENT η</div>
          <div class="etaBar"><div class="threshold"></div><div id="etaFill"></div></div>
          <div id="etaText" class="stateLabel">—</div></div>
      </div>
      <div class="panel" id="statsPanel"><div id="stats"></div>
        <div class="tag" style="margin-top:6px">SEED ${seed} · ?seed=${seed} to replay</div></div>
      <div id="dialBox" class="hidden">
        <canvas id="dialCanvas" width="280" height="150"></canvas>
        <div id="dialText"></div>
        <div class="hintKeys">Q / E — rotate your measurement basis · F — measure</div>
      </div>
      <div id="prompt" class="hidden"></div>
      <div id="toast" class="hidden"></div>
      <div id="win" class="overlay hidden"></div>`;
    root.appendChild(hud);
    this.youCanvas = hud.querySelector("#youBloch")!;
    this.twinCanvas = hud.querySelector("#twinBloch")!;
    this.youLabel = hud.querySelector("#youLabel")!;
    this.twinLabel = hud.querySelector("#twinLabel")!;
    this.etaRow = hud.querySelector("#etaRow")!;
    this.etaFill = hud.querySelector("#etaFill")!;
    this.etaText = hud.querySelector("#etaText")!;
    this.dialBox = hud.querySelector("#dialBox")!;
    this.dialCanvas = hud.querySelector("#dialCanvas")!;
    this.dialText = hud.querySelector("#dialText")!;
    this.promptEl = hud.querySelector("#prompt")!;
    this.toastEl = hud.querySelector("#toast")!;
    this.statsEl = hud.querySelector("#stats")!;
    this.winEl = hud.querySelector("#win")!;
  }

  /** Bloch-sphere cross-section (X horizontal, Z vertical). vec=null: maximally mixed. */
  private drawBloch(canvas: HTMLCanvasElement, vec: Vec3 | null) {
    const g = canvas.getContext("2d")!;
    const W = canvas.width, C = W / 2, R = C - 6;
    g.clearRect(0, 0, W, W);
    g.strokeStyle = "rgba(140,170,255,0.5)";
    g.lineWidth = 1.5;
    g.beginPath(); g.arc(C, C, R, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = "rgba(140,170,255,0.25)";
    g.beginPath(); g.moveTo(C - R, C); g.lineTo(C + R, C); g.moveTo(C, C - R); g.lineTo(C, C + R); g.stroke();
    g.fillStyle = "rgba(160,190,255,0.8)";
    g.font = "11px system-ui";
    g.fillText("x", C + R - 9, C - 4);
    g.fillText("z", C + 5, C - R + 11);
    if (vec === null) {
      for (let i = 0; i < 26; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * R * 0.45;
        g.fillStyle = `rgba(255,255,255,${0.12 + Math.random() * 0.2})`;
        g.beginPath(); g.arc(C + Math.cos(a) * r, C + Math.sin(a) * r, 1.6, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = "rgba(255,255,255,0.7)";
      g.font = "bold 15px system-ui";
      g.fillText("?", C - 4, C + 5);
      return;
    }
    const x = C + vec[0] * R, y = C - vec[2] * R;
    g.strokeStyle = "#fff";
    g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(C, C); g.lineTo(x, y); g.stroke();
    g.fillStyle = "#fff";
    g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
  }

  setYou(label: string, vec: Vec3 | null) {
    this.youLabel.innerHTML = label;
    this.drawBloch(this.youCanvas, vec);
  }

  setTwin(label: string, vec: Vec3 | null) {
    this.twinLabel.innerHTML = label;
    this.drawBloch(this.twinCanvas, vec);
  }

  setEta(eta: number | null) {
    if (eta === null) {
      this.etaRow.classList.add("dimmed");
      this.etaFill.style.width = "0%";
      this.etaText.textContent = "—";
      return;
    }
    this.etaRow.classList.remove("dimmed");
    this.etaFill.style.width = `${(eta * 100).toFixed(1)}%`;
    this.etaFill.style.background = eta >= BELL_THRESHOLD ? "#3dffa0" : eta >= 0.4 ? "#ffb020" : "#ff4d6d";
    this.etaText.textContent = `η = ${eta.toFixed(2)}${eta < BELL_THRESHOLD ? " — below Bell threshold!" : ""}`;
  }

  setDial(info: { angle: number; sensor: number; p: number; want: string } | null) {
    if (!info) {
      this.dialBox.classList.add("hidden");
      return;
    }
    this.dialBox.classList.remove("hidden");
    const g = this.dialCanvas.getContext("2d")!;
    const W = 280, H = 150, cx = W / 2, cy = 128, R = 104;
    g.clearRect(0, 0, W, H);
    g.strokeStyle = "rgba(140,170,255,0.35)";
    g.lineWidth = 6;
    g.beginPath(); g.arc(cx, cy, R, Math.PI, 0); g.stroke();
    const pt = (deg: number, r: number): [number, number] =>
      [cx + Math.sin((deg * Math.PI) / 180) * r, cy - Math.cos((deg * Math.PI) / 180) * r];
    g.strokeStyle = "rgba(140,170,255,0.4)";
    g.lineWidth = 2;
    for (let d = -180; d <= 180; d += 45) {
      const [x1, y1] = pt(d, R - 8);
      const [x2, y2] = pt(d, R + 8);
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    }
    const [sx, sy] = pt(info.sensor, R);
    g.fillStyle = "#ffb020";
    g.beginPath(); g.arc(sx, sy, 7, 0, Math.PI * 2); g.fill();
    const [nx, ny] = pt(info.angle, R - 18);
    g.strokeStyle = "#22d3ee";
    g.lineWidth = 4;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(nx, ny); g.stroke();
    g.fillStyle = "#22d3ee";
    g.beginPath(); g.arc(nx, ny, 6, 0, Math.PI * 2); g.fill();
    const pct = (info.p * 100).toFixed(1);
    this.dialText.innerHTML =
      `you: <b>${info.angle.toFixed(0)}°</b> · sensor: <b>${info.sensor.toFixed(0)}°</b><br>` +
      `P(outcomes ${info.want}) = <b class="${info.p > 0.95 ? "good" : info.p > 0.7 ? "ok" : "bad"}">${pct}%</b>`;
  }

  prompt(text: string | null) {
    if (!text) this.promptEl.classList.add("hidden");
    else {
      this.promptEl.classList.remove("hidden");
      this.promptEl.innerHTML = text;
    }
  }

  toast(text: string, ms = 2800) {
    this.toastEl.classList.remove("hidden");
    this.toastEl.innerHTML = text;
    this.toastTimer = ms / 1000;
  }

  update(dt: number, stats: { score: number; time: number; shards: number; vaults: number; totalVaults: number; teleports: number }) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.classList.add("hidden");
    }
    const m = Math.floor(stats.time / 60), s = Math.floor(stats.time % 60);
    this.statsEl.innerHTML =
      `<div><span class="num">${stats.score}</span> score</div>` +
      `<div><span class="num">${m}:${s.toString().padStart(2, "0")}</span> time</div>` +
      `<div><span class="num">${stats.shards}</span> shards</div>` +
      `<div><span class="num">${stats.vaults}/${stats.totalVaults}</span> vaults</div>` +
      `<div><span class="num">${stats.teleports}</span> teleports</div>`;
  }

  showWin(stats: { time: number; score: number; teleports: number; falls: number; measurements: number; chshBest: number }) {
    const m = Math.floor(stats.time / 60), s = Math.floor(stats.time % 60);
    this.winEl.classList.remove("hidden");
    this.winEl.innerHTML = `
      <div class="sheet">
        <h1>ALL VAULTS CRACKED</h1>
        <p class="small">Every vault opened by correlations no local hidden-variable theory can fake.
        The island is yours. The sandbox stays open — build repeaters, chase a better score.</p>
        <div class="grid">
          <div>time</div><div class="num">${m}:${s.toString().padStart(2, "0")}</div>
          <div>measurements</div><div class="num">${stats.measurements}</div>
          <div>teleports</div><div class="num">${stats.teleports}</div>
          <div>falls</div><div class="num">${stats.falls}</div>
          <div>best CHSH</div><div class="num">${stats.chshBest > 0 ? (stats.chshBest * 100).toFixed(1) + "%" : "—"}</div>
          <div class="total">final score</div><div class="num total">${stats.score}</div>
        </div>
        <button class="btn" onclick="location.reload()">NEW ISLAND</button>
      </div>`;
  }
}
