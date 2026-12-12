import type { ArchStyle } from '../../core/types';
import type { VoxelBuilder } from './builder';

export interface HallOpts {
  storeys?: number;
  /** Door on the +z face (default true). */
  door?: boolean;
  /** Ridge along x instead of default. */
  ridgeX?: boolean;
  /** Taller / grander roof. */
  grand?: boolean;
  /** Use a plain roof tint override. */
  noWindows?: boolean;
}

export interface Kit {
  style: ArchStyle;
  /** Main wall, trim, roof and dark colours (used by props that match the style). */
  wall: number;
  trim: number;
  roof: number;
  dark: number;
  wood: number;
  /** Walled building with style roof. (x0,z0) min corner, w x d footprint, h wall height. Returns top y. */
  hall(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, h: number, o?: HallOpts): number;
  /** Watch/corner tower centred on (cx,cz), half-width `half`. Returns top y. */
  tower(b: VoxelBuilder, cx: number, cz: number, half: number, y0: number, h: number, o?: { flag?: boolean }): number;
  /** Defensive ring (curtain wall or palisade) with a gap on the +z side. */
  ring(b: VoxelBuilder, x0: number, z0: number, w: number, d: number, h: number, gap?: number): void;
  /** Top ornament / spire; s = 1..3. Returns top y. */
  finial(b: VoxelBuilder, cx: number, cz: number, y: number, s: number): number;
  /** Temple of the given level (0..3), centred on the tile. */
  temple(b: VoxelBuilder, level: number): void;
}

export interface StructureArgs {
  style: ArchStyle;
  level: number;
  variant: number;
  /** Tech age; 0 for classic generators, 1..5 inside models/eras/. */
  age?: number;
  /** Pre-industrial era 0..5. Omitted for the traditional architecture-kit preview. */
  era?: number;
}
export type Gen = (b: VoxelBuilder, a: StructureArgs) => void;
