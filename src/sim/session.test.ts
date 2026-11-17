import { describe, expect, it } from 'vitest';
import { generatePhantomCase } from '../core/phantom';
import { makeTipClassifier, scoreAttempt, volumeLabeler } from './scoring';
import {
  MAX_PASSES, PLUNGE_MM, SKULL_MM, type SessionAction, type SessionState, initialSession, procedureScore, sessionReducer,
} from './session';
import { idealTrajectory } from './trajectory';

const phantom = generatePhantomCase(false);
const m = phantom.manifest;
const ctx = {
  kocher: m.landmarks.kocher, target: m.landmarks.target, side: m.side, midlineX: m.midlineX,
  classify: makeTipClassifier(volumeLabeler(phantom.segmentation), { side: m.side, labels: m.labels! }),
};
const run = (s: SessionState, ...actions: SessionAction[]) => actions.reduce(sessionReducer, s);
const normal = [0, 0, -1] as const;

/** Mark → incise → drill through the bone → open dura. */
function toPass(): SessionState {
  const s = run(initialSession(),
    { type: 'setEntry', entry: ctx.kocher, normal }, { type: 'confirmMark' }, { type: 'incise' },
    { type: 'drillStart' }, { type: 'drillAdvance', dtS: SKULL_MM / 2.2 + 0.05 }, { type: 'drillStop' }, { type: 'openDura' });
  expect(s.step).toBe('pass');
  return s;
}

describe('procedure steps', () => {
  it('enforces the order: no incision before a confirmed mark', () => {
    let s = run(initialSession(), { type: 'incise' });
    expect(s.step).toBe('mark');
    s = run(s, { type: 'confirmMark' });
    expect(s.step).toBe('mark'); // nothing marked yet
    s = run(s, { type: 'setEntry', entry: ctx.kocher, normal }, { type: 'confirmMark' });
    expect(s.step).toBe('incise');
  });

  it('stays in the drill step until the bone is through', () => {
    let s = run(initialSession(), { type: 'setEntry', entry: ctx.kocher, normal }, { type: 'confirmMark' }, { type: 'incise' });
    s = run(s, { type: 'drillStart' }, { type: 'drillAdvance', dtS: 1 }, { type: 'drillStop' });
    expect(s.step).toBe('drill');
    expect(s.drillMm).toBeGreaterThan(0);
    expect(s.drillMm).toBeLessThan(SKULL_MM);
    s = run(s, { type: 'drillStart' }, { type: 'drillAdvance', dtS: 3 }, { type: 'drillStop' });
    expect(s.step).toBe('dura');
    expect(s.plunged).toBe(false);
  });

  it('plunging is a complication with a penalty and blood loss', () => {
    let s = run(initialSession(), { type: 'setEntry', entry: ctx.kocher, normal }, { type: 'confirmMark' }, { type: 'incise' }, { type: 'drillStart' });
    const before = s.bloodLossMl;
    s = run(s, { type: 'drillAdvance', dtS: 10 });
    expect(s.drillMm).toBeGreaterThan(PLUNGE_MM);
    expect(s.plunged).toBe(true);
    expect(s.complications).toHaveLength(1);
    expect(s.bloodLossMl).toBeGreaterThan(before + 30);
    s = run(s, { type: 'drillAdvance', dtS: 10 });
    expect(s.complications).toHaveLength(1); // only counted once
  });

  it('opening the dura starts the catheter perpendicular to the skull', () => {
    const tilted = [0.3, 0.1, -0.94] as const;
    const s = run(initialSession(),
      { type: 'setEntry', entry: ctx.kocher, normal: tilted }, { type: 'confirmMark' }, { type: 'incise' },
      { type: 'drillStart' }, { type: 'drillAdvance', dtS: 4 }, { type: 'drillStop' }, { type: 'openDura' });
    expect(s.aim.tx).toBeCloseTo(0.3 / 0.94);
    expect(s.aim.ty).toBeCloseTo(0.1 / 0.94);
    expect(s.depthMm).toBe(0);
  });
});

describe('catheter passes', () => {
  const ideal = idealTrajectory(ctx.kocher, ctx.target);
  const hit = scoreAttempt({ entry: ideal.entry, direction: ideal.direction, depthMm: ideal.depthMm }, ctx);
  const miss = scoreAttempt({ entry: ctx.kocher, direction: [0, 0, -1], depthMm: 65 }, ctx);

  it('a hit ends the procedure; no second pass is offered', () => {
    const s = run(toPass(), { type: 'placeCatheter', result: hit });
    expect(s.step).toBe('review');
    expect(s.passes).toBe(1);
    expect(procedureScore(s)).toBe(hit.score);
    expect(run(s, { type: 'anotherPass' }).step).toBe('review');
  });

  it('a miss allows up to three passes, each one a penalty', () => {
    let s = run(toPass(), { type: 'placeCatheter', result: miss });
    expect(s.current!.hit).toBe(false);
    s = run(s, { type: 'anotherPass' });
    expect(s.step).toBe('pass');
    expect(s.depthMm).toBe(0);
    expect(s.complications.map((c) => c.penalty)).toEqual([10]);
    s = run(s, { type: 'placeCatheter', result: miss }, { type: 'anotherPass' }, { type: 'placeCatheter', result: miss });
    expect(s.passes).toBe(MAX_PASSES);
    expect(run(s, { type: 'anotherPass' }).step).toBe('review');
    expect(procedureScore(s)).toBe(Math.max(0, miss.score - 20));
  });

  it('new patient resets the procedure but keeps the session history', () => {
    const s = run(toPass(), { type: 'placeCatheter', result: hit }, { type: 'newProcedure' });
    expect(s.step).toBe('mark');
    expect(s.entry).toBeUndefined();
    expect(s.bloodLossMl).toBe(0);
    expect(s.attempts).toHaveLength(1);
  });
});
