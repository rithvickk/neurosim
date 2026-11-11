import { type Mat4, type Vec3, invert4, transformPoint } from './math';

/**
 * A 3D scalar image (MRI intensities or a label mask) plus its voxel→world affine.
 * Data is stored x-fastest (NIfTI order): index = i + nx * (j + ny * k).
 * Everything outside the volume samples as 0.
 */
export interface Volume {
  dims: readonly [number, number, number];
  data: ArrayLike<number>;
  voxToWorld: Mat4;
  worldToVox: Mat4;
  /** Robust intensity range used as the default display window. */
  displayRange: { min: number; max: number };
}

export function createVolume(
  dims: readonly [number, number, number],
  data: ArrayLike<number>,
  voxToWorld: Mat4,
  opts: { computeRange?: boolean } = {},
): Volume {
  const expected = dims[0] * dims[1] * dims[2];
  if (data.length < expected) throw new Error(`Volume data too short: ${data.length} < ${expected}`);
  return {
    dims,
    data,
    voxToWorld,
    worldToVox: invert4(voxToWorld),
    displayRange: opts.computeRange === false ? { min: 0, max: 1 } : robustRange(data, expected),
  };
}

export function voxelAt(vol: Volume, i: number, j: number, k: number): number {
  const [nx, ny, nz] = vol.dims;
  if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return 0;
  return vol.data[i + nx * (j + ny * k)];
}

/** Nearest-neighbour sample at a world (mm) point. Use for label masks. */
export function sampleNearest(vol: Volume, p: Vec3): number {
  const v = transformPoint(vol.worldToVox, p);
  return voxelAt(vol, Math.round(v[0]), Math.round(v[1]), Math.round(v[2]));
}

/** Trilinear sample at a world (mm) point. Use for intensity images. */
export function sampleTrilinear(vol: Volume, p: Vec3): number {
  const [fx, fy, fz] = transformPoint(vol.worldToVox, p);
  const [nx, ny, nz] = vol.dims;
  if (fx < 0 || fy < 0 || fz < 0 || fx > nx - 1 || fy > ny - 1 || fz > nz - 1) return 0;
  const x0 = Math.min(Math.floor(fx), nx - 2 < 0 ? 0 : nx - 2);
  const y0 = Math.min(Math.floor(fy), ny - 2 < 0 ? 0 : ny - 2);
  const z0 = Math.min(Math.floor(fz), nz - 2 < 0 ? 0 : nz - 2);
  const dx = fx - x0, dy = fy - y0, dz = fz - z0;
  const d = vol.data;
  const sx = 1, sy = nx, sz = nx * ny;
  const base = x0 + nx * (y0 + ny * z0);
  const c000 = d[base], c100 = d[base + sx], c010 = d[base + sy], c110 = d[base + sx + sy];
  const c001 = d[base + sz], c101 = d[base + sx + sz], c011 = d[base + sy + sz], c111 = d[base + sx + sy + sz];
  const c00 = c000 + (c100 - c000) * dx, c10 = c010 + (c110 - c010) * dx;
  const c01 = c001 + (c101 - c001) * dx, c11 = c011 + (c111 - c011) * dx;
  const c0 = c00 + (c10 - c00) * dy, c1 = c01 + (c11 - c01) * dy;
  return c0 + (c1 - c0) * dz;
}

/** Axis-aligned world-space bounding box of the volume. */
export function worldBounds(vol: Volume): { min: Vec3; max: Vec3 } {
  const [nx, ny, nz] = vol.dims;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const i of [0, nx - 1]) for (const j of [0, ny - 1]) for (const k of [0, nz - 1]) {
    const w = transformPoint(vol.voxToWorld, [i, j, k]);
    for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], w[a]); max[a] = Math.max(max[a], w[a]); }
  }
  return { min: min as unknown as Vec3, max: max as unknown as Vec3 };
}

/**
 * Percentile window over non-zero voxels (MRI background is mostly 0 and would
 * otherwise wash out the window). Subsamples large volumes for speed.
 */
export function robustRange(data: ArrayLike<number>, n = data.length, lo = 0.005, hi = 0.995) {
  const stride = Math.max(1, Math.floor(n / 250_000));
  const vals: number[] = [];
  for (let i = 0; i < n; i += stride) { const v = data[i]; if (v !== 0 && Number.isFinite(v)) vals.push(v); }
  if (vals.length === 0) return { min: 0, max: 1 };
  vals.sort((a, b) => a - b);
  const min = vals[Math.floor(lo * (vals.length - 1))];
  const max = vals[Math.floor(hi * (vals.length - 1))];
  return { min, max: max > min ? max : min + 1 };
}

/**
 * Find where a vertical ray dropped from above the head first hits scalp.
 * Used to snap the entry point onto the skin surface at (x, y).
 */
export function findScalpSurface(vol: Volume, x: number, y: number, threshold: number, stepMm = 0.5): Vec3 | null {
  const b = worldBounds(vol);
  for (let z = b.max[2]; z >= b.min[2]; z -= stepMm) {
    if (sampleTrilinear(vol, [x, y, z]) >= threshold) return [x, y, z];
  }
  return null;
}

/**
 * Inward-pointing normal of the scalp surface at (x, y), estimated by
 * ray-casting a small cross of neighbouring surface points and fitting a plane.
 * This is what "perpendicular to the skull" means at the bedside.
 * Returns null near the edge of the head where the vertical ray-cast is unreliable.
 */
export function scalpNormalInward(vol: Volume, x: number, y: number, threshold: number, spanMm = 6): Vec3 | null {
  const px = findScalpSurface(vol, x + spanMm, y, threshold);
  const nx = findScalpSurface(vol, x - spanMm, y, threshold);
  const py = findScalpSurface(vol, x, y + spanMm, threshold);
  const ny = findScalpSurface(vol, x, y - spanMm, threshold);
  if (!px || !nx || !py || !ny) return null;
  const tx: Vec3 = [px[0] - nx[0], px[1] - nx[1], px[2] - nx[2]];
  const ty: Vec3 = [py[0] - ny[0], py[1] - ny[1], py[2] - ny[2]];
  // cross(tx, ty) points outward (+z at the vertex); flip it to point into the head.
  const c: Vec3 = [tx[1] * ty[2] - tx[2] * ty[1], tx[2] * ty[0] - tx[0] * ty[2], tx[0] * ty[1] - tx[1] * ty[0]];
  const len = Math.hypot(c[0], c[1], c[2]);
  if (len === 0) return null;
  const n: Vec3 = [-c[0] / len, -c[1] / len, -c[2] / len];
  return n[2] < -0.2 ? n : null;
}
