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
        color: '#d9a28a', roughness: 0.52, metalness: 0,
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

/** Apply a layer's opacity to every mesh in it, keeping depth sorting sane. */
export function setLayerOpacity(obj: THREE.Object3D, opacity: number, renderOrder: number) {
  obj.visible = opacity > 0.01;
  obj.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!m) return;
    o.renderOrder = renderOrder;
    for (const mat of Array.isArray(m) ? m : [m]) {
      mat.opacity = opacity;
      mat.transparent = opacity < 0.999;
      mat.depthWrite = opacity >= 0.999;
      mat.needsUpdate = true;
    }
  });
}
