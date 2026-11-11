import type { Vec3 } from '../core/math';

export type Plane = 'sagittal' | 'coronal';

/**
 * Screen conventions (radiological):
 *   sagittal: anterior on screen-left, superior up      u = -y, v = -z
 *   coronal:  patient right on screen-left, superior up u = -x, v = -z
 * (u, v) are millimetres in the view plane; v grows downward like screen y.
 */
export function worldToPlane(plane: Plane, p: Vec3): [number, number] {
  return plane === 'sagittal' ? [-p[1], -p[2]] : [-p[0], -p[2]];
}

export function planeToWorld(plane: Plane, u: number, v: number, slicePos: number): Vec3 {
  return plane === 'sagittal' ? [slicePos, -u, -v] : [-u, slicePos, -v];
}

export interface Extent { uMin: number; uMax: number; vMin: number; vMax: number }

export function planeExtent(plane: Plane, bounds: { min: Vec3; max: Vec3 }): Extent {
  const a = worldToPlane(plane, bounds.min);
  const b = worldToPlane(plane, bounds.max);
  return { uMin: Math.min(a[0], b[0]), uMax: Math.max(a[0], b[0]), vMin: Math.min(a[1], b[1]), vMax: Math.max(a[1], b[1]) };
}

/** Maps plane-mm ↔ canvas CSS pixels, letterboxed to preserve aspect ratio. */
export interface Viewport { scale: number; offX: number; offY: number; extent: Extent }

export function fitViewport(extent: Extent, width: number, height: number): Viewport {
  const w = extent.uMax - extent.uMin, h = extent.vMax - extent.vMin;
  const scale = Math.min(width / w, height / h);
  return { scale, offX: (width - w * scale) / 2, offY: (height - h * scale) / 2, extent };
}

export const toScreen = (vp: Viewport, u: number, v: number): [number, number] =>
  [vp.offX + (u - vp.extent.uMin) * vp.scale, vp.offY + (v - vp.extent.vMin) * vp.scale];

export const fromScreen = (vp: Viewport, x: number, y: number): [number, number] =>
  [vp.extent.uMin + (x - vp.offX) / vp.scale, vp.extent.vMin + (y - vp.offY) / vp.scale];

/** Apply zoom (1 = fit) around a plane-mm centre. Zoom 1 with the extent centre equals the fitted viewport. */
export function zoomViewport(base: Viewport, width: number, height: number, zoom: number, center: [number, number]): Viewport {
  const scale = base.scale * zoom;
  return {
    scale,
    offX: width / 2 - (center[0] - base.extent.uMin) * scale,
    offY: height / 2 - (center[1] - base.extent.vMin) * scale,
    extent: base.extent,
  };
}

export const extentCenter = (e: Extent): [number, number] => [(e.uMin + e.uMax) / 2, (e.vMin + e.vMax) / 2];
