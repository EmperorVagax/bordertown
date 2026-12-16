# Bordertown

Browser-based top-down RTS: you are the commander of a border post, commanding rangers and vehicles
while handling both the town and people trying to cross the border. **Mobile first, desktop second.**

## Backstory
The lore lives on the Lore page of the game design document; this is the short version.

It is the 1980s in a fictional Europe. **Rhosenburg**, once a mighty seafaring trading empire, has
been a one-party state for two hundred years: the Hushers overthrew the last of its mad kings and
promised a temporary government, and their heirs, the **Custodians**, never handed power back.
Across the line lies **Aldermoor**, a fragile young highland republic that lived for centuries under
Rhosenburg's rule or shadow and sits on the coal, timber and ore Rhosenburg lacks. When Aldermoor
sold those resources exclusively to a rich foreign power, the **Bramble War** broke out, with richer
nations backing each side.

A ceasefire has left both countries exhausted and **Bordertown** as the only open crossing. Kestrel's
Ford, Aldermoor's half of the old town, is visible from the booth; between the two posts lies the
Bramble, the scarred forest where the heaviest fighting happened. A treaty round is days away, and
someone is trying to wreck it.

You are a **Ministry of Peace** officer, acting commander of Bordertown. The checkpoint and its
company of border rangers answer to you, and every order you receive has the Custodians behind it.
How you use that authority, and what it costs the people on both sides, is up to you.

## Stack
TypeScript, Phaser 3.90, Vite. Rendered at device-pixel resolution for crisp phone screens.
Game logic (`src/sim`, `src/world`) has no Phaser dependency and is unit-tested.

## Controls
| | Phone / tablet | Desktop |
|---|---|---|
| Select | tap a unit; **Select** mode: tap/drag to add | click, drag a box, Shift to add |
| Move | tap the ground | right-click |
| Move and face | hold a finger on the ground, then drag the way they should face | right-drag the way they should face |
| Deselect | tap a building, the wall or a tree; Clear | click empty ground; Esc |
| Close info / radial menu | tap anywhere else | click anywhere else |
| Get in a vehicle | select rangers, tap the jeep | select rangers, right-click the jeep |
| Get out | **Get out** button | **Get out** button / E |
| Attack | select rangers, tap an enemy | select rangers, right-click an enemy |
| Weapon out / slung | soldier toolbar: **Weapon** button | button / R |
| Stance | soldier toolbar: **Defensive** / **Aggressive** | buttons / T cycles |
| Lethal / non-lethal | soldier toolbar: **Force** button | button / F |
| Pan | one-finger drag | WASD / arrows / middle-drag |
| Zoom | pinch | wheel |
| Other | All / Clear / Stop buttons, minimap | Ctrl+A, Esc, X (stop), minimap |
| Cleanup crew | **Cleanup** button, then tap the spot | button / C, then click the spot (right-click / Esc cancels) |
| Debug menu | small **DBG** tab on the left edge | DBG tab / ` (backquote) |

## Units
`src/sim/templates.ts` defines what a unit *is*. `personTemplate({...})` is the reusable human: slow
deliberate walk, limited turn rate, acceleration, a stride whose speed pulses with each footstep, and
dust at the feet. Rangers are one use of it; civilians, smugglers or guards are a name, a palette and
a few stat overrides away. `vehicleTemplate()` is the same idea for jeeps.

Vehicles start empty and only move with someone inside (the first one in drives; a jeep seats 2: driver and passenger).
Riders are hidden and carried along; the seat pips under a vehicle show who is in. When ordered to
move, the engine takes a moment to catch (black smoke puff from the exhaust), the jeep pulls away
slowly and builds speed, can't turn on the spot, and brakes gently ahead of corners and its
destination. Stop makes it coast to a halt. Tuning lives in the template: `accel`, `brake`,
`turnRate`, `startTime`, `seats`.

**Traffic rules** (every vehicle: jeeps on a move order, migrants' cars, the cleanup van): vehicle paths
keep to the paved road (off-road cells cost 3x) and to the right-hand lane (north in the east lane of the
main road, south in the west lane, east in the town road's south lane, west in its north lane; the wrong
lane costs 2.2x), and path smoothing never cuts a corner across the grass or the other lane. A moving
vehicle brakes for any car or person in its lane ahead and waits behind them (a 30 px gap to a vehicle,
6 px to a person) instead of driving through. People mostly step out of the way by themselves; an empty
vehicle parked in the way for 8 s it squeezes past as before. Tuning: `YIELD` in `src/sim/units.ts`,
`OFF_ROAD_COST` / `WRONG_LANE_COST` in `src/sim/pathfinding.ts`, lanes in `laneOk` (`src/world/map.ts`).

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

**Fleeing migrants**: how a traveller acts is data in `src/sim/travellerBehaviors.ts`. A *fleeing
migrant* queues and is checked like anyone else, but always carries an expired passport. Denied, they
don't turn back: they sprint south for the border (`FLEE.speedMul`) and count as a **fugitive**, an
enemy of rangers and guards, so aggressive units chase them. Knocked down, they are *caught*; if they
reach the south edge they *escaped*.

## Combat
First test: a Aldermoor soldier stands still across the border, north of the wall. Select rangers and
tap (right-click) him: each ranger walks the short way until he is in range, unslings the rifle
from his back and raises it, then aims. The aim cone in front of the muzzle narrows, and when it
has closed the shot goes off (60% to hit). A hit takes health (bar over the target, floating
number, red flash) and leaves blood on the ground; a miss kicks up dust beside him. The rangers
keep firing until the target is down or they get another order, then sling their rifles again.
A dead unit's health bar stays a moment, then fades.
Blood dries slowly: it stays fresh for a while, darkens to brown, then fades and is gone after
about eight minutes (`FX.bloodDry` in `effects.ts`). The cleanup crew can still sweep it sooner.

Shots need a clear line of fire: trees, rocks, buildings and vehicles block it, the low border wall
does not. A ranger whose target is hidden walks to the nearest spot in range with a clear shot (if a
vehicle just drives past, he waits a moment first).

**Guards**: two stand by the checkpoint on our side of the wall. They are under your command like
rangers, carry a pistol (shorter range, less damage and accuracy than the rifle) and a baton.

**Non-lethal force**: rangers and guards can switch to their baton (rangers use the same baton for
now). They walk right up, wind up and swing (75% to hit). The target's **blue resistance bar**
starts full and each hit drains it; when it is empty the target drops, knocked down but alive, and
nobody can attack them any more.
The dead and the knocked out lie flat on their back (their own lying-down sprite); the knocked out
have little stars circling over their head until they are cuffed (`FX.dizzy`).
With a target on the move they **sprint** to catch up (faster than any runner), then swing. A baton
hit that doesn't drop the target **staggers** them for a moment: slower, easier to hit, and each hit
fills the blue bar faster. **Guns hit more often up close** and less far off (`RANGE_ACCURACY`: a
bonus by distance as a share of range; the weapon's own accuracy applies at half range). A bullet
that doesn't kill staggers too, for a shorter moment. The
**wounded move slower**: speed falls with lost health, down to 40% near death (`WOUND`). With guns,
rangers and guards that have engaged someone **keep after them** at a normal run (never a sprint) to
stay in range and in sight, and only let go past `PURSUIT.lethalGiveUpAt`. When a fight a unit
started on its own is over (the enemy is down, dead, gone or taken to prison), it **walks back to the
spot it left**; a new order from you cancels that. Rangers and guards start
**non-lethal** and **aggressive**.

Selecting rangers or guards shows the **soldier toolbar**:
- **Weapon**: out (raised while walking, a little slower, ready at once) or stowed.
- **Force**: lethal (gun) or non-lethal (baton).
- **Stance**: *Aggressive* (default) engages any enemy in range and in view by itself while it has
  no orders (with batons it runs them down). *Defensive* only attacks when ordered, or back at someone
  attacking him.

Built to be extended, each piece in its own file under `src/combat/`:
- `weapons.ts` weapon data (`range`, `readyTime`, `aimTime`, `cooldown`, `accuracy`, `damage`,
  `damageSpread`, `readyWalkSpeed`, `coneAngle`, look) and `LOADOUTS` (each type's lethal and non-lethal weapon). Ranged or
  melee, health damage and/or subdual, carried and drawn poses. A new weapon is one entry.
- `subdual.ts` the resistance bar and knock-downs (non-lethal), next to health.
- `health.ts` damage and death on anything with `hp` / `maxHp`: the place for armour or bleeding.
- `factions.ts` who is hostile to whom (attack orders only work on enemies).
- `stances.ts` stance definitions (`pickTarget`, `retaliate`); the toolbar builds its buttons from
  this list, so a new stance is one entry.
- `lineOfFire.ts` what blocks a shot (`COVER`: trees, rocks, buildings, vehicles) and the ray test.
- `tactics.ts` pursuit (`PURSUIT`: melee sprint, when to draw and give up, lethal follow), `STAGGER`
  (baton and gunshot durations, slow, hit and subdual bonus) and `WOUND` (slower when hurt).
- `combat.ts` attack orders and the walk, ready, aim, fire cycle; `hitChance()` is the hook for
  range, cover or skill modifiers. Returns shot events; no rendering.
- `effects.ts` blood splats and effect tuning (colours, sizes, lifetimes) as plain data.
- `src/scenes/CombatLayer.ts` draws it all (weapon sprites, cone, tracers, blood, health bars).

For now the target does not fire back, and people do not block shots.

### Travellers' papers
The game date is **12 March 1988**. Every traveller carries a **passport** (name, sex, height, whether
the photo matches them, country of origin, expiry date) and may carry **items** (for now only
embassy papers). They are generated from the name and country lists in `src/data/people.ts`, which are
fictional: mostly Aldermoor citizens, some Rhosenburgers coming home, and a few from Velmark and
Tarsia, the foreign powers backing each side.

**Tap a traveller** to open their info panel on the right: the passport, and under it a separate
**Carrying** window with a drawing of each item (embassy papers are green). Until the inspector has
looked at their papers you only see where they are in the crossing; once they reach the booth the whole
passport and the items show at once, over a darkened map. The debug menu's **Show right call** switch puts the correct Allow or Deny on the page. The inspector applies the rules in `src/sim/inspection.ts`: for now the
only reason to refuse someone is an **expired passport**. A refused traveller gets a red cross over
their head and walks back north to their own country. A mismatched photo is shown in red but doesn't decide
anything yet. Passport fields live in `src/sim/papers.ts`, item kinds in `ITEM_KINDS`, rules in `RULES`.

### Barrier and booth controls
- **Road barrier**: a boom across the road at the gate. It runs itself and can't be tapped: down by
  default, it lifts for a cleared car or for your own vehicles driving for the gate, and drops again
  once they are through (never onto a vehicle). The real stop for vehicles is the sliding gate (see
  *Cars at the road checkpoint*). The footpath's wall gap is always too narrow for vehicles. (Cells can
  be closed to vehicles only: `setVehicleBlock` in `src/world/map.ts`; pathfinding takes a
  `'foot' | 'vehicle'` layer.) Logic: `src/sim/barrier.ts`.
- **Booth**: tap it (or press **B**) to close or open the foot checkpoint. Closing it during a check
  cancels the check and sends that traveller back north to their own country. The rest of the line
  waits behind a small striped gate across the footpath, which swings down at the stop line when you
  close the booth and back up when you open it. A lamp on the booth shows its state.

### Cars at the road checkpoint
Migrants also arrive by car: now and then by themselves (every 45 to 120 s, far rarer than people on
foot; `spawnEvery` in `DEFAULT_TRAFFIC`), and from the debug menu (**Spawn → Vehicle**).
- The car drives south down the west lane with the same driving as the jeep (engine catches, slow
  pull-away, gentle braking) and stops in the yellow **stopping zone** just north of the barrier.
  Further cars queue behind it (up to 3). Migrants' cars show no seat dots (those are for your own vehicles).
- The officer and the customs guard have their own **hut** on the east verge, open-topped like the
  booth so you can see them sitting inside. When a car is about halfway down the approach they come
  out through the door and stand ready on the verge; the check starts once the car has stopped. When
  no car is around they go back in and sit down.
- A road **officer** (blue) walks from the east verge to the driver's window and reads the driver's
  passport: same papers, same progress bar and the same reveal in the info panel as on foot. Tap the
  car to open the driver's panel.
- A **customs guard** (green) then walks once round the car with an under-car mirror. His walk
  round the car is the search; a small bar over the car shows how far he has got.
- When he is back at the driver's door the car is cleared and pays its **$4** entry fee (a "+$4" over
  the car). The red and white **boom barrier** runs itself: it stays down, lifts for the cleared car,
  and drops again once the car is through (it also lifts for your own vehicles driving for the gate).
- The **sliding metal gate** across the road on the town side, a few rows south of the barrier (just
  past the guard houses), is your control. Tap it, press the **Close/Open** button, or press **G**.
  Closed, no car gets into town: cars still queue and are checked in the stopping zone, but a cleared
  car waits there with the boom down until you open the gate. The cleanup van opens it for itself and
  shuts it again behind. It won't slide shut on a car that is driving through it. Logic: `src/sim/roadGate.ts`.
- **People get out of the way of cars**: anyone on foot standing or walking in front of a moving vehicle
  (citizens, travellers, crews, staff, your own idle units) sidesteps out of its lane and then carries
  on. Your units under a move order keep going. Logic: `dodgeVehicles` in `src/sim/units.ts`.
- No car is refused yet: drivers carry valid papers, and `decideCar` in `src/sim/traffic.ts` is the
  hook for turning cars back later. Logic: `src/sim/traffic.ts` (no Phaser), tests in
  `tests/traffic.test.ts`.

## Develop
```bash
npm install
npm run dev        # dev server
npm run build      # type-check + production build into dist/
npm test           # unit tests (pathfinding, unit movement, combat)
```

## Prison and detainment
One of the town houses is now the **prison**, drawn without a roof like the booth: a corridor along
the north side, entered through a doorway in the north wall, and **four one-person cells** with
barred doors that slide open and shut.

When a ranger or guard knocks out an enemy (a Aldermoor soldier or a fugitive) with non-lethal force,
the one who knocked them out (or the nearest free ranger or guard) walks over, **cuffs** them, leads
them to the prison, through the corridor and into a free cell. The door slides shut and the prisoner
stays there. The escort then walks back out and takes orders again; while escorting, they can't
be selected and don't fight. If **all cells are full**, nobody is taken in: they are left where they fell.

Tap someone knocked out (or being led off, until they are inside) and a **radial menu** opens with
**Deport** (the guard takes them out through the staff gate and lets go just north of it; they walk
home) and **Detain** (cuffed and taken to a cell; greyed out when the prison is full). Tap an occupied
**cell** to see who is inside (the info panel) and get **Deport**: a guard fetches them out of the cell
and takes them out the same way. After any job the guard walks back to their post. Without an order,
everyone knocked out is taken to a cell while one is free (`DETENTION.auto`).

**Staff gate**: west of the crossing a dirt track runs from the town road to a metal gate in the wall.
Only rangers and guards can use it (the map's `staff` layer; everyone else is routed round by the
crossing); it swings open as they come near (`src/world/staffGate.ts`).

- `src/prison/prison.ts` the building (`PRISON_LAYOUT`: footprint, entrance, number of cells), the
  cells and doors, timings (`PRISON`).
- `src/prison/detention.ts` escort jobs (detain, deport): walk over, cuff, lead, lock in or let go.
- `src/prison/actions.ts` what can be done with someone down (`DOWNED_ACTIONS`) or in a cell
  (`CELL_ACTIONS`): each action says when it shows, why it is greyed out, and what it does. Release,
  execute, ... are one entry each.

### Radial menu
`src/ui/radialMenu.ts` is a reusable ring of options around whatever was tapped: one option fills the
whole ring, n options split it evenly. Tap a slice to pick it, the centre or anywhere else to close;
greyed-out options say why when tapped. On phones in portrait it docks low and centred, clear of the
info panel. The geometry (`src/ui/radial.ts`) is pure and tested.

## Cleanup crew
`src/cleanup/` is a service the commander calls in to clear away the dead and the blood. Press **Cleanup** in
the bottom bar, then tap (or click) a spot on the map; on desktop a dashed ring follows the pointer and
shows what the crew sees from there at first. A charcoal box van drives in from the west edge of town and
stops near the spot. Two people in black get out and the rear doors swing open.

- **Bodies** (the dead, lying on the ground) are dragged, one per worker, nearest first, to the nearest
  loading point on the van: either side door (it slides open) or the back.
- **Blood**: once every body is in, they sweep it away patch by patch with a push broom (each patch fades).
- **Searching on**: they start with what lies within **4 cells** of the spot. Every body they pick up and
  every patch they sweep lets them see 4 cells further from there, so they follow a trail of bodies and
  blood until nothing is left in sight. They never go more than **14 cells** from the van.
- **Nothing to clean**: they look around (the idle look-around), get back in and leave.
- Then they climb back in and the van drives back off the west edge with the bodies.
- Up to **two crews** can be out at once; two crews never go for the same body or the same blood. The
  button reads **Crews out** while both are out.

**Driving**: like every vehicle (see *Traffic rules* under Units) the van keeps to the road and its own
lane, leaving the road only for the last stretch. To reach the other side of the wall it uses the road
gate, the only gap a vehicle fits through (the staff gate and footpath are one cell wide): going north
it waits in the east lane, coming back south in the west lane behind any cars waiting for inspection.
It raises the barrier if it is down, drives through, and lowers it again behind itself, both ways.

Tuning lives in `CLEANUP` (sight, range, parking distance, lift / load / sweep times, crews at once).
Blood is shared data (`src/combat/blood.ts`): combat adds it, the crew removes it, CombatLayer draws it.
`updateCleanup` returns events (`arrived`, `loaded`, `swept`, `done`, `departed`) and
`GameScene.onCleanupEvents` is the one place that reacts, so a price for the service can hook into the
economy there later. No cost yet.

## Debug menu
For testing, a small **DBG** tab on the left edge (or the ` key) opens a menu: add or take $100 (through
`transact`, reason `adjustment`), spawn a migrant, spawn a fleeing migrant, spawn a car at the road checkpoint, start a ladder crossing (four over the wall) or a rope climber (`src/sim/climbEvents.ts`). The buttons come from
`DEBUG_ACTIONS` in `src/debug/actions.ts`; a new debug action is one entry.

## Layout
- `src/sim/` pathfinding (A*), unit orders and movement
- `src/world/` map data and terrain rendering
- `src/input/` camera (`view.ts`) and touch/mouse controls
- `src/ui/hud.ts` DOM overlay (buttons, selection info, minimap)
- `prototype/` the original single-file prototype

## Economy
`src/economy/` holds the town's money. Every change to the funds goes through
`transact(economy, amount, reason, { at })`: it records the transaction (reason, balance, game time,
world spot) in a capped ledger and tells every listener (`onTransaction`). The funds counter in the
top-right corner and the floating money numbers both listen there, so new income or costs only need
a new `Reason` and a call to `transact`.

- **Income:** each traveller who passes inspection pays a **$2** entry fee (`PRICES` in `income.ts`).
  The scene's single `travellerAdmitted` hook does this when the checkpoint clears someone.
- **Feedback:** a green **+$2** rises over the inspector, swaying gently as it fades (losses show a red
  **-$X** at their spot). The counter flashes green on income and briefly red on a loss.
- Funds start at $0 and may go negative; spending should check `canAfford` first.
  Spending and upkeep are not built yet.
