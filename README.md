# NeuroSim: EVD Trajectory Trainer

A browser-based operating-room simulator for external ventricular drain (EVD) placement. Students work through the bedside procedure on a 3D head, from marking Kocher's point to the first CSF return, with a live patient monitor and instant, rule-based scoring.

![NeuroSim: the BodyParts3D head in Learn mode, with the procedure checklist and vitals monitor](docs/screenshot.png)

Educational use only. Not a medical device.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm test
```

Needs Node 20+ and a browser with WebGL (any current Chrome, Edge, Firefox or Safari).

The app ships with a real adult head built from [BodyParts3D](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html) (© The Database Center for Life Science, CC BY 4.0). [docs/MODELS.md](docs/MODELS.md) explains how it is built and how to import a different model.

## The procedure

| Step | Instrument | What the student does | What the sim checks |
|---|---|---|---|
| 1. Mark entry | Skin marker | Finds Kocher's point from the nasion, midline, mid-pupillary line and coronal suture | Distance from the true point |
| 2. Incision | No. 11 scalpel | Clicks the mark | Scalpel on the mark |
| 3. Burr hole | Twist drill | Holds the button; releases at the give of the inner table (~7 mm) | Plunging into brain is a complication |
| 4. Dura | Perforator | Opens the dura | — |
| 5. Catheter | EVD catheter | Aims (medial canthus, tragus) and advances to the first CSF return | Tip location, depth, structures crossed |
| 6. Review | — | Sees the ideal path, the Kakarla grade and directional feedback | Up to three passes; each extra pass is penalised |

The **patient monitor** shows ECG, arterial and ICP waveforms. The patient starts with raised ICP and a Cushing response (hypertension, bradycardia). ICP falls once CSF drains. Blood loss accumulates with the incision, drilling, plunging and extra passes.

**Learn mode** shows a see-through head. **Exam mode** is like the bedside: only the scalp is visible until the catheter is placed.

Mouse: left button is the instrument; right-drag rotates, middle-drag pans, scroll zooms. Camera presets: Front, Right, Left, Top, Surgeon, 3/4.

## Architecture

```
src/
  core/            math (RAS+ mm, z up), volume sampling, the scoring phantom
  anatomy/         3D patient models, no React
    procedural*.ts   placeholder head/brain/ventricles (built in a Web Worker)
    gltfModel.ts     imports a real anatomical GLB via model.json
    meshClassifier.ts point-in-mesh, so imported ventricles can be scored
  sim/             rules, no React, unit-tested
    session.ts       the procedure state machine (steps, drilling, complications, passes)
    scoring.ts       tip/angle/entry error, Kakarla grade, structures crossed, feedback
    vitals.ts        physiology (ICP, Cushing response) and waveform shapes
  render/          three.js scene, tissue materials, catheter, wound
  ui/              checklist, toolbar, vitals monitor, score card, layers
scripts, docs/     model import guide
```

Design rules:
- **All geometry is in world millimetres (RAS+, z up).** Scores are physically meaningful, and any model can be used once it is mapped into that space.
- **Simulation logic is pure** (`core/`, `anatomy/`, `sim/` have no React). The procedure, scoring and physiology are tested without a browser.
- **Scoring is rule-based and configurable** (`DEFAULT_SCORING` in `sim/scoring.ts`, penalties in `sim/session.ts`).

## Deploy

Pushing to `main` runs the tests and publishes the app to GitHub Pages (`.github/workflows/`). Enable Pages once in the repository settings: Settings → Pages → Source: GitHub Actions.

## License

MIT. Anatomical models you import carry their own licences; keep the attribution in `model.json`.
