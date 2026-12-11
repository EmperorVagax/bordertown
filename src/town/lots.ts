/**
 * The town's ruined lots. Each ruin can have a garage built on it; a garage sells jeeps, which roll out
 * onto the nearest open ground by its door. Money goes through the economy (`purchase`). Pure game
 * logic, no Phaser or DOM: the scene draws garages and opens the radial menu.
 */
import { TS } from '../config';
import { world, type Building } from '../world/map';
import { canStand } from '../sim/pathfinding';
import { makeUnit, nextId, type Unit } from '../sim/units';
import { TYPES } from '../sim/templates';
import { canAfford, formatMoney, transact, type Economy } from '../economy/economy';

export const PRICES_TOWN = { garage: 100, jeep: 150 };

export interface Lot { index: number; b: Building; garage: boolean }
export interface Town { lots: Lot[] }

/** Every ruin on the map, as an empty lot. */
export function createTown(buildings: Building[] = world.buildings): Town {
  return { lots: buildings.filter(b => b.kind === 'ruin').map((b, index) => ({ index, b, garage: false })) };
}

/** The lot under world point (x, y), padded by `pad` px; null if none. */
export function lotAt(town: Town, x: number, y: number, pad = 0): Lot | null {
  return town.lots.find(({ b }) => x >= b.x * TS - pad && x <= (b.x + b.w) * TS + pad && y >= b.y * TS - pad && y <= (b.y + b.h) * TS + pad) ?? null;
}

/** Why this can't be bought now (shown on the greyed-out option), or null when it can. */
const needMoney = (eco: Economy, cost: number) => (canAfford(eco, cost) ? null : `Not enough money: ${formatMoney(cost)} needed.`);

export const garageBlocked = (eco: Economy, lot: Lot): string | null => (lot.garage ? 'Already a garage.' : needMoney(eco, PRICES_TOWN.garage));

/** Build a garage on a ruin. Returns a message for the player. */
export function buildGarage(eco: Economy, lot: Lot): string {
  const why = garageBlocked(eco, lot);
  if (why) return why;
  transact(eco, -PRICES_TOWN.garage, 'purchase', { at: lotCenter(lot), note: 'garage' });
  lot.garage = true;
  return 'Garage built. Tap it to buy a jeep.';
}

export const lotCenter = (lot: Lot) => ({ x: (lot.b.x + lot.b.w / 2) * TS, y: (lot.b.y + lot.b.h / 2) * TS });

/**
 * Where a new jeep parks: the nearest spot to the lot's middle, just outside its walls, where a jeep fits
 * and no one is standing. Null when there is no room.
 */
export function jeepSpot(lot: Lot, units: Unit[]): { x: number; y: number } | null {
  const r = TYPES.jeep.r, c = lotCenter(lot), { b } = lot;
  let best: { x: number; y: number } | null = null, bd = Infinity;
  for (let cy = b.y - 3; cy <= b.y + b.h + 2; cy++) for (let cx = b.x - 3; cx <= b.x + b.w + 2; cx++) {
    const x = cx * TS + TS / 2, y = cy * TS + TS / 2, d = Math.hypot(x - c.x, y - c.y);
    if (d >= bd || !canStand(x, y, r, 'vehicle')) continue;
    if (units.some(u => u.vehicle === null && Math.hypot(u.x - x, u.y - y) < u.r + r + 2)) continue;
    best = { x, y }; bd = d;
  }
  return best;
}

export function jeepBlocked(eco: Economy, lot: Lot, units: Unit[]): string | null {
  if (!lot.garage) return 'Build a garage first.';
  return needMoney(eco, PRICES_TOWN.jeep) ?? (jeepSpot(lot, units) ? null : 'No room outside the garage.');
}

/** Buy a jeep at a garage: it appears parked by the garage, ready for rangers to board. */
export function buyJeep(eco: Economy, lot: Lot, units: Unit[]): { msg: string; jeep: Unit | null } {
  const why = jeepBlocked(eco, lot, units);
  if (why) return { msg: why, jeep: null };
  const at = jeepSpot(lot, units)!;
  transact(eco, -PRICES_TOWN.jeep, 'purchase', { at, note: 'jeep' });
  const jeep = { ...makeUnit(nextId(units), 'jeep', at.x, at.y), heading: at.y < lotCenter(lot).y ? 0 : Math.PI };
  units.push(jeep);
  return { msg: 'Jeep ready by the garage.', jeep };
}
