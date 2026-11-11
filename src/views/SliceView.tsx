import { useEffect, useMemo, useRef, useState } from 'react';
import type { Vec3 } from '../core/math';
import { type Volume, sampleTrilinear, worldBounds } from '../core/volume';
import {
  type Plane, type Viewport, extentCenter, fitViewport, fromScreen, planeExtent, planeToWorld, toScreen,
  worldToPlane, zoomViewport,
} from './viewGeometry';

export type Overlay =
  | { kind: 'line'; a: Vec3; b: Vec3; color: string; width?: number; dash?: number[] }
  | { kind: 'point'; p: Vec3; color: string; radius?: number; label?: string };

export interface PointerEventWorld {
  type: 'down' | 'move' | 'up';
  world: Vec3;
  pressed: boolean;
}

export interface DisplayWindow { min: number; max: number }

interface Props {
  volume: Volume;
  plane: Plane;
  /** x (mm) for sagittal, y (mm) for coronal. */
  slicePos: number;
  window: DisplayWindow;
  overlays: Overlay[];
  title: string;
  cursor?: string;
  onPointer?: (e: PointerEventWorld) => void;
  onScroll?: (deltaMm: number) => void;
  onHover?: (world: Vec3 | null) => void;
  onWindowChange?: (w: DisplayWindow) => void;
}

type Drag =
  | { kind: 'tool' }
  | { kind: 'window'; x: number; y: number; start: DisplayWindow }
  | { kind: 'pan'; x: number; y: number; start: [number, number] };

/**
 * One slice, sampled in WORLD space (trilinear) so anisotropic and rotated
 * scans display with true millimetre geometry.
 *
 * Mouse (PACS-style):
 *   left drag       tool (place entry / aim)
 *   right drag      window / level (horizontal = width, vertical = level)
 *   middle drag     pan
 *   wheel           move slice;  ctrl + wheel  zoom at cursor
 *   double-click    reset zoom
 *
 * Rendering is split into: sample (expensive, on slice/zoom change) → cached
 * Float32 buffer → grey mapping (cheap, on window change) → overlay canvas.
 */
export function SliceView(p: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLCanvasElement>(null);
  const ovRef = useRef<HTMLCanvasElement>(null);
  const samples = useRef<{ buf: Float32Array; W: number; H: number } | null>(null);
  const drag = useRef<Drag | null>(null);
  const [size, setSize] = useState({ w: 400, h: 400 });
  const [sampleVersion, setSampleVersion] = useState(0);

  const extent = useMemo(() => planeExtent(p.plane, worldBounds(p.volume)), [p.plane, p.volume]);
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState<[number, number]>(() => extentCenter(extent));
  useEffect(() => { setZoom(1); setCenter(extentCenter(extent)); }, [extent]);

  const vp: Viewport = useMemo(
    () => zoomViewport(fitViewport(extent, size.w, size.h), size.w, size.h, zoom, center),
    [extent, size, zoom, center],
  );

  useEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(([e]) => {
      setSize({ w: Math.max(100, Math.floor(e.contentRect.width)), h: Math.max(100, Math.floor(e.contentRect.height)) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 1. Sample the volume into a float buffer.
  useEffect(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.floor(size.w * dpr), H = Math.floor(size.h * dpr);
    const buf = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const [u, v] = fromScreen(vp, x / dpr, y / dpr);
        buf[y * W + x] = sampleTrilinear(p.volume, planeToWorld(p.plane, u, v, p.slicePos));
      }
    }
    samples.current = { buf, W, H };
    setSampleVersion((n) => n + 1);
  }, [p.volume, p.plane, p.slicePos, vp, size]);

  // 2. Map samples to grey through the display window.
  useEffect(() => {
    const s = samples.current;
    if (!s) return;
    const c = imgRef.current!;
    c.width = s.W; c.height = s.H;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(s.W, s.H);
    const lo = p.window.min, k = 255 / (p.window.max - p.window.min || 1);
    for (let i = 0; i < s.buf.length; i++) {
      const g = (s.buf[i] - lo) * k;
      const o = i * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = g < 0 ? 0 : g > 255 ? 255 : g;
      img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, [sampleVersion, p.window.min, p.window.max]);

  // 3. Overlays.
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

    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '600 13px system-ui, sans-serif';
    const [left, right] = p.plane === 'sagittal' ? ['A', 'P'] : ['R', 'L'];
    ctx.fillText(left, 8, size.h / 2); ctx.fillText(right, size.w - 18, size.h / 2);
    ctx.fillText('S', size.w / 2 - 4, 18);
    // Scale bar: 1 cm
    const px = 10 * vp.scale;
    ctx.fillRect(size.w - 16 - px, size.h - 16, px, 2);
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText('1 cm', size.w - 16 - px, size.h - 22);
  }, [p.overlays, p.plane, vp, size]);

  // Wheel must be non-passive to preventDefault page scroll.
  const wheelState = useRef({ vp, zoom, onScroll: p.onScroll });
  wheelState.current = { vp, zoom, onScroll: p.onScroll };
  useEffect(() => {
    const el = ovRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { vp: v, zoom: z, onScroll } = wheelState.current;
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect();
        const sx = e.clientX - r.left, sy = e.clientY - r.top;
        const [u, w] = fromScreen(v, sx, sy);
        const nz = Math.min(8, Math.max(1, z * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
        const newScale = (v.scale / z) * nz;
        // Keep the point under the cursor fixed.
        setZoom(nz);
        setCenter([u - (sx - r.width / 2) / newScale, w - (sy - r.height / 2) / newScale]);
      } else {
        onScroll?.(e.deltaY > 0 ? -1 : 1);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const local = (e: React.PointerEvent) => {
    const r = (e.target as HTMLElement).getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };
  const toWorld = (e: React.PointerEvent): Vec3 => {
    const [u, v] = fromScreen(vp, ...local(e));
    return planeToWorld(p.plane, u, v, p.slicePos);
  };

  const onDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    if (e.button === 2) drag.current = { kind: 'window', x: e.clientX, y: e.clientY, start: p.window };
    else if (e.button === 1) drag.current = { kind: 'pan', x: e.clientX, y: e.clientY, start: center };
    else {
      drag.current = { kind: 'tool' };
      p.onPointer?.({ type: 'down', world: toWorld(e), pressed: true });
    }
  };

  const onMove = (e: React.PointerEvent) => {
    const w = toWorld(e);
    p.onHover?.(w);
    const d = drag.current;
    if (d?.kind === 'window') {
      const range = d.start.max - d.start.min;
      const sens = range / 250;
      const width = Math.max(range * 0.02, range + (e.clientX - d.x) * sens);
      const level = (d.start.max + d.start.min) / 2 + (e.clientY - d.y) * sens * 0.5;
      p.onWindowChange?.({ min: level - width / 2, max: level + width / 2 });
    } else if (d?.kind === 'pan') {
      setCenter([d.start[0] - (e.clientX - d.x) / vp.scale, d.start[1] - (e.clientY - d.y) / vp.scale]);
    } else {
      p.onPointer?.({ type: 'move', world: w, pressed: d?.kind === 'tool' });
    }
  };

  const onUp = (e: React.PointerEvent) => {
    const wasTool = drag.current?.kind === 'tool';
    drag.current = null;
    if (wasTool) p.onPointer?.({ type: 'up', world: toWorld(e), pressed: false });
  };

  return (
    <figure className="slice-view">
      <figcaption>
        {p.title}
        <span className="slice-pos">
          {p.plane === 'sagittal' ? 'x' : 'y'} = {p.slicePos.toFixed(0)} mm{zoom > 1 ? ` · ${zoom.toFixed(1)}×` : ''}
        </span>
      </figcaption>
      <div className="slice-canvas-wrap" ref={wrapRef}>
        <canvas ref={imgRef} className="slice-canvas" style={{ width: size.w, height: size.h }} />
        <canvas
          ref={ovRef}
          className="slice-canvas"
          style={{ width: size.w, height: size.h, cursor: p.cursor ?? 'crosshair' }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerLeave={() => p.onHover?.(null)}
          onContextMenu={(e) => e.preventDefault()}
          onDoubleClick={() => { setZoom(1); setCenter(extentCenter(extent)); }}
          onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); /* stop middle-click autoscroll */ }}
        />
      </div>
    </figure>
  );
}
