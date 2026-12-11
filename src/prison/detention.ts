import type { Unit } from '../sim/units';
import { onMap } from '../sim/units';
import { findPath, type Pt } from '../sim/pathfinding';
import { HOSTILE, unitFaction } from '../combat/factions';
import { canFight, type Combat } from '../combat/combat';
import { isAlive } from '../combat/health';
import { PRISON, freeCell, cellOf, doorOutside, doorInside, cellFront, cellSpot, updateDoors, type Prison, type Cell } from './prison';

/**
 * Detainment: someone hostile knocked out by non-lethal force is cuffed by a ranger or guard and
 * walked to a free prison cell. The door shuts behind them and they stay. With every cell taken,
 * nobody is taken in: they are left where they fell.
 *
 *   toPrisoner  the escort walks over to the person on the ground
 *   cuffing     kneels and cuffs them (PRISON.cuffTime); they get up, cuffed
 *   toPrison    leads them to the prison entrance, the prisoner one step behind
 *   inside      both walk the corridor to the cell; the cell door slides open
 *   locking     the prisoner steps in, the door slides shut
 *   leaving     the escort walks back out and is free for orders again
 *
 * Escorts are busy (`busy = 'escort'`): they can't be selected and don't fight until they are done.
 */
export type JobStage = 'toPrisoner' | 'cuffing' | 'toPrison' | 'inside' | 'locking' | 'leaving';
export interface Job { prisoner: number; escort: number; cell: number; stage: JobStage; t: number; repath: number; route: Pt[] }

export interface Detention { prison: Prison; jobs: Job[]; jailed: number }
export const createDetention = (prison: Prison): Detention => ({ prison, jobs: [], jailed: 0 });

const REPATH = 0.5;      // s between path updates while walking to the prisoner
const REACH = 6;         // px of gap at which the escort can cuff
const ARRIVE = 3;        // px: close enough to a scripted waypoint

/** Knocked out (non-lethal), alive, an enemy of the wardens, and not yet in a cell. */
export const isDetainable = (c: Combat, u: Unit): boolean =>
  onMap(u) && isAlive(u) && !!u.down && !canFight(c, u) && HOSTILE.warden.includes(unitFaction(u)) && u.captive !== 'jailed';

/** A ranger or guard who could take someone in: armed, on foot, standing, and not busy. */
export const canEscort = (c: Combat, u: Unit): boolean =>
  c.arms.has(u.id) && onMap(u) && canFight(c, u) && !u.down && !u.busy;

/**
 * Start jobs for anyone detainable without one, while there are free cells. `preferred` maps a
 * prisoner to the unit that knocked them out: that one takes them in if it can, otherwise the nearest.
 */
export function assignJobs(d: Detention, c: Combat, units: Unit[], preferred: Map<number, number> = new Map()) {
  const taken = new Set(d.jobs.map(j => j.prisoner));
  for (const p of units) {
    if (taken.has(p.id) || !isDetainable(c, p)) continue;
    const cell = freeCell(d.prison);
    if (!cell) return; // full: they stay where they fell
    const pref = units.find(u => u.id === preferred.get(p.id));
    const escort = pref && canEscort(c, pref) ? pref : nearest(units.filter(u => canEscort(c, u)), p);
    if (!escort) return;
    cell.reserved = p.id;
    escort.busy = 'escort'; escort.selected = false; escort.boarding = null; escort.path = [];
    const a = c.arms.get(escort.id); if (a) { a.target = null; a.auto = false; }
    d.jobs.push({ prisoner: p.id, escort: escort.id, cell: cell.index, stage: p.captive === 'cuffed' ? 'toPrison' : 'toPrisoner', t: 0, repath: 0, route: [] });
    taken.add(p.id);
  }
}

function nearest(list: Unit[], to: Unit): Unit | undefined {
  let best: Unit | undefined, bd = Infinity;
  for (const u of list) { const d = Math.hypot(u.x - to.x, u.y - to.y); if (d < bd) { bd = d; best = u; } }
  return best;
}

/** Step `u` straight toward `to` at `speed`; true once it is there. */
function stepTo(u: Unit, to: Pt, speed: number, dt: number): boolean {
  const dx = to.x - u.x, dy = to.y - u.y, d = Math.hypot(dx, dy);
  if (d <= ARRIVE) { u.x = to.x; u.y = to.y; u.speedNow = 0; return true; }
  const s = Math.min(d, speed * dt);
  u.x += dx / d * s; u.y += dy / d * s; u.heading = Math.atan2(dy, dx); u.speedNow = speed;
  u.gaitPhase += Math.PI * s / 14;
  return false;
}
/** Walk a scripted route (inside the building, off the pathfinding grid); true at its end. */
function walkRoute(u: Unit, route: Pt[], dt: number): boolean {
  while (route.length && stepTo(u, route[0], PRISON.walkSpeed, dt)) route.shift();
  return route.length === 0;
}
/** Keep the prisoner one step behind the escort, facing them. */
function follow(p: Unit, e: Unit, dt: number) {
  const back = e.r + p.r + PRISON.leadGap;
  const tx = e.x - Math.cos(e.heading) * back, ty = e.y - Math.sin(e.heading) * back;
  const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
  const s = Math.min(d, Math.max(e.speedNow, 20) * 1.3 * dt);
  if (d > 0.01) { p.x += dx / d * s; p.y += dy / d * s; p.gaitPhase += Math.PI * s / 14; }
  p.speedNow = s / dt;
  p.heading = Math.atan2(e.y - p.y, e.x - p.x);
}

/** Drop a job whose escort can't carry on; the prisoner stays where they are and gets a new escort. */
function abandon(d: Detention, j: Job, byId: Map<number, Unit>) {
  const cell = d.prison.cells[j.cell];
  if (cell.reserved === j.prisoner) cell.reserved = null;
  cell.doorOpen = false;
  const e = byId.get(j.escort);
  if (e) { e.busy = undefined; e.scripted = false; }
  const p = byId.get(j.prisoner);
  if (p) p.scripted = false;
}

/** Advance every job and the doors. Call after combat and before unit movement. */
export function updateDetention(d: Detention, c: Combat, units: Unit[], dt: number, preferred?: Map<number, number>) {
  const byId = new Map(units.map(u => [u.id, u]));
  updateDoors(d.prison, dt);
  d.jobs = d.jobs.filter(j => {
    const e = byId.get(j.escort), p = byId.get(j.prisoner), cell: Cell = d.prison.cells[j.cell];
    if (!p || !isAlive(p)) { abandon(d, j, byId); return false; }
    if (!e || !isAlive(e) || !onMap(e) || !canFight(c, e)) { abandon(d, j, byId); return false; }
    switch (j.stage) {
      case 'toPrisoner': {
        const gap = Math.hypot(p.x - e.x, p.y - e.y) - e.r - p.r;
        if (gap <= REACH) { e.path = []; e.heading = Math.atan2(p.y - e.y, p.x - e.x); j.stage = 'cuffing'; j.t = PRISON.cuffTime; break; }
        j.repath -= dt;
        if (j.repath <= 0 || !e.path.length) { e.path = findPath(e.x, e.y, e.r, p.x, p.y) ?? []; e.bestD = Infinity; e.noProg = 0; j.repath = REPATH; }
        break;
      }
      case 'cuffing':
        e.path = [];
        j.t -= dt;
        if (j.t <= 0) {
          p.captive = 'cuffed';
          const to = doorOutside(d.prison.layout);
          e.path = findPath(e.x, e.y, e.r, to.x, to.y) ?? [];
          e.bestD = Infinity; e.noProg = 0;
          j.stage = 'toPrison';
        }
        break;
      case 'toPrison': {
        p.captive = 'cuffed';
        follow(p, e, dt);
        const to = doorOutside(d.prison.layout);
        if (Math.hypot(e.x - to.x, e.y - to.y) <= 10) {
          e.path = []; e.scripted = true; p.scripted = true;
          j.route = [doorInside(d.prison.layout), cellFront(j.cell, d.prison.layout)];
          cell.doorOpen = true;
          j.stage = 'inside';
        } else if (!e.path.length) { e.path = findPath(e.x, e.y, e.r, to.x, to.y) ?? []; e.bestD = Infinity; e.noProg = 0; }
        break;
      }
      case 'inside': {
        const there = walkRoute(e, j.route, dt);
        follow(p, e, dt);
        if (there && cell.door >= 1) { e.heading = Math.PI / 2; j.route = [cellSpot(j.cell, d.prison.layout)]; j.stage = 'locking'; }
        break;
      }
      case 'locking': {
        if (j.route.length) { if (walkRoute(p, j.route, dt)) { p.heading = -Math.PI / 2; cell.doorOpen = false; } break; }
        if (cell.door <= 0) {
          cell.occupant = p.id; cell.reserved = null;
          p.captive = 'jailed'; d.jailed++;
          j.route = [doorInside(d.prison.layout), doorOutside(d.prison.layout)];
          j.stage = 'leaving';
        }
        break;
      }
      case 'leaving':
        if (walkRoute(e, j.route, dt)) { e.scripted = false; e.busy = undefined; return false; }
        break;
    }
    return true;
  });
  assignJobs(d, c, units, preferred);
}

/** The cell a prisoner is in, or headed for. */
export const prisonerCell = (d: Detention, id: number) => cellOf(d.prison, id);
