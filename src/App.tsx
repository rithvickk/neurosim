import { useEffect, useMemo, useReducer, useState } from 'react';
import type { Vec3 } from './core/math';
import { loadAnatomy } from './anatomy/loadAnatomy';
import { type AnatomyModel, LAYER_IDS, type LayerId } from './anatomy/types';
import { HeadScene, type ViewName } from './render/HeadScene';
import { scoreAttempt } from './sim/scoring';
import { initialSession, sessionReducer } from './sim/session';
import { aimToDirection, directionToAim } from './sim/trajectory';
import { AttemptHistory, LayersPanel, ScorePanel, StepPanel, ViewButtons, type ViewMode } from './ui/Panels';

type Layers = Record<LayerId, number>;
const PRESETS: Record<'learn' | 'exam' | 'reveal', Layers> = {
  learn: { skin: 0.16, skull: 0.2, brain: 0.32, ventricles: 1, deep: 0.7 },
  exam: { skin: 1, skull: 1, brain: 1, ventricles: 1, deep: 1 },
  reveal: { skin: 0.12, skull: 0.14, brain: 0.26, ventricles: 1, deep: 0.6 },
};

export default function App() {
  const modelId = new URLSearchParams(location.search).get('model') ?? 'default';
  const [anatomy, setAnatomy] = useState<AnatomyModel | null>(null);
  const [warning, setWarning] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    loadAnatomy(modelId).then((r) => { setAnatomy(r.anatomy); setWarning(r.warning); }).catch((e) => setError(String(e)));
  }, [modelId]);

  if (error) return <div className="center error">Failed to load anatomy: {error}</div>;
  if (!anatomy) return <div className="center"><div className="spinner" />Building 3D anatomy…</div>;
  return <Trainer a={anatomy} warning={warning} />;
}

function Trainer({ a, warning }: { a: AnatomyModel; warning?: string }) {
  const [s, dispatch] = useReducer(sessionReducer, undefined, initialSession);
  const [mode, setMode] = useState<ViewMode>('learn');
  const [layers, setLayers] = useState<Layers>(PRESETS.learn);
  const [showGuides, setShowGuides] = useState(false);
  const [view, setView] = useState<{ name: ViewName; nonce: number }>({ name: 'oblique', nonce: 0 });
  const [hover, setHover] = useState<Vec3 | null>(null);

  const scoringCtx = useMemo(() => ({
    kocher: a.landmarks.kocher, target: a.landmarks.target, side: a.side, midlineX: a.midlineX, classify: a.classifier,
  }), [a]);
  const available = useMemo(() => Object.fromEntries(LAYER_IDS.map((id) => [id, !!a.layers[id]])) as Record<LayerId, boolean>, [a]);
  const direction = aimToDirection(s.aim);

  const changeMode = (m: ViewMode) => { setMode(m); setLayers(PRESETS[m]); };

  /** Bedside technique: start perpendicular to the skull at the chosen entry point. */
  const confirmEntry = () => {
    const n = s.entryNormal;
    dispatch({ type: 'confirmEntry', aim: n && n[2] < -0.2 ? directionToAim(n) : undefined });
  };

  const submit = () => {
    if (!s.entry) return;
    dispatch({ type: 'submit', result: scoreAttempt({ entry: s.entry, direction, depthMm: s.depthMm }, scoringCtx) });
    if (mode === 'exam') setLayers(PRESETS.reveal); // show what happened inside
  };

  const retry = () => {
    dispatch({ type: 'retry' });
    setLayers(PRESETS[mode]);
  };

  return (
    <div className="app">
      <header>
        <h1>NeuroSim <span>EVD Trajectory Trainer</span></h1>
        <div className="case-info">{a.title} · {a.side} side</div>
      </header>
      {warning && <div className="banner">{warning}</div>}

      <main>
        <div className="stage">
          <HeadScene
            anatomy={a}
            layers={layers}
            phase={s.phase}
            entry={s.entry}
            entryNormal={s.entryNormal}
            direction={direction}
            depthMm={s.depthMm}
            result={s.current}
            showTarget={s.showTarget}
            showGuides={showGuides}
            view={view}
            onPickEntry={(p, n) => dispatch({ type: 'setEntry', entry: p, normal: n })}
            onAim={(d) => dispatch({ type: 'setAim', aim: directionToAim(d) })}
            onHover={setHover}
          />
          <ViewButtons onView={(name) => setView((v) => ({ name, nonce: v.nonce + 1 }))} />
          <div className="stage-hint">
            {s.phase === 'aim' ? 'Left-drag: move catheter tip · Right-drag: rotate · Scroll: zoom' : 'Left-drag: rotate · Right-drag: pan · Scroll: zoom'}
          </div>
        </div>

        <aside>
          <StepPanel phase={s.phase} />
          <section className="panel controls">
            {s.phase === 'entry' && (
              <button disabled={!s.entry} onClick={confirmEntry}>{s.entry ? 'Confirm entry point' : 'Click the scalp to choose an entry'}</button>
            )}
            {s.phase === 'aim' && (
              <>
                <label>
                  Insertion depth: <strong>{(s.depthMm / 10).toFixed(1)} cm</strong>
                  <input type="range" min={30} max={90} step={1} value={s.depthMm} onChange={(e) => dispatch({ type: 'setDepth', depthMm: Number(e.target.value) })} />
                </label>
                <button onClick={submit} disabled={!a.landmarksSet}>{a.landmarksSet ? 'Pass catheter' : 'Set landmarks to enable scoring'}</button>
              </>
            )}
            {s.phase === 'result' && <button onClick={retry}>Try again</button>}
            <label className="toggle">
              <input type="checkbox" checked={s.showTarget} onChange={() => dispatch({ type: 'toggleTarget' })} /> Show target (practice aid)
            </label>
          </section>
          {s.phase === 'result' && s.current && <ScorePanel r={s.current} />}
          <AttemptHistory attempts={s.attempts} />
          <LayersPanel
            layers={layers}
            available={available}
            mode={mode}
            showGuides={showGuides}
            hasGuides={!!a.guides}
            onLayer={(id, v) => setLayers((l) => ({ ...l, [id]: v }))}
            onMode={changeMode}
            onGuides={() => setShowGuides((g) => !g)}
          />
        </aside>
      </main>

      <footer>
        <span>{hover ? `RAS ${hover.map((v) => v.toFixed(1)).join(', ')} mm` : 'Hover over the model for coordinates'}</span>
        {a.attribution && <span className="attribution">{a.attribution}</span>}
        <span>Educational simulator. Not for clinical use.</span>
      </footer>
    </div>
  );
}
