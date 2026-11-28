// Information panels: inspector (right dock), chronicle (bottom-left), ledger (modal window).

import type { PanelSlots, PanelsHandle, UiShell } from '../contract';
import './panels.css';
import { ChroniclePanel } from './chronicle';
import { Env } from './core';
import { Inspector } from './inspector';
import { Ledger } from './ledger';

export function mountPanels(shell: UiShell, slots: PanelSlots): PanelsHandle {
  const env = new Env(shell);
  slots.inspector.classList.add('wp-slot');
  slots.chronicle.classList.add('wp-slot');
  slots.ledger.classList.add('wp-slot');
  const inspector = new Inspector(env, slots.inspector);
  const chronicle = new ChroniclePanel(env, slots.chronicle);
  const ledger = new Ledger(env, slots.ledger);

  let acc = 1;
  let lacc = 1;
  let disposed = false;

  return {
    update(dt: number): void {
      if (disposed) return;
      ledger.tickSample();
      acc += dt;
      lacc += dt;
      if (acc >= 0.28) {
        acc = 0;
        try {
          inspector.refresh();
        } catch (err) {
          console.error('[panels] inspector refresh failed', err);
        }
        try {
          chronicle.flush();
        } catch (err) {
          console.error('[panels] chronicle flush failed', err);
        }
      }
      if (lacc >= 0.6) {
        lacc = 0;
        try {
          ledger.refresh();
        } catch (err) {
          console.error('[panels] ledger refresh failed', err);
        }
      }
    },
    showLedger(tab?: string): void {
      if (disposed) return;
      ledger.show(tab);
    },
    dispose(): void {
      disposed = true;
      inspector.dispose();
      chronicle.dispose();
      ledger.dispose();
      slots.inspector.classList.remove('wp-slot');
      slots.chronicle.classList.remove('wp-slot');
      slots.ledger.classList.remove('wp-slot');
    },
  };
}
