import type { BattleReviewDay } from '../../core/api';
import { h } from '../dom';
import { icon } from './icons';

const total = (d: BattleReviewDay): number => d.losses[0] + d.losses[1];
const fmt = (n: number) => n.toLocaleString('en-US');

/** Each column starts playback on the corresponding day, including quiet days.
 * Short screens get a native picker with exactly the same actions. */
export function battleReview(
  days: BattleReviewDay[], names: [string, string], colors: [string, string], play: (position: number) => void,
): HTMLElement | '' {
  if (!days.length) return '';
  const peak = days.reduce((a, b) => total(b) > total(a) ? b : a);
  if (!total(peak)) return '';
  let active = peak;
  const caption = h('span');
  const jump = h('button', { class: 'ws-loss-day', on: { click: () => play(active.position) } }, icon('play', 11), caption);
  const counts = colors.map((color, i) => h('span', { style: { color }, title: names[i] }));
  const bars = h('span', { class: 'ws-loss-bars' });
  const select = h('select', { class: 'ws-input ws-loss-select', attrs: { 'aria-label': 'Replay a day' } },
    h('option', { text: 'Replay a day…', attrs: { disabled: '', value: '' } }));
  select.selectedIndex = 0;
  select.addEventListener('change', () => { if (select.value !== '') play(Number(select.value)); });
  function show(d: BattleReviewDay) {
    active = d;
    caption.textContent = 'Day ' + d.day;
    jump.setAttribute('aria-label', 'Play selected day ' + d.day);
    counts.forEach((span, i) => { span.textContent = fmt(d.losses[i]); });
    const selected = bars.children[days.indexOf(d)];
    for (const col of bars.children) col.classList.toggle('is-selected', col === selected);
  }
  for (const d of days) {
    const loss = d.losses.map((n, i) => names[i] + ' lost ' + fmt(n)).join(', ');
    const title = 'Replay day ' + d.day + ' · ' + loss;
    const bar = h('button', {
      class: 'ws-loss-bar', title, attrs: { 'aria-label': title },
      on: { pointerenter: () => show(d), focus: () => show(d), click: () => play(d.position) },
    }, d.losses.map((n, i) => h('i', {
      style: { backgroundColor: colors[i], height: (n / total(peak) * 100) + '%', minHeight: n ? '2px' : '0' },
    })));
    bars.appendChild(bar);
    select.appendChild(h('option', { text: 'Day ' + d.day + ' · ' + loss, attrs: { value: String(d.position) } }));
  }
  show(peak);
  return h('section', { class: 'ws-loss-review', attrs: { 'aria-label': 'Recorded losses by day' } },
    h('span', { class: 'ws-loss-label' }, 'Daily losses', counts, jump),
    bars, select);
}
