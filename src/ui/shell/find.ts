import type { EntityRef } from '../../core/types';
import { fmt, h } from '../dom';
import type { Hud } from './env';
import { icon, type IconName } from './icons';

interface Hit {
  name: string;
  type: string;
  glyph: IconName;
  ref?: EntityRef;
  power?: string;
  x?: number;
  y?: number;
}

const simplify = (name: string): string =>
  name.normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().trim();

export function buildFind(body: HTMLElement, hud: Hud): void {
  const { world, shell } = hud;
  const input = h('input', {
    class: 'ws-input', attrs: { type: 'search', placeholder: 'Name, power or coordinates…', 'aria-label': 'Find on map', autocomplete: 'off' },
  });
  const list = h('div', { class: 'ws-find-list ws-scroll' });
  const label = h('span', { class: 'ws-label', attrs: { 'aria-live': 'polite' } });
  body.append(h('div', { class: 'ws-find-input' }, icon('search', 24), input), label, list);
  const all: Hit[] = [];
  for (const s of [...world.settlements.values()].sort((a, b) => b.pop - a.pop)) {
    all.push({ name: s.name, type: 'Settlement · ' + fmt(s.pop) + ' people', glyph: 'house', ref: { type: 'settlement', id: s.id } });
  }
  const towns = all.length;
  for (const r of world.realms.values()) if (r.destroyedTick === null) {
    all.push({ name: r.name, type: 'Realm', glyph: 'crown', ref: { type: 'realm', id: r.id } });
  }
  for (const p of hud.ctx.api.powers.list()) all.push({ name: p.name, type: 'Power · ' + p.category, glyph: p.category, power: p.id });
  for (const c of world.cultures.values()) all.push({ name: c.name, type: 'Culture', glyph: 'scroll', ref: { type: 'culture', id: c.id } });
  for (const r of world.religions.values()) all.push({ name: r.name, type: 'Faith', glyph: 'bless', ref: { type: 'religion', id: r.id } });
  for (const c of world.characters.values()) if (c.deathTick === null) {
    all.push({ name: (c.name + ' ' + c.epithet).trim(), type: c.rulerOf !== null ? 'Ruler' : 'Character', glyph: 'life', ref: { type: 'character', id: c.id } });
  }
  const keys = all.map(hit => simplify(hit.name));
  function choose(hit: Hit): void {
    hud.menus.close();
    hud.battles.stop();
    hud.tools.arm(hit.power ?? null);
    if (hit.power) return;
    if (hit.ref) shell.select({ type: 'entity', ref: hit.ref }, { focus: true });
    else if (hit.x !== undefined && hit.y !== undefined) shell.select({ type: 'tile', x: hit.x, y: hit.y }, { focus: true });
  }
  let buttons: HTMLButtonElement[] = [];
  let active = 0;
  function refresh(): void {
    const query = simplify(input.value);
    let matches: Hit[];
    if (query) {
      const prefix: Hit[] = [], rest: Hit[] = [];
      for (let i = 0; i < all.length; i++) {
        const at = keys[i].indexOf(query);
        if (at !== -1) (at === 0 ? prefix : rest).push(all[i]);
      }
      matches = prefix.concat(rest);
      const coords = /^(\d+)[,\s]+(\d+)$/.exec(query);
      if (coords && +coords[1] < world.width && +coords[2] < world.height_) {
        matches.unshift({ name: +coords[1] + ', ' + +coords[2], type: 'Tile', glyph: 'target', x: +coords[1], y: +coords[2] });
      }
      label.textContent = matches.length === 1 ? '1 result' : matches.length + ' results' + (matches.length > 50 ? ' · first 50 shown' : '');
    } else {
      matches = towns ? all.slice(0, Math.min(10, towns)) : all.filter(a => a.power);
      label.textContent = towns ? 'Largest settlements' : 'World powers';
    }
    active = 0;
    buttons = matches.slice(0, 50).map(hit => h('button', { class: 'ws-btn ws-hit', on: { click: () => choose(hit) } },
      icon(hit.glyph, 22), h('b', { text: hit.name }), h('small', { text: hit.type })));
    if (buttons.length) {
      buttons[0].classList.add('is-highlighted');
      list.replaceChildren(...buttons);
    } else list.replaceChildren(h('p', { class: 'ws-dim', text: 'No matches. Try a shorter name or a tile such as 12, 18.' }));
    list.scrollTop = 0;
  }
  input.addEventListener('input', refresh);
  input.addEventListener('keydown', e => {
    if (e.isComposing || !buttons.length) return;
    if (e.key === 'Enter') { e.preventDefault(); buttons[active].click(); }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      buttons[active].classList.remove('is-highlighted');
      active = (active + (e.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length;
      buttons[active].classList.add('is-highlighted');
      buttons[active].scrollIntoView({ block: 'nearest' });
    }
  });
  refresh();
  input.focus({ preventScroll: true });
}
