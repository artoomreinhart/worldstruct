// The ledger window: sortable overviews of everything in the world, the full history and session charts.

import { RANK_NAMES, TIER_NAMES } from '../../../core/constants';
import type { Character, Culture, EntityRef, Id, Realm, Religion } from '../../../core/types';
import { ageOf, activeWars, dominant, formatDate, isAlive, realmPop, realmSettlements, yearOf } from '../../../core/util';
import { activeBattles } from '../../battleinfo';
import { fmt, h } from '../../dom';
import { chronicleRow, CATEGORIES } from '../chronicle';
import { Env, fmtSpan, nice, num, safe, signed } from '../core';
import { armsIconSrc, bannerIconSrc, characterName, emblemSrc, link, pixelImg, portraitSrc, realmName, symbolSrc, CATEGORY_ICONS } from '../links';
import { chip, empty } from '../widgets';
import { nextSort, table, type Col, type SortState } from './table';

function battleBadge(env: Env, battleId: number): HTMLElement {
  const el = h('span', { class: 'wp-bbadge', text: '⚔' });
  env.shell.tooltip(el, 'A battle is being fought. Click to inspect it.');
  el.addEventListener('click', (ev) => {
    ev.stopPropagation();
    env.shell.select({ type: 'entity', ref: { type: 'battle', id: battleId } }, { focus: true });
  });
  return el;
}

interface Sample {
  tick: number;
  pop: number;
  settlements: number;
  realms: number;
  wars: number;
  living: number;
}

interface TabDef {
  id: string;
  label: string;
  toolbar?: () => HTMLElement | null;
  render: () => HTMLElement;
}

const TABS = ['realms', 'characters', 'dynasties', 'cultures', 'religions', 'wars', 'settlements', 'history', 'overview'];
const LABELS: Record<string, string> = { realms: 'Realms', characters: 'People', dynasties: 'Dynasties', cultures: 'Cultures', religions: 'Faiths', wars: 'Wars', settlements: 'Settlements', history: 'History', overview: 'Overview' };
const PAGE = 100;

export class Ledger {
  private root: HTMLElement;
  private tabsEl: HTMLElement;
  private chooser: HTMLSelectElement;
  private toolbar: HTMLElement;
  private content: HTMLElement;
  private tab = 'realms';
  private samples: Sample[] = [];
  private lastYear = -1;
  private sort: Record<string, SortState> = {};
  private expanded = new Set<Id>();
  private limit: Record<string, number> = {};
  private q: Record<string, string> = {};
  private charFilter = 'living';
  private histCat = 'all';
  private histImp = '2';
  private histFrom = '';
  private histTo = '';
  private histPage = 0;
  private lastHtml = '';
  private pointerDown = 0;
  private tabs = new Map<string, TabDef>();
  private off: (() => void)[] = [];
  private firstTick = 0;
  private lastCtx: unknown = null;
  private nameCache = new Map<Id, string>();

  constructor(
    private env: Env,
    private slot: HTMLElement,
  ) {
    this.root = h('div', { class: 'wp-ledger' });
    this.tabsEl = h('div', { class: 'ws-tabs wp-ltabs' });
    this.chooser = h('select', { class: 'ws-select wp-choose-tab', attrs: { 'aria-label': 'Ledger section' } },
      TABS.map(id => h('option', { text: LABELS[id], attrs: { value: id } })));
    this.chooser.addEventListener('change', () => this.activate(this.chooser.value));
    this.toolbar = h('div', { class: 'wp-ltool' });
    this.content = h('div', { class: 'wp-lcontent ws-scroll' });
    this.root.append(this.tabsEl, this.chooser, this.toolbar, this.content);
    slot.appendChild(this.root);
    const down = (): void => {
      this.pointerDown = performance.now();
    };
    const up = (): void => {
      this.pointerDown = 0;
    };
    slot.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    this.off.push(() => slot.removeEventListener('pointerdown', down), () => window.removeEventListener('pointerup', up));
    this.firstTick = env.tick;
    this.defineTabs();
    this.buildTabs();
    this.activate('realms');
    this.sampleNow();
  }

  // ---------------------------------------------------------------- sampling
  /** Called every frame (cheap): record one sample per in-game year. */
  tickSample(): void {
    if (this.lastCtx !== this.env.ctx) {
      this.lastCtx = this.env.ctx;
      this.samples = [];
      this.lastYear = -1;
      this.firstTick = this.env.tick;
      this.nameCache.clear();
    }
    const y = yearOf(this.env.tick);
    if (y !== this.lastYear) this.sampleNow();
  }
  private sampleNow(): void {
    const w = this.env.world;
    this.lastYear = yearOf(w.tick);
    let pop = 0;
    for (const s of w.settlements.values()) pop += s.pop;
    let realms = 0;
    for (const r of w.realms.values()) if (r.destroyedTick === null && r.liegeId === null && !r.landless) realms++;
    let living = 0;
    for (const c of w.characters.values()) if (c.deathTick === null) living++;
    this.samples.push({ tick: w.tick, pop, settlements: w.settlements.size, realms, wars: activeWars(w).length, living });
    if (this.samples.length > 3000) this.samples.shift();
  }

  // ---------------------------------------------------------------- tabs
  private buildTabs(): void {
    this.tabsEl.textContent = '';
    for (const id of TABS) {
      const b = h('button', { class: `ws-tab${id === this.tab ? ' is-active' : ''}`, text: LABELS[id], on: { click: () => this.activate(id) } });
      this.tabsEl.appendChild(b);
    }
  }

  show(tab?: string): void {
    if (tab && this.tabs.has(tab)) this.activate(tab);
    else this.refresh(true);
  }

  private activate(id: string): void {
    this.tab = id;
    this.chooser.value = id;
    this.buildTabs();
    this.toolbar.textContent = '';
    const t = this.tabs.get(id)!;
    const tb = t.toolbar?.();
    if (tb) this.toolbar.appendChild(tb);
    this.toolbar.style.display = tb ? '' : 'none';
    this.lastHtml = '';
    this.content.scrollTop = this.content.scrollLeft = 0;
    this.refresh(true);
  }

  private visible(): boolean {
    return this.slot.offsetParent !== null || this.slot.getClientRects().length > 0;
  }

  refresh(force = false): void {
    if (!force && ((this.pointerDown && performance.now() - this.pointerDown < 1500) || !this.visible())) return;
    if (force && !this.visible()) return;
    const t = this.tabs.get(this.tab);
    if (!t) return;
    let next: HTMLElement;
    try {
      next = t.render();
    } catch (err) {
      next = h('div', { class: 'wp-error', text: `Ledger tab failed: ${(err as Error)?.message ?? err}` });
    }
    const holder = h('div', {}, next);
    const html = holder.innerHTML;
    if (html === this.lastHtml) return;
    const top = this.content.scrollTop;
    this.content.textContent = '';
    this.content.appendChild(next);
    this.content.scrollTop = top;
    this.lastHtml = html;
  }

  // ---------------------------------------------------------------- helpers
  private st(tab: string, def: string, dir: 1 | -1 = -1): SortState {
    return (this.sort[tab] ??= { key: def, dir });
  }
  private sorter<T>(tab: string, cols: Col<T>[]): (k: string) => void {
    return (k) => {
      this.sort[tab] = nextSort(this.st(tab, cols[0].key), k, cols);
      this.refresh(true);
    };
  }
  private go(ref: EntityRef): void {
    this.env.select(ref);
  }
  private search(tab: string, placeholder: string): HTMLInputElement {
    const el = h('input', { class: 'ws-input wp-search', attrs: { type: 'search', placeholder, spellcheck: 'false' } }) as HTMLInputElement;
    el.value = this.q[tab] ?? '';
    el.addEventListener('input', () => {
      this.q[tab] = el.value;
      this.limit[tab] = 0;
      this.refresh(true);
    });
    el.addEventListener('keydown', (e) => { if (e.key !== 'Escape' && e.key !== 'Tab') e.stopPropagation(); });
    return el;
  }
  private more(tab: string, shown: number, total: number): HTMLElement | null {
    if (total <= shown) return null;
    return h('div', { class: 'wp-more' }, h('span', { class: 'ws-dim', text: `Showing ${shown} of ${total}` }), h('button', { class: 'ws-btn', text: 'Show more', on: { click: () => { this.limit[tab] = (this.limit[tab] || 150) + 150; this.refresh(true); } } }));
  }
  private realmCell(id: Id | null): Node | string {
    return id !== null && this.env.world.realms.has(id) ? link(this.env, { type: 'realm', id }, { noIcon: false }) : h('span', { class: 'ws-dim', text: '-' });
  }
  private cname(c: Character): string {
    let n = this.nameCache.get(c.id);
    if (n === undefined) {
      const d = c.dynastyId !== null ? this.env.world.dynasties.get(c.dynastyId) : undefined;
      n = `${c.name} ${c.epithet} ${d?.name ?? ''}`.toLowerCase();
      if (this.nameCache.size > 20000) this.nameCache.clear();
      this.nameCache.set(c.id, n);
    }
    return n;
  }

  // ---------------------------------------------------------------- tab definitions
  private defineTabs(): void {
    const env = this.env;
    const w = (): typeof env.world => env.world;

    // ---- Realms ----
    const realmCols: Col<Realm>[] = [
      { key: 'name', label: 'Realm', get: (r) => realmName(env, r.id), cls: 'wp-ell' },
      { key: 'rank', label: 'Rank', get: (r) => r.rank, desc: true, render: (r) => RANK_NAMES[r.rank] ?? '' },
      { key: 'ruler', label: 'Ruler', get: (r) => (r.rulerId !== null ? w().characters.get(r.rulerId)?.name ?? '' : ''), render: (r) => (r.rulerId !== null && w().characters.has(r.rulerId) ? link(env, { type: 'character', id: r.rulerId }, { noIcon: true }) : '-'), cls: 'wp-ell' },
      { key: 'settl', label: 'Set.', get: (r) => realmSettlements(w(), r.id, true).length, desc: true },
      { key: 'pop', label: 'Pop', get: (r) => realmPop(w(), r.id, true), render: (r) => fmt(realmPop(w(), r.id, true)), desc: true },
      { key: 'str', label: 'Str', get: (r) => safe(() => env.api.military.strength(r.id), 0), render: (r) => fmt(safe(() => env.api.military.strength(r.id), 0)), desc: true, tip: 'Military strength' },
      { key: 'wars', label: 'Wars', get: (r) => r.warIds.length, desc: true },
    ];
    this.tabs.set('realms', {
      id: 'realms',
      label: 'Realms',
      render: () => {
        const st = this.st('realms', 'pop');
        const tops = [...w().realms.values()].filter((r) => r.destroyedTick === null && r.liegeId === null);
        const rows: { r: Realm; depth: number }[] = [];
        const col = realmCols.find((c) => c.key === st.key) ?? realmCols[0];
        const sortFn = (a: Realm, b: Realm): number => {
          const x = col.get(a);
          const y = col.get(b);
          return (typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number)) * st.dir;
        };
        const addTree = (r: Realm, depth: number): void => {
          rows.push({ r, depth });
          if (this.expanded.has(r.id)) {
            const vs = r.vassalIds.map((v) => w().realms.get(v)).filter((v): v is Realm => !!v && v.destroyedTick === null);
            vs.sort((a, b) => realmPop(w(), b.id, true) - realmPop(w(), a.id, true));
            vs.forEach((v) => addTree(v, depth + 1));
          }
        };
        tops.sort(sortFn).forEach((r) => addTree(r, 0));
        const cols: Col<{ r: Realm; depth: number }>[] = realmCols.map((c, i) => ({
          key: c.key,
          label: c.label,
          get: (x) => c.get(x.r),
          cls: c.cls,
          desc: c.desc,
          tip: c.tip,
          render:
            i === 0
              ? (x) => {
                  const hasV = x.r.vassalIds.some((v) => w().realms.get(v)?.destroyedTick === null);
                  const tog = h('span', {
                    class: 'wp-tog',
                    text: hasV ? (this.expanded.has(x.r.id) ? '▾' : '▸') : ' ',
                    on: {
                      click: (ev) => {
                        ev.stopPropagation();
                        if (this.expanded.has(x.r.id)) this.expanded.delete(x.r.id);
                        else this.expanded.add(x.r.id);
                        this.refresh(true);
                      },
                    },
                  });
                  return h('span', { class: 'wp-ind', style: `padding-left:${x.depth * 14}px` }, tog, pixelImg(bannerIconSrc(env, x.r), 14, 16), h('span', { class: 'wp-link-txt', text: realmName(env, x.r.id) }));
                }
              : c.render
                ? (x) => c.render!(x.r)
                : undefined,
        }));
        if (!rows.length) return empty('No realms yet.');
        return table(cols, rows, st, this.sorter('realms', cols), (x) => this.go({ type: 'realm', id: x.r.id }), { presorted: true });
      },
    });

    // ---- Characters ----
    const charCols: Col<Character>[] = [
      { key: 'name', label: 'Person', get: (c) => c.name, cls: 'wp-ell', render: (c) => h('span', { class: 'wp-ind' }, pixelImg(portraitSrc(env, c), 24, 24, 'wp-mini-portrait'), h('span', { class: 'wp-link-txt', text: characterName(env, c.id) })) },
      { key: 'age', label: 'Age', get: (c) => ageOf(w(), c), desc: true },
      { key: 'role', label: 'Role', get: (c) => (c.rulerOf !== null ? 'ruler' : c.role), render: (c) => nice(c.rulerOf !== null ? 'ruler' : c.role) },
      { key: 'realm', label: 'Realm', get: (c) => (c.realmId !== null ? realmName(env, c.realmId) : ''), cls: 'wp-ell', render: (c) => (c.realmId !== null && w().realms.has(c.realmId) ? realmName(env, c.realmId) : '-') },
      { key: 'prestige', label: 'Prest.', get: (c) => c.prestige, desc: true, render: (c) => fmt(c.prestige) },
      { key: 'dip', label: 'Dip', get: (c) => c.skills.diplomacy, desc: true },
      { key: 'mar', label: 'Mar', get: (c) => c.skills.martial, desc: true },
      { key: 'ste', label: 'Ste', get: (c) => c.skills.stewardship, desc: true },
      { key: 'int', label: 'Int', get: (c) => c.skills.intrigue, desc: true },
      { key: 'lea', label: 'Lea', get: (c) => c.skills.learning, desc: true },
      { key: 'pro', label: 'Pro', get: (c) => c.skills.prowess, desc: true },
    ];
    this.tabs.set('characters', {
      id: 'characters',
      label: 'People',
      toolbar: () => {
        const sel = h('select', { class: 'ws-select', on: { change: () => { this.charFilter = (sel as HTMLSelectElement).value; this.limit.characters = 0; this.refresh(true); } } }, ...[['living', 'Living'], ['rulers', 'Rulers'], ['favorites', 'Favorites'], ['all', 'All, incl. dead']].map(([v, l]) => h('option', { text: l, attrs: { value: v } }))) as HTMLSelectElement;
        sel.value = this.charFilter;
        return h('div', { class: 'wp-tools' }, this.search('characters', 'Search people or dynasties...'), sel);
      },
      render: () => {
        const q = (this.q.characters ?? '').trim().toLowerCase();
        let rows: Character[] = [];
        for (const c of w().characters.values()) {
          if (this.charFilter === 'living' && c.deathTick !== null) continue;
          if (this.charFilter === 'rulers' && (c.rulerOf === null || c.deathTick !== null)) continue;
          if (this.charFilter === 'favorites' && !c.favorite) continue;
          if (q && !this.cname(c).includes(q)) continue;
          rows.push(c);
        }
        const total = rows.length;
        const st = this.st('characters', 'prestige');
        const cols = charCols;
        const lim = this.limit.characters || 150;
        const sorted = rows.sort((a, b) => {
          const col = cols.find((c) => c.key === st.key) ?? cols[0];
          const x = col.get(a);
          const y = col.get(b);
          return (typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number)) * st.dir;
        });
        rows = sorted.slice(0, lim);
        if (!rows.length) return empty('Nobody matches.');
        return h('div', {}, table(cols, rows, st, this.sorter('characters', cols), (c) => this.go({ type: 'character', id: c.id }), { presorted: true, rowClass: (c) => (c.deathTick !== null ? 'is-dead' : '') }), this.more('characters', rows.length, total));
      },
    });

    // ---- Dynasties ----
    this.tabs.set('dynasties', {
      id: 'dynasties',
      label: 'Dynasties',
      toolbar: () => h('div', { class: 'wp-tools' }, this.search('dynasties', 'Search dynasties...')),
      render: () => {
        const q = (this.q.dynasties ?? '').trim().toLowerCase();
        type D = ReturnType<typeof w>['dynasties'] extends Map<Id, infer V> ? V : never;
        const rows = [...w().dynasties.values()].filter((d) => !q || d.name.toLowerCase().includes(q));
        const living = (d: D): number => d.memberIds.filter((m) => isAlive(w().characters.get(m))).length;
        const ruling = (d: D): number => [...w().realms.values()].filter((r) => r.destroyedTick === null && r.rulerId !== null && w().characters.get(r.rulerId)?.dynastyId === d.id).length;
        const cols: Col<D>[] = [
          { key: 'name', label: 'House', get: (d) => d.name, cls: 'wp-ell', render: (d) => h('span', { class: 'wp-ind' }, pixelImg(armsIconSrc(d), 14, 16), h('span', { class: 'wp-link-txt', text: `House ${d.name}` })) },
          { key: 'renown', label: 'Renown', get: (d) => d.renown, render: (d) => fmt(d.renown), desc: true },
          { key: 'living', label: 'Living', get: living, desc: true },
          { key: 'ruling', label: 'Crowns', get: ruling, desc: true },
          { key: 'founded', label: 'Founded', get: (d) => d.foundedTick, render: (d) => `Y${yearOf(d.foundedTick)}` },
          { key: 'culture', label: 'Culture', get: (d) => w().cultures.get(d.cultureId)?.name ?? '', cls: 'wp-ell' },
        ];
        if (!rows.length) return empty('No dynasties.');
        const st = this.st('dynasties', 'renown');
        const lim = this.limit.dynasties || 150;
        const sorted = [...rows].sort((a, b) => {
          const col = cols.find((c) => c.key === st.key) ?? cols[0];
          const x = col.get(a);
          const y = col.get(b);
          return (typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number)) * st.dir;
        });
        return h('div', {}, table(cols, sorted.slice(0, lim), st, this.sorter('dynasties', cols), (d) => this.go({ type: 'dynasty', id: d.id }), { presorted: true }), this.more('dynasties', Math.min(lim, rows.length), rows.length));
      },
    });

    // ---- Cultures (tree) ----
    this.tabs.set('cultures', {
      id: 'cultures',
      label: 'Cultures',
      render: () => {
        const all = [...w().cultures.values()];
        const kids = new Map<Id, Culture[]>();
        const roots: Culture[] = [];
        for (const c of all) {
          if (c.parentId !== null && w().cultures.has(c.parentId) && c.parentId !== c.id) {
            const l = kids.get(c.parentId) ?? [];
            l.push(c);
            kids.set(c.parentId, l);
          } else roots.push(c);
        }
        const rows: { c: Culture; depth: number }[] = [];
        const add = (c: Culture, d: number): void => {
          rows.push({ c, depth: d });
          (kids.get(c.id) ?? []).sort((a, b) => b.population - a.population).forEach((k) => add(k, d + 1));
        };
        roots.sort((a, b) => b.population - a.population).forEach((c) => add(c, 0));
        const cols: Col<{ c: Culture; depth: number }>[] = [
          { key: 'name', label: 'Culture', get: (x) => x.c.name, cls: 'wp-ell', render: (x) => h('span', { class: 'wp-ind', style: `padding-left:${x.depth * 14}px` }, pixelImg(emblemSrc(x.c), 14, 14), h('span', { class: 'wp-link-txt', text: x.c.name })) },
          { key: 'era', label: 'Era', get: (x) => x.c.era, render: (x) => safe(() => env.api.culture.eraName(x.c.era), String(x.c.era)) },
          { key: 'pop', label: 'Pop', get: (x) => x.c.population, render: (x) => fmt(x.c.population) },
          { key: 'ethos', label: 'Ethos', get: (x) => x.c.ethos, render: (x) => nice(x.c.ethos) },
          { key: 'realms', label: 'Realms', get: (x) => [...w().realms.values()].filter((r) => r.destroyedTick === null && r.cultureId === x.c.id).length },
        ];
        return table(cols, rows, { key: 'name', dir: 1 }, () => {}, (x) => this.go({ type: 'culture', id: x.c.id }), { presorted: true, rowClass: (x) => (x.c.extinctTick !== null ? 'is-dead' : '') });
      },
    });

    // ---- Religions (tree) ----
    this.tabs.set('religions', {
      id: 'religions',
      label: 'Faiths',
      render: () => {
        const all = [...w().religions.values()];
        const kids = new Map<Id, Religion[]>();
        const roots: Religion[] = [];
        for (const r of all) {
          if (r.parentId !== null && w().religions.has(r.parentId) && r.parentId !== r.id) {
            const l = kids.get(r.parentId) ?? [];
            l.push(r);
            kids.set(r.parentId, l);
          } else roots.push(r);
        }
        const rows: { r: Religion; depth: number }[] = [];
        const add = (r: Religion, d: number): void => {
          rows.push({ r, depth: d });
          (kids.get(r.id) ?? []).sort((a, b) => b.followers - a.followers).forEach((k) => add(k, d + 1));
        };
        roots.sort((a, b) => b.followers - a.followers).forEach((r) => add(r, 0));
        const cols: Col<{ r: Religion; depth: number }>[] = [
          { key: 'name', label: 'Faith', get: (x) => x.r.name, cls: 'wp-ell', render: (x) => h('span', { class: 'wp-ind', style: `padding-left:${x.depth * 14}px` }, pixelImg(symbolSrc(x.r), 14, 14), h('span', { class: 'wp-link-txt', text: x.r.name })) },
          { key: 'kind', label: 'Kind', get: (x) => x.r.kind, render: (x) => nice(x.r.kind) },
          { key: 'fol', label: 'Followers', get: (x) => x.r.followers, render: (x) => fmt(x.r.followers) },
          { key: 'fervor', label: 'Fervor', get: (x) => x.r.fervor, render: (x) => num(x.r.fervor) },
          { key: 'favor', label: 'Favor', get: (x) => x.r.divineFavor, render: (x) => h('span', { class: x.r.divineFavor >= 0 ? 'ws-good' : 'ws-bad', text: signed(x.r.divineFavor) }), tip: 'How they regard you' },
        ];
        return table(cols, rows, { key: 'name', dir: 1 }, () => {}, (x) => this.go({ type: 'religion', id: x.r.id }), { presorted: true, rowClass: (x) => (x.r.extinctTick !== null ? 'is-dead' : '') });
      },
    });

    // ---- Wars ----
    this.tabs.set('wars', {
      id: 'wars',
      label: 'Wars',
      render: () => {
        const list = [...w().wars.values()].sort((a, b) => Number(b.endTick === null) - Number(a.endTick === null) || (b.endTick ?? Infinity) - (a.endTick ?? Infinity) || b.startTick - a.startTick);
        type Wr = (typeof list)[number];
        const hot = new Map<number, number>();
        for (const b of activeBattles(w())) if (b.warId !== null) hot.set(b.warId, b.id);
        const cols: Col<Wr>[] = [
          { key: 'name', label: 'War', get: (x) => x.name, cls: 'wp-ell', render: (x) => (hot.has(x.id) ? h('span', { class: 'wp-ind' }, link(env, { type: 'war', id: x.id }, { noIcon: false }), battleBadge(env, hot.get(x.id)!)) : link(env, { type: 'war', id: x.id }, { noIcon: false })) },
          { key: 'sides', label: 'Sides', get: () => '', cls: 'wp-ell', render: (x) => h('span', {}, realmName(env, x.attackerId), h('span', { class: 'ws-dim', text: ' vs ' }), realmName(env, x.defenderId)) },
          { key: 'start', label: 'Began', get: (x) => x.startTick, render: (x) => `Y${yearOf(x.startTick)}` },
          { key: 'dur', label: 'Length', get: (x) => (x.endTick ?? env.tick) - x.startTick, render: (x) => fmtSpan((x.endTick ?? env.tick) - x.startTick) },
          { key: 'score', label: 'Score', get: (x) => x.warScore, render: (x) => (x.endTick === null ? signed(Math.round(x.warScore)) : '-') },
          { key: 'state', label: 'State', get: (x) => (x.endTick === null ? 0 : 1), render: (x) => (x.endTick === null ? chip('Ongoing', 'bad') : nice(x.result ?? 'ended')) },
        ];
        if (!list.length) return empty('The world is at peace. So far.');
        return h('div', {}, table(cols, list.slice(0, 200), { key: 'state', dir: 1 }, () => {}, (x) => this.go({ type: 'war', id: x.id }), { presorted: true }));
      },
    });

    // ---- Settlements ----
    this.tabs.set('settlements', {
      id: 'settlements',
      label: 'Settlements',
      toolbar: () => h('div', { class: 'wp-tools' }, this.search('settlements', 'Search settlements...')),
      render: () => {
        const q = (this.q.settlements ?? '').trim().toLowerCase();
        type S = NonNullable<ReturnType<typeof env.world.settlements.get>>;
        const rows: S[] = [...w().settlements.values()].filter((s) => !q || s.name.toLowerCase().includes(q));
        const cols: Col<S>[] = [
          { key: 'name', label: 'Settlement', get: (s) => s.name, cls: 'wp-ell', render: (s) => link(env, { type: 'settlement', id: s.id }) },
          { key: 'realm', label: 'Realm', get: (s) => realmName(env, s.realmId), cls: 'wp-ell', render: (s) => realmName(env, s.realmId) },
          { key: 'tier', label: 'Tier', get: (s) => s.tier, desc: true, render: (s) => TIER_NAMES[s.tier] ?? '' },
          { key: 'pop', label: 'Pop', get: (s) => s.pop, desc: true, render: (s) => fmt(s.pop) },
          { key: 'pros', label: 'Prosp.', get: (s) => s.prosperity, desc: true, render: (s) => String(Math.round(s.prosperity)) },
          { key: 'unrest', label: 'Unrest', get: (s) => s.unrest, desc: true, render: (s) => h('span', { class: s.unrest > 50 ? 'ws-bad' : '', text: String(Math.round(s.unrest)) }) },
          { key: 'culture', label: 'Culture', get: (s) => w().cultures.get(dominant(s.cultures))?.name ?? '', cls: 'wp-ell' },
        ];
        const st = this.st('settlements', 'pop');
        const lim = this.limit.settlements || 150;
        const col = cols.find((c) => c.key === st.key) ?? cols[0];
        rows.sort((a, b) => {
          const x = col.get(a);
          const y = col.get(b);
          return (typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number)) * st.dir;
        });
        if (!rows.length) return empty('No settlements.');
        return h('div', {}, table(cols, rows.slice(0, lim), st, this.sorter('settlements', cols), (s) => this.go({ type: 'settlement', id: s.id }), { presorted: true }), this.more('settlements', Math.min(lim, rows.length), rows.length));
      },
    });

    // ---- History ----
    this.tabs.set('history', {
      id: 'history',
      label: 'History',
      toolbar: () => {
        const q = this.search('history', 'Search the chronicle...');
        q.addEventListener('input', () => (this.histPage = 0));
        const cat = h('select', { class: 'ws-select', on: { change: () => { this.histCat = (cat as HTMLSelectElement).value; this.histPage = 0; this.refresh(true); } } }, h('option', { text: 'All kinds', attrs: { value: 'all' } }), ...CATEGORIES.map((c) => h('option', { text: `${CATEGORY_ICONS[c]} ${c}`, attrs: { value: c } }))) as HTMLSelectElement;
        cat.value = this.histCat;
        const imp = h('select', { class: 'ws-select', on: { change: () => { this.histImp = (imp as HTMLSelectElement).value; this.histPage = 0; this.refresh(true); } } }, h('option', { text: 'All', attrs: { value: '1' } }), h('option', { text: 'Notable+', attrs: { value: '2' } }), h('option', { text: 'World-shaking', attrs: { value: '3' } })) as HTMLSelectElement;
        imp.value = this.histImp;
        const yr = (key: 'histFrom' | 'histTo', ph: string): HTMLInputElement => {
          const el = h('input', { class: 'ws-input wp-year', attrs: { type: 'number', placeholder: ph, min: '1' } }) as HTMLInputElement;
          el.value = this[key];
          el.addEventListener('input', () => { this[key] = el.value; this.histPage = 0; this.refresh(true); });
          el.addEventListener('keydown', (e) => { if (e.key !== 'Escape' && e.key !== 'Tab') e.stopPropagation(); });
          return el;
        };
        return h('div', { class: 'wp-tools' }, q, cat, imp, yr('histFrom', 'from Y'), yr('histTo', 'to Y'));
      },
      render: () => {
        const q = (this.q.history ?? '').trim().toLowerCase();
        const from = this.histFrom ? +this.histFrom : 0;
        const to = this.histTo ? +this.histTo : Infinity;
        const minImp = +this.histImp;
        const list = w().chronicle;
        const matches: typeof list = [];
        for (let i = list.length - 1; i >= 0; i--) {
          const e = list[i];
          if (e.importance < minImp) continue;
          if (this.histCat !== 'all' && e.category !== this.histCat) continue;
          const y = yearOf(e.tick);
          if (y < from || y > to) continue;
          if (q && !e.text.toLowerCase().includes(q)) continue;
          matches.push(e);
        }
        const pages = Math.max(1, Math.ceil(matches.length / PAGE));
        this.histPage = Math.min(this.histPage, pages - 1);
        const slice = matches.slice(this.histPage * PAGE, (this.histPage + 1) * PAGE);
        const nav = h(
          'div',
          { class: 'wp-pager' },
          h('button', { class: 'ws-btn', text: '< Newer', attrs: this.histPage > 0 ? {} : { disabled: 'true' }, on: { click: () => { this.histPage--; this.refresh(true); } } }),
          h('span', { class: 'ws-dim', text: `${matches.length} entries - page ${this.histPage + 1} / ${pages} (newest first)` }),
          h('button', { class: 'ws-btn', text: 'Older >', attrs: this.histPage < pages - 1 ? {} : { disabled: 'true' }, on: { click: () => { this.histPage++; this.refresh(true); } } }),
        );
        const wrap = h('div', { class: 'wp-hist' }, nav);
        if (!slice.length) wrap.appendChild(empty('No entries match.'));
        for (const e of slice) wrap.appendChild(chronicleRow(env, e, 6));
        return wrap;
      },
    });

    // ---- Overview ----
    this.tabs.set('overview', {
      id: 'overview',
      label: 'Overview',
      render: () => {
        const s = this.samples;
        const last = s[s.length - 1];
        const wrap = h('div', { class: 'wp-over' });
        wrap.appendChild(
          h(
            'div',
            { class: 'wp-over-note ws-dim', text: `Charts sample the world once per in-game year and only cover this session (since Year ${yearOf(this.firstTick)}).` },
          ),
        );
        if (!last || s.length < 2) {
          wrap.appendChild(empty('Let the world run for a few years to see trends.'));
          if (last) wrap.appendChild(this.totals(last));
          return wrap;
        }
        wrap.appendChild(this.totals(last));
        const charts = h('div', { class: 'wp-charts' });
        const mk = (title: string, key: keyof Sample, color: string): void => {
          const vals = s.map((x) => x[key] as number);
          const cv = chart(vals, color);
          charts.appendChild(h('div', { class: 'wp-chart' }, h('div', { class: 'wp-chart-h' }, h('span', { class: 'ws-label', text: title }), h('b', { text: fmt(vals[vals.length - 1]) })), cv, h('div', { class: 'wp-chart-ax ws-dim' }, h('span', { text: `Y${yearOf(s[0].tick)}` }), h('span', { text: `max ${fmt(Math.max(...vals))}` }), h('span', { text: `Y${yearOf(last.tick)}` }))));
        };
        mk('Population', 'pop', '#e8c170');
        mk('Settlements', 'settlements', '#8ad08a');
        mk('Independent realms', 'realms', '#7fa8e8');
        mk('Wars raging', 'wars', '#d9573f');
        mk('Living characters', 'living', '#c69cf0');
        wrap.appendChild(charts);
        return wrap;
      },
    });
  }

  private totals(last: Sample): HTMLElement {
    const w = this.env.world;
    return h(
      'div',
      { class: 'wp-totals' },
      ...[
        ['Year', String(yearOf(w.tick))],
        ['Population', fmt(last.pop)],
        ['Settlements', String(last.settlements)],
        ['Realms', String(last.realms)],
        ['Wars', String(last.wars)],
        ['Cultures', String([...w.cultures.values()].filter((c) => c.extinctTick === null).length)],
        ['Faiths', String([...w.religions.values()].filter((c) => c.extinctTick === null).length)],
      ].map(([k, v]) => h('div', { class: 'wp-total' }, h('div', { class: 'ws-label', text: k }), h('b', { text: v }))),
    );
  }

  dispose(): void {
    this.off.forEach((f) => f());
    this.root.remove();
  }
}

/** Tiny pixel line chart on a 160x64 canvas, shown 2x. */
function chart(vals: number[], color: string): HTMLCanvasElement {
  const W = 160;
  const H = 64;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  cv.className = 'ws-pixel wp-canvas';
  const g = cv.getContext('2d')!;
  g.fillStyle = '#0c0e15';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#1d2233';
  for (let y = 8; y < H; y += 14) g.fillRect(0, y, W, 1);
  for (let x = 0; x < W; x += 20) g.fillRect(x, 0, 1, H);
  const max = Math.max(1, ...vals);
  const min = Math.min(0, ...vals);
  const n = vals.length;
  const pt = (i: number): [number, number] => [Math.round((i / Math.max(1, n - 1)) * (W - 3)) + 1, Math.round(H - 3 - ((vals[i] - min) / (max - min || 1)) * (H - 8))];
  g.fillStyle = color;
  let prev = pt(0);
  for (let i = 1; i < n; i++) {
    const cur = pt(i);
    // 1px stepped line
    const steps = Math.max(Math.abs(cur[0] - prev[0]), Math.abs(cur[1] - prev[1]), 1);
    for (let k = 0; k <= steps; k++) {
      const px = Math.round(prev[0] + ((cur[0] - prev[0]) * k) / steps);
      const py = Math.round(prev[1] + ((cur[1] - prev[1]) * k) / steps);
      g.fillStyle = color + '2a';
      g.fillRect(px, py + 1, 1, H - py);
      g.fillStyle = color;
      g.fillRect(px, py, 1, 1);
    }
    prev = cur;
  }
  g.fillStyle = '#ffffff';
  g.fillRect(prev[0] - 1, prev[1] - 1, 2, 2);
  return cv;
}
void formatDate;
