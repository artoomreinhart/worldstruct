import type { ArchStyle } from '../../core/types';
import type { Kit } from './kit';
import { timber } from './styles/timber';
import { stone } from './styles/stone';
import { adobe } from './styles/adobe';
import { marble } from './styles/marble';
import { pagoda } from './styles/pagoda';
import { yurt } from './styles/yurt';
import { jungle } from './styles/jungle';
import { nordic } from './styles/nordic';

export const KITS: Partial<Record<ArchStyle, Kit>> = { timber, stone, adobe, marble, pagoda, yurt, jungle, nordic };
export function kitFor(style: ArchStyle | undefined): Kit {
  return (style && KITS[style]) || timber;
}
