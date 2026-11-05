# NeuroSim: EVD Trajectory Trainer

A browser-based trainer for planning external ventricular drain (EVD) placement on real MRI. Students choose an entry point near Kocher's point, aim the catheter in sagittal and coronal views, and get instant scoring and an overlay of the ideal path.

## Run

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # scoring / trajectory / session tests
```

The app shows a **synthetic phantom** until real imaging is imported. See [docs/DATA.md](docs/DATA.md).

## Architecture

```
src/
  core/          imaging layer, no React
    math.ts        Vec3 / 4x4 affine helpers (RAS+ mm everywhere)
    volume.ts      Volume type, trilinear/nearest sampling, scalp-surface finder
    niftiLoader.ts .nii / .nii.gz loading via nifti-reader-js (uses sform/qform affine)
    phantom.ts     procedural head for development only
  sim/           simulation rules, no React, unit-tested
    caseTypes.ts   case.json schema
    loadCase.ts    loads a case, or falls back to the phantom
    trajectory.ts  two-view aim → 3D direction, tip position, ideal path
    scoring.ts     tip error, angle error, entry error, Kakarla grade, rule-based feedback
    session.ts     reducer: entry → aim → result → retry
  views/         rendering
    viewGeometry.ts plane ↔ world ↔ screen transforms (radiological convention)
    SliceView.tsx   world-space slice renderer + overlay canvas + pointer input
  ui/Panels.tsx  step instructions, score card, attempt history
  App.tsx        connects the case, session and views
scripts/prepare_case.py   reorients and compresses a scan and its ventricle mask into a case
```

Design rules:
- **All geometry is in world millimetres (RAS+).** Pixels appear only inside `SliceView`. Scores are therefore physically meaningful, and the same code works for any scan resolution or orientation.
- **Simulation logic is pure** (`core/` and `sim/` have no React). It is testable, and it can move to a 3D renderer later without being rewritten.
- **Scoring is rule-based and configurable** (`DEFAULT_SCORING` in `sim/scoring.ts`).

Educational use only. Not a medical device.
