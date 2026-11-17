/**
 * Patient physiology for the monitor. The patient has acute hydrocephalus:
 * raised ICP with a Cushing response (hypertension, bradycardia). Once CSF
 * drains, ICP falls over tens of seconds and the vitals normalise.
 * Pure functions: the UI owns the clock.
 */
export interface Vitals {
  hr: number;
  sbp: number;
  dbp: number;
  spo2: number;
  /** Intracranial pressure, mmHg. */
  icp: number;
  /** Seconds since the procedure started. */
  elapsedS: number;
}

export const ICP_RAISED = 27;
export const ICP_NORMAL = 11;

export function initialVitals(): Vitals {
  return { ...fromIcp(ICP_RAISED), spo2: 98, icp: ICP_RAISED, elapsedS: 0 };
}

/** HR and BP follow ICP (Cushing response). */
export function fromIcp(icp: number): Pick<Vitals, 'hr' | 'sbp' | 'dbp'> {
  const d = icp - ICP_NORMAL;
  return { hr: 72 - 0.9 * d, sbp: 118 + 1.6 * d, dbp: 76 + 0.5 * d };
}

/**
 * Advance physiology by dtS seconds.
 * @param draining true while the catheter tip is in CSF (ventricle).
 * @param noise random source in [0, 1); inject a constant for tests.
 */
export function stepVitals(v: Vitals, dtS: number, draining: boolean, noise: () => number = Math.random): Vitals {
  const target = draining ? ICP_NORMAL : ICP_RAISED;
  const tau = draining ? 12 : 40;
  const icp = v.icp + (target - v.icp) * (1 - Math.exp(-dtS / tau));
  const base = fromIcp(icp);
  const j = () => (noise() - 0.5) * 2;
  return {
    icp,
    hr: base.hr + j() * 1.2,
    sbp: base.sbp + j() * 2,
    dbp: base.dbp + j() * 1.5,
    spo2: Math.min(100, Math.max(95, 98 + j() * 0.6)),
    elapsedS: v.elapsedS + dtS,
  };
}

/** Beat period in seconds. */
export const beatS = (hr: number) => 60 / Math.max(30, hr);

const g = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2));

/** Normalised ECG shape over one beat (phase 0..1), roughly PQRST, in mV-ish units. */
export function ecgWave(phase: number): number {
  const p = phase - Math.floor(phase);
  return 0.12 * g(p, 0.12, 0.03) // P
    - 0.1 * g(p, 0.285, 0.006) // Q
    + 1.0 * g(p, 0.3, 0.008) // R
    - 0.25 * g(p, 0.318, 0.007) // S
    + 0.28 * g(p, 0.52, 0.04); // T
}

/** Arterial pressure over one beat with a dicrotic notch. */
export function abpWave(phase: number, sbp: number, dbp: number): number {
  const p = phase - Math.floor(phase);
  const pulse = p < 0.15 ? Math.sin((p / 0.15) * Math.PI * 0.5) : Math.exp(-(p - 0.15) * 3.2);
  const notch = 0.12 * g(p, 0.36, 0.03) - 0.08 * g(p, 0.31, 0.02);
  return dbp + (sbp - dbp) * Math.max(0, pulse + notch);
}

/**
 * ICP pulse: P1 (percussion), P2 (tidal), P3 (dicrotic). With raised ICP and
 * poor compliance P2 rises above P1, which is what clinicians look for.
 */
export function icpWave(phase: number, icp: number): number {
  const p = phase - Math.floor(phase);
  const compliance = Math.min(1, Math.max(0, (icp - ICP_NORMAL) / (ICP_RAISED - ICP_NORMAL)));
  const amp = 1.5 + 4 * compliance;
  const p1 = 1.0, p2 = 0.65 + 0.7 * compliance, p3 = 0.45;
  return icp - amp * 0.5 + amp * (p1 * g(p, 0.12, 0.05) + p2 * g(p, 0.3, 0.07) + p3 * g(p, 0.5, 0.06));
}
