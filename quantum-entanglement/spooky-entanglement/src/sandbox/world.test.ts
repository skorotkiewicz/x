import { test, expect } from "bun:test";
import { mulberry32, valueNoise, fbm } from "./noise";
import { makeHeightFn, findSpawn, WORLD_SIZE } from "./world";

test("mulberry32 is deterministic and in [0,1)", () => {
  const a = mulberry32(42), b = mulberry32(42), c = mulberry32(43);
  for (let i = 0; i < 1000; i++) {
    const va = a(), vb = b(), vc = c();
    expect(va).toBe(vb);
    expect(va).toBeGreaterThanOrEqual(0);
    expect(va).toBeLessThan(1);
    if (i === 0) expect(va).not.toBe(vc);
  }
});

test("fbm is deterministic, seed-sensitive, and bounded in [0,1]", () => {
  for (let i = 0; i < 500; i++) {
    const x = i * 0.37 - 90, z = i * 0.11 + 4;
    const v = fbm(x, z, 7);
    expect(v).toBe(fbm(x, z, 7));
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThanOrEqual(1);
  }
  expect(fbm(3.3, 8.8, 7)).not.toBe(fbm(3.3, 8.8, 8));
  expect(valueNoise(0.5, 0.5, 1)).toBeGreaterThanOrEqual(0);
});

test("height function is deterministic across instances", () => {
  const h1 = makeHeightFn(1234), h2 = makeHeightFn(1234), h3 = makeHeightFn(999);
  for (let i = 0; i < 200; i++) {
    const x = (i * 13.7) % WORLD_SIZE - WORLD_SIZE / 2;
    const z = (i * 7.3) % WORLD_SIZE - WORLD_SIZE / 2;
    expect(h1(x, z)).toBe(h2(x, z));
  }
  expect(h1(10, 10)).not.toBe(h3(10, 10));
});

test("every seed produces land, sea, and a walkable spawn", () => {
  for (const seed of [1, 2, 3, 42, 777, 123456, 987654321]) {
    const h = makeHeightFn(seed);
    let max = -Infinity, min = Infinity;
    for (let x = -240; x <= 240; x += 6) {
      for (let z = -240; z <= 240; z += 6) {
        const y = h(x, z);
        if (y > max) max = y;
        if (y < min) min = y;
      }
    }
    expect(max).toBeGreaterThan(4); // real hills above sea level
    expect(min).toBeLessThan(0); // sea exists
    const [sx, sy, sz] = findSpawn(h);
    expect(sy).toBeGreaterThan(3); // spawn stands above the waves
    expect(h(sx, sz)).toBeGreaterThan(1.5);
  }
});
