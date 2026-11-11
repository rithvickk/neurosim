import * as THREE from 'three';
import type { Vec3 } from '../core/math';

/**
 * Point-in-mesh by ray parity: a point is inside a closed surface if a ray from
 * it crosses the surface an odd number of times. Three rays and a majority vote
 * make it tolerant of small holes in imported anatomical meshes.
 *
 * Meshes must already be in world (RAS mm) coordinates.
 */
const DIRS = [
  new THREE.Vector3(0.5773, 0.5774, 0.5775).normalize(),
  new THREE.Vector3(-0.7071, 0.1, 0.7).normalize(),
  new THREE.Vector3(0.2, -0.9, -0.38).normalize(),
];

const raycaster = new THREE.Raycaster();
const origin = new THREE.Vector3();

/** Raycast-only copy of a mesh: double-sided so back faces count, never rendered. */
export function makeProbe(geometry: THREE.BufferGeometry): THREE.Mesh {
  const m = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  m.updateMatrixWorld(true);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return m;
}

function crossings(mesh: THREE.Mesh, dir: THREE.Vector3): number {
  raycaster.set(origin, dir);
  const hits = raycaster.intersectObject(mesh, false);
  let n = 0, last = -Infinity;
  for (const h of hits) {
    if (h.distance - last > 1e-4) n++; // ignore duplicate hits on shared edges
    last = h.distance;
  }
  return n;
}

export function isInside(mesh: THREE.Mesh, p: Vec3): boolean {
  const bb = mesh.geometry.boundingBox!;
  if (p[0] < bb.min.x || p[1] < bb.min.y || p[2] < bb.min.z || p[0] > bb.max.x || p[1] > bb.max.y || p[2] > bb.max.z) return false;
  origin.set(p[0], p[1], p[2]);
  let votes = 0;
  for (const d of DIRS) if (crossings(mesh, d) % 2 === 1) votes++;
  return votes >= 2;
}

export interface LabeledMesh {
  label: number;
  probe: THREE.Mesh;
}

/**
 * Returns a label function for the scoring engine. Meshes are tested in the
 * order given, so list small structures (ventricles, nuclei) before the brain.
 */
export function meshLabeler(structures: LabeledMesh[]): (p: Vec3) => number {
  return (p) => {
    for (const s of structures) if (isInside(s.probe, p)) return s.label;
    return 0;
  };
}
