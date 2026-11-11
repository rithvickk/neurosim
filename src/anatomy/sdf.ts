import type { Vec3 } from '../core/math';

/** Signed distance helpers (mm). Negative inside. */
export type SDF = (x: number, y: number, z: number) => number;

/** Fast, good-quality ellipsoid distance approximation (Quilez). */
export function ellipsoid(c: Vec3, r: Vec3): SDF {
  return (x, y, z) => {
    const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2];
    const k0 = Math.hypot(px, py, pz);
    const k1 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
    return k1 === 0 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
  };
}

/** Vertical capsule / rounded cylinder from z0 to z1. */
export function cylinderZ(cx: number, cy: number, radius: number, z0: number, z1: number): SDF {
  return (x, y, z) => {
    const dr = Math.hypot(x - cx, y - cy) - radius;
    const dz = Math.max(z0 - z, z - z1);
    return Math.min(Math.max(dr, dz), 0) + Math.hypot(Math.max(dr, 0), Math.max(dz, 0));
  };
}

/** Polynomial smooth minimum: blends shapes with a fillet of size k. */
export function smoothUnion(k: number, ...fs: SDF[]): SDF {
  return (x, y, z) => {
    let d = fs[0](x, y, z);
    for (let i = 1; i < fs.length; i++) {
      const b = fs[i](x, y, z);
      const h = Math.max(k - Math.abs(d - b), 0) / k;
      d = Math.min(d, b) - h * h * k * 0.25;
    }
    return d;
  };
}

export function smoothSubtract(k: number, a: SDF, b: SDF): SDF {
  return (x, y, z) => {
    const da = a(x, y, z), db = -b(x, y, z);
    const h = Math.max(k - Math.abs(da - db), 0) / k;
    return Math.max(da, db) + h * h * k * 0.25;
  };
}
