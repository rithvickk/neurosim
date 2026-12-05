import { describe, expect, it } from 'vitest';
import { attemptsToCsv } from './report';
import type { AttemptResult } from './scoring';

const attempt = (over: Partial<AttemptResult> = {}): AttemptResult => ({
  input: { entry: [0, 0, 0], direction: [0, 0, -1], depthMm: 62 },
  tip: [0, 0, -62],
  tipToTargetMm: 3.14,
  closestApproachMm: 2.5,
  angleErrorDeg: 4.26,
  entryErrorMm: 5,
  errors: { lateralMm: -1.2, anteriorMm: 2, depthMm: 0.55 },
  region: 'ipsilateral-ventricle',
  traversed: ['Brain', 'R lateral ventricle'],
  eloquentCrossed: [],
  grade: 1,
  hit: true,
  crossesMidline: false,
  score: 92,
  feedback: ['Good placement.'],
  ...over,
});

describe('attemptsToCsv', () => {
  it('writes a header and one row per attempt', () => {
    const lines = attemptsToCsv([attempt(), attempt({ hit: false, score: 40 })]).trimEnd().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0].split(',')[0]).toBe('attempt');
    expect(lines[1]).toContain('1,true,92,1,3.1,2.5,4.3,5.0,-1.2,2.0,0.6,62,ipsilateral-ventricle,false');
    expect(lines[2].startsWith('2,false,40,')).toBe(true);
  });

  it('prefers the named tip structure over the region', () => {
    expect(attemptsToCsv([attempt({ tipStructure: 'R caudate' })])).toContain(',R caudate,');
  });

  it('quotes fields that contain commas or quotes', () => {
    const csv = attemptsToCsv([attempt({ feedback: ['Aim 5 mm medial, then re-pass', 'Too "deep"'] })]);
    expect(csv).toContain('"Aim 5 mm medial, then re-pass | Too ""deep"""');
  });

  it('writes only the header for an empty session', () => {
    expect(attemptsToCsv([]).trimEnd().split('\r\n')).toHaveLength(1);
  });
});
