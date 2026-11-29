// Terraforming brushes.

import { MAX_HEIGHT, SEA_LEVEL } from '../core/constants';
import { forEachInRadius, inBounds } from '../core/grid';
import { clamp } from '../core/util';
import { def, effect, falloff, HeightEdit, ok, pulse, type Env, type Impl } from './shared';
import type { PowerUse } from '../core/api';

type Shape = (d: number, r: number) => number;
const peaky: Shape = (d, r) => Math.pow(falloff(d, r), 1.6);

/** Add fractional `amount` to a tile's accumulator and apply whole levels within [lo, hi]. */
function accumulate(env: Env, edit: HeightEdit, i: number, amount: number, lo: number, hi: number): void {
  const acc = (env.stroke.acc.get(i) ?? 0) + amount;
  const whole = Math.trunc(acc);
  env.stroke.acc.set(i, acc - whole);
  if (!whole) return;
  const h = env.world.height[i];
  edit.set(i, clamp(h + whole, Math.min(lo, h), Math.max(hi, h)));
}

function finish(env: Env, edit: HeightEdit, use: PowerUse): void {
  if (edit.commit() && pulse(env, 8)) effect(env, 'terraform', use.x, use.y, use.radius);
}

function shift(rate: number, lo: number, hi: number, shape: Shape = falloff, firstBoost = 1.8) {
  return (env: Env, use: PowerUse) => {
    const edit = new HeightEdit(env);
    const boost = use.first ? firstBoost : 1;
    forEachInRadius(env.world, use.x, use.y, use.radius, (_x, _y, i, d) => {
      accumulate(env, edit, i, rate * shape(d, use.radius) * boost, lo, hi);
    });
    finish(env, edit, use);
    return ok();
  };
}

const raise = shift(1.2, 0, MAX_HEIGHT);
const lower = shift(-1.2, 0, MAX_HEIGHT);
const mountain = shift(3.6, 0, MAX_HEIGHT, peaky, 1.6);
const dig = shift(-6, SEA_LEVEL - 12, MAX_HEIGHT);

function flatten(env: Env, use: PowerUse) {
  const { world, stroke } = env;
  if (use.first || stroke.targetHeight < 0) {
    stroke.targetHeight = inBounds(world, use.x, use.y) ? world.height[use.y * world.width + use.x] : SEA_LEVEL + 3;
  }
  const target = stroke.targetHeight;
  const edit = new HeightEdit(env);
  const boost = use.first ? 1.6 : 1;
  forEachInRadius(world, use.x, use.y, use.radius, (_x, _y, i, d) => {
    const diff = target - world.height[i];
    if (!diff) return;
    const acc = (stroke.acc.get(i) ?? 0) + diff * falloff(d, use.radius) * 0.5 * boost;
    const whole = Math.trunc(acc);
    stroke.acc.set(i, acc - whole);
    if (!whole) return;
    const nh = world.height[i] + whole;
    edit.set(i, diff > 0 ? Math.min(nh, target) : Math.max(nh, target));
  });
  finish(env, edit, use);
  return ok();
}

function smooth(env: Env, use: PowerUse) {
  const { world } = env;
  const W = world.width;
  const H = world.height_;
  const edit = new HeightEdit(env);
  const plan: { i: number; amount: number }[] = [];
  forEachInRadius(world, use.x, use.y, use.radius, (x, y, i, d) => {
    let sum = 0;
    let n = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        sum += world.height[ny * W + nx];
        n++;
      }
    }
    if (!n) return;
    const diff = sum / n - world.height[i];
    plan.push({ i, amount: diff * falloff(d, use.radius) * (use.first ? 1.2 : 0.7) });
  });
  for (const p of plan) {
    const acc = (env.stroke.acc.get(p.i) ?? 0) + p.amount;
    const whole = Math.trunc(acc);
    env.stroke.acc.set(p.i, acc - whole);
    if (whole) edit.set(p.i, world.height[p.i] + whole);
  }
  finish(env, edit, use);
  return ok();
}

export const terrainPowers: Impl[] = [
  { def: def('raise_land', 'Raise Land', 'terrain', '⛰️', 'Lift the ground; hold and drag to build hills and new islands.', 1, 'brush', 3, 1, 10), run: raise },
  { def: def('lower_land', 'Lower Land', 'terrain', '🕳️', 'Sink the ground into valleys, lakes and bays.', 1, 'brush', 3, 1, 10), run: lower },
  { def: def('flatten', 'Flatten', 'terrain', '🟫', 'Level the area to the height where you first clicked.', 1, 'brush', 3, 1, 10), run: flatten },
  { def: def('smooth', 'Smooth', 'terrain', '🧈', 'Soften sharp cliffs and bumps into gentle slopes.', 1, 'brush', 3, 1, 10), run: smooth },
  { def: def('raise_mountain', 'Raise Mountain', 'terrain', '🏔️', 'Thrust up a steep, peaky mountain.', 3, 'brush', 3, 2, 8), run: mountain },
  { def: def('dig_sea', 'Dig Sea', 'terrain', '🌊', 'Gouge the land down below sea level and let the ocean in.', 2, 'brush', 3, 1, 8), run: dig },
];
