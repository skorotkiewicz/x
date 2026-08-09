import { test, expect } from "bun:test";
import {
  axis, matVec, dot, GATES, spawnState, entangle, applyGate, measureSelf, measureBoth,
  correlE, pSame, decohere, chshRound, classicalChshRound, chshWinProb, BELL_THRESHOLD,
  type QState,
} from "./quantum";

/** Deterministic seeded RNG (mulberry32) so statistical tests are reproducible. */
function rng32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

test("Born rule: |0> measured along Z is deterministic", () => {
  const rng = rng32(1);
  const s = spawnState();
  s.mode === "solo" && (s.r = [0, 0, 1]);
  for (let i = 0; i < 1000; i++) expect(measureSelf(s, axis(0), rng)).toBe(1);
});

test("Born rule: |+> measured along Z is 50/50", () => {
  const rng = rng32(2);
  let plus = 0;
  const N = 20000;
  for (let i = 0; i < N; i++) {
    const s = spawnState(); // fresh |+> each time
    if (measureSelf(s, axis(0), rng) === 1) plus++;
  }
  expect(near(plus / N, 0.5, 0.02)).toBe(true);
});

test("Born rule: P(+) = cos^2(theta/2), theta = 60 deg -> 0.75", () => {
  const rng = rng32(3);
  let plus = 0;
  const N = 20000;
  for (let i = 0; i < N; i++) {
    const s: QState = { mode: "solo", r: [0, 0, 1] };
    if (measureSelf(s, axis(Math.PI / 3), rng) === 1) plus++;
  }
  expect(near(plus / N, 0.75, 0.02)).toBe(true);
});

test("gate pads are the real unitaries: H|0>=|+>, H|+>=|0>, X|0>=|1>, Z|+>=|->", () => {
  expect(dot(matVec(GATES.H, [0, 0, 1]), [1, 0, 0])).toBeGreaterThan(0.999);
  expect(dot(matVec(GATES.H, [1, 0, 0]), [0, 0, 1])).toBeGreaterThan(0.999);
  expect(dot(matVec(GATES.X, [0, 0, 1]), [0, 0, -1])).toBeGreaterThan(0.999);
  expect(dot(matVec(GATES.Z, [1, 0, 0]), [-1, 0, 0])).toBeGreaterThan(0.999);
});

test("no-signaling: entangled marginal is 50/50 in every basis", () => {
  const rng = rng32(4);
  for (const theta of [0, Math.PI / 3, Math.PI / 2]) {
    let plus = 0;
    const N = 20000;
    for (let i = 0; i < N; i++) {
      const s = entangle();
      if (measureBoth(s, axis(theta), axis(0.7), rng).mine === 1) plus++;
    }
    expect(near(plus / N, 0.5, 0.02)).toBe(true);
  }
});

test("Bell pair |Phi+>: same basis -> perfect correlation", () => {
  const rng = rng32(5);
  const s = entangle();
  for (let i = 0; i < 5000; i++) {
    expect(measureBoth(s, axis(0.4), axis(0.4), rng).same).toBe(true);
  }
});

test("Bell pair: axes 180 deg apart -> perfect anti-correlation", () => {
  const rng = rng32(6);
  const s = entangle();
  for (let i = 0; i < 5000; i++) {
    expect(measureBoth(s, axis(0.3), axis(0.3 + Math.PI), rng).same).toBe(false);
  }
});

test("Malus law: P(same) = cos^2(dtheta/2) at 90 deg -> 0.5, at 45 deg -> 0.8536", () => {
  const rng = rng32(7);
  const run = (d: number) => {
    let same = 0;
    const N = 20000;
    const s = entangle();
    for (let i = 0; i < N; i++) if (measureBoth(s, axis(0), axis(d), rng).same) same++;
    return same / N;
  };
  expect(near(run(Math.PI / 2), 0.5, 0.02)).toBe(true);
  expect(near(run(Math.PI / 4), 0.8536, 0.02)).toBe(true);
});

test("Werner decoherence: eta -> 0 destroys correlations (E -> 0, P(same) -> 1/2)", () => {
  const s = entangle();
  decohere(s, 0.999999);
  expect(s.mode === "entangled" && s.eta).toBeLessThan(1e-5);
  expect(near(correlE(s, axis(0), axis(0)), 0, 1e-4)).toBe(true);
  expect(near(pSame(s, axis(0), axis(0)), 0.5, 1e-4)).toBe(true);
});

test("local gate on entangled pair: (X (x) I)|Phi+> = |Psi+> flips Z-basis correlation", () => {
  const s = entangle();
  expect(near(correlE(s, axis(0), axis(0)), 1, 1e-9)).toBe(true);
  applyGate(s, "X");
  expect(near(correlE(s, axis(0), axis(0)), -1, 1e-9)).toBe(true);
});

test("CHSH exact: optimal angles give P_win = 1/2 + sqrt(2)/4 ~ 0.8536 (Tsirelson)", () => {
  const optimal = [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4];
  expect(near(chshWinProb(optimal, 1), 0.5 + Math.SQRT2 / 4, 1e-12)).toBe(true);
});

test("CHSH exact: classical bound 0.75 is crossed iff eta > 1/sqrt(2)", () => {
  const optimal = [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4];
  expect(near(chshWinProb(optimal, BELL_THRESHOLD), 0.75, 1e-12)).toBe(true);
  expect(chshWinProb(optimal, BELL_THRESHOLD + 0.01)).toBeGreaterThan(0.75);
  expect(chshWinProb(optimal, BELL_THRESHOLD - 0.01)).toBeLessThan(0.75);
  expect(near(chshWinProb(optimal, 0), 0.5, 1e-12)).toBe(true); // full decoherence = coin flips
});

test("CHSH Monte Carlo: quantum strategy at eta=1 beats the classical 75% bound", () => {
  const rng = rng32(8);
  const optimal = [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4];
  let wins = 0;
  const N = 40000;
  for (let i = 0; i < N; i++) if (chshRound(optimal, 1, rng).win) wins++;
  const rate = wins / N;
  expect(rate).toBeGreaterThan(0.82);
  expect(rate).toBeLessThan(0.89);
});

test("CHSH Monte Carlo: eta = 0.65 (decohered) cannot beat the classical bound", () => {
  const rng = rng32(9);
  const optimal = [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4];
  let wins = 0;
  const N = 40000;
  for (let i = 0; i < N; i++) if (chshRound(optimal, 0.65, rng).win) wins++;
  expect(wins / N).toBeLessThan(0.75);
});

test("CHSH Monte Carlo: best classical strategy is capped at 75%", () => {
  const rng = rng32(10);
  let wins = 0;
  const N = 40000;
  for (let i = 0; i < N; i++) if (classicalChshRound(rng)) wins++;
  expect(near(wins / N, 0.75, 0.02)).toBe(true);
});
