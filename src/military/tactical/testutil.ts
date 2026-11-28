// Helpers for tactical tests (not production code).

import type { Regiment } from '../../core/types';
import { newBattleExt } from './lifecycle';
import { rext, type BattleExt } from './types';

/** A bare BattleExt with a default regiment extension at id 0 (be.regs[0]). */
export function newBattleExtForTest(): BattleExt {
  const be = newBattleExt();
  rext(be, { id: 0, men: 100, frontage: 1.2, x: 0, y: 0 } as Regiment);
  return be;
}
