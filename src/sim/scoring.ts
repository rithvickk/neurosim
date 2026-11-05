import {
  type Vec3, angleBetweenDeg, clamp, closestPointOnSegment, distance, dot, normalize, sub,
} from '../core/math';
import { type Volume, sampleNearest } from '../core/volume';
import type { CaseManifest, Side } from './caseTypes';
import { catheterTip } from './trajectory';

/** Where the catheter tip ended up. */
export type TipRegion = 'ipsilateral-ventricle' | 'third-ventricle' | 'contralateral-ventricle' | 'parenchyma' | 'outside-brain';

/**
 * Kakarla grade (Kakarla et al., Neurosurgery 2008), adapted:
 *   1 = optimal: tip in ipsilateral frontal horn / foramen of Monro / 3rd ventricle
 *   2 = functional but suboptimal: contralateral ventricle or non-eloquent parenchyma
 *   3 = suboptimal: eloquent tissue or non-target space
 * NOTE: eloquent cortex is not modelled yet; parenchyma is graded 2 and
 * outside-brain is graded 3. Add an eloquence atlas to refine (see docs).
 */
export type KakarlaGrade = 1 | 2 | 3;

export interface ScoringConfig {
  maxTipErrorMm: number;
  maxAngleErrorDeg: number;
  maxEntryErrorMm: number;
  weights: { tip: number; angle: number; entry: number };
  /** Score ceiling when the tip is not in a grade-1 location. */
  missCap: number;
  /** Minimum error (mm) before a directional hint is shown. */
  hintThresholdMm: number;
}

export const DEFAULT_SCORING: ScoringConfig = {
  maxTipErrorMm: 30,
  maxAngleErrorDeg: 20,
  maxEntryErrorMm: 25,
  weights: { tip: 0.6, angle: 0.25, entry: 0.15 },
  missCap: 49,
  hintThresholdMm: 3,
};

export interface AttemptInput {
  entry: Vec3;
  direction: Vec3;
  depthMm: number;
}

export interface AttemptResult {
  input: AttemptInput;
  tip: Vec3;
  tipToTargetMm: number;
  /** Closest the catheter shaft came to the target. */
  closestApproachMm: number;
  /** Angle between the student's direction and the ideal direction from THEIR entry. */
  angleErrorDeg: number;
  entryErrorMm: number;
  /** Signed errors of the tip relative to the target (positive = too lateral / anterior / deep). */
  errors: { lateralMm: number; anteriorMm: number; depthMm: number };
  region: TipRegion;
  grade: KakarlaGrade;
  hit: boolean;
  crossesMidline: boolean;
  score: number;
  feedback: string[];
}

export type TipClassifier = (p: Vec3) => TipRegion;

export function makeTipClassifier(mask: Volume, manifest: CaseManifest, image: Volume, brainThreshold?: number): TipClassifier {
  const labels = manifest.ventricleLabels!;
  const ipsi = new Set(manifest.side === 'right' ? labels.right : labels.left);
  const contra = new Set(manifest.side === 'right' ? labels.left : labels.right);
  const other = new Set(labels.other);
  const thr = brainThreshold ?? image.displayRange.min + 0.15 * (image.displayRange.max - image.displayRange.min);
  return (p) => {
    const l = sampleNearest(mask, p);
    if (ipsi.has(l)) return 'ipsilateral-ventricle';
    if (other.has(l)) return 'third-ventricle';
    if (contra.has(l)) return 'contralateral-ventricle';
    // Crude brain test on intensity; replace with a brain mask for real cases.
    return sampleNearest(image, p) > thr ? 'parenchyma' : 'outside-brain';
  };
}

function gradeFor(region: TipRegion): KakarlaGrade {
  switch (region) {
    case 'ipsilateral-ventricle':
    case 'third-ventricle':
      return 1;
    case 'contralateral-ventricle':
    case 'parenchyma':
      return 2;
    default:
      return 3;
  }
}

export interface ScoringContext {
  kocher: Vec3;
  target: Vec3;
  side: Side;
  midlineX: number;
  classify: TipClassifier;
}

export function scoreAttempt(input: AttemptInput, ctx: ScoringContext, cfg: ScoringConfig = DEFAULT_SCORING): AttemptResult {
  const dir = normalize(input.direction);
  const tip = catheterTip(input.entry, dir, input.depthMm);
  const sideSign = ctx.side === 'right' ? 1 : -1;

  const tipToTargetMm = distance(tip, ctx.target);
  const closestApproachMm = distance(ctx.target, closestPointOnSegment(ctx.target, input.entry, tip));
  const angleErrorDeg = angleBetweenDeg(dir, sub(ctx.target, input.entry));
  const entryErrorMm = distance(input.entry, ctx.kocher);

  const lateralMm = sideSign * (tip[0] - ctx.midlineX) - sideSign * (ctx.target[0] - ctx.midlineX);
  const anteriorMm = tip[1] - ctx.target[1];
  const depthMm = input.depthMm - dot(sub(ctx.target, input.entry), dir);

  const region = ctx.classify(tip);
  const grade = gradeFor(region);
  const hit = grade === 1;
  const crossesMidline = Math.sign(input.entry[0] - ctx.midlineX) !== Math.sign(tip[0] - ctx.midlineX);

  const part = (err: number, max: number) => clamp(1 - err / max, 0, 1);
  let score = 100 * (
    cfg.weights.tip * part(tipToTargetMm, cfg.maxTipErrorMm) +
    cfg.weights.angle * part(angleErrorDeg, cfg.maxAngleErrorDeg) +
    cfg.weights.entry * part(entryErrorMm, cfg.maxEntryErrorMm)
  );
  if (!hit) score = Math.min(score, cfg.missCap);
  score = Math.round(score);

  const feedback = buildFeedback({ entryErrorMm, input, ctx, lateralMm, anteriorMm, depthMm, region, crossesMidline }, cfg);

  return {
    input, tip, tipToTargetMm, closestApproachMm, angleErrorDeg, entryErrorMm,
    errors: { lateralMm, anteriorMm, depthMm }, region, grade, hit, crossesMidline, score, feedback,
  };
}

function buildFeedback(
  r: {
    entryErrorMm: number; input: AttemptInput; ctx: ScoringContext;
    lateralMm: number; anteriorMm: number; depthMm: number; region: TipRegion; crossesMidline: boolean;
  },
  cfg: ScoringConfig,
): string[] {
  const out: string[] = [];
  const t = cfg.hintThresholdMm;
  const mm = (v: number) => `${Math.abs(v).toFixed(0)} mm`;

  if (r.region === 'ipsilateral-ventricle' || r.region === 'third-ventricle') out.push('Tip is in the ventricular system: CSF would drain.');
  else if (r.region === 'contralateral-ventricle') out.push('Tip is in the opposite lateral ventricle: functional, but you crossed the septum.');
  else if (r.region === 'parenchyma') out.push('Tip is in brain tissue: no CSF return. This would need another pass.');
  else out.push('Tip is outside the brain.');

  if (r.crossesMidline) out.push('The catheter crossed the midline. Aim less medially.');

  if (r.entryErrorMm > 10) {
    const sideSign = r.ctx.side === 'right' ? 1 : -1;
    const dLat = sideSign * (r.input.entry[0] - r.ctx.kocher[0]);
    const dAnt = r.input.entry[1] - r.ctx.kocher[1];
    const parts: string[] = [];
    if (Math.abs(dAnt) > 5) parts.push(`${mm(dAnt)} too ${dAnt > 0 ? 'anterior' : 'posterior'}`);
    if (Math.abs(dLat) > 5) parts.push(`${mm(dLat)} too ${dLat > 0 ? 'lateral' : 'medial'}`);
    out.push(`Entry is ${r.entryErrorMm.toFixed(0)} mm from Kocher's point${parts.length ? ` (${parts.join(', ')})` : ''}.`);
  }

  if (Math.abs(r.lateralMm) > t) out.push(`Tip is ${mm(r.lateralMm)} too ${r.lateralMm > 0 ? 'lateral: aim more toward the medial canthus' : 'medial: aim less medially'}.`);
  if (Math.abs(r.anteriorMm) > t) out.push(`Tip is ${mm(r.anteriorMm)} too ${r.anteriorMm > 0 ? 'anterior: aim more toward the tragus' : 'posterior: aim more anteriorly'}.`);
  if (Math.abs(r.depthMm) > t) out.push(`Catheter is ${mm(r.depthMm)} too ${r.depthMm > 0 ? 'deep' : 'shallow'}.`);
  return out;
}
