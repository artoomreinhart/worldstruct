// Generic sortable table used by the ledger tabs.

import { h } from '../../dom';

export interface Col<T> {
  key: string;
  label: string;
  /** Sort value. */
  get: (row: T) => number | string;
  render?: (row: T) => Node | string;
  cls?: string;
  /** Sort descending first (numbers). */
  desc?: boolean;
  tip?: string;
}

export interface SortState {
  key: string;
  dir: 1 | -1;
}

export function sortRows<T>(rows: T[], cols: Col<T>[], st: SortState): T[] {
  const col = cols.find((c) => c.key === st.key) ?? cols[0];
  return [...rows].sort((a, b) => {
    const x = col.get(a);
    const y = col.get(b);
    const r = typeof x === 'string' || typeof y === 'string' ? String(x).localeCompare(String(y)) : x - y;
    return r * st.dir;
  });
}

export function table<T>(
  cols: Col<T>[],
  rows: T[],
  st: SortState,
  onSort: (key: string) => void,
  onRow: (row: T) => void,
  opts: { rowClass?: (row: T) => string; presorted?: boolean } = {},
): HTMLElement {
  const head = h('tr');
  for (const c of cols) {
    const th = h('th', { class: c.cls ?? '', text: c.label + (st.key === c.key ? (st.dir < 0 ? ' ▼' : ' ▲') : ''), on: { click: () => onSort(c.key) } });
    if (c.tip) th.title = c.tip;
    head.appendChild(th);
  }
  const body = h('tbody');
  const list = opts.presorted ? rows : sortRows(rows, cols, st);
  for (const r of list) {
    const tr = h('tr', { class: opts.rowClass?.(r) ?? '', on: { click: () => onRow(r) } });
    for (const c of cols) {
      const v = c.render ? c.render(r) : String(c.get(r));
      tr.appendChild(h('td', { class: c.cls ?? '' }, v));
    }
    body.appendChild(tr);
  }
  return h('table', { class: 'ws-table wp-ltable' }, h('thead', {}, head), body);
}

export function nextSort(st: SortState, key: string, cols: { key: string; desc?: boolean }[]): SortState {
  if (st.key === key) return { key, dir: (st.dir * -1) as 1 | -1 };
  const c = cols.find((x) => x.key === key);
  return { key, dir: c?.desc ? -1 : 1 };
}
