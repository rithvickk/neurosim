import type { Vec3 } from '../core/math';
import type { Volume } from '../core/volume';

export type Side = 'right' | 'left';

/**
 * case.json — one patient case. All coordinates are RAS+ world millimetres
 * in the space of the image file. See docs/DATA.md for how to produce one.
 */
export interface CaseManifest {
  id: string;
  title: string;
  description?: string;
  /** e.g. "MRI T1" or "CT". If it contains "CT", CT window presets (HU) are offered. */
  modality: string;
  /** Paths relative to the case.json location. */
  image: string;
  /** Whole-brain label map (SynthSeg / FreeSurfer aseg labels by default). */
  segmentation: string;
  /** Side of the planned EVD (right/non-dominant is standard). */
  side: Side;
  /** x coordinate (mm) of the midsagittal plane. */
  midlineX: number;
  landmarks: {
    /** Ideal entry: Kocher's point on the scalp surface. */
    kocher: Vec3;
    /** Target: ipsilateral foramen of Monro. */
    target: Vec3;
    nasion?: Vec3;
  };
  /** Label values. Defaults match SynthSeg / FreeSurfer aseg. */
  labels?: LabelScheme;
  /** Default slice positions (mm). */
  views?: { sagittalX?: number; coronalY?: number };
  /** Intensity above which a voxel counts as scalp when snapping the entry point. */
  scalpThreshold?: number;
  /** Required for licensed datasets (e.g. MNI, IXI). Displayed in the footer. */
  attribution?: string;
}

export interface LabelScheme {
  ventricleRight: number[];
  ventricleLeft: number[];
  /** 3rd/4th ventricle: grade-1 if the tip lands here. */
  ventricleOther: number[];
  /** Deep structures where a tip is graded 3 and which trigger a warning when crossed. */
  eloquent: number[];
  /** Non-target CSF (e.g. extra-axial / cisterns): tip here is graded 3. */
  nonTargetCsf: number[];
  /** Human-readable names for reporting the structures the catheter passed through. */
  names: Record<number, string>;
}

/** FreeSurfer LUT subset produced by SynthSeg (without --parc). */
export const FREESURFER_LABELS: LabelScheme = {
  ventricleRight: [43, 44],
  ventricleLeft: [4, 5],
  ventricleOther: [14, 15],
  eloquent: [10, 49, 11, 50, 12, 51, 13, 52, 16, 17, 53, 18, 54, 28, 60],
  nonTargetCsf: [24],
  names: {
    2: 'L cerebral white matter', 41: 'R cerebral white matter',
    3: 'L cerebral cortex', 42: 'R cerebral cortex',
    4: 'L lateral ventricle', 43: 'R lateral ventricle',
    5: 'L temporal horn', 44: 'R temporal horn',
    7: 'L cerebellar white matter', 46: 'R cerebellar white matter',
    8: 'L cerebellar cortex', 47: 'R cerebellar cortex',
    10: 'L thalamus', 49: 'R thalamus',
    11: 'L caudate', 50: 'R caudate',
    12: 'L putamen', 51: 'R putamen',
    13: 'L pallidum', 52: 'R pallidum',
    14: '3rd ventricle', 15: '4th ventricle', 16: 'brainstem',
    17: 'L hippocampus', 53: 'R hippocampus',
    18: 'L amygdala', 54: 'R amygdala',
    24: 'extra-axial CSF',
    26: 'L accumbens', 58: 'R accumbens',
    28: 'L ventral diencephalon', 60: 'R ventral diencephalon',
  },
};

export interface LoadedCase {
  manifest: CaseManifest;
  image: Volume;
  segmentation: Volume;
  isPhantom: boolean;
}
