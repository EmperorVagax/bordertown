/**
 * Weapon definitions: pure data. Add a weapon by adding an entry to `WEAPONS`; give a unit type
 * a lethal and a non-lethal weapon in `LOADOUTS`. Nothing else needs to change.
 *
 * Two kinds: `ranged` (aim cone closes, then a shot, or a `burst` of shots; needs a clear line of fire) and `melee`
 * (walk up, wind up, swing; `range` is the reach past both bodies' edges).
 * A weapon can deal health damage (`damage`), subdual (`subdual`, fills the blue resistance bar), or both.
 */
import type { UnitType } from '../sim/templates';

export type DamageKind = 'bullet' | 'blunt';
export type WeaponKind = 'ranged' | 'melee';
export type ForceMode = 'lethal' | 'nonLethal';
/** What armed units start with. */
export const DEFAULT_FORCE: ForceMode = 'nonLethal';

/** Where the weapon sits relative to the body, in sprite-local px (x forward, y to the right). */
export interface WeaponPose { x: number; y: number; angle: number }

export interface WeaponLook {
  length: number;   // world px, grip/butt to tip/muzzle
  width: number;    // world px
  body: string;     // barrel / shaft colour
  stock: string;    // stock / grip colour
  gripFrac: number; // 0..1 of the length that is stock or grip
  style: 'rifle' | 'pistol' | 'baton'; // which drawing to use (combat/render.ts)
  slung: WeaponPose; // carried: on the back, in a holster, on the belt
  raised: WeaponPose; // out and ready
}

export interface WeaponDef {
  id: string;
  name: string;
  kind: WeaponKind;
  range: number;        // world px: ranged = shooting distance; melee = reach past both bodies' edges
  readyTime: number;    // s to draw it (and to put it away again)
  aimTime: number;      // s per attack: the aim cone closing (ranged) or the wind-up (melee)
  cooldown: number;     // s after an attack before the next one starts
  accuracy: number;     // 0..1 chance to hit
  damage: number;       // hp taken per hit (before spread)
  subdual: number;      // resistance filled per hit, out of the target's max (before spread)
  damageSpread: number; // 0..1: each hit deals amount * (1 +/- spread)
  damageKind: DamageKind;
  readyWalkSpeed: number; // speed multiplier while walking with it drawn
  coneAngle: number;    // rad: half-angle of the aim cone when aiming starts (ranged; 0 for melee)
  burst: number;        // shots per aim: 1 = single shot; more fire in quick succession, each its own hit roll
  burstGap: number;     // s between the shots of a burst
  look: WeaponLook;
}

export const WEAPONS = {
  rifle: {
    id: 'rifle', name: 'Service rifle', kind: 'ranged',
    range: 320, readyTime: 0.6, aimTime: 1.4, cooldown: 0.5,
    accuracy: 0.6, damage: 18, subdual: 0, damageSpread: 0.2, damageKind: 'bullet',
    readyWalkSpeed: 0.7, coneAngle: 0.38, burst: 3, burstGap: 0.12,
    look: { length: 16, width: 2.4, body: '#1f1f1f', stock: '#6b4a2e', gripFrac: 0.36, style: 'rifle',
      slung: { x: -6, y: 6, angle: -1.29 },     // across the back, butt at the right hip
      raised: { x: 0, y: 3.5, angle: 0 } },     // butt at the right shoulder, pointing ahead
  },
  pistol: {
    id: 'pistol', name: 'Service pistol', kind: 'ranged',
    range: 200, readyTime: 0.35, aimTime: 1.1, cooldown: 0.45,
    accuracy: 0.45, damage: 11, subdual: 0, damageSpread: 0.25, damageKind: 'bullet',
    readyWalkSpeed: 0.85, coneAngle: 0.48, burst: 1, burstGap: 0,
    look: { length: 7, width: 2.2, body: '#232323', stock: '#3b2f25', gripFrac: 0.35, style: 'pistol',
      slung: { x: -2, y: 6.5, angle: 1.4 },     // holstered on the right hip, pointing down
      raised: { x: 3, y: 2.5, angle: 0 } },     // held out in front
  },
  baton: {
    id: 'baton', name: 'Baton', kind: 'melee',
    range: 10, readyTime: 0.3, aimTime: 0.45, cooldown: 0.55,
    accuracy: 0.75, damage: 0, subdual: 24, damageSpread: 0.2, damageKind: 'blunt',
    readyWalkSpeed: 0.9, coneAngle: 0, burst: 1, burstGap: 0,
    look: { length: 12, width: 1.9, body: '#141414', stock: '#3a3a3a', gripFrac: 0.25, style: 'baton',
      slung: { x: -3, y: -6.5, angle: 1.75 },   // hanging from the belt on the left side
      raised: { x: 2, y: 4.5, angle: -0.35 } }, // in the right hand, angled forward
  },
} satisfies Record<string, WeaponDef>;

export type WeaponId = keyof typeof WEAPONS;

export interface Loadout { lethal: WeaponId; nonLethal: WeaponId }

/** Which unit types carry what. Types not listed are unarmed. */
export const LOADOUTS: Partial<Record<UnitType, Loadout>> = {
  ranger: { lethal: 'rifle', nonLethal: 'baton' },
  guard: { lethal: 'pistol', nonLethal: 'baton' },
};

export const loadoutOf = (type: UnitType): Loadout | null => LOADOUTS[type] ?? null;

/** The weapon a type uses in the given mode (lethal by default), or null if unarmed. */
export const weaponOf = (type: UnitType, mode: ForceMode = 'lethal'): WeaponDef | null => {
  const l = LOADOUTS[type];
  return l ? WEAPONS[l[mode]] : null;
};
