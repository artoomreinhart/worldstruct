// Modal menus: main, new world, save, load, help, welcome. Opening any of them pauses the game.

import { ERA_NAMES } from '../../core/constants';
import { clampWorldDim, MAX_WORLD_DIM, MIN_WORLD_DIM, suggestTribes, WORLD_SIZES, type NewGameOpts } from '../../core/game';
import { BUILTIN_MAPS } from '../../core/maps';
import type { SaveMeta } from '../../core/save';
import { formatDate } from '../../core/util';
import { h } from '../dom';
import { icon, type IconName } from './icons';
import { buildFind } from './find';
import { createWorldPreview } from './world-preview';
import { buildTrialSetup, trialDefaults } from './trial-setup';
import { buildTrialScreen } from './trial-screen';
import './trial.css';
import { buildEarthMenu } from './earthmenu';
import type { Hud, MenuKind, MenusApi } from './env';

const PARENT: Partial<Record<MenuKind, MenuKind>> = { sandbox: 'main', trial: 'sandbox', newworld: 'main', earth: 'main', save: 'main', load: 'main', help: 'main', settings: 'main' };
const TITLES: Record<MenuKind, string> = {
  main: 'Worldstruct',
  sandbox: 'Battle Sandbox',
  trial: 'Sandbox battle',
  find: 'Find on map',
  settings: 'Settings',
  newworld: 'New World',
  earth: 'The Real Earth',
  save: 'Save Game',
  load: 'Load Game',
  help: 'How to Play',
  welcome: 'Welcome, Creator',
};
const WELCOME_KEY = 'worldstruct.welcomed';

const kbd = (t: string): HTMLElement => h('kbd', { class: 'ws-kbd', text: t });

export function createMenus(hud: Hud): MenusApi & { welcomeIfFirstRun(): void } {
  const { app, world, shell } = hud;
  const layer = h('div', { class: 'ws-modal-layer', style: 'display:none' });
  hud.root.appendChild(layer);
  let disposeSection: (() => void) | undefined;
  function clearSection(): void {
    disposeSection?.();
    disposeSection = undefined;
  }
  hud.onDispose(() => { clearSection(); layer.remove(); });

  const trial = trialDefaults();
  let fromMap = false;
  const parentOf = (k: MenuKind) => k === 'sandbox' && fromMap ? undefined : PARENT[k];
  let kind: MenuKind | null = null;
  let prevSpeed = 1;
  let paused = false;
  let previousFocus: HTMLElement | null = null;

  layer.addEventListener('pointerdown', (e) => {
    if (e.target === layer) api.close();
  });

  const toast = (t: string, tone?: 'good' | 'bad' | 'info'): void => shell.toast(t, tone);

  function show(k: MenuKind): void {
    if (!paused) {
      previousFocus = document.activeElement as HTMLElement | null;
      hud.renderer.setInput({ blocked: true });
      paused = true;
      prevSpeed = app.getSpeed();
      app.setSpeed(0);
      hud.refresh();
    }
    clearSection();
    if (k === 'sandbox' && kind !== 'trial') fromMap = kind === null;
    kind = k;
    const parent = parentOf(k);
    const body = h('div', { class: 'ws-modal-body ws-scroll' });
    const win = h(
      'div',
      { class: 'ws-modal ws-panel is-' + k, attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': TITLES[k] } },
      h(
        'div',
        { class: 'ws-panel-header' },
        parent ? h('button', { class: 'ws-btn ws-btn-icon ws-modal-back', attrs: { 'aria-label': 'Back' }, text: '‹', on: { click: () => show(parent) } }) : null,
        h('span', { class: 'ws-modal-title', text: TITLES[k] }),
        h('span', { class: 'ws-tb-spacer' }),
        h('button', { class: 'ws-btn ws-btn-icon', attrs: { 'aria-label': 'Close menu' }, text: '✕', on: { click: () => api.close() } }),
      ),
      body,
    );
    layer.replaceChildren(win);
    layer.style.display = 'flex';
    if (k !== 'find' && k !== 'trial') queueMicrotask(() => {
      if (win.isConnected) (body.querySelector<HTMLElement>('button:not(:disabled),input:not(:disabled)') ??
        win.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
    });
    switch (k) {
      case 'sandbox':
        return buildTrialSetup(body, trial, () => show('trial'));
      case 'trial':
        try {
          buildTrialScreen(win, app, trial, () => show('sandbox'), () => api.close(), hud.presentation.battleCue, release => {
            disposeSection = release;
          });
        } catch (error) {
          console.error('[sandbox]', error);
          show('sandbox');
          toast('Could not start this battle. Try another field or seed.', 'bad');
        }
        return;
      case 'settings':
        return hud.presentation.settings(body);
      case 'find':
        return buildFind(body, hud);
      case 'main':
        return buildMain(body);
      case 'newworld':
        return buildNewWorld(body);
      case 'earth':
        return buildEarthMenu(body, hud, { close: () => api.close(), restoreSpeed: () => api.restoreSpeed(), toast });
      case 'save':
        return buildSaves(body, 'save');
      case 'load':
        return buildSaves(body, 'load');
      case 'help':
        return buildHelp(body);
      case 'welcome':
        return buildWelcome(body);
    }
  }

  const api: MenusApi & { welcomeIfFirstRun(): void } = {
    open: show,
    close() {
      if (kind === null) return;
      clearSection();
      kind = null;
      layer.style.display = 'none';
      layer.replaceChildren();
      hud.renderer.setInput({ blocked: hud.ledger.isOpen() });
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
      if (paused) {
        paused = false;
        app.setSpeed(prevSpeed);
        hud.refresh();
      }
    },
    isOpen: () => kind !== null,
    escape() {
      if (kind === null) return false;
      const p = parentOf(kind);
      if (p) show(p);
      else api.close();
      return true;
    },
    restoreSpeed() {
      app.setSpeed(prevSpeed > 0 ? prevSpeed : 1);
    },
    welcomeIfFirstRun() {
      let seen = false;
      try {
        seen = !!localStorage.getItem(WELCOME_KEY);
      } catch {
        /* storage unavailable */
      }
      if (seen) return;
      try {
        localStorage.setItem(WELCOME_KEY, '1');
      } catch {
        /* ignore */
      }
      const touch = matchMedia('(pointer: coarse)').matches;
      const help = h('button', { class: 'ws-btn ws-guide-help', text: 'How to play', on: { click: () => {
        guide.remove();
        show('welcome');
      } } });
      const guide = h('div', { class: 'ws-guide ws-panel' },
        h('span', { text: touch ? 'Drag to explore · Pinch to zoom · Tap to inspect' : 'Drag to explore · Scroll to zoom · Click to inspect' }),
        help, h('button', { class: 'ws-btn ws-action', attrs: { 'aria-label': 'Dismiss tips' }, on: { click: () => guide.remove() } }, icon('close', 13)));
      hud.root.appendChild(guide);
      const timer = window.setTimeout(() => guide.remove(), 13000);
      hud.listen(hud.renderer.canvas(), 'pointerdown', () => guide.remove(), { once: true });
      hud.listen(hud.root, 'click', (e: Event) => { if (!guide.contains(e.target as Node)) guide.remove(); });
      hud.listen(window, 'keydown', (e: KeyboardEvent) => {
        if (!e.ctrlKey && !e.altKey && !e.metaKey && e.key !== 'Tab' && !guide.contains(e.target as Node)) guide.remove();
      });
      hud.onDispose(() => window.clearTimeout(timer));
    },
  };

  // ------------------------------------------------------------------ main
  function buildMain(body: HTMLElement): void {
    const item = (label: string, glyph: IconName, fn: () => void, primary = false): HTMLElement =>
      h('button', { class: 'ws-btn ws-menu-item' + (primary ? ' is-primary' : ''), attrs: { 'aria-label': label },
        on: { click: fn } }, icon(glyph, 22), label);
    body.append(
      h('div', { class: 'ws-menu-logo', text: 'WORLDSTRUCT' }),
      h('div', { class: 'ws-menu-sub ws-dim', text: `${world.name} · ${formatDate(world.tick)}` }),
      h(
        'div',
        { class: 'ws-menu-list' },
        item('Resume', 'play', () => api.close(), true),
        app.stageBattle ? item('Battle Sandbox', 'war', () => show('sandbox')) : null,
        item('New World', 'terrain', () => show('newworld')),
        item('Real Earth', 'map', () => show('earth')),
        item('Save', 'scroll', () => show('save')),
        item('Load', 'book', () => show('load')),
        item('Settings', 'layers', () => show('settings')),
        item('Help', 'bless', () => show('help')),
      ),
    );
  }

  // ------------------------------------------------------------------ new world
  function buildNewWorld(body: HTMLElement): void {
    type SizeKey = keyof typeof WORLD_SIZES | 'custom';
    type Layout = 'continents' | 'pangaea' | 'archipelago';
    const st = {
      name: world.name || 'Terra Nova',
      seed: Math.floor(Math.random() * 2 ** 31),
      size: 'medium' as SizeKey,
      width: WORLD_SIZES.medium.width as number,
      height: WORLD_SIZES.medium.height as number,
      layout: 'continents' as Layout,
      temperature: 0,
      moisture: 0,
      land: 0.4,
      tribes: WORLD_SIZES.medium.tribes as number,
      tribesTouched: false,
      startEra: 0,
      sandbox: false,
    };

    const nameIn = h('input', { class: 'ws-input', attrs: { type: 'text', maxlength: '32', value: st.name } });
    nameIn.addEventListener('input', () => (st.name = nameIn.value));
    const seedIn = h('input', { class: 'ws-input ws-input-seed', attrs: { type: 'number', min: '0', max: '4294967295', step: '1', value: String(st.seed) } });
    seedIn.addEventListener('input', () => { st.seed = Math.max(0, Math.min(0xffffffff, Math.floor(Number(seedIn.value) || 0))); });
    seedIn.addEventListener('change', () => { seedIn.value = String(st.seed); });
    const dice = h('button', {
      class: 'ws-btn ws-btn-icon',
      attrs: { 'aria-label': 'Random seed' },
      on: {
        click: () => {
          st.seed = Math.floor(Math.random() * 2 ** 31);
          seedIn.value = String(st.seed);
        },
      },
    });
    dice.append(icon('dice', 20));
    shell.tooltip(dice, 'Random seed');

    const seg = <T extends string>(opts: Array<[T, string, string?]>, get: () => T, set: (v: T) => void) => {
      const wrap = h('div', { class: 'ws-seg' });
      const btns: Array<[T, HTMLElement]> = [];
      for (const [v, label, sub] of opts) {
        const b = h('button', { class: 'ws-btn ws-seg-btn' }, h('span', { text: label }), sub ? h('small', { class: 'ws-seg-sub', text: sub }) : null);
        b.addEventListener('click', () => {
          set(v);
          sync();
        });
        btns.push([v, b]);
        wrap.appendChild(b);
      }
      const sync = (): void => btns.forEach(([v, b]) => {
        b.classList.toggle('is-active', v === get());
        b.setAttribute('aria-pressed', String(v === get()));
      });
      sync();
      return { wrap, sync };
    };

    const tribesIn = h('input', { class: 'ws-input ws-input-num', attrs: { type: 'number', min: '0', max: '200', step: '1', value: String(st.tribes) } });
    tribesIn.addEventListener('input', () => {
      st.tribesTouched = true;
      st.tribes = Math.max(0, Math.min(200, Math.floor(Number(tribesIn.value) || 0)));
    });

    tribesIn.addEventListener('change', () => { tribesIn.value = String(st.tribes); });

    // Any size from MIN_WORLD_DIM to MAX_WORLD_DIM per side: typing in the boxes switches to "Custom".
    const dimIn = (get: () => number): HTMLInputElement =>
      h('input', { class: 'ws-input ws-input-num', attrs: { type: 'number', min: String(MIN_WORLD_DIM), max: String(MAX_WORLD_DIM), step: '1', value: String(get()) } }) as HTMLInputElement;
    const widthIn = dimIn(() => st.width);
    const heightIn = dimIn(() => st.height);
    widthIn.setAttribute('aria-label', 'World width');
    heightIn.setAttribute('aria-label', 'World height');
    const sizeNote = h('div', { class: 'ws-dim ws-form-note' });
    const sizeChanged = (): void => {
      if (!st.tribesTouched) {
        st.tribes = st.size === 'custom' ? suggestTribes(st.width, st.height) : WORLD_SIZES[st.size].tribes;
        tribesIn.value = String(st.tribes);
      }
      const big = st.width * st.height > WORLD_SIZES.large.width * WORLD_SIZES.large.height;
      sizeNote.textContent = big
        ? 'Larger maps take longer to create and simulate.'
        : `Any size from ${MIN_WORLD_DIM} to ${MAX_WORLD_DIM} tiles per side.`;
    };
    const customDim = (): void => {
      // read while typing, tidy the boxes up when the player leaves them
      st.width = clampWorldDim(Number(widthIn.value));
      st.height = clampWorldDim(Number(heightIn.value));
      st.size = 'custom';
      sizeSeg.sync();
      sizeChanged();
    };
    for (const el of [widthIn, heightIn]) {
      el.addEventListener('input', customDim);
      el.addEventListener('change', () => {
        widthIn.value = String(st.width);
        heightIn.value = String(st.height);
      });
    }
    const sizeSeg = seg<SizeKey>(
      [
        ...(Object.keys(WORLD_SIZES) as Array<keyof typeof WORLD_SIZES>).map((k): [SizeKey, string, string] => [k, k[0].toUpperCase() + k.slice(1), `${WORLD_SIZES[k].width}×${WORLD_SIZES[k].height}`]),
        ['custom', 'Custom', 'your own'],
      ],
      () => st.size,
      (v) => {
        st.size = v;
        if (v !== 'custom') {
          st.width = WORLD_SIZES[v].width;
          st.height = WORLD_SIZES[v].height;
          widthIn.value = String(st.width);
          heightIn.value = String(st.height);
        }
        sizeChanged();
      },
    );
    sizeChanged();
    const layoutSeg = seg<Layout>(
      [
        ['continents', 'Continents'],
        ['pangaea', 'Pangaea'],
        ['archipelago', 'Archipelago'],
      ],
      () => st.layout,
      (v) => (st.layout = v),
    );

    const slider = (min: number, max: number, step: number, get: () => number, set: (v: number) => void, fmtVal: (v: number) => string): HTMLElement => {
      const input = h('input', { class: 'ws-range', attrs: { type: 'range', min: String(min), max: String(max), step: String(step), value: String(get()) } });
      const out = h('span', { class: 'ws-range-val', text: fmtVal(get()) });
      input.addEventListener('input', () => {
        set(Number(input.value));
        out.textContent = fmtVal(get());
      });
      return h('div', { class: 'ws-range-row' }, input, out);
    };
    const climate = (v: number, lo: string, mid: string, hi: string): string => (v < -0.25 ? lo : v > 0.25 ? hi : mid);

    const eraIn = h('select', { class: 'ws-input' }, ...ERA_NAMES.map((name, i) => h('option', { text: name, attrs: { value: String(i) } })));
    eraIn.addEventListener('change', () => (st.startEra = Number(eraIn.value)));
    shell.tooltip(eraIn, 'Which age every starting people begins in');

    const sandboxIn = h('input', { attrs: { type: 'checkbox' } });
    sandboxIn.addEventListener('change', () => (st.sandbox = sandboxIn.checked));

    const row = (label: string, ...ctrl: Array<Node | null>): HTMLElement => {
      const controls = h('div', { class: 'ws-form-ctrl' }, ctrl);
      const input = controls.querySelector('input:not([type=checkbox]), select');
      if (input && !input.hasAttribute('aria-label')) input.setAttribute('aria-label', label);
      return h('div', { class: 'ws-form-row' }, h('span', { class: 'ws-label', text: label }), controls);
    };

    const preview = createWorldPreview();
    disposeSection = preview.dispose;
    const settings = () => ({
      seed: st.seed, width: st.width, height: st.height,
      worldgen: { layout: st.layout, temperature: st.temperature, moisture: st.moisture, landFraction: st.land },
    });

    const create = h('button', { class: 'ws-btn ws-menu-item is-primary', text: 'Create World' });
    const form = h('div', { class: 'ws-form' },
      row('Name', nameIn),
      row('Seed', seedIn, dice),
      row('Size', sizeSeg.wrap),
      row('Width × height', widthIn, h('span', { class: 'ws-dim', text: '×' }), heightIn, sizeNote),
      row('Layout', layoutSeg.wrap),
      row('Starting age', eraIn),
      row('Temperature', slider(-1, 1, 0.05, () => st.temperature, (v) => (st.temperature = v), (v) => climate(v, 'Cold', 'Temperate', 'Hot'))),
      row('Moisture', slider(-1, 1, 0.05, () => st.moisture, (v) => (st.moisture = v), (v) => climate(v, 'Dry', 'Balanced', 'Wet'))),
      row('Land', slider(0.2, 0.7, 0.01, () => st.land, (v) => (st.land = v), (v) => `${Math.round(v * 100)}%`)),
      row('Peoples', tribesIn, h('span', { class: 'ws-dim', text: '0 for an empty world' })),
      row('Sandbox', h('label', { class: 'ws-check' }, sandboxIn, h('span', { text: 'Unlimited divine power' }))),
    );
    body.append(h('div', { class: 'ws-world-setup ws-scroll' }, form, preview.node), create);
    const refresh = (): void => preview.update(settings());
    form.addEventListener('input', refresh);
    form.addEventListener('click', refresh);
    refresh();

    create.addEventListener('click', async () => {
      const opts: NewGameOpts = {
        ...settings(),
        tribes: st.tribes,
        name: st.name.trim() || 'Terra Nova',
        sandbox: st.sandbox,
        startEra: st.startEra,
      };
      create.textContent = 'Creating world…';
      create.disabled = true;
      form.inert = true;
      refresh();
      opts.preview = await preview.current();
      if (!body.isConnected) return;
      // Let the disabled state paint before seeding cultures and building the first frame.
      window.setTimeout(() => {
        if (!body.isConnected) return;
        hud.tools.arm(null);
        api.restoreSpeed();
        app.newGame(opts);
      }, 40);
    });
  }

  // ------------------------------------------------------------------ save / load
  function buildSaves(body: HTMLElement, mode: 'save' | 'load'): void {
    const list = h('div', { class: 'ws-save-list' }, h('div', { class: 'ws-dim', text: 'Reading saves…' }));
    let saves: SaveMeta[] = [];

    /** First click arms the button ("Sure?"), a second click within 3 s runs `fn`. */
    const confirmBtn = (label: string, sureLabel: string, fn: () => void, cls = ''): HTMLButtonElement => {
      const b = h('button', { class: `ws-btn ${cls}`, text: label });
      let t = 0;
      b.addEventListener('click', () => {
        if (b.dataset.armed) {
          window.clearTimeout(t);
          fn();
          return;
        }
        b.dataset.armed = '1';
        b.textContent = sureLabel;
        b.classList.add('is-active');
        t = window.setTimeout(() => {
          delete b.dataset.armed;
          b.textContent = label;
          b.classList.remove('is-active');
        }, 3000);
      });
      return b;
    };

    const doSave = async (slot: string): Promise<void> => {
      try {
        await app.save(slot);
        toast(`Saved "${slot}".`, 'good');
        await refresh();
      } catch (err) {
        console.error('[save] failed', err);
        toast('Saving failed.', 'bad');
      }
    };
    const doLoad = async (slot: string): Promise<void> => {
      api.restoreSpeed();
      let ok = false;
      try {
        ok = await app.load(slot);
      } catch {
        ok = false;
      }
      if (!ok) {
        app.setSpeed(0);
        toast('Could not load that save.', 'bad');
      }
      // on success the whole UI was rebuilt: nothing else to do
    };
    const doDelete = async (slot: string): Promise<void> => {
      try {
        await app.deleteSave(slot);
        await refresh();
      } catch {
        toast('Could not delete that save.', 'bad');
      }
    };

    let nameIn: HTMLInputElement | null = null;
    if (mode === 'save') {
      nameIn = h('input', { class: 'ws-input ws-save-name', attrs: { type: 'text', maxlength: '40', placeholder: 'Save name', value: world.name } });
      const go = (): void => {
        const slot = (nameIn!.value.trim() || world.name).slice(0, 40);
        void doSave(slot);
      };
      const saveBtn = confirmBtn('Save', 'Overwrite?', go, 'is-primary');
      // new names save straight away; existing ones need the confirmation click
      saveBtn.addEventListener(
        'click',
        (e) => {
          const slot = nameIn!.value.trim() || world.name;
          if (!saves.some((s) => s.slot === slot)) {
            e.stopImmediatePropagation();
            go();
          }
        },
        true,
      );
      body.append(h('div', { class: 'ws-save-new' }, nameIn, saveBtn));
    }
    if (mode === 'load') {
      // the built-in worlds are always here and cannot be deleted
      const pinned = BUILTIN_MAPS.map((map) => {
        const play = h('button', { class: 'ws-btn is-primary', text: 'Load' });
        play.addEventListener('click', () => {
          play.textContent = 'Loading…';
          hud.tools.arm(null);
          api.restoreSpeed();
          app.newGameOnMap(map.id).catch((err) => {
            console.error('[load] map failed', err);
            play.textContent = 'Load';
            app.setSpeed(0);
            toast('Could not load that map.', 'bad');
          });
        });
        return h(
          'div',
          { class: 'ws-save-row' },
          h(
            'div',
            { class: 'ws-save-info' },
            h('div', { class: 'ws-save-title', text: `📌 ${map.name}` }),
            h('div', { class: 'ws-dim ws-save-meta', text: `Built-in world · ${map.width}×${map.height} · a fresh history every time` }),
          ),
          play,
        );
      });
      body.append(h('div', { class: 'ws-save-list ws-save-pinned' }, ...pinned));
    }
    body.append(list);

    async function refresh(): Promise<void> {
      try {
        saves = await app.listSaves();
      } catch (err) {
        console.error('[save] list failed', err);
        saves = [];
        list.replaceChildren(h('div', { class: 'ws-bad', text: 'Saves are unavailable in this browser.' }));
        return;
      }
      if (kind !== mode) return;
      if (!saves.length) {
        list.replaceChildren(h('div', { class: 'ws-dim ws-empty', text: mode === 'save' ? 'No saves yet.' : 'No saved worlds yet.' }));
        return;
      }
      list.replaceChildren(
        ...saves.map((s) => {
          const title = s.slot === 'autosave' ? 'Autosave' : s.slot;
          const actions =
            mode === 'save'
              ? confirmBtn('Overwrite', 'Sure?', () => void doSave(s.slot))
              : h('button', { class: 'ws-btn is-primary', text: 'Load', on: { click: () => void doLoad(s.slot) } });
          const row = h(
            'div',
            { class: 'ws-save-row' },
            h(
              'div',
              { class: 'ws-save-info' },
              h('div', { class: 'ws-save-title', text: title }),
              h('div', { class: 'ws-dim ws-save-meta', text: `${s.name} · Year ${s.year} · ${new Date(s.savedAt).toLocaleString()}` }),
            ),
            actions,
            confirmBtn('Delete', 'Sure?', () => void doDelete(s.slot), 'ws-btn-danger'),
          );
          if (mode === 'save') row.addEventListener('dblclick', () => nameIn && (nameIn.value = s.slot));
          return row;
        }),
      );
    }
    void refresh();
  }

  // ------------------------------------------------------------------ help / welcome
  const controlRows = (): HTMLElement =>
    h(
      'div',
      { class: 'ws-help-grid' },
      ...(
        [
          [[ 'Drag' ], 'Pan in Inspect mode or right-drag (or ', ['W', 'A', 'S', 'D'], ' / arrows)'],
          [['Wheel', '+', '−'], 'Zoom in and out, or pinch on touchscreens'],
          [['/'], 'Find towns, realms, people, powers and coordinates'],
          [['F', 'Home'], 'Focus selection or return to the opening view'],
          [['H'], 'Hide or restore the interface'],
          [['B'], 'Watch the largest battle or open Battle Sandbox in peacetime'],
          [['Watch'], 'Click a formation or troop count to follow it. Click again for the whole field.'],
          [['Q', 'E'], 'Rotate the view'],
          [['Left-click'], 'Select, or use the armed power'],
          [['Shift', 'Click'], 'Inspect a single tile, including buildings in town'],
          [['Space'], 'Pause / resume'],
          [['1', '…', '7'], 'Simulation speed (7 = maximum)'],
          [['8', '9'], 'Battle pace on the map (1× or 0.5×)'],
          [['M'], 'Cycle map mode (terrain, political, culture, ...)'],
          [['L'], 'Open the ledger'],
          [['[', ']'], 'Smaller / larger brush'],
          [['Esc'], 'Cancel power, deselect, open menu'],
        ] as Array<Array<string[] | string>>
      ).map((r) => {
        const keys = h('div', { class: 'ws-help-keys' }, (r[0] as string[]).map((k) => kbd(k)));
        const rest = h('div', { class: 'ws-help-desc' });
        for (const part of r.slice(1)) {
          if (typeof part === 'string') rest.append(part);
          else part.forEach((k, i) => rest.append(i ? ' ' : '', kbd(k)));
        }
        return h('div', { class: 'ws-help-row' }, keys, rest);
      }),
    );

  const howTo = (): HTMLElement =>
    h(
      'div',
      { class: 'ws-howto' },
      h('p', { html: 'You are a <b class="ws-gold">god</b>. Peoples awaken on the land and found settlements, realms, faiths and dynasties. History is theirs to make, but you can <b>shape land</b>, <b>seed new peoples</b>, <b>bless</b> the faithful, <b>punish</b> the proud and <b>nudge history</b> with fate.' }),
      h('p', { html: 'Powers cost <b class="ws-gold" style="color:var(--ws-divine)">divine power</b>, which regenerates from your followers and their fervour. Pick a power on the toolbar, then click or paint on the map. Press <b>Esc</b> to go back to inspecting.' }),
    );

  function buildHelp(body: HTMLElement): void {
    body.append(h('div', { class: 'ws-help' }, howTo(), h('div', { class: 'ws-divider' }), controlRows()));
  }

  function buildWelcome(body: HTMLElement): void {
    body.append(
      h(
        'div',
        { class: 'ws-help' },
        howTo(),
        controlRows(),
        h('button', { class: 'ws-btn ws-menu-item is-primary ws-begin', text: 'Begin', on: { click: () => api.close() } }),
      ),
    );
  }

  return api;
}
