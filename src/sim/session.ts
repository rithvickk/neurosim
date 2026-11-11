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
  /** Entry point on the scalp (RAS mm). */
  entry?: Vec3;
  /** Inward scalp normal at the entry: orients the burr hole and the perpendicular default aim. */
  entryNormal?: Vec3;
  aim: Aim;
  depthMm: number;
  showTarget: boolean;
  current?: AttemptResult;
  attempts: AttemptResult[];
}

export type SessionAction =
  | { type: 'setEntry'; entry: Vec3; normal?: Vec3 }
  | { type: 'confirmEntry'; aim?: Aim }
  | { type: 'setAim'; aim: Aim }
  | { type: 'setDepth'; depthMm: number }
  | { type: 'submit'; result: AttemptResult }
  | { type: 'retry' }
  | { type: 'toggleTarget' };

export const DEFAULT_DEPTH_MM = 65;

export function initialSession(): SessionState {
  return { phase: 'entry', aim: STRAIGHT_DOWN, depthMm: DEFAULT_DEPTH_MM, showTarget: false, attempts: [] };
}

export function sessionReducer(s: SessionState, a: SessionAction): SessionState {
  switch (a.type) {
    case 'setEntry':
      return s.phase === 'entry' ? { ...s, entry: a.entry, entryNormal: a.normal } : s;
    case 'confirmEntry':
      if (s.phase !== 'entry' || !s.entry) return s;
      return { ...s, phase: 'aim', aim: a.aim ?? STRAIGHT_DOWN };
    case 'setAim':
      return s.phase === 'aim' ? { ...s, aim: a.aim } : s;
    case 'setDepth':
      return s.phase === 'aim' ? { ...s, depthMm: a.depthMm } : s;
    case 'submit':
      if (s.phase !== 'aim') return s;
      return { ...s, phase: 'result', current: a.result, attempts: [...s.attempts, a.result] };
    case 'retry':
      return { ...s, phase: 'entry', entry: undefined, entryNormal: undefined, aim: STRAIGHT_DOWN, depthMm: DEFAULT_DEPTH_MM, current: undefined };
    case 'toggleTarget':
      return { ...s, showTarget: !s.showTarget };
  }
}
