import type * as THREE from 'three';
import type { Vec3 } from '../core/math';
import type { Side } from '../sim/caseTypes';
import type { TipClassifier } from '../sim/scoring';

/** Visual layers the student can fade in and out. */
export type LayerId = 'skin' | 'skull' | 'brain' | 'ventricles' | 'deep';
export const LAYER_IDS: LayerId[] = ['skin', 'skull', 'brain', 'ventricles', 'deep'];

/**
 * A 3D patient: render geometry (in RAS+ millimetres, z up) plus everything
 * the scoring engine needs. Produced either procedurally (placeholder) or from
 * an imported anatomical model (public/models/<id>/model.json).
 */
export interface AnatomyModel {
  title: string;
  attribution?: string;
  /** True for the procedural stand-in. */
  isPlaceholder: boolean;
  side: Side;
  midlineX: number;
  landmarks: { kocher: Vec3; target: Vec3; nasion?: Vec3 };
  /** Whether kocher/target were provided; scoring is disabled until they are. */
  landmarksSet: boolean;
  layers: Record<LayerId, THREE.Object3D | null>;
  /** Scalp surface used to pick the entry point. */
  pickSurface: THREE.Mesh;
  /** A point inside the head, used to orient surface normals inward. */
  center: Vec3;
  classifier: TipClassifier;
  /** Optional anatomical guides: sutures, nasion, mid-pupillary line, 11 cm mark. */
  guides?: THREE.Object3D;
  /** Default camera target. */
  focus: Vec3;
}
