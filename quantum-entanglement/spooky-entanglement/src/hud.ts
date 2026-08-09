import { chshRound, classicalChshRound, chshWinProb, BELL_THRESHOLD, type Vec3 } from "./quantum";

export interface ChshHooks {
  onBonus: (score: number, winRate: number) => void;
  onPause: (paused: boolean) => void;
}

const DEG = 180 / Math.PI;

export class HUD {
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
  private chshEl: HTMLElement;
  private winEl: HTMLElement;
  private aboutEl: HTMLElement;
  private toastTimer = 0;
  private chshBonusGiven = false;

  constructor(root: HTMLElement, private hooks: ChshHooks) {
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
        <button id="aboutBtn" title="the physics">? PHYSICS</button></div>
      <div id="dialBox" class="hidden">
        <canvas id="dialCanvas" width="280" height="150"></canvas>
        <div id="dialText"></div>
        <div class="hintKeys">Q / E — rotate your measurement basis</div>
      </div>
      <div id="prompt" class="hidden"></div>
      <div id="toast" class="hidden"></div>
      <div id="chsh" class="overlay hidden"></div>
      <div id="win" class="overlay hidden"></div>
      <div id="about" class="overlay hidden">
        <div class="sheet">
          <h2>The physics is exact</h2>
          <ul>
            <li><b>Born rule</b> — a measurement gate along angle θ collapses a qubit with
              P(+) = cos²(Δθ/2). Your HUD Bloch sphere is the real state.</li>
            <li><b>No-signaling</b> — while entangled, your own outcomes are always 50/50 noise.
              Entanglement creates <i>correlations</i>, never messages. The game cannot let you
              choose an outcome, only the basis.</li>
            <li><b>Bell pair</b> — stations emit |Φ+⟩ = (|00⟩+|11⟩)/√2 with correlation
              E = η·cos(Δθ). Bridges sample this exact distribution.</li>
            <li><b>Decoherence</b> — noise fields drain η (Werner state). Bell violation needs
              η &gt; 1/√2 ≈ 0.707 — the tick on your η bar.</li>
            <li><b>Gate pads</b> — X, Z, H are real SU(2) unitaries (π-rotations of the Bloch
              sphere; on a pair they act as U⊗I on the correlation matrix).</li>
            <li><b>CHSH lab</b> — the real CHSH game: classical ≤ 75%, quantum ≤ ½+√2/4 ≈ 85.36%
              (Tsirelson bound).</li>
          </ul>
          <button class="btn" id="aboutClose">close</button>
        </div>
      </div>`;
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
    this.chshEl = hud.querySelector("#chsh")!;
    this.winEl = hud.querySelector("#win")!;
    this.aboutEl = hud.querySelector("#about")!;
    hud.querySelector("#aboutBtn")!.addEventListener("click", () => this.toggleAbout());
    hud.querySelector("#aboutClose")!.addEventListener("click", () => this.toggleAbout());

    this.buildChsh();
  }

  toggleAbout() {
    const open = this.aboutEl.classList.toggle("hidden");
    this.hooks.onPause(!open);
  }

  /** Draw a Bloch-sphere cross-section (X horizontal, Z vertical). vec=null: maximally mixed. */
  drawBloch(canvas: HTMLCanvasElement, vec: Vec3 | null, fuzz = 1) {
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
      // maximally mixed: shimmering dot cloud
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
    // mixed conditional state: fuzz disk of radius |vec|
    if (fuzz < 0.999) {
      g.fillStyle = "rgba(180,140,255,0.15)";
      g.beginPath(); g.arc(C, C, Math.max(4, R * fuzz), 0, Math.PI * 2); g.fill();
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

  setTwin(label: string, vec: Vec3 | null, eta = 1) {
    this.twinLabel.innerHTML = label;
    this.drawBloch(this.twinCanvas, vec, eta);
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

  setDial(info: { angle: number; sensor: number; p: number | null; want: string } | null) {
    if (!info) {
      this.dialBox.classList.add("hidden");
      return;
    }
    this.dialBox.classList.remove("hidden");
    const g = this.dialCanvas.getContext("2d")!;
    const W = 280, H = 150, cx = W / 2, cy = 128, R = 104;
    g.clearRect(0, 0, W, H);
    // semicircle: -180..180 deg mapped along the arc (0 deg = up = Z basis)
    g.strokeStyle = "rgba(140,170,255,0.35)";
    g.lineWidth = 6;
    g.beginPath(); g.arc(cx, cy, R, Math.PI, 0); g.stroke();
    const pt = (deg: number, r: number): [number, number] => {
      const rad = (deg * Math.PI) / 180;
      return [cx + Math.sin(rad) * r, cy - Math.cos(rad) * r];
    };
    // ticks every 45 deg
    g.strokeStyle = "rgba(140,170,255,0.4)";
    g.lineWidth = 2;
    for (let d = -180; d <= 180; d += 45) {
      const [x1, y1] = pt(d, R - 8);
      const [x2, y2] = pt(d, R + 8);
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    }
    // sensor marker (amber)
    const [sx, sy] = pt(info.sensor, R);
    g.fillStyle = "#ffb020";
    g.beginPath(); g.arc(sx, sy, 7, 0, Math.PI * 2); g.fill();
    // dial needle (cyan)
    const [nx, ny] = pt(info.angle, R - 18);
    g.strokeStyle = "#22d3ee";
    g.lineWidth = 4;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(nx, ny); g.stroke();
    g.fillStyle = "#22d3ee";
    g.beginPath(); g.arc(nx, ny, 6, 0, Math.PI * 2); g.fill();

    const prob = info.p === null
      ? `<b class="bad">NO ENTANGLED PAIR</b>`
      : `P(outcomes ${info.want}) = <b class="${info.p > 0.95 ? "good" : info.p > 0.7 ? "ok" : "bad"}">${(info.p * 100).toFixed(1)}%</b>`;
    this.dialText.innerHTML =
      `you: <b>${info.angle.toFixed(0)}°</b> · sensor: <b>${info.sensor.toFixed(0)}°</b><br>${prob}`;
  }

  prompt(text: string | null) {
    if (!text) this.promptEl.classList.add("hidden");
    else {
      this.promptEl.classList.remove("hidden");
      this.promptEl.innerHTML = text;
    }
  }

  toast(text: string, ms = 2600) {
    this.toastEl.classList.remove("hidden");
    this.toastEl.innerHTML = text;
    this.toastTimer = ms / 1000;
  }

  update(dt: number, stats: { score: number; time: number; shards: number; totalShards: number; measurements: number }) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.classList.add("hidden");
    }
    const m = Math.floor(stats.time / 60), s = Math.floor(stats.time % 60);
    this.statsEl.innerHTML =
      `<div><span class="num">${stats.score}</span> score</div>` +
      `<div><span class="num">${m}:${s.toString().padStart(2, "0")}</span> time</div>` +
      `<div><span class="num">${stats.shards}/${stats.totalShards}</span> shards</div>` +
      `<div><span class="num">${stats.measurements}</span> measurements</div>`;
  }

  // ---------- CHSH lab overlay ----------

  private buildChsh() {
    const sliders = (["a0", "a1", "b0", "b1"] as const)
      .map(id => `<label>${id[0]}<sub>${id[1]}</sub> (${id[0] === "a" ? "you" : "twin"}, bit ${id[1]}):
        <input type="range" id="sl_${id}" min="-180" max="180" step="5" value="0">
        <span id="sv_${id}">0°</span></label>`)
      .join("");
    this.chshEl.innerHTML = `
      <div class="sheet">
        <h2>CHSH LAB — beat the classical bound</h2>
        <p class="small">Each round the referee sends random bits x,y. You answer with a measurement along
        a<sub>x</sub>, the twin along b<sub>y</sub>. You win iff yourBits XOR = x·y.
        Any classical strategy wins ≤ <b>75%</b>. Quantum theory caps at ½+√2/4 ≈ <b>85.36%</b>.</p>
        <div class="sliders">${sliders}</div>
        <div class="btnRow">
          <button class="btn" id="chshRun">RUN 40 QUANTUM ROUNDS</button>
          <button class="btn" id="chshClassical">RUN CLASSICAL COMPUTER</button>
          <button class="btn" id="chshOptimal">SET OPTIMAL ANGLES</button>
        </div>
        <div id="chshTheory" class="small"></div>
        <div id="chshLog"></div>
        <div class="btnRow"><button class="btn" id="chshClose">CLOSE [F]</button></div>
      </div>`;
    const get = (id: string) => this.chshEl.querySelector(id)! as HTMLElement;
    const angles = () => (["a0", "a1", "b0", "b1"] as const).map(
      id => (parseFloat((get(`#sl_${id}`) as HTMLInputElement).value) * Math.PI) / 180
    );
    (["a0", "a1", "b0", "b1"] as const).forEach(id => {
      get(`#sl_${id}`).addEventListener("input", e => {
        const v = (e.target as HTMLInputElement).value;
        get(`#sv_${id}`).textContent = `${v}°`;
        get("#chshTheory").innerHTML = `theory: your strategy wins <b>${(chshWinProb(angles(), 1) * 100).toFixed(1)}%</b> of rounds at η=1`;
      });
    });
    get("#chshOptimal").addEventListener("click", () => {
      const vals = { a0: 0, a1: 90, b0: 45, b1: -45 };
      (["a0", "a1", "b0", "b1"] as const).forEach(id => {
        (get(`#sl_${id}`) as HTMLInputElement).value = String(vals[id]);
        get(`#sv_${id}`).textContent = `${vals[id]}°`;
      });
      get("#chshTheory").innerHTML = `theory: your strategy wins <b>${(chshWinProb(angles(), 1) * 100).toFixed(1)}%</b> of rounds at η=1`;
      this.log(`optimal strategy loaded: a₀=0° a₁=90° · b₀=45° b₁=−45° → theory 85.36%`);
    });
    get("#chshRun").addEventListener("click", () => {
      let wins = 0;
      const N = 40;
      for (let i = 0; i < N; i++) if (chshRound(angles(), 1).win) wins++;
      const rate = wins / N;
      const theory = chshWinProb(angles(), 1);
      this.log(`quantum: <b>${wins}/${N} = ${(rate * 100).toFixed(1)}%</b> (theory ${(theory * 100).toFixed(1)}%)` +
        (rate > 0.75 ? ` — <span class="good">BELL VIOLATION! +2000</span>` : ` — below the 75% classical bound`));
      if (rate > 0.75 && !this.chshBonusGiven) {
        this.chshBonusGiven = true;
        this.hooks.onBonus(2000, rate);
      }
    });
    get("#chshClassical").addEventListener("click", () => {
      let wins = 0;
      const N = 40;
      for (let i = 0; i < N; i++) if (classicalChshRound()) wins++;
      this.log(`classical (best possible): <b>${wins}/${N} = ${((wins / N) * 100).toFixed(1)}%</b> — can never beat 75%`);
    });
    get("#chshClose").addEventListener("click", () => this.closeChsh());
  }

  private log(html: string) {
    const el = this.chshEl.querySelector("#chshLog")!;
    el.innerHTML = `<div>${html}</div>` + el.innerHTML;
  }

  openChsh() {
    this.chshEl.classList.remove("hidden");
    this.hooks.onPause(true);
  }

  closeChsh() {
    this.chshEl.classList.add("hidden");
    this.hooks.onPause(false);
  }

  get chshOpen() { return !this.chshEl.classList.contains("hidden"); }

  showWin(stats: { time: number; shards: number; totalShards: number; falls: number; measurements: number; chshBest: number; score: number }) {
    const m = Math.floor(stats.time / 60), s = Math.floor(stats.time % 60);
    this.winEl.classList.remove("hidden");
    this.winEl.innerHTML = `
      <div class="sheet">
        <h1>BELL CORE REACHED</h1>
        <p class="small">The correlations you used cannot be explained by any local hidden-variable
        theory. You didn't just play with quantum mechanics — you played <i>by</i> it.</p>
        <div class="grid">
          <div>time</div><div class="num">${m}:${s.toString().padStart(2, "0")}</div>
          <div>shards</div><div class="num">${stats.shards}/${stats.totalShards}</div>
          <div>measurements</div><div class="num">${stats.measurements}</div>
          <div>falls</div><div class="num">${stats.falls}</div>
          <div>best CHSH</div><div class="num">${stats.chshBest > 0 ? (stats.chshBest * 100).toFixed(1) + "%" : "—"}</div>
          <div class="total">final score</div><div class="num total">${stats.score}</div>
        </div>
        <button class="btn" onclick="location.reload()">RUN AGAIN</button>
      </div>`;
  }
}
