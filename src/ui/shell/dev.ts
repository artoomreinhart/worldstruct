// Dev aids: on-screen error overlay and URL-param driven states for screenshots.
//   ?ui=menu|newworld|earth|save|load|help|welcome|ledger   &tab=<ledger tab>
//   ?power=<power id>   ?select=settlement|realm|army|unit|character|tile   ?toast=1   ?nowelcome=1

import type { Hud } from './env';

export function installErrorOverlay(root: HTMLElement, hud: Pick<Hud, 'listen' | 'onDispose'>): void {
  let box: HTMLElement | null = null;
  const lines: string[] = [];
  const add = (msg: string): void => {
    if (lines.length > 6 || lines.includes(msg)) return;
    lines.push(msg);
    if (!box) {
      box = document.createElement('div');
      box.className = 'ws-error-overlay';
      box.addEventListener('click', () => {
        box?.remove();
        box = null;
        lines.length = 0;
      });
      root.appendChild(box);
    }
    box.textContent = 'UI/runtime error (click to dismiss)\n' + lines.join('\n---\n');
  };
  hud.listen(window, 'error', (e: ErrorEvent) => add(`${e.message}\n${e.filename ?? ''}:${e.lineno ?? ''}\n${e.error?.stack ?? ''}`.slice(0, 600)));
  hud.listen(window, 'unhandledrejection', (e: PromiseRejectionEvent) => add(`Unhandled rejection: ${(e.reason as Error)?.stack ?? e.reason}`.slice(0, 600)));
  hud.onDispose(() => box?.remove());
}

let applied = false;

export function applyDevParams(hud: Hud, openLedgerTab: (tab?: string) => void): boolean {
  if (applied) return false;
  applied = true;
  const q = new URLSearchParams(location.search);
  let any = false;
  const { world, ctx, shell } = hud;

  const power = q.get('power');
  if (power) {
    hud.tools.arm(power);
    any = true;
  }
  const sel = q.get('select');
  if (sel) {
    any = true;
    if (sel === 'settlement') {
      let best = null as null | { id: number; x: number; y: number; pop: number };
      for (const s of world.settlements.values()) if (!best || s.pop > best.pop) best = s;
      if (best) {
        hud.renderer.focus(best.x, best.y, true);
        shell.select({ type: 'entity', ref: { type: 'settlement', id: best.id } });
      }
    } else if (sel === 'realm') {
      const r = [...world.realms.values()].find((x) => x.destroyedTick === null && x.settlementIds.length);
      if (r) shell.select({ type: 'entity', ref: { type: 'realm', id: r.id } }, { focus: true });
    } else if (sel === 'army') {
      const a = world.armies.values().next().value;
      if (a) shell.select({ type: 'entity', ref: { type: 'army', id: a.id } }, { focus: true });
    } else if (sel === 'unit') {
      const u = world.units.values().next().value;
      if (u) shell.select({ type: 'entity', ref: { type: 'unit', id: u.id } }, { focus: true });
    } else if (sel === 'character') {
      const c = [...world.characters.values()].find((x) => x.deathTick === null && x.rulerOf !== null);
      if (c) shell.select({ type: 'entity', ref: { type: 'character', id: c.id } }, { focus: true });
    } else if (sel === 'tile') {
      shell.select({ type: 'tile', x: Math.floor(world.width / 2), y: Math.floor(world.height_ / 2) }, { focus: true });
    }
  }
  if (q.get('toast')) {
    any = true;
    shell.toast('A plague sweeps through the realm of Avaria.', 'bad');
    shell.toast('Your miracle was witnessed by thousands.', 'divine');
    shell.toast('The map has been saved.', 'good');
    ctx.chronicle({ category: 'war', importance: 3, text: 'The Kingdom of Avaria declares war on the Zulhai Tribe.' });
    ctx.chronicle({ category: 'religion', importance: 3, text: 'A prophet rises among the Solari and founds a new faith.' });
  }
  const ui = q.get('ui');
  if (ui) {
    any = true;
    const kind = ui === 'menu' ? 'main' : ui;
    if (ui === 'ledger') openLedgerTab(q.get('tab') ?? undefined);
    else if (['main', 'newworld', 'earth', 'save', 'load', 'help', 'welcome', 'find', 'settings'].includes(kind)) hud.menus.open(kind as any);
  }
  if (q.get('savetest') === 'fake' || q.get('savetest') === 'fakesave') {
    any = true;
    const now = Date.now();
    hud.app.listSaves = async () => [
      { slot: 'autosave', name: world.name, year: 120, savedAt: now - 60000 },
      { slot: 'Before the flood', name: world.name, year: 98, savedAt: now - 86400000 },
      { slot: 'Dynasty of Avaria experiment', name: 'Old World', year: 342, savedAt: now - 5 * 86400000 },
    ];
    hud.menus.open(q.get('savetest') === 'fake' ? 'load' : 'save');
  } else if (q.get('savetest')) {
    any = true;
    void hud.app.save('Dev Test Save').then(() => hud.app.save('autosave')).then(() => hud.menus.open(q.get('savetest') === 'save' ? 'save' : 'load'));
  }
  if (q.get('mode')) hud.renderer.setMapMode(q.get('mode') as any);
  if (q.get('welcome')) hud.menus.open('welcome');
  return any;
}
