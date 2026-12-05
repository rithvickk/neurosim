import { attemptsToCsv } from '../sim/report';
import type { AttemptResult } from '../sim/scoring';
import { type Complication, STEPS, type Step, TOOL_FOR_STEP, type Tool } from '../sim/session';
import { LAYER_IDS, type LayerId } from '../anatomy/types';
import type { ViewName } from '../render/HeadScene';

export const STEP_INFO: Record<Step, { title: string; short: string; body: string }> = {
  mark: {
    title: "Mark Kocher's point",
    short: 'Mark entry',
    body: "With the marker, click the scalp at Kocher's point: about 11 cm behind the nasion along the midline and 3 cm lateral, on the mid-pupillary line, about 1 cm in front of the coronal suture. Right-drag (or the hand tool) rotates the head; use the landmark guides if you need them.",
  },
  incise: {
    title: 'Skin incision',
    short: 'Incision',
    body: 'Make a 2–3 cm incision over the mark, down to bone. Click the mark with the scalpel.',
  },
  drill: {
    title: 'Twist-drill burr hole',
    short: 'Burr hole',
    body: 'Place the drill on the mark and hold the left button, keeping the bit perpendicular to the skull. Release as soon as you feel the give of the inner table at about 7 mm. Drilling on past that plunges the bit into brain.',
  },
  dura: {
    title: 'Open the dura',
    short: 'Dura',
    body: 'Click the burr hole with the perforator to puncture the dura. With raised pressure, expect a brisk flash of CSF.',
  },
  pass: {
    title: 'Pass the catheter',
    short: 'Catheter',
    body: 'The catheter starts perpendicular to the skull. Left-drag to adjust the aim: at the ipsilateral medial canthus from the front, at the tragus from the side. Advance with the depth control and stop at the first CSF return, usually 5–6.5 cm. Never pass beyond 7 cm.',
  },
  review: {
    title: 'Review placement',
    short: 'Review',
    body: 'The green ghost catheter is the ideal path from Kocher’s point to the foramen of Monro (red). Orange marks your tip. Rotate the head to inspect it, then start a new patient or, if there was no CSF, withdraw and pass again.',
  },
};

export const TOOL_INFO: Record<Tool, { name: string; hint: string }> = {
  marker: { name: 'Skin marker', hint: 'Click the scalp' },
  scalpel: { name: 'No. 11 scalpel', hint: 'Click the mark' },
  drill: { name: 'Twist drill', hint: 'Hold left button on the mark' },
  perforator: { name: 'Dura perforator', hint: 'Click the burr hole' },
  catheter: { name: 'EVD catheter + stylet', hint: 'Drag to aim · advance with depth' },
};

/** Numbered checklist down the left of the OR view. */
export function ProcedurePanel({ step }: { step: Step }) {
  const idx = STEPS.indexOf(step);
  return (
    <section className="panel procedure">
      <h3>Procedure</h3>
      <ol>
        {STEPS.map((s, i) => (
          <li key={s} className={i < idx ? 'done' : i === idx ? 'active' : ''}>
            <span className="n">{i < idx ? '✓' : i + 1}</span>
            <span>{STEP_INFO[s].short}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function StepPanel({ step }: { step: Step }) {
  const s = STEP_INFO[step];
  return (
    <section className="panel">
      <div className="step-label">Step {STEPS.indexOf(step) + 1} of {STEPS.length}</div>
      <h2>{s.title}</h2>
      <p>{s.body}</p>
    </section>
  );
}

const TOOL_ICONS: Record<Tool, JSX.Element> = {
  marker: <svg viewBox="0 0 24 24"><path d="M4 20l3-1 11-11-2-2L5 17l-1 3z" /><path d="M14 6l2 2" /></svg>,
  scalpel: <svg viewBox="0 0 24 24"><path d="M3 21l6-2L21 7l-4-4L5 15l-2 6z" /><path d="M14 6l4 4" /></svg>,
  drill: <svg viewBox="0 0 24 24"><path d="M3 9h11v6H3z" /><path d="M14 11h5l2 1-2 1h-5" /><path d="M6 15v5h4v-5" /></svg>,
  perforator: <svg viewBox="0 0 24 24"><path d="M12 3v14" /><path d="M9 17h6l-3 4z" /><path d="M9 3h6" /></svg>,
  catheter: <svg viewBox="0 0 24 24"><path d="M4 4c6 0 6 8 10 8s4 8 6 8" /><circle cx="20" cy="20" r="1.5" /></svg>,
};

/** What the left hand holds: an instrument, or the hand (left-drag rotates the head). */
export type Held = Tool | 'hand';
export const TOOL_KEYS: Record<Held, string> = { hand: 'H', marker: '1', scalpel: '2', drill: '3', perforator: '4', catheter: '5' };

const HAND_ICON = <svg viewBox="0 0 24 24"><path d="M8 13V5.5a1.5 1.5 0 013 0V11" /><path d="M11 10.5v-6a1.5 1.5 0 013 0V11" /><path d="M14 10.5V6a1.5 1.5 0 013 0v7.5c0 4-2.5 7-6.5 7-2.5 0-4-1.2-5.5-3.5L3 13.6a1.5 1.5 0 012.4-1.8L8 15" /></svg>;

/** Instrument tray. `hint` highlights the instrument the current step needs (Learn mode). */
export function Toolbar({ step, held, hint, onSelect }: { step: Step; held: Held; hint: boolean; onSelect: (t: Held) => void }) {
  const needed = TOOL_FOR_STEP[step];
  const items: Held[] = ['hand', ...(Object.keys(TOOL_INFO) as Tool[])];
  return (
    <div className="toolbar" role="toolbar" aria-label="Instruments">
      {items.map((t) => (
        <button
          key={t}
          type="button"
          className={`tool ${t === held ? 'active' : ''} ${hint && t === needed && t !== held ? 'needed' : ''}`}
          title={`${t === 'hand' ? 'Hand: left-drag rotates the head' : `${TOOL_INFO[t].name}: ${TOOL_INFO[t].hint}`} (key ${TOOL_KEYS[t]})`}
          aria-pressed={t === held}
          onClick={() => onSelect(t)}
        >
          {t === 'hand' ? HAND_ICON : TOOL_ICONS[t]}
          <span>{t === 'hand' ? 'Hand' : TOOL_INFO[t].name}</span>
          <kbd>{TOOL_KEYS[t]}</kbd>
        </button>
      ))}
    </div>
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

export function ScorePanel({ r, finalScore, complications }: { r: AttemptResult; finalScore: number; complications: Complication[] }) {
  return (
    <section className="panel">
      <div className={`verdict ${r.hit ? 'hit' : 'miss'}`}>
        <span className="score">{finalScore}</span>
        <span>{r.hit ? 'CSF obtained' : 'No CSF'} · Kakarla grade {r.grade}</span>
      </div>
      <dl className="metrics">
        <dt>Tip to target</dt><dd>{r.tipToTargetMm.toFixed(1)} mm</dd>
        <dt>Angle error</dt><dd>{r.angleErrorDeg.toFixed(1)}°</dd>
        <dt>Entry to Kocher's</dt><dd>{r.entryErrorMm.toFixed(1)} mm</dd>
        <dt>Tip location</dt><dd>{r.tipStructure ?? REGION_TEXT[r.region]}</dd>
        {complications.length > 0 && <><dt>Complications</dt><dd>−{complications.reduce((s, c) => s + c.penalty, 0)} pts</dd></>}
      </dl>
      <ul className="feedback">
        {complications.map((c) => <li key={c.text} className="warn">{c.text}</li>)}
        {r.feedback.map((f) => <li key={f}>{f}</li>)}
      </ul>
      {r.traversed.length > 0 && (
        <p className="path"><strong>Path:</strong> {r.traversed.join(' → ')}</p>
      )}
    </section>
  );
}

/** Saves the session's attempts as a CSV file the student can keep or send to an instructor. */
function downloadCsv(attempts: AttemptResult[]) {
  const url = URL.createObjectURL(new Blob([attemptsToCsv(attempts)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `neurosim-session-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function trendText(firstMm: number, lastMm: number): string {
  const change = Math.abs(firstMm - lastMm).toFixed(1);
  if (change === '0.0') return 'Tip error unchanged since pass 1.';
  return `Tip error ${lastMm < firstMm ? 'down' : 'up'} ${change} mm since pass 1.`;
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
      {attempts.length > 1 && <p className="trend">{trendText(first, last)}</p>}
      <button type="button" className="secondary export" onClick={() => downloadCsv(attempts)}>
        Download results (CSV)
      </button>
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
      <p>{p.mode === 'learn' ? 'See-through head: the brain and ventricles are visible while you work.' : 'Like the bedside: only the scalp is visible until the catheter is placed.'}</p>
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
