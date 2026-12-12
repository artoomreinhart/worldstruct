import type { RendererApi, ViewAction } from '../../core/api';
import { h } from '../dom';
import type { Hud } from './env';
import { icon, type IconName } from './icons';

export function createNavigation(hud: Hud) {
  const { renderer, shell } = hud;
  const group = h('div', { class: 'ws-navigation ws-panel', attrs: { role: 'group', 'aria-label': 'Camera controls' } });
  const button = (action: ViewAction, name: IconName, text: string, key: string) => {
    const b = h('button', {
      class: 'ws-btn ws-action ws-view-' + action, attrs: { 'aria-label': text }, on: { click: () => move(action) },
    }, icon(name));
    shell.tooltip(b, text + '  (' + key + ')');
    group.append(b);
  };
  button('left', 'rotate', 'Rotate left', 'Q');
  button('home', 'compass', 'Return to opening view', 'Home');
  button('right', 'rotate', 'Rotate right', 'E');
  group.append(h('span', { class: 'ws-tool-sep' }));
  button('out', 'minus', 'Zoom out', '−');
  button('in', 'plus', 'Zoom in', '+');
  hud.root.append(group);

  let hidden = false;
  function move(action: ViewAction): void {
    if (action === 'home') hud.battles.stop();
    renderer.navigate(action);
  }
  function toggleHud(): void {
    hidden = !hidden;
    if (hidden) {
      hud.tools.arm(null);
      renderer.setCursor(null);
      (document.activeElement as HTMLElement | null)?.blur();
    }
    const current = shell.selection();
    renderer.setSelection(!hidden && current?.type === 'entity' ? current.ref : null);
    hud.root.hidden = hidden;
    hud.presentation.labels(!hidden);
  }

  function shortcut(e: KeyboardEvent): boolean {
    if (e.code === 'KeyH' || (hidden && e.code === 'Escape')) {
      if (!e.repeat) toggleHud();
      return true;
    }
    if (hidden) return true;
    if (e.repeat && !['Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract'].includes(e.code)) return false;
    switch (e.code) {
      case 'Slash': hud.menus.open('find'); break;
      case 'Home': move('home'); break;
      case 'Equal': case 'NumpadAdd': move('in'); break;
      case 'Minus': case 'NumpadSubtract': move('out'); break;
      case 'KeyF': {
        const s = shell.selection();
        if (s?.type === 'entity') shell.focus(s.ref);
        else if (s) renderer.focus(s.x, s.y);
        else shell.toast('Select a tile or a settlement to focus it.', 'info');
        break;
      }
      default: return false;
    }
    return true;
  }
  return { shortcut };
}

/** Collect bounds after layout and only on a size / visibility change. The renderer
 * can reuse them while panning or ticking without reading the DOM every frame. */
export function excludePanels(hud: Hud): void {
  const panels = hud.root.querySelectorAll<HTMLElement>(
    '.ws-tb-clock,.ws-tb-stats,.ws-tb-actions,.ws-minimap,.ws-chronicle,.ws-tool-panel,' +
    '.ws-navigation,.ws-inspector,.ws-guide,.ws-battles,.ws-watch,.ws-picker',
  );
  hud.onDispose(observePanels(hud.renderer, hud.root, panels));
}

export function observePanels(renderer: RendererApi, root: HTMLElement, panels: Iterable<HTMLElement>): () => void {
  const observer = new ResizeObserver(() => {
    const { left, top } = root.getBoundingClientRect();
    const bounds = [];
    for (const panel of panels) {
      if (!panel.isConnected) continue;
      const b = panel.getBoundingClientRect();
      if (b.width && b.height) bounds.push({
        left: b.left - left - 5, right: b.right - left + 5,
        top: b.top - top - 5, bottom: b.bottom - top + 7,
      });
    }
    renderer.setLabelObstacles(bounds);
  });
  observer.observe(root);
  for (const panel of panels) observer.observe(panel);
  return () => observer.disconnect();
}

/** Use the same keyboard containment for the ledger and the menu stack. */
export function trapTab(hud: Hud, event: KeyboardEvent): void {
  const dialog = hud.root.querySelector<HTMLElement>(hud.menus.isOpen() ? '.ws-modal' : '.ws-ledger');
  if (!dialog) return;
  const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
    'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]',
  )).filter(el => el.getClientRects().length);
  if (!controls.length) return;
  const index = controls.indexOf(document.activeElement as HTMLElement);
  if (index < 0 || (event.shiftKey ? index === 0 : index === controls.length - 1)) {
    event.preventDefault();
    controls[event.shiftKey ? controls.length - 1 : 0].focus();
  }
}
