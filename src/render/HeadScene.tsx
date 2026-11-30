import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Vec3 } from '../core/math';
import { type AnatomyModel, LAYER_IDS, type LayerId } from '../anatomy/types';
import type { AttemptResult } from '../sim/scoring';
import { SKULL_MM } from '../sim/session';
import { catheterMaterial, markingMaterial, setLayerOpacity } from './materials';

export type ViewName = 'oblique' | 'front' | 'right' | 'left' | 'top' | 'surgeon';

/** Camera offsets from the focus point (RAS mm, z up). */
const VIEWS: Record<ViewName, Vec3> = {
  oblique: [370, 390, 110],
  front: [0, 580, 40],
  right: [580, 0, 40],
  left: [-580, 0, 40],
  top: [0, -40, 560],
  surgeon: [150, -300, 390], // standing at the head of the bed, looking down at the vertex
};

/** The camera looks slightly below the brain's centre so the whole head clears the instrument tray. */
const lookAt = (focus: Vec3) => new THREE.Vector3(focus[0], focus[1], focus[2] - 22);

const RENDER_ORDER: Record<LayerId, number> = { ventricles: 1, deep: 1, brain: 2, skull: 3, skin: 4 };

/** What the left mouse button does. */
export type Interaction = 'rotate' | 'pick' | 'hold' | 'aim';

export interface WoundState {
  marked: boolean;
  incised: boolean;
  drillMm: number;
  plunged: boolean;
  duraOpen: boolean;
}

interface Props {
  anatomy: AnatomyModel;
  layers: Record<LayerId, number>;
  interaction: Interaction;
  entry?: Vec3;
  /** Inward surface normal at the entry. */
  entryNormal?: Vec3;
  wound: WoundState;
  /** Live catheter during the pass. */
  catheter?: { direction: Vec3; depthMm: number; csf: boolean };
  result?: AttemptResult;
  showTarget: boolean;
  showGuides: boolean;
  view: { name: ViewName; nonce: number };
  onPick: (p: Vec3, inwardNormal: Vec3) => void;
  onHoldStart: (p: Vec3) => void;
  onHoldEnd: () => void;
  onAim: (dir: Vec3) => void;
  onHover: (p: Vec3 | null) => void;
}

interface Ctx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  dynamic: THREE.Group; // wound, catheter, markers: rebuilt on every state change
  raycaster: THREE.Raycaster;
  drape?: THREE.Mesh;
}

/** Radial fade, so the drape has no hard rim. */
function fadeTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, '#fff');
  grad.addColorStop(0.55, '#fff');
  grad.addColorStop(1, '#000');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

const v3 = (p: Vec3) => new THREE.Vector3(p[0], p[1], p[2]);
const arr = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z];
const UP = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

/** Cylinder from a to b. */
function rod(a: THREE.Vector3, b: THREE.Vector3, radius: number, mat: THREE.Material, radial = 24) {
  const len = a.distanceTo(b);
  const geo = new THREE.CylinderGeometry(radius, radius, len, radial, 1, false);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize());
  return m;
}

/** Flat disc on the surface at p, facing outward along n. */
function disc(p: THREE.Vector3, n: THREE.Vector3, inner: number, outer: number, mat: THREE.Material, lift = 0.3) {
  const geo = inner > 0 ? new THREE.RingGeometry(inner, outer, 48) : new THREE.CircleGeometry(outer, 48);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(p).addScaledVector(n, lift);
  m.quaternion.setFromUnitVectors(Z, n);
  return m;
}

/**
 * EVD catheter: ~3 mm silicone tube with a rounded tip and depth marks every
 * 1 cm from 5 to 10 cm (read at the skin, as at the bedside). Includes ~4 cm
 * of external tubing outside the scalp; CSF shows in it once the tip is in CSF.
 */
function catheter(entry: THREE.Vector3, dir: THREE.Vector3, depth: number, csf: boolean): THREE.Group {
  const g = new THREE.Group();
  const r = 1.5;
  const tip = entry.clone().addScaledVector(dir, depth);
  const tail = entry.clone().addScaledVector(dir, -40);
  const mat = catheterMaterial();
  g.add(rod(tail, tip, r, mat));
  const cap = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 12), mat);
  cap.position.copy(tip);
  g.add(cap);
  const mark = markingMaterial();
  for (let cm = 5; cm <= 10; cm++) {
    const c = tip.clone().addScaledVector(dir, -cm * 10);
    g.add(rod(c.clone().addScaledVector(dir, -0.4), c.clone().addScaledVector(dir, 0.4), r * 1.08, mark));
  }
  if (csf) {
    // Clear CSF filling the external tubing.
    const fluid = new THREE.MeshPhysicalMaterial({ color: '#bfe9ff', transparent: true, opacity: 0.9, roughness: 0.05, clearcoat: 1 });
    g.add(rod(tail.clone().addScaledVector(dir, 0.5), entry.clone().addScaledVector(dir, -1), r * 1.12, fluid));
  }
  return g;
}

function dot(p: Vec3, color: string, radius: number, opts: { onTop?: boolean } = {}) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 24, 16),
    new THREE.MeshBasicMaterial({ color, depthTest: !opts.onTop, transparent: !!opts.onTop }),
  );
  m.position.copy(v3(p));
  if (opts.onTop) m.renderOrder = 10;
  return m;
}

/** Skin mark, incision, twist-drill hole and dura, built up as the steps progress. */
function wound(entry: Vec3, inward: Vec3, w: WoundState): THREE.Group {
  const g = new THREE.Group();
  const p = v3(entry);
  const n = v3(inward).negate(); // outward
  // Tangent roughly along the anterior-posterior direction, for the incision.
  const tangent = new THREE.Vector3().crossVectors(n, new THREE.Vector3(1, 0, 0)).normalize();
  if (tangent.lengthSq() < 0.5) tangent.set(0, 1, 0);

  if (w.marked && !w.incised) {
    const ink = new THREE.MeshBasicMaterial({ color: '#5b2a8f' });
    const t2 = new THREE.Vector3().crossVectors(n, tangent).normalize();
    for (const t of [tangent, t2]) {
      g.add(rod(p.clone().addScaledVector(t, -4).addScaledVector(n, 0.3), p.clone().addScaledVector(t, 4).addScaledVector(n, 0.3), 0.45, ink, 8));
    }
  }
  if (w.incised) {
    const blood = new THREE.MeshStandardMaterial({ color: '#7a1414', roughness: 0.35 });
    g.add(rod(p.clone().addScaledVector(tangent, -12).addScaledVector(n, 0.3), p.clone().addScaledVector(tangent, 12).addScaledVector(n, 0.3), 0.7, blood, 10));
    const rim = new THREE.MeshStandardMaterial({ color: '#b03a3a', roughness: 0.45 });
    g.add(disc(p, n, 3.2, 4.6, rim, 0.35)); // retracted skin edge
  }
  if (w.drillMm > 0) {
    // Bore: a dark cylinder sunk into the bone, deepening as you drill.
    const depth = Math.min(w.drillMm, SKULL_MM + 4);
    const bone = new THREE.MeshStandardMaterial({ color: w.drillMm >= SKULL_MM ? '#1a0a0a' : '#5a4a3a', roughness: 0.9, side: THREE.DoubleSide });
    g.add(rod(p.clone().addScaledVector(n, 0.2), p.clone().addScaledVector(n, -depth), 1.6, bone, 20));
    g.add(disc(p, n, 0, 1.7, new THREE.MeshBasicMaterial({ color: '#0a0505' }), 0.25));
    g.add(disc(p, n, 1.7, 3.2, new THREE.MeshStandardMaterial({ color: '#e8dcc4', roughness: 0.8 }), 0.28)); // exposed bone
  }
  if (w.plunged) {
    const splash = new THREE.MeshStandardMaterial({ color: '#8a0f0f', roughness: 0.25, transparent: true, opacity: 0.85 });
    g.add(disc(p, n, 0, 9, splash, 0.4));
  }
  if (w.duraOpen) {
    const glint = new THREE.MeshPhysicalMaterial({ color: '#cfefff', roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.8 });
    const bead = new THREE.Mesh(new THREE.SphereGeometry(1.3, 16, 12), glint);
    bead.position.copy(p).addScaledVector(n, 0.8);
    g.add(bead);
  }
  return g;
}

export function HeadScene(p: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const ctx = useRef<Ctx | null>(null);
  const props = useRef(p);
  props.current = p;
  const drag = useRef<{ x: number; y: number; button: number; plane?: THREE.Plane; moved: boolean; holding?: boolean } | null>(null);

  // --- Scene setup (once per anatomy) ---
  useEffect(() => {
    const el = wrap.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.55;
    scene.add(new THREE.HemisphereLight('#ffffff', '#3a2a24', 0.6));
    // Surgical light: a warm key from above the vertex, plus fill and rim.
    const key = new THREE.SpotLight('#fff1e0', 2.6, 0, Math.PI / 5, 0.6, 0);
    key.position.set(120, 120, 520);
    scene.add(key, key.target);
    const fill = new THREE.DirectionalLight('#cfe0ff', 0.6);
    fill.position.set(-300, 100, 100);
    const rim = new THREE.DirectionalLight('#ffffff', 0.9);
    rim.position.set(0, -400, 200);
    scene.add(fill, rim);

    const a = p.anatomy;
    for (const id of LAYER_IDS) if (a.layers[id]) scene.add(a.layers[id]!);
    if (a.guides) scene.add(a.guides);
    const dynamic = new THREE.Group();
    scene.add(dynamic);

    // Surgical drape: the scanned neck ends in a ragged crop, so cut every layer
    // flat just above it and lay the head on a drape.
    let drape: THREE.Mesh | undefined;
    if (a.layers.skin) {
      const box = new THREE.Box3().setFromObject(a.layers.skin);
      const zCut = box.min.z + 0.08 * (box.max.z - box.min.z);
      renderer.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, 0, 1), -zCut)];
      const c = box.getCenter(new THREE.Vector3());
      drape = new THREE.Mesh(
        new THREE.CircleGeometry(Math.max(box.max.x - box.min.x, box.max.y - box.min.y) * 1.3, 64),
        new THREE.MeshStandardMaterial({ color: '#2a5a68', roughness: 0.95, side: THREE.DoubleSide, transparent: true, alphaMap: fadeTexture() }),
      );
      drape.renderOrder = 0;
      drape.position.set(c.x, c.y, zCut + 0.3);
      scene.add(drape);
    }

    const camera = new THREE.PerspectiveCamera(32, 1, 5, 5000);
    camera.up.set(0, 0, 1);
    const focus = lookAt(a.focus);
    key.target.position.copy(focus);
    camera.position.copy(focus).add(v3(VIEWS.oblique));
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(focus);
    controls.enableDamping = true;
    controls.minDistance = 120;
    controls.maxDistance = 1200;
    controls.update();

    const raycaster = new THREE.Raycaster();
    raycaster.params.Line = { threshold: 0.1 };
    ctx.current = { renderer, scene, camera, controls, dynamic, raycaster, drape };

    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();
    renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });

    if (import.meta.env.DEV) {
      // Test hook: RAS mm → page pixel coordinates (used by automated UI checks).
      (window as unknown as Record<string, unknown>).__neurosimProject = (pt: Vec3) => {
        const v = v3(pt).project(camera);
        const r = renderer.domElement.getBoundingClientRect();
        return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
      };
    }

    return () => {
      renderer.setAnimationLoop(null);
      ro.disconnect();
      controls.dispose();
      for (const id of LAYER_IDS) if (a.layers[id]) scene.remove(a.layers[id]!);
      if (a.guides) scene.remove(a.guides);
      if (drape) { scene.remove(drape); drape.geometry.dispose(); (drape.material as THREE.MeshStandardMaterial).alphaMap?.dispose(); }
      pmrem.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
      ctx.current = null;
    };
  }, [p.anatomy]);

  // --- Layer opacity ---
  useEffect(() => {
    for (const id of LAYER_IDS) {
      const obj = p.anatomy.layers[id];
      if (obj) setLayerOpacity(obj, p.layers[id], RENDER_ORDER[id]);
    }
    // The drape belongs to the bedside view; behind a see-through head it only muddies the anatomy.
    const drape = ctx.current?.drape;
    if (drape) drape.visible = p.layers.skin >= 0.999;
  }, [p.anatomy, p.layers]);

  useEffect(() => {
    if (p.anatomy.guides) p.anatomy.guides.visible = p.showGuides;
  }, [p.anatomy, p.showGuides]);

  // --- Camera presets ---
  useEffect(() => {
    const c = ctx.current;
    if (!c || p.view.nonce === 0) return;
    const focus = lookAt(p.anatomy.focus);
    c.camera.position.copy(focus).add(v3(VIEWS[p.view.name]));
    c.controls.target.copy(focus);
    c.controls.update();
  }, [p.view, p.anatomy]);

  // --- Mouse mapping: the left button belongs to the instrument unless rotating ---
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    c.controls.mouseButtons = p.interaction === 'rotate'
      ? { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
      : { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
  }, [p.interaction]);

  // --- Wound, catheter, markers, ideal path ---
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    c.dynamic.clear();
    const a = p.anatomy;
    if (p.entry && p.entryNormal) c.dynamic.add(wound(p.entry, p.entryNormal, p.wound));
    if (p.entry && !p.wound.marked) c.dynamic.add(dot(p.entry, '#ffd166', 2.6, { onTop: true }));
    if (p.entry && p.catheter) c.dynamic.add(catheter(v3(p.entry), v3(p.catheter.direction), p.catheter.depthMm, p.catheter.csf));

    const r = p.result;
    if (r) {
      c.dynamic.add(catheter(v3(r.input.entry), v3(r.input.direction), r.input.depthMm, r.hit));
      c.dynamic.add(dot(r.tip, '#ff9f43', 2.4, { onTop: true }));
      const ghost = new THREE.MeshBasicMaterial({ color: '#2ee59d', transparent: true, opacity: 0.55, depthTest: false });
      const ideal = rod(v3(a.landmarks.kocher), v3(a.landmarks.target), 1.2, ghost, 16);
      ideal.renderOrder = 9;
      c.dynamic.add(ideal, dot(a.landmarks.kocher, '#2ee59d', 2.4, { onTop: true }));
    }
    if (a.landmarksSet && (p.showTarget || r)) c.dynamic.add(dot(a.landmarks.target, '#ff4d6d', 2.6, { onTop: true }));
  }, [p.anatomy, p.entry, p.entryNormal, p.wound, p.catheter, p.result, p.showTarget]);

  // --- Picking & aiming ---
  function ndc(e: React.PointerEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  /** Scalp hit under the pointer, with an inward normal. */
  function scalpHit(e: React.PointerEvent): { p: Vec3; n: Vec3 } | null {
    const c = ctx.current!;
    c.raycaster.setFromCamera(ndc(e), c.camera);
    const hit = c.raycaster.intersectObject(props.current.anatomy.pickSurface, false)[0];
    if (!hit) return null;
    const n = (hit.normal ?? hit.face!.normal).clone().transformDirection(hit.object.matrixWorld);
    const toCenter = v3(props.current.anatomy.center).sub(hit.point);
    if (n.dot(toCenter) < 0) n.negate(); // orient inward regardless of mesh winding
    return { p: arr(hit.point), n: arr(n.normalize()) };
  }

  function aimAt(e: React.PointerEvent) {
    const c = ctx.current!, d = drag.current!, s = props.current;
    if (!s.entry || !d.plane) return;
    c.raycaster.setFromCamera(ndc(e), c.camera);
    const q = new THREE.Vector3();
    if (!c.raycaster.ray.intersectPlane(d.plane, q)) return;
    const dir = q.sub(v3(s.entry)).normalize();
    if (dir.z > -0.1) return; // must head into the cranium
    if (s.entryNormal && dir.dot(v3(s.entryNormal)) < 0.2) return;
    s.onAim(arr(dir));
  }

  let hoverQueued = false;
  function hover(e: React.PointerEvent) {
    if (hoverQueued) return;
    hoverQueued = true;
    const coords = ndc(e);
    requestAnimationFrame(() => {
      hoverQueued = false;
      const c = ctx.current;
      if (!c) return;
      const s = props.current;
      const targets: THREE.Object3D[] = [];
      for (const id of LAYER_IDS) if (s.anatomy.layers[id] && s.layers[id] > 0.05) targets.push(s.anatomy.layers[id]!);
      c.raycaster.setFromCamera(coords, c.camera);
      const hit = c.raycaster.intersectObjects(targets, true).find((h) => (h.object as THREE.Mesh).isMesh);
      s.onHover(hit ? arr(hit.point) : null);
    });
  }

  const cursor = { rotate: 'default', pick: 'crosshair', hold: 'cell', aim: 'grab' }[p.interaction];

  return (
    <div
      ref={wrap}
      className="head-scene"
      style={{ cursor }}
      onPointerDown={(e) => {
        drag.current = { x: e.clientX, y: e.clientY, button: e.button, moved: false };
        const s = props.current, c = ctx.current;
        if (e.button !== 0 || !c) return;
        if (s.interaction === 'aim' && s.entry && s.catheter) {
          // Fixed plane through the current tip, facing the camera: drag moves the tip.
          const tip = v3(s.entry).addScaledVector(v3(s.catheter.direction), Math.max(20, s.catheter.depthMm));
          const normal = new THREE.Vector3();
          c.camera.getWorldDirection(normal);
          drag.current.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, tip);
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          aimAt(e);
        } else if (s.interaction === 'hold') {
          const hit = scalpHit(e);
          if (hit) {
            drag.current.holding = true;
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            s.onHoldStart(hit.p);
          }
        }
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) d.moved = true;
        if (d?.plane && d.button === 0) aimAt(e);
        else if (!d?.holding) hover(e);
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (!d || d.button !== 0) return;
        if (d.holding) props.current.onHoldEnd();
        else if (!d.moved && props.current.interaction === 'pick') {
          const hit = scalpHit(e);
          if (hit) props.current.onPick(hit.p, hit.n);
        }
      }}
      onPointerLeave={() => p.onHover(null)}
      onContextMenu={(e) => e.preventDefault()}
    />
  );
}
