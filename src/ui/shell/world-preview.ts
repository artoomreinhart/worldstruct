import { Biome } from '../../core/constants';
import { mapKey, type GeneratedMap, type MapSettings } from '../../core/generated';
import { h } from '../dom';
import { shade, terrainColor } from './atlas';
import { icon } from './icons';

function paint(canvas: HTMLCanvasElement, { layers }: GeneratedMap, settings: MapSettings): string[] {
  const { width, height } = settings;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(width, height);
  const { biome, height: elevations } = layers;
  let land = 0, forest = 0, mountains = 0;
  for (let i = 0; i < biome.length; i++) {
    const b = biome[i];
    let c = terrainColor(layers, i);
    if (b > Biome.Lake) {
      land++;
      if (b === Biome.Forest || b === Biome.Rainforest || b === Biome.Taiga) forest++;
      if (b === Biome.Mountain) mountains++;
      // Relief from the northwest, without shading one row against the end of the previous one.
      const above = i >= width ? elevations[i - width] : elevations[i];
      const left = i % width ? elevations[i - 1] : elevations[i];
      c = shade(c, 1.09 + Math.max(-0.26, Math.min(0.32, (2 * elevations[i] - above - left) * 0.045)));
    }
    image.data[i * 4] = c >> 16;
    image.data[i * 4 + 1] = (c >> 8) & 255;
    image.data[i * 4 + 2] = c & 255;
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return [land, forest, mountains].map(n => Math.round(n * 100 / biome.length) + '%');
}

export function createWorldPreview() {
  const canvas = h('canvas', { class: 'ws-pixel', attrs: { role: 'img', 'aria-label': 'Terrain preview' } });
  const title = h('span', { class: 'ws-label' });
  const status = h('span', { class: 'ws-atlas-status', attrs: { role: 'status' } });
  const values = ['Land', 'Forest', 'Mountains'].map(() => h('strong', { text: '–' }));
  const node = h('aside', { class: 'ws-atlas' },
    h('div', { class: 'ws-atlas-header' }, icon('map', 21), title),
    h('div', { class: 'ws-atlas-map' }, canvas, status),
    h('div', { class: 'ws-atlas-stats' }, ['Land', 'Forest', 'Mountains'].map((label, i) =>
      h('div', null, h('span', { text: label }), values[i]))),
  );

  let worker: Worker | undefined;
  let key = '';
  let timer = 0;
  let busy = false;
  let unavailable = false;
  let ready: Promise<GeneratedMap | undefined> = Promise.resolve(undefined);
  let finish: (map?: GeneratedMap) => void = () => {};

  function cancel(): void {
    clearTimeout(timer);
    finish();
    // Do not queue a dozen large maps behind an obsolete slider value.
    if (busy) {
      worker?.terminate();
      worker = undefined;
      busy = false;
    }
  }

  function update(settings: MapSettings): void {
    const nextKey = mapKey(settings);
    if (key === nextKey || unavailable) return;
    cancel();
    key = nextKey;
    title.textContent = settings.width + ' × ' + settings.height + ' tiles';
    node.setAttribute('aria-busy', 'true');
    status.textContent = 'Charting terrain…';
    for (const value of values) value.textContent = '–';
    ready = new Promise(resolve => { finish = resolve; });
    const fail = (): void => {
      if (key !== nextKey) return;
      unavailable = true;
      cancel();
      status.textContent = 'Preview unavailable';
      node.setAttribute('aria-busy', 'false');
      canvas.hidden = true;
    };
    timer = window.setTimeout(() => {
      try {
        busy = true;
        const thread = worker ??= new Worker(new URL('../../worldgen/preview.worker.ts', import.meta.url), { type: 'module' });
        thread.onmessage = ({ data }: MessageEvent<GeneratedMap>) => {
          if (thread !== worker || data.key !== key) return;
          busy = false;
          clearTimeout(timer);
          finish(data);
          const stats = paint(canvas, data, settings);
          stats.forEach((value, i) => { values[i].textContent = value; });
          canvas.setAttribute('aria-label', 'Terrain preview, ' + stats[0] + ' land, ' + stats[1] + ' forest, ' + stats[2] + ' mountains');
          node.setAttribute('aria-busy', 'false');
          status.textContent = '';
        };
        thread.onerror = (event) => { event.preventDefault(); if (thread === worker) fail(); };
        thread.onmessageerror = fail;
        thread.postMessage(settings);
        // Creating a world still works on devices where workers are blocked or stall.
        timer = window.setTimeout(fail, 30000);
      } catch {
        fail();
      }
    }, 125);
  }

  function dispose(): void {
    cancel();
    key = '';
    worker?.terminate();
    worker = undefined;
  }

  return { node, update, current: () => ready, dispose };
}
