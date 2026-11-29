// The "Real Earth" menu: play on the whole planet, visit any real place at house scale, and find places
// on the world map.

import { ERA_NAMES } from '../../core/constants';
import { BUILTIN_MAPS } from '../../core/maps';
import { formatLatLon, latLonToTile, tileToLatLon } from '../../core/terrain';
import { h } from '../dom';
import type { Hud } from './env';

export interface EarthMenuCtl {
  close(): void;
  /** Put the game speed back before a new world replaces this one. */
  restoreSpeed(): void;
  toast(text: string, tone?: 'good' | 'bad' | 'info'): void;
}

/** Gazetteer rows: [name, country, lat, lon, population], largest first. */
type GazRow = [string, string, number, number, number];
let gazetteer: Promise<GazRow[]> | null = null;
function loadGazetteer(): Promise<GazRow[]> {
  gazetteer ??= fetch(new URL('maps/earth-places.json', document.baseURI))
    .then((r) => (r.ok ? (r.json() as Promise<GazRow[]>) : Promise.reject(new Error(String(r.status)))))
    .catch((err) => {
      gazetteer = null;
      throw err;
    });
  return gazetteer;
}

const plain = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** "Paris, Île-de-France, Metropolitan France, France" -> "Paris, Île-de-France" */
const shortName = (s: string): string => s.split(',').slice(0, 2).map((p) => p.trim()).join(', ').slice(0, 32);

export function buildEarthMenu(body: HTMLElement, hud: Hud, ctl: EarthMenuCtl): void {
  const { app, world, renderer, shell } = hud;
  const heading = (text: string, sub: string): HTMLElement =>
    h('div', { class: 'ws-earth-head' }, h('div', { class: 'ws-earth-title', text }), h('div', { class: 'ws-dim ws-earth-sub', text: sub }));
  const row = (label: string, ...ctrl: Array<Node | null>): HTMLElement =>
    h('div', { class: 'ws-form-row' }, h('span', { class: 'ws-label', text: label }), h('div', { class: 'ws-form-ctrl' }, ctrl));
  let busy = false;

  // ------------------------------------------------------------------ the whole planet
  const eraIn = h('select', { class: 'ws-input' }, ...ERA_NAMES.map((name, i) => h('option', { text: name, attrs: { value: String(i) } })));
  const sandboxIn = h('input', { attrs: { type: 'checkbox' } });
  const planetRows = BUILTIN_MAPS.map((map) => {
    const play = h('button', { class: 'ws-btn is-primary', text: 'Play' });
    play.addEventListener('click', () => {
      if (busy) return;
      busy = true;
      play.textContent = 'Loading…';
      hud.tools.arm(null);
      ctl.restoreSpeed();
      app.newGameOnMap(map.id, { startEra: Number(eraIn.value) || 0, sandbox: sandboxIn.checked }).catch((err) => {
        console.error('[earth] map failed', err);
        busy = false;
        play.textContent = 'Play';
        app.setSpeed(0);
        ctl.toast('Could not load that map.', 'bad');
      });
    });
    return h(
      'div',
      { class: 'ws-save-row' },
      h(
        'div',
        { class: 'ws-save-info' },
        h('div', { class: 'ws-save-title', text: `${map.name} · ${map.width}×${map.height}` }),
        h('div', { class: 'ws-dim ws-earth-blurb', text: map.blurb }),
      ),
      play,
    );
  });

  // ------------------------------------------------------------------ a real place
  const st = {
    lat: NaN,
    lon: NaN,
    label: '',
    mpt: 1,
    size: 512,
    tribes: 0,
  };
  const picked = h('div', { class: 'ws-earth-picked ws-dim', text: 'No place chosen yet.' });
  const results = h('div', { class: 'ws-earth-results' });
  const go = h('button', { class: 'ws-btn ws-menu-item is-primary', text: 'Go there' }) as HTMLButtonElement;
  go.disabled = true;
  const choose = (lat: number, lon: number, label: string): void => {
    st.lat = lat;
    st.lon = lon;
    st.label = label;
    picked.textContent = `${label ? label + ' · ' : ''}${formatLatLon({ lat, lon }, 4)}`;
    picked.classList.remove('ws-dim');
    go.disabled = false;
  };

  const searchIn = h('input', { class: 'ws-input', attrs: { type: 'text', maxlength: '120', placeholder: 'Address, town, or "48.853, 2.35"' } });
  const searchBtn = h('button', { class: 'ws-btn', text: 'Search' });
  const runSearch = async (): Promise<void> => {
    const q = searchIn.value.trim();
    if (!q) return;
    results.replaceChildren(h('div', { class: 'ws-dim', text: 'Searching…' }));
    try {
      const hits = await app.searchPlaces(q);
      if (!hits.length) {
        results.replaceChildren(h('div', { class: 'ws-dim', text: 'Nothing found. Try a town name, or latitude and longitude.' }));
        return;
      }
      results.replaceChildren(
        ...hits.map((hit) =>
          h('button', {
            class: 'ws-btn ws-earth-hit',
            text: hit.name,
            on: {
              click: () => {
                choose(hit.lat, hit.lon, shortName(hit.name));
                results.replaceChildren();
              },
            },
          }),
        ),
      );
      if (hits.length === 1) {
        choose(hits[0].lat, hits[0].lon, shortName(hits[0].name));
        results.replaceChildren();
      }
    } catch (err) {
      console.error('[earth] search failed', err);
      results.replaceChildren(h('div', { class: 'ws-bad', text: 'The place search is unavailable. You can still type latitude, longitude.' }));
    }
  };
  searchBtn.addEventListener('click', () => void runSearch());
  searchIn.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') void runSearch();
  });

  // on a real-Earth map the spot under the camera is one click away
  let hereBtn: HTMLElement | null = null;
  if (world.geo) {
    hereBtn = h('button', { class: 'ws-btn', text: 'Here' });
    shell.tooltip(hereBtn, 'Use the spot in the middle of the current view');
    hereBtn.addEventListener('click', () => {
      const cam = renderer.getCamera();
      const p = tileToLatLon(world, cam.x, cam.y);
      if (p) choose(p.lat, p.lon, '');
    });
  }

  const seg = <T extends number>(opts: Array<[T, string, string]>, get: () => T, set: (v: T) => void): HTMLElement => {
    const wrap = h('div', { class: 'ws-seg' });
    const btns: Array<[T, HTMLElement, HTMLElement]> = [];
    const sync = (): void => btns.forEach(([v, b]) => b.classList.toggle('is-active', v === get()));
    for (const [v, label, sub] of opts) {
      const small = h('small', { class: 'ws-seg-sub', text: sub });
      const b = h('button', { class: 'ws-btn ws-seg-btn' }, h('span', { text: label }), small);
      b.addEventListener('click', () => {
        set(v);
        sync();
        relabel();
      });
      btns.push([v, b, small]);
      wrap.appendChild(b);
    }
    sync();
    (wrap as any)._subs = btns;
    return wrap;
  };
  // What can build the place decides the scales on offer: Arnis (when this machine can run it) builds
  // block for block at 1 m; the built-in builder works from map tiles at 4 m and up.
  const scaleRow = h('div', { class: 'ws-form-ctrl' }, h('span', { class: 'ws-dim', text: '…' }));
  const engineNote = h('div', { class: 'ws-dim ws-earth-note' });
  void app.placeEngine().then((engine) => {
    const arnis = engine === 'arnis';
    st.mpt = arnis ? 1 : 8;
    const opts: Array<[number, string, string]> = arnis
      ? [
          [1, '1 m', 'block for block'],
          [2, '2 m', 'twice as far'],
          [8, '8 m', 'quick sketch'],
        ]
      : [
          [4, '4 m', 'street level'],
          [8, '8 m', 'a house per tile'],
          [16, '16 m', 'whole town'],
        ];
    scaleRow.replaceChildren(seg<number>(opts, () => st.mpt, (v) => (st.mpt = v)));
    engineNote.textContent = arnis
      ? 'At 1 m and 2 m the place is built by Arnis, the Minecraft world generator, running on this computer: every building, tree, road marking and landmark, block for block.'
      : 'Block-for-block places need the game to be started with "npm run dev" (it runs Arnis on this computer). Here the quick built-in builder is used.';
    relabel();
  });
  const sizeSeg = seg<number>(
    [
      [256, 'Small', ''],
      [512, 'Medium', ''],
      [768, 'Large', ''],
      [1024, 'Huge', ''],
    ],
    () => st.size,
    (v) => (st.size = v),
  );
  function relabel(): void {
    for (const [v, , small] of (sizeSeg as any)._subs as Array<[number, HTMLElement, HTMLElement]>) {
      small.textContent = `${((v * st.mpt) / 1000).toFixed(1)} km`;
    }
  }
  relabel();

  const tribesIn = h('input', { class: 'ws-input ws-input-num', attrs: { type: 'number', min: '0', max: '40', step: '1', value: '0' } });
  tribesIn.addEventListener('input', () => (st.tribes = Math.max(0, Math.min(40, Math.floor(Number(tribesIn.value) || 0)))));

  go.addEventListener('click', () => {
    if (busy || !Number.isFinite(st.lat)) return;
    busy = true;
    go.disabled = true;
    hud.tools.arm(null);
    ctl.restoreSpeed();
    app
      .visitPlace(
        { lat: st.lat, lon: st.lon, metersPerTile: st.mpt, size: st.size, name: st.label || undefined, tribes: st.tribes, sandbox: sandboxIn.checked },
        (text) => (go.textContent = text),
      )
      .catch((err) => {
        console.error('[earth] place failed', err);
        busy = false;
        go.disabled = false;
        go.textContent = 'Go there';
        app.setSpeed(0);
        ctl.toast((err as Error)?.message || 'Could not build that place.', 'bad');
      });
  });

  // ------------------------------------------------------------------ open a world Arnis already made
  const folderIn = h('input', { attrs: { type: 'file', webkitdirectory: '', multiple: '' }, style: 'display:none' }) as HTMLInputElement;
  const importBtn = h('button', { class: 'ws-btn', text: 'Open an Arnis world folder…' });
  shell.tooltip(importBtn, 'Pick the folder of a Minecraft Java world generated with Arnis (the one holding metadata.json and region)');
  importBtn.addEventListener('click', () => folderIn.click());
  folderIn.addEventListener('change', () => {
    const files = [...(folderIn.files ?? [])];
    if (!files.length || busy) return;
    busy = true;
    hud.tools.arm(null);
    ctl.restoreSpeed();
    app.importArnisWorld(files, (text) => (importBtn.textContent = text)).catch((err) => {
      console.error('[earth] import failed', err);
      busy = false;
      importBtn.textContent = 'Open an Arnis world folder…';
      folderIn.value = '';
      app.setSpeed(0);
      ctl.toast((err as Error)?.message || 'Could not open that world.', 'bad');
    });
  });
  const importRow = h('div', { class: 'ws-earth-import' }, importBtn, folderIn);

  // ------------------------------------------------------------------ find a place on the world map
  let finder: HTMLElement | null = null;
  if (world.geo?.kind === 'miller') {
    const findIn = h('input', { class: 'ws-input', attrs: { type: 'text', maxlength: '60', placeholder: 'City name' } });
    const found = h('div', { class: 'ws-earth-results' });
    const run = async (): Promise<void> => {
      const q = plain(findIn.value.trim());
      if (q.length < 2) {
        found.replaceChildren();
        return;
      }
      try {
        const rows = await loadGazetteer();
        const hits = rows.filter((r) => plain(r[0]).startsWith(q)).slice(0, 6);
        if (!hits.length) hits.push(...rows.filter((r) => plain(r[0]).includes(q)).slice(0, 6));
        found.replaceChildren(
          ...(hits.length
            ? hits.map((r) =>
                h('button', {
                  class: 'ws-btn ws-earth-hit',
                  text: `${r[0]}${r[1] ? ', ' + r[1] : ''}`,
                  on: {
                    click: () => {
                      const at = latLonToTile(world, r[2], r[3]);
                      if (!at) return;
                      const x = Math.max(0, Math.min(world.width - 1, Math.floor(at.x)));
                      const y = Math.max(0, Math.min(world.height_ - 1, Math.floor(at.y)));
                      ctl.close();
                      renderer.setCamera({ zoom: Math.max(renderer.getCamera().zoom, 4) });
                      renderer.focus(x, y);
                      renderer.setCursor({ x, y }, 1.5, 0xffd75e);
                      ctl.toast(`${r[0]}: tile ${x}, ${y}.`, 'info');
                    },
                  },
                }),
              )
            : [h('div', { class: 'ws-dim', text: 'No city by that name.' })]),
        );
      } catch {
        found.replaceChildren(h('div', { class: 'ws-bad', text: 'The place list could not be read.' }));
      }
    };
    findIn.addEventListener('input', () => void run());
    findIn.addEventListener('keydown', (e) => e.stopPropagation());
    finder = h('div', null, heading('Find on this map', 'Jump to any of 7,000 cities.'), row('City', findIn), found);
  }

  body.append(
    h(
      'div',
      { class: 'ws-earth' },
      finder,
      heading('The whole planet', 'Real coastlines, mountains, climates, rivers and lakes. History starts from scratch.'),
      ...planetRows,
      h('div', { class: 'ws-form' }, row('Starting age', eraIn), row('Sandbox', h('label', { class: 'ws-check' }, sandboxIn, h('span', { text: 'Unlimited divine power' })))),
      heading('A real place, at true scale', 'Any spot on Earth, built block for block from OpenStreetMap, real elevation and 3D landmark models. Find your own house.'),
      h(
        'div',
        { class: 'ws-form' },
        row('Find', searchIn, searchBtn, hereBtn),
        results,
        row('Place', picked),
        h('div', { class: 'ws-form-row' }, h('span', { class: 'ws-label', text: 'Scale' }), scaleRow),
        row('Area', sizeSeg),
        row('Peoples', tribesIn, h('span', { class: 'ws-dim ws-form-note', text: '0 leaves the town empty for you to fill; more start as Information Age realms.' })),
      ),
      go,
      engineNote,
      importRow,
      h('div', {
        class: 'ws-dim ws-earth-note',
        text: 'Searching sends what you type to OpenStreetMap (Nominatim). Going there downloads map and elevation data for the area (Arnis, OpenFreeMap, AWS Open Data). Map data © OpenStreetMap contributors; block worlds are generated by Arnis (github.com/louis-e/arnis).',
      }),
    ),
  );
}
