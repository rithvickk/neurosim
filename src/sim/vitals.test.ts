import { describe, expect, it } from 'vitest';
import { ICP_NORMAL, ICP_RAISED, abpWave, ecgWave, icpWave, initialVitals, stepVitals } from './vitals';

const noNoise = () => 0.5;

describe('physiology', () => {
  it('starts with raised ICP and a Cushing response', () => {
    const v = initialVitals();
    expect(v.icp).toBe(ICP_RAISED);
    expect(v.hr).toBeLessThan(65);
    expect(v.sbp).toBeGreaterThan(135);
  });

  it('ICP falls and vitals normalise once CSF drains', () => {
    let v = initialVitals();
    for (let i = 0; i < 240; i++) v = stepVitals(v, 0.25, true, noNoise); // 60 s
    expect(v.icp).toBeLessThan(ICP_NORMAL + 1);
    expect(v.hr).toBeCloseTo(72, 0);
    expect(v.sbp).toBeCloseTo(118, 0);
    expect(v.elapsedS).toBeCloseTo(60);
  });

  it('ICP stays raised without drainage', () => {
    let v = initialVitals();
    for (let i = 0; i < 240; i++) v = stepVitals(v, 0.25, false, noNoise);
    expect(v.icp).toBeCloseTo(ICP_RAISED, 0);
  });
});

describe('waveforms', () => {
  it('ECG has one dominant R wave per beat', () => {
    let max = -Infinity, argmax = 0;
    for (let p = 0; p < 1; p += 0.001) { const y = ecgWave(p); if (y > max) { max = y; argmax = p; } }
    expect(max).toBeCloseTo(1, 1);
    expect(argmax).toBeCloseTo(0.3, 1);
    expect(ecgWave(0.9)).toBeCloseTo(0, 1); // flat baseline
  });

  it('arterial wave spans diastolic to systolic', () => {
    const ys = Array.from({ length: 200 }, (_, i) => abpWave(i / 200, 120, 80));
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(80 - 1e-6);
    expect(Math.max(...ys)).toBeCloseTo(120, 0);
  });

  it('ICP pulse: P2 exceeds P1 only when ICP is raised', () => {
    const peak = (icp: number, at: number) => icpWave(at, icp);
    expect(peak(ICP_RAISED, 0.3)).toBeGreaterThan(peak(ICP_RAISED, 0.12));
    expect(peak(ICP_NORMAL, 0.3)).toBeLessThan(peak(ICP_NORMAL, 0.12));
  });
});
