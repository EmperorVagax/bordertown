/**
 * Health and damage. Works on anything with `hp` / `maxHp` (units today; later maybe buildings or
 * vehicles). Armour, bleeding or body parts can hook in here without touching the weapons or AI.
 */
import type { DamageKind } from './weapons';

export interface HasHealth { hp: number; maxHp: number }

export interface Damage { amount: number; kind: DamageKind }

export interface DamageResult { dealt: number; killed: boolean }

export const isAlive = (h: HasHealth) => h.hp > 0;
export const isHurt = (h: HasHealth) => h.hp < h.maxHp;
export const healthFraction = (h: HasHealth) => Math.max(0, Math.min(1, h.hp / h.maxHp));

/** Take damage. Already-dead things take none. */
export function applyDamage(h: HasHealth, dmg: Damage): DamageResult {
  if (!isAlive(h)) return { dealt: 0, killed: false };
  const dealt = Math.min(h.hp, Math.max(0, Math.round(dmg.amount)));
  h.hp -= dealt;
  return { dealt, killed: h.hp <= 0 };
}

/** Damage for one hit of a weapon, with its random spread. */
export function rollDamage(base: number, spread: number, rnd: () => number): number {
  return base * (1 + (rnd() * 2 - 1) * spread);
}
