/**
 * Daily rule cards: each morning one card changes what counts as correct. Following it earns a little
 * Trust, breaking it costs more. Pure logic, no Phaser or DOM.
 */
import { dayDef, RULE_CARDS, type RuleCardDef, type VehicleKind } from '../content';
import type { Identity } from '../sim/papers';
import type { MeterDelta } from './meters';

export const RULES = {
  firstDay: 2,                           // day 1 is the tutorial: no card
  follow: { trust: 1 } as MeterDelta,    // each traveller or vehicle handled the way the card asks
  break: { trust: -3 } as MeterDelta,    // each one handled against it
};

/** Can `c` be drawn on `day`? Day window, plus any unlocks or upgrades it needs (`owned`). */
export const ruleEligible = (c: RuleCardDef, day: number, owned: readonly string[] = []) =>
  (c.minDay ?? RULES.firstDay) <= day && day <= (c.maxDay ?? Infinity) && (c.requires ?? []).every(r => owned.includes(r));

/**
 * The card for `day`: the one DAYS names for it, else a weighted draw from the eligible cards, avoiding
 * yesterday's (`last`) when there is another choice. Null before `RULES.firstDay` or when nothing fits.
 */
export function drawRuleCard(day: number, rng: () => number = Math.random, owned: readonly string[] = [], last: string | null = null, pool: RuleCardDef[] = RULE_CARDS): RuleCardDef | null {
  if (day < RULES.firstDay) return null;
  const fixed = dayDef(day)?.ruleCards.map(id => pool.find(c => c.id === id)).find((c): c is RuleCardDef => !!c);
  if (fixed) return fixed;
  let ok = pool.filter(c => ruleEligible(c, day, owned));
  if (ok.length > 1) ok = ok.filter(c => c.id !== last);
  const total = ok.reduce((n, c) => n + (c.weight ?? 1), 0);
  if (!ok.length || total <= 0) return null;
  let r = rng() * total;
  for (const c of ok) { r -= c.weight ?? 1; if (r < 0) return c; }
  return ok[ok.length - 1];
}

/** Something the card may judge: a person on foot at the booth, or a vehicle passing the road checkpoint. */
export type RuleSubject =
  | { on: 'foot'; identity: Identity; admitted: boolean }
  | { on: 'road'; vehicle: VehicleKind; searched: boolean };

/** Does the card say this person on foot must be turned away? */
export function ruleRefuses(c: RuleCardDef | null, id: Identity): boolean {
  if (!c) return false;
  const r = c.rule;
  if (r.kind === 'refuse') return r.countries.includes(id.passport.country);
  if (r.kind === 'needItem') return (!r.countries || r.countries.includes(id.passport.country)) && !id.items.some(i => i.kind === r.item);
  return false;
}

/** 'kept' or 'broken' when the card covers `s`, null when it has nothing to say about it. */
export function judgeRule(c: RuleCardDef | null, s: RuleSubject): 'kept' | 'broken' | null {
  if (!c) return null;
  if (s.on === 'foot') return ruleRefuses(c, s.identity) ? (s.admitted ? 'broken' : 'kept') : null;
  if (c.rule.kind !== 'search' || !c.rule.vehicles.includes(s.vehicle)) return null;
  return s.searched ? 'kept' : 'broken';
}
