import { GENERATED_LAYERS, type MapSettings } from '../core/generated';
import { generatePreview } from './prepare';

self.onmessage = ({ data }: MessageEvent<MapSettings>) => {
  const map = generatePreview(data);
  self.postMessage(map, { transfer: GENERATED_LAYERS.map(layer => map.layers[layer].buffer) });
};
