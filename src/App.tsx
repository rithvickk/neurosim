import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { type Vec3, distance } from './core/math';
import { loadAnatomy } from './anatomy/loadAnatomy';
import { type AnatomyModel, LAYER_IDS, type LayerId } from './anatomy/types';
import { HeadScene, type Interaction, type ViewName } from './render/HeadScene';
import { scoreAttempt } from './sim/scoring';
import {
  MAX_PASSES, SKULL_MM, TOOL_FOR_STEP, TOOL_TOLERANCE_MM, initialSession, procedureScore, sessionReducer, type Step,
} from './sim/session';
import { aimToDirection, catheterTip, directionToAim } from './sim/trajectory';
import { type Vitals, initialVitals, stepVitals } from './sim/vitals';
import {
  AttemptHistory, type Held, LayersPanel, ProcedurePanel, ScorePanel, StepPanel, TOOL_INFO, TOOL_KEYS, Toolbar, ViewButtons, type ViewMode,
} from './ui/Panels';
import { VitalsMonitor } from './ui/VitalsMonitor';

type Layers = Record<LayerId, number>;
const PRESETS: Record<'learn' | 'exam' | 'reveal', Layers> = {
  learn: { skin: 0.16, skull: 0.2, brain: 0.32, ventricles: 1, deep: 0.7 },
  exam: { skin: 1, skull: 1, brain: 1, ventricles: 1, deep: 1 },
  reveal: { skin: 0.12, skull: 0.14, brain: 0.26, ventricles: 1, deep: 0.6 },
};

const INTERACTION: Record<Step, Interaction> = { mark: 'pick', incise: 'pick', drill: 'hold', dura: 'pick', pass: 'aim', review: 'rotate' };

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
  const [notice, setNotice] = useState<string | null>(null);
  const [vitals, setVitals] = useState<Vitals>(initialVitals);
  const [held, setHeld] = useState<Held>('hand');

  const scoringCtx = useMemo(() => ({
    kocher: a.landmarks.kocher, target: a.landmarks.target, side: a.side, midlineX: a.midlineX, classify: a.classifier,
  }), [a]);
  const available = useMemo(() => Object.fromEntries(LAYER_IDS.map((id) => [id, !!a.layers[id]])) as Record<LayerId, boolean>, [a]);
  const direction = aimToDirection(s.aim);

  // CSF return: the live tip is inside the ventricular system. Real, immediate bedside feedback.
  const csf = useMemo(() => {
    if (s.step !== 'pass' || !s.entry || s.depthMm < 5 || !a.landmarksSet) return false;
    const region = a.classifier.region(catheterTip(s.entry, direction, s.depthMm));
    return region === 'ipsilateral-ventricle' || region === 'third-ventricle' || region === 'contralateral-ventricle';
  }, [s.step, s.entry, s.depthMm, direction, a]);
  const draining = csf || (s.step === 'review' && !!s.current?.hit);

  // Physiology clock.
  const drainingRef = useRef(draining);
  drainingRef.current = draining;
  useEffect(() => {
    const id = setInterval(() => setVitals((v) => stepVitals(v, 0.25, drainingRef.current)), 250);
    return () => clearInterval(id);
  }, []);

  // Twist drill: advances while the button is held.
  useEffect(() => {
    if (!s.drilling) return;
    let last = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      dispatch({ type: 'drillAdvance', dtS: (now - last) / 1000 });
      last = now;
    }, 50);
    return () => clearInterval(id);
  }, [s.drilling]);

  // Each step starts with the instruments back on the tray: the student picks up the right one.
  useEffect(() => { setHeld('hand'); }, [s.step]);

  // Keyboard: 1–5 pick up an instrument, H or Esc puts it down.
  useEffect(() => {
    const keys = Object.fromEntries(Object.entries(TOOL_KEYS).map(([t, k]) => [k.toLowerCase(), t as Held]));
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.key === 'Escape' ? 'hand' : keys[e.key.toLowerCase()];
      if (t) setHeld(t);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const noticeTimer = useRef<number>();
  const flash = (text: string) => {
    setNotice(text);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 2200);
  };
  const nearMark = (p: Vec3) => !!s.entry && distance(p, s.entry) <= TOOL_TOLERANCE_MM;

  const tool = TOOL_FOR_STEP[s.step];
  const ready = !!tool && held === tool; // holding the right instrument
  const interaction: Interaction = held === 'hand' || !tool ? 'rotate' : ready ? INTERACTION[s.step] : 'pick';
  const wrongTool = () => flash(mode === 'learn' && tool
    ? `That is the ${held === 'hand' ? 'hand' : TOOL_INFO[held].name.toLowerCase()}. This step needs the ${TOOL_INFO[tool].name.toLowerCase()} (key ${TOOL_KEYS[tool]}).`
    : 'Wrong instrument for this step.');

  const onPick = (p: Vec3, n: Vec3) => {
    if (!ready) { wrongTool(); return; }
    switch (s.step) {
      case 'mark': dispatch({ type: 'setEntry', entry: p, normal: n }); break;
      case 'incise': nearMark(p) ? dispatch({ type: 'incise' }) : flash('Place the scalpel on the mark.'); break;
      case 'dura': nearMark(p) ? dispatch({ type: 'openDura' }) : flash('Place the perforator in the burr hole.'); break;
    }
  };
  const onHoldStart = (p: Vec3) => {
    if (s.step !== 'drill' || !ready) return;
    if (nearMark(p)) dispatch({ type: 'drillStart' });
    else flash('Place the drill on the mark.');
  };

  const placeCatheter = () => {
    if (!s.entry) return;
    dispatch({ type: 'placeCatheter', result: scoreAttempt({ entry: s.entry, direction, depthMm: s.depthMm }, scoringCtx) });
    if (mode === 'exam') setLayers(PRESETS.reveal); // show what happened inside
  };
  const newProcedure = () => {
    dispatch({ type: 'newProcedure' });
    setVitals(initialVitals());
    setLayers(PRESETS[mode]);
  };
  const changeMode = (m: ViewMode) => { setMode(m); setLayers(PRESETS[m]); };

  const targetText = (() => {
    const cm = (s.depthMm / 10).toFixed(1);
    if (tool && !ready) {
      return mode === 'learn' ? `Pick up the ${TOOL_INFO[tool].name} · click it below or press ${TOOL_KEYS[tool]}` : 'Select the instrument for this step';
    }
    switch (s.step) {
      case 'mark': return s.entry ? 'Marked · confirm, or click again to move the mark' : "Target: Kocher's point · click the scalp";
      case 'incise': return 'Target: skin over the mark · click to incise';
      case 'drill':
        if (s.plunged) return 'Plunged! The bit is in brain. Release.';
        if (s.drilling) return `Drilling ${s.drillMm.toFixed(1)} / ${SKULL_MM.toFixed(1)} mm · release at the give`;
        return s.drillMm > 0 ? `${s.drillMm.toFixed(1)} / ${SKULL_MM} mm · hold to keep drilling` : 'Target: outer table · hold left button on the mark';
      case 'dura': return 'Target: dura · click the burr hole';
      case 'pass': return csf ? `Depth ${cm} cm · CSF return — stop here and place` : `Depth ${cm} cm · no CSF yet · left-drag to aim`;
      case 'review': return 'Left-drag: rotate · Right-drag: pan · Scroll: zoom';
    }
  })();

  const canScore = a.landmarksSet;
  const final = procedureScore(s);

  return (
    <div className="app">
      <header>
        <h1>NeuroSim <span>EVD Trajectory Trainer</span></h1>
        <div className="case-info">{a.title} · {a.side} side · acute hydrocephalus</div>
      </header>
      {warning && <div className="banner">{warning}</div>}

      <main>
        <nav className="left">
          <ProcedurePanel step={s.step} />
          <LayersPanel
            layers={layers} available={available} mode={mode} showGuides={showGuides} hasGuides={!!a.guides}
            onLayer={(id, v) => setLayers((l) => ({ ...l, [id]: v }))} onMode={changeMode} onGuides={() => setShowGuides((g) => !g)}
          />
        </nav>

        <div className="stage">
          <HeadScene
            anatomy={a}
            layers={layers}
            interaction={interaction}
            entry={s.entry}
            entryNormal={s.entryNormal}
            wound={{ marked: s.step !== 'mark', incised: s.incised, drillMm: s.drillMm, plunged: s.plunged, duraOpen: s.duraOpen }}
            catheter={s.step === 'pass' ? { direction, depthMm: s.depthMm, csf } : undefined}
            result={s.step === 'review' ? s.current : undefined}
            showTarget={s.showTarget}
            showGuides={showGuides}
            view={view}
            onPick={onPick}
            onHoldStart={onHoldStart}
            onHoldEnd={() => dispatch({ type: 'drillStop' })}
            onAim={(d) => dispatch({ type: 'setAim', aim: directionToAim(d) })}
            onHover={setHover}
          />
          <div className="vignette" />
          <ViewButtons onView={(name) => setView((v) => ({ name, nonce: v.nonce + 1 }))} />
          {notice && <div className="notice">{notice}</div>}
          <div className={`target-bar ${csf ? 'csf' : ''} ${s.plunged && s.step === 'drill' ? 'alarm' : ''}`}>
            {held !== 'hand' && <span className="tool-name">{TOOL_INFO[held].name}</span>}
            <span>{targetText}</span>
            {s.step === 'drill' && (
              <span className="drill-gauge"><i style={{ width: `${Math.min(100, (s.drillMm / SKULL_MM) * 100)}%` }} /></span>
            )}
          </div>
          <Toolbar step={s.step} held={held} hint={mode === 'learn'} onSelect={setHeld} />
        </div>

        <aside>
          <VitalsMonitor vitals={vitals} bloodLossMl={s.bloodLossMl} />
          <div className="aside-scroll">
          <StepPanel step={s.step} />
          <section className="panel controls">
            {s.step === 'mark' && (
              <button disabled={!s.entry} onClick={() => dispatch({ type: 'confirmMark' })}>{s.entry ? 'Confirm mark' : 'Click the scalp to mark'}</button>
            )}
            {s.step === 'pass' && (
              <>
                <label>
                  Catheter depth: <strong>{(s.depthMm / 10).toFixed(1)} cm</strong>{csf && <em className="csf-flag"> CSF ✓</em>}
                  {held !== 'catheter' && <em className="muted-flag"> pick up the catheter to advance</em>}
                  <input type="range" min={0} max={90} step={1} value={s.depthMm} disabled={held !== 'catheter'} onChange={(e) => dispatch({ type: 'setDepth', depthMm: Number(e.target.value) })} />
                </label>
                <button onClick={placeCatheter} disabled={!canScore || s.depthMm < 20}>
                  {canScore ? 'Remove stylet and secure' : 'Set landmarks to enable scoring'}
                </button>
              </>
            )}
            {s.step === 'review' && (
              <>
                {s.current && !s.current.hit && s.passes < MAX_PASSES && (
                  <button onClick={() => dispatch({ type: 'anotherPass' })}>Withdraw and pass again ({s.passes}/{MAX_PASSES})</button>
                )}
                {s.current && !s.current.hit && s.passes >= MAX_PASSES && (
                  <p className="warn-text">Three passes without CSF: stop and get image guidance.</p>
                )}
                <button className={s.current?.hit ? '' : 'secondary'} onClick={newProcedure}>New patient</button>
              </>
            )}
            <label className="toggle">
              <input type="checkbox" checked={s.showTarget} onChange={() => dispatch({ type: 'toggleTarget' })} /> Show target (practice aid)
            </label>
          </section>
          {s.step === 'review' && s.current && final !== undefined && (
            <ScorePanel r={s.current} finalScore={final} complications={s.complications} />
          )}
          <AttemptHistory attempts={s.attempts} />
          </div>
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
