/**
 * Weapon definitions: pure data. Add a weapon by adding an entry to `WEAPONS`; give a unit type
 * one by adding it to `LOADOUTS`. Nothing else needs to change.
 */
import type { UnitType } from '../sim/templates';

export type DamageKind = 'bullet';

export interface WeaponLook {
  length: number;   // world px, butt to muzzle
  width: number;    // world px
  body: string;     // barrel / receiver colour
  stock: string;    // stock colour
}

export interface WeaponDef {
  id: string;
  name: string;
  range: number;        // world px: the shooter walks until the target is this close
  readyTime: number;    // s to unsling the weapon and raise it (and to sling it again)
  aimTime: number;      // s for the aim cone to close before each shot
  cooldown: number;     // s between a shot and starting to aim the next one
  accuracy: number;     // 0..1 chance to hit at any distance within range
  damage: number;       // hp taken per hit (before spread)
  damageSpread: number; // 0..1: each hit deals damage * (1 +/- spread)
  damageKind: DamageKind;
  readyWalkSpeed: number; // speed multiplier while walking with the weapon raised
  coneAngle: number;    // rad: half-angle of the aim cone when aiming starts; it narrows to 0
  look: WeaponLook;
}

export const WEAPONS = {
  rifle: {
    id: 'rifle', name: 'Service rifle',
    range: 320, readyTime: 0.6, aimTime: 1.4, cooldown: 0.5,
    accuracy: 0.6, damage: 18, damageSpread: 0.2, damageKind: 'bullet',
    readyWalkSpeed: 0.7,
    coneAngle: 0.38,
    look: { length: 16, width: 2.4, body: '#1f1f1f', stock: '#6b4a2e' },
  },
} satisfies Record<string, WeaponDef>;

export type WeaponId = keyof typeof WEAPONS;

/** Which unit types carry which weapon. Types not listed are unarmed. */
export const LOADOUTS: Partial<Record<UnitType, WeaponId>> = {
  ranger: 'rifle',
};

export const weaponOf = (type: UnitType): WeaponDef | null => {
  const id = LOADOUTS[type];
  return id ? WEAPONS[id] : null;
};
