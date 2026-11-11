import type { AttemptResult } from '../sim/scoring';
import type { Phase } from '../sim/session';
import { LAYER_IDS, type LayerId } from '../anatomy/types';
import type { ViewName } from '../render/HeadScene';

const STEPS: Record<Phase, { n: number; title: string; body: string }> = {
  entry: {
    n: 1,
    title: 'Choose your entry point',
    body: "Click the scalp to mark your entry point. Kocher's point is about 11 cm behind the nasion along the midline and 3 cm lateral (the mid-pupillary line), roughly 1 cm in front of the coronal suture. Drag to rotate the head.",
  },
  aim: {
    n: 2,
    title: 'Aim the catheter',
    body: 'The catheter starts perpendicular to the skull. Drag to move its tip. Check from the front (aim at the ipsilateral medial canthus) and from the side (aim at the tragus). Right-drag rotates the view. Set the depth, then pass the catheter.',
  },
  result: {
    n: 3,
    title: 'Review',
    body: 'The green ghost catheter is the ideal path from Kocher’s point to the foramen of Monro (red). Orange marks your tip. Rotate to inspect it from every side.',
  },
};

export function StepPanel({ phase }: { phase: Phase }) {
  const s = STEPS[phase];
  return (
    <section className="panel">
      <div className="step-label">Step {s.n} of 3</div>
      <h2>{s.title}</h2>
      <p>{s.body}</p>
    </section>
  );
}

const REGION_TEXT: Record<AttemptResult['region'], string> = {
  'ipsilateral-ventricle': 'Ipsilateral lateral ventricle',
  'third-ventricle': 'Third ventricle',
  'contralateral-ventricle': 'Contralateral ventricle',
  parenchyma: 'Brain parenchyma',
  eloquent: 'Eloquent deep structure',
  'non-target-csf': 'Non-target CSF space',
  'outside-brain': 'Outside brain',
};

export function ScorePanel({ r }: { r: AttemptResult }) {
  return (
    <section className="panel">
      <div className={`verdict ${r.hit ? 'hit' : 'miss'}`}>
        <span className="score">{r.score}</span>
        <span>{r.hit ? 'Hit' : 'Miss'} · Kakarla grade {r.grade}</span>
      </div>
      <dl className="metrics">
        <dt>Tip to target</dt><dd>{r.tipToTargetMm.toFixed(1)} mm</dd>
        <dt>Angle error</dt><dd>{r.angleErrorDeg.toFixed(1)}°</dd>
        <dt>Entry to Kocher's</dt><dd>{r.entryErrorMm.toFixed(1)} mm</dd>
        <dt>Tip location</dt><dd>{r.tipStructure ?? REGION_TEXT[r.region]}</dd>
      </dl>
      <ul className="feedback">{r.feedback.map((f) => <li key={f}>{f}</li>)}</ul>
      {r.traversed.length > 0 && (
        <p className="path"><strong>Path:</strong> {r.traversed.join(' → ')}</p>
      )}
    </section>
  );
}

export function AttemptHistory({ attempts }: { attempts: AttemptResult[] }) {
  if (attempts.length === 0) return null;
  const first = attempts[0].tipToTargetMm, last = attempts[attempts.length - 1].tipToTargetMm;
  return (
    <section className="panel">
      <h3>This session</h3>
      <table className="history">
        <thead><tr><th>#</th><th>Tip err</th><th>Angle</th><th>Grade</th><th>Score</th></tr></thead>
        <tbody>
          {attempts.map((a, i) => (
            <tr key={i}>
              <td>{i + 1}</td><td>{a.tipToTargetMm.toFixed(1)} mm</td><td>{a.angleErrorDeg.toFixed(0)}°</td>
              <td>{a.grade}</td><td>{a.score}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {attempts.length > 1 && (
        <p className="trend">
          Tip error {last < first ? 'down' : 'up'} {Math.abs(first - last).toFixed(1)} mm since attempt 1.
        </p>
      )}
    </section>
  );
}

const LAYER_NAMES: Record<LayerId, string> = { skin: 'Skin', skull: 'Skull', brain: 'Brain', ventricles: 'Ventricles', deep: 'Deep nuclei' };

export type ViewMode = 'learn' | 'exam';

export function LayersPanel(p: {
  layers: Record<LayerId, number>;
  available: Record<LayerId, boolean>;
  mode: ViewMode;
  showGuides: boolean;
  hasGuides: boolean;
  onLayer: (id: LayerId, v: number) => void;
  onMode: (m: ViewMode) => void;
  onGuides: () => void;
}) {
  return (
    <section className="panel layers">
      <h3>Anatomy</h3>
      <div className="segmented">
        <button className={p.mode === 'learn' ? 'on' : ''} onClick={() => p.onMode('learn')}>Learn</button>
        <button className={p.mode === 'exam' ? 'on' : ''} onClick={() => p.onMode('exam')}>Exam</button>
      </div>
      <p>{p.mode === 'learn' ? 'See-through head: the brain and ventricles are visible while you plan.' : 'Like the bedside: only the scalp is visible until you pass the catheter.'}</p>
      {LAYER_IDS.filter((id) => p.available[id]).map((id) => (
        <label key={id} className="slider">
          <span>{LAYER_NAMES[id]}</span>
          <input type="range" min={0} max={1} step={0.01} value={p.layers[id]} onChange={(e) => p.onLayer(id, Number(e.target.value))} />
        </label>
      ))}
      {p.hasGuides && (
        <label className="toggle">
          <input type="checkbox" checked={p.showGuides} onChange={p.onGuides} /> Landmark guides (nasion, midline, 11 cm, mid-pupillary line)
        </label>
      )}
    </section>
  );
}

const VIEW_LABELS: [ViewName, string][] = [['front', 'Front'], ['right', 'Right'], ['left', 'Left'], ['top', 'Top'], ['surgeon', 'Surgeon'], ['oblique', '3/4']];

export function ViewButtons({ onView }: { onView: (v: ViewName) => void }) {
  return (
    <div className="view-buttons">
      {VIEW_LABELS.map(([v, label]) => <button key={v} className="secondary" onClick={() => onView(v)}>{label}</button>)}
    </div>
  );
}
