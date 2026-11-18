// Builds public/models/default/{head.glb,model.json} from BodyParts3D 4.0 OBJ files.
//
//   node scripts/build-head-model.mjs <dir>
//
// <dir> must contain the two extracted archives from
// https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/ :
//   partof_BP3D_4.0_obj_99/   and   isa_BP3D_4.0_obj_99/
//
// BodyParts3D, © The Database Center for Life Science, licensed under CC BY 4.0.
//
// BodyParts3D space is millimetres with +x = patient left, +y = posterior, +z = up.
// NeuroSim wants RAS (+x right, +y anterior, +z up), so RAS = (-x, -y, z) - origin.
// The GLB is written the glTF way (metres, +Y up, +Z anterior) and model.json says so.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MeshoptSimplifier } from 'meshoptimizer';

const src = process.argv[2];
if (!src) { console.error('usage: node scripts/build-head-model.mjs <BodyParts3D dir>'); process.exit(1); }
const outDir = process.argv[3] ?? 'public/models/default';
await MeshoptSimplifier.ready;

// ---------- element files ----------
const SKIN = 'FJ2810';
const SKULL = ['FJ3199', 'FJ3200', 'FJ3263', 'FJ3265', 'FJ3269', 'FJ3272', 'FJ3273', 'FJ3274', 'FJ3281', 'FJ3287', 'FJ3289',
  'FJ3309', 'FJ3369', 'FJ3371', 'FJ3375', 'FJ3378', 'FJ3379', 'FJ3380', 'FJ3386', 'FJ3392', 'FJ3394', 'FJ3395'];
const VENT = { Ventricle_Lateral_R: 'FJ1814', Ventricle_Lateral_L: 'FJ1767', Ventricle_Third: 'FJ1730', Ventricle_Aqueduct: 'FJ1738', Ventricle_Fourth: 'FJ1731' };
const DEEP = {
  Thalamus_R: 'FJ1827', Thalamus_L: 'FJ1782', Caudate_R: 'FJ1802', Caudate_L: 'FJ1754',
  InternalCapsule_R: 'FJ1751', InternalCapsule_L: 'FJ1750',
};
// Counted as brain for scoring, but not drawn (they sit under the cortex).
const INNER = ['FJ1758', 'FJ1806', 'FJ1759', 'FJ1807', 'FJ1748', 'FJ1749', 'FJ1760', 'FJ1808', 'FJ1743', 'FJ1795', 'FJ1780', 'FJ1828',
  'FJ1762', 'FJ1810', 'FJ1779', 'FJ1826', 'FJ1823', 'FJ1776', 'FJ1805', 'FJ1757'];
// The visible brain surface: gyri and lobes, cerebellum, brainstem.
const OUTER = ['FJ1732', 'FJ1733', 'FJ1739', 'FJ1740', 'FJ1744', 'FJ1745', 'FJ1746', 'FJ1747', 'FJ1783', 'FJ1784', 'FJ1785', 'FJ1786',
  'FJ1787', 'FJ1788', 'FJ1789', 'FJ1790', 'FJ1791', 'FJ1792', 'FJ1797', 'FJ1798', 'FJ1800', 'FJ1801', 'FJ1833', 'FJ1834',
  'FJ1835', 'FJ1836', 'FJ1841', 'FJ1842', 'FJ1781', 'FJ1830', 'FJ1769', 'FJ1831', 'FJ1770', 'FJ1817', 'FJ1775', 'FJ1822'];

// ---------- mesh helpers ----------
function readObj(id) {
  const path = ['partof_BP3D_4.0_obj_99', 'isa_BP3D_4.0_obj_99'].map((d) => join(src, d, `${id}.obj`)).find(existsSync);
  if (!path) throw new Error(`missing ${id}.obj under ${src}`);
  const pos = [], idx = [];
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (line.startsWith('v ')) { const p = line.split(/\s+/); pos.push(+p[1], +p[2], +p[3]); }
    else if (line.startsWith('f ')) {
      const v = line.trim().split(/\s+/).slice(1).map((t) => parseInt(t, 10) - 1);
      for (let i = 1; i + 1 < v.length; i++) idx.push(v[0], v[i], v[i + 1]);
    }
  }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
}

function merge(meshes) {
  const pos = new Float32Array(meshes.reduce((n, m) => n + m.pos.length, 0));
  const idx = new Uint32Array(meshes.reduce((n, m) => n + m.idx.length, 0));
  let vp = 0, ip = 0;
  for (const m of meshes) {
    pos.set(m.pos, vp * 3);
    for (let i = 0; i < m.idx.length; i++) idx[ip + i] = m.idx[i] + vp;
    vp += m.pos.length / 3; ip += m.idx.length;
  }
  return { pos, idx };
}

/** Drop unused vertices. */
function compact({ pos, idx }) {
  const map = new Int32Array(pos.length / 3).fill(-1);
  const out = [];
  const nidx = new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i++) {
    const v = idx[i];
    if (map[v] < 0) { map[v] = out.length / 3; out.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); }
    nidx[i] = map[v];
  }
  return { pos: new Float32Array(out), idx: nidx };
}

function simplify(mesh, ratio, maxErr = 0.01) {
  if (ratio >= 1) return mesh;
  const target = Math.floor((mesh.idx.length / 3) * ratio) * 3;
  const [idx] = MeshoptSimplifier.simplify(mesh.idx, mesh.pos, 3, target, maxErr);
  return compact({ pos: mesh.pos, idx });
}

function keepTriangles(mesh, test) {
  const idx = [];
  for (let i = 0; i < mesh.idx.length; i += 3) {
    const t = [mesh.idx[i], mesh.idx[i + 1], mesh.idx[i + 2]];
    if (t.every((v) => test(mesh.pos[v * 3], mesh.pos[v * 3 + 1], mesh.pos[v * 3 + 2]))) idx.push(...t);
  }
  return compact({ pos: mesh.pos, idx: new Uint32Array(idx) });
}

function bounds(mesh) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.pos.length; i++) { const k = i % 3; if (mesh.pos[i] < min[k]) min[k] = mesh.pos[i]; if (mesh.pos[i] > max[k]) max[k] = mesh.pos[i]; }
  return { min, max };
}

/** Möller–Trumbore: distances along the ray to every triangle hit. */
function rayHits(mesh, o, d) {
  const { pos, idx } = mesh, hits = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const e1x = pos[b] - pos[a], e1y = pos[b + 1] - pos[a + 1], e1z = pos[b + 2] - pos[a + 2];
    const e2x = pos[c] - pos[a], e2y = pos[c + 1] - pos[a + 1], e2z = pos[c + 2] - pos[a + 2];
    const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) continue;
    const inv = 1 / det, tx = o[0] - pos[a], ty = o[1] - pos[a + 1], tz = o[2] - pos[a + 2];
    const u = (tx * px + ty * py + tz * pz) * inv;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
    if (v < 0 || u + v > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (t > 1e-6) hits.push(t);
  }
  return hits.sort((x, y) => x - y);
}
const norm = (v) => { const l = Math.hypot(...v); return v.map((c) => c / l); };
const along = (o, d, t) => [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const PARITY_DIRS = [norm([0.5773, 0.5774, 0.5775]), norm([-0.7071, 0.1, 0.7]), norm([0.2, -0.9, -0.38])];
function inside(mesh, p) {
  let votes = 0;
  for (const d of PARITY_DIRS) {
    let n = 0, last = -Infinity;
    for (const t of rayHits(mesh, p, d)) { if (t - last > 1e-4) n++; last = t; }
    if (n % 2 === 1) votes++;
  }
  return votes >= 2;
}
/** Farthest surface point from `o` along `d` (the outer skin, past any inner folds). */
function outerHit(mesh, o, d) {
  const h = rayHits(mesh, o, d);
  return h.length ? along(o, d, h[h.length - 1]) : null;
}

// ---------- load, convert to RAS ----------
const raw = {
  outer: OUTER.map(readObj),
  inner: INNER.map(readObj),
  vent: Object.fromEntries(Object.entries(VENT).map(([k, id]) => [k, readObj(id)])),
  deep: Object.fromEntries(Object.entries(DEEP).map(([k, id]) => [k, readObj(id)])),
  skull: SKULL.map(readObj),
  skin: readObj(SKIN),
};

// Origin: the midline (the left and right halves of the atlas meet at x ≈ -0.65), centre of the brain.
const bb = bounds(merge(raw.outer));
const origin = [-0.65, (bb.min[1] + bb.max[1]) / 2, (bb.min[2] + bb.max[2]) / 2];
const toRas = (m) => {
  const pos = new Float32Array(m.pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] = -(m.pos[i] - origin[0]);
    pos[i + 1] = -(m.pos[i + 1] - origin[1]);
    pos[i + 2] = m.pos[i + 2] - origin[2];
  }
  return { pos, idx: m.idx };
};

// Head only: cut the body skin a little below the chin.
const neckZ = bb.min[2] - 45;
const skinHead = toRas(keepTriangles(raw.skin, (_x, _y, z) => z > neckZ));

const parts = {};
parts.Skin = simplify(skinHead, Math.min(1, 60000 / (skinHead.idx.length / 3)), 0.002);
parts.Skull = simplify(toRas(merge(raw.skull)), 0.4, 0.004);
parts.Brain_Surface = simplify(toRas(merge(raw.outer)), 0.6, 0.004);
parts.BrainInner = simplify(toRas(merge(raw.inner)), 0.3, 0.01);
for (const [k, m] of Object.entries(raw.vent)) parts[k] = toRas(m); // kept exact: they are scored
for (const [k, m] of Object.entries(raw.deep)) parts[k] = simplify(toRas(m), 0.5, 0.005);

// ---------- landmarks ----------
const skin = parts.Skin;
const c = [0, 0, 0]; // brain centre, on the midline

// Front profile of the face on the midline: y of the skin for each height z.
const profile = [];
for (let z = -110; z <= 70; z += 1) {
  const p = outerHit(skin, [0, 0, z], [0, 1, 0]);
  if (p) profile.push(p);
}
// Nose tip = most anterior point below the eyes; nasion = the dip between it and the brow.
const tipI = profile.reduce((best, p, i) => (p[2] < 0 && p[1] > profile[best][1] ? i : best), 0);
let nasI = tipI;
for (let i = tipI + 1; i < profile.length - 1; i++) {
  if (profile[i][1] <= profile[nasI][1]) nasI = i; else if (profile[i][1] > profile[nasI][1] + 0.5) break;
}
if (process.env.DEBUG) console.log(profile.filter((_, i) => i % 4 === 0).map((p) => `${p[2]}:${p[1].toFixed(1)}`).join(" "), "tip", profile[tipI]);
const nasion = profile[nasI];

// Walk back over the scalp along the midline, measuring arc length, to 11 cm behind the nasion.
const a0 = Math.atan2(nasion[2], nasion[1]);
let prev = nasion, arc = 0, mid = null;
for (let a = a0; a < Math.PI * 0.9 && !mid; a += 0.002) {
  const p = outerHit(skin, c, [0, Math.cos(a), Math.sin(a)]);
  if (!p) continue;
  arc += dist(prev, p); prev = p;
  if (arc >= 110) mid = p;
}
// Then 3 cm to the right, again measured along the scalp (in the coronal plane through that point).
let kocher = null; prev = mid; arc = 0;
const cm = [0, mid[1], 0];
for (let b = 0; b < Math.PI / 2 && !kocher; b += 0.002) {
  const p = outerHit(skin, cm, [Math.sin(b), 0, Math.cos(b)]);
  if (!p) continue;
  arc += dist(prev, p); prev = p;
  if (arc >= 30) kocher = p;
}

// Target: the right foramen of Monro, where the right lateral ventricle meets the third.
// Take the closest approach of the two meshes, then step inside the lateral ventricle.
const vR = parts.Ventricle_Lateral_R, v3 = parts.Ventricle_Third;
let best = { d: Infinity, p: null, q: null };
for (let i = 0; i < vR.pos.length; i += 3) for (let j = 0; j < v3.pos.length; j += 3) {
  const d = Math.hypot(vR.pos[i] - v3.pos[j], vR.pos[i + 1] - v3.pos[j + 1], vR.pos[i + 2] - v3.pos[j + 2]);
  if (d < best.d) best = { d, p: [vR.pos[i], vR.pos[i + 1], vR.pos[i + 2]], q: [v3.pos[j], v3.pos[j + 1], v3.pos[j + 2]] };
}
// Centroid of the lateral-ventricle surface within 6 mm of the foramen, pushed inside.
let n = 0; const cen = [0, 0, 0];
for (let i = 0; i < vR.pos.length; i += 3) {
  const p = [vR.pos[i], vR.pos[i + 1], vR.pos[i + 2]];
  if (dist(p, best.p) < 6) { cen[0] += p[0]; cen[1] += p[1]; cen[2] += p[2]; n++; }
}
let target = cen.map((v) => v / n);
if (!inside(vR, target)) {
  const dir = norm([best.p[0] - best.q[0], best.p[1] - best.q[1], best.p[2] - best.q[2]]);
  for (let t = 1; t <= 8 && !inside(vR, target); t += 0.5) target = along(best.p, dir, t);
}
if (!inside(vR, target)) throw new Error('could not place the target inside the right lateral ventricle');

const r1 = (v) => v.map((x) => Math.round(x * 10) / 10);
console.log('nasion', r1(nasion), ' midline 11 cm', r1(mid), ' kocher', r1(kocher));
console.log('foramen gap', best.d.toFixed(2), 'mm  target', r1(target), ' ideal depth', dist(kocher, target).toFixed(1), 'mm');

// ---------- write GLB (glTF axes: X = -RASx, Y = RASz, Z = RASy; metres) ----------
const names = Object.keys(parts);
const chunks = [], bufferViews = [], accessors = [], meshes = [], nodes = [];
let offset = 0;
const push = (typed, target) => {
  const buf = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
  const pad = (4 - (buf.length % 4)) % 4;
  bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, target });
  chunks.push(buf, Buffer.alloc(pad));
  offset += buf.length + pad;
  return bufferViews.length - 1;
};
let triangles = 0;
for (const name of names) {
  const m = parts[name];
  const pos = new Float32Array(m.pos.length);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) {
    const g = [-m.pos[i] / 1000, m.pos[i + 2] / 1000, m.pos[i + 1] / 1000];
    for (let k = 0; k < 3; k++) { pos[i + k] = g[k]; min[k] = Math.min(min[k], pos[i + k]); max[k] = Math.max(max[k], pos[i + k]); }
  }
  const pv = push(pos, 34962), iv = push(m.idx, 34963);
  accessors.push({ bufferView: pv, componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max });
  accessors.push({ bufferView: iv, componentType: 5125, count: m.idx.length, type: 'SCALAR' });
  meshes.push({ name, primitives: [{ attributes: { POSITION: accessors.length - 2 }, indices: accessors.length - 1 }] });
  nodes.push({ name, mesh: meshes.length - 1 });
  triangles += m.idx.length / 3;
  console.log(name.padEnd(22), String(m.idx.length / 3).padStart(7), 'triangles');
}
const bin = Buffer.concat(chunks);
const gltf = {
  asset: { version: '2.0', generator: 'NeuroSim build-head-model', copyright: 'BodyParts3D, © The Database Center for Life Science, licensed under CC BY 4.0' },
  scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes, accessors, bufferViews, buffers: [{ byteLength: bin.length }],
};
let json = Buffer.from(JSON.stringify(gltf));
json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
const chunkHead = (len, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.writeUInt32LE(type, 4); return b; };
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'head.glb'), Buffer.concat([header, chunkHead(json.length, 0x4e4f534a), json, chunkHead(bin.length, 0x004e4942), bin]));

const manifest = {
  title: 'Adult head (BodyParts3D)',
  file: 'head.glb',
  attribution: 'BodyParts3D, © The Database Center for Life Science, licensed under CC BY 4.0',
  scale: 1000,
  axes: 'gltf',
  side: 'right',
  midlineX: 0,
  parts: {
    skin: ['Skin'],
    skull: ['Skull'],
    brain: ['Brain_*'],
    brainInterior: ['BrainInner'],
    ventricleRight: ['Ventricle_Lateral_R'],
    ventricleLeft: ['Ventricle_Lateral_L'],
    ventricleOther: ['Ventricle_Third', 'Ventricle_Aqueduct', 'Ventricle_Fourth'],
    eloquent: {
      'R thalamus': ['Thalamus_R'], 'L thalamus': ['Thalamus_L'],
      'R caudate': ['Caudate_R'], 'L caudate': ['Caudate_L'],
      'R internal capsule': ['InternalCapsule_R'], 'L internal capsule': ['InternalCapsule_L'],
    },
  },
  landmarks: { kocher: r1(kocher), target: r1(target), nasion: r1(nasion) },
};
writeFileSync(join(outDir, 'model.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`wrote ${outDir}/head.glb (${(bin.length / 1e6).toFixed(1)} MB, ${triangles} triangles) and model.json`);
