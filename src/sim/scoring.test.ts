import { describe, expect, it } from 'vitest';
import { generatePhantomCase } from '../core/phantom';
import { type Vec3, angleBetweenDeg, distance, invert4, normalize, sub, transformPoint } from '../core/math';
import { scalpNormalInward } from '../core/volume';
import { validateManifest } from './loadCase';
import { makeTipClassifier, scoreAttempt, volumeLabeler } from './scoring';
import { aimFromPointer, aimToDirection, directionToAim, idealTrajectory } from './trajectory';
import { initialSession, sessionReducer } from './session';

const phantom = generatePhantomCase();
const m = phantom.manifest;
const ctx = {
  kocher: m.landmarks.kocher,
  target: m.landmarks.target,
  side: m.side,
  midlineX: m.midlineX,
  classify: makeTipClassifier(volumeLabeler(phantom.segmentation), { side: m.side, labels: m.labels! }),
};

describe('math', () => {
  it('inverts an affine', () => {
    const a = [2, 0, 0, 5, 0, 3, 0, -1, 0, 0, 1.5, 7, 0, 0, 0, 1];
    const p = transformPoint(invert4(a), transformPoint(a, [1, 2, 3]));
    p.forEach((v, i) => expect(v).toBeCloseTo([1, 2, 3][i]));
  });
});

describe('trajectory', () => {
  it('round-trips aim ↔ direction', () => {
    const aim = { tx: -0.3, ty: 0.2 };
    const back = directionToAim(aimToDirection(aim));
    expect(back.tx).toBeCloseTo(aim.tx);
    expect(back.ty).toBeCloseTo(aim.ty);
  });

  it('builds aim from pointer in each plane', () => {
    const e = [10, 10, 50] as const;
    const a1 = aimFromPointer(e, [0, 30, 30], 'sagittal', { tx: 0, ty: 0 })!;
    expect(a1.ty).toBeCloseTo(1);
    const a2 = aimFromPointer(e, [0, 30, 30], 'coronal', a1)!;
    expect(a2.tx).toBeCloseTo(-0.5);
    expect(aimFromPointer(e, [0, 0, 60], 'coronal', a2)).toBeNull();
  });
});

describe('scoring on phantom', () => {
  it('ideal trajectory is a grade-1 hit with a near-perfect score', () => {
    const ideal = idealTrajectory(ctx.kocher, ctx.target);
    const r = scoreAttempt({ entry: ideal.entry, direction: ideal.direction, depthMm: ideal.depthMm }, ctx);
    expect(r.hit).toBe(true);
    expect(r.grade).toBe(1);
    expect(r.tipToTargetMm).toBeLessThan(0.01);
    expect(r.score).toBeGreaterThanOrEqual(99);
  });

  it('straight-down pass from Kocher misses and gets lateral feedback', () => {
    const r = scoreAttempt({ entry: ctx.kocher, direction: [0, 0, -1], depthMm: 65 }, ctx);
    expect(r.hit).toBe(false);
    expect(r.score).toBeLessThanOrEqual(49);
    expect(r.errors.lateralMm).toBeGreaterThan(0);
    expect(r.feedback.some((f) => f.includes('too lateral'))).toBe(true);
    expect(angleBetweenDeg([0, 0, -1], [0, 0, -1])).toBe(0);
  });

  it('ideal path reports the structures it crosses and ends in the ipsilateral ventricle', () => {
    const ideal = idealTrajectory(ctx.kocher, ctx.target);
    const r = scoreAttempt({ entry: ideal.entry, direction: ideal.direction, depthMm: ideal.depthMm }, ctx);
    expect(r.traversed[0]).toBe('extra-axial CSF');
    expect(r.traversed).toContain('R cerebral white matter');
    expect(r.traversed[r.traversed.length - 1]).toBe('R lateral ventricle');
    expect(r.eloquentCrossed).toHaveLength(0);
  });

  it('tip in the thalamus is grade 3 with an eloquent warning', () => {
    const thalamus: Vec3 = [10, 6, 4]; // phantom thalamus centre
    const r = scoreAttempt({ entry: ctx.kocher, direction: normalize(sub(thalamus, ctx.kocher)), depthMm: distance(ctx.kocher, thalamus) }, ctx);
    expect(r.region).toBe('eloquent');
    expect(r.tipStructure).toBe('R thalamus');
    expect(r.grade).toBe(3);
    expect(r.feedback.some((f) => f.includes('eloquent'))).toBe(true);
  });

  it('too-shallow pass ends in extra-axial CSF (grade 3)', () => {
    const ideal = idealTrajectory(ctx.kocher, ctx.target);
    const r = scoreAttempt({ entry: ideal.entry, direction: ideal.direction, depthMm: 15 }, ctx);
    expect(r.region).toBe('non-target-csf');
    expect(r.grade).toBe(3);
  });

  it('flags midline crossing', () => {
    const r = scoreAttempt({ entry: ctx.kocher, direction: [-1, 0, -0.6], depthMm: 70 }, ctx);
    expect(r.crossesMidline).toBe(true);
  });
});

describe('session reducer', () => {
  it('walks entry → aim → result → retry', () => {
    let s = initialSession();
    s = sessionReducer(s, { type: 'confirmEntry' });
    expect(s.phase).toBe('entry'); // can't confirm without an entry point
    s = sessionReducer(s, { type: 'setEntry', entry: ctx.kocher, normal: [0, 0, -1] });
    s = sessionReducer(s, { type: 'confirmEntry' });
    expect(s.phase).toBe('aim');
    const r = scoreAttempt({ entry: ctx.kocher, direction: [0, 0, -1], depthMm: 65 }, ctx);
    s = sessionReducer(s, { type: 'submit', result: r });
    expect(s.phase).toBe('result');
    s = sessionReducer(s, { type: 'retry' });
    expect(s.phase).toBe('entry');
    expect(s.attempts).toHaveLength(1);
  });
});

describe('scalp normal', () => {
  it('matches the analytic ellipsoid normal at the Kocher point', () => {
    const [x, y, z] = ctx.kocher;
    const n = scalpNormalInward(phantom.image, x, y, m.scalpThreshold!)!;
    const analytic = normalize([-x / 74 ** 2, -y / 95 ** 2, -z / 82 ** 2]);
    expect(angleBetweenDeg(n, analytic)).toBeLessThan(5);
  });
});

describe('manifest validation', () => {
  it('treats unset landmarks as setup mode, not a fatal error', () => {
    const bad = { ...m, image: 'a.nii.gz', segmentation: 'b.nii.gz', landmarks: { kocher: [0, 0, 0] as Vec3, target: [1, 2, 3] as Vec3 } };
    const r = validateManifest(bad);
    expect(r.fatal).toHaveLength(0);
    expect(r.landmarks).toEqual(['landmarks.kocher is not set']);
    expect(validateManifest({ ...bad, image: '' }).fatal).toHaveLength(1);
  });
});
