import type { Battle, World } from './types';

/** Uniforms, banners, field markers and maps must agree, even for two realms
 * with nearly identical dyes. Shift only the second colour in that case. */
export function battleColors(world: World, battle: Battle): [number, number] {
  const a = world.realms.get(battle.sides[0].realmId)?.color ?? 0xc8483a;
  const b = world.realms.get(battle.sides[1].realmId)?.color ?? 0x3a6ec8;
  const r = (a >> 16) & 255, g = (a >> 8) & 255, blue = a & 255;
  const dr = r - ((b >> 16) & 255), dg = g - ((b >> 8) & 255), db = blue - (b & 255);
  // Adjacent hues (e.g. purple and magenta) merge at soldier scale even
  // when they are easy to distinguish as large political map regions.
  const contrast = Math.abs(dr * 0.299 + dg * 0.587 + db * 0.114);
  if (contrast >= 65 || dr * dr + dg * dg + db * db >= 132 * 132) return [a, b];
  const light = r * 0.299 + g * 0.587 + blue * 0.114 > 115;
  const target = light ? 0x101828 : 0xffefd2;
  const shift = (n: number): number => Math.round(((b >> n) & 255) * 0.36 + ((target >> n) & 255) * 0.64);
  return [a, (shift(16) << 16) | (shift(8) << 8) | shift(0)];
}
