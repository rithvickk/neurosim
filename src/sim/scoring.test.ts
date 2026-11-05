import { describe, expect, it } from 'vitest';
import { generatePhantomCase } from '../core/phantom';
import { angleBetweenDeg, invert4, transformPoint } from '../core/math';
import { makeTipClassifier, scoreAttempt } from './scoring';
import { aimFromPointer, aimToDirection, directionToAim, idealTrajectory } from './trajectory';
import { initialSession, sessionReducer } from './session';

const phantom = generatePhantomCase();
const m = phantom.manifest;
const ctx = {
  kocher: m.landmarks.kocher,
  target: m.landmarks.target,
  side: m.side,
  midlineX: m.midlineX,
  classify: makeTipClassifier(phantom.mask, m, phantom.image),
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

  it('flags midline crossing', () => {
    const r = scoreAttempt({ entry: ctx.kocher, direction: [-1, 0, -0.6], depthMm: 70 }, ctx);
    expect(r.crossesMidline).toBe(true);
  });
});

describe('session reducer', () => {
  it('walks entry → aim → result → retry', () => {
    let s = initialSession(0, 0);
    s = sessionReducer(s, { type: 'confirmEntry' });
    expect(s.phase).toBe('entry'); // can't confirm without both coordinates
    s = sessionReducer(s, { type: 'setEntry', x: 30, y: 15, entry: ctx.kocher });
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
