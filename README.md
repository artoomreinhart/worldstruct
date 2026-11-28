<img src="assets/icon.svg" width="64" height="64" alt="">

# Worldstruct

A browser god-game. You shape a procedurally generated world and watch its peoples found settlements,
form realms and dynasties, invent cultures and religions, trade, convert, scheme and wage war — then
bless, punish and nudge history with divine powers. Rendered in 2.5D: real 3D voxel models drawn as
pixel art through an isometric camera.

## Run

```sh
npm install
npm run dev      # then open the printed URL
```

- `npm run build` — typecheck and bundle to `dist/`
- `npm test` — unit tests
- `npm run sim -- --years 300 --seed 7 --size medium --quiet --report` — headless simulation with a
  history report (useful for balance work)

URL parameters: `?seed=42&size=small|medium|large&ff=150` (`ff` fast-forwards that many years before
the first frame). Add `&ffbattle=400` to keep simulating until a battle of at least that many soldiers
reaches the clash, then open the game looking at it.

## Battles

When hostile armies meet, each splits into regiments (infantry, spearmen, archers, skirmishers,
cavalry, horse archers and the general's guard) that deploy on the terrain, trade missile volleys,
charge, flank, break and run. Press **B** to watch the largest battle in slow motion, or use **Watch**
in the battle tray under the top bar. Click a battlefield to see its order of battle.

## Controls

| Input | Action |
| --- | --- |
| Right-drag, WASD, arrows | Pan the camera |
| Mouse wheel | Zoom |
| Q / E | Rotate the view |
| Left click | Inspect (settlement → realm on second click), or use the armed power |
| Space, 1–4 | Pause, simulation speed |
| M | Cycle map modes (terrain, political, culture, religion, population, unrest) |
| L | Ledger (realms, people, dynasties, cultures, faiths, wars, history) |
| B | Watch the largest battle |
| [ ] | Brush size |
| Esc | Stop watching / close / disarm / deselect / menu |

Created in [T3 Code](https://t3.codes). Architecture notes for contributors are in `CLAUDE.md`.
