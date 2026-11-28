// STUB — replaced by the render core implementation.

import type { Ctx, MapMode, RendererApi } from '../core/api';

export function createRenderer(_ctx: Ctx): RendererApi {
  let canvas: HTMLCanvasElement | null = null;
  let mode: MapMode = 'terrain';
  return {
    mount(container) {
      canvas = document.createElement('canvas');
      canvas.style.cssText = 'width:100%;height:100%;display:block';
      container.appendChild(canvas);
    },
    render() {},
    resize() {},
    pickTile: () => null,
    setMapMode: (m) => void (mode = m),
    getMapMode: () => mode,
    setCursor() {},
    setSelection() {},
    focus() {},
    getCamera: () => ({ x: 0, y: 0, zoom: 1, rotation: 0 }),
    setCamera() {},
    tileToScreen: () => null,
    canvas: () => canvas!,
    dispose() {
      canvas?.remove();
    },
  };
}
