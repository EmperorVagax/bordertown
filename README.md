# Bordertown

Browser-based top-down RTS: you are the Warden of a border town, commanding rangers and vehicles
while handling both the town and people trying to cross the border. **Mobile first, desktop second.**

## Backstory
For forty years the Republic of Aldmere and the Korvan Union have shared a border and nothing else.
Aldmere is loud, quarrelsome and free; the Union is a one-party state that calls its order "the
Common Path" and treats every crossing as a defection or an infiltration. Treaties have been signed
and torn up, embassies closed, and the old rail bridge between the two has been rubble since the
last war scare.

Halvik sits on the Aldmeri side of that line: a dusty market town, one paved road, and the only
official checkpoint for two hundred kilometres. Traders, refugees, smugglers and spies all funnel
through it, and both capitals watch it closely. One incident here could start the next war.

You are the **Warden of Halvik**. The town, the checkpoint and its company of border rangers answer
to you, and the Ministry has given you a single standing order: hold the border, by any means
necessary. How you use that authority, and what it costs the people on both sides, is up to you.

## Stack
TypeScript, Phaser 3.90, Vite. Rendered at device-pixel resolution for crisp phone screens.
Game logic (`src/sim`, `src/world`) has no Phaser dependency and is unit-tested.

## Controls
| | Phone / tablet | Desktop |
|---|---|---|
| Select | tap a unit; **Select** mode: tap/drag to add | click, drag a box, Shift to add |
| Move | tap the ground | right-click |
| Get in a vehicle | select rangers, tap the jeep | select rangers, right-click the jeep |
| Get out | **Get out** button | **Get out** button / E |
| Pan | one-finger drag | WASD / arrows / middle-drag |
| Zoom | pinch | wheel |
| Other | All / Clear / Stop buttons, minimap | Ctrl+A, Esc, X (stop), minimap |

## Units
`src/sim/templates.ts` defines what a unit *is*. `personTemplate({...})` is the reusable human: slow
deliberate walk, limited turn rate, acceleration, a stride whose speed pulses with each footstep, and
dust at the feet. Rangers are one use of it; civilians, smugglers or guards are a name, a palette and
a few stat overrides away. `vehicleTemplate()` is the same idea for jeeps.

Vehicles start empty and only move with someone inside (the first one in drives; a jeep seats 4).
Riders are hidden and carried along; the seat pips under a vehicle show who is in. When ordered to
move, the engine takes a moment to catch (black smoke puff from the exhaust), the jeep pulls away
slowly and builds speed, can't turn on the spot, and brakes gently ahead of corners and its
destination. Stop makes it coast to a halt. Tuning lives in the template: `accel`, `brake`,
`turnRate`, `startTime`, `seats`.

## Border checkpoint
Travellers arrive from the north edge now and then, sometimes two close together, sometimes after a
long quiet spell (6 to 28 s apart). They keep off the road and walk a **dirt footpath** beside it, which
has its own gap in the wall and a zebra crossing at the town road. They wait in line behind the
**stop line** on the path, and the one at the front is called forward to the **booth window** when it
is free. The **inspector sits inside the booth** (drawn without a roof so you can see them) and checks
their papers: a yellow progress bar over the traveller, 3 to 7 seconds each. Then the traveller walks
on through the wall and down the path into town. When all six waiting spots are taken, nobody new
arrives until the line moves. Travellers and the inspector are run by the game and can't be selected.
Logic lives in `src/sim/checkpoint.ts`, layout in `src/config.ts`.

## Develop
```bash
npm install
npm run dev        # dev server
npm run build      # type-check + production build into dist/
npm test           # unit tests (pathfinding, unit movement)
```

## Layout
- `src/sim/` pathfinding (A*), unit orders and movement
- `src/world/` map data and terrain rendering
- `src/input/` camera (`view.ts`) and touch/mouse controls
- `src/ui/hud.ts` DOM overlay (buttons, selection info, minimap)
- `prototype/` the original single-file prototype
