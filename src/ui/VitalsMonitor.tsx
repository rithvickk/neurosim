import { useEffect, useRef } from 'react';
import { type Vitals, abpWave, beatS, ecgWave, icpWave } from '../sim/vitals';

interface Props {
  vitals: Vitals;
  bloodLossMl: number;
}

const TRACES = [
  { key: 'ecg', color: '#3df27a', label: 'II' },
  { key: 'abp', color: '#ff5d5d', label: 'ABP' },
  { key: 'icp', color: '#59c8ff', label: 'ICP' },
] as const;

const SWEEP_PX_S = 55;

/**
 * Bedside monitor: three sweeping traces (ECG, arterial line, ICP) and the
 * numbers. Traces are drawn with a sweep bar, like a real monitor, from the
 * pure wave functions in sim/vitals.ts; the numbers come from props.
 */
export function VitalsMonitor({ vitals, bloodLossMl }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef(vitals);
  live.current = vitals;

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    let raf = 0;
    let last = performance.now();
    let x = 0; // sweep cursor in CSS px
    let beatPhase = 0;
    let bufs: Float32Array[] = [];
    let width = 0, height = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = canvas.getBoundingClientRect();
      width = Math.max(50, Math.floor(r.width));
      height = Math.max(50, Math.floor(r.height));
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bufs = TRACES.map(() => new Float32Array(width).fill(NaN));
      x = 0;
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const v = live.current;
      const px = SWEEP_PX_S * dt;
      const x0 = x;
      x += px;
      // Fill every column the cursor crossed with samples.
      for (let col = Math.floor(x0); col < Math.floor(x); col++) {
        const t = (col - x0) / SWEEP_PX_S;
        const phase = beatPhase + t / beatS(v.hr);
        const c = col % width;
        bufs[0][c] = ecgWave(phase);
        bufs[1][c] = abpWave(phase, v.sbp, v.dbp);
        bufs[2][c] = icpWave(phase, v.icp);
      }
      beatPhase += dt / beatS(v.hr);
      if (x >= width) x -= width;

      ctx.fillStyle = '#05070a';
      ctx.fillRect(0, 0, width, height);
      const rowH = height / TRACES.length;
      const ranges: [number, number][] = [[-0.35, 1.15], [40, 180], [0, 40]];
      TRACES.forEach((tr, i) => {
        const [lo, hi] = ranges[i];
        const y0 = i * rowH + rowH * 0.12, h = rowH * 0.76;
        ctx.strokeStyle = '#141b26';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(0, i * rowH + rowH - 0.5); ctx.lineTo(width, i * rowH + rowH - 0.5); ctx.stroke();
        ctx.fillStyle = tr.color;
        ctx.font = '600 10px ui-monospace, Menlo, Consolas, monospace';
        ctx.fillText(tr.label, 6, i * rowH + 12);
        ctx.strokeStyle = tr.color;
        ctx.lineWidth = 1.6;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        let pen = false;
        const gap = 14;
        for (let c = 0; c < width; c++) {
          const val = bufs[i][c];
          const inGap = (c - Math.floor(x) + width) % width < gap;
          if (Number.isNaN(val) || inGap) { pen = false; continue; }
          const y = y0 + h * (1 - (val - lo) / (hi - lo));
          if (!pen) { ctx.moveTo(c, y); pen = true; } else ctx.lineTo(c, y);
        }
        ctx.stroke();
      });
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, []);

  const v = vitals;
  const mm = Math.floor(v.elapsedS / 60), ss = Math.floor(v.elapsedS % 60);
  const icpHigh = v.icp >= 20;
  const map = Math.round((v.sbp + 2 * v.dbp) / 3);
  return (
    <section className="monitor">
      <canvas ref={canvasRef} className="monitor-traces" />
      <div className="monitor-grid">
        <div className="vital" style={{ color: '#3df27a' }}><span>HR</span><strong>{Math.round(v.hr)}</strong></div>
        <div className="vital" style={{ color: '#ff5d5d' }}><span>ABP</span><strong>{Math.round(v.sbp)}/{Math.round(v.dbp)}</strong><em>({map})</em></div>
        <div className="vital" style={{ color: '#9dd8ff' }}><span>SpO₂</span><strong>{Math.round(v.spo2)}</strong><em>%</em></div>
        <div className={`vital ${icpHigh ? 'alarm' : ''}`} style={{ color: '#59c8ff' }}><span>ICP</span><strong>{Math.round(v.icp)}</strong><em>mmHg{icpHigh ? ' ▲' : ''}</em></div>
        <div className="vital" style={{ color: '#e6eaf0' }}><span>OP TIME</span><strong>{mm}:{ss.toString().padStart(2, '0')}</strong></div>
        <div className="vital" style={{ color: '#ffb3b3' }}><span>BLOOD LOSS</span><strong>{Math.round(bloodLossMl)}</strong><em>ml</em></div>
      </div>
    </section>
  );
}
