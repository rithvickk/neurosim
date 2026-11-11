# NeuroSim: EVD Trajectory Trainer

A browser-based 3D trainer for external ventricular drain (EVD) placement. Students find Kocher's point on a realistic head, aim the catheter in 3D, and get instant scoring, a Kakarla grade and an overlay of the ideal path.

## Run

```bash
npm install
npm run dev      # http://localhost:5173
npm test
```

The app shows a **procedural placeholder head** until a real anatomical model is imported. [docs/MODELS.md](docs/MODELS.md) explains how.

## What a student does

1. **Entry:** rotate the head and click the scalp. Optional landmark guides show the nasion, midline, 11 cm mark and mid-pupillary line.
2. **Aim:** the catheter starts perpendicular to the skull. Drag to move its tip, and check from the front and side views. Set the depth; the catheter has 1 cm marks, as at the bedside.
3. **Pass:** see the score, the Kakarla grade, the tip-to-target distance, the angle error, the distance from Kocher's point, the structures the shaft crossed, and directional feedback. The ideal path appears as a green ghost catheter.
4. **Retry:** session history shows whether the tip error is shrinking.

There are two modes. **Learn** shows a see-through head with the brain and ventricles visible. **Exam** is like the bedside: only the scalp is visible until the pass, then the anatomy is revealed.

## Architecture

```
src/
  core/            math (RAS+ mm), Volume sampling, scoring phantom definition
  anatomy/         3D patient models, no React
    types.ts         AnatomyModel: layers, pick surface, landmarks, classifier
    procedural*.ts   placeholder head/brain/ventricles (built in a Web Worker)
    surfaceNets.ts   SDF → smooth mesh;  sdf.ts / noise.ts: shapes and cortical folds
    gltfModel.ts     imports a real anatomical GLB via model.json
    meshClassifier.ts point-in-mesh, so imported ventricles can be scored
  sim/             scoring, trajectory and session rules, no React, unit-tested
  render/          three.js scene (HeadScene.tsx) and tissue materials
  ui/Panels.tsx    steps, score card, history, layers, camera views
  App.tsx          connects the anatomy, session and scene
```

Design rules:
- **All geometry is in world millimetres (RAS+, z up).** Scores are physically meaningful, and any model can be used once it is mapped into that space.
- **Simulation logic is pure** (`core/`, `anatomy/` and `sim/` have no React). The scoring engine doesn't care whether the anatomy came from the procedural phantom or an imported mesh.
- **Scoring is rule-based and configurable** (`DEFAULT_SCORING` in `sim/scoring.ts`).

Educational use only. Not a medical device.
