import * as THREE from "three";
import type { Vec3 } from "./quantum";

import type RAPIER from "@dimforge/rapier3d-compat";
type Rapier = typeof RAPIER;
type RapierWorld = InstanceType<Rapier["World"]>;
type RapierCollider = InstanceType<Rapier["Collider"]>;
type RapierBody = InstanceType<Rapier["RigidBody"]>;

export interface MeasureGate { id: string; theta: number; x: number; z: number; halfW: number; label: string }
export interface DialGate { id: string; x: number; z: number; halfW: number; zone: [number, number]; sensorTheta: number; want: "same" | "diff"; target: "bridge" | "antiDoor"; needle: THREE.Object3D }
export interface Pad { kind: "X" | "H" | "Z"; x: number; z: number; mesh: THREE.Mesh }
export interface Station { x: number; z: number; ring: THREE.Object3D }
export interface DecoZone { min: Vec3; max: Vec3; rate: number }
export interface DoorC { id: string; requires: Vec3 | null; mesh: THREE.Mesh; collider: RapierCollider; baseY: number; opened: boolean; anim: number }
export interface Bridge { mesh: THREE.Object3D; collider: RapierCollider; active: boolean }
export interface Shard { pos: Vec3; mesh: THREE.Mesh; taken: boolean }
export interface Checkpoint { x: number; z: number; spawn: Vec3; mesh: THREE.Mesh; hit: boolean }
export interface Kinematic { body: RapierBody; mesh: THREE.Object3D }

export interface LevelDesc {
  spawn: Vec3;
  killY: number;
  gates: MeasureGate[];
  dialGates: DialGate[];
  pads: Pad[];
  stations: Station[];
  decoZones: DecoZone[];
  doors: DoorC[];
  bridge: Bridge;
  shards: Shard[];
  checkpoints: Checkpoint[];
  kinematics: Kinematic[];
  movers: { update(t: number): void }[];
  boosts: { x: number; z: number; dir: Vec3; power: number }[];
  terminal: { x: number; z: number; r: number };
  core: { pos: Vec3; r: number; group: THREE.Group };
  twinAnchor: Vec3;
  update: (t: number) => void;
}

const COL = {
  cyan: 0x22d3ee,
  magenta: 0xff2bd6,
  amber: 0xffb020,
  green: 0x3dffa0,
  violet: 0xb48cff,
  red: 0xff4d6d,
  ground: 0x141b2e,
};

export function buildLevel(RAPIER: Rapier, world: RapierWorld, scene: THREE.Scene): LevelDesc {
  const kinematics: Kinematic[] = [];
  const movers: { update(t: number): void }[] = [];

  const matGround = new THREE.MeshStandardMaterial({ color: COL.ground, roughness: 0.85, metalness: 0.15 });
  const matWall = new THREE.MeshStandardMaterial({ color: 0x1a2440, roughness: 0.7, metalness: 0.2 });
  const neon = (c: number, i = 1.6) =>
    new THREE.MeshStandardMaterial({ color: 0x0a0f1c, emissive: c, emissiveIntensity: i, roughness: 0.4 });

  function addBox(sx: number, sy: number, sz: number, x: number, y: number, z: number, mat: THREE.Material, opts: { edges?: boolean; edgeColor?: number } = {}) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    mesh.position.set(x, y, z);
    scene.add(mesh);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y, z));
    const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2).setFriction(1).setRestitution(0), body);
    if (opts.edges !== false) addEdges(sx, sz, x, y + sy / 2 + 0.015, z, opts.edgeColor ?? 0x0e7490);
    return { mesh, collider, body };
  }

  function addEdges(sx: number, sz: number, x: number, y: number, z: number, color: number) {
    const m = new THREE.MeshStandardMaterial({ color: 0x0a0f1c, emissive: color, emissiveIntensity: 1.2 });
    const t = 0.07, h = 0.04;
    for (const [w, d, ox, oz] of [[sx, t, 0, sz / 2], [sx, t, 0, -sz / 2], [t, sz, sx / 2, 0], [t, sz, -sx / 2, 0]] as const) {
      const e = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      e.position.set(x + ox, y, z + oz);
      scene.add(e);
    }
  }

  function textSprite(text: string, color = "#9db8ff", scale = 1): THREE.Sprite {
    const lines = text.split("\n");
    const font = "bold 40px system-ui";
    const c = document.createElement("canvas");
    let g = c.getContext("2d")!;
    g.font = font;
    const w = Math.max(...lines.map(l => g.measureText(l).width)) + 40;
    const h = lines.length * 50 + 24;
    c.width = w; c.height = h;
    g = c.getContext("2d")!;
    g.font = font;
    g.fillStyle = "rgba(4,8,18,0.62)";
    g.beginPath(); g.roundRect(0, 0, w, h, 14); g.fill();
    g.fillStyle = color;
    g.textAlign = "center"; g.textBaseline = "middle";
    lines.forEach((l, i) => g.fillText(l, w / 2, 30 + i * 50));
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sp.scale.set((w / h) * 0.62 * scale, 0.62 * scale, 1);
    return sp;
  }

  function sign(text: string, x: number, y: number, z: number, color = "#9db8ff", scale = 1) {
    const sp = textSprite(text, color, scale);
    sp.position.set(x, y, z);
    scene.add(sp);
    return sp;
  }

  function arch(x: number, z: number, halfW: number, color: number, label: string): THREE.Group {
    const g = new THREE.Group();
    const m = neon(color, 1.1);
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.9, 0.28), m);
      p.position.set(x + s * (halfW - 0.15), 1.45, z);
      g.add(p);
    }
    const top = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, 0.28, 0.28), m);
    top.position.set(x, 2.9, z);
    g.add(top);
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(halfW * 2 - 0.5, 2.7),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.1, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    plane.position.set(x, 1.45, z);
    g.add(plane);
    const lb = textSprite(label, "#" + color.toString(16).padStart(6, "0"), 0.8);
    lb.position.set(x, 3.6, z);
    g.add(lb);
    scene.add(g);
    return g;
  }

  function makeDoor(id: string, requires: Vec3 | null, x: number, z: number, w: number, h: number, color: number, label: string): DoorC {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, 0.35),
      new THREE.MeshStandardMaterial({ color: 0x0a0f1c, emissive: color, emissiveIntensity: 1.3, transparent: true, opacity: 0.92 })
    );
    mesh.position.set(x, h / 2, z);
    scene.add(mesh);
    const lb = textSprite(label, "#" + color.toString(16).padStart(6, "0"), 0.75);
    lb.position.set(x, h + 0.7, z);
    scene.add(lb);
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, h / 2, z));
    const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, 0.175), body);
    return { id, requires, mesh, collider, baseY: h / 2, opened: false, anim: 0 };
  }

  // ============================== SECTION A — solo qubit tutorial ==============================
  addBox(8, 1, 20, 0, -0.5, 6, matGround);                       // start platform, z in [-4,16]
  addBox(0.16, 0.5, 20, -3.95, 0.25, 6, matWall, { edges: false }); // guard rails
  addBox(0.16, 0.5, 20, 3.95, 0.25, 6, matWall, { edges: false });
  addBox(10, 1, 10, 0, -0.5, 21, matGround);                     // door lanes, z in [16,26]
  addBox(8, 1, 8, 0, -0.5, 30, matGround);                       // merge, z in [26,34]

  const gates: MeasureGate[] = [
    { id: "gz", theta: 0, x: 0, z: 8, halfW: 4, label: "Z-GATE θ=0°" },
    { id: "gx", theta: Math.PI / 2, x: 0, z: 32, halfW: 4, label: "X-GATE θ=90°" },
  ];
  arch(0, 8, 4, COL.cyan, "Z-GATE θ=0°\nfrom |+⟩ the outcome is 50/50 — Born rule");
  arch(0, 32, 4, COL.green, "X-GATE θ=90°\na |+⟩ state passes with certainty");

  // doors at z=24 with flanking walls
  const doors: DoorC[] = [
    makeDoor("cyan", [0, 0, 1], -2.2, 24, 3, 3, COL.cyan, "|0⟩ door"),
    makeDoor("magenta", [0, 0, -1], 2.2, 24, 3, 3, COL.magenta, "|1⟩ door"),
  ];
  addBox(1.4, 3, 0.35, 0, 1.5, 24, matWall, { edges: false });
  addBox(1.3, 3, 0.35, -4.35, 1.5, 24, matWall, { edges: false });
  addBox(1.3, 3, 0.35, 4.35, 1.5, 24, matWall, { edges: false });

  // unitary gate pads
  const pads: Pad[] = [];
  const padColors: Record<"X" | "H" | "Z", number> = { X: COL.amber, H: COL.green, Z: COL.violet };
  for (const [kind, x, z] of [["X", -2.2, 19], ["X", 2.2, 19], ["H", 0, 28.5]] as const) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.1, 40), neon(padColors[kind], 1.5));
    mesh.position.set(x, 0.06, z);
    scene.add(mesh);
    const lb = textSprite(`${kind} pad`, "#" + padColors[kind].toString(16).padStart(6, "0"), 0.6);
    lb.position.set(x, 1.1, z);
    scene.add(lb);
    pads.push({ kind, x, z, mesh });
  }

  sign("WASD — roll · SPACE — jump · drag mouse — orbit", 0, 2.6, 1);
  sign("doors open only for the matching definite state\nX pad flips |0⟩ ↔ |1⟩ (a real Pauli-X gate)", 0, 3.6, 20.5);
  sign("H pad: Hadamard gate — |0⟩ → |+⟩", 0, 2.4, 27.4, "#3dffa0");

  // ============================== SECTION B — entanglement ==============================
  addBox(10, 1, 10, 0, -0.5, 41, matGround);                     // station + dial, z in [36,46]
  // bridge pit z in [46,54]; bridge disabled until correlations match
  const bridgeMesh = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.5, 8.6), matGround.clone());
  bridgeMesh.position.set(0, -0.25, 50);
  bridgeMesh.visible = false;
  scene.add(bridgeMesh);
  const bridgeBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.25, 50));
  const bridgeCollider = world.createCollider(RAPIER.ColliderDesc.cuboid(1.3, 0.25, 4.3).setFriction(1), bridgeBody);
  bridgeCollider.setEnabled(false);
  const bridge: Bridge = { mesh: bridgeMesh, collider: bridgeCollider, active: false };

  // decoherence shortcut beam
  addBox(1.1, 0.5, 8.6, 5.5, -0.25, 50, matWall, { edgeColor: COL.red });
  const decoMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, 2.6, 7),
    new THREE.MeshBasicMaterial({ color: COL.red, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  decoMesh.position.set(5.5, 1.4, 50);
  scene.add(decoMesh);
  const decoZones: DecoZone[] = [{ min: [4.9, 0.2, 46.5], max: [6.1, 3, 53.5], rate: 0.28 }];

  addBox(12, 1, 10, 0, -0.5, 59, matGround);                    // landing C, z in [54,64]

  const stations: Station[] = [];
  for (const [x, z, label] of [[0, 38, "ENTANGLEMENT SOURCE\nBell pair |Φ+⟩ = (|00⟩+|11⟩)/√2"], [-3.5, 57, "re-entangle"]] as const) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.08, 12, 48), neon(COL.violet, 1.8));
    ring.position.set(x, 1.25, z);
    scene.add(ring);
    sign(label, x, 3, z, "#b48cff");
    stations.push({ x, z, ring });
  }

  const dialGates: DialGate[] = [];
  for (const [id, z, zone, want, target, label] of [
    ["dial1", 44, [40, 44.6], "same", "bridge", "DIAL GATE — bridge sensor θ=0°\nQ/E choose your basis · bridge materializes if outcomes MATCH"],
    ["dial2", 60, [57, 60.6], "diff", "antiDoor", "ANTI-LOCK — sensor θ=0°\noutcomes must DIFFER · dial 180° for certainty"],
  ] as const) {
    arch(0, z, 4, want === "same" ? COL.cyan : COL.magenta, label);
    const needle = new THREE.Group();
    const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.045, 10, 40), neon(0xffffff, 1.2));
    const arrow = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.62, 0.09), neon(COL.cyan, 2));
    arrow.position.y = 0.26;
    needle.add(ringMesh, arrow);
    needle.position.set(0, 4.6, z);
    scene.add(needle);
    dialGates.push({ id, x: 0, z, halfW: 4, zone: zone as [number, number], sensorTheta: 0, want: want as "same" | "diff", target: target as "bridge" | "antiDoor", needle });
  }

  sign("shortcut: decoherence field drains η!\n(below η=0.707 Bell violation is impossible)", 5.5, 3.2, 45.5, "#ff4d6d", 0.85);

  // anti-lock door
  doors.push(makeDoor("anti", null, 0, 62, 6, 3.5, COL.violet, "ANTI-LOCK"));
  addBox(3, 3.5, 0.35, -4.5, 1.75, 62, matWall, { edges: false });
  addBox(3, 3.5, 0.35, 4.5, 1.75, 62, matWall, { edges: false });

  // ============================== SECTION C — CHSH lab + finale ==============================
  addBox(8, 1, 8, 0, -0.5, 69, matGround);                       // platform D, z in [65,73]
  const spinnerBody = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicVelocityBased().setTranslation(0, 0.55, 70.5));
  const spinnerMesh = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.32, 0.32), neon(COL.red, 1.4));
  scene.add(spinnerMesh);
  world.createCollider(RAPIER.ColliderDesc.cuboid(3.2, 0.16, 0.16).setFriction(0.4), spinnerBody);
  spinnerBody.setAngvel({ x: 0, y: 2.3, z: 0 }, true);
  kinematics.push({ body: spinnerBody, mesh: spinnerMesh });

  const terminalBase = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1, 1.1), neon(0x2dd4bf, 0.9));
  terminalBase.position.set(-2.9, 0.5, 71.5);
  scene.add(terminalBase);
  sign("CHSH LAB — press F\nclassical bound 75% · quantum 85.36%", -2.9, 2.9, 71.5, "#2dd4bf", 0.9);

  // moving platforms across the pit z in [73,85]
  for (const [x, phase] of [[-1.6, 0], [1.6, Math.PI]] as const) {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, -0.25, 79.5));
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(3, 0.5, 3), matGround.clone());
    mesh.position.set(x, -0.25, 79.5);
    scene.add(mesh);
    addEdges(3, 3, x, 0.02, 79.5, COL.amber);
    const edgeGroup = scene.children.slice(-4) as THREE.Mesh[];
    world.createCollider(RAPIER.ColliderDesc.cuboid(1.5, 0.25, 1.5).setFriction(1), body);
    movers.push({
      update(t: number) {
        const z = 79.5 + 5 * Math.sin(t * 0.85 + phase);
        body.setNextKinematicTranslation({ x, y: -0.25, z });
        mesh.position.z = z;
        edgeGroup.forEach(e => (e.position.z = z));
      },
    });
    kinematics.push({ body, mesh });
  }
  sign("ride the platforms — mind the gap", 0, 2.8, 77, "#ffb020", 0.85);

  addBox(8, 1, 7, 0, -0.5, 88.5, matGround);                     // final platform, z in [85,92]

  // Bell Core
  const coreGroup = new THREE.Group();
  const coreMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1.05, 1), neon(0xffffff, 2.2));
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.05, 10, 60), neon(COL.cyan, 1.6));
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.05, 10, 60), neon(COL.magenta, 1.6));
  coreGroup.add(coreMesh, ring1, ring2);
  coreGroup.position.set(0, 1.7, 90.5);
  scene.add(coreGroup);
  const coreLight = new THREE.PointLight(0x9adfff, 30, 22);
  coreLight.position.set(0, 2.5, 90.5);
  scene.add(coreLight);
  sign("BELL CORE", 0, 4.4, 90.5, "#ffffff");
  movers.push({ update(t: number) { coreGroup.rotation.y = t * 0.8; ring1.rotation.x = t * 1.3; ring2.rotation.z = -t; } });

  // boost pad on platform D
  const boostMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.1, 40), neon(COL.amber, 1.8));
  boostMesh.position.set(0, 0.06, 66.2);
  scene.add(boostMesh);
  sign("BOOST", 0, 1.1, 66.2, "#ffb020", 0.6);

  // shards
  const shardGeo = new THREE.OctahedronGeometry(0.32);
  const shards: Shard[] = [];
  for (const p of [[-2.2, 0.8, 21], [2.2, 0.8, 21], [0, 0.8, 30.5], [5.5, 0.9, 48], [5.5, 0.9, 50], [5.5, 0.9, 52], [0, 1.3, 50], [-1.6, 1.3, 79.5], [2.9, 0.8, 71.5], [0, 0.8, 87.5]] as const) {
    const mesh = new THREE.Mesh(shardGeo, neon(COL.amber, 2));
    mesh.position.set(p[0], p[1], p[2]);
    scene.add(mesh);
    shards.push({ pos: [p[0], p[1], p[2]], mesh, taken: false });
  }

  // checkpoints
  const checkpoints: Checkpoint[] = [];
  for (const [x, z] of [[0, 33], [0, 56], [0, 86]] as const) {
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.06, 10, 40), neon(COL.green, 1.2));
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(x, 0.12, z);
    scene.add(mesh);
    checkpoints.push({ x, z, spawn: [x, 1.2, z], mesh, hit: false });
  }

  return {
    spawn: [0, 1.2, -1],
    killY: -8,
    gates,
    dialGates,
    pads,
    stations,
    decoZones,
    doors,
    bridge,
    shards,
    checkpoints,
    kinematics,
    movers,
    boosts: [{ x: 0, z: 66.2, dir: [0, 0, 1], power: 6.5 }],
    terminal: { x: -2.9, z: 71.5, r: 2.6 },
    core: { pos: [0, 1.7, 90.5], r: 3, group: coreGroup },
    twinAnchor: [3.8, 1.8, 44.5],
    update: (t: number) => movers.forEach(m => m.update(t)),
  };
}
