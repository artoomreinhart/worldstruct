import type { Battle, Regiment } from '../../core/types';
import { regimentKindName, STATE_LABEL } from '../battleinfo';
import { h } from '../dom';
import { icon } from './icons';

/** The watch bar and sandbox describe the same interpolated regiment as the field. */
export function regimentFocus(stop: () => void) {
  const name = h('strong');
  const activity = h('span');
  const detail = h('small');
  const node = h('div', { class: 'ws-unit-focus ws-panel', attrs: { hidden: '' } },
    h('div', null, name, activity, detail),
    h('button', { class: 'ws-btn ws-action', title: 'Show the whole battle',
      attrs: { 'aria-label': 'Stop following regiment' }, on: { click: stop } }, icon('close', 14)),
  );

  function show(b: Battle, r: Regiment, side: string, color: string): void {
    node.hidden = false;
    node.style.setProperty('--unit', color);
    const opponent = r.targetId === null ? undefined : b.regiments.find(o => o.id === r.targetId && o.state !== 'gone');
    name.textContent = side + ' · ' + regimentKindName(r);
    const engaged = r.state === 'melee' || r.state === 'shooting' || r.state === 'charging' || r.state === 'pursuing';
    activity.textContent = STATE_LABEL[r.state] + (opponent && engaged ? ' vs ' + regimentKindName(opponent) : '');
    detail.textContent = r.men + ' / ' + r.startMen + '  ·  ' + Math.round(r.morale) + '% morale  ·  ' + Math.round(r.fatigue) + '% fatigue';
    node.title = r.name + (opponent ? ' · ' + opponent.name : '');
  }
  return { node, show, hide: () => { node.hidden = true; } };
}
