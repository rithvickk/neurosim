import type { Vec3 } from '../core/math';
import type { AttemptResult } from './scoring';
import { type Aim, STRAIGHT_DOWN } from './trajectory';

/**
 * Attempt flow:  entry → aim → result → (retry) → entry ...
 * Kept as a pure reducer so it is easy to test and to extend
 * (e.g. adding a "drill" or "CSF return" step later).
 */
export type Phase = 'entry' | 'aim' | 'result';

export interface SessionState {
  phase: Phase;
  /** Entry coordinates chosen in each view; z is snapped to the scalp. */
  entryX?: number;
  entryY?: number;
  entry?: Vec3;
  aim: Aim;
  depthMm: number;
  sagittalX: number;
  coronalY: number;
  showTarget: boolean;
  current?: AttemptResult;
  attempts: AttemptResult[];
}

export type SessionAction =
  | { type: 'setEntry'; x?: number; y?: number; entry?: Vec3 }
  | { type: 'confirmEntry' }
  | { type: 'setAim'; aim: Aim }
  | { type: 'setDepth'; depthMm: number }
  | { type: 'submit'; result: AttemptResult }
  | { type: 'retry' }
  | { type: 'setSlice'; sagittalX?: number; coronalY?: number }
  | { type: 'toggleTarget' };

export const DEFAULT_DEPTH_MM = 65;

export function initialSession(sagittalX: number, coronalY: number): SessionState {
  return { phase: 'entry', aim: STRAIGHT_DOWN, depthMm: DEFAULT_DEPTH_MM, sagittalX, coronalY, showTarget: false, attempts: [] };
}

export function sessionReducer(s: SessionState, a: SessionAction): SessionState {
  switch (a.type) {
    case 'setEntry':
      if (s.phase !== 'entry') return s;
      return { ...s, entryX: a.x ?? s.entryX, entryY: a.y ?? s.entryY, entry: a.entry ?? s.entry };
    case 'confirmEntry':
      if (s.phase !== 'entry' || s.entryX === undefined || s.entryY === undefined || !s.entry) return s;
      return { ...s, phase: 'aim', aim: STRAIGHT_DOWN };
    case 'setAim':
      return s.phase === 'aim' ? { ...s, aim: a.aim } : s;
    case 'setDepth':
      return s.phase === 'aim' ? { ...s, depthMm: a.depthMm } : s;
    case 'submit':
      if (s.phase !== 'aim') return s;
      return { ...s, phase: 'result', current: a.result, attempts: [...s.attempts, a.result] };
    case 'retry':
      return { ...s, phase: 'entry', entryX: undefined, entryY: undefined, entry: undefined, aim: STRAIGHT_DOWN, depthMm: DEFAULT_DEPTH_MM, current: undefined };
    case 'setSlice':
      return { ...s, sagittalX: a.sagittalX ?? s.sagittalX, coronalY: a.coronalY ?? s.coronalY };
    case 'toggleTarget':
      return { ...s, showTarget: !s.showTarget };
  }
}
