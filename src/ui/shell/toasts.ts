// Toast stack (top centre). Chronicle importance-3 entries become toasts automatically.

import type { ChronicleCategory, ChronicleEntry } from '../../core/types';
import { h } from '../dom';
import type { ToastTone } from '../contract';
import type { Hud } from './env';

const MAX_TOASTS = 4;
const LIFETIME_MS = 8000;

const CATEGORY_COLOR: Record<ChronicleCategory, string> = {
  war: '#d9573f',
  politics: '#7fa8e8',
  religion: '#c69cf0',
  culture: '#f0a35a',
  character: '#ebe4cf',
  settlement: '#7fc96b',
  disaster: '#ff8a3d',
  divine: '#8fd3ff',
  discovery: '#e8c170',
};
const CATEGORY_ICON: Record<ChronicleCategory, string> = {
  war: '⚔️',
  politics: '🏛️',
  religion: '🕯️',
  culture: '🎭',
  character: '👤',
  settlement: '🏘️',
  disaster: '🔥',
  divine: '✨',
  discovery: '💡',
};
const TONE_COLOR: Record<ToastTone, string> = {
  info: '#a39f8f',
  good: '#7fc96b',
  bad: '#e0604f',
  divine: '#8fd3ff',
};
const TONE_ICON: Record<ToastTone, string> = { info: '•', good: '✔', bad: '✖', divine: '✨' };

export interface ToastAction {
  label: string;
  run(): void;
}

export interface Toasts {
  toast(text: string, tone?: ToastTone): void;
  /** A toast with a button (e.g. "Watch"); clicking the body runs `onClick`, the button runs `action`. */
  alert(text: string, tone: ToastTone, action: ToastAction, onClick?: () => void, icon?: string): void;
}

export function createToasts(hud: Hud): Toasts {
  const box = h('div', { class: 'ws-toasts', attrs: { 'aria-live': 'polite', 'aria-relevant': 'additions' } });
  hud.root.appendChild(box);
  const timers = new Set<number>();
  hud.onDispose(() => {
    for (const t of timers) window.clearTimeout(t);
    box.remove();
  });

  function push(text: string, color: string, icon: string, onClick?: () => void, action?: ToastAction): void {
    // a repeat of a visible toast just refreshes it
    for (const el of Array.from(box.children) as HTMLElement[]) {
      if (el.dataset.text === text) {
        el.classList.remove('is-pop');
        void el.offsetWidth;
        el.classList.add('is-pop');
        const old = Number(el.dataset.timer);
        window.clearTimeout(old);
        timers.delete(old);
        arm(el);
        return;
      }
    }
    const el = h(
      'div',
      { class: 'ws-toast is-pop', dataset: { text }, style: `--toast-accent:${color}` },
      h('span', { class: 'ws-toast-icon', text: icon }),
      h('span', { class: 'ws-toast-text', text }),
      action
        ? h('button', {
            class: 'ws-btn ws-toast-btn',
            text: action.label,
            on: {
              click: (ev) => {
                ev.stopPropagation();
                dismiss(el);
                action.run();
              },
            },
          })
        : null,
    );
    el.addEventListener('click', () => {
      dismiss(el);
      onClick?.();
    });
    box.appendChild(el);
    while (box.children.length > MAX_TOASTS) dismiss(box.firstElementChild as HTMLElement);
    arm(el);
  }
  function arm(el: HTMLElement): void {
    const t = window.setTimeout(() => dismiss(el), LIFETIME_MS);
    timers.add(t);
    el.dataset.timer = String(t);
  }
  function dismiss(el: HTMLElement): void {
    const t = Number(el.dataset.timer);
    window.clearTimeout(t);
    timers.delete(t);
    el.remove();
  }

  const off = hud.ctx.events.on('chronicle', (e: ChronicleEntry) => {
    if (e.importance !== 3) return;
    push(e.text, CATEGORY_COLOR[e.category] ?? '#e8c170', CATEGORY_ICON[e.category] ?? '•', () => {
      if (typeof e.x === 'number' && typeof e.y === 'number') hud.renderer.focus(e.x, e.y);
      const ref = e.refs?.[0];
      if (ref) hud.shell.select({ type: 'entity', ref });
    });
  });
  hud.onDispose(off);

  return {
    toast(text, tone = 'info') {
      push(text, TONE_COLOR[tone], TONE_ICON[tone]);
    },
    alert(text, tone, action, onClick, icon) {
      push(text, TONE_COLOR[tone], icon ?? TONE_ICON[tone], onClick, action);
    },
  };
}
