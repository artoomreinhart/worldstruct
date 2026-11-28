// The live chronicle feed (bottom-left): newest at the bottom, filters, incremental appends.

import type { ChronicleCategory, ChronicleEntry } from '../../core/types';
import { formatDate, yearOf } from '../../core/util';
import { h } from '../dom';
import { CATEGORY_COLORS, CATEGORY_ICONS, link, refExists } from './links';
import { Env } from './core';

export const CATEGORIES: ChronicleCategory[] = ['war', 'politics', 'religion', 'culture', 'character', 'settlement', 'disaster', 'divine', 'discovery'];
const MAX_NODES = 200;

/** One chronicle row (shared with the ledger's history tab). */
export function chronicleRow(env: Env, e: ChronicleEntry, maxRefs = 3): HTMLElement {
  const refs = (e.refs ?? []).filter((r, i, a) => a.findIndex((x) => x.type === r.type && x.id === r.id) === i && refExists(env, r)).slice(0, maxRefs);
  const row = h(
    'div',
    { class: `wp-ce is-i${e.importance}`, dataset: { id: String(e.id) }, style: `--cc:${CATEGORY_COLORS[e.category] ?? '#999'}` },
    h('span', { class: 'wp-ce-y', text: `Y${yearOf(e.tick)}` }),
    h('span', { class: 'wp-ce-i', text: CATEGORY_ICONS[e.category] ?? '•' }),
    h('div', { class: 'wp-ce-b' }, h('div', { class: 'wp-ce-t', text: e.text }), refs.length ? h('div', { class: 'wp-ce-refs' }, ...refs.map((r) => link(env, r, { cls: 'wp-chipref' }))) : null),
  );
  env.shell.tooltip(row, `${formatDate(e.tick)} - ${e.category}`);
  row.addEventListener('click', (ev) => {
    if ((ev.target as HTMLElement).closest('.ws-link')) return;
    if (e.x !== undefined && e.y !== undefined) env.shell.select({ type: 'tile', x: e.x, y: e.y }, { focus: true });
    else if (e.refs?.length) {
      const r = e.refs.find((x) => refExists(env, x));
      if (r) env.shell.select({ type: 'entity', ref: r }, { focus: true });
    }
  });
  return row;
}

export class ChroniclePanel {
  private root: HTMLElement;
  private feed: HTMLElement;
  private cats = new Set<ChronicleCategory>(CATEGORIES);
  private minImp: 1 | 2 = 2;
  private queue: ChronicleEntry[] = [];
  private stick = true;
  private oldestId = Infinity;
  private dirty = true;
  private off: (() => void)[] = [];
  private unsubCtx: (() => void) | null = null;
  private ctxRef: unknown = null;
  private catBtns = new Map<ChronicleCategory, HTMLElement>();
  private impBtn: HTMLElement;
  private newBtn: HTMLElement;

  constructor(
    private env: Env,
    private slot: HTMLElement,
  ) {
    this.root = h('div', { class: 'wp-chron' });
    const bar = h('div', { class: 'wp-chron-bar' });
    for (const c of CATEGORIES) {
      const b = h('button', { class: 'wp-cat is-on', text: CATEGORY_ICONS[c], style: `--cc:${CATEGORY_COLORS[c]}`, on: { click: () => this.toggle(c) } });
      env.shell.tooltip(b, `Show/hide ${c} events`);
      this.catBtns.set(c, b);
      bar.appendChild(b);
    }
    this.impBtn = h('button', { class: 'ws-btn wp-chron-imp', text: 'Notable', on: { click: () => this.toggleImp() } });
    env.shell.tooltip(this.impBtn, 'Toggle between notable events and everything');
    bar.appendChild(this.impBtn);
    bar.appendChild(h('button', { class: 'ws-btn wp-chron-all', text: 'History', on: { click: () => env.shell.openLedger('history') } }));
    this.feed = h('div', { class: 'wp-feed ws-scroll' });
    this.newBtn = h('button', { class: 'ws-btn wp-newbtn', text: 'v New events', on: { click: () => this.toBottom() } });
    this.newBtn.style.display = 'none';
    this.root.append(bar, this.feed, this.newBtn);
    slot.appendChild(this.root);
    this.feed.addEventListener('scroll', () => this.onScroll());
    this.subscribe();
  }

  private subscribe(): void {
    this.unsubCtx?.();
    this.ctxRef = this.env.ctx;
    this.unsubCtx = this.env.ctx.events.on('chronicle', (e) => {
      this.queue.push(e);
      if (this.queue.length > 400) this.queue.splice(0, this.queue.length - 400);
    });
    this.dirty = true;
  }

  private passes(e: ChronicleEntry): boolean {
    return this.cats.has(e.category) && e.importance >= this.minImp;
  }

  private toggle(c: ChronicleCategory): void {
    if (this.cats.has(c)) this.cats.delete(c);
    else this.cats.add(c);
    this.catBtns.get(c)!.classList.toggle('is-on', this.cats.has(c));
    this.dirty = true;
    this.flush();
  }
  private toggleImp(): void {
    this.minImp = this.minImp === 2 ? 1 : 2;
    this.impBtn.textContent = this.minImp === 2 ? 'Notable' : 'All';
    this.dirty = true;
    this.flush();
  }

  private visible(): boolean {
    return this.slot.offsetParent !== null || this.slot.getClientRects().length > 0;
  }

  private atBottom(): boolean {
    return this.feed.scrollHeight - this.feed.scrollTop - this.feed.clientHeight < 24;
  }
  private onScroll(): void {
    this.stick = this.atBottom();
    if (this.stick) this.newBtn.style.display = 'none';
    if (this.feed.scrollTop < 30) this.loadOlder();
  }
  private toBottom(): void {
    this.stick = true;
    this.feed.scrollTop = this.feed.scrollHeight;
    this.newBtn.style.display = 'none';
  }

  private rebuild(): void {
    this.feed.textContent = '';
    this.oldestId = Infinity;
    const list = this.env.world.chronicle;
    const picked: ChronicleEntry[] = [];
    for (let i = list.length - 1; i >= 0 && picked.length < 80; i--) if (this.passes(list[i])) picked.push(list[i]);
    picked.reverse();
    const frag = document.createDocumentFragment();
    for (const e of picked) frag.appendChild(chronicleRow(this.env, e));
    if (picked.length) this.oldestId = picked[0].id;
    this.feed.appendChild(frag);
    if (!picked.length) this.feed.appendChild(h('div', { class: 'ws-dim wp-empty', text: 'Nothing has been recorded yet.' }));
    this.queue = [];
    this.dirty = false;
    this.feed.scrollTop = this.feed.scrollHeight;
    this.stick = true;
  }

  private loadOlder(): void {
    if (this.oldestId === Infinity) return;
    const list = this.env.world.chronicle;
    // entries are id-ordered; find first index with id >= oldestId
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].id < this.oldestId) lo = mid + 1;
      else hi = mid;
    }
    const picked: ChronicleEntry[] = [];
    for (let i = lo - 1; i >= 0 && picked.length < 40; i--) if (this.passes(list[i])) picked.push(list[i]);
    if (!picked.length) return;
    picked.reverse();
    const prevH = this.feed.scrollHeight;
    const frag = document.createDocumentFragment();
    for (const e of picked) frag.appendChild(chronicleRow(this.env, e));
    this.feed.insertBefore(frag, this.feed.firstChild);
    this.oldestId = picked[0].id;
    this.feed.scrollTop += this.feed.scrollHeight - prevH;
  }

  /** Called a few times a second. */
  flush(): void {
    if (this.ctxRef !== this.env.ctx) this.subscribe();
    if (!this.visible()) {
      this.dirty = true;
      this.queue = [];
      return;
    }
    if (this.dirty) {
      this.rebuild();
      return;
    }
    if (!this.queue.length) return;
    const q = this.queue;
    this.queue = [];
    const wasStuck = this.stick;
    const frag = document.createDocumentFragment();
    let n = 0;
    for (const e of q)
      if (this.passes(e)) {
        frag.appendChild(chronicleRow(this.env, e));
        n++;
      }
    if (!n) return;
    const placeholder = this.feed.querySelector('.wp-empty');
    if (placeholder) placeholder.remove();
    this.feed.appendChild(frag);
    const limit = wasStuck ? MAX_NODES : MAX_NODES * 2;
    let removed = 0;
    while (this.feed.childElementCount > limit) {
      const first = this.feed.firstElementChild as HTMLElement;
      removed += first.offsetHeight;
      first.remove();
    }
    if (removed) {
      const f = this.feed.firstElementChild as HTMLElement | null;
      if (f?.dataset.id) this.oldestId = +f.dataset.id;
    }
    if (wasStuck) this.feed.scrollTop = this.feed.scrollHeight;
    else {
      this.feed.scrollTop -= removed;
      this.newBtn.style.display = '';
    }
  }

  dispose(): void {
    this.unsubCtx?.();
    this.off.forEach((f) => f());
    this.root.remove();
  }
}
