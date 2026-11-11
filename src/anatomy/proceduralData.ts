import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3 } from '../core/math';
import { PHANTOM, generatePhantomCase, ventricles } from '../core/phantom';
import { ridged, noise3 } from './noise';
import { type SDF, cylinderZ, ellipsoid, smoothSubtract, smoothUnion } from './sdf';
import { surfaceNets } from './surfaceNets';

/**
 * The expensive half of the procedural anatomy: plain typed arrays, so it can
 * run in a Web Worker (procedural.worker.ts) and be transferred without copying.
 */

export interface GeoData {
  positions: Float32Array;
  indices: Uint32Array;
  colors?: Float32Array;
}

export interface ProceduralData {
  skin: GeoData;
  cerebrum: GeoData;
  cerebellum: GeoData;
  ventricles: GeoData;
  segmentation: { dims: [number, number, number]; data: Uint8Array; affine: number[] };
}

const H = PHANTOM.head;
export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Mannequin head: cranial vault + face, nose, ears, eye sockets and neck, smoothly blended. */
function skin(): GeoData {
  const cranium = ellipsoid([0, 0, 0], H);
  const face = ellipsoid([0, 48, -72], [50, 46, 70]);
  const jaw = ellipsoid([0, 60, -118], [36, 30, 22]);
  const nose = ellipsoid([0, 101, -48], [8, 13, 21]);
  const earR = ellipsoid([74, -6, -32], [6, 13, 22]);
  const earL = ellipsoid([-74, -6, -32], [6, 13, 22]);
  const neck = cylinderZ(0, -12, 50, -185, -70);
  const head: SDF = smoothUnion(4, smoothUnion(6, smoothUnion(22, cranium, face, jaw, neck), nose), earR, earL);
  const sockets = smoothUnion(2, ellipsoid([30, 90, -25], [14, 10, 11]), ellipsoid([-30, 90, -25], [14, 10, 11]));
  return surfaceNets(smoothSubtract(6, head, sockets), [-95, -115, -190], [95, 130, 95], 2.5);
}

/** Unit sphere from a subdivided cube: even spacing, no pinched poles. */
function cubeSphere(segments: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(2, 2, 2, segments, segments, segments);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return mergeVertices(g);
}

const BASE = new THREE.Color('#d8b0a6'), SULCUS = new THREE.Color('#87504b'), VESSEL = new THREE.Color('#a3343a');

/** Displace a closed surface along its radial direction and colour sulci darker. */
function folded(g: THREE.BufferGeometry, shape: (p: THREE.Vector3) => { disp: number; dark: number }): GeoData {
  const pos = g.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.copy(p).normalize();
    const { disp, dark } = shape(p);
    p.addScaledVector(n, disp);
    pos.setXYZ(i, p.x, p.y, p.z);
    c.copy(BASE).lerp(SULCUS, dark);
    // Faint surface vessels running in the sulci.
    const v = smoothstep(0.82, 0.97, ridged(p.x * 0.035 + 7, p.y * 0.035, p.z * 0.035, 2));
    c.lerp(VESSEL, v * 0.5);
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  return {
    positions: pos.array as Float32Array,
    indices: Uint32Array.from(g.index!.array as ArrayLike<number>),
    colors,
  };
}

function cerebrum(): GeoData {
  const R: Vec3 = [H[0] - 16, H[1] - 16, H[2] - 16];
  const g = cubeSphere(120);
  g.scale(R[0], R[1], R[2]);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    if (z < -22) pos.setZ(i, -22 + (z + 22) * 0.55); // flatter base, temporal lobes
  }
  return folded(g, (p) => {
    const ax = Math.abs(p.x);
    // Gyri: broad rounded ridges separated by narrow, deep sulci.
    const sulci = smoothstep(0.74, 0.98, ridged(p.x * 0.062, p.y * 0.062, p.z * 0.062, 2));
    const gyrus = 1 - sulci;
    let disp = -4.2 * sulci + 0.9 * gyrus * gyrus + 0.5 * noise3(p.x * 0.04, p.y * 0.04, p.z * 0.04);
    // Interhemispheric fissure
    const fiss = Math.exp(-((p.x / 3.2) ** 2)) * smoothstep(-35, 5, p.z);
    disp -= 10 * fiss;
    // Sylvian (lateral) fissure separating the temporal lobe
    const zs = -6 + 0.32 * (p.y - 8);
    const syl = Math.exp(-(((p.z - zs) / 3.2) ** 2)) * smoothstep(28, 46, ax) * smoothstep(-35, -15, p.y) * smoothstep(55, 35, p.y);
    disp -= 5 * syl;
    // Central sulcus: a deeper, continuous groove running down from the vertex
    const yc = -2 - 0.28 * ax + 2 * noise3(p.z * 0.08, 1, 2);
    const central = Math.exp(-(((p.y - yc) / 2.2) ** 2)) * smoothstep(-5, 25, p.z);
    disp -= 3 * central;
    return { disp, dark: Math.min(1, sulci * 0.85 + fiss + syl + central * 0.8) };
  });
}

function cerebellum(): GeoData {
  const g = cubeSphere(56);
  g.scale(44, 26, 17);
  g.translate(0, -50, -46);
  return folded(g, (p) => {
    const folia = Math.abs(Math.sin((p.z + 46) * 1.1 + (p.y + 50) * 0.25 + 0.6 * noise3(p.x * 0.08, p.y * 0.08, 0)));
    const vermis = Math.exp(-((p.x / 4) ** 2)) * 0.6;
    return { disp: -1.1 * (1 - folia) - 1.25 * vermis, dark: (1 - folia) * 0.6 + vermis * 0.3 };
  });
}

function ventricleSurface(): GeoData {
  const parts = ventricles().map((e) => ellipsoid(e.c, e.r));
  return surfaceNets(smoothUnion(5, ...parts), [-32, -38, -14], [32, 58, 36], 1.2);
}

export function buildProceduralData(): ProceduralData {
  const seg = generatePhantomCase(false).segmentation;
  return {
    skin: skin(),
    cerebrum: cerebrum(),
    cerebellum: cerebellum(),
    ventricles: ventricleSurface(),
    segmentation: { dims: [...seg.dims], data: seg.data as Uint8Array, affine: [...seg.voxToWorld] },
  };
}

export function transferables(d: ProceduralData): ArrayBuffer[] {
  const out: ArrayBuffer[] = [d.segmentation.data.buffer as ArrayBuffer];
  for (const g of [d.skin, d.cerebrum, d.cerebellum, d.ventricles]) {
    out.push(g.positions.buffer as ArrayBuffer, g.indices.buffer as ArrayBuffer);
    if (g.colors) out.push(g.colors.buffer as ArrayBuffer);
  }
  return out;
}
