import * as THREE from 'three';
import type { Vec3 } from '../core/math';

/**
 * Bedside landmark guides drawn on any scalp mesh: the nasion, the midline over
 * the vertex, both mid-pupillary lines and the mark 11 cm behind the nasion.
 * Points are found by casting rays outward from inside the head, so this works
 * for imported models as well as the placeholder.
 */
export function buildSurfaceGuides(scalp: THREE.Mesh, nasion: Vec3, midlineX: number, inside: Vec3): THREE.Group {
  const g = new THREE.Group();
  const ray = new THREE.Raycaster();
  const lift = 0.8;
  /** Outermost scalp point along a ray from inside the head. */
  const hit = (from: THREE.Vector3, dir: THREE.Vector3): THREE.Vector3 | null => {
    ray.set(from, dir);
    const hits = ray.intersectObject(scalp, false);
    return hits.length ? hits[hits.length - 1].point.clone().addScaledVector(dir, lift) : null;
  };
  /** Sweep a sagittal plane at x from the forehead (a0) back over the top (a1); angles from +y toward +z. */
  const sagittal = (x: number, a0: number, a1: number): THREE.Vector3[] => {
    const from = new THREE.Vector3(x, inside[1], inside[2]), out: THREE.Vector3[] = [];
    for (let a = a0; a <= a1; a += 0.02) {
      const p = hit(from, new THREE.Vector3(0, Math.cos(a), Math.sin(a)));
      if (p) out.push(p);
    }
    return out;
  };

  const dashed = new THREE.LineDashedMaterial({ color: '#ffe08a', dashSize: 3, gapSize: 2 });
  const add = (pts: THREE.Vector3[], mat: THREE.LineBasicMaterial | THREE.LineDashedMaterial = dashed) => {
    if (pts.length < 2) return;
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat);
    l.computeLineDistances();
    g.add(l);
  };

  // Midline from the nasion over the vertex; find the point 110 mm along it.
  const aNasion = Math.atan2(nasion[2] - inside[2], nasion[1] - inside[1]);
  const midline = [new THREE.Vector3(...nasion), ...sagittal(midlineX, aNasion + 0.02, Math.PI * 0.85)];
  add(midline);
  let arc = 0, mark: THREE.Vector3 | null = null;
  for (let i = 1; i < midline.length && !mark; i++) {
    arc += midline[i].distanceTo(midline[i - 1]);
    if (arc >= 110) mark = midline[i];
  }

  // Mid-pupillary lines, 3 cm either side of the midline.
  for (const s of [1, -1]) add(sagittal(midlineX + 30 * s, 0.15, Math.PI * 0.6));

  // The 11 cm mark, drawn across the scalp.
  if (mark) {
    const from = new THREE.Vector3(midlineX, mark.y, inside[2]), across: THREE.Vector3[] = [];
    for (let b = -0.6; b <= 0.6; b += 0.03) {
      const p = hit(from, new THREE.Vector3(Math.sin(b), 0, Math.cos(b)));
      if (p) across.push(p);
    }
    add(across, new THREE.LineBasicMaterial({ color: '#ffb347' }));
    g.userData.elevenCmY = mark.y;
  }

  const dot = new THREE.Mesh(new THREE.SphereGeometry(1.8, 16, 12), new THREE.MeshBasicMaterial({ color: '#ffe08a' }));
  dot.position.set(...nasion);
  g.add(dot);
  return g;
}
