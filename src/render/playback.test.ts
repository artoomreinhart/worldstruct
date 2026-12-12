import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BATTLE_STEPS_PER_DAY as STEPS, Biome, SEA_LEVEL } from '../core/constants';
import { battleColors } from '../core/battle-colors';
import type { Battle, BattleSide, Realm, Regiment, World } from '../core/types';
import { createEmptyWorld } from '../core/world';
import { Battlefield } from './battles';
import { createModelLibrary } from './models';
import { topY } from './terrain';
import { BattlePlayback } from './playback';
import { CameraRig } from './camera';
import { battleCamera } from './battle-camera';

function side(id: number): BattleSide {
  return { realmId: id, armyIds: [id + 2], leaderId: null, startMen: 100, losses: 0 };
}
function regiment(i: 0 | 1): Regiment {
  return {
    id: i + 5, kind: 'infantry', name: 'Line', armyId: i + 3, realmId: i + 1, side: i,
    men: 100, startMen: 100, morale: 70, fatigue: 10, x: i ? 19 : 10, y: 20,
    facing: i ? 0 : Math.PI - 0.1, frontage: 1, state: 'advancing', targetId: null,
    hasGeneral: false, kills: 0,
  };
}

function scene() {
  const b: Battle = {
    id: 7, name: 'Test field', warId: null, kind: 'field', settlementId: null, x: 14, y: 20, radius: 6,
    startTick: 0, endTick: null, step: 0, phase: 'clash', winner: null,
    sides: [side(1), side(2)], regiments: [regiment(0), regiment(1)], volleys: [],
  };
  const world = { tick: 0, battles: new Map([[b.id, b]]), realms: new Map() } as World;
  const playback = new BattlePlayback(world);
  function day(count = STEPS, finish = false): void {
    world.tick++;
    for (let i = 0; i < count; i++) {
      b.step++;
      const r = b.regiments[0];
      r.x += 0.1;
      r.facing = -Math.PI + 0.1;
      r.men--;
      r.morale -= 2;
      b.sides[0].losses++;
      b.volleys.push({ fromX: r.x, fromY: 20, toX: 19, toY: 20, step: b.step, count: 4 });
      if (finish && i === count - 1) {
        b.phase = 'over';
        b.winner = 1;
        b.endTick = world.tick;
      }
      playback.record(b);
    }
  }
  return { world, b, playback, day };
}

describe('battle playback', () => {
  it('reviews only observed losses and seeks to the start of each recorded day', () => {
    const { b, playback, day } = scene();
    day(STEPS + 2);
    playback.watch(b.id);
    day(STEPS - 2);
    expect(playback.review()).toEqual([]);
    day(3, true);
    const days = playback.review();
    expect(days).toEqual([
      { day: 2, losses: [STEPS - 2, 0], position: 0 },
      { day: 3, losses: [3, 0], position: STEPS - 2 },
    ]);
    playback.seek(days[1].position);
    expect(playback.view(b.id)?.sides[0].losses).toBe(2 * STEPS);
    playback.watch(null);
    expect(playback.review()).toEqual([]);
  });


  it('interpolates the short turn through π, withholding discrete losses and volleys until contact', () => {
    const { b, playback, day } = scene();
    playback.watch(b.id);
    day();
    const final = structuredClone(b);
    playback.advance(0.5 / STEPS, 1);
    const sample = playback.view(b.id)!;
    expect(sample.step).toBe(0);
    expect(sample.regiments[0].x).toBeCloseTo(10.05);
    expect(sample.regiments[0].facing).toBeCloseTo(Math.PI);
    expect(sample.regiments[0].morale).toBeCloseTo(69);
    expect(sample.sides[0].losses).toBe(0);
    expect(sample.volleys).toHaveLength(0);
    playback.advance(0.5 / STEPS, 1);
    expect(playback.watching?.regiments[0].men).toBe(99);
    expect(playback.watching?.sides[0].losses).toBe(1);
    expect(playback.watching?.volleys).toHaveLength(1);
    expect(b).toEqual(final);
  });

  it('retains history if a peace agreement closes the field between sub-steps', () => {
    const { b, playback, day } = scene();
    playback.watch(b.id);
    day();
    b.endTick = 1;
    b.phase = 'over';
    playback.record(b);
    expect(playback.timeline()?.last).toBe(STEPS);
    playback.seek(0);
    expect(playback.watching?.phase).toBe('clash');
    playback.seek(STEPS);
    expect(playback.watching?.phase).toBe('over');
  });

  it('does not move when paused, does not replay a stale day, and exposes the result on the last frame', () => {
    const { b, playback, day } = scene();
    playback.watch(b.id);
    day();
    playback.advance(0.5, 1);
    const held = structuredClone(playback.watching);
    playback.advance(40, 0);
    expect(playback.watching).toEqual(held);
    day(2, true);
    playback.advance(1 / STEPS, 1);
    expect(playback.watching?.step).toBe(STEPS + 1);
    expect(playback.watching?.winner).toBeNull();
    playback.advance(1 / STEPS, 1);
    expect(playback.watching).toBe(b);
    expect(playback.watching?.winner).toBe(1);
  });

  it('drops unobserved frames, skips fast-forward and handles switching and deletion', () => {
    const { world, b, playback, day } = scene();
    day();
    expect(playback.current).toBeNull();
    playback.watch(b.id);
    day();
    playback.advance(0.001, Infinity);
    expect(playback.view(b.id)).toBe(b);
    const other = { ...structuredClone(b), id: 50 };
    world.battles.set(other.id, other);
    playback.watch(other.id);
    day();
    playback.advance(0.2, 1);
    expect(playback.view(b.id)).toBe(b);
    expect(playback.watching).toBe(other);
    world.battles.delete(other.id);
    playback.advance(0.2, 1);
    expect(playback.watching).toBeUndefined();
    playback.watch(null);
    expect(playback.current).toBeNull();
  });

  it('can pause, step back and seek a finished recording without changing the result', () => {
    const { playback, b, day } = scene();
    playback.watch(b.id);
    day();
    expect(playback.timeline()).toBeNull();
    day(3, true);
    const before = structuredClone(b);
    playback.advance(1, 2);
    expect(playback.timeline()).toEqual({ last: STEPS + 3, position: STEPS + 3, replaying: false });
    playback.seek(1);
    expect(playback.watching?.step).toBe(1);
    expect(playback.watching?.winner).toBeNull();
    expect(playback.watching?.regiments[0].men).toBe(99);
    playback.advance(1, 0);
    expect(playback.timeline()?.position).toBe(1);
    playback.seek(-1);
    expect(playback.watching?.step).toBe(0);
    playback.advance(1 / STEPS, 1);
    expect(playback.watching?.step).toBe(1);
    playback.seek(1000);
    expect(playback.watching).toBe(b);
    expect(playback.timeline()?.replaying).toBe(false);
    expect(b).toEqual(before);
    playback.watch(null);
    expect(playback.timeline()).toBeNull();
  });

  it('bounds recordings and forgets them when switching fields', () => {
    const { playback, b, day } = scene();
    playback.watch(b.id);
    for (let i = 0; i < 36; i++) day();
    day(1, true);
    expect(playback.timeline()?.last).toBe(30 * STEPS);
    playback.seek(0);
    expect(playback.watching?.step).toBe(b.step - 30 * STEPS);
    playback.watch(100);
    expect(playback.timeline()).toBeNull();
  });

  it('separates nearby hues while keeping distinct campaign colours intact', () => {
    const { b, world } = scene();
    world.realms.set(1, { color: 0x9332ca } as Realm);
    world.realms.set(2, { color: 0xdf2bb8 } as Realm);
    expect(battleColors(world, b)[1]).not.toBe(0xdf2bb8);
    world.realms.set(1, { color: 0xd44635 } as Realm);
    world.realms.set(2, { color: 0x2186da } as Realm);
    expect(battleColors(world, b)).toEqual([0xd44635, 0x2186da]);
  });

  it('contrasts very similar sides without changing their realm colours', () => {
    const { world, b } = scene();
    const color = 0x923644;
    world.realms.set(1, { color } as Realm);
    world.realms.set(2, { color } as Realm);
    const [a, c] = battleColors(world, b);
    expect(a).toBe(color);
    expect(c).not.toBe(a);
    expect(world.realms.get(2)?.color).toBe(color);
  });
});

describe('live campaign fields', () => {
  it('displays the same intermediate steps as Watch at equal rates, with no replay or simulation changes', () => {
    const map = scene(), watch = scene();
    map.playback.visible([{ battle: map.b }], true);
    watch.playback.watch(watch.b.id);
    for (const rate of [0.375, 0.75, 3, 12]) {
      map.day();
      watch.day();
      const raw = structuredClone(map.b);
      for (let frame = 1; frame <= STEPS * 2; frame++) {
        const dt = 0.5 / (rate * STEPS);
        map.playback.advance(dt, rate);
        watch.playback.advance(dt, rate);
        expect(map.playback.usesSteps).toBe(true);
        expect(map.playback.fields[0]).toEqual(watch.playback.watching);
        expect(map.playback.view(map.b.id)).toBe(map.playback.fields[0]);
        expect(map.playback.fields[0].step).toBe(raw.step - STEPS + Math.floor(frame / 2));
        expect(map.playback.timeline()).toBeNull();
        expect(map.playback.watching).toBeUndefined();
      }
      expect(map.b).toEqual(raw);
    }
  });

  it('holds the final exchange on the map without stopping the world or showing aftermath fires early', () => {
    const { b, playback, day } = scene();
    playback.visible([{ battle: b }], true);
    day(3, true);
    playback.advance(1 / STEPS, 1);
    expect(playback.timeline()).toBeNull();
    expect(playback.fields[0].step).toBe(1);
    expect(playback.fields[0].winner).toBeNull();
    expect(playback.finishing).toEqual(playback.fields);
    playback.advance(20, 0);
    expect(playback.fields[0].step).toBe(1);
    playback.advance(2 / STEPS, 1);
    expect(playback.view(b.id)).toBe(b);
    expect(playback.fields).toHaveLength(0);
    expect(playback.finishing).toHaveLength(0);
    expect(playback.timeline()).toBeNull();
  });

  it('switches between a visible map regiment and Watch without jumping a day or retaining old history', () => {
    const { b, playback, day } = scene();
    playback.visible([{ battle: b }], true);
    for (let i = 0; i < 10; i++) day();
    playback.advance(0.25, 1);
    const shown = structuredClone(playback.view(b.id));
    playback.watch(b.id);
    expect(playback.watching).toEqual(shown);
    playback.watch(null);
    expect(playback.view(b.id)).toEqual(shown);
    playback.watch(b.id);
    day(2, true);
    expect(playback.timeline()?.last).toBe(STEPS + 2);
    playback.watch(null);
    expect(playback.timeline()).toBeNull();
    expect(playback.view(b.id)).toBe(b);
  });

  it('frees camera-culled fields, distant cards and fast-forward buffers independently', () => {
    const { b, world, playback, day } = scene();
    const other = { ...structuredClone(b), id: 42 };
    world.battles.set(other.id, other);
    playback.visible([{ battle: b }, { battle: other }], true);
    day();
    other.step++;
    playback.record(other);
    playback.advance(0.5 / STEPS, 1);
    expect(playback.fields.map(v => v.step)).toEqual([0, 0]);
    playback.visible([{ battle: b }], true);
    expect(playback.view(other.id)).toBe(other);
    expect(playback.view(b.id)?.step).toBe(0);
    playback.visible([{ battle: b }], false);
    expect(playback.view(b.id)).toBe(b);
    playback.advance(0, 45);
    expect(playback.usesSteps).toBe(false);
    playback.visible([{ battle: b }], true);
    day();
    playback.advance(0.01, 1);
    expect(playback.view(b.id)).toBe(b);
    playback.visible([{ battle: b }], true);
    day();
    playback.advance(0.01, 1);
    world.battles.delete(b.id);
    playback.advance(0, 0);
    expect(playback.view(b.id)).toBeUndefined();
    expect(playback.fields).toEqual([other]);
  });
});

describe('battle camera', () => {
  it.each([[1440, 900, 1], [390, 844, 2], [768, 420, 1]])('keeps units within the open view at %d × %d', (width, height, dpr) => {
    const { b } = scene();
    const rig = new CameraRig();
    rig.groundHeight = (x, z) => 4 + (x + z) * 0.08;
    rig.density = dpr * (width < 900 ? 2 : 3) / 3;
    rig.setViewport(width * dpr, height * dpr, 3);
    const bounds = { left: 10, top: height < 500 ? 69 : 220, right: width > 1190 ? width - 360 : width - 10, bottom: height - 92 };
    for (const rotation of [0, 1, 2, 3]) {
      rig.setRotation(rotation);
      rig.rotAnim = rig.rotTarget;
      const dest = battleCamera(rig, b, bounds, 3 / dpr, true);
      rig.x = dest.x;
      rig.y = dest.y;
      rig.lookY = dest.elevation!;
      rig.setZoom(dest.zoom);
      const p = { x: 0, y: 0 };
      for (const r of b.regiments) {
        rig.screenOffset(r.x, rig.groundHeight(r.x, r.y), r.y, p);
        const px = width / 2 + p.x * 3 / dpr;
        const py = height / 2 - p.y * 3 / dpr;
        expect(px).toBeGreaterThan(bounds.left);
        expect(px).toBeLessThan(bounds.right);
        expect(py).toBeGreaterThan(bounds.top);
        expect(py).toBeLessThan(bounds.bottom);
      }
      rig.setZoom(8);
      expect(battleCamera(rig, b, bounds, 3 / dpr, false).zoom).toBe(8);
      // A tracked formation must stay centered between an open inspector
      // and the left edge, including on rotated and high-DPI screens.
      const selected = b.regiments[1];
      const focus = battleCamera(rig, b, bounds, 3 / dpr, false, selected.id);
      rig.x = focus.x;
      rig.y = focus.y;
      rig.lookY = focus.elevation!;
      rig.screenOffset(selected.x, rig.groundHeight(selected.x, selected.y), selected.y, p);
      expect(width / 2 + p.x * 3 / dpr).toBeCloseTo((bounds.left + bounds.right) / 2, 0);
      expect(height / 2 - p.y * 3 / dpr).toBeGreaterThan(bounds.top);
      expect(height / 2 - p.y * 3 / dpr).toBeLessThan(bounds.bottom);
    }
  });
});

describe('watching the rendered formations', () => {
  function renderedField() {
    const { b } = scene();
    const world = createEmptyWorld(1, 32, 32);
    world.biome.fill(Biome.Grassland);
    world.height.fill(SEA_LEVEL + 2);
    world.battles.set(b.id, b);
    const rig = new CameraRig();
    rig.mapW = rig.mapH = 32;
    rig.groundHeight = (x, z) => topY(world, Math.round(z) * 32 + Math.round(x));
    rig.setViewport(1440, 900, 2);
    rig.setZoom(7);
    rig.focus(b.x, b.y, true);
    const library = createModelLibrary();
    const material = new THREE.MeshBasicMaterial();
    const field = new Battlefield({ world, fx: { puff() {}, load: () => 0, clearTransient() {} } }, library, material);
    const dispose = () => {
      field.dispose();
      library.dispose();
      material.dispose();
    };
    return { b, world, rig, library, field, dispose };
  }

  it('keeps soldier and banner poses in sync across a day boundary', () => {
    const { b, world, rig, field, dispose } = renderedField();
    const playback = new BattlePlayback(world);
    const boundary = structuredClone(b);
    boundary.step = STEPS;
    boundary.regiments[0].x += 0.14;
    boundary.regiments[0].facing += 0.21;
    function pose(live: boolean) {
      field.rewind(b.id);
      world.battles.set(b.id, b);
      field.update(0, 0, rig, [b], true);
      // On the map the last displayed sample is the world object. During
      // playback that same sample precedes the world's recorded end state.
      world.battles.set(b.id, live ? boundary : { ...boundary, step: 2 * STEPS, phase: 'over', endTick: 2 });
      playback.advance(1 / 60, 0.75);
      field.update(1 / 60, 1 / 60, rig, [boundary], playback.usesSteps);
      return field.group.children.flatMap(mesh => {
        if (!(mesh instanceof THREE.InstancedMesh) || !mesh.count || !mesh.userData.kind) return [];
        return [mesh.instanceMatrix.array.slice(0, mesh.count * 16)];
      });
    }
    try {
      const live = pose(true);
      expect(live.length).toBeGreaterThan(1);
      expect(pose(false)).toEqual(live);
    } finally {
      dispose();
    }
  });

  it('picks figures on a hillside, ignores survivors off the field, and restores only the effects still in flight', () => {
    const { b, world, rig, library, field, dispose } = renderedField();
    for (let i = 0; i < world.height.length; i++) if (i % 32 > 14) world.height[i] += 2;
    b.step = 12;
    b.regiments[0].kind = 'archers';
    b.regiments[0].state = 'shooting';
    b.regiments[0].targetId = b.regiments[1].id;
    b.volleys.push({ fromX: 10, fromY: 20, toX: 19, toY: 20, step: 11, count: 17, fromId: 5, toId: 6 });
    const arrows = library.get({ kind: 'arrow' });
    function sample(seek = true) {
      if (seek) field.rewind(b.id);
      field.update(0, 1, rig, [b], true);
      const batch = field.group.children.find(n => n instanceof THREE.InstancedMesh && n.geometry === arrows) as THREE.InstancedMesh;
      return batch?.instanceMatrix.array.slice(0, batch.count * 16) ?? new Float32Array();
    }
    function pick(unit: Regiment) {
      const p = { x: 0, y: 0 };
      rig.screenOffset(unit.x, rig.groundHeight(unit.x, unit.y), unit.y, p);
      return field.pick(b, rig, p.x, p.y, 12);
    }
    try {
      // Entering the live map, returning from card zoom, and seeking the
      // replay must all reconstruct exactly one set of in-flight volleys.
      const first = sample(false);
      expect(first.length).toBeGreaterThan(0);
      expect(sample(false)).toEqual(first);
      rig.setZoom(2);
      expect(sample(false)).toHaveLength(0);
      rig.setZoom(7);
      expect(sample(false)).toEqual(first);
      expect(sample()).toEqual(first);
      for (const r of b.regiments) expect(pick(r)).toBe(r.id);
      expect(field.pick(b, rig, -999, -999, 12)).toBeNull();
      expect(sample()).toEqual(first);
      b.step += 15;
      b.regiments[1].state = 'gone';
      expect(sample().length).toBe(0);
      expect(pick(b.regiments[1])).toBeNull();
      b.endTick = 5;
      expect(pick(b.regiments[0])).toBeNull();
    } finally {
      dispose();
    }
  });
});
