import { useEffect, useMemo, useRef, useState } from 'react';
import type { Vec3 } from '../core/math';
import { type Volume, sampleTrilinear, worldBounds } from '../core/volume';
import {
  type Plane, type Viewport, fitViewport, fromScreen, planeExtent, planeToWorld, toScreen, worldToPlane,
} from './viewGeometry';

export type Overlay =
  | { kind: 'line'; a: Vec3; b: Vec3; color: string; width?: number; dash?: number[] }
  | { kind: 'point'; p: Vec3; color: string; radius?: number; label?: string };

export interface PointerEventWorld {
  type: 'down' | 'move' | 'up';
  world: Vec3;
  pressed: boolean;
}

interface Props {
  volume: Volume;
  plane: Plane;
  /** x (mm) for sagittal, y (mm) for coronal. */
  slicePos: number;
  window: { min: number; max: number };
  overlays: Overlay[];
  title: string;
  cursor?: string;
  onPointer?: (e: PointerEventWorld) => void;
  onScroll?: (deltaMm: number) => void;
  onHover?: (world: Vec3 | null) => void;
}

/**
 * Renders one oblique-safe slice by sampling the volume in WORLD space
 * (trilinear), so anisotropic voxels and rotated scans display with true
 * millimetre geometry. Two stacked canvases: image (expensive, re-rendered on
 * slice change) and overlay (cheap, re-rendered on every interaction).
 */
export function SliceView(p: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLCanvasElement>(null);
  const ovRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 400, h: 400 });
  const pressed = useRef(false);

  const extent = useMemo(() => planeExtent(p.plane, worldBounds(p.volume)), [p.plane, p.volume]);
  const vp: Viewport = useMemo(() => fitViewport(extent, size.w, size.h), [extent, size]);

  useEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(([e]) => {
      const w = Math.max(100, Math.floor(e.contentRect.width));
      const h = Math.max(100, Math.floor(e.contentRect.height));
      setSize({ w, h });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Image layer
  useEffect(() => {
    const c = imgRef.current!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.floor(size.w * dpr), H = Math.floor(size.h * dpr);
    c.width = W; c.height = H;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(W, H);
    const lo = p.window.min, range = p.window.max - p.window.min || 1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const [u, v] = fromScreen(vp, x / dpr, y / dpr);
        const val = sampleTrilinear(p.volume, planeToWorld(p.plane, u, v, p.slicePos));
        const g = Math.max(0, Math.min(255, ((val - lo) / range) * 255));
        const o = (y * W + x) * 4;
        img.data[o] = img.data[o + 1] = img.data[o + 2] = g;
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [p.volume, p.plane, p.slicePos, p.window.min, p.window.max, vp, size]);

  // Overlay layer
  useEffect(() => {
    const c = ovRef.current!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.floor(size.w * dpr); c.height = Math.floor(size.h * dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    const S = (w: Vec3) => toScreen(vp, ...worldToPlane(p.plane, w));

    for (const o of p.overlays) {
      ctx.strokeStyle = ctx.fillStyle = o.color;
      if (o.kind === 'line') {
        const [x1, y1] = S(o.a), [x2, y2] = S(o.b);
        ctx.lineWidth = o.width ?? 2;
        ctx.setLineDash(o.dash ?? []);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      } else {
        const [x, y] = S(o.p);
        ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(x, y, o.radius ?? 4, 0, Math.PI * 2); ctx.fill();
        if (o.label) { ctx.font = '12px system-ui, sans-serif'; ctx.fillText(o.label, x + 7, y - 7); }
      }
    }

    // Orientation labels
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '600 13px system-ui, sans-serif';
    const [left, right] = p.plane === 'sagittal' ? ['A', 'P'] : ['R', 'L'];
    ctx.fillText(left, 8, size.h / 2); ctx.fillText(right, size.w - 18, size.h / 2);
    ctx.fillText('S', size.w / 2 - 4, 18);
  }, [p.overlays, p.plane, vp, size]);

  // Wheel must be non-passive to preventDefault page scroll.
  useEffect(() => {
    const el = ovRef.current!;
    const onWheel = (e: WheelEvent) => { e.preventDefault(); p.onScroll?.(e.deltaY > 0 ? -1 : 1); };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [p.onScroll]);

  const toWorld = (e: React.PointerEvent): Vec3 => {
    const r = (e.target as HTMLElement).getBoundingClientRect();
    const [u, v] = fromScreen(vp, e.clientX - r.left, e.clientY - r.top);
    return planeToWorld(p.plane, u, v, p.slicePos);
  };

  return (
    <figure className="slice-view">
      <figcaption>
        {p.title}
        <span className="slice-pos">{p.plane === 'sagittal' ? 'x' : 'y'} = {p.slicePos.toFixed(1)} mm · scroll to move</span>
      </figcaption>
      <div className="slice-canvas-wrap" ref={wrapRef}>
        <canvas ref={imgRef} className="slice-canvas" style={{ width: size.w, height: size.h }} />
        <canvas
          ref={ovRef}
          className="slice-canvas"
          style={{ width: size.w, height: size.h, cursor: p.cursor ?? 'crosshair' }}
          onPointerDown={(e) => {
            pressed.current = true;
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            p.onPointer?.({ type: 'down', world: toWorld(e), pressed: true });
          }}
          onPointerMove={(e) => {
            const w = toWorld(e);
            p.onHover?.(w);
            p.onPointer?.({ type: 'move', world: w, pressed: pressed.current });
          }}
          onPointerUp={(e) => { pressed.current = false; p.onPointer?.({ type: 'up', world: toWorld(e), pressed: false }); }}
          onPointerLeave={() => p.onHover?.(null)}
        />
      </div>
    </figure>
  );
}
