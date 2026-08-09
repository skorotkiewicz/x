import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { buildWorld } from "./world";
import { SandboxGame } from "./sbox";
import { SandboxHUD } from "./hud";
import { Sfx } from "../audio";

async function main() {
  await RAPIER.init();

  const params = new URLSearchParams(location.search);
  const seedParam = parseInt(params.get("seed") ?? "", 10);
  const seed = Number.isFinite(seedParam) ? seedParam : Math.floor(Math.random() * 1e9);

  const canvas = document.getElementById("game") as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05070f);
  scene.fog = new THREE.Fog(0x05070f, 60, 320);

  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 900);
  camera.position.set(0, 8, -12);

  scene.add(new THREE.HemisphereLight(0x8fb4ff, 0x0a0f1c, 0.9));
  const dir = new THREE.DirectionalLight(0xfff2dd, 1.2);
  dir.position.set(80, 140, 40);
  scene.add(dir);

  // starfield
  const N = 1200;
  const sp = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const r = 380 + Math.random() * 300;
    const th = Math.random() * Math.PI * 2;
    const ph = Math.acos(2 * Math.random() - 1);
    sp[i * 3] = r * Math.sin(ph) * Math.cos(th);
    sp[i * 3 + 1] = Math.abs(r * Math.cos(ph)) * 0.6 - 10;
    sp[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(sp, 3));
  scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xaac4ff, size: 1.1 })));

  const world = new RAPIER.World({ x: 0, y: -18, z: 0 });
  const island = buildWorld(RAPIER, world, scene, seed);

  const sfx = new Sfx();
  const hud = new SandboxHUD(document.body, seed);
  const game = new SandboxGame(RAPIER, world, scene, camera, island, hud, sfx, canvas);
  game.onRender = () => renderer.render(scene, camera);

  addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  const title = document.getElementById("title")!;
  title.querySelector(".seedNote")!.textContent = `island seed ${seed} — share ?seed=${seed} to replay this exact world`;
  title.addEventListener("click", () => {
    title.classList.add("hidden");
    game.setPaused(false);
  });
  game.setPaused(true);
  game.start();
}

main();
