import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { distance } from '../core/math';
import { scoreAttempt } from '../sim/scoring';
import { idealTrajectory } from '../sim/trajectory';
import { type ModelManifest, parseGltfAnatomy } from './gltfModel';

/** The head that ships with the app (public/models/default, built by scripts/build-head-model.mjs). */
const dir = 'public/models/default/';
const manifest = JSON.parse(readFileSync(dir + 'model.json', 'utf8')) as ModelManifest;
const glb = readFileSync(dir + manifest.file);
const loaded = parseGltfAnatomy(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength) as ArrayBuffer, manifest);

describe('default head model', () => {
  it('loads every layer with landmarks set', async () => {
    const { anatomy, warnings } = await loaded;
    expect(warnings).toEqual([]);
    expect(anatomy.landmarksSet).toBe(true);
    for (const layer of ['skin', 'skull', 'brain', 'ventricles', 'deep'] as const) expect(anatomy.layers[layer]).not.toBeNull();
  });

  it('is head-sized, in millimetres, facing +y', async () => {
    const { anatomy } = await loaded;
    const { kocher, target, nasion } = anatomy.landmarks;
    expect(nasion![1]).toBeGreaterThan(80); // the face is anterior
    expect(kocher[0]).toBeGreaterThan(20); // right of the midline
    expect(kocher[2]).toBeGreaterThan(50); // on top of the head
    const depth = distance(kocher, target);
    expect(depth).toBeGreaterThan(55);
    expect(depth).toBeLessThan(85);
  });

  it("draws landmark guides, with the 11 cm mark level with Kocher's point", async () => {
    const { anatomy } = await loaded;
    expect(anatomy.guides).toBeDefined();
    expect(Math.abs(anatomy.guides!.userData.elevenCmY - anatomy.landmarks.kocher[1])).toBeLessThan(4);
  });

  it('classifies the target as the right lateral ventricle', async () => {
    const { anatomy } = await loaded;
    expect(anatomy.classifier.region(anatomy.landmarks.target)).toBe('ipsilateral-ventricle');
    expect(anatomy.classifier.region(anatomy.landmarks.kocher)).toBe('outside-brain');
  });

  it('scores the ideal pass as Kakarla grade 1', async () => {
    const { anatomy } = await loaded;
    const { kocher, target } = anatomy.landmarks;
    const ideal = idealTrajectory(kocher, target);
    const r = scoreAttempt(
      { entry: ideal.entry, direction: ideal.direction, depthMm: ideal.depthMm },
      { kocher, target, side: anatomy.side, midlineX: anatomy.midlineX, classify: anatomy.classifier },
    );
    expect(r.grade).toBe(1);
    expect(r.hit).toBe(true);
    expect(r.eloquentCrossed).toEqual([]);
    expect(r.tipToTargetMm).toBeLessThan(1);
  });
});
