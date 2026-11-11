import {
  type Vec3, add, angleBetweenDeg, clamp, closestPointOnSegment, distance, dot, normalize, scale, sub,
} from '../core/math';
import { type Volume, sampleNearest } from '../core/volume';
import type { LabelScheme, Side } from './caseTypes';
import { catheterTip } from './trajectory';

/** Where the catheter tip ended up. */
export type TipRegion =
  | 'ipsilateral-ventricle' | 'third-ventricle' | 'contralateral-ventricle'
  | 'parenchyma' | 'eloquent' | 'non-target-csf' | 'outside-brain';

/**
 * Kakarla grade (Kakarla et al., Neurosurgery 2008), adapted:
 *   1 = optimal: tip in ipsilateral frontal horn / foramen of Monro / 3rd ventricle
 *   2 = functional but suboptimal: contralateral ventricle or non-eloquent parenchyma
 *   3 = suboptimal: eloquent tissue or non-target space
 * Eloquent = deep nuclei / brainstem from the segmentation. Eloquent CORTEX
 * (motor strip, language areas) is not modelled yet: it needs a cortical
 * parcellation (SynthSeg --parc) and is a planned refinement.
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
  /** Name of the structure the tip is in (from the segmentation), if known. */
  tipStructure?: string;
  /** Structures crossed along the shaft, entry → tip, consecutive duplicates removed. */
  traversed: string[];
  /** Eloquent structures crossed by the shaft (not counting the tip). */
  eloquentCrossed: string[];
  grade: KakarlaGrade;
  hit: boolean;
  crossesMidline: boolean;
  score: number;
  feedback: string[];
}

export interface TipClassifier {
  region: (p: Vec3) => TipRegion;
  /** Segmentation label at p (0 = background). */
  label: (p: Vec3) => number;
  name: (label: number) => string | undefined;
  isEloquent: (label: number) => boolean;
}

/**
 * Build a classifier from any label source: a segmentation volume
 * (volumeLabeler) or closed anatomical meshes (anatomy/meshClassifier).
 */
export function makeTipClassifier(labelAt: (p: Vec3) => number, src: { side: Side; labels: LabelScheme }): TipClassifier {
  const L = src.labels;
  const ipsi = new Set(src.side === 'right' ? L.ventricleRight : L.ventricleLeft);
  const contra = new Set(src.side === 'right' ? L.ventricleLeft : L.ventricleRight);
  const other = new Set(L.ventricleOther);
  const eloquent = new Set(L.eloquent);
  const csf = new Set(L.nonTargetCsf);
  return {
    label: labelAt,
    name: (l) => L.names[l],
    isEloquent: (l) => eloquent.has(l),
    region: (p) => {
      const l = labelAt(p);
      if (ipsi.has(l)) return 'ipsilateral-ventricle';
      if (other.has(l)) return 'third-ventricle';
      if (contra.has(l)) return 'contralateral-ventricle';
      if (eloquent.has(l)) return 'eloquent';
      if (csf.has(l)) return 'non-target-csf';
      return l === 0 ? 'outside-brain' : 'parenchyma';
    },
  };
}

export const volumeLabeler = (segmentation: Volume) => (p: Vec3) => sampleNearest(segmentation, p);

/** Sample the segmentation every `stepMm` along the shaft. */
function traverse(entry: Vec3, dir: Vec3, depthMm: number, c: TipClassifier, stepMm = 1) {
  const traversed: string[] = [];
  const eloquent = new Set<string>();
  let last = -1;
  for (let d = 0; d <= depthMm; d += stepMm) {
    const l = c.label(add(entry, scale(dir, d)));
    if (l === 0 || l === last) { last = l; continue; }
    last = l;
    const n = c.name(l) ?? `label ${l}`;
    traversed.push(n);
    if (c.isEloquent(l) && d < depthMm - stepMm) eloquent.add(n);
  }
  return { traversed, eloquentCrossed: [...eloquent] };
}

function gradeFor(region: TipRegion): KakarlaGrade {
  switch (region) {
    case 'ipsilateral-ventricle':
    case 'third-ventricle':
      return 1;
    case 'contralateral-ventricle':
    case 'parenchyma':
      return 2;
    // eloquent, non-target CSF, outside brain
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

  const region = ctx.classify.region(tip);
  const tipLabel = ctx.classify.label(tip);
  const tipStructure = tipLabel ? ctx.classify.name(tipLabel) : undefined;
  const { traversed, eloquentCrossed } = traverse(input.entry, dir, input.depthMm, ctx.classify);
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

  const feedback = buildFeedback(
    { entryErrorMm, input, ctx, lateralMm, anteriorMm, depthMm, region, tipStructure, eloquentCrossed, crossesMidline }, cfg);

  return {
    input, tip, tipToTargetMm, closestApproachMm, angleErrorDeg, entryErrorMm,
    errors: { lateralMm, anteriorMm, depthMm }, region, tipStructure, traversed, eloquentCrossed,
    grade, hit, crossesMidline, score, feedback,
  };
}

function buildFeedback(
  r: {
    entryErrorMm: number; input: AttemptInput; ctx: ScoringContext;
    lateralMm: number; anteriorMm: number; depthMm: number; region: TipRegion;
    tipStructure?: string; eloquentCrossed: string[]; crossesMidline: boolean;
  },
  cfg: ScoringConfig,
): string[] {
  const out: string[] = [];
  const t = cfg.hintThresholdMm;
  const mm = (v: number) => `${Math.abs(v).toFixed(0)} mm`;

  if (r.region === 'ipsilateral-ventricle' || r.region === 'third-ventricle') out.push('Tip is in the ventricular system: CSF would drain.');
  else if (r.region === 'contralateral-ventricle') out.push('Tip is in the opposite lateral ventricle: functional, but you crossed the septum.');
  else if (r.region === 'parenchyma') out.push(`Tip is in ${r.tipStructure ?? 'brain tissue'}: no CSF return. This would need another pass.`);
  else if (r.region === 'eloquent') out.push(`Tip is in the ${r.tipStructure ?? 'deep grey matter'}: an eloquent structure. High risk of deficit.`);
  else if (r.region === 'non-target-csf') out.push('Tip is in extra-axial CSF, not the ventricle: the catheter is too shallow or off target.');
  else out.push('Tip is outside the brain.');

  if (r.eloquentCrossed.length) out.push(`The shaft passed through the ${r.eloquentCrossed.join(', ')}.`);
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
