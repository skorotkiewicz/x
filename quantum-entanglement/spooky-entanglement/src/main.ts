import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { buildLevel } from "./level";
import { Game } from "./game";
import { HUD } from "./hud";
import { Sfx } from "./audio";

async function main() {
  await RAPIER.init();

  const canvas = document.getElementById("game") as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05070f);
  scene.fog = new THREE.Fog(0x05070f, 26, 95);

  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 400);
  camera.position.set(0, 5, -9);

  scene.add(new THREE.HemisphereLight(0x8fb4ff, 0x0a0f1c, 0.85));
  const dir = new THREE.DirectionalLight(0xffffff, 1.3);
  dir.position.set(6, 14, 4);
  scene.add(dir);

  // starfield
  const N = 900;
  const pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const r = 130 + Math.random() * 140;
    const th = Math.random() * Math.PI * 2;
    const ph = Math.acos(2 * Math.random() - 1);
    pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
    pos[i * 3 + 1] = Math.abs(r * Math.cos(ph)) * 0.55 - 12;
    pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xaac4ff, size: 0.8 })));

  const world = new RAPIER.World({ x: 0, y: -18, z: 0 });
  const level = buildLevel(RAPIER, world, scene);

  const sfx = new Sfx();
  let game: Game;
  const hud = new HUD(document.body, {
    onPause: p => game?.setPaused(p),
    onBonus: (s, r) => game?.onChshBonus(s, r),
  });
  game = new Game(RAPIER, world, scene, camera, level, hud, sfx, canvas);
  game.onRender = () => renderer.render(scene, camera);

  addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  const title = document.getElementById("title")!;
  title.addEventListener("click", () => {
    title.classList.add("hidden");
    game.setPaused(false);
  });
  game.setPaused(true); // wait for the start click
  game.start();
}

main();
