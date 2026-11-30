import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3 } from '../core/math';
import type { LabelScheme, Side } from '../sim/caseTypes';
import { makeTipClassifier } from '../sim/scoring';
import { layerMaterial } from '../render/materials';
import { buildSurfaceGuides } from './guides';
import { type LabeledMesh, makeProbe, meshLabeler } from './meshClassifier';
import type { AnatomyModel, LayerId } from './types';

/**
 * public/models/<id>/model.json — maps a real anatomical model (GLB) onto the
 * simulator. See docs/MODELS.md. Mesh names are matched with simple globs
 * (`*` wildcard, case-insensitive) against each mesh's name and its parents'.
 */
export interface ModelManifest {
  title: string;
  /** .glb / .gltf file next to model.json. */
  file: string;
  attribution?: string;
  /** Multiply model units to get millimetres (glTF metres → 1000). Default 1000. */
  scale?: number;
  /** "gltf": +Y up, +Z = face/anterior (glTF convention). "ras": already RAS. Default "gltf". */
  axes?: 'gltf' | 'ras';
  /** Extra rotation (degrees, about RAS x, y, z) and translation (mm), applied last. */
  rotateDeg?: Vec3;
  translate?: Vec3;
  /** Keep the model's own materials/textures instead of NeuroSim's tissue materials. */
  keepMaterials?: boolean;
  side: Side;
  midlineX?: number;
  /** RAS mm, measured in the app (landmark setup mode). */
  landmarks?: { kocher?: Vec3; target?: Vec3; nasion?: Vec3 };
  parts: {
    skin: string[];
    skull?: string[];
    brain?: string[];
    /** Brain tissue that is scored but not drawn (white matter under the cortex). */
    brainInterior?: string[];
    ventricleRight: string[];
    ventricleLeft: string[];
    ventricleOther?: string[];
    /** Extra-axial / cisternal CSF if the model has it. */
    nonTargetCsf?: string[];
    /** Eloquent deep structures, by display name: { "R thalamus": ["Thalamus_R*"] } */
    eloquent?: Record<string, string[]>;
  };
}

const LBL = { vR: 1, vL: 2, vO: 3, csf: 4, brain: 5, deep0: 10 };

const glob = (pattern: string) =>
  new RegExp('^' + pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i');

function namesOf(o: THREE.Object3D): string[] {
  const out: string[] = [];
  for (let n: THREE.Object3D | null = o; n; n = n.parent) if (n.name) out.push(n.name);
  return out;
}

const isZero = (v?: Vec3) => !v || v.every((c) => c === 0);

/** Reverse triangle winding (needed when a transform mirrors the mesh). */
function flipWinding(g: THREE.BufferGeometry) {
  if (g.index) {
    const a = g.index.array;
    for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }
    g.index.needsUpdate = true;
  } else {
    for (const attr of Object.values(g.attributes)) {
      const n = attr.itemSize, arr = attr.array as Float32Array;
      for (let v = 0; v < attr.count; v += 3) for (let k = 0; k < n; k++) {
        const t = arr[(v + 1) * n + k]; arr[(v + 1) * n + k] = arr[(v + 2) * n + k]; arr[(v + 2) * n + k] = t;
      }
      attr.needsUpdate = true;
    }
  }
}

/**
 * Scanned skin usually has open eye slits with no eyes behind them, so the
 * skull shows through. Find each slit (where rays pass through the face beside
 * the nasion) and fill it with a closed lid, as in theatre where the eyes are taped.
 */
function closedEyelids(pick: THREE.Mesh, nasion: Vec3, midlineX: number, mat: THREE.Material | null): THREE.Mesh[] {
  const rc = new THREE.Raycaster();
  const front = (x: number, z: number) => {
    rc.set(new THREE.Vector3(x, nasion[1] + 150, z), new THREE.Vector3(0, -1, 0));
    const h = rc.intersectObject(pick, false)[0];
    return h ? h.point.y : -Infinity;
  };
  const out: THREE.Mesh[] = [];
  for (const side of [1, -1]) {
    // Sample the face in the orbital region: 14–52 mm lateral, 34 mm below to 8 mm above the nasion.
    const grid: { x: number; z: number; y: number }[] = [];
    for (let dx = 14; dx <= 52; dx += 1.5) for (let dz = -34; dz <= 8; dz += 1.5) {
      const x = midlineX + side * dx, z = nasion[2] + dz, y = front(x, z);
      if (y > -Infinity) grid.push({ x, z, y });
    }
    if (!grid.length) continue;
    // The opening: rays that pass through the face into the head (> 25 mm behind the face around them).
    const faceY = [...grid].sort((p, q) => p.y - q.y)[Math.floor(grid.length / 2)].y;
    const hole = grid.filter((g) => g.y < faceY - 25);
    if (!hole.length) continue;
    const box = new THREE.Box2();
    hole.forEach((g) => box.expandByPoint(new THREE.Vector2(g.x, g.z)));
    const c = box.getCenter(new THREE.Vector2()), size = box.getSize(new THREE.Vector2());
    // Lid level: the skin just around the opening.
    const rx = size.x / 2 + 3, rz = size.y / 2 + 3, ry = 8;
    const rim = grid
      .filter((g) => g.y >= faceY - 25 && Math.abs(g.x - c.x) < rx + 3 && Math.abs(g.z - c.y) < rz + 3)
      .map((g) => g.y).sort((p, q) => p - q);
    if (!rim.length) continue;
    const rimY = rim[Math.floor(rim.length / 2)];
    const lid = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), mat ?? new THREE.MeshStandardMaterial({ color: '#d9a28a' }));
    lid.scale.set(rx, ry, rz);
    lid.position.set(c.x, rimY - 1.5 - ry, c.y); // lid front just behind the rim of the opening
    lid.name = side > 0 ? 'Eyelid_R' : 'Eyelid_L';
    out.push(lid);
  }
  return out;
}

export async function loadGltfAnatomy(baseUrl: string, m: ModelManifest): Promise<{ anatomy: AnatomyModel; warnings: string[] }> {
  const gltf = await new GLTFLoader().loadAsync(baseUrl + m.file);
  return buildGltfAnatomy(gltf.scene, m);
}

/** Same, from an in-memory .glb (used by tests, which have no server to fetch from). */
export async function parseGltfAnatomy(glb: ArrayBuffer, m: ModelManifest): Promise<{ anatomy: AnatomyModel; warnings: string[] }> {
  const gltf = await new GLTFLoader().parseAsync(glb, '');
  return buildGltfAnatomy(gltf.scene, m);
}

function buildGltfAnatomy(root: THREE.Object3D, m: ModelManifest): { anatomy: AnatomyModel; warnings: string[] } {
  root.updateMatrixWorld(true);

  // Model space → RAS millimetres.
  const toRas = new THREE.Matrix4();
  if ((m.axes ?? 'gltf') === 'gltf') {
    // glTF: X = model's left, Y = up, Z = forward(anterior)  →  RAS: x = -X, y = Z, z = Y
    toRas.set(-1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1);
  }
  const s = m.scale ?? 1000;
  const M = new THREE.Matrix4()
    .makeTranslation(...(m.translate ?? [0, 0, 0]))
    .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(
      THREE.MathUtils.degToRad(m.rotateDeg?.[0] ?? 0), THREE.MathUtils.degToRad(m.rotateDeg?.[1] ?? 0), THREE.MathUtils.degToRad(m.rotateDeg?.[2] ?? 0))))
    .multiply(toRas)
    .multiply(new THREE.Matrix4().makeScale(s, s, s));

  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  console.info('[NeuroSim] meshes in model:', meshes.map((x) => namesOf(x).join(' < ')));

  /** Baked copy of every mesh whose name matches one of the patterns. */
  const take = (patterns: string[] | undefined, layer: LayerId | null): THREE.Mesh[] => {
    if (!patterns?.length) return [];
    const res = patterns.map(glob);
    return meshes.filter((x) => namesOf(x).some((n) => res.some((r) => r.test(n)))).map((x) => {
      const geo = x.geometry.clone();
      const T = new THREE.Matrix4().multiplyMatrices(M, x.matrixWorld);
      geo.applyMatrix4(T);
      if (T.determinant() < 0) flipWinding(geo);
      geo.computeVertexNormals();
      const mat = m.keepMaterials || !layer ? (x.material as THREE.Material).clone() : layerMaterial(layer);
      return new THREE.Mesh(geo, mat);
    });
  };

  const warnings: string[] = [];
  const group = (layer: LayerId, ms: THREE.Mesh[]) => {
    if (!ms.length) return null;
    const g = new THREE.Group();
    g.add(...ms);
    g.name = layer;
    return g;
  };
  const need = (label: string, ms: THREE.Mesh[]) => { if (!ms.length) warnings.push(`no meshes matched parts.${label}`); return ms; };

  const skin = need('skin', take(m.parts.skin, 'skin'));
  const skull = take(m.parts.skull, 'skull');
  const brain = take(m.parts.brain, 'brain');
  const brainInterior = take(m.parts.brainInterior, null);
  const vR = need('ventricleRight', take(m.parts.ventricleRight, 'ventricles'));
  const vL = need('ventricleLeft', take(m.parts.ventricleLeft, 'ventricles'));
  const vO = take(m.parts.ventricleOther, 'ventricles');
  const csf = take(m.parts.nonTargetCsf, null);
  const deepEntries = Object.entries(m.parts.eloquent ?? {}).map(([name, pats], i) => ({ name, label: LBL.deep0 + i, meshes: take(pats, 'deep') }));
  if (!skin.length) throw new Error(`model.json: no meshes matched parts.skin. Mesh names are listed in the browser console.`);

  // Classifier: small structures first, brain last.
  const labeled: LabeledMesh[] = [];
  const addProbes = (ms: THREE.Mesh[], label: number, enclosed = false) => ms.forEach((x) => labeled.push({ label, probe: makeProbe(x.geometry), enclosed }));
  addProbes(vR, LBL.vR); addProbes(vL, LBL.vL); addProbes(vO, LBL.vO);
  deepEntries.forEach((d) => addProbes(d.meshes, d.label));
  addProbes(csf, LBL.csf);
  addProbes(brain, LBL.brain, true); // sulcal CSF between cortex and white matter scores as brain
  addProbes(brainInterior, LBL.brain, true);

  const names: Record<number, string> = { [LBL.vR]: 'R lateral ventricle', [LBL.vL]: 'L lateral ventricle', [LBL.vO]: '3rd/4th ventricle', [LBL.csf]: 'extra-axial CSF', [LBL.brain]: 'brain' };
  deepEntries.forEach((d) => { names[d.label] = d.name; });
  const labels: LabelScheme = {
    ventricleRight: [LBL.vR], ventricleLeft: [LBL.vL], ventricleOther: [LBL.vO],
    eloquent: deepEntries.map((d) => d.label), nonTargetCsf: [LBL.csf], names,
  };

  // Pick surface: all skin meshes merged (positions only).
  const pickGeo = mergeGeometries(skin.map((x) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', x.geometry.attributes.position.clone());
    if (x.geometry.index) g.setIndex(x.geometry.index.clone());
    return g.index ? g.toNonIndexed() : g;
  }), false);
  const pick = new THREE.Mesh(pickGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  pick.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(group('skin', skin)!);
  const center = box.getCenter(new THREE.Vector3());
  const brainBox = brain.length ? new THREE.Box3().setFromObject(group('brain', brain)!) : box;
  const focus = brainBox.getCenter(new THREE.Vector3());

  const kocher = m.landmarks?.kocher, target = m.landmarks?.target;
  const landmarksSet = !isZero(kocher) && !isZero(target);
  if (!landmarksSet) warnings.push('landmarks.kocher / landmarks.target are not set: landmark setup mode, scoring off');

  const anatomy: AnatomyModel = {
    title: m.title,
    attribution: m.attribution,
    isPlaceholder: false,
    side: m.side,
    midlineX: m.midlineX ?? center.x,
    landmarks: { kocher: kocher ?? [0, 0, 0], target: target ?? [0, 0, 0], nasion: m.landmarks?.nasion },
    landmarksSet,
    layers: {
      skin: group('skin', skin),
      skull: group('skull', skull),
      brain: group('brain', brain),
      ventricles: group('ventricles', [...vR, ...vL, ...vO]),
      deep: group('deep', deepEntries.flatMap((d) => d.meshes)),
    },
    pickSurface: pick,
    center: [center.x, center.y, center.z],
    classifier: makeTipClassifier(meshLabeler(labeled), { side: m.side, labels }),
    focus: [focus.x, focus.y, focus.z],
  };
  const nasion = m.landmarks?.nasion;
  if (nasion && !isZero(nasion)) {
    anatomy.guides = buildSurfaceGuides(pick, nasion, anatomy.midlineX, anatomy.focus);
    const lids = closedEyelids(pick, nasion, anatomy.midlineX, m.keepMaterials ? null : layerMaterial('skin'));
    if (lids.length) anatomy.layers.skin!.add(...lids);
  }
  return { anatomy, warnings };
}
