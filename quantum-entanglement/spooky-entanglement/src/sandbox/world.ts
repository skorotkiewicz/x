/**
 * world.ts — procedural island generation for SPOOKY SANDBOX.
 *
 * One seeded height function drives BOTH the visible mesh and the Rapier
 * collider (trimesh built from the same vertices), so physics and visuals
 * can never disagree. Structures are rejection-sampled onto flat-ish land.
 */
import * as THREE from "three";
import { fbm, mulberry32 } from "./noise";

import type RAPIER from "@dimforge/rapier3d-compat";
type Rapier = typeof RAPIER;
type RapierWorld = InstanceType<Rapier["World"]>;
type RapierCollider = InstanceType<Rapier["Collider"]>;

export const WORLD_SIZE = 480;
export const SEA_Y = 0;
const GRID = 96; // terrain segments per side

export interface Crystal { pos: [number, number, number]; group: THREE.Group; gem: THREE.Mesh; built: boolean }
export interface Vault {
  pos: [number, number, number]; theta: number; want: "same" | "diff";
  group: THREE.Group; mat: THREE.MeshStandardMaterial; collider: RapierCollider;
  opened: boolean; anim: number;
}
export interface Shard { pos: [number, number, number]; mesh: THREE.Mesh; taken: boolean }

export interface WorldDesc {
  seed: number;
  spawn: [number, number, number];
  height: (x: number, z: number) => number;
  crystals: Crystal[];
  vaults: Vault[];
  shards: Shard[];
  monument: { pos: [number, number, number]; group: THREE.Group; rings: THREE.Object3D[] };
  addCrystal: (x: number, z: number, built: boolean) => Crystal;
  update: (t: number) => void;
}

/**
 * Island height field. Main island with radial falloff plus three seeded
 * satellite islets. Sea level is y = 0; beaches around y ~ 1, peaks ~ 12.
 */
export function makeHeightFn(seed: number): (x: number, z: number) => number {
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const sats = [0, 1, 2].map(() => {
    const ang = rng() * Math.PI * 2;
    const r = 150 + rng() * 55;
    return { x: Math.cos(ang) * r, z: Math.sin(ang) * r, rad: 26 + rng() * 16, h: 5 + rng() * 6 };
  });
  return (x, z) => {
    const d = Math.hypot(x, z);
    const mask = Math.max(0, 1 - (d / 215) ** 2);
    let y = (fbm(x * 0.014 + 7.3, z * 0.014 - 2.1, seed) - 0.42) * 33 * Math.pow(mask, 1.2) + 3.5 * mask;
    for (const s of sats) {
      const ds = Math.hypot(x - s.x, z - s.z);
      const m = Math.max(0, 1 - (ds / s.rad) ** 2);
      y += s.h * m * (0.55 + 0.45 * fbm(x * 0.05, z * 0.05, seed + 7));
    }
    return y - 4;
  };
}

export function findSpawn(height: (x: number, z: number) => number): [number, number, number] {
  for (let r = 0; r < 200; r += 4) {
    for (let a = 0; a < Math.PI * 2; a += 0.4) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const h = height(x, z);
      if (h > 2 && h < 7) return [x, h + 1.5, z];
    }
  }
  return [0, height(0, 0) + 1.5, 0];
}

export function buildWorld(RAPIER: Rapier, world: RapierWorld, scene: THREE.Scene, seed: number): WorldDesc {
  const rng = mulberry32(seed);
  const height = makeHeightFn(seed);

  // ---------------- terrain ----------------
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, GRID, GRID);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position!;
  const colors = new Float32Array(pos.count * 3);
  const cSand = new THREE.Color(0xc9b06a), cGrass = new THREE.Color(0x2e6b46);
  const cRock = new THREE.Color(0x5d6470), cSnow = new THREE.Color(0xdfe8f5);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = height(x, z);
    pos.setY(i, h);
    if (h < 1.2) tmp.copy(cSand);
    else if (h < 6.5) tmp.copy(cGrass).lerp(cRock, (h - 1.2) / 12);
    else if (h < 10) tmp.copy(cRock);
    else tmp.copy(cRock).lerp(cSnow, Math.min(1, (h - 10) / 4));
    tmp.offsetHSL(0, 0, (fbm(x * 0.11, z * 0.11, seed + 31) - 0.5) * 0.06);
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  scene.add(terrain);

  // physics: trimesh from the exact same triangles
  const indices = new Uint32Array(geo.index!.array);
  world.createCollider(RAPIER.ColliderDesc.trimesh(pos.array as Float32Array, indices).setFriction(1));

  // sea
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(2400, 2400),
    new THREE.MeshStandardMaterial({ color: 0x0d2f52, transparent: true, opacity: 0.72, roughness: 0.15, metalness: 0.7 })
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = SEA_Y;
  scene.add(sea);

  // ---------------- scatter helpers ----------------
  const placed: { x: number; z: number; r: number }[] = [];
  const slopeAt = (x: number, z: number) =>
    Math.max(Math.abs(height(x + 1.5, z) - height(x - 1.5, z)), Math.abs(height(x, z + 1.5) - height(x, z - 1.5))) / 3;
  function findSpot(minH: number, maxH: number, clearance: number): [number, number] | null {
    for (let tries = 0; tries < 400; tries++) {
      const x = (rng() - 0.5) * (WORLD_SIZE - 60);
      const z = (rng() - 0.5) * (WORLD_SIZE - 60);
      const h = height(x, z);
      if (h < minH || h > maxH || slopeAt(x, z) > 0.45) continue;
      if (placed.some(p => Math.hypot(p.x - x, p.z - z) < p.r + clearance)) continue;
      placed.push({ x, z, r: clearance });
      return [x, z];
    }
    return null;
  }

  const flat = (g: THREE.Object3D, x: number, z: number, dy = 0) => {
    g.position.set(x, height(x, z) + dy, z);
    scene.add(g);
  };

  // ---------------- Bell crystals (entanglement sources) ----------------
  const crystals: Crystal[] = [];
  const gemGeo = new THREE.OctahedronGeometry(0.85);
  const ringGeo = new THREE.TorusGeometry(1.5, 0.06, 10, 40);
  const pedGeo = new THREE.CylinderGeometry(0.9, 1.2, 0.7, 20);
  function addCrystal(x: number, z: number, built: boolean): Crystal {
    const y = height(x, z);
    const group = new THREE.Group();
    const ped = new THREE.Mesh(pedGeo, new THREE.MeshStandardMaterial({ color: 0x1a2440, roughness: 0.4, metalness: 0.6 }));
    ped.position.y = 0.35;
    const gem = new THREE.Mesh(gemGeo, new THREE.MeshStandardMaterial({
      color: 0x101522, emissive: 0xb48cff, emissiveIntensity: 1.8, roughness: 0.2, metalness: 0.4,
    }));
    gem.position.y = 1.9;
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshStandardMaterial({ emissive: 0xb48cff, emissiveIntensity: 1.2, color: 0x111111 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.9;
    ring.name = "ring";
    group.add(ped, gem, ring);
    const light = new THREE.PointLight(0xb48cff, 6, 10);
    light.position.y = 2;
    group.add(light);
    flat(group, x, z);
    world.createCollider(RAPIER.ColliderDesc.cylinder(0.5, 1.0).setTranslation(x, y + 0.5, z));
    const c: Crystal = { pos: [x, y, z], group, gem, built };
    crystals.push(c);
    return c;
  }
  for (let i = 0; i < 5; i++) {
    const s = findSpot(1.6, 9, 14);
    if (s) addCrystal(s[0], s[1], false);
  }

  // ---------------- correlation vaults ----------------
  const vaults: Vault[] = [];
  const vaultGeo = new THREE.BoxGeometry(2.4, 2.4, 2.4);
  const needleGeo = new THREE.BoxGeometry(0.18, 0.18, 1.5);
  for (let i = 0; i < 8; i++) {
    const s = findSpot(1.6, 9, 10);
    if (!s) continue;
    const [x, z] = s;
    const y = height(x, z);
    const theta = Math.round((rng() * 360 - 180) / 15) * 15 * (Math.PI / 180);
    const want: "same" | "diff" = rng() < 0.7 ? "same" : "diff";
    const mat = new THREE.MeshStandardMaterial({
      color: 0x141a2e, emissive: want === "same" ? 0x22d3ee : 0xff2bd6, emissiveIntensity: 0.9, roughness: 0.3, metalness: 0.6,
    });
    const group = new THREE.Group();
    const box = new THREE.Mesh(vaultGeo, mat);
    box.position.y = 1.2;
    const needle = new THREE.Mesh(needleGeo, new THREE.MeshStandardMaterial({ emissive: 0xffb020, emissiveIntensity: 2, color: 0x111111 }));
    needle.position.set(Math.sin(theta) * 0.75, 2.7, Math.cos(theta) * 0.75);
    needle.rotation.y = theta;
    group.add(box, needle);
    flat(group, x, z);
    const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(1.2, 1.2, 1.2).setTranslation(x, y + 1.2, z));
    vaults.push({ pos: [x, y, z], theta, want, group, mat, collider, opened: false, anim: 0 });
  }

  // ---------------- Bell monument (CHSH certification) ----------------
  const mSpot = findSpot(1.8, 7, 12) ?? [10, 10];
  const monument = (() => {
    const group = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(2.2, 2.8, 0.8, 24),
      new THREE.MeshStandardMaterial({ color: 0x1a2440, roughness: 0.4, metalness: 0.6 })
    );
    base.position.y = 0.4;
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.8, 1),
      new THREE.MeshStandardMaterial({ color: 0x101522, emissive: 0x3dffa0, emissiveIntensity: 1.6, roughness: 0.2 })
    );
    core.position.y = 3;
    const ringMat = new THREE.MeshStandardMaterial({ emissive: 0x3dffa0, emissiveIntensity: 1.1, color: 0x111111 });
    const r1 = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.07, 10, 48), ringMat);
    const r2 = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.07, 10, 48), ringMat);
    r1.position.y = 3; r2.position.y = 3;
    group.add(base, core, r1, r2);
    const light = new THREE.PointLight(0x3dffa0, 7, 14);
    light.position.y = 3;
    group.add(light);
    flat(group, mSpot[0], mSpot[1]);
    const y = height(mSpot[0], mSpot[1]);
    world.createCollider(RAPIER.ColliderDesc.cylinder(0.4, 2.4).setTranslation(mSpot[0], y + 0.4, mSpot[1]));
    return { pos: [mSpot[0], y, mSpot[1]] as [number, number, number], group, rings: [r1, r2] };
  })();

  // ---------------- shards ----------------
  const shards: Shard[] = [];
  const shardGeo = new THREE.TetrahedronGeometry(0.42);
  const shardMat = new THREE.MeshStandardMaterial({ color: 0x332a08, emissive: 0xffd76a, emissiveIntensity: 1.6, roughness: 0.2 });
  for (let i = 0; i < 14; i++) {
    const s = findSpot(1.2, 10, 4);
    if (!s) continue;
    const mesh = new THREE.Mesh(shardGeo, shardMat);
    const y = height(s[0], s[1]) + 1.3;
    mesh.position.set(s[0], y, s[1]);
    scene.add(mesh);
    shards.push({ pos: [s[0], y, s[1]], mesh, taken: false });
  }

  // ---------------- trees & rocks (instanced) ----------------
  const treeSpots: [number, number][] = [];
  for (let i = 0; i < 150; i++) {
    const s = findSpot(2.2, 9, 1.2);
    if (s) treeSpots.push(s);
  }
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.32, 1.6, 7);
  const folGeo = new THREE.ConeGeometry(1.5, 3.6, 8);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.9 }), treeSpots.length);
  const fols = new THREE.InstancedMesh(folGeo, new THREE.MeshStandardMaterial({ color: 0x1f5233, roughness: 0.85 }), treeSpots.length);
  const m4 = new THREE.Matrix4();
  treeSpots.forEach(([x, z], i) => {
    const y = height(x, z);
    const sc = 0.8 + rng() * 0.9;
    m4.makeScale(sc, sc, sc).setPosition(x, y + 0.8 * sc, z);
    trunks.setMatrixAt(i, m4);
    m4.makeScale(sc, sc, sc).setPosition(x, y + (1.6 + 1.6) * sc, z);
    fols.setMatrixAt(i, m4);
    world.createCollider(RAPIER.ColliderDesc.cylinder(1.0 * sc, 0.3 * sc).setTranslation(x, y + 1.0 * sc, z));
  });
  scene.add(trunks, fols);

  const rockSpots: [number, number][] = [];
  for (let i = 0; i < 40; i++) {
    const s = findSpot(0.8, 11, 1);
    if (s) rockSpots.push(s);
  }
  const rocks = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.9, 0),
    new THREE.MeshStandardMaterial({ color: 0x59606e, roughness: 0.95, flatShading: true }),
    rockSpots.length
  );
  rockSpots.forEach(([x, z], i) => {
    const y = height(x, z);
    const sc = 0.5 + rng() * 1.3;
    m4.makeRotationY(rng() * Math.PI).scale(new THREE.Vector3(sc, sc * 0.7, sc)).setPosition(x, y + 0.25 * sc, z);
    rocks.setMatrixAt(i, m4);
    world.createCollider(RAPIER.ColliderDesc.ball(0.75 * sc).setTranslation(x, y + 0.3 * sc, z));
  });
  scene.add(rocks);

  // ---------------- animation ----------------
  function update(t: number) {
    for (const c of crystals) {
      c.gem.rotation.y = t * 1.2;
      c.gem.position.y = 1.9 + Math.sin(t * 1.7 + c.pos[0]) * 0.12;
      const ring = c.group.children.find(o => o.name === "ring");
      if (ring) ring.rotation.z = t * 0.8;
    }
    for (const s of shards) {
      if (s.taken) continue;
      s.mesh.rotation.y = t * 2.2;
      s.mesh.position.y = s.pos[1] + Math.sin(t * 2 + s.pos[0]) * 0.15;
    }
    monument.rings[0]!.rotation.x = t * 0.7;
    monument.rings[0]!.rotation.y = t * 0.4;
    monument.rings[1]!.rotation.z = t * 0.9;
    for (const v of vaults) {
      if (v.opened && v.anim < 1) {
        v.anim = Math.min(1, v.anim + 0.03);
        v.group.position.y = height(v.pos[0], v.pos[2]) - v.anim * 2.6;
        v.mat.emissiveIntensity = 0.9 + v.anim * 2;
      }
    }
  }

  return { seed, spawn: findSpawn(height), height, crystals, vaults, shards, monument, addCrystal, update };
}
