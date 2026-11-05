import type { CaseManifest, LoadedCase } from '../sim/caseTypes';
import type { Vec3 } from './math';
import { createVolume } from './volume';

/**
 * Procedural T1-like head phantom. This is a DEVELOPMENT STAND-IN ONLY so the
 * app runs before real imaging is imported. It is anatomically simplified and
 * must never be presented to students as real anatomy.
 *
 * Geometry is in RAS+ mm with the head centred at the origin.
 */

const SPACING = 1.5;
const FOV: Vec3 = [180, 222, 192];
const HEAD: Vec3 = [74, 95, 82]; // scalp ellipsoid semi-axes (mm)

type Ellipsoid = { c: Vec3; r: Vec3; label: number };

const MASK_RIGHT = 1, MASK_LEFT = 2, MASK_THIRD = 3;
const TARGET_RIGHT: Vec3 = [4, -2, 8];

function ventricles(): Ellipsoid[] {
  const half = (s: 1 | -1, label: number): Ellipsoid[] => [
    { c: [14 * s, 12, 18], r: [7, 20, 9], label }, // frontal horn
    { c: [9 * s, 4, 12], r: [6, 10, 7], label }, // horn → foramen
    { c: [4 * s, -2, 8], r: [4, 4, 4], label }, // foramen of Monro
    { c: [16 * s, -20, 24], r: [7, 24, 8], label }, // body
  ];
  return [...half(1, MASK_RIGHT), ...half(-1, MASK_LEFT), { c: [0, -8, 2], r: [2.5, 16, 12], label: MASK_THIRD }];
}

/** Deterministic PRNG (mulberry32). */
function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (edge0: number, edge1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** Depth (mm) below the scalp ellipsoid surface, measured along the ray from the centre. */
function depthBelowScalp(x: number, y: number, z: number): number {
  const r = Math.hypot(x / HEAD[0], y / HEAD[1], z / HEAD[2]);
  const d = Math.hypot(x, y, z);
  if (r === 0) return Infinity;
  return d / r - d;
}

function insideEllipsoid(e: Ellipsoid, x: number, y: number, z: number) {
  return Math.hypot((x - e.c[0]) / e.r[0], (y - e.c[1]) / e.r[1], (z - e.c[2]) / e.r[2]) <= 1;
}

export function generatePhantomCase(): LoadedCase {
  const dims = FOV.map((f) => Math.ceil(f / SPACING)) as unknown as [number, number, number];
  const origin = FOV.map((f) => -f / 2) as unknown as Vec3;
  const affine = [
    SPACING, 0, 0, origin[0],
    0, SPACING, 0, origin[1],
    0, 0, SPACING, origin[2],
    0, 0, 0, 1,
  ];
  const [nx, ny, nz] = dims;
  const img = new Float32Array(nx * ny * nz);
  const mask = new Uint8Array(nx * ny * nz);
  const vents = ventricles();
  const rand = rng(1234);

  // T1-like intensities (arbitrary units)
  const I = { bg: 0.02, scalp: 0.85, skull: 0.08, marrow: 0.35, csf: 0.12, gm: 0.48, wm: 0.78 };

  for (let k = 0; k < nz; k++) {
    const z = origin[2] + k * SPACING;
    for (let j = 0; j < ny; j++) {
      const y = origin[1] + j * SPACING;
      for (let i = 0; i < nx; i++) {
        const x = origin[0] + i * SPACING;
        const idx = i + nx * (j + ny * k);
        const depth = depthBelowScalp(x, y, z);

        // Fake gyri: modulate cortical thickness with a smooth 3D pattern
        const gyri = 0.5 + 0.5 * Math.sin(x * 0.21) * Math.sin(y * 0.17 + 1.3) * Math.sin(z * 0.19 + 0.7);
        const brainTop = 16; // 6 scalp + 7 skull + 3 CSF
        const gmThickness = 3 + 4 * gyri;

        let v: number;
        if (depth < 0) v = I.bg;
        else if (depth < 6) v = I.scalp;
        else if (depth < 13) v = depth > 8.5 && depth < 10.5 ? I.marrow : I.skull;
        else if (depth < brainTop) v = I.csf;
        else {
          // Partial-volume blend from cortex to white matter
          const w = smooth(brainTop + gmThickness - 1, brainTop + gmThickness + 1, depth);
          v = I.gm + (I.wm - I.gm) * w;
          // Interhemispheric fissure
          if (Math.abs(x) < 1.5 && z > -5) v = I.csf;
        }

        if (depth >= brainTop) {
          for (const e of vents) {
            if (insideEllipsoid(e, x, y, z)) { mask[idx] = e.label; v = I.csf; break; }
          }
        }

        // Smooth bias field + noise, like a real coil
        const bias = 1 + 0.07 * Math.sin(x * 0.02 + 0.5) * Math.cos(y * 0.015) + 0.04 * (z / 100);
        img[idx] = Math.max(0, v * bias + (rand() - 0.5) * 0.04);
      }
    }
  }

  const kocherZ = HEAD[2] * Math.sqrt(1 - (30 / HEAD[0]) ** 2 - (15 / HEAD[1]) ** 2);
  const manifest: CaseManifest = {
    id: 'phantom',
    title: 'Synthetic phantom (development only)',
    description: 'Procedurally generated head. Import a real MRI for training use.',
    modality: 'Synthetic T1',
    image: '',
    ventricleMask: '',
    side: 'right',
    midlineX: 0,
    landmarks: { kocher: [30, 15, kocherZ], target: TARGET_RIGHT, nasion: [0, HEAD[1], -10] },
    ventricleLabels: { right: [MASK_RIGHT], left: [MASK_LEFT], other: [MASK_THIRD] },
    views: { sagittalX: 14, coronalY: 4 },
    scalpThreshold: 0.4,
  };

  return {
    manifest,
    image: createVolume(dims, img, affine),
    mask: createVolume(dims, mask, affine, { computeRange: false }),
    isPhantom: true,
  };
}
