import { cellOf, cellCenter, isBlockedCell } from '../world/map';
import { canStand, findPath, freeCellsNear, type Pt } from './pathfinding';
import { TYPES, type UnitType } from './templates';

export { TYPES, type UnitType } from './templates';

export interface Unit {
  id: number; type: UnitType; r: number; speed: number; hp: number; maxHp: number;
  x: number; y: number; heading: number; path: Pt[]; selected: boolean; stuck: number;
  speedNow: number;   // current forward speed (px/s), ramps with accel
  gaitPhase: number;  // advances pi per footstep
  stepSide: 1 | -1;   // which foot is down (alternates)
  stepped: boolean;   // true for the update in which a foot landed
  bestD: number; noProg: number; // progress watchdog for the current waypoint
}

export function createUnits(): Unit[] {
  const units: Unit[] = [];
  let id = 1;
  const spawn = (type: UnitType, cx: number, cy: number) => {
    const t = TYPES[type];
    units.push({ id: id++, type, r: t.r, speed: t.speed, hp: t.hp, maxHp: t.hp,
      x: cellCenter(cx), y: cellCenter(cy), heading: -Math.PI / 2, path: [], selected: false, stuck: 0,
      speedNow: 0, gaitPhase: 0, stepSide: 1, stepped: false, bestD: Infinity, noProg: 0 });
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
    u.stuck = 0; u.bestD = Infinity; u.noProg = 0;
  }
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function nextWaypoint(u: Unit) { u.path.shift(); u.bestD = Infinity; u.noProg = 0; }

/** Instant-steering movement (vehicles). */
function moveDirect(u: Unit, dt: number) {
  const wp = u.path[0];
  const dx = wp.x - u.x, dy = wp.y - u.y, d = Math.hypot(dx, dy);
  const step = u.speed * dt;
  if (d <= Math.max(step, u.path.length === 1 ? 2 : 6)) {
    if (canStand(wp.x, wp.y, u.r)) { u.x = wp.x; u.y = wp.y; }
    nextWaypoint(u);
    return;
  }
  const vx = dx / d * step, vy = dy / d * step;
  const ox = u.x, oy = u.y;
  if (canStand(u.x + vx, u.y + vy, u.r)) { u.x += vx; u.y += vy; }
  else if (canStand(u.x + vx, u.y, u.r)) u.x += vx;
  else if (canStand(u.x, u.y + vy, u.r)) u.y += vy;
  u.speedNow = step / dt;
  u.stuck = Math.hypot(u.x - ox, u.y - oy) < step * 0.2 ? u.stuck + dt : 0;
  if (u.stuck > 1.2) { u.path = []; u.stuck = 0; }
  u.heading += wrap(Math.atan2(dy, dx) - u.heading) * Math.min(1, dt * 10);
}

/**
 * Walking movement (people): turns at a limited rate, only walks forward once roughly
 * facing the target, ramps speed up with acceleration, and pulses speed with each footstep.
 */
function moveWalk(u: Unit, dt: number) {
  const t = TYPES[u.type];
  const wp = u.path[0];
  const isLast = u.path.length === 1;
  const dx = wp.x - u.x, dy = wp.y - u.y, d = Math.hypot(dx, dy);
  if (!isLast && d <= 8) { nextWaypoint(u); return; }          // passing a waypoint: just aim at the next one
  if (isLast && d <= Math.max(u.speedNow * dt, 1)) {           // arriving: settle exactly, never a visible jump
    if (canStand(wp.x, wp.y, u.r)) { u.x = wp.x; u.y = wp.y; }
    nextWaypoint(u);
    return;
  }
  // turn toward the waypoint, limited rate
  const want = wrap(Math.atan2(dy, dx) - u.heading);
  u.heading = wrap(u.heading + clamp(want, -t.turnRate * dt, t.turnRate * dt));
  // slow down (to ~0 past 90 degrees off) while not facing the way we need to go
  const facing = Math.max(0, Math.cos(wrap(Math.atan2(dy, dx) - u.heading)));
  const target = u.speed * facing * facing;
  u.speedNow = u.speedNow < target
    ? Math.min(target, u.speedNow + t.accel * dt)
    : Math.max(target, u.speedNow - t.accel * 3 * dt);
  // each footstep: speed dips as the foot lands, peaks mid-stride
  const gaitMul = 1 - t.gait + t.gait * Math.abs(Math.sin(u.gaitPhase));
  const step = u.speedNow * gaitMul * dt;
  const vx = Math.cos(u.heading) * step, vy = Math.sin(u.heading) * step;
  const ox = u.x, oy = u.y;
  if (canStand(u.x + vx, u.y + vy, u.r)) { u.x += vx; u.y += vy; }
  else if (canStand(u.x + vx, u.y, u.r)) u.x += vx;
  else if (canStand(u.x, u.y + vy, u.r)) u.y += vy;
  const moved = Math.hypot(u.x - ox, u.y - oy);
  const before = Math.floor(u.gaitPhase / Math.PI);
  u.gaitPhase += (moved / t.stride) * Math.PI;
  if (Math.floor(u.gaitPhase / Math.PI) > before) { u.stepped = true; u.stepSide = u.stepSide === 1 ? -1 : 1; }
  // watchdogs: jammed against something, or circling a waypoint we cannot reach
  if (u.speedNow > 5) u.stuck = moved < step * 0.2 ? u.stuck + dt : 0;
  if (u.stuck > 1.2) { u.path = []; u.stuck = 0; return; }
  if (d < u.bestD - 1) { u.bestD = d; u.noProg = 0; } else u.noProg += dt;
  if (u.noProg > 3) nextWaypoint(u);
}

export function updateUnits(units: Unit[], dt: number): void {
  for (const u of units) {
    u.stepped = false;
    if (!u.path.length) { u.speedNow = 0; continue; }
    if (TYPES[u.type].steer === 'heading') moveWalk(u, dt); else moveDirect(u, dt);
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
