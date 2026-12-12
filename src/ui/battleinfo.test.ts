import { describe, expect, it } from 'vitest';
import type { Battle, Regiment } from '../core/types';
import { gradeBattle, sideLosses, sideMen, sideWithdrawn, snapOf } from './battleinfo';
import { BattleReport, battleOutcome } from './shell/battle-report';

const names: [string, string] = ['Dale', 'Hill'];
function engagement(): Battle {
  return {
    id: 7, name: 'Moor', warId: null, kind: 'field', settlementId: null, x: 14, y: 20, radius: 6,
    startTick: 12, endTick: null, step: 10, phase: 'clash', winner: null, volleys: [],
    sides: [
      { realmId: 1, armyIds: [1], leaderId: null, startMen: 41, losses: 5 },
      { realmId: 2, armyIds: [2], leaderId: null, startMen: 19, losses: 5 },
    ],
    regiments: [
      { id: 1, side: 0, state: 'melee', kind: 'infantry', men: 12, startMen: 14, morale: 62 },
      { id: 2, side: 0, state: 'melee', kind: 'infantry', men: 24, startMen: 27, morale: 60 },
      { id: 3, side: 1, state: 'melee', kind: 'infantry', men: 14, startMen: 19, morale: 37 },
    ] as Regiment[],
  };
}

describe('battle feedback', () => {
  it('emits one cue per presented change and stays quiet on a seek or redraw', () => {
    const heard: string[] = [];
    const b = engagement(), report = new BattleReport(cue => heard.push(cue));
    report.update(b, names);
    b.regiments[0].state = 'routing';
    b.regiments[1].state = 'routing';
    b.step++;
    report.update(b, names);
    report.update(b, names);
    expect(heard).toEqual(['retreat']);
    report.reset();
    b.phase = 'rout';
    report.update(b, names);
    expect(heard).toEqual(['retreat']);
    b.winner = 1;
    b.phase = 'over';
    b.step++;
    report.update(b, names);
    expect(heard).toEqual(['retreat', 'victory']);
  });

  it('separates survivors from losses even when every remaining unit withdrew', () => {
    const b = engagement();
    b.endTick = 16;
    b.winner = 0;
    b.phase = 'over';
    b.regiments[2].state = 'gone';
    expect(sideMen(b, 1)).toBe(0);
    expect(sideWithdrawn(b, 1)).toBe(14);
    expect(sideLosses(b, 1)).toBe(5);
    const snap = snapOf(b);
    expect(snap.losses).toEqual([5, 5]);
    expect(gradeBattle(0, [snap.losses[0] / 41, snap.losses[1] / 19])).toBe('Victory');
    expect(battleOutcome(b, names)).toContain('14 survivors');
  });

  it('describes individual breaks and rallies without assigning a retreat to the whole side', () => {
    const b = engagement(), report = new BattleReport();
    report.update(b, names);
    b.step++;
    b.regiments[0].state = 'routing';
    const line = report.update(b, names);
    expect(line.text).toContain('Infantry');
    expect(line.side).toBe(0);
    expect(report.update(b, names)).toBe(line);
    b.step++;
    b.phase = 'rout';
    expect(report.update(b, names).text).not.toContain('Dale is falling back');
    b.step += 10;
    b.phase = 'clash';
    b.regiments[0].state = 'advancing';
    expect(report.update(b, names).text).toContain('rallying');
  });
});
