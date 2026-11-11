import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Vec3 } from '../core/math';
import { type AnatomyModel, LAYER_IDS, type LayerId } from '../anatomy/types';
import type { AttemptResult } from '../sim/scoring';
import type { Phase } from '../sim/session';
import { catheterMaterial, markingMaterial, setLayerOpacity } from './materials';

export type ViewName = 'oblique' | 'front' | 'right' | 'left' | 'top' | 'surgeon';

/** Camera offsets from the focus point (RAS mm, z up). */
const VIEWS: Record<ViewName, Vec3> = {
  oblique: [320, 340, 90],
  front: [0, 500, 30],
  right: [500, 0, 30],
  left: [-500, 0, 30],
  top: [0, -40, 500],
  surgeon: [140, -280, 360], // standing at the head of the bed, looking down at the vertex
};

const RENDER_ORDER: Record<LayerId, number> = { ventricles: 1, deep: 1, brain: 2, skull: 3, skin: 4 };

interface Props {
  anatomy: AnatomyModel;
  layers: Record<LayerId, number>;
  phase: Phase;
  entry?: Vec3;
  /** Inward surface normal at the entry. */
  entryNormal?: Vec3;
  direction: Vec3;
  depthMm: number;
  result?: AttemptResult;
  showTarget: boolean;
  showGuides: boolean;
  view: { name: ViewName; nonce: number };
  onPickEntry: (p: Vec3, inwardNormal: Vec3) => void;
  onAim: (dir: Vec3) => void;
  onHover: (p: Vec3 | null) => void;
}

interface Ctx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  dynamic: THREE.Group; // catheter, markers: rebuilt on every state change
  raycaster: THREE.Raycaster;
}

const v3 = (p: Vec3) => new THREE.Vector3(p[0], p[1], p[2]);
const arr = (v: THREE.Vector3): Vec3 => [v.x, v.y, v.z];

/** Cylinder from a to b. */
function rod(a: THREE.Vector3, b: THREE.Vector3, radius: number, mat: THREE.Material, radial = 24) {
  const len = a.distanceTo(b);
  const geo = new THREE.CylinderGeometry(radius, radius, len, radial, 1, false);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}

/**
 * EVD catheter: ~3 mm silicone tube with a rounded tip and depth marks every
 * 1 cm from 5 to 10 cm (read at the skin, as at the bedside). Includes ~4 cm
 * of external tubing outside the scalp.
 */
function catheter(entry: THREE.Vector3, dir: THREE.Vector3, depth: number): THREE.Group {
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

/** Skin incision + burr hole at the entry, oriented to the surface. */
function burrHole(entry: Vec3, inward: Vec3) {
  const g = new THREE.Group();
  const n = v3(inward).negate();
  const hole = new THREE.Mesh(new THREE.CircleGeometry(4, 32), new THREE.MeshStandardMaterial({ color: '#2a0d0d', roughness: 0.9 }));
  const rim = new THREE.Mesh(new THREE.RingGeometry(4, 6.5, 40), new THREE.MeshStandardMaterial({ color: '#8c2f2f', roughness: 0.5 }));
  for (const m of [hole, rim]) {
    m.position.copy(v3(entry)).addScaledVector(n, 0.4);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    g.add(m);
  }
  return g;
}

export function HeadScene(p: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const ctx = useRef<Ctx | null>(null);
  const props = useRef(p);
  props.current = p;
  const drag = useRef<{ x: number; y: number; button: number; plane?: THREE.Plane; moved: boolean } | null>(null);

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
    const key = new THREE.DirectionalLight('#fff1e0', 2.2);
    key.position.set(250, 300, 400);
    const fill = new THREE.DirectionalLight('#cfe0ff', 0.6);
    fill.position.set(-300, 100, 100);
    const rim = new THREE.DirectionalLight('#ffffff', 0.9);
    rim.position.set(0, -400, 200);
    scene.add(key, fill, rim);

    const a = p.anatomy;
    for (const id of LAYER_IDS) if (a.layers[id]) scene.add(a.layers[id]!);
    if (a.guides) scene.add(a.guides);
    const dynamic = new THREE.Group();
    scene.add(dynamic);

    const camera = new THREE.PerspectiveCamera(32, 1, 5, 5000);
    camera.up.set(0, 0, 1);
    const focus = v3(a.focus);
    camera.position.copy(focus).add(v3(VIEWS.oblique));
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(focus);
    controls.enableDamping = true;
    controls.minDistance = 120;
    controls.maxDistance = 1200;
    controls.update();

    const raycaster = new THREE.Raycaster();
    raycaster.params.Line = { threshold: 0.1 };
    ctx.current = { renderer, scene, camera, controls, dynamic, raycaster };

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
  }, [p.anatomy, p.layers]);

  useEffect(() => {
    if (p.anatomy.guides) p.anatomy.guides.visible = p.showGuides;
  }, [p.anatomy, p.showGuides]);

  // --- Camera presets ---
  useEffect(() => {
    const c = ctx.current;
    if (!c || p.view.nonce === 0) return;
    const focus = v3(p.anatomy.focus);
    c.camera.position.copy(focus).add(v3(VIEWS[p.view.name]));
    c.controls.target.copy(focus);
    c.controls.update();
  }, [p.view, p.anatomy]);

  // --- Mouse mapping: in the aim phase the left button steers the catheter ---
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    c.controls.mouseButtons = p.phase === 'aim'
      ? { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE }
      : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  }, [p.phase]);

  // --- Catheter, markers, ideal path ---
  useEffect(() => {
    const c = ctx.current;
    if (!c) return;
    c.dynamic.clear();
    const a = p.anatomy;
    if (p.entry && p.entryNormal && p.phase !== 'entry') c.dynamic.add(burrHole(p.entry, p.entryNormal));
    if (p.entry && p.phase === 'entry') c.dynamic.add(dot(p.entry, '#ffd166', 2.6, { onTop: true }));
    if (p.entry && p.phase === 'aim') c.dynamic.add(catheter(v3(p.entry), v3(p.direction), p.depthMm));

    const r = p.result;
    if (p.phase === 'result' && r) {
      c.dynamic.add(catheter(v3(r.input.entry), v3(r.input.direction), r.input.depthMm));
      c.dynamic.add(dot(r.tip, '#ff9f43', 2.4, { onTop: true }));
      const ghost = new THREE.MeshBasicMaterial({ color: '#2ee59d', transparent: true, opacity: 0.55, depthTest: false });
      const ideal = rod(v3(a.landmarks.kocher), v3(a.landmarks.target), 1.2, ghost, 16);
      ideal.renderOrder = 9;
      c.dynamic.add(ideal, dot(a.landmarks.kocher, '#2ee59d', 2.4, { onTop: true }));
    }
    if (a.landmarksSet && (p.showTarget || p.phase === 'result')) c.dynamic.add(dot(a.landmarks.target, '#ff4d6d', 2.6, { onTop: true }));
  }, [p.anatomy, p.entry, p.entryNormal, p.phase, p.direction, p.depthMm, p.result, p.showTarget]);

  // --- Picking & aiming ---
  function ndc(e: React.PointerEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  function pickScalp(e: React.PointerEvent) {
    const c = ctx.current!;
    c.raycaster.setFromCamera(ndc(e), c.camera);
    const hit = c.raycaster.intersectObject(props.current.anatomy.pickSurface, false)[0];
    if (!hit) return;
    const n = (hit.normal ?? hit.face!.normal).clone().transformDirection(hit.object.matrixWorld);
    const toCenter = v3(props.current.anatomy.center).sub(hit.point);
    if (n.dot(toCenter) < 0) n.negate(); // orient inward regardless of mesh winding
    props.current.onPickEntry(arr(hit.point), arr(n.normalize()));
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

  return (
    <div
      ref={wrap}
      className="head-scene"
      style={{ cursor: p.phase === 'entry' ? 'crosshair' : p.phase === 'aim' ? 'grab' : 'default' }}
      onPointerDown={(e) => {
        drag.current = { x: e.clientX, y: e.clientY, button: e.button, moved: false };
        const s = props.current, c = ctx.current;
        if (s.phase === 'aim' && e.button === 0 && s.entry && c) {
          // Fixed plane through the current tip, facing the camera: drag moves the tip.
          const tip = v3(s.entry).addScaledVector(v3(s.direction), s.depthMm);
          const normal = new THREE.Vector3();
          c.camera.getWorldDirection(normal);
          drag.current.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, tip);
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          aimAt(e);
        }
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) d.moved = true;
        if (d?.plane && d.button === 0) aimAt(e);
        else hover(e);
      }}
      onPointerUp={(e) => {
        const d = drag.current;
        drag.current = null;
        if (d && !d.moved && d.button === 0 && props.current.phase === 'entry') pickScalp(e);
      }}
      onPointerLeave={() => p.onHover(null)}
      onContextMenu={(e) => e.preventDefault()}
    />
  );
}
