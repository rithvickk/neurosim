import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import type { Vec3 } from './core/math';
import { findScalpSurface, worldBounds } from './core/volume';
import type { LoadedCase } from './sim/caseTypes';
import { loadCase } from './sim/loadCase';
import { makeTipClassifier, scoreAttempt } from './sim/scoring';
import { initialSession, sessionReducer } from './sim/session';
import { aimFromPointer, aimToDirection, catheterTip, idealTrajectory } from './sim/trajectory';
import { AttemptHistory, ScorePanel, StepPanel } from './ui/Panels';
import { type Overlay, type PointerEventWorld, SliceView } from './views/SliceView';
import type { Plane } from './views/viewGeometry';

const COLORS = { user: '#ff9f43', ideal: '#2ee59d', target: '#ff4d6d', entry: '#ffd166', plane: 'rgba(120,180,255,0.55)' };

export default function App() {
  const caseId = new URLSearchParams(location.search).get('case') ?? 'default';
  const [loaded, setLoaded] = useState<LoadedCase | null>(null);
  const [warning, setWarning] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    loadCase(caseId).then((r) => { setLoaded(r.case); setWarning(r.warning); }).catch((e) => setError(String(e)));
  }, [caseId]);

  if (error) return <div className="center error">Failed to load case: {error}</div>;
  if (!loaded) return <div className="center">Loading imaging…</div>;
  return <Trainer c={loaded} warning={warning} />;
}

function Trainer({ c, warning }: { c: LoadedCase; warning?: string }) {
  const m = c.manifest;
  const bounds = useMemo(() => worldBounds(c.image), [c.image]);
  const [s, dispatch] = useReducer(
    sessionReducer,
    undefined,
    () => initialSession(m.views?.sagittalX ?? m.landmarks.target[0], m.views?.coronalY ?? m.landmarks.target[1]),
  );
  const [hover, setHover] = useState<Vec3 | null>(null);

  const scalpThreshold = m.scalpThreshold ?? c.image.displayRange.min + 0.3 * (c.image.displayRange.max - c.image.displayRange.min);
  const scoringCtx = useMemo(() => ({
    kocher: m.landmarks.kocher, target: m.landmarks.target, side: m.side, midlineX: m.midlineX,
    classify: makeTipClassifier(c.mask, m, c.image),
  }), [c, m]);

  const direction = aimToDirection(s.aim);

  const onPointer = useCallback((plane: Plane) => (e: PointerEventWorld) => {
    if (s.phase === 'entry' && e.type === 'down') {
      const x = plane === 'coronal' ? e.world[0] : s.entryX;
      const y = plane === 'sagittal' ? e.world[1] : s.entryY;
      // Until both are chosen, use the other view's slice position as a provisional coordinate.
      const surf = findScalpSurface(c.image, x ?? s.sagittalX, y ?? s.coronalY, scalpThreshold);
      dispatch({ type: 'setEntry', x: plane === 'coronal' ? e.world[0] : undefined, y: plane === 'sagittal' ? e.world[1] : undefined, entry: surf ?? undefined });
    } else if (s.phase === 'aim' && s.entry && e.pressed) {
      const aim = aimFromPointer(s.entry, e.world, plane, s.aim);
      if (aim) dispatch({ type: 'setAim', aim });
    }
  }, [s, c.image, scalpThreshold]);

  const submit = () => {
    if (!s.entry) return;
    dispatch({ type: 'submit', result: scoreAttempt({ entry: s.entry, direction, depthMm: s.depthMm }, scoringCtx) });
  };

  const overlaysFor = (plane: Plane): Overlay[] => {
    const o: Overlay[] = [];
    // Show where the other view's slice cuts this one.
    if (plane === 'sagittal') o.push({ kind: 'line', a: [0, s.coronalY, bounds.min[2]], b: [0, s.coronalY, bounds.max[2]], color: COLORS.plane, width: 1, dash: [4, 4] });
    else o.push({ kind: 'line', a: [s.sagittalX, 0, bounds.min[2]], b: [s.sagittalX, 0, bounds.max[2]], color: COLORS.plane, width: 1, dash: [4, 4] });

    const r = s.current;
    if (s.phase === 'result' && r) {
      const ideal = idealTrajectory(m.landmarks.kocher, m.landmarks.target);
      o.push({ kind: 'line', a: ideal.entry, b: ideal.target, color: COLORS.ideal, width: 2, dash: [6, 4] });
      o.push({ kind: 'point', p: m.landmarks.kocher, color: COLORS.ideal, radius: 4, label: "Kocher's" });
      o.push({ kind: 'line', a: r.input.entry, b: r.tip, color: COLORS.user, width: 3 });
      o.push({ kind: 'point', p: r.tip, color: COLORS.user, radius: 4 });
    }
    if (s.phase === 'aim' && s.entry) {
      o.push({ kind: 'line', a: s.entry, b: catheterTip(s.entry, direction, s.depthMm), color: COLORS.user, width: 3 });
    }
    if (s.entry && s.phase !== 'result') o.push({ kind: 'point', p: s.entry, color: COLORS.entry, radius: 5 });
    if (s.showTarget || s.phase === 'result') o.push({ kind: 'point', p: m.landmarks.target, color: COLORS.target, radius: 5, label: 'Target' });
    return o;
  };

  const entryReady = s.entryX !== undefined && s.entryY !== undefined && !!s.entry;

  return (
    <div className="app">
      <header>
        <h1>NeuroSim <span>EVD Trajectory Trainer</span></h1>
        <div className="case-info">{m.title} · {m.modality} · {m.side} side</div>
      </header>
      {warning && <div className="banner">{warning}</div>}

      <main>
        <div className="views">
          {(['sagittal', 'coronal'] as const).map((plane) => (
            <SliceView
              key={plane}
              plane={plane}
              title={plane === 'sagittal' ? 'Sagittal (side)' : 'Coronal (front)'}
              volume={c.image}
              window={c.image.displayRange}
              slicePos={plane === 'sagittal' ? s.sagittalX : s.coronalY}
              overlays={overlaysFor(plane)}
              cursor={s.phase === 'result' ? 'default' : 'crosshair'}
              onPointer={onPointer(plane)}
              onHover={setHover}
              onScroll={(d) => dispatch(plane === 'sagittal' ? { type: 'setSlice', sagittalX: s.sagittalX + d } : { type: 'setSlice', coronalY: s.coronalY + d })}
            />
          ))}
        </div>

        <aside>
          <StepPanel phase={s.phase} />
          <section className="panel controls">
            {s.phase === 'entry' && (
              <button disabled={!entryReady} onClick={() => dispatch({ type: 'confirmEntry' })}>
                {entryReady ? 'Confirm entry point' : `Set ${s.entryY === undefined ? 'sagittal' : ''}${s.entryY === undefined && s.entryX === undefined ? ' + ' : ''}${s.entryX === undefined ? 'coronal' : ''} position`}
              </button>
            )}
            {s.phase === 'aim' && (
              <>
                <label>
                  Insertion depth: <strong>{(s.depthMm / 10).toFixed(1)} cm</strong>
                  <input type="range" min={30} max={90} step={1} value={s.depthMm} onChange={(e) => dispatch({ type: 'setDepth', depthMm: Number(e.target.value) })} />
                </label>
                <button onClick={submit}>Pass catheter</button>
              </>
            )}
            {s.phase === 'result' && <button onClick={() => dispatch({ type: 'retry' })}>Try again</button>}
            <label className="toggle">
              <input type="checkbox" checked={s.showTarget} onChange={() => dispatch({ type: 'toggleTarget' })} /> Show target (practice aid)
            </label>
          </section>
          {s.phase === 'result' && s.current && <ScorePanel r={s.current} />}
          <AttemptHistory attempts={s.attempts} />
        </aside>
      </main>

      <footer>
        <span>{hover ? `RAS ${hover.map((v) => v.toFixed(1)).join(', ')} mm` : 'Hover over an image for coordinates'}</span>
        {m.attribution && <span className="attribution">{m.attribution}</span>}
        <span>Educational simulator. Not for clinical use.</span>
      </footer>
    </div>
  );
}
