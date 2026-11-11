import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PHANTOM } from '../core/phantom';
import { ellipsoid } from './sdf';
import { surfaceNets } from './surfaceNets';
import { isInside, makeProbe, meshLabeler } from './meshClassifier';
import { buildProceduralAnatomy } from './procedural';

function geometryFrom(m: { positions: Float32Array; indices: Uint32Array }) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
  g.setIndex(new THREE.BufferAttribute(m.indices, 1));
  return g;
}

describe('surface nets', () => {
  const mesh = surfaceNets(ellipsoid([0, 0, 0], [20, 30, 25]), [-25, -35, -30], [25, 35, 30], 1);
  const g = geometryFrom(mesh);

  it('produces a closed surface close to the analytic shape', () => {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i += 97) {
      const r = Math.hypot(p.getX(i) / 20, p.getY(i) / 30, p.getZ(i) / 25);
      expect(Math.abs(r - 1)).toBeLessThan(0.05);
    }
  });

  it('winds triangles so face normals point outward', () => {
    const idx = g.index!, p = g.attributes.position;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    let outward = 0, total = 0;
    for (let t = 0; t < idx.count; t += 3 * 13) {
      a.fromBufferAttribute(p, idx.getX(t)); b.fromBufferAttribute(p, idx.getX(t + 1)); c.fromBufferAttribute(p, idx.getX(t + 2));
      const n = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));
      const centroid = a.clone().add(b).add(c).divideScalar(3);
      if (n.dot(centroid) > 0) outward++;
      total++;
    }
    expect(outward / total).toBeGreaterThan(0.99);
  });

  it('point-in-mesh works on the generated surface', () => {
    const probe = makeProbe(g);
    expect(isInside(probe, [0, 0, 0])).toBe(true);
    expect(isInside(probe, [15, 0, 0])).toBe(true);
    expect(isInside(probe, [22, 0, 0])).toBe(false);
    expect(meshLabeler([{ label: 7, probe }])([0, 10, 5])).toBe(7);
  });
});

describe('procedural anatomy', () => {
  const t0 = performance.now();
  const a = buildProceduralAnatomy();
  const ms = performance.now() - t0;

  it('builds in a reasonable time', () => {
    console.log(`procedural anatomy built in ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(8000);
  });

  it('ventricle mesh contains the target', () => {
    const vm = a.layers.ventricles as THREE.Mesh;
    expect(isInside(makeProbe(vm.geometry), PHANTOM.target)).toBe(true);
  });

  it('scalp surface passes through Kocher\u2019s point', () => {
    const [x, y, z] = a.landmarks.kocher;
    const ray = new THREE.Raycaster(new THREE.Vector3(x, y, 200), new THREE.Vector3(0, 0, -1));
    const hit = ray.intersectObject(a.pickSurface)[0];
    expect(Math.abs(hit.point.z - z)).toBeLessThan(1.5);
  });

  it('11 cm guide mark lands near Kocher\u2019s point', () => {
    expect(Math.abs(a.guides!.userData.elevenCmY - a.landmarks.kocher[1])).toBeLessThan(6);
  });
});
