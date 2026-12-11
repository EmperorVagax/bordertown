/**
 * Hiring staff at Ranger HQ: tap the building, pick who to hire, pay, and they walk out the door.
 * Pure game logic (no Phaser or DOM); GameScene opens the radial menu with `hireOptions`.
 */
import { TS, HQ } from '../config';
import { cellCenter } from '../world/map';
import { freeCellsNear, type Pt } from './pathfinding';
import { makeUnit, nextId, type Unit, type UnitType } from './units';
import { canAfford, formatMoney, transact, type Economy } from '../economy/economy';

/** Who can be hired at HQ, and what they cost. Add an entry to offer another unit type. */
export const HIRES: { type: UnitType; label: string; icon: string; cost: number }[] = [
  { type: 'guard', label: 'Guard', icon: '👮', cost: 20 },
  { type: 'ranger', label: 'Soldier', icon: '🪖', cost: 50 },
];

/** Is world point (x, y) on the HQ building, give or take `pad` px? */
export function hitHq(x: number, y: number, pad = 0): boolean {
  const x0 = HQ.x * TS, y0 = HQ.y * TS;
  return x >= x0 - pad && x <= x0 + HQ.w * TS + pad && y >= y0 - pad && y <= y0 + HQ.h * TS + pad;
}

/** Middle of the HQ building in world px (where the menu opens and the money floats up). */
export const hqCenter = (): Pt => ({ x: (HQ.x + HQ.w / 2) * TS, y: (HQ.y + HQ.h / 2) * TS });

/** A free spot outside the HQ door that nobody is standing on. */
export function hireSpot(units: readonly Unit[]): Pt {
  const dx = cellCenter(HQ.door.cx), dy = cellCenter(HQ.door.cy);
  for (const [cx, cy] of freeCellsNear(dx, dy, 24, 'staff')) {
    const x = cellCenter(cx), y = cellCenter(cy);
    if (!units.some(u => u.vehicle === null && Math.hypot(u.x - x, u.y - y) < u.r * 2)) return { x, y };
  }
  return { x: dx, y: dy };
}

/** Why a hire can't happen right now (shown on the greyed-out option), or null if it can. */
export const hireBlocked = (eco: Economy, cost: number): string | null =>
  canAfford(eco, cost) ? null : `Not enough money: costs ${formatMoney(cost)}, you have ${formatMoney(eco.funds)}.`;

/**
 * Pay for and spawn a new unit of `type` outside HQ. Returns the new unit, or null if it isn't for
 * hire or the funds are short (nothing is charged then).
 */
export function hire(units: Unit[], eco: Economy, type: UnitType): Unit | null {
  const h = HIRES.find(o => o.type === type);
  if (!h || hireBlocked(eco, h.cost)) return null;
  const at = hireSpot(units);
  const u = makeUnit(nextId(units), type, at.x, at.y, 'player');
  u.heading = -Math.PI / 2; // facing the border
  units.push(u);
  const c = hqCenter();
  transact(eco, -h.cost, 'hire', { at: { x: c.x, y: c.y - 10 }, note: h.label });
  return u;
}
