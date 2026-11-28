// STUB — replaced by the effects layer implementation.

import * as THREE from 'three';
import type { EffectsLayer } from '../contract';

export function createEffectsLayer(): EffectsLayer {
  const group = new THREE.Group();
  return {
    group,
    spawn() {},
    update() {},
    shake: () => 0,
    flash: () => 0,
    dispose() {},
  };
}
