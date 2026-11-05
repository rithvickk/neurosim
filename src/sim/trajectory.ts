import { type Vec3, add, distance, normalize, scale, sub } from '../core/math';

/**
 * The catheter direction is built from the two 2D views:
 *   - sagittal view sets the anterior/posterior tilt  (ty = dy per mm of descent)
 *   - coronal view sets the medial/lateral tilt        (tx = dx per mm of descent)
 * Direction = normalize(tx, ty, -1). This mirrors the bedside rule of aiming
 * in two planes (toward the tragus in the sagittal plane, the medial canthus
 * in the coronal plane).
 */
export interface Aim {
  tx: number;
  ty: number;
}

export const STRAIGHT_DOWN: Aim = { tx: 0, ty: 0 };

export function aimToDirection(aim: Aim): Vec3 {
  return normalize([aim.tx, aim.ty, -1]);
}

export function directionToAim(dir: Vec3): Aim {
  if (dir[2] >= 0) throw new Error('Catheter must point inferiorly');
  return { tx: dir[0] / -dir[2], ty: dir[1] / -dir[2] };
}

/**
 * Update one component of the aim from a pointer position in one view.
 * Returns null if the pointer is not below the entry point (can't aim upward).
 */
export function aimFromPointer(entry: Vec3, pointer: Vec3, plane: 'sagittal' | 'coronal', current: Aim): Aim | null {
  const descent = entry[2] - pointer[2];
  if (descent < 2) return null;
  return plane === 'sagittal'
    ? { ...current, ty: (pointer[1] - entry[1]) / descent }
    : { ...current, tx: (pointer[0] - entry[0]) / descent };
}

export function catheterTip(entry: Vec3, dir: Vec3, depthMm: number): Vec3 {
  return add(entry, scale(dir, depthMm));
}

export function idealTrajectory(kocher: Vec3, target: Vec3) {
  return { entry: kocher, target, direction: normalize(sub(target, kocher)), depthMm: distance(kocher, target) };
}
