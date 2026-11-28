import type { GameEvents } from './types';

type Handler<K extends keyof GameEvents> = (payload: GameEvents[K]) => void;

/** Typed synchronous event bus. Handlers run in subscription order; errors are isolated per handler. */
export class EventBus {
  private handlers = new Map<keyof GameEvents, Handler<any>[]>();

  on<K extends keyof GameEvents>(type: K, handler: Handler<K>): () => void {
    let list = this.handlers.get(type);
    if (!list) this.handlers.set(type, (list = []));
    list.push(handler);
    return () => this.off(type, handler);
  }

  off<K extends keyof GameEvents>(type: K, handler: Handler<K>): void {
    const list = this.handlers.get(type);
    if (!list) return;
    const i = list.indexOf(handler);
    if (i >= 0) list.splice(i, 1);
  }

  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void {
    const list = this.handlers.get(type);
    if (!list) return;
    for (const h of list.slice()) {
      try {
        h(payload);
      } catch (err) {
        console.error(`[events] handler for '${String(type)}' threw`, err);
      }
    }
  }
}
