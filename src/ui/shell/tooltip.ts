// One shared tooltip element that follows the mouse.

import { h } from '../dom';
import type { Hud } from './env';

type Content = string | (() => string | HTMLElement);

export interface Tooltips {
  attach(el: HTMLElement, content: Content): void;
  update(dt: number): void;
  hide(): void;
}

const DELAY_MS = 350;

export function createTooltips(hud: Hud): Tooltips {
  const tip = h('div', { class: 'ws-tooltip', style: 'display:none' });
  hud.root.appendChild(tip);
  hud.onDispose(() => {
    window.clearTimeout(timer);
    tip.remove();
  });

  let timer = 0;
  let target: HTMLElement | null = null;
  let getter: Content = '';
  let visible = false;
  let mx = 0;
  let my = 0;
  let refreshT = 0;

  const render = (): boolean => {
    const c = typeof getter === 'function' ? getter() : getter;
    if (c === '' || c === undefined || c === null) return false;
    if (typeof c === 'string') tip.textContent = c;
    else tip.replaceChildren(c);
    return true;
  };
  const place = (): void => {
    const w = tip.offsetWidth;
    const hh = tip.offsetHeight;
    let x = mx + 14;
    let y = my + 20;
    if (x + w > window.innerWidth - 6) x = mx - w - 12;
    if (y + hh > window.innerHeight - 6) y = my - hh - 14;
    tip.style.left = Math.max(4, x) + 'px';
    tip.style.top = Math.max(4, y) + 'px';
  };
  const hide = (): void => {
    window.clearTimeout(timer);
    tip.style.display = 'none';
    visible = false;
    target = null;
  };
  const show = (): void => {
    if (!target || !target.isConnected) return hide();
    if (!render()) return hide();
    tip.style.display = 'block';
    visible = true;
    refreshT = 0;
    place();
  };

  return {
    attach(el, content) {
      el.addEventListener('mouseenter', (e) => {
        target = el;
        getter = content;
        mx = e.clientX;
        my = e.clientY;
        window.clearTimeout(timer);
        timer = window.setTimeout(show, DELAY_MS);
      });
      el.addEventListener('mousemove', (e) => {
        if (target !== el) return;
        mx = e.clientX;
        my = e.clientY;
        if (visible) place();
      });
      el.addEventListener('mouseleave', () => {
        if (target === el) hide();
      });
      el.addEventListener('pointerdown', () => {
        if (target === el) hide();
      });
    },
    update(dt) {
      if (!target) return;
      if (!target.isConnected) return hide();
      if (visible) {
        refreshT += dt;
        if (refreshT > 0.5) {
          refreshT = 0;
          if (render()) place();
        }
      }
    },
    hide,
  };
}
