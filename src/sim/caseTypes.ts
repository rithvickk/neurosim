import type { Vec3 } from '../core/math';
import type { Volume } from '../core/volume';

export type Side = 'right' | 'left';

/**
 * case.json — one patient case. All coordinates are RAS+ world millimetres
 * in the space of the MRI file. See docs/DATA.md for how to produce one.
 */
export interface CaseManifest {
  id: string;
  title: string;
  description?: string;
  /** e.g. "MRI T1" or "CT". Shown in the UI. */
  modality: string;
  /** Paths relative to the case.json location. */
  image: string;
  ventricleMask: string;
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
  /** Mask label values. Defaults match SynthSeg / FreeSurfer aseg. */
  ventricleLabels?: { right: number[]; left: number[]; other: number[] };
  /** Default slice positions (mm). */
  views?: { sagittalX?: number; coronalY?: number };
  /** Intensity above which a voxel counts as scalp when snapping the entry point. */
  scalpThreshold?: number;
  /** Required for licensed datasets (e.g. MNI, IXI). Displayed in the footer. */
  attribution?: string;
}

export const FREESURFER_VENTRICLE_LABELS = {
  right: [43, 44], // Right-Lateral-Ventricle, Right-Inf-Lat-Vent
  left: [4, 5], // Left-Lateral-Ventricle, Left-Inf-Lat-Vent
  other: [14, 15], // 3rd-Ventricle, 4th-Ventricle
};

export interface LoadedCase {
  manifest: CaseManifest;
  image: Volume;
  mask: Volume;
  isPhantom: boolean;
}
