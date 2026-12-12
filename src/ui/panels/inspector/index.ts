// The inspector dock: follows the shell selection, keeps history, renders one View per entity type.

import type { EntityRef } from '../../../core/types';
import type { Selection } from '../../contract';
import { clear, h } from '../../dom';
import { Env, safe } from '../core';
import { tabs as tabsEl } from '../widgets';
import { battleView } from './battle';
import { characterView } from './character';
import type { View } from './common';
import { armyView, cultureView, dynastyView, religionView, unitView, warView } from './entities';
import { realmView } from './realm';
import { settlementView, tileView } from './settlement';

const same = (a: Selection, b: Selection): boolean => {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.type === 'tile' && b.type === 'tile') return a.x === b.x && a.y === b.y;
  if (a.type === 'entity' && b.type === 'entity') return a.ref.type === b.ref.type && a.ref.id === b.ref.id;
  return false;
};

export class Inspector {
  private root: HTMLElement;
  private sel: Selection = null;
  private hist: Selection[] = [];
  private idx = -1;
  private pending: Selection | undefined;
  private tabState: Record<string, string> = {};
  private lastHtml = '';
  private pointerDown = 0;
  private off: (() => void)[] = [];

  constructor(
    private env: Env,
    private slot: HTMLElement,
  ) {
    this.root = h('div', { class: 'wp-insp-root' });
    slot.appendChild(this.root);
    env.rerender = () => this.refresh(true);
    const down = (): void => {
      this.pointerDown = performance.now();
    };
    const up = (): void => {
      this.pointerDown = 0;
    };
    slot.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    this.off.push(() => slot.removeEventListener('pointerdown', down), () => window.removeEventListener('pointerup', up), () => window.removeEventListener('pointercancel', up));
    this.off.push(env.shell.onSelection((s) => this.onSelection(s)));
    this.sel = env.shell.selection();
    if (this.sel) this.hist = [this.sel], (this.idx = 0);
    this.refresh(true);
  }

  private onSelection(s: Selection): void {
    const nav = this.pending !== undefined && same(this.pending, s);
    this.pending = undefined;
    this.sel = s;
    if (!nav && s && !same(this.hist[this.idx] ?? null, s)) {
      this.hist = this.hist.slice(0, this.idx + 1);
      this.hist.push(s);
      if (this.hist.length > 60) this.hist.shift();
      this.idx = this.hist.length - 1;
    }
    this.refresh(true);
  }

  private go(delta: number): void {
    const n = this.idx + delta;
    if (n < 0 || n >= this.hist.length) return;
    this.idx = n;
    this.pending = this.hist[n];
    this.env.shell.select(this.hist[n], { focus: true });
    // some shells may not echo the selection synchronously
    if (!same(this.sel, this.hist[n])) {
      this.sel = this.hist[n];
      this.pending = undefined;
      this.refresh(true);
    }
  }

  private viewFor(sel: Selection): { key: string; view: View } | null {
    if (!sel) return null;
    const env = this.env;
    if (sel.type === 'tile') return { key: 'tile', view: tileView(env, sel.x, sel.y) };
    const { type, id } = sel.ref;
    const tab = this.tabState[type] ?? '';
    const build = (t: string): View => {
      switch (type) {
        case 'realm': return realmView(env, id, t || 'overview');
        case 'character': return characterView(env, id, t || 'overview');
        case 'settlement': return settlementView(env, id);
        case 'dynasty': return dynastyView(env, id);
        case 'culture': return cultureView(env, id);
        case 'religion': return religionView(env, id);
        case 'war': return warView(env, id);
        case 'army': return armyView(env, id);
        case 'unit': return unitView(env, id);
        case 'battle': return battleView(env, id);
      }
      return { title: 'Unknown', body: [] };
    };
    let view = build(tab);
    if (view.tabs && !view.tabs.some((t) => t.id === (tab || view.tabs![0].id))) view = build(view.tabs[0].id);
    return { key: type, view };
  }

  private focusRef(): void {
    const s = this.sel;
    if (!s) return;
    if (s.type === 'tile') this.env.shell.select(s, { focus: true });
    else this.env.shell.focus(s.ref);
  }

  private build(): HTMLElement {
    const env = this.env;
    const wrap = h('div', { class: 'wp-insp' });
    const nav = h(
      'div',
      { class: 'wp-nav' },
      h('button', { class: 'ws-btn ws-btn-icon', text: '◀', title: 'Back', attrs: this.idx > 0 ? {} : { disabled: 'true' }, on: { click: () => this.go(-1) } }),
      h('button', { class: 'ws-btn ws-btn-icon', text: '▶', title: 'Forward', attrs: this.idx < this.hist.length - 1 ? {} : { disabled: 'true' }, on: { click: () => this.go(1) } }),
      h('span', { class: 'ws-label ws-gold', text: 'Inspector' }),
      h('span', { class: 'wp-nav-sp' }),
      h('button', { class: 'ws-btn ws-btn-icon', text: 'Focus', title: 'Focus camera (F)', attrs: this.sel ? { 'aria-label': 'Focus selection' } : { disabled: 'true' }, on: { click: () => this.focusRef() } }),
      h('button', { class: 'ws-btn ws-btn-icon', text: '✕', title: 'Close', attrs: this.sel ? { 'aria-label': 'Close inspector' } : { disabled: 'true' }, on: { click: () => env.shell.select(null) } }),
    );
    wrap.appendChild(nav);
    let res: { key: string; view: View } | null = null;
    try {
      res = this.viewFor(this.sel);
    } catch (err) {
      wrap.appendChild(h('div', { class: 'wp-error', text: `Inspector error: ${(err as Error)?.message ?? err}` }));
    }
    if (!res) {
      if (!wrap.querySelector('.wp-error'))
        wrap.appendChild(h('div', { class: 'wp-hint' }, h('div', { class: 'wp-hint-ico', text: '☉' }), h('div', { text: 'Nothing selected.' }), h('div', { class: 'ws-dim', text: 'Click a tile, settlement, army or person to inspect it.' })));
      return wrap;
    }
    const { key, view } = res;
    wrap.appendChild(
      h(
        'div',
        { class: `wp-head${view.tomb ? ' is-tomb' : ''}` },
        view.art ? h('div', { class: 'wp-head-art' }, view.art) : null,
        h('div', { class: 'wp-head-t' }, h('div', { class: 'ws-title wp-head-name', text: view.title }), view.subtitle ? h('div', { class: 'ws-dim wp-head-sub' }, view.subtitle) : null),
        view.headExtra ? h('div', { class: 'wp-head-x' }, ...view.headExtra) : null,
      ),
    );
    if (view.tabs) {
      const active = this.tabState[key] && view.tabs.some((t) => t.id === this.tabState[key]) ? this.tabState[key] : view.tabs[0].id;
      wrap.appendChild(
        tabsEl(view.tabs, active, (t) => {
          this.tabState[key] = t;
          this.refresh(true);
        }),
      );
    }
    const body = h('div', { class: 'wp-body ws-scroll' }, ...view.body.filter((x): x is HTMLElement => !!x));
    wrap.appendChild(body);
    return wrap;
  }

  /** Re-render if something changed. `force` ignores the pointer guard. */
  refresh(force = false): void {
    if (!force && !this.sel) return;
    if (!force && this.pointerDown && performance.now() - this.pointerDown < 1500) return;
    const next = safe(() => this.build(), null as HTMLElement | null);
    if (!next) return;
    const html = next.innerHTML;
    if (html === this.lastHtml && !force) return;
    if (html === this.lastHtml && this.root.firstChild) return;
    // preserve scroll positions
    const oldBody = this.root.querySelector('.wp-body') as HTMLElement | null;
    const top = oldBody ? oldBody.scrollTop : 0;
    const keep = new Map<string, [number, number]>();
    this.root.querySelectorAll<HTMLElement>('[data-scroll]').forEach((e) => keep.set(e.dataset.scroll!, [e.scrollLeft, e.scrollTop]));
    const sameSel = this.renderedKey === this.selKey();
    clear(this.root);
    this.root.appendChild(next);
    this.lastHtml = html;
    const nb = next.querySelector('.wp-body') as HTMLElement | null;
    if (nb && sameSel) nb.scrollTop = top;
    next.querySelectorAll<HTMLElement>('[data-scroll]').forEach((e) => {
      const k = keep.get(e.dataset.scroll!);
      if (k && sameSel) {
        e.scrollLeft = k[0];
        e.scrollTop = k[1];
      } else {
        const f = e.querySelector('.is-focus') as HTMLElement | null;
        if (f) e.scrollLeft = Math.max(0, f.offsetLeft - e.clientWidth / 2 + f.offsetWidth / 2);
      }
    });
    this.renderedKey = this.selKey();
  }
  private renderedKey = '';
  private selKey(): string {
    const s = this.sel;
    return !s ? '' : s.type === 'tile' ? `t${s.x},${s.y}` : `${s.ref.type}${s.ref.id}|${this.tabState[s.ref.type] ?? ''}`;
  }

  dispose(): void {
    this.off.forEach((f) => f());
    this.off = [];
    this.env.rerender = () => {};
    this.root.remove();
  }
}
export type { EntityRef };
