import type { Unit } from '../sim/units';
import { onMap, layerOf } from '../sim/units';
import { findPath, canStand, type Pt } from '../sim/pathfinding';
import { HOSTILE, unitFaction } from '../combat/factions';
import { canFight, type Combat } from '../combat/combat';
import { isAlive } from '../combat/health';
import { TS, STAFF_X, WALL_Y0 } from '../config';
import { PRISON, freeCell, cellOf, doorOutside, doorInside, cellFront, cellSpot, updateDoors, type Prison, type Cell } from './prison';

/**
 * Escort jobs: a ranger or guard takes someone somewhere.
 *
 * detain: someone knocked out is cuffed and walked to a free prison cell; the door shuts and they stay.
 *   toPrisoner  the escort walks over to the person on the ground
 *   cuffing     cuffs them (PRISON.cuffTime); they get up, cuffed
 *   toPrison    leads them to the prison entrance, the prisoner one step behind
 *   inside      both walk the corridor to the cell; the cell door slides open
 *   locking     the prisoner steps in, the door slides shut
 *   leaving     the escort walks back out
 *
 * deport: someone knocked out, or someone in a cell, is taken north of the wall and let go there; a
 * migrant then walks home (`released` tells the caller who).
 *   from the ground: toPrisoner, cuffing, then toDrop
 *   from a cell:     toPrison (to the entrance), inside (to the cell, door opens), fetch (the prisoner
 *                    steps out), out (both walk back out; the door shuts), then toDrop
 *   toDrop           leads them to DEPORT_SPOT and lets them go
 *
 * Escorts are busy (`busy = 'escort'`): they can't be selected and don't fight until they are done.
 * They remember where they stood (the combat post), so they walk back there afterwards.
 *
 * Who is taken in on their own: DETENTION.auto (everyone, while a cell is free). A migrant on the way
 * to a cell can still be deported instead (the radial menu), until they are inside the building. With
 * the prison full they stay on the ground until the player picks Deport or a cell frees up.
 */
export type JobKind = 'detain' | 'deport';
export type JobStage = 'toPrisoner' | 'cuffing' | 'toPrison' | 'inside' | 'locking' | 'leaving' | 'fetch' | 'out' | 'toDrop';
export interface Job { kind: JobKind; prisoner: number; escort: number; cell: number; stage: JobStage; t: number; repath: number; route: Pt[] }

export interface Detention { prison: Prison; jobs: Job[]; jailed: number; deported: number }
export const createDetention = (prison: Prison): Detention => ({ prison, jobs: [], jailed: 0, deported: 0 });

export const DETENTION = {
  /** Taken to prison without an order (while there is a free cell). The radial menu can still send a
   *  migrant north instead (Deport) until they are inside the prison. */
  auto: (_u: Unit) => true,
  /** Prefer guards for jobs the player orders (they are the ones who handle people at the border). */
  preferType: 'guard' as Unit['type'],
};

const REPATH = 0.5;      // s between path updates while walking to the prisoner
const REACH = 6;         // px of gap at which the escort can cuff
const ARRIVE = 3;        // px: close enough to a scripted waypoint

/** Where deported people are let go: just north of the staff gate, so guards take them out that way. */
export const DEPORT_SPOT: Pt = (() => {
  for (let r = 0; r < 6; r++) for (let dx = -r; dx <= r; dx++) for (const dy of [-r, r]) {
    const x = (STAFF_X + dx) * TS + TS / 2, y = (WALL_Y0 - 2 + dy) * TS + TS / 2;
    if (y < WALL_Y0 * TS && canStand(x, y, 10)) return { x, y };
  }
  return { x: STAFF_X * TS + TS / 2, y: (WALL_Y0 - 2) * TS + TS / 2 };
})();

/** Knocked out (non-lethal), alive, an enemy of the wardens, and not yet in a cell. */
export const isDetainable = (c: Combat, u: Unit): boolean =>
  onMap(u) && isAlive(u) && !!u.down && !canFight(c, u) && HOSTILE.warden.includes(unitFaction(u)) && u.captive !== 'jailed';

/** A ranger or guard who could take someone in: armed, on foot, standing, and not busy. */
export const canEscort = (c: Combat, u: Unit): boolean =>
  c.arms.has(u.id) && onMap(u) && canFight(c, u) && !u.down && !u.busy;

export const jobFor = (d: Detention, prisonerId: number) => d.jobs.find(j => j.prisoner === prisonerId);

function nearest(list: Unit[], to: Pt): Unit | undefined {
  let best: Unit | undefined, bd = Infinity;
  for (const u of list) { const d = Math.hypot(u.x - to.x, u.y - to.y); if (d < bd) { bd = d; best = u; } }
  return best;
}
/** The escort for a player's order: the nearest free guard, else the nearest free ranger. */
function pickEscort(c: Combat, units: Unit[], at: Pt): Unit | undefined {
  const free = units.filter(u => canEscort(c, u));
  return nearest(free.filter(u => u.type === DETENTION.preferType), at) ?? nearest(free, at);
}

function startJob(d: Detention, c: Combat, kind: JobKind, p: Unit, escort: Unit, cell: Cell | undefined, stage: JobStage) {
  escort.busy = 'escort'; escort.selected = false; escort.boarding = null; escort.path = [];
  const a = c.arms.get(escort.id);
  if (a) { a.target = null; a.auto = false; if (!a.post) a.post = { x: escort.x, y: escort.y }; a.returning = false; }
  if (kind === 'detain' && cell) cell.reserved = p.id;
  d.jobs.push({ kind, prisoner: p.id, escort: escort.id, cell: cell?.index ?? -1, stage, t: 0, repath: 0, route: [] });
}

/**
 * Start jobs for anyone detainable without one, while there are free cells (only those DETENTION.auto
 * allows). `preferred` maps a prisoner to the unit that knocked them out: that one takes them in if it
 * can, otherwise the nearest.
 */
export function assignJobs(d: Detention, c: Combat, units: Unit[], preferred: Map<number, number> = new Map()) {
  for (const p of units) {
    if (jobFor(d, p.id) || !isDetainable(c, p) || !DETENTION.auto(p)) continue;
    const cell = freeCell(d.prison);
    if (!cell) return; // full: they stay where they fell
    const pref = units.find(u => u.id === preferred.get(p.id));
    const escort = pref && canEscort(c, pref) ? pref : nearest(units.filter(u => canEscort(c, u)), p);
    if (!escort) return;
    startJob(d, c, 'detain', p, escort, cell, p.captive === 'cuffed' ? 'toPrison' : 'toPrisoner');
  }
}

/** Why `p` can't be taken to prison now, or null if they can. */
export function detainBlocked(d: Detention, c: Combat, units: Unit[], p: Unit): string | null {
  if (!isDetainable(c, p)) return 'They are not down';
  const j = jobFor(d, p.id);
  if (j) return j.kind === 'detain' ? 'Already on the way to a cell' : 'Already being deported';
  if (!freeCell(d.prison)) return 'The prison is full';
  if (!units.some(u => canEscort(c, u))) return 'No free guard or ranger';
  return null;
}
/** Order someone knocked out taken to prison. Returns why not, or null when a guard is on the way. */
export function orderDetain(d: Detention, c: Combat, units: Unit[], p: Unit): string | null {
  const why = detainBlocked(d, c, units, p);
  if (why) return why;
  startJob(d, c, 'detain', p, pickEscort(c, units, p)!, freeCell(d.prison)!, p.captive === 'cuffed' ? 'toPrison' : 'toPrisoner');
  return null;
}

/** Why `p` can't be deported now, or null if they can: knocked out on the ground, or in a cell. */
/** A job taking them to a cell that has not reached the building yet: it can turn into a deport. */
export const redirectable = (j: Job | undefined) => !!j && j.kind === 'detain' && (j.stage === 'toPrisoner' || j.stage === 'cuffing' || j.stage === 'toPrison');

export function deportBlocked(d: Detention, c: Combat, units: Unit[], p: Unit): string | null {
  const inCell = p.captive === 'jailed' && !!cellOf(d.prison, p.id);
  const j = jobFor(d, p.id);
  if (j && !redirectable(j)) return j.kind === 'deport' ? 'Already being deported' : 'Already being locked up';
  if (j) return null; // on the way to a cell: the same guard takes them north instead
  if (!inCell && !isDetainable(c, p)) return 'They are not down';
  if (!units.some(u => canEscort(c, u))) return 'No free guard or ranger';
  return null;
}
/** Order `p` taken north of the wall and let go. Returns why not, or null when a guard is on the way. */
export function orderDeport(d: Detention, c: Combat, units: Unit[], p: Unit): string | null {
  const why = deportBlocked(d, c, units, p);
  if (why) return why;
  const j = jobFor(d, p.id);
  if (j) { // redirect: drop the cell, head for the staff gate instead
    const cell = d.prison.cells[j.cell];
    if (cell && cell.reserved === p.id) cell.reserved = null;
    j.kind = 'deport'; j.cell = -1;
    if (j.stage === 'toPrison') { j.stage = 'toDrop'; const e = units.find(u => u.id === j.escort); if (e) e.path = []; }
    return null;
  }
  const cell = p.captive === 'jailed' ? cellOf(d.prison, p.id) : undefined;
  startJob(d, c, 'deport', p, pickEscort(c, units, p)!, cell, cell ? 'toPrison' : p.captive === 'cuffed' ? 'toDrop' : 'toPrisoner');
  return null;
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
/** Path the escort to `to` (pathfinding, outside); true once there. */
function pathTo(e: Unit, to: Pt): boolean {
  if (Math.hypot(e.x - to.x, e.y - to.y) <= 10) { e.path = []; return true; }
  if (!e.path.length) { e.path = findPath(e.x, e.y, e.r, to.x, to.y, layerOf(e)) ?? []; e.bestD = Infinity; e.noProg = 0; }
  return false;
}

/** Let someone go: on their feet, no cuffs, out of the fight's books. */
function release(c: Combat, p: Unit) {
  p.captive = undefined; p.down = false; p.scripted = false; p.faction = undefined; p.slowMul = 1; p.speedMul = 1; p.path = [];
  c.resist.delete(p.id); c.stagger.delete(p.id);
}

/** Drop a job whose escort can't carry on; the prisoner stays where they are. */
function abandon(d: Detention, j: Job, byId: Map<number, Unit>) {
  const cell = d.prison.cells[j.cell];
  if (cell) {
    if (cell.reserved === j.prisoner) cell.reserved = null;
    cell.doorOpen = false;
  }
  const e = byId.get(j.escort);
  if (e) { e.busy = undefined; e.scripted = false; }
  const p = byId.get(j.prisoner);
  if (p) {
    p.scripted = false;
    // abandoned halfway out of a cell: back inside, door shut behind them
    if (cell && cell.occupant === j.prisoner && j.kind === 'deport') { const s = cellSpot(cell.index, d.prison.layout); p.x = s.x; p.y = s.y; p.scripted = true; }
  }
}

/**
 * Advance every job and the doors. Call after combat and before unit movement. Returns the ids of
 * people let go north of the wall this tick (deported), so the caller can send migrants home.
 */
export function updateDetention(d: Detention, c: Combat, units: Unit[], dt: number, preferred?: Map<number, number>): number[] {
  const byId = new Map(units.map(u => [u.id, u]));
  const released: number[] = [];
  const L = d.prison.layout;
  updateDoors(d.prison, dt);
  d.jobs = d.jobs.filter(j => {
    const e = byId.get(j.escort), p = byId.get(j.prisoner), cell: Cell | undefined = d.prison.cells[j.cell];
    if (!p || !isAlive(p)) { abandon(d, j, byId); return false; }
    if (!e || !isAlive(e) || !onMap(e) || !canFight(c, e)) { abandon(d, j, byId); return false; }
    switch (j.stage) {
      case 'toPrisoner': {
        const gap = Math.hypot(p.x - e.x, p.y - e.y) - e.r - p.r;
        if (gap <= REACH) { e.path = []; e.heading = Math.atan2(p.y - e.y, p.x - e.x); j.stage = 'cuffing'; j.t = PRISON.cuffTime; break; }
        j.repath -= dt;
        if (j.repath <= 0 || !e.path.length) { e.path = findPath(e.x, e.y, e.r, p.x, p.y, layerOf(e)) ?? []; e.bestD = Infinity; e.noProg = 0; j.repath = REPATH; }
        break;
      }
      case 'cuffing':
        e.path = [];
        j.t -= dt;
        if (j.t <= 0) { p.captive = 'cuffed'; j.stage = j.kind === 'detain' ? 'toPrison' : 'toDrop'; }
        break;
      case 'toPrison': {
        if (j.kind === 'detain') { p.captive = 'cuffed'; follow(p, e, dt); }
        if (pathTo(e, doorOutside(L))) {
          e.scripted = true; if (j.kind === 'detain') p.scripted = true;
          j.route = [doorInside(L), cellFront(j.cell, L)];
          cell!.doorOpen = true;
          j.stage = 'inside';
        }
        break;
      }
      case 'inside': {
        const there = walkRoute(e, j.route, dt);
        if (j.kind === 'detain') follow(p, e, dt);
        if (there && cell!.door >= 1) {
          e.heading = Math.PI / 2;
          j.route = [j.kind === 'detain' ? cellSpot(j.cell, L) : cellFront(j.cell, L)];
          if (j.kind === 'deport') p.captive = 'cuffed';
          j.stage = j.kind === 'detain' ? 'locking' : 'fetch';
        }
        break;
      }
      case 'locking': {
        if (j.route.length) { if (walkRoute(p, j.route, dt)) { p.heading = -Math.PI / 2; cell!.doorOpen = false; } break; }
        if (cell!.door <= 0) {
          cell!.occupant = p.id; cell!.reserved = null;
          p.captive = 'jailed'; d.jailed++;
          j.route = [doorInside(L), doorOutside(L)];
          j.stage = 'leaving';
        }
        break;
      }
      case 'leaving':
        if (walkRoute(e, j.route, dt)) { e.scripted = false; e.busy = undefined; return false; }
        break;
      case 'fetch': {
        // the escort steps aside along the corridor; the prisoner comes out to the front of the cell
        const aside = { x: cellFront(j.cell, L).x + (j.cell > 0 ? -TS * 0.7 : TS * 0.7), y: cellFront(j.cell, L).y };
        const e1 = stepTo(e, aside, PRISON.walkSpeed, dt);
        const p1 = walkRoute(p, j.route, dt);
        if (e1 && p1) {
          cell!.occupant = null; cell!.doorOpen = false;
          j.route = [doorInside(L), doorOutside(L)];
          j.stage = 'out';
        }
        break;
      }
      case 'out': {
        const there = walkRoute(e, j.route, dt);
        follow(p, e, dt);
        if (there) { e.scripted = false; p.scripted = false; p.down = true; j.stage = 'toDrop'; }
        break;
      }
      case 'toDrop': {
        p.captive = 'cuffed';
        follow(p, e, dt);
        if (pathTo(e, DEPORT_SPOT)) {
          release(c, p);
          d.deported++;
          released.push(p.id);
          e.busy = undefined;
          return false;
        }
        break;
      }
    }
    return true;
  });
  assignJobs(d, c, units, preferred);
  return released;
}

/** The cell a prisoner is in, or headed for. */
export const prisonerCell = (d: Detention, id: number) => cellOf(d.prison, id);
