import type * as THREE from 'three';
import type { Vec3 } from '../core/math';

/**
 * Point-in-mesh by first hit: from inside a closed, outward-wound surface, the
 * first surface a ray meets faces away from the point (its back face). Unlike
 * ray parity this stays correct when anatomical meshes are made of overlapping
 * pieces (hemispheres, gyri), and a majority vote over several rays tolerates
 * small holes.
 *
 * Rays are traced through a uniform grid of triangle buckets, so a test costs
 * a few hundred triangle checks instead of the whole mesh (the scorer tests
 * every millimetre of the catheter shaft against every structure).
 *
 * Meshes must already be in world (RAS mm) coordinates.
 */
const DIRS: Vec3[] = [
  [0.577, 0.578, 0.577], [-0.707, 0.1, 0.7], [0.2, -0.9, -0.38], [0.9, -0.3, 0.31],
  [-0.4, -0.5, -0.77], [-0.85, 0.45, -0.27], [0.05, 0.2, -0.98],
].map(([x, y, z]) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l] as Vec3; });

/** A mesh prepared for inside tests. */
export interface Probe {
  /** Triangle vertices, 9 floats per triangle. */
  tri: Float32Array;
  min: Vec3;
  max: Vec3;
  cell: number;
  dims: [number, number, number];
  /** cells[i] = triangle indices in grid cell i. */
  cells: Int32Array[];
}

export function makeProbe(geometry: THREE.BufferGeometry): Probe {
  const pos = geometry.attributes.position;
  const idx = geometry.index;
  const nTri = Math.floor((idx ? idx.count : pos.count) / 3);
  const tri = new Float32Array(nTri * 9);
  for (let t = 0; t < nTri; t++) for (let k = 0; k < 3; k++) {
    const v = idx ? idx.getX(t * 3 + k) : t * 3 + k;
    tri[t * 9 + k * 3] = pos.getX(v); tri[t * 9 + k * 3 + 1] = pos.getY(v); tri[t * 9 + k * 3 + 2] = pos.getZ(v);
  }
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < tri.length; i += 3) for (let a = 0; a < 3; a++) {
    min[a] = Math.min(min[a], tri[i + a]); max[a] = Math.max(max[a], tri[i + a]);
  }
  const ext = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 1e-3);
  const cell = Math.max(ext / Math.max(4, Math.round(Math.cbrt(nTri) * 1.5)), 0.5);
  const dims = [0, 1, 2].map((a) => Math.max(1, Math.ceil((max[a] - min[a]) / cell) + 1)) as [number, number, number];
  const buckets: number[][] = Array.from({ length: dims[0] * dims[1] * dims[2] }, () => []);
  const ci = (v: number, a: number) => Math.min(dims[a] - 1, Math.max(0, Math.floor((v - min[a]) / cell)));
  for (let t = 0; t < nTri; t++) {
    const o = t * 9;
    const lo = [0, 1, 2].map((a) => ci(Math.min(tri[o + a], tri[o + 3 + a], tri[o + 6 + a]), a));
    const hi = [0, 1, 2].map((a) => ci(Math.max(tri[o + a], tri[o + 3 + a], tri[o + 6 + a]), a));
    for (let z = lo[2]; z <= hi[2]; z++) for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) {
      buckets[(z * dims[1] + y) * dims[0] + x].push(t);
    }
  }
  return { tri, min: [min[0], min[1], min[2]], max: [max[0], max[1], max[2]], cell, dims, cells: buckets.map((b) => Int32Array.from(b)) };
}

/** Möller–Trumbore. Returns the ray distance, or -1. `side.v` gets dot(face normal, dir). */
function hitTri(p: Probe, t: number, o: Vec3, d: Vec3, side: { v: number }): number {
  const a = p.tri, i = t * 9;
  const e1x = a[i + 3] - a[i], e1y = a[i + 4] - a[i + 1], e1z = a[i + 5] - a[i + 2];
  const e2x = a[i + 6] - a[i], e2y = a[i + 7] - a[i + 1], e2z = a[i + 8] - a[i + 2];
  const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det;
  const sx = o[0] - a[i], sy = o[1] - a[i + 1], sz = o[2] - a[i + 2];
  const u = (sx * px + sy * py + sz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
  const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
  if (v < 0 || u + v > 1) return -1;
  const dist = (e2x * qx + e2y * qy + e2z * qz) * inv;
  if (dist <= 1e-6) return -1;
  // Face normal e1 × e2 (counter-clockwise winding = outward).
  side.v = (e1y * e2z - e1z * e2y) * d[0] + (e1z * e2x - e1x * e2z) * d[1] + (e1x * e2y - e1y * e2x) * d[2];
  return dist;
}

/** First surface hit along d from o (o inside the grid bounds): +1 back face, -1 front face, 0 none. */
function firstHit(p: Probe, o: Vec3, d: Vec3): number {
  const { dims, cell, min } = p;
  const c = [0, 1, 2].map((a) => Math.min(dims[a] - 1, Math.max(0, Math.floor((o[a] - min[a]) / cell))));
  const step = [0, 0, 0], tMax = [0, 0, 0], tDelta = [0, 0, 0];
  for (let a = 0; a < 3; a++) {
    if (d[a] > 0) { step[a] = 1; tMax[a] = (min[a] + (c[a] + 1) * cell - o[a]) / d[a]; tDelta[a] = cell / d[a]; }
    else if (d[a] < 0) { step[a] = -1; tMax[a] = (min[a] + c[a] * cell - o[a]) / d[a]; tDelta[a] = -cell / d[a]; }
    else { tMax[a] = Infinity; tDelta[a] = Infinity; }
  }
  const side = { v: 0 };
  let best = Infinity, bestSide = 0;
  for (;;) {
    const list = p.cells[(c[2] * dims[1] + c[1]) * dims[0] + c[0]];
    for (let k = 0; k < list.length; k++) {
      const t = hitTri(p, list[k], o, d, side);
      if (t > 0 && t < best) { best = t; bestSide = side.v; }
    }
    const a = tMax[0] < tMax[1] ? (tMax[0] < tMax[2] ? 0 : 2) : (tMax[1] < tMax[2] ? 1 : 2);
    if (best <= tMax[a]) break; // later cells cannot hold a closer hit
    c[a] += step[a];
    if (c[a] < 0 || c[a] >= dims[a]) break;
    tMax[a] += tDelta[a];
  }
  return best === Infinity ? 0 : bestSide > 0 ? 1 : -1;
}

/**
 * `enclosed`: also count points the mesh surrounds on (almost) every side, such
 * as the CSF in a deep sulcus between cortex and white matter. Use it for brain
 * tissue, never for the ventricles.
 */
export function isInside(probe: Probe, p: Vec3, enclosed = false): boolean {
  const { min, max } = probe;
  if (p[0] < min[0] || p[1] < min[1] || p[2] < min[2] || p[0] > max[0] || p[1] > max[1] || p[2] > max[2]) return false;
  let votes = 0, hits = 0;
  for (const d of DIRS) {
    const h = firstHit(probe, p, d);
    votes += h === 0 ? -1 : h;
    if (h !== 0) hits++;
  }
  return votes > 0 || (enclosed && hits >= DIRS.length - 1);
}

export interface LabeledMesh {
  label: number;
  probe: Probe;
  /** See isInside. */
  enclosed?: boolean;
}

/**
 * Returns a label function for the scoring engine. Meshes are tested in the
 * order given, so list small structures (ventricles, nuclei) before the brain.
 */
export function meshLabeler(structures: LabeledMesh[]): (p: Vec3) => number {
  return (p) => {
    for (const s of structures) if (isInside(s.probe, p, s.enclosed)) return s.label;
    return 0;
  };
}
