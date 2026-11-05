import type { AttemptResult } from '../sim/scoring';
import type { Phase } from '../sim/session';

const STEPS: Record<Phase, { n: number; title: string; body: string }> = {
  entry: {
    n: 1,
    title: 'Choose your entry point',
    body: "Click the scalp in the sagittal view to set the anterior–posterior position, and in the coronal view to set the lateral position. Aim for Kocher's point: about 11 cm behind the nasion and 3 cm off midline (mid-pupillary line).",
  },
  aim: {
    n: 2,
    title: 'Aim the catheter',
    body: 'Drag below the entry point in each view. In the sagittal view, aim toward the tragus. In the coronal view, aim toward the ipsilateral medial canthus. Set the depth, then pass the catheter.',
  },
  result: {
    n: 3,
    title: 'Review',
    body: 'Green is the ideal path from Kocher’s point to the foramen of Monro. Orange is your pass.',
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
        <dt>Tip location</dt><dd>{REGION_TEXT[r.region]}</dd>
      </dl>
      <ul className="feedback">{r.feedback.map((f) => <li key={f}>{f}</li>)}</ul>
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
