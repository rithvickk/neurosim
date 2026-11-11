import * as THREE from 'three';
import type { Vec3 } from '../core/math';
import { PHANTOM, deepNuclei, scalpZ } from '../core/phantom';
import { createVolume } from '../core/volume';
import { FREESURFER_LABELS } from '../sim/caseTypes';
import { makeTipClassifier, volumeLabeler } from '../sim/scoring';
import { layerMaterial } from '../render/materials';
import { noise3 } from './noise';
import { type GeoData, type ProceduralData, buildProceduralData } from './proceduralData';
import type { AnatomyModel } from './types';

/**
 * Procedural placeholder anatomy, built from the same definition as the
 * scoring phantom (core/phantom.ts) so what the student sees is what is scored.
 * Heavy geometry comes from proceduralData.ts (run in a worker); this file
 * assembles meshes and adds the cheap parts. Replace with a real anatomical
 * model for training (docs/MODELS.md).
 */

const H = PHANTOM.head;

function toGeometry(d: GeoData) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(d.positions, 3));
  g.setIndex(new THREE.BufferAttribute(d.indices, 1));
  if (d.colors) g.setAttribute('color', new THREE.BufferAttribute(d.colors, 3));
  g.computeVertexNormals();
  return g;
}

function buildBrain(d: ProceduralData): THREE.Group {
  const brainMat = layerMaterial('brain', { vertexColors: true });
  const group = new THREE.Group();
  group.add(new THREE.Mesh(toGeometry(d.cerebrum), brainMat));
  group.add(new THREE.Mesh(toGeometry(d.cerebellum), brainMat));
  const bs = new THREE.CylinderGeometry(11, 9, 70, 48, 1);
  bs.rotateX(Math.PI / 2);
  bs.rotateX(-0.25);
  bs.translate(0, -20, -68);
  group.add(new THREE.Mesh(bs, layerMaterial('deep')));
  return group;
}

/** Eyes give the face its landmarks (nasion, pupils) for Kocher's point. */
function buildEyes(): THREE.Group {
  const g = new THREE.Group();
  for (const s of [1, -1]) {
    const geo = new THREE.SphereGeometry(11, 48, 32);
    geo.rotateX(Math.PI / 2); // poles along y (looking forward)
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const sclera = new THREE.Color('#f1ece4'), iris = new THREE.Color('#5a3b24'), pupil = new THREE.Color('#0a0a0a');
    for (let i = 0; i < pos.count; i++) {
      const a = Math.acos(Math.min(1, pos.getY(i) / 11));
      const c = a < 0.14 ? pupil : a < 0.36 ? iris : sclera;
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const m = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.15, clearcoat: 1 }));
    m.position.set(30 * s, 76, -25); // recessed in the socket, behind the skin line
    g.add(m);
  }
  return g;
}

/** Cranial vault (skull cap) with dark suture lines. */
function buildSkull(): { skull: THREE.Object3D; sutures: THREE.Object3D } {
  const r: Vec3 = [H[0] - 6, H[1] - 6, H[2] - 6];
  const geo = new THREE.SphereGeometry(1, 160, 110, 0, Math.PI * 2, 0, Math.acos(-52 / r[2]));
  geo.rotateX(Math.PI / 2);
  geo.scale(r[0], r[1], r[2]);
  const skull = new THREE.Mesh(geo, layerMaterial('skull'));

  /** Point on the skull above (x, y), or null if (x, y) is off the vault. */
  const onSkull = (x: number, y: number, lift = 0.4): THREE.Vector3 | null => {
    const q = 1 - (x / r[0]) ** 2 - (y / r[1]) ** 2;
    return q < 0.02 ? null : new THREE.Vector3(x, y, r[2] * Math.sqrt(q) + lift);
  };
  const wiggle = (t: number) => 1.2 * noise3(t * 0.6, 3.1, 0.5) + 0.5 * Math.sin(t * 2.3);
  const lines = new THREE.Group();
  const mat = new THREE.LineBasicMaterial({ color: '#6b5a44' });
  const add = (pts: (THREE.Vector3 | null)[]) =>
    lines.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.filter((v): v is THREE.Vector3 => !!v)), mat));

  // Coronal suture (bregma at its midpoint), sagittal suture, lambdoid suture.
  const cy = PHANTOM.coronalSutureY, ly = PHANTOM.lambdaY;
  const coronal: (THREE.Vector3 | null)[] = [];
  for (let x = -60; x <= 60; x += 1) coronal.push(onSkull(x, cy + wiggle(x)));
  add(coronal);
  const sagittal: (THREE.Vector3 | null)[] = [];
  for (let y = cy; y >= ly; y -= 1) sagittal.push(onSkull(wiggle(y) * 0.8, y));
  add(sagittal);
  const lambdoid: (THREE.Vector3 | null)[] = [];
  for (let x = -58; x <= 58; x += 1) lambdoid.push(onSkull(x, ly - Math.abs(x) * 0.55 + wiggle(x)));
  add(lambdoid);
  return { skull, sutures: lines };
}

function buildDeep(): THREE.Group {
  const g = new THREE.Group();
  const caudate = layerMaterial('deep');
  const thalamus = layerMaterial('deep');
  thalamus.color.set('#b49a8e');
  for (const e of deepNuclei()) {
    const geo = new THREE.SphereGeometry(1, 40, 28);
    geo.scale(e.r[0], e.r[1], e.r[2]);
    geo.translate(e.c[0], e.c[1], e.c[2]);
    g.add(new THREE.Mesh(geo, e.label === 49 || e.label === 10 ? thalamus : caudate));
  }
  return g;
}

/** Nasion, midline, mid-pupillary line and the 11 cm mark: the bedside recipe for Kocher's point. */
function buildGuides(): THREE.Group {
  const g = new THREE.Group();
  const lift = 0.6;
  const pt = (x: number, y: number) => new THREE.Vector3(x, y, scalpZ(x, y) + lift);
  const lineMat = new THREE.LineDashedMaterial({ color: '#ffe08a', dashSize: 3, gapSize: 2 });
  const add = (pts: THREE.Vector3[], mat: THREE.LineBasicMaterial | THREE.LineDashedMaterial = lineMat) => {
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat);
    l.computeLineDistances();
    g.add(l);
  };

  // Midline from nasion over the vertex; find the point 110 mm along it.
  const midline: THREE.Vector3[] = [new THREE.Vector3(...PHANTOM.nasion)];
  let arc = 0, markY = 0;
  for (let y = 93; y >= -60; y -= 1) {
    const p = pt(0, y);
    arc += p.distanceTo(midline[midline.length - 1]);
    midline.push(p);
    if (!markY && arc >= 110) markY = y;
  }
  add(midline);
  // Mid-pupillary lines
  for (const s of [1, -1]) {
    const mp: THREE.Vector3[] = [];
    for (let y = 80; y >= 0; y -= 1) mp.push(pt(30 * s, y));
    add(mp);
  }
  // 11 cm transverse mark
  const mark: THREE.Vector3[] = [];
  for (let x = -40; x <= 40; x += 1) mark.push(pt(x, markY));
  add(mark, new THREE.LineBasicMaterial({ color: '#ffb347' }));

  const dot = (p: Vec3, color: string) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1.8, 16, 12), new THREE.MeshBasicMaterial({ color }));
    m.position.set(...p);
    g.add(m);
  };
  dot(PHANTOM.nasion, '#ffe08a');
  g.userData.elevenCmY = markY;
  return g;
}

/** Assemble the model from precomputed geometry. */
export function assembleProceduralAnatomy(d: ProceduralData): AnatomyModel {
  const seg = createVolume(d.segmentation.dims, d.segmentation.data, d.segmentation.affine, { computeRange: false });
  const [kx, ky] = PHANTOM.kocherXY;

  const skinGeo = toGeometry(d.skin);
  const skin = new THREE.Group();
  skin.add(new THREE.Mesh(skinGeo, layerMaterial('skin')), buildEyes());

  const { skull, sutures } = buildSkull();
  const skullGroup = new THREE.Group();
  skullGroup.add(skull, sutures);

  const pick = new THREE.Mesh(skinGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  pick.updateMatrixWorld(true);

  return {
    title: 'Procedural head (placeholder anatomy)',
    isPlaceholder: true,
    side: 'right',
    midlineX: 0,
    landmarks: { kocher: [kx, ky, scalpZ(kx, ky)], target: PHANTOM.target, nasion: PHANTOM.nasion },
    landmarksSet: true,
    layers: {
      skin,
      skull: skullGroup,
      brain: buildBrain(d),
      ventricles: new THREE.Mesh(toGeometry(d.ventricles), layerMaterial('ventricles')),
      deep: buildDeep(),
    },
    pickSurface: pick,
    center: [0, 0, 0],
    // Scored against the phantom label volume, which shares this geometry.
    classifier: makeTipClassifier(volumeLabeler(seg), { side: 'right', labels: FREESURFER_LABELS }),
    guides: buildGuides(),
    focus: [0, 10, 20],
  };
}

/** Synchronous build (tests, or browsers without module workers). */
export function buildProceduralAnatomy(): AnatomyModel {
  return assembleProceduralAnatomy(buildProceduralData());
}

/** Build in a Web Worker so the UI stays responsive (~3–6 s of geometry work). */
export function loadProceduralAnatomy(): Promise<AnatomyModel> {
  if (typeof Worker === 'undefined') return Promise.resolve(buildProceduralAnatomy());
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./procedural.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<ProceduralData>) => { w.terminate(); resolve(assembleProceduralAnatomy(e.data)); };
    w.onerror = (e) => { w.terminate(); reject(new Error(e.message || 'Anatomy worker failed')); };
    w.postMessage(null);
  });
}
