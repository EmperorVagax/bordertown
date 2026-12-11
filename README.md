# Bordertown

Browser-based top-down RTS: you are the chief of a border town, commanding rangers and vehicles
while handling both the town and people trying to cross the border. **Mobile first, desktop second.**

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

## Develop
```bash
npm install
npm run dev        # dev server
npm run build      # type-check + production build into dist/
npm test           # unit tests (pathfinding, unit movement)
npm run e2e        # build first; phone (touch, 2x DPR) + desktop checks in headless Chromium
```

## Layout
- `src/sim/` pathfinding (A*), unit orders and movement
- `src/world/` map data and terrain rendering
- `src/input/` camera (`view.ts`) and touch/mouse controls
- `src/ui/hud.ts` DOM overlay (buttons, selection info, minimap)
- `prototype/` the original single-file prototype
