/**
 * sbox.ts — SPOOKY SANDBOX game logic.
 *
 * Entanglement is the resource:
 *  - Bell crystals emit |Φ+⟩ pairs (you keep one half, the crystal keeps the twin).
 *  - Carrying the pair through the environment decoheres it: η *= exp(-d/τ),
 *    the exact Werner-state noise model (quantum.ts keeps it honest).
 *  - Vaults crack via joint Born-rule measurement against their sensor basis.
 *  - The Bell monument runs the real CHSH game on your pair at its current η.
 *  - Teleportation consumes one ebit to send you home — the actual protocol cost.
 */
import * as THREE from "three";
import * as Q from "../quantum";
import type { WorldDesc, Crystal, Vault } from "./world";
import type { SandboxHUD } from "./hud";
import type { Sfx } from "../audio";

import type RAPIER from "@dimforge/rapier3d-compat";
type Rapier = typeof RAPIER;
type RapierWorld = InstanceType<Rapier["World"]>;
type RapierBody = InstanceType<Rapier["RigidBody"]>;

const UP: Q.Vec3 = [0, 1, 0];
const cross = (a: Q.Vec3, b: Q.Vec3): Q.Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Decoherence length: carrying a pair ~130 m of travel halves... uses exp decay. */
const DECO_LENGTH = 130;
const REPEATER_COST = 3;
const OPTIMAL_CHSH = [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4];

type Interactable =
  | { kind: "crystal"; c: Crystal; d: number }
  | { kind: "vault"; v: Vault; d: number }
  | { kind: "monument"; d: number };

export class SandboxGame {
  private ball!: RapierBody;
  private ballMesh!: THREE.Mesh;
  private ballMat!: THREE.MeshStandardMaterial;
  private beam!: THREE.Line;
  private keys = new Set<string>();
  private yaw = 0;
  private pitch = 0.5;
  private dist = 9;
  private dragging = false;
  private paused = false;
  private finished = false;
  private simTime = 0;
  private playTime = 0;
  private acc = 0;
  private prevPos = new THREE.Vector3();

  private qstate: Q.QState = Q.spawnState();
  private origin: Crystal | null = null; // crystal holding the twin half
  private dial = 0; // radians, your chosen measurement basis
  private bellWarned = false;

  private stats = { score: 0, shards: 0, vaults: 0, teleports: 0, falls: 0, measurements: 0, chshBest: 0, chshBonus: 0 };
  private respawnPos: Q.Vec3;

  constructor(
    private RAPIER: Rapier,
    private world: RapierWorld,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    private island: WorldDesc,
    private hud: SandboxHUD,
    private sfx: Sfx,
    canvas: HTMLCanvasElement
  ) {
    this.respawnPos = [...island.spawn] as Q.Vec3;
    this.buildBall();
    this.buildBeam();
    this.bindInput(canvas);
  }

  // ---------------- setup ----------------

  private buildBall() {
    const s = this.island.spawn;
    this.ball = this.world.createRigidBody(
      this.RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(s[0], s[1], s[2])
        .setLinearDamping(0.25)
        .setAngularDamping(0.55)
        .setCcdEnabled(true)
    );
    this.world.createCollider(
      this.RAPIER.ColliderDesc.ball(0.5).setFriction(1).setRestitution(0.15).setDensity(1.2),
      this.ball
    );
    this.ballMat = new THREE.MeshStandardMaterial({
      color: 0x101522, emissive: 0xffffff, emissiveIntensity: 1.1, roughness: 0.25, metalness: 0.55,
    });
    this.ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 48, 32), this.ballMat);
    const light = new THREE.PointLight(0xffffff, 7, 9);
    light.position.y = 0.4;
    this.ballMesh.add(light);
    this.scene.add(this.ballMesh);
    this.prevPos.set(s[0], s[1], s[2]);
  }

  private buildBeam() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
    this.beam = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x3dffa0, transparent: true, opacity: 0.6 }));
    this.beam.visible = false;
    this.beam.frustumCulled = false;
    this.scene.add(this.beam);
  }

  private bindInput(canvas: HTMLCanvasElement) {
    addEventListener("keydown", (e: KeyboardEvent) => {
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
      if (this.paused || this.finished) return;
      if (e.code === "KeyQ") this.dial = this.normAngle(this.dial - Math.PI / 36);
      if (e.code === "KeyE") this.dial = this.normAngle(this.dial + Math.PI / 36);
      if (e.code === "KeyF") this.interact();
      if (e.code === "KeyT") this.teleport();
      if (e.code === "KeyB") this.buildRepeater();
      if (e.code === "Space") this.tryJump();
      this.keys.add(e.code);
    });
    addEventListener("keyup", (e: KeyboardEvent) => this.keys.delete(e.code));
    canvas.addEventListener("pointerdown", () => (this.dragging = true));
    addEventListener("pointerup", () => (this.dragging = false));
    addEventListener("pointermove", (e: PointerEvent) => {
      if (!this.dragging) return;
      this.yaw -= e.movementX * 0.0052;
      this.pitch = Math.min(1.3, Math.max(0.12, this.pitch + e.movementY * 0.004));
    });
    addEventListener("wheel", (e: WheelEvent) => {
      this.dist = Math.min(16, Math.max(5, this.dist + e.deltaY * 0.005));
    });
  }

  private normAngle(a: number) {
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a < -Math.PI) a += 2 * Math.PI;
    return a;
  }

  // ---------------- physics + controls ----------------

  private grounded(): boolean {
    const p = this.ball.translation();
    const ray = new this.RAPIER.Ray({ x: p.x, y: p.y, z: p.z }, { x: 0, y: -1, z: 0 });
    return this.world.castRay(ray, 0.65, true, undefined, undefined, undefined, this.ball) !== null;
  }

  private tryJump() {
    if (!this.grounded()) return;
    const m = this.ball.mass();
    this.ball.applyImpulse({ x: 0, y: m * 5.8, z: 0 }, true);
    this.sfx.jump();
  }

  private applyControls(dt: number) {
    let ix = 0, iz = 0;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) iz += 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) iz -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) ix += 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) ix -= 1;
    if (!ix && !iz) return;
    const fwd: Q.Vec3 = [Math.sin(this.yaw), 0, Math.cos(this.yaw)];
    const right: Q.Vec3 = [-fwd[2], 0, fwd[0]];
    let dir: Q.Vec3 = [fwd[0] * iz + right[0] * -ix, 0, fwd[2] * iz + right[2] * -ix];
    const l = Math.hypot(dir[0], dir[2]) || 1;
    dir = [dir[0] / l, 0, dir[2] / l];
    const torque = cross(UP, dir);
    this.ball.applyTorqueImpulse({ x: torque[0] * 1.5 * dt, y: 0, z: torque[2] * 1.5 * dt }, true);
    this.ball.applyImpulse({ x: dir[0] * 0.14 * dt, y: 0, z: dir[2] * 0.14 * dt }, true);
    const v = this.ball.linvel();
    const hs = Math.hypot(v.x, v.z);
    if (hs > 10) {
      const k = 10 / hs;
      this.ball.setLinvel({ x: v.x * k, y: v.y, z: v.z * k }, true);
    }
  }

  // ---------------- quantum actions ----------------

  private nearest(): Interactable | null {
    const p = this.ball.translation();
    let best: Interactable | null = null;
    const consider = (it: Interactable) => { if (!best || it.d < best.d) best = it; };
    for (const c of this.island.crystals) {
      const d = Math.hypot(p.x - c.pos[0], p.z - c.pos[2]);
      if (d < 3.6) consider({ kind: "crystal", c, d });
    }
    for (const v of this.island.vaults) {
      if (v.opened) continue;
      const d = Math.hypot(p.x - v.pos[0], p.z - v.pos[2]);
      if (d < 4.2) consider({ kind: "vault", v, d });
    }
    const m = this.island.monument;
    const dm = Math.hypot(p.x - m.pos[0], p.z - m.pos[2]);
    if (dm < 4.6) consider({ kind: "monument", d: dm });
    return best;
  }

  private interact() {
    const near = this.nearest();
    if (!near) return;
    if (near.kind === "crystal") this.entangleAt(near.c);
    else if (near.kind === "vault") this.crackVault(near.v);
    else this.chshCertify();
  }

  private entangleAt(c: Crystal) {
    this.qstate = Q.entangle();
    this.origin = c;
    this.bellWarned = false;
    this.respawnPos = [c.pos[0], c.pos[1] + 1.6, c.pos[2]];
    this.sfx.entangle();
    this.hud.toast(`<b>|Φ+⟩ pair created</b> — twin half stored in the crystal. Every meter of travel decoheres it.`);
  }

  private crackVault(v: Vault) {
    if (this.qstate.mode !== "entangled") {
      this.sfx.fail();
      this.hud.toast(`<b>no entangled pair!</b> the vault sensor has nothing to correlate with — entangle at a crystal`, 3400);
      return;
    }
    const a = Q.axis(this.dial), b = Q.axis(v.theta);
    const pSucc = v.want === "same" ? Q.pSame(this.qstate, a, b) : Q.pDiff(this.qstate, a, b);
    const res = Q.measureBoth(this.qstate, a, b);
    this.stats.measurements += 2;
    const success = v.want === "same" ? res.same : !res.same;
    // measurement consumes the pair — exact physics
    this.qstate = { mode: "solo", r: Q.scale(a, res.mine) };
    this.origin = null;
    if (success) {
      v.opened = true;
      v.anim = 0.0001;
      v.collider.setEnabled(false);
      v.mat.emissive.set(0x3dffa0);
      this.stats.vaults++;
      this.stats.score += 500;
      this.stats.shards += 2;
      this.sfx.success();
      this.hud.toast(`outcomes <b>${v.want === "same" ? "matched" : "differed"}</b> (${(pSucc * 100).toFixed(1)}% chance) — vault cracks! +500, +2 shards`);
      if (this.stats.vaults === this.island.vaults.length) this.win();
    } else {
      this.sfx.fail();
      this.hud.toast(`outcomes didn't cooperate (${(pSucc * 100).toFixed(1)}% had you <b>${v.want}</b>) — pair spent, re-entangle and retry`, 3600);
    }
  }

  private chshCertify() {
    if (this.qstate.mode !== "entangled") {
      this.sfx.fail();
      this.hud.toast(`<b>no entangled pair!</b> the monument certifies Bell violation on your carried pair`, 3400);
      return;
    }
    const eta = this.qstate.eta;
    let wins = 0;
    const N = 40;
    for (let i = 0; i < N; i++) if (Q.chshRound(OPTIMAL_CHSH, eta).win) wins++;
    const rate = wins / N;
    this.stats.measurements += 2 * N;
    this.stats.chshBest = Math.max(this.stats.chshBest, rate);
    // the pair is consumed by the certification measurements
    this.qstate = Q.spawnState();
    this.origin = null;
    if (rate > 0.75) {
      const bonus = Math.round(1000 * rate);
      this.stats.chshBonus += bonus;
      this.sfx.win();
      this.hud.toast(`<b>BELL VIOLATION CERTIFIED</b> — ${wins}/${N} = ${(rate * 100).toFixed(1)}% beats the classical 75% bound! +${bonus}`, 4200);
    } else {
      this.sfx.fail();
      this.hud.toast(`${wins}/${N} = ${(rate * 100).toFixed(1)}% — below the classical 75% bound. η = ${eta.toFixed(2)} was ${eta < Q.BELL_THRESHOLD ? "too decohered (need η > 0.707)" : "unlucky — theory says " + (Q.chshWinProb(OPTIMAL_CHSH, eta) * 100).toFixed(1) + "%"}`, 4600);
    }
  }

  private teleport() {
    if (this.qstate.mode !== "entangled" || !this.origin) {
      this.sfx.fail();
      this.hud.toast(`teleportation needs <b>one ebit</b> — entangle at a crystal first`);
      return;
    }
    const o = this.origin;
    this.ball.setTranslation({ x: o.pos[0], y: o.pos[1] + 2.2, z: o.pos[2] }, true);
    this.ball.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.ball.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.prevPos.set(o.pos[0], o.pos[1] + 2.2, o.pos[2]);
    this.qstate = Q.spawnState();
    this.origin = null;
    this.stats.teleports++;
    this.sfx.measure();
    this.hud.toast(`<b>quantum teleportation</b> — 1 ebit + 2 classical bits consumed, you're home`);
  }

  private buildRepeater() {
    if (this.stats.shards < REPEATER_COST) {
      this.sfx.fail();
      this.hud.toast(`repeater crystal costs <b>${REPEATER_COST} shards</b> — you have ${this.stats.shards}`);
      return;
    }
    const p = this.ball.translation();
    const fwd: Q.Vec3 = [Math.sin(this.yaw), 0, Math.cos(this.yaw)];
    const x = p.x + fwd[0] * 2.4, z = p.z + fwd[2] * 2.4;
    if (this.island.height(x, z) < 0.8) {
      this.sfx.fail();
      this.hud.toast(`can't grow a crystal in the sea`);
      return;
    }
    this.stats.shards -= REPEATER_COST;
    this.island.addCrystal(x, z, true);
    this.sfx.entangle();
    this.hud.toast(`<b>repeater crystal grown</b> — a fresh entanglement source, wherever you need it`);
  }

  // ---------------- per-frame ----------------

  private checkTriggers(dt: number) {
    const p = this.ball.translation();

    // Werner decoherence from travel while entangled: η *= exp(-d/τ)
    if (this.qstate.mode === "entangled") {
      const d = Math.hypot(p.x - this.prevPos.x, p.y - this.prevPos.y, p.z - this.prevPos.z);
      if (d > 0.001) {
        Q.decohere(this.qstate, 1 - Math.exp(-d / DECO_LENGTH));
        if (!this.bellWarned && this.qstate.eta < Q.BELL_THRESHOLD) {
          this.bellWarned = true;
          this.sfx.deco();
          this.hud.toast(`η fell below <b>1/√2</b> — Bell violation is now impossible with this pair. Vaults get dicey.`, 3600);
        }
      }
    }

    // shards
    for (const s of this.island.shards) {
      if (s.taken) continue;
      if (Math.hypot(p.x - s.pos[0], p.y - s.pos[1], p.z - s.pos[2]) < 1.15) {
        s.taken = true;
        s.mesh.visible = false;
        this.stats.shards++;
        this.stats.score += 100;
        if (this.qstate.mode === "entangled") this.qstate.eta = Math.min(1, this.qstate.eta + 0.05);
        this.sfx.shard();
        this.hud.toast(`+100 shard${this.qstate.mode === "entangled" ? " · coherence η +0.05" : ""} · B — grow repeater (${REPEATER_COST} shards)`);
      }
    }

    // prompts + dial widget
    const near = this.nearest();
    if (!near) {
      this.hud.prompt(null);
      this.hud.setDial(null);
    } else if (near.kind === "crystal") {
      this.hud.prompt(`<b>F</b> — entangle with crystal (fresh |Φ+⟩ pair)`);
      this.hud.setDial(null);
    } else if (near.kind === "monument") {
      this.hud.prompt(`<b>F</b> — CHSH certification (consumes pair, needs η &gt; 0.707)`);
      this.hud.setDial(null);
    } else {
      const v = near.v;
      if (this.qstate.mode === "entangled") {
        const a = Q.axis(this.dial), b = Q.axis(v.theta);
        const pSucc = v.want === "same" ? Q.pSame(this.qstate, a, b) : Q.pDiff(this.qstate, a, b);
        this.hud.setDial({ angle: (this.dial * 180) / Math.PI, sensor: (v.theta * 180) / Math.PI, p: pSucc, want: v.want });
        this.hud.prompt(`<b>F</b> — joint measurement · vault wants <b>${v.want === "same" ? "MATCHING" : "DIFFERENT"}</b> outcomes`);
      } else {
        this.hud.setDial(null);
        this.hud.prompt(`vault locked — needs an <b>entangled pair</b>`);
      }
    }

    // fell in the sea
    if (p.y < -6) this.respawn();

    this.prevPos.set(p.x, p.y, p.z);
  }

  private respawn() {
    this.stats.falls++;
    this.ball.setTranslation({ x: this.respawnPos[0], y: this.respawnPos[1], z: this.respawnPos[2] }, true);
    this.ball.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.ball.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.prevPos.set(this.respawnPos[0], this.respawnPos[1], this.respawnPos[2]);
    this.sfx.fail();
    this.hud.toast(`fished out of the sea — the pair ${this.qstate.mode === "entangled" ? "survived, barely" : "was already gone"}`);
  }

  private win() {
    this.finished = true;
    this.paused = true;
    this.sfx.win();
    this.hud.showWin({
      time: this.playTime,
      score: this.stats.score + this.stats.chshBonus,
      teleports: this.stats.teleports,
      falls: this.stats.falls,
      measurements: this.stats.measurements,
      chshBest: this.stats.chshBest,
    });
  }

  // ---------------- visuals ----------------

  private updateVisuals(dt: number) {
    const m = this.ballMat;
    if (this.qstate.mode === "entangled") {
      const c = new THREE.Color().setHSL((this.simTime * 0.15) % 1, 0.85, 0.6);
      m.emissive.copy(c);
      m.emissiveIntensity = 1.3;
    } else {
      const r = this.qstate.r;
      const c = new THREE.Color(0.92, 0.95, 1);
      if (r[2] > 0.7) c.set(0x22d3ee);
      else if (r[2] < -0.7) c.set(0xff2bd6);
      m.emissive.copy(c);
      m.emissiveIntensity = 1;
    }

    // entanglement beam to the origin crystal, fading with η
    if (this.qstate.mode === "entangled" && this.origin) {
      const p = this.ball.translation();
      const gp = new THREE.Vector3();
      this.origin.gem.getWorldPosition(gp);
      const attr = this.beam.geometry.attributes.position as THREE.BufferAttribute;
      attr.setXYZ(0, p.x, p.y, p.z);
      attr.setXYZ(1, gp.x, gp.y, gp.z);
      attr.needsUpdate = true;
      const eta = this.qstate.eta;
      (this.beam.material as THREE.LineBasicMaterial).color.setHSL(0.38 * eta, 0.95, 0.55);
      (this.beam.material as THREE.LineBasicMaterial).opacity = 0.15 + 0.55 * eta;
      this.beam.visible = true;
    } else {
      this.beam.visible = false;
    }

    // camera
    const p = this.ball.translation();
    const horiz = this.dist * Math.cos(this.pitch);
    const target = new THREE.Vector3(
      p.x - Math.sin(this.yaw) * horiz,
      p.y + this.dist * Math.sin(this.pitch),
      p.z - Math.cos(this.yaw) * horiz
    );
    this.camera.position.lerp(target, 1 - Math.exp(-dt * 7));
    this.camera.lookAt(p.x, p.y + 0.6, p.z);
  }

  private updateHud(dt: number) {
    if (this.qstate.mode === "solo") {
      this.hud.setYou(Q.blochName(this.qstate.r), this.qstate.r);
      this.hud.setTwin(this.origin ? "stored" : "no pair", null);
      this.hud.setEta(null);
    } else {
      this.hud.setYou("mixed (maximally)", null);
      this.hud.setTwin("entangled · mixed", null);
      this.hud.setEta(this.qstate.eta);
    }
    this.hud.update(dt, {
      score: this.stats.score + this.stats.chshBonus,
      time: this.playTime,
      shards: this.stats.shards,
      vaults: this.stats.vaults,
      totalVaults: this.island.vaults.length,
      teleports: this.stats.teleports,
    });
  }

  // ---------------- main loop ----------------

  start() {
    let last = performance.now();
    const step = 1 / 60;
    const loop = (now: number) => {
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      if (!this.paused && !this.finished) {
        this.playTime += dt;
        this.acc += dt;
        while (this.acc >= step) {
          this.island.update(this.simTime);
          this.applyControls(step);
          this.world.timestep = step;
          this.world.step();
          this.simTime += step;
          this.acc -= step;
        }
        this.checkTriggers(dt);
      }

      const bp = this.ball.translation();
      const br = this.ball.rotation();
      this.ballMesh.position.set(bp.x, bp.y, bp.z);
      this.ballMesh.quaternion.set(br.x, br.y, br.z, br.w);

      this.updateVisuals(dt);
      this.updateHud(dt);
      this.onRender();
    };
    requestAnimationFrame(loop);
  }

  setPaused(p: boolean) { this.paused = p; }
  public onRender: () => void = () => {};
}
