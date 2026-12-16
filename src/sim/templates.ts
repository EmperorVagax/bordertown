/**
 * Mover templates: the stats + look of anything that walks or drives.
 * `personTemplate()` is the reusable human: give it a name, a palette and a few
 * stat overrides to get a ranger, civilian, smuggler, guard, ...
 */
export interface PersonPalette {
  outline: string; // shoulders / body edge
  jacket: string;  // torso
  hat: string;     // cap or hair, seen from above
  skin: string;
  gear: string | null; // carried item (rifle); null for none
}

export type Sprite =
  | { kind: 'person'; palette: PersonPalette }
  | { kind: 'vehicle'; look?: VehicleLook; paint?: string }; // car: a civilian saloon in `paint`

/** jeep: the rangers' open jeep; car: a civilian saloon; van: the cleanup crew's box van. */
export type VehicleLook = 'jeep' | 'car' | 'van';

export interface MoverTemplate {
  name: string;
  r: number;            // collision radius (world px)
  speed: number;        // top speed (px/s)
  hp: number;
  steer: 'heading' | 'drive'; // heading: walks where it faces; drive: needs a driver, engine, momentum
  turnRate: number;     // rad/s (at full speed for 'drive'; slower when barely rolling)
  accel: number;        // px/s^2
  brake: number;        // px/s^2 deceleration when slowing or stopping
  seats: number;        // 0 for people; vehicles need at least one occupant (the driver) to move
  startTime: number;    // s the engine takes to catch before it can drive (vehicles)
  stride: number;       // world px covered per footstep
  gait: number;         // 0..1 how much speed pulses with each step (0 = smooth)
  dust: boolean;        // kicks up dust when stepping
  controllable: boolean; // the player can select and order it (false for townsfolk going about their day)
  sprite: Sprite;
}

export const PERSON_DEFAULTS: Omit<MoverTemplate, 'name' | 'sprite'> = {
  r: 9,
  speed: 66,
  hp: 100,
  steer: 'heading',
  turnRate: 3.2,
  accel: 190,
  brake: 570,
  seats: 0,
  startTime: 0,
  stride: 15,
  gait: 0.32,
  dust: true,
  controllable: true,
};

export const DEFAULT_PALETTE: PersonPalette = {
  outline: '#2f4a2a', jacket: '#4d7a3e', hat: '#d9c58f', skin: '#c99a76', gear: '#222222',
};

/** A human: slow, deliberate, steps leave dust. Override anything. */
export function personTemplate(
  o: Partial<Omit<MoverTemplate, 'sprite'>> & { name: string; palette?: Partial<PersonPalette> },
): MoverTemplate {
  const { palette, ...rest } = o;
  return { ...PERSON_DEFAULTS, ...rest, sprite: { kind: 'person', palette: { ...DEFAULT_PALETTE, ...palette } } };
}

/**
 * A vehicle: starts empty and only moves with someone in the driver's seat. The engine needs a
 * moment to catch, it pulls away slowly, gathers speed, and brakes gently (it plans its braking
 * ahead of corners and the destination).
 */
export function vehicleTemplate(o: Partial<Omit<MoverTemplate, 'sprite'>> & { name: string; look?: VehicleLook; paint?: string }): MoverTemplate {
  const { look, paint, ...rest } = o;
  return {
    r: 14, speed: 145, hp: 180, steer: 'drive', turnRate: 3.8, accel: 70, brake: 115, seats: 2, startTime: 0.7,
    stride: 20, gait: 0, dust: false, controllable: true,
    ...rest, sprite: { kind: 'vehicle', look: look ?? 'jeep', paint },
  };
}

/** Migrants' cars: same driving as the jeep (engine, momentum, braking), a bit slower; run by the game. */
const car = (paint: string) => vehicleTemplate({ name: 'Car', look: 'car', paint, speed: 120, accel: 60, controllable: false });

/** Road traffic beyond private cars (unlocked by day, see src/content/traffic.ts). Placeholder looks for now. */
const roadVan = (name: string, paint: string) => vehicleTemplate({ name, look: 'van', paint, r: 15, speed: 105, accel: 45, brake: 100, controllable: false });

/** Civilians crossing the border: no gear, a bit slower than rangers. Three looks for variety. */
const traveller = (palette: Partial<PersonPalette>) =>
  personTemplate({ name: 'Traveller', speed: 52, controllable: false, palette: { gear: null, ...palette } });

export const TYPES = {
  ranger: personTemplate({ name: 'Ranger' }),
  // border guards: police-style blue-grey uniform and peaked cap; baton on the belt, pistol on the hip
  guard: personTemplate({
    name: 'Guard', speed: 62,
    palette: { outline: '#22303d', jacket: '#4a5f73', hat: '#1b2530', skin: '#c99a76', gear: null },
  }),
  jeep: vehicleTemplate({ name: 'Jeep' }),
  inspector: personTemplate({
    name: 'Inspector', controllable: false,
    palette: { outline: '#1f2c44', jacket: '#3d5a8a', hat: '#e9e4d4', skin: '#d4a985', gear: null },
  }),
  carA: car('#b8a27a'),
  carB: car('#7a2e2a'),
  carC: car('#3d5566'),
  truck: roadVan('Truck', '#8a6a3c'),
  bus: roadVan('Bus', '#c9a23a'),
  militaryTruck: roadVan('Military truck', '#4f5a3a'),
  vipCar: vehicleTemplate({ name: 'VIP car', look: 'car', paint: '#16181c', speed: 120, accel: 60, controllable: false }),
  // road checkpoint staff: an officer for papers and a customs guard with an under-vehicle mirror
  officer: personTemplate({
    name: 'Officer', controllable: false,
    palette: { outline: '#1f2c44', jacket: '#3d5a8a', hat: '#e9e4d4', skin: '#c99a76', gear: null },
  }),
  customs: personTemplate({
    name: 'Customs guard', speed: 44, stride: 12, controllable: false,
    palette: { outline: '#2c3a2a', jacket: '#56704f', hat: '#e9e4d4', skin: '#b98a66', gear: null },
  }),
  travellerA: traveller({ outline: '#4a3a2a', jacket: '#9a6b3f', hat: '#3a2a1c', skin: '#c99a76' }),
  travellerB: traveller({ outline: '#5a2e2e', jacket: '#b0503e', hat: '#1e1a16', skin: '#8d6248' }),
  travellerC: traveller({ outline: '#3f4a52', jacket: '#7d8f9c', hat: '#b9a27a', skin: '#e0b896' }),
  // townsfolk: unarmed, plain clothes, stroll slower than a ranger, not under the player's command
  citizen: personTemplate({
    name: 'Citizen', speed: 38, stride: 12, controllable: false,
    palette: { outline: '#4a3f36', jacket: '#a8825a', hat: '#4b3526', skin: '#c99a76', gear: null },
  }),
  // the cleanup crew (src/cleanup): two people in black and their box van, run by the game, not the player
  cleaner: personTemplate({
    name: 'Cleanup crew', speed: 58, controllable: false,
    palette: { outline: '#08080a', jacket: '#1c1d21', hat: '#0f0f12', skin: '#c99a76', gear: null },
  }),
  cleanupVan: vehicleTemplate({ name: 'Cleanup van', look: 'van', r: 15, speed: 125, accel: 55, brake: 105, controllable: false }),
  // Aldermoor soldier across the border: for now a static target for the first combat test (no AI, unarmed)
  soldier: personTemplate({
    name: 'Aldermoor soldier', controllable: false,
    palette: { outline: '#33373d', jacket: '#646b73', hat: '#3f463a', skin: '#d0a582', gear: null },
  }),
} satisfies Record<string, MoverTemplate>;

export type UnitType = keyof typeof TYPES;
export const CAR_TYPES = ['carA', 'carB', 'carC'] as const satisfies readonly UnitType[];
export const TRAVELLER_TYPES = ['travellerA', 'travellerB', 'travellerC'] as const satisfies readonly UnitType[];
