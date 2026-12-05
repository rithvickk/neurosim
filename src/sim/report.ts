import type { AttemptResult } from './scoring';

/** One CSV column: header text and how to read it from an attempt. */
const COLUMNS: [string, (a: AttemptResult, i: number) => string | number | boolean][] = [
  ['attempt', (_, i) => i + 1],
  ['csf_obtained', (a) => a.hit],
  ['attempt_score', (a) => a.score],
  ['kakarla_grade', (a) => a.grade],
  ['tip_to_target_mm', (a) => a.tipToTargetMm.toFixed(1)],
  ['closest_approach_mm', (a) => a.closestApproachMm.toFixed(1)],
  ['angle_error_deg', (a) => a.angleErrorDeg.toFixed(1)],
  ['entry_error_mm', (a) => a.entryErrorMm.toFixed(1)],
  ['lateral_error_mm', (a) => a.errors.lateralMm.toFixed(1)],
  ['anterior_error_mm', (a) => a.errors.anteriorMm.toFixed(1)],
  ['depth_error_mm', (a) => a.errors.depthMm.toFixed(1)],
  ['catheter_depth_mm', (a) => a.input.depthMm.toFixed(0)],
  ['tip_location', (a) => a.tipStructure ?? a.region],
  ['crosses_midline', (a) => a.crossesMidline],
  ['path', (a) => a.traversed.join(' > ')],
  ['feedback', (a) => a.feedback.join(' | ')],
];

/** Quote a field when it contains a comma, quote or line break (RFC 4180). */
function csvField(v: string | number | boolean): string {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The session's attempts as CSV, one row per catheter pass, for students to keep or hand to an instructor. */
export function attemptsToCsv(attempts: AttemptResult[]): string {
  const rows = [COLUMNS.map(([h]) => h), ...attempts.map((a, i) => COLUMNS.map(([, get]) => csvField(get(a, i))))];
  return rows.map((r) => r.join(',')).join('\r\n') + '\r\n';
}
