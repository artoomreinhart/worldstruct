// STUB — replaced by the model library implementation. Returns a plain grey box for everything.

import * as THREE from 'three';
import type { ModelKind, ModelLibrary, ModelSpec } from '../contract';

export function createModelLibrary(): ModelLibrary {
  const cache = new Map<string, THREE.BufferGeometry>();
  return {
    get(spec: ModelSpec): THREE.BufferGeometry {
      let g = cache.get(spec.kind);
      if (!g) {
        g = new THREE.BoxGeometry(0.5, 0.5, 0.5).translate(0, 0.25, 0).toNonIndexed();
        const n = g.getAttribute('position').count;
        const color = new Float32Array(n * 3).fill(0.6);
        const tint = new Float32Array(n).fill(0);
        g.setAttribute('color', new THREE.BufferAttribute(color, 3));
        g.setAttribute('tint', new THREE.BufferAttribute(tint, 1));
        cache.set(spec.kind, g);
      }
      return g;
    },
    variants(_kind: ModelKind): number {
      return 1;
    },
  };
}
