import { type CaseManifest, type LoadedCase, FREESURFER_LABELS } from '../sim/caseTypes';
import type { Vec3 } from './math';
import { createVolume } from './volume';

/**
 * Procedural head phantom: the shared anatomical definition behind both the
 * scoring volume (generatePhantomCase) and the 3D placeholder model
 * (anatomy/procedural.ts). It is anatomically simplified: a development
 * stand-in until a real anatomical model is imported.
 *
 * Geometry is in RAS+ mm with the cranium centred at the origin. Proportions
 * are set so the bedside rule works: Kocher's point (~11 cm behind the nasion
 * along the scalp, 3 cm off midline) + a near-perpendicular pass reaches the
 * ipsilateral foramen of Monro at ~6.5 cm.
 */

const SPACING = 1.5;
const FOV: Vec3 = [180, 222, 192];

export type Ellipsoid = { c: Vec3; r: Vec3; label: number };

// FreeSurfer / SynthSeg label values, so the phantom exercises the same code path as real cases.
export const L = { vR: 43, vL: 4, v3: 14, wmR: 41, wmL: 2, ctxR: 42, ctxL: 3, caudR: 50, caudL: 11, thalR: 49, thalL: 10, csf: 24 };

/** Deep structures are shifted forward so the foramen sits under Kocher's point. */
const DY = 22;

export const PHANTOM = {
  /** Scalp ellipsoid semi-axes (mm) of the cranial vault. */
  head: [74, 95, 82] as Vec3,
  /** Layer depths (mm) below the scalp surface. */
  layers: { scalp: 6, skull: 13, brain: 16 },
  /** Bregma line: Kocher's point lies ~1 cm anterior to the coronal suture. */
  coronalSutureY: 30,
  lambdaY: -55,
  nasion: [0, 94.3, -10] as Vec3,
  target: [4, -2 + DY, 8] as Vec3,
  kocherXY: [30, 40] as const,
};
const HEAD = PHANTOM.head;
const TARGET_RIGHT = PHANTOM.target;

export function ventricles(): Ellipsoid[] {
  const half = (s: 1 | -1, label: number): Ellipsoid[] => [
    { c: [14 * s, 12 + DY, 18], r: [7, 20, 9], label }, // frontal horn
    { c: [9 * s, 4 + DY, 12], r: [6, 10, 7], label }, // horn → foramen
    { c: [4 * s, -2 + DY, 8], r: [4, 4, 4], label }, // foramen of Monro
    { c: [16 * s, -20 + DY, 24], r: [7, 24, 8], label }, // body
    { c: [20 * s, -46 + DY, 14], r: [8, 10, 12], label }, // atrium
  ];
  return [...half(1, L.vR), ...half(-1, L.vL), { c: [0, -8 + DY, 2], r: [2.5, 16, 12], label: L.v3 }];
}

/** Deep grey nuclei (checked after ventricles, so overlaps resolve to CSF). */
export function deepNuclei(): Ellipsoid[] {
  const half = (s: 1 | -1, caud: number, thal: number): Ellipsoid[] => [
    { c: [21 * s, 12 + DY, 12], r: [5, 12, 8], label: caud }, // caudate head, lateral wall of frontal horn
    { c: [10 * s, -16 + DY, 4], r: [8, 12, 8], label: thal }, // thalamus
  ];
  return [...half(1, L.caudR, L.thalR), ...half(-1, L.caudL, L.thalL)];
}

/** Point on the scalp ellipsoid above (x, y). */
export function scalpZ(x: number, y: number): number {
  return HEAD[2] * Math.sqrt(Math.max(0, 1 - (x / HEAD[0]) ** 2 - (y / HEAD[1]) ** 2));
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

/** @param withImage also synthesise T1-like intensities (only needed for 2D slice display). */
export function generatePhantomCase(withImage = true): LoadedCase {
  const dims = FOV.map((f) => Math.ceil(f / SPACING)) as unknown as [number, number, number];
  const origin = FOV.map((f) => -f / 2) as unknown as Vec3;
  const affine = [
    SPACING, 0, 0, origin[0],
    0, SPACING, 0, origin[1],
    0, 0, SPACING, origin[2],
    0, 0, 0, 1,
  ];
  const [nx, ny, nz] = dims;
  const img = new Float32Array(withImage ? nx * ny * nz : 1);
  const mask = new Uint8Array(nx * ny * nz);
  const vents = ventricles();
  const nuclei = deepNuclei();
  const rand = rng(1234);

  // T1-like intensities (arbitrary units)
  const I = { bg: 0.02, scalp: 0.85, skull: 0.08, marrow: 0.35, csf: 0.12, gm: 0.48, wm: 0.78, deep: 0.58 };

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
        else if (depth < brainTop) { v = I.csf; mask[idx] = L.csf; }
        else {
          // Partial-volume blend from cortex to white matter
          const w = smooth(brainTop + gmThickness - 1, brainTop + gmThickness + 1, depth);
          v = I.gm + (I.wm - I.gm) * w;
          const right = x >= 0;
          mask[idx] = w < 0.5 ? (right ? L.ctxR : L.ctxL) : (right ? L.wmR : L.wmL);
          // Interhemispheric fissure
          if (Math.abs(x) < 1.5 && z > -5) { v = I.csf; mask[idx] = L.csf; }
          else {
            const vent = vents.find((e) => insideEllipsoid(e, x, y, z));
            const nuc = vent ? undefined : nuclei.find((e) => insideEllipsoid(e, x, y, z));
            if (vent) { mask[idx] = vent.label; v = I.csf; }
            else if (nuc) { mask[idx] = nuc.label; v = I.deep; }
          }
        }

        if (!withImage) continue;
        // Smooth bias field + noise, like a real coil
        const bias = 1 + 0.07 * Math.sin(x * 0.02 + 0.5) * Math.cos(y * 0.015) + 0.04 * (z / 100);
        img[idx] = Math.max(0, v * bias + (rand() - 0.5) * 0.04);
      }
    }
  }

  const [kx, ky] = PHANTOM.kocherXY;
  const manifest: CaseManifest = {
    id: 'phantom',
    title: 'Procedural head (placeholder anatomy)',
    description: 'Procedurally generated head. Import a real anatomical model for training use.',
    modality: 'Procedural',
    image: '',
    segmentation: '',
    side: 'right',
    midlineX: 0,
    landmarks: { kocher: [kx, ky, scalpZ(kx, ky)], target: TARGET_RIGHT, nasion: PHANTOM.nasion },
    labels: FREESURFER_LABELS,
    scalpThreshold: 0.4,
  };

  return {
    manifest,
    image: withImage ? createVolume(dims, img, affine) : createVolume([1, 1, 1], img, affine, { computeRange: false }),
    segmentation: createVolume(dims, mask, affine, { computeRange: false }),
    isPhantom: true,
  };
}
