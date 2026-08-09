/**
 * quantum.ts — exact quantum mechanics core for BELL RUN.
 *
 * Representation:
 *  - Single qubit: Bloch vector r (unit length for pure states). |0> = +z, |1> = -z, |+> = +x.
 *  - Entangled pair: two-qubit correlation matrix T, where E(a,b) = eta * a^T T b
 *    is the expectation of the product of spin outcomes along unit axes a and b.
 *    For |Phi+> = (|00>+|11>)/sqrt(2): T = diag(1,-1,1).
 *    eta in [0,1] is the Werner-state fidelity: decoherence scales T towards the
 *    maximally mixed state (T -> eta * T). This is exact, not a metaphor.
 *
 * All measurement axes are restricted to the X-Z plane of the Bloch sphere,
 * parameterized by one angle theta: axis(theta) = (sin theta, 0, cos theta).
 * In that plane E = eta * cos(theta_a - theta_b), so P(equal outcomes) =
 * (1 + E)/2 = cos^2(dtheta/2) at eta=1  —  the Malus law for spin-1/2.
 */

export type Vec3 = [number, number, number];
export type Mat3 = [Vec3, Vec3, Vec3];

export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);

/** Measurement basis axis in the X-Z plane. theta = 0 -> +Z, theta = pi/2 -> +X. */
export const axis = (theta: number): Vec3 => [Math.sin(theta), 0, Math.cos(theta)];

/** Rodrigues rotation matrix: rotate by `ang` radians about unit axis `ax`. */
export function rotMat(ax: Vec3, ang: number): Mat3 {
  const l = len(ax) || 1;
  const x = ax[0] / l, y = ax[1] / l, z = ax[2] / l;
  const c = Math.cos(ang), s = Math.sin(ang), C = 1 - c;
  return [
    [c + x * x * C, x * y * C - z * s, x * z * C + y * s],
    [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
    [z * x * C - y * s, z * y * C + x * s, c + z * z * C],
  ];
}

export const matVec = (M: Mat3, v: Vec3): Vec3 => [
  M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2],
  M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2],
  M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2],
];

export function matMul(A: Mat3, B: Mat3): Mat3 {
  const col = (j: number): Vec3 => [B[0][j]!, B[1][j]!, B[2][j]!];
  return [0, 1, 2].map(i => [0, 1, 2].map(j => dot(A[i]!, col(j))) as Vec3) as Mat3;
}

export const transpose = (M: Mat3): Mat3 => [
  [M[0][0], M[1][0], M[2][0]],
  [M[0][1], M[1][1], M[2][1]],
  [M[0][2], M[1][2], M[2][2]],
];

/**
 * Quantum gate pads: real SU(2) unitaries acting as pi-rotations on the Bloch sphere.
 * X = Pauli X (bit flip), Z = Pauli Z (phase flip), H = Hadamard.
 */
export const GATES = {
  X: rotMat([1, 0, 0], Math.PI),
  Z: rotMat([0, 0, 1], Math.PI),
  H: rotMat([Math.SQRT1_2, 0, Math.SQRT1_2], Math.PI),
} as const;
export type GateName = keyof typeof GATES;

/** Correlation matrix of the Bell state |Phi+> = (|00> + |11>)/sqrt(2). */
export const BELL_PHI_PLUS: Mat3 = [
  [1, 0, 0],
  [0, -1, 0],
  [0, 0, 1],
];

export type QState =
  | { mode: "solo"; r: Vec3 }
  | { mode: "entangled"; T: Mat3; eta: number };

/** You spawn in |+> = (|0>+|1>)/sqrt(2). */
export const spawnState = (): QState => ({ mode: "solo", r: [1, 0, 0] });

/** Fresh Bell pair from an entanglement source, fidelity eta = 1. */
export const entangle = (): QState & { mode: "entangled" } => ({
  mode: "entangled",
  T: BELL_PHI_PLUS.map(row => [...row]) as Mat3,
  eta: 1,
});

/**
 * Apply a unitary gate pad to YOUR qubit.
 * Solo: r -> R r. Entangled: T -> R T, i.e. the exact action of (U (x) I) on the pair.
 */
export function applyGate(s: QState, g: GateName): void {
  const R = GATES[g];
  if (s.mode === "solo") s.r = matVec(R, s.r);
  else s.T = matMul(R, s.T);
}

/**
 * Born rule: P(outcome +1) when measuring YOUR qubit along axis a.
 * In the entangled mode your reduced state is maximally mixed, so every basis
 * gives exactly 50/50. That is the no-signaling theorem, enforced by construction:
 * you can never steer your own outcomes, only choose the basis.
 */
export function pPlus(s: QState, a: Vec3): number {
  return s.mode === "solo" ? (1 + dot(s.r, a)) / 2 : 0.5;
}

/** Pair correlation E(a,b) = eta * a^T T b. */
export function correlE(s: QState, a: Vec3, b: Vec3): number {
  if (s.mode !== "entangled") return 0;
  return s.eta * dot(a, matVec(s.T, b));
}

/** Probability that both sides get the SAME outcome when measured along a and b. */
export const pSame = (s: QState, a: Vec3, b: Vec3): number => (1 + correlE(s, a, b)) / 2;
/** Probability that the two sides DIFFER. */
export const pDiff = (s: QState, a: Vec3, b: Vec3): number => (1 - correlE(s, a, b)) / 2;

export interface BothResult {
  mine: 1 | -1;
  twin: 1 | -1;
  same: boolean;
}

/**
 * Joint measurement: you along a, twin along b. Samples your (maximally mixed)
 * outcome first, then the twin's conditional outcome from its collapsed state
 * t = mine * eta * T^T a. Exact quantum statistics.
 */
export function measureBoth(s: QState & { mode: "entangled" }, a: Vec3, b: Vec3, rng: () => number = Math.random): BothResult {
  const mine: 1 | -1 = rng() < 0.5 ? 1 : -1;
  const twinBloch = scale(matVec(transpose(s.T), a), mine * s.eta);
  const pTwinPlus = (1 + dot(twinBloch, b)) / 2;
  const twin: 1 | -1 = rng() < pTwinPlus ? 1 : -1;
  return { mine, twin, same: mine === twin };
}

/** Measure only your own qubit (solo measurement gates). Collapses solo state to +/-a. */
export function measureSelf(s: QState, a: Vec3, rng: () => number = Math.random): 1 | -1 {
  const out: 1 | -1 = rng() < pPlus(s, a) ? 1 : -1;
  if (s.mode === "solo") s.r = scale(a, out);
  return out;
}

/** Decoherence: Werner mixing multiplies the correlation strength. eta -> eta * (1 - frac). */
export function decohere(s: QState, frac: number): void {
  if (s.mode === "entangled") s.eta = Math.min(1, Math.max(0, s.eta * (1 - frac)));
}

/** Minimum fidelity that can violate the classical CHSH bound: eta > 1/sqrt(2). */
export const BELL_THRESHOLD = Math.SQRT1_2;

/**
 * One round of the CHSH game on a fresh pair with fidelity eta.
 * Referee sends uniform bits x,y; you answer with outcome of measurement along
 * angles[x], twin along angles[2+y]. Win iff mine XOR twin = x AND y.
 * angles = [a0, a1, b0, b1] in radians. Output bit: +1 -> 0, -1 -> 1.
 */
export function chshRound(angles: number[], eta: number, rng: () => number = Math.random): { x: number; y: number; win: boolean } {
  const x = rng() < 0.5 ? 0 : 1;
  const y = rng() < 0.5 ? 0 : 1;
  const st = entangle();
  st.eta = eta;
  const r = measureBoth(st, axis(angles[x]!), axis(angles[2 + y]!), rng);
  const abit = r.mine === 1 ? 0 : 1;
  const bbit = r.twin === 1 ? 0 : 1;
  return { x, y, win: (abit ^ bbit) === (x & y) };
}

/** Optimal deterministic classical strategy (always output 0): wins unless x = y = 1. */
export function classicalChshRound(rng: () => number = Math.random): boolean {
  const x = rng() < 0.5 ? 0 : 1;
  const y = rng() < 0.5 ? 0 : 1;
  return (x & y) === 0;
}

/** Exact CHSH-game win probability for strategy `angles` at fidelity eta. */
export function chshWinProb(angles: number[], eta: number): number {
  let p = 0;
  for (let x = 0; x < 2; x++) {
    for (let y = 0; y < 2; y++) {
      const d = angles[x]! - angles[2 + y]!;
      const pw = x & y ? (1 - eta * Math.cos(d)) / 2 : (1 + eta * Math.cos(d)) / 2;
      p += pw / 4;
    }
  }
  return p;
}

/** Human-readable name for Bloch vectors near the six cardinal states. */
export function blochName(r: Vec3): string {
  const names: [Vec3, string][] = [
    [[0, 0, 1], "|0>"],
    [[0, 0, -1], "|1>"],
    [[1, 0, 0], "|+>"],
    [[-1, 0, 0], "|->"],
    [[0, 1, 0], "|+i>"],
    [[0, -1, 0], "|-i>"],
  ];
  for (const [v, n] of names) if (dot(r, v) > 0.99) return n;
  return "superposition";
}
