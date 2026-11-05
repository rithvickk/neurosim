/**
 * Small, dependency-free vector/matrix helpers.
 *
 * Coordinate convention used everywhere in NeuroSim: RAS+ world space in millimetres
 * (the NIfTI / scanner convention).
 *   +x = patient Right, +y = Anterior, +z = Superior
 */

export type Vec3 = readonly [number, number, number];

/** 4x4 affine, row-major, 16 numbers. */
export type Mat4 = readonly number[];

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const length = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const distance = (a: Vec3, b: Vec3) => length(sub(a, b));

export function normalize(a: Vec3): Vec3 {
  const l = length(a);
  if (l === 0) throw new Error('Cannot normalize a zero-length vector');
  return scale(a, 1 / l);
}

export function angleBetweenDeg(a: Vec3, b: Vec3): number {
  const c = clamp(dot(normalize(a), normalize(b)), -1, 1);
  return (Math.acos(c) * 180) / Math.PI;
}

/** Closest point to `p` on segment a→b. */
export function closestPointOnSegment(p: Vec3, a: Vec3, b: Vec3): Vec3 {
  const ab = sub(b, a);
  const denom = dot(ab, ab);
  if (denom === 0) return a;
  const t = clamp(dot(sub(p, a), ab) / denom, 0, 1);
  return add(a, scale(ab, t));
}

export function transformPoint(m: Mat4, p: Vec3): Vec3 {
  return [
    m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3],
    m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7],
    m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11],
  ];
}

export function fromRows(rows: readonly (readonly number[])[]): Mat4 {
  if (rows.length !== 4 || rows.some((r) => r.length !== 4)) throw new Error('Expected 4x4 matrix');
  return rows.flat();
}

/** General 4x4 inverse via Gauss-Jordan elimination with partial pivoting. */
export function invert4(m: Mat4): Mat4 {
  const a = Array.from({ length: 4 }, (_, r) => [
    m[r * 4], m[r * 4 + 1], m[r * 4 + 2], m[r * 4 + 3],
    r === 0 ? 1 : 0, r === 1 ? 1 : 0, r === 2 ? 1 : 0, r === 3 ? 1 : 0,
  ]);
  for (let col = 0; col < 4; col++) {
    let pivot = col;
    for (let r = col + 1; r < 4; r++) if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    if (Math.abs(a[pivot][col]) < 1e-12) throw new Error('Matrix is singular');
    [a[col], a[pivot]] = [a[pivot], a[col]];
    const pv = a[col][col];
    for (let c = 0; c < 8; c++) a[col][c] /= pv;
    for (let r = 0; r < 4; r++) {
      if (r === col) continue;
      const f = a[r][col];
      for (let c = 0; c < 8; c++) a[r][c] -= f * a[col][c];
    }
  }
  return a.flatMap((row) => row.slice(4));
}
