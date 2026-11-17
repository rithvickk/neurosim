import type { Vec3 } from '../core/math';
import type { AttemptResult } from './scoring';
import { type Aim, STRAIGHT_DOWN } from './trajectory';

/**
 * The bedside EVD procedure as a state machine:
 *   mark → incise → drill → dura → pass → review (→ pass again, or new patient)
 * Pure reducer, so every rule here is unit-testable without a browser.
 */
export type Step = 'mark' | 'incise' | 'drill' | 'dura' | 'pass' | 'review';
export const STEPS: Step[] = ['mark', 'incise', 'drill', 'dura', 'pass', 'review'];

export type Tool = 'marker' | 'scalpel' | 'drill' | 'perforator' | 'catheter';
export const TOOL_FOR_STEP: Record<Step, Tool | null> = {
  mark: 'marker', incise: 'scalpel', drill: 'drill', dura: 'perforator', pass: 'catheter', review: null,
};

/** Bone thickness at Kocher's point (mm). */
export const SKULL_MM = 7;
/** Drilling past this bores the bit into brain. */
export const PLUNGE_MM = SKULL_MM + 2.5;
/** Hard stop for the drill model. */
export const MAX_DRILL_MM = PLUNGE_MM + 4;
/** Twist-drill advance while the button is held (mm/s). */
export const DRILL_RATE_MM_S = 2.2;
/** More passes than this means stopping and getting image guidance. */
export const MAX_PASSES = 3;
/** A scalpel or drill must be placed within this distance of the mark. */
export const TOOL_TOLERANCE_MM = 15;

export interface Complication {
  text: string;
  /** Points deducted from the final score. */
  penalty: number;
}

export interface SessionState {
  step: Step;
  /** Entry point on the scalp (RAS mm) and the inward surface normal there. */
  entry?: Vec3;
  entryNormal?: Vec3;
  incised: boolean;
  drillMm: number;
  drilling: boolean;
  plunged: boolean;
  duraOpen: boolean;
  aim: Aim;
  /** Catheter depth below the skin (mm). */
  depthMm: number;
  /** Catheter passes in this procedure. */
  passes: number;
  current?: AttemptResult;
  /** Every scored pass this session, across procedures. */
  attempts: AttemptResult[];
  complications: Complication[];
  bloodLossMl: number;
  showTarget: boolean;
}

export type SessionAction =
  | { type: 'setEntry'; entry: Vec3; normal?: Vec3 }
  | { type: 'confirmMark' }
  | { type: 'incise' }
  | { type: 'drillStart' }
  | { type: 'drillAdvance'; dtS: number }
  | { type: 'drillStop' }
  | { type: 'openDura' }
  | { type: 'setAim'; aim: Aim }
  | { type: 'setDepth'; depthMm: number }
  | { type: 'placeCatheter'; result: AttemptResult }
  | { type: 'anotherPass' }
  | { type: 'newProcedure' }
  | { type: 'toggleTarget' };

export function initialSession(): SessionState {
  return {
    step: 'mark', incised: false, drillMm: 0, drilling: false, plunged: false, duraOpen: false,
    aim: STRAIGHT_DOWN, depthMm: 0, passes: 0, attempts: [], complications: [], bloodLossMl: 0, showTarget: false,
  };
}

/** Score for the procedure as a whole: the pass score minus complication penalties. */
export function procedureScore(s: SessionState): number | undefined {
  if (!s.current) return undefined;
  return Math.max(0, s.current.score - s.complications.reduce((sum, c) => sum + c.penalty, 0));
}

export function sessionReducer(s: SessionState, a: SessionAction): SessionState {
  switch (a.type) {
    case 'setEntry':
      return s.step === 'mark' ? { ...s, entry: a.entry, entryNormal: a.normal } : s;
    case 'confirmMark':
      if (s.step !== 'mark' || !s.entry) return s;
      return { ...s, step: 'incise' };
    case 'incise':
      if (s.step !== 'incise') return s;
      return { ...s, step: 'drill', incised: true, bloodLossMl: s.bloodLossMl + 8 };
    case 'drillStart':
      return s.step === 'drill' ? { ...s, drilling: true } : s;
    case 'drillAdvance': {
      if (s.step !== 'drill' || !s.drilling) return s;
      const drillMm = Math.min(MAX_DRILL_MM, s.drillMm + DRILL_RATE_MM_S * a.dtS);
      const blood = s.drillMm < 1 && drillMm >= 1 ? 4 : 0; // diploic bleeding once the bit bites
      if (drillMm > PLUNGE_MM && !s.plunged) {
        return {
          ...s, drillMm, plunged: true, bloodLossMl: s.bloodLossMl + blood + 35,
          complications: [...s.complications, { text: 'Drill plunged through the inner table into brain.', penalty: 20 }],
        };
      }
      return { ...s, drillMm, bloodLossMl: s.bloodLossMl + blood };
    }
    case 'drillStop':
      if (s.step !== 'drill') return s;
      return { ...s, drilling: false, step: s.drillMm >= SKULL_MM ? 'dura' : 'drill' };
    case 'openDura':
      if (s.step !== 'dura') return s;
      // The catheter starts perpendicular to the skull, as at the bedside.
      return { ...s, step: 'pass', duraOpen: true, depthMm: 0, aim: perpendicular(s.entryNormal) };
    case 'setAim':
      return s.step === 'pass' ? { ...s, aim: a.aim } : s;
    case 'setDepth':
      return s.step === 'pass' ? { ...s, depthMm: Math.max(0, a.depthMm) } : s;
    case 'placeCatheter': {
      if (s.step !== 'pass') return s;
      const r = a.result;
      const complications = [...s.complications];
      let blood = 0;
      if (r.region === 'eloquent') { complications.push({ text: `Catheter tip in the ${r.tipStructure ?? 'deep grey matter'}.`, penalty: 15 }); blood += 20; }
      else if (r.region === 'parenchyma') blood += 10;
      if (r.eloquentCrossed.length) complications.push({ text: `Shaft passed through the ${r.eloquentCrossed.join(', ')}.`, penalty: 10 });
      return {
        ...s, step: 'review', current: r, passes: s.passes + 1, attempts: [...s.attempts, r],
        complications, bloodLossMl: s.bloodLossMl + blood,
      };
    }
    case 'anotherPass':
      if (s.step !== 'review' || !s.current || s.current.hit || s.passes >= MAX_PASSES) return s;
      return {
        ...s, step: 'pass', depthMm: 0, current: undefined, bloodLossMl: s.bloodLossMl + 10,
        complications: [...s.complications, { text: `Pass ${s.passes} withdrawn without CSF: each extra pass raises haemorrhage risk.`, penalty: 10 }],
      };
    case 'newProcedure':
      return { ...initialSession(), attempts: s.attempts, showTarget: s.showTarget };
    case 'toggleTarget':
      return { ...s, showTarget: !s.showTarget };
  }
}

function perpendicular(n?: Vec3): Aim {
  if (!n || n[2] >= -0.2) return STRAIGHT_DOWN;
  return { tx: n[0] / -n[2], ty: n[1] / -n[2] };
}
