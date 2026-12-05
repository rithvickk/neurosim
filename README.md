<div align="center">

# NeuroSim

**An operating-room simulator for external ventricular drain (EVD) placement, in the browser.**

[![CI](https://github.com/rithvickk/neurosim/actions/workflows/ci.yml/badge.svg)](https://github.com/rithvickk/neurosim/actions/workflows/ci.yml)
[![Live demo](https://img.shields.io/badge/demo-GitHub%20Pages-4da3ff)](https://rithvickk.github.io/neurosim/)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

**[▶ Try it in your browser](https://rithvickk.github.io/neurosim/)** · no install, no account

![NeuroSim: a see-through 3D head with the procedure checklist on the left and a live patient monitor on the right](docs/screenshot.png)

</div>

## What is this?

An **external ventricular drain** is a thin tube that a neurosurgeon passes through the skull into the brain's fluid-filled ventricles. It drains cerebrospinal fluid (CSF) and relieves dangerous pressure inside the head. It is one of the first procedures neurosurgery residents learn, and it is usually done at the bedside by feel, using surface landmarks rather than live imaging.

NeuroSim lets students rehearse that procedure on a real 3D head:

1. **Find the entry point** (Kocher's point) from landmarks on the scalp.
2. **Make the incision and drill the burr hole**, stopping before the drill plunges into the brain.
3. **Aim and advance the catheter** until CSF returns.
4. **Get scored right away:** where the tip landed, which structures it crossed, the Kakarla grade, and specific feedback on what to change next time.

A patient monitor runs the whole time. The patient starts with high intracranial pressure (ICP), and the ICP falls once you reach CSF. Complications and extra passes show up in the vitals and the score.

> ⚠️ **Educational use only.** NeuroSim is a learning tool, not a medical device. Its landmarks and scoring have not been clinically validated.

## Features

- **Six-step procedure** with real instruments: skin marker, No. 11 scalpel, twist drill, dura perforator and EVD catheter.
- **Real anatomy:** an adult head built from [BodyParts3D](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html), with skin, skull, brain, ventricles, thalamus, caudate and internal capsule.
- **Live physiology:** ECG, arterial and ICP waveforms. The patient shows a Cushing response, and blood loss builds up as you work.
- **Learn and Exam modes:** a see-through head while you learn, and only the scalp (as at the bedside) when you are tested.
- **Rule-based scoring** in real millimetres: entry error, tip error, angle, depth, structures crossed and Kakarla grade. Up to three passes, with a penalty for each extra one.
- **Progress tracking:** a session table shows every pass and whether your tip error is improving. **Download results (CSV)** saves the full metrics (errors, grade, path, feedback) for your records or your instructor.
- **Bring your own model:** import any anatomical glTF head. See [docs/MODELS.md](docs/MODELS.md).

## The procedure

| Step | Instrument | What the student does | What the sim checks |
|---|---|---|---|
| 1. Mark entry | Skin marker | Finds Kocher's point from the nasion, midline, mid-pupillary line and coronal suture | Distance from the true point |
| 2. Incision | No. 11 scalpel | Clicks the mark | Scalpel on the mark |
| 3. Burr hole | Twist drill | Holds the button and releases at the give of the inner table (~7 mm) | Plunging into the brain counts as a complication |
| 4. Dura | Perforator | Opens the dura | — |
| 5. Catheter | EVD catheter | Aims (medial canthus, tragus) and advances until CSF returns | Tip location, depth, structures crossed |
| 6. Review | — | Sees the ideal path, the Kakarla grade and directional feedback | Each extra pass is penalised |

## Controls

| Action | Input |
|---|---|
| Pick up an instrument | Click it in the tray, or press `1`–`5` |
| Use the instrument | Left click |
| Put the instrument down | `H` or `Esc` (left-drag then rotates) |
| Rotate | Right-drag |
| Pan | Middle-drag |
| Zoom | Scroll |
| Camera presets | Front, Right, Left, Top, Surgeon, 3/4 |

Picking the wrong instrument for a step gives a warning. You can switch on **landmark guides** (nasion, midline, 11 cm mark, mid-pupillary lines) and a **target aid** for practice.

## Run it locally

You need Node 20+ and a browser with WebGL (any current Chrome, Edge, Firefox or Safari).

```bash
git clone https://github.com/rithvickk/neurosim.git
cd neurosim
npm install
npm run dev      # opens at http://localhost:5173
```

| Command | What it does |
|---|---|
| `npm run dev` | Starts the dev server with hot reload |
| `npm test` | Runs the unit tests (procedure, scoring, physiology, anatomy) |
| `npm run typecheck` | Type-checks the project |
| `npm run build` | Builds a production version into `dist/` |

## How it works

Built with **TypeScript**, **React** and **three.js**, bundled with **Vite** and tested with **Vitest**.

```
src/
  core/        math (RAS+ millimetres, z up), volume sampling, the scoring phantom
  anatomy/     3D patient models (no React)
    gltfModel.ts        loads a real anatomical GLB described by model.json
    meshClassifier.ts   point-in-mesh tests, so the catheter tip can be scored
    procedural*.ts      fallback placeholder head, built in a Web Worker
  sim/         the rules (no React, unit-tested)
    session.ts          procedure state machine: steps, drilling, complications, passes
    scoring.ts          tip, angle and entry error, Kakarla grade, feedback
    vitals.ts           physiology (ICP, Cushing response) and waveform shapes
    report.ts           exports the session's attempts as CSV
  render/      three.js scene, tissue materials, catheter, wound
  ui/          checklist, instrument tray, vitals monitor, score card
scripts/       builds the default head from BodyParts3D
docs/          model import guide
```

Design decisions:

- **All geometry is in world millimetres (RAS+, z up),** so every score is a physical distance. Any model can be used once it is mapped into that space.
- **Simulation logic is pure.** `core/`, `anatomy/` and `sim/` have no React, so the procedure, scoring and physiology are tested without a browser.
- **Scoring is configurable.** Thresholds are in `DEFAULT_SCORING` in [src/sim/scoring.ts](src/sim/scoring.ts), and penalties are in [src/sim/session.ts](src/sim/session.ts).

## Deployment

Every push to `main` runs the tests and publishes the app to GitHub Pages ([.github/workflows/](.github/workflows/)). To set it up in a fork, open **Settings → Pages** and set **Source** to **GitHub Actions**.

## Credits and licence

- Code: [MIT](LICENSE) © Rithvick Kasireddy
- Head model: [BodyParts3D](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html), © The Database Center for Life Science, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

Models you import carry their own licences. Keep their attribution in `model.json`.
