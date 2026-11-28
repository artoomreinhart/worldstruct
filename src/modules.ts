// Simulation modules in install (and therefore system execution) order.

import type { ModuleInstall } from './core/api';
import { install as worldgen } from './worldgen';
import { install as society } from './society';
import { install as culture } from './culture';
import { install as religion } from './religion';
import { install as characters } from './characters';
import { install as politics } from './politics';
import { install as military } from './military';
import { install as powers } from './powers';

export const SIM_MODULES: ModuleInstall[] = [
  worldgen,
  society,
  culture,
  religion,
  characters,
  politics,
  military,
  powers,
];
