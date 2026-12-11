import { cellOf, cellCenter, isBlockedCell } from '../world/map';
import { canStand, findPath, freeCellsNear, type Pt } from './pathfinding';

export type UnitType = 'ranger' | 'jeep';
export const TYPES: Record<UnitType, { name: string; r: number; speed: number; hp: number }> = {
  ranger: { name: 'Ranger', r: 9, speed: 95, hp: 100 },
  jeep: { name: 'Jeep', r: 14, speed: 170, hp: 180 },
};

export interface Unit {
  id: number; type: UnitType; r: number; speed: number; hp: number; maxHp: number;
  x: number; y: number; heading: number; path: Pt[]; selected: boolean; stuck: number;
}

export function createUnits(): Unit[] {
  const units: Unit[] = [];
  let id = 1;
  const spawn = (type: UnitType, cx: number, cy: number) => {
    const t = TYPES[type];
    units.push({ id: id++, type, r: t.r, speed: t.speed, hp: t.hp, maxHp: t.hp,
      x: cellCenter(cx), y: cellCenter(cy), heading: -Math.PI / 2, path: [], selected: false, stuck: 0 });
  };
  for (let i = 0; i < 6; i++) spawn('ranger', 24 + i, 24);
  spawn('jeep', 38, 24);
  spawn('jeep', 40, 24);
  return units;
}

/** Send the given units toward (wx, wy); a group is spread over distinct free cells. */
export function orderMove(list: Unit[], wx: number, wy: number): void {
  if (!list.length) return;
  const cells = freeCellsNear(wx, wy, list.length);
  const pool = cells.slice();
  const sorted = list.slice().sort((a, b) => Math.hypot(a.x - wx, a.y - wy) - Math.hypot(b.x - wx, b.y - wy));
  const exact = list.length === 1 && !isBlockedCell(cellOf(wx), cellOf(wy));
  for (const u of sorted) {
    let bi = -1, bd = Infinity;
    pool.forEach((c, i) => {
      const d = Math.hypot(cellCenter(c[0]) - u.x, cellCenter(c[1]) - u.y);
      if (d < bd) { bd = d; bi = i; }
    });
    if (bi < 0) continue;
    const c = pool.splice(bi, 1)[0];
    const tx = exact ? wx : cellCenter(c[0]);
    const ty = exact ? wy : cellCenter(c[1]);
    u.path = findPath(u.x, u.y, u.r, tx, ty) ?? [];
    u.stuck = 0;
  }
}

export function updateUnits(units: Unit[], dt: number): void {
  for (const u of units) {
    if (!u.path.length) continue;
    const wp = u.path[0];
    const dx = wp.x - u.x, dy = wp.y - u.y, d = Math.hypot(dx, dy);
    const step = u.speed * dt;
    const isLast = u.path.length === 1;
    if (d <= Math.max(step, isLast ? 2 : 6)) {
      if (canStand(wp.x, wp.y, u.r)) { u.x = wp.x; u.y = wp.y; }
      u.path.shift();
      continue;
    }
    const vx = dx / d * step, vy = dy / d * step;
    const ox = u.x, oy = u.y;
    if (canStand(u.x + vx, u.y + vy, u.r)) { u.x += vx; u.y += vy; }
    else if (canStand(u.x + vx, u.y, u.r)) u.x += vx;
    else if (canStand(u.x, u.y + vy, u.r)) u.y += vy;
    u.stuck = Math.hypot(u.x - ox, u.y - oy) < step * 0.2 ? u.stuck + dt : 0;
    if (u.stuck > 1.2) { u.path = []; u.stuck = 0; }
    const da = Math.atan2(Math.sin(Math.atan2(dy, dx) - u.heading), Math.cos(Math.atan2(dy, dx) - u.heading));
    u.heading += da * Math.min(1, dt * 10);
  }
  for (let it = 0; it < 2; it++) {
    for (let i = 0; i < units.length; i++) for (let j = i + 1; j < units.length; j++) {
      const a = units[i], b = units[j];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01, min = a.r + b.r;
      if (d >= min) continue;
      const push = (min - d) / 2, nx = dx / d, ny = dy / d;
      const am = a.path.length > 0, bm = b.path.length > 0;
      const wa = am === bm ? 1 : am ? 0.3 : 1.7, wb = 2 - wa;
      const ax = a.x - nx * push * wa, ay = a.y - ny * push * wa;
      const bx = b.x + nx * push * wb, by = b.y + ny * push * wb;
      if (canStand(ax, ay, a.r)) { a.x = ax; a.y = ay; }
      if (canStand(bx, by, b.r)) { b.x = bx; b.y = by; }
    }
  }
}
