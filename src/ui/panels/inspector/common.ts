// Shared types for inspector views.

import type { EntityRef } from '../../../core/types';
import { yearOf } from '../../../core/util';
import { h } from '../../dom';
import { Env } from '../core';
import { lastMention, link } from '../links';
import { sec } from '../widgets';

export interface View {
  art?: Node | null;
  title: string;
  subtitle?: Node | string | null;
  headExtra?: Node[];
  tabs?: { id: string; label: string }[];
  /** Body content for the active tab. */
  body: (HTMLElement | null)[];
  tomb?: boolean;
}

export type Builder = (env: Env, id: number, tab: string) => View;

/** A tombstone view: the entity no longer exists. */
export function tomb(env: Env, ref: EntityRef, noun: string, verb = 'is gone'): View {
  const last = lastMention(env, ref);
  return {
    title: `${noun} ${verb}`,
    subtitle: last ? `Last mentioned in Year ${yearOf(last.tick)}` : 'No record remains',
    tomb: true,
    body: [
      sec(null, () => [
        h('div', { class: 'wp-tomb' }, h('div', { class: 'wp-tomb-ico', text: '✝' }), h('div', { text: `This ${noun.toLowerCase()} no longer exists in the world.` })),
        last ? h('div', { class: 'ws-dim wp-tomb-last' }, `Year ${yearOf(last.tick)}: ${last.text}`) : null,
      ]),
    ],
  };
}

export const refLink = (env: Env, type: EntityRef['type'], id: number | null | undefined, empty = 'none'): HTMLElement =>
  id === null || id === undefined || id < 0 ? h('span', { class: 'ws-dim', text: empty }) : link(env, { type, id });
