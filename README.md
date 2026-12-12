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
- `npm run sim -- --years 150 --seed 7 --size medium --quiet --save-roundtrip` — check a long run and save/load
- `npm run sim:battles` — run 176 seeded battle scenarios and report duration, overlaps and invalid positions.
  An overlap counts an active regiment once per step if its footprint intersects another by more than
  0.105 tiles. The check excludes deployment, routed units and finished battles. The ally and enemy
  columns count projected overlaps. The same-layer column excludes aircraft passing over ground units.
  Long battles lasted at least 25 days in the field or 12 days in an assault, including withdrawals.

URL parameters: `?seed=42&size=small|medium|large&ff=150` (`ff` fast-forwards that many years before
the first frame). Map sizes are small 192×128, medium 288×192 (the default) and large 384×256, or any custom size from
64 to 1024 tiles per side (**Custom** in the New World menu, or `?w=600&h=400`). Very large worlds
simulate slowly once they fill with people.
`&look=peak` opens looking at the highest mountain and `&look=city` at the largest city. Add `&ffbattle=400` to keep simulating until a battle of at least that many soldiers
reaches the clash, then open the game looking at it. The search runs for up to 60 extra years. Use
**Start now** during fast-forward to play from the current date. Add `&speed=0` to start paused or
`&zoom=0..9` to set the initial view from the widest to the closest.

## Starting and viewing a world

**New World** previews the actual terrain for the seed, size, layout and climate you choose.
Changing the name, age or number of peoples leaves the geography alone. Set peoples to zero to
start with an empty map. Seed zero is valid.

In **Settings**, choose **Balanced** for the default pixel size, **Fine detail** for a sharper view or
**Performance** for larger pixels and fewer effects. The performance counter shows frame rate and
simulated days per second. Contact shadows and labels can be toggled separately. **Extra motion**
controls camera easing, water, moving villagers, flashes and the seasonal colours of generated maps.
It starts off if your device requests reduced motion. Sounds and seasonal music are opt-in.

Saves live in this browser. New saves include the camera and map layer. Older save slots still
load. A restored campaign continues with the current simulation rules, so battles can play out
differently from earlier builds.

## The real Earth

**Menu → Real Earth** (and the pinned entries at the top of **Load**) offer two ways onto the real planet:

- **The whole planet.** A built-in world map, 1024×576 tiles (or 512×288), made from real elevation and
  sea depth, coastlines, rivers, lakes and climate zones. One tile is roughly 30 km; history starts from
  scratch with new peoples. On this map **Find on this map** jumps to any of about 7,000 cities, and the
  status line shows the latitude and longitude under the cursor. `?map=earth` opens it directly.
- **A real place, at true scale.** Search an address or town (or type `latitude, longitude`, or press
  **Here** on the Earth map) and the game builds that spot block for block, one tile per metre, up to
  about 1 km across (2 km at 2 m per tile): buildings with their windows and roofs, trees, road
  markings, car parks, sports fields, and real 3D models of landmarks such as the Eiffel Tower. The
  building is done by [Arnis](https://github.com/louis-e/arnis), the open-source Minecraft world
  generator, which the dev server downloads and runs on your computer; the game converts its world. You
  can also open any world you generated with Arnis yourself (**Open an Arnis world folder…**). Without
  the dev server (a static build) a simpler built-in builder is used instead, at 4 m per tile and up,
  drawing buildings from their surveyed outlines. The town
  stands empty until you seed peoples or use your powers on it; it saves and loads like any world.
  `?place=48.8584,2.2945&mpt=1&psize=512` opens one directly. This needs an internet connection: the
  search text goes to OpenStreetMap's Nominatim, and Arnis (or the built-in builder) downloads map and
  elevation data for the area.

A whole planet at true scale does not fit in one world — the planet map and the true-scale places are
two zoom levels of the same Earth. How complete a town looks depends on how well it is mapped in
OpenStreetMap.

Data: ETOPO2v2 relief (NOAA NCEI, public domain) · Natural Earth coastlines, rivers, lakes and places
(public domain) · Köppen-Geiger climate maps, Beck et al. 2023 (CC BY 4.0) · © OpenStreetMap contributors
(ODbL) via OpenFreeMap / OpenMapTiles · Mapzen terrain tiles on AWS Open Data · true-scale places are
generated by Arnis (Apache-2.0) from OpenStreetMap, Overture Maps, ESA WorldCover and open elevation data. `python
scripts/bake-earth.py` rebuilds the planet maps.

## Ages

Cultures advance through eleven eras, from the Stone Age through the Renaissance to the Industrial,
Modern, Information, Fusion and Stellar ages. Buildings, vehicles, troops, weapons and battle tactics
change from the Industrial Age on. A natural game reaches the Stellar Age around year 850–950. To start
later, choose **Starting age** in the New World menu or add `?era=0..10` to the URL. The **Divine
Inspiration** god power pushes a people into their next era.

## Battles

When hostile armies meet, they deploy as regiments on the actual terrain. Watch their lines
move around water, commit reserves, charge, rally and retreat. Morale, fatigue, terrain, numbers
and the era all affect the outcome.

### Watch a campaign battle

Zoom in on any live field for moving ranks, volleys and troop counts. **8** runs the
world at the sandbox's 1× pace and **9** at 0.5×, with the camera still under your control.
Both rates are in the speed menu. **1–7** return to the usual campaign speeds. The map
simplifies formations to cards at distant zooms and skips intermediate steps at Fast and above.

Press **B** to follow the largest active battle, or use **Watch** in the battle tray. Set the pace
in the watch bar. **Space** pauses and resumes. Tap a formation or its troop count to follow it
and check its strength, morale, fatigue and current action. Tap again to return to the whole field.
Panning temporarily releases the camera. Open the inspector for the order of battle.

The result separates fallen troops from survivors who withdrew. **Replay** reviews the part
you watched, up to 30 days. Select a daily loss bar to replay that day, or use the replay picker
on small screens. The campaign stays frozen during review. Hover or focus the result to hold it
open. **Continue** returns to the world and clears the recording. Replays are temporary and
aren't stored in saves.

### Battle Sandbox

Choose **Battle Sandbox** from the menu, or press **B** in peacetime. Pick a meadow, ridge,
twin lakes, pine woods or coast. Set each side's era and troop count (50–5,000) and a seed.
Repeat the same matchup and seed to see the same battle. Your campaign stays paused and
the sandbox has its own map, armies and random sequence.

- Use **Space** to pause or play at the selected speed, from 0.5× to 4×.
- Jump to deployment, first contact, first retreat when present, or the result. Drag the timeline
  or use **[** and **]** to move one step at a time. Six steps make one day.
- Pick a formation on the field or in **Regiments**. Press **F** to fit the field again.
- **Esc** returns to the matchup. **Return** closes the sandbox and restores the campaign.

## Controls

| Input | Action |
| --- | --- |
| Drag in Inspect mode, right-drag, WASD or arrows | Pan the camera |
| Wheel, pinch, + / − | Zoom |
| Q / E | Rotate the view |
| Click or tap | Inspect a place or use the armed power |
| Shift + click | Inspect the exact tile under a building |
| / | Find towns, realms, people, powers or coordinates |
| F / Home | Focus the selection / return to the opening view |
| H | Hide or restore the interface |
| Space, 1–7 | Pause or set the simulation speed (5 = one year per second, 6 = three, 7 = maximum) |
| M | Cycle terrain, political, culture, religion, population and unrest maps |
| L | Open the ledger |
| 8, 9 | Set battle pace on the map (1× or 0.5×) |
| B | Watch the largest battle, stop watching or open the sandbox in peacetime |
| [ ] | Change the size of the active brush |
| Esc | Close the current view, disarm a power, deselect or open the menu |

Created in [T3 Code](https://t3.codes). Architecture notes for contributors are in `CLAUDE.md`.
