import * as THREE from "three";
import * as Q from "./quantum";
import type { LevelDesc } from "./level";
import type { HUD } from "./hud";
import type { Sfx } from "./audio";

import type RAPIER from "@dimforge/rapier3d-compat";
type Rapier = typeof RAPIER;
type RapierWorld = InstanceType<Rapier["World"]>;
type RapierBody = InstanceType<Rapier["RigidBody"]>;

type TwinView = { kind: "none" } | { kind: "mixed" } | { kind: "collapsed"; vec: Q.Vec3; out: 1 | -1 };

const UP: Q.Vec3 = [0, 1, 0];
const cross = (a: Q.Vec3, b: Q.Vec3): Q.Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export class Game {
  private ball!: RapierBody;
  private ballMesh!: THREE.Mesh;
  private ballMat!: THREE.MeshStandardMaterial;
  private keys = new Set<string>();
  private yaw = 0;
  private pitch = 0.42;
  private dist = 8;
  private dragging = false;
  private paused = false;
  private finished = false;
  private simTime = 0;
  private playTime = 0;
  private acc = 0;
  private prevPos = new THREE.Vector3();

  private qstate: Q.QState = Q.spawnState();
  private twin: TwinView = { kind: "none" };
  private twinGroup!: THREE.Group;
  private twinSphere!: THREE.Mesh;
  private twinArrow!: THREE.Group;
  private dial = 0; // radians, chosen measurement basis at dial gates
  private activeDial: string | null = null;

  private stats = { score: 0, shards: 0, falls: 0, measurements: 0, chshBonus: 0, chshBest: 0 };
  private respawnPos: Q.Vec3;
  private respawnState: string;
  private padCd = 0;
  private stationCd = 0;
  private boostCd = 0;
  private decoSfxCd = 0;
  private flash = 0;

  constructor(
    private RAPIER: Rapier,
    private world: RapierWorld,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    private level: LevelDesc,
    private hud: HUD,
    private sfx: Sfx,
    canvas: HTMLCanvasElement
  ) {
    this.respawnPos = [...level.spawn] as Q.Vec3;
    this.respawnState = JSON.stringify(this.qstate);
    this.buildBall();
    this.buildTwin();
    this.bindInput(canvas);
  }

  // ---------------- setup ----------------

  private buildBall() {
    const s = this.level.spawn;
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

  private buildTwin() {
    const a = this.level.twinAnchor;
    this.twinGroup = new THREE.Group();
    this.twinGroup.position.set(a[0], a[1], a[2]);
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.65, 0.5, 24),
      new THREE.MeshStandardMaterial({ color: 0x1a2440, emissive: 0xb48cff, emissiveIntensity: 0.35 })
    );
    pedestal.position.y = -1.1;
    this.twinSphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 32, 24),
      new THREE.MeshStandardMaterial({ color: 0x101522, emissive: 0xb48cff, emissiveIntensity: 1.6, transparent: true, opacity: 0.6 })
    );
    this.twinArrow = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.55, 8),
      new THREE.MeshStandardMaterial({ emissive: 0xffffff, emissiveIntensity: 2, color: 0x111111 }));
    shaft.position.y = 0.28;
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.26, 12),
      new THREE.MeshStandardMaterial({ emissive: 0xffffff, emissiveIntensity: 2, color: 0x111111 }));
    head.position.y = 0.66;
    this.twinArrow.add(shaft, head);
    this.twinGroup.add(pedestal, this.twinSphere, this.twinArrow);
    this.scene.add(this.twinGroup);
  }

  private bindInput(canvas: HTMLCanvasElement) {
    addEventListener("keydown", (e: KeyboardEvent) => {
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
      if (e.code === "KeyF") {
        if (this.hud.chshOpen) { this.hud.closeChsh(); return; }
        if (this.nearTerminal()) { this.sfx.click(); this.hud.openChsh(); return; }
      }
      if (e.code === "KeyQ") this.dial = this.normAngle(this.dial - Math.PI / 36);
      if (e.code === "KeyE") this.dial = this.normAngle(this.dial + Math.PI / 36);
      if (e.code === "Space" && !this.paused && !this.finished) this.tryJump();
      this.keys.add(e.code);
    });
    addEventListener("keyup", (e: KeyboardEvent) => this.keys.delete(e.code));
    canvas.addEventListener("pointerdown", () => (this.dragging = true));
    addEventListener("pointerup", () => (this.dragging = false));
    addEventListener("pointermove", (e: PointerEvent) => {
      if (!this.dragging) return;
      this.yaw -= e.movementX * 0.0052;
      this.pitch = Math.min(1.25, Math.max(0.12, this.pitch + e.movementY * 0.004));
    });
    addEventListener("wheel", (e: WheelEvent) => {
      this.dist = Math.min(13, Math.max(5, this.dist + e.deltaY * 0.005));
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
    this.ball.applyImpulse({ x: 0, y: m * 5.6, z: 0 }, true);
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
    let dir: Q.Vec3 = [
      fwd[0] * iz + right[0] * -ix,
      0,
      fwd[2] * iz + right[2] * -ix,
    ];
    const l = Math.hypot(dir[0], dir[2]) || 1;
    dir = [dir[0] / l, 0, dir[2] / l];
    const torque = cross(UP, dir);
    this.ball.applyTorqueImpulse({ x: torque[0] * 1.5 * dt, y: 0, z: torque[2] * 1.5 * dt }, true);
    this.ball.applyImpulse({ x: dir[0] * 0.14 * dt, y: 0, z: dir[2] * 0.14 * dt }, true);
    // arcade speed cap
    const v = this.ball.linvel();
    const hs = Math.hypot(v.x, v.z);
    if (hs > 9.5) {
      const k = 9.5 / hs;
      this.ball.setLinvel({ x: v.x * k, y: v.y, z: v.z * k }, true);
    }
  }

  // ---------------- quantum events ----------------

  private soloMeasure(theta: number) {
    const a = Q.axis(theta);
    if (this.qstate.mode === "entangled") {
      // Measuring your half alone destroys the pair: twin collapses to a conditional
      // mixed state t = outcome * eta * T^T a, you collapse to +/- a. Exact physics.
      const st = this.qstate;
      const out: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
      const twinVec = Q.scale(Q.matVec(Q.transpose(st.T), a), out * st.eta);
      this.twin = { kind: "collapsed", vec: twinVec, out };
      this.qstate = { mode: "solo", r: Q.scale(a, out) };
      this.stats.measurements++;
      this.flash = 1;
      this.sfx.measure();
      this.hud.toast(`you measured <b>alone</b> — the pair is spent! outcome ${out === 1 ? "+1" : "−1"}`);
      return;
    }
    const before = this.qstate.r;
    const p = Q.pPlus(this.qstate, a);
    const out = Q.measureSelf(this.qstate, a);
    this.stats.measurements++;
    this.flash = 1;
    this.sfx.measure();
    const pct = Math.round((out === 1 ? p : 1 - p) * 100);
    const name = Q.blochName(this.qstate.mode === "solo" ? this.qstate.r : before);
    this.hud.toast(`collapsed to <b>${name}</b> — Born rule gave ${pct}%`);
  }

  private jointMeasure(gate: LevelDesc["dialGates"][number]) {
    if (this.qstate.mode !== "entangled") {
      this.sfx.fail();
      this.hud.toast(`<b>no entangled pair!</b> the sensor has nothing to correlate with — visit a source ring`, 3200);
      return;
    }
    const a = Q.axis(this.dial);
    const b = Q.axis(gate.sensorTheta);
    const res = Q.measureBoth(this.qstate, a, b);
    this.stats.measurements += 2;
    const success = gate.want === "same" ? res.same : !res.same;
    this.twin = { kind: "collapsed", vec: Q.scale(b, res.twin), out: res.twin };
    this.qstate = { mode: "solo", r: Q.scale(a, res.mine) };
    this.flash = 1;
    if (success) {
      this.sfx.success();
      if (gate.target === "bridge") {
        this.level.bridge.active = true;
        this.level.bridge.collider.setEnabled(true);
        this.level.bridge.mesh.visible = true;
        this.hud.toast(`outcomes <b>matched</b> — correlation bridge materializes!`);
      } else {
        this.openDoor(this.level.doors.find(d => d.id === "anti")!);
        this.hud.toast(`outcomes <b>differed</b> — anti-lock opens!`);
      }
    } else {
      this.sfx.fail();
      this.hud.toast(`outcomes didn't cooperate (bad luck or bad angle) — <b>re-entangle</b> and retry`, 3200);
    }
  }

  private openDoor(d: LevelDesc["doors"][number]) {
    if (d.opened) return;
    d.opened = true;
    d.anim = 0.0001;
    d.collider.setEnabled(false);
    this.sfx.success();
  }

  // ---------------- per-frame triggers ----------------

  private checkTriggers(dt: number) {
    const p = this.ball.translation();
    const pv = this.prevPos;

    // solo measurement gates
    for (const g of this.level.gates) {
      if (Math.abs(p.x - g.x) <= g.halfW && p.y < 4 && ((pv.z - g.z) * (p.z - g.z) < 0 || (pv.z < g.z && p.z >= g.z))) {
        this.soloMeasure(g.theta);
      }
    }

    // dial zones (HUD) + dial gates (joint measurement)
    this.activeDial = null;
    for (const g of this.level.dialGates) {
      g.needle.rotation.z = -this.dial;
      if (p.z >= g.zone[0] && p.z <= g.zone[1] && Math.abs(p.x - g.x) <= g.halfW + 1) {
        this.activeDial = g.id;
        let pSucc: number | null = null;
        if (this.qstate.mode === "entangled") {
          const a = Q.axis(this.dial), b = Q.axis(g.sensorTheta);
          pSucc = g.want === "same" ? Q.pSame(this.qstate, a, b) : Q.pDiff(this.qstate, a, b);
        }
        this.hud.setDial({ angle: (this.dial * 180) / Math.PI, sensor: (g.sensorTheta * 180) / Math.PI, p: pSucc, want: g.want });
      }
      if (Math.abs(p.x - g.x) <= g.halfW && p.y < 4 && pv.z < g.z && p.z >= g.z) {
        this.jointMeasure(g);
      }
    }
    if (!this.activeDial) this.hud.setDial(null);

    // unitary gate pads
    this.padCd -= dt;
    for (const pad of this.level.pads) {
      const d = Math.hypot(p.x - pad.x, p.z - pad.z);
      if (d < 1.05 && p.y < 2 && this.padCd <= 0) {
        this.padCd = 0.7;
        Q.applyGate(this.qstate, pad.kind as Q.GateName);
        this.flash = 1;
        this.sfx.pad();
        const label = this.qstate.mode === "solo" ? Q.blochName(this.qstate.r) : "your half of the pair";
        this.hud.toast(`${pad.kind} gate applied → <b>${label}</b>`);
      }
    }

    // entanglement stations
    this.stationCd -= dt;
    for (const st of this.level.stations) {
      (st.ring as THREE.Mesh).rotation.z = this.simTime * 1.4;
      if (Math.hypot(p.x - st.x, p.z - st.z) < 1.3 && p.y < 2.5 && this.stationCd <= 0) {
        this.stationCd = 1.2;
        this.qstate = Q.entangle();
        this.twin = { kind: "mixed" };
        this.sfx.entangle();
        this.hud.toast(`<b>|Φ+⟩ pair created</b> — your twin shimmers on its pedestal`);
      }
    }

    // decoherence zones
    let inDeco = false;
    for (const z of this.level.decoZones) {
      if (p.x > z.min[0] && p.x < z.max[0] && p.y > z.min[1] && p.y < z.max[1] && p.z > z.min[2] && p.z < z.max[2]) {
        inDeco = true;
        if (this.qstate.mode === "entangled") {
          Q.decohere(this.qstate, z.rate * dt);
          this.decoSfxCd -= dt;
          if (this.decoSfxCd <= 0) { this.decoSfxCd = 0.4; this.sfx.deco(); }
        }
      }
    }
    document.body.classList.toggle("deco", inDeco);

    // boost pads
    this.boostCd -= dt;
    for (const b of this.level.boosts) {
      if (Math.hypot(p.x - b.x, p.z - b.z) < 1 && p.y < 1.5 && this.boostCd <= 0) {
        this.boostCd = 0.8;
        const m = this.ball.mass();
        this.ball.applyImpulse({ x: b.dir[0] * m * b.power, y: m * 1.4, z: b.dir[2] * m * b.power }, true);
        this.sfx.boost();
      }
    }

    // shards
    for (const s of this.level.shards) {
      if (s.taken) continue;
      s.mesh.rotation.y += dt * 2.2;
      s.mesh.position.y = s.pos[1] + Math.sin(this.simTime * 2 + s.pos[2]) * 0.12;
      if (Math.hypot(p.x - s.pos[0], p.y - s.mesh.position.y, p.z - s.pos[2]) < 1.05) {
        s.taken = true;
        s.mesh.visible = false;
        this.stats.shards++;
        this.stats.score += 100;
        if (this.qstate.mode === "entangled") this.qstate.eta = Math.min(1, this.qstate.eta + 0.05);
        this.sfx.shard();
        this.hud.toast(`+100 shard${this.qstate.mode === "entangled" ? " · coherence η +0.05" : ""}`);
      }
    }

    // state doors (auto-open on matching definite state)
    for (const d of this.level.doors) {
      if (!d.opened && d.requires && this.qstate.mode === "solo" && Q.dot(this.qstate.r, d.requires) > 0.985) {
        this.openDoor(d);
        this.hud.toast(`state matched — door opens`);
      }
      if (d.opened && d.anim < 1) {
        d.anim = Math.min(1, d.anim + dt / 0.8);
        d.mesh.position.y = d.baseY + d.anim * 3.6;
      }
    }

    // checkpoints
    for (const c of this.level.checkpoints) {
      if (!c.hit && Math.abs(p.z - c.z) < 1.2 && Math.abs(p.x - c.x) < 3.5) {
        c.hit = true;
        (c.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 2.4;
        this.respawnPos = [...c.spawn] as Q.Vec3;
        this.respawnState = JSON.stringify(this.qstate);
        this.sfx.checkpoint();
        this.hud.toast(`checkpoint — quantum state snapshot saved`);
      }
    }

    // terminal prompt
    if (this.nearTerminal()) this.hud.prompt(`<b>F</b> — enter CHSH lab`);
    else if (this.hud.chshOpen) this.hud.prompt(null);
    else this.hud.prompt(null);

    // Bell Core
    const c = this.level.core;
    if (!this.finished && Math.hypot(p.x - c.pos[0], p.y - c.pos[1], p.z - c.pos[2]) < c.r) {
      this.win();
    }

    // fall
    if (p.y < this.level.killY) this.respawn();

    this.prevPos.set(p.x, p.y, p.z);
  }

  private nearTerminal() {
    const p = this.ball.translation();
    const t = this.level.terminal;
    return Math.hypot(p.x - t.x, p.z - t.z) < t.r;
  }

  private respawn() {
    this.stats.falls++;
    this.ball.setTranslation({ x: this.respawnPos[0], y: this.respawnPos[1], z: this.respawnPos[2] }, true);
    this.ball.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.ball.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.qstate = JSON.parse(this.respawnState);
    this.twin = this.qstate.mode === "entangled" ? { kind: "mixed" } : { kind: "none" };
    this.prevPos.set(this.respawnPos[0], this.respawnPos[1], this.respawnPos[2]);
    this.sfx.fail();
    this.hud.toast(`lost in the void — restored from checkpoint snapshot`);
  }

  private win() {
    this.finished = true;
    this.paused = true;
    const timeBonus = Math.max(0, Math.round(4000 - this.playTime * 15));
    const finalScore = Math.max(0, 1500 + this.stats.score + this.stats.chshBonus + timeBonus - this.stats.falls * 40);
    this.sfx.win();
    this.hud.showWin({
      time: this.playTime,
      shards: this.stats.shards,
      totalShards: this.level.shards.length,
      falls: this.stats.falls,
      measurements: this.stats.measurements,
      chshBest: this.stats.chshBest,
      score: finalScore,
    });
  }

  // ---------------- visuals ----------------

  private updateVisuals(dt: number) {
    // ball emissive color follows the quantum state
    this.flash = Math.max(0, this.flash - dt * 2.5);
    const m = this.ballMat;
    if (this.qstate.mode === "entangled") {
      // no definite state: slow hue cycle
      const c = new THREE.Color().setHSL((this.simTime * 0.15) % 1, 0.85, 0.6);
      m.emissive.copy(c);
      m.emissiveIntensity = 1.3;
    } else {
      const r = this.qstate.r;
      const c = new THREE.Color(0.92, 0.95, 1);
      if (r[2] > 0.7) c.set(0x22d3ee);
      else if (r[2] < -0.7) c.set(0xff2bd6);
      m.emissive.copy(c);
      m.emissiveIntensity = 1 + Math.abs(r[0]) * 0.35 * Math.sin(this.simTime * 7) * 0.5;
    }
    m.emissiveIntensity += this.flash * 2.2;

    // twin ghost
    const ts = this.twinSphere.material as THREE.MeshStandardMaterial;
    if (this.twin.kind === "none") {
      ts.opacity = 0.07;
      ts.emissive.set(0xb48cff);
      this.twinArrow.visible = false;
    } else if (this.twin.kind === "mixed") {
      ts.opacity = 0.45 + 0.25 * Math.sin(this.simTime * 6);
      ts.emissive.setHSL((this.simTime * 0.2) % 1, 0.9, 0.65);
      this.twinArrow.visible = false;
      this.twinSphere.scale.setScalar(1 + 0.06 * Math.sin(this.simTime * 9));
    } else {
      ts.opacity = 0.95;
      ts.emissive.set(this.twin.out === 1 ? 0x22d3ee : 0xff2bd6);
      this.twinArrow.visible = true;
      const v = this.twin.vec;
      const dir = new THREE.Vector3(v[0], v[1], v[2]);
      if (dir.lengthSq() > 1e-6) {
        dir.normalize();
        this.twinArrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      }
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
      this.hud.setEta(null);
    } else {
      this.hud.setYou("mixed (maximally)", null);
      this.hud.setEta(this.qstate.eta);
    }
    if (this.twin.kind === "none") this.hud.setTwin("no pair", null);
    else if (this.twin.kind === "mixed") this.hud.setTwin("entangled · mixed", null);
    else this.hud.setTwin(this.twin.out === 1 ? "+1 outcome" : "−1 outcome", this.twin.vec,
      this.qstate.mode === "entangled" ? this.qstate.eta : 1);
    this.hud.update(dt, {
      score: this.stats.score + this.stats.chshBonus,
      time: this.playTime,
      shards: this.stats.shards,
      totalShards: this.level.shards.length,
      measurements: this.stats.measurements,
    });
  }

  // ---------------- main loop ----------------

  start() {
    let last = performance.now();
    const step = 1 / 60;
    const loop = (now: number) => {
      requestAnimationFrame(loop);
      let dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      if (!this.paused && !this.finished) {
        this.playTime += dt;
        this.acc += dt;
        while (this.acc >= step) {
          this.level.update(this.simTime);
          this.applyControls(step);
          this.world.timestep = step;
          this.world.step();
          this.simTime += step;
          this.acc -= step;
        }
        this.checkTriggers(dt);
      }

      // sync physics bodies to meshes
      const bp = this.ball.translation();
      const br = this.ball.rotation();
      this.ballMesh.position.set(bp.x, bp.y, bp.z);
      this.ballMesh.quaternion.set(br.x, br.y, br.z, br.w);
      for (const k of this.level.kinematics) {
        const t = k.body.translation();
        const r = k.body.rotation();
        k.mesh.position.set(t.x, t.y, t.z);
        k.mesh.quaternion.set(r.x, r.y, r.z, r.w);
      }

      this.updateVisuals(dt);
      this.updateHud(dt);
      this.onRender();
    };
    requestAnimationFrame(loop);
  }

  setPaused(p: boolean) { this.paused = p; }

  public onRender: () => void = () => {};

  onChshBonus(score: number, rate: number) {
    this.stats.chshBonus += score;
    this.stats.chshBest = Math.max(this.stats.chshBest, rate);
    this.sfx.win();
    this.hud.toast(`<b>BELL VIOLATION</b> — no classical theory allows ${(rate * 100).toFixed(1)}%! +${score}`, 4000);
  }
}
