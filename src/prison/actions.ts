import type { Unit } from '../sim/units';
import type { Combat } from '../combat/combat';
import { orderDeport, orderDetain, deportBlocked, detainBlocked, type Detention } from './detention';

/**
 * What the player can do with someone who is down or locked up. Each action is one entry: when it
 * shows (`shows`), why it can't be picked right now (`blocked`, shown greyed out), and what it does
 * (`run`, returns a line for a toast). The radial menu is built from these lists, so release, execute,
 * transfer, ... are one entry each.
 */
export interface CaptiveContext { det: Detention; combat: Combat; units: Unit[] }
export interface CaptiveAction {
  id: string;
  label: string;
  icon: string;
  shows: (ctx: CaptiveContext, u: Unit) => boolean;
  blocked: (ctx: CaptiveContext, u: Unit) => string | null;
  run: (ctx: CaptiveContext, u: Unit) => string;
}

const DEPORT: CaptiveAction = {
  id: 'deport', label: 'Deport', icon: '⇧',
  shows: (_c, u) => u.role === 'traveller', // migrants: taken north of the wall and let go; they walk home
  blocked: (c, u) => deportBlocked(c.det, c.combat, c.units, u),
  run: (c, u) => orderDeport(c.det, c.combat, c.units, u) ?? 'A guard will take them north of the wall and let them go.',
};

const DETAIN: CaptiveAction = {
  id: 'detain', label: 'Detain', icon: '⛓',
  shows: () => true,
  blocked: (c, u) => detainBlocked(c.det, c.combat, c.units, u),
  run: (c, u) => orderDetain(c.det, c.combat, c.units, u) ?? 'A guard will cuff them and take them to a cell.',
};

/** Someone knocked out on the ground. */
export const DOWNED_ACTIONS: CaptiveAction[] = [DEPORT, DETAIN];
/** Someone locked in a prison cell. Release, execute, ... go here later. */
export const CELL_ACTIONS: CaptiveAction[] = [DEPORT];

/** The actions that show for `u`, each with why it is blocked (null when it can be picked). */
export const actionsFor = (list: CaptiveAction[], ctx: CaptiveContext, u: Unit) =>
  list.filter(a => a.shows(ctx, u)).map(a => ({ action: a, blocked: a.blocked(ctx, u) }));
