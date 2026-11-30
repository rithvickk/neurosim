import * as THREE from 'three';
import type { LayerId } from '../anatomy/types';

/**
 * Physically based materials tuned to read as real tissue under the studio
 * environment light. One factory per layer so imported models can be
 * re-skinned consistently (model.json "keepMaterials": false).
 */
export function layerMaterial(layer: LayerId, opts: { vertexColors?: boolean } = {}): THREE.MeshPhysicalMaterial {
  switch (layer) {
    case 'skin':
      return new THREE.MeshPhysicalMaterial({
        // Double-sided: the neck is cut open (HeadScene's drape plane), so the inside must render too.
        color: '#d9a28a', roughness: 0.52, metalness: 0, side: THREE.DoubleSide,
        sheen: 0.7, sheenColor: new THREE.Color('#ff9a7a'), sheenRoughness: 0.45,
        clearcoat: 0.12, clearcoatRoughness: 0.6,
      });
    case 'skull':
      return new THREE.MeshPhysicalMaterial({
        color: '#e6dac0', roughness: 0.78, metalness: 0, side: THREE.DoubleSide,
        clearcoat: 0.05,
      });
    case 'brain':
      // Wet cortex: soft pink-grey with a glossy film; sulci are darkened via vertex colours.
      return new THREE.MeshPhysicalMaterial({
        color: opts.vertexColors ? '#ffffff' : '#d8a39c', vertexColors: !!opts.vertexColors,
        roughness: 0.42, metalness: 0,
        clearcoat: 0.55, clearcoatRoughness: 0.28,
        sheen: 0.35, sheenColor: new THREE.Color('#ffc2b8'), sheenRoughness: 0.5,
      });
    case 'ventricles':
      return new THREE.MeshPhysicalMaterial({
        color: '#4f9dff', roughness: 0.18, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1,
        emissive: new THREE.Color('#0b2a55'), emissiveIntensity: 0.6,
      });
    case 'deep':
      return new THREE.MeshPhysicalMaterial({ color: '#a7978f', roughness: 0.55, clearcoat: 0.3 });
  }
}

export const catheterMaterial = () =>
  new THREE.MeshPhysicalMaterial({ color: '#f4f3ee', roughness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.15 });

export const markingMaterial = () => new THREE.MeshStandardMaterial({ color: '#1d2433', roughness: 0.6 });

const depthOnly = {
  front: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, transparent: true }),
  double: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, transparent: true, side: THREE.DoubleSide }),
};

/**
 * Apply a layer's opacity to every mesh in it.
 *
 * A see-through layer would otherwise blend all of its surfaces: near and far
 * walls, inner and outer tables of the skull, overlapping gyri. That reads as a
 * milky haze. Instead each translucent mesh gets a depth-only twin drawn just
 * before it, so only its nearest surface is blended over what lies inside.
 * Layers are drawn inside-out (renderOrder), so inner structures stay visible.
 */
export function setLayerOpacity(obj: THREE.Object3D, opacity: number, renderOrder: number) {
  obj.visible = opacity > 0.01;
  const translucent = opacity < 0.999;
  const meshes: THREE.Mesh[] = [];
  obj.traverse((o) => { if ((o as THREE.Mesh).isMesh && !o.userData.depthTwin) meshes.push(o as THREE.Mesh); });
  for (const mesh of meshes) {
    mesh.renderOrder = renderOrder;
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      mat.opacity = opacity;
      mat.transparent = translucent;
      mat.depthWrite = !translucent;
      mat.depthFunc = THREE.LessEqualDepth;
      mat.needsUpdate = true;
    }
    let twin = mesh.children.find((c) => c.userData.depthTwin) as THREE.Mesh | undefined;
    if (!twin) {
      const first = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      twin = new THREE.Mesh(mesh.geometry, first.side === THREE.DoubleSide ? depthOnly.double : depthOnly.front);
      twin.userData.depthTwin = true;
      twin.raycast = () => {};
      mesh.add(twin);
    }
    twin.visible = translucent;
    twin.renderOrder = renderOrder - 0.5;
  }
}
