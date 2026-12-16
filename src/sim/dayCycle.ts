/**
 * The border's day: at the end of the shift clock the crossing shuts (no more arrivals, the line and the
 * booth are turned back north), and when the next day starts the map is reset: the travellers, drivers
 * and climbers of yesterday are gone, the queue is empty, and the staff are back at their posts.
 * Pure game logic, no Phaser: the scene calls these at the right moments.
 */
import { type Unit, type Role, isVehicle } from './units';
import type { Checkpoint } from './checkpoint';
import type { Traffic } from './traffic';
import type { Climbers } from './climbers';
import type { Combat } from '../combat/combat';
import type { Detention } from '../prison/detention';
import type { Idle } from '../idle/idle';

export const DAY_CYCLE = {
  windDown: 12, // s after the clock runs out for the people turned back to walk off before the report
};

/** Where someone starts the day: their post, their spot in town, or where they were hired or bought. */
export interface Home { x: number; y: number; heading: number }

/** Roles that stay on the map from day to day and go back home each morning. */
const RESIDENT: readonly Role[] = ['player', 'enemy', 'inspector', 'officer', 'citizen'];
/** Roles that only come for the day: they are cleared off the map each morning. */
const VISITOR: readonly Role[] = ['traveller', 'motorist'];

/** Note the home of every resident not seen before (call once at the start and whenever units arrive). */
export function recordHomes(homes: Map<number, Home>, units: Unit[]) {
  for (const u of units) if (RESIDENT.includes(u.role) && !homes.has(u.id) && u.vehicle === null)
    homes.set(u.id, { x: u.x, y: u.y, heading: u.heading });
}

/**
 * The clock has run out: nobody else arrives on foot or by road, the booth closes, and everyone in
 * line or at the booth is turned back north. Returns how many were turned back.
 */
export function closeBorder(cp: Checkpoint, traffic: Traffic): number {
  cp.shut = true; cp.closed = true;
  traffic.shut = true;
  const sent = cp.current !== null ? [cp.current, ...cp.line] : [...cp.line];
  for (const id of sent) {
    const tr = cp.travellers.get(id);
    if (!tr) continue;
    tr.stage = 'turnedBack'; tr.outcome = 'sentBack'; tr.checkT = 0; tr.tries = 0; tr.retry = 0; tr.target = null;
    tr.awaiting = false; tr.hint = undefined;
  }
  cp.turnedBack += sent.length;
  cp.current = null; cp.line = [];
  return sent.length;
}

/** People of the day still walking about (turned back, leaving, in line): the wind-down ends early once there are none. */
export const visitorsAbout = (units: Unit[]) =>
  units.filter(u => u.role === 'traveller' && u.hp > 0 && !u.down && !u.captive).length;

export interface DayWorld {
  units: Unit[]; checkpoint: Checkpoint; traffic: Traffic; climbers: Climbers;
  combat: Combat; detention: Detention; idle: Idle;
}

/**
 * A new day: clear yesterday's travellers, drivers, cars and climbers off the map (prisoners, the
 * fallen and anyone being taken in stay where they are), empty the queue and the road, reopen the
 * crossing, and send every resident back to their home. Returns the ids taken off the map.
 */
export function resetDay(w: DayWorld, homes: Map<number, Home>): number[] {
  const { units, checkpoint: cp, traffic: t } = w;
  const held = new Set(w.detention.jobs.map(j => j.prisoner));
  const keep = (u: Unit) => u.captive !== undefined || u.hp <= 0 || held.has(u.id);
  const carIds = new Set(t.cars.map(c => c.id));
  const goes = (u: Unit) => (VISITOR.includes(u.role) || carIds.has(u.id) || (u.vehicle !== null && carIds.has(u.vehicle))) && !keep(u);
  const removed = units.filter(goes).map(u => u.id);
  const gone = new Set(removed);
  for (let i = units.length - 1; i >= 0; i--) if (gone.has(units[i].id)) units.splice(i, 1);

  // the foot crossing: an empty line, the booth open, arrivals back on
  for (const id of [...cp.travellers.keys()]) if (gone.has(id)) cp.travellers.delete(id);
  cp.line = []; cp.current = null; cp.closed = false; cp.shut = false;
  cp.spawnT = 2 + cp.rnd() * 4; // the first traveller of the day turns up soon
  cp.inspectorNav = { target: null, retry: 0 };

  // the road: no cars, the staff back in their hut
  t.cars = []; t.pending = []; t.convoyLeft = 0; t.shut = false;
  t.officerNav = { target: null, retry: 0, hut: 'in' }; t.guardNav = { target: null, retry: 0, hut: 'in' };
  if (t.opts.spawnEvery) t.spawnT = t.opts.spawnEvery[0] / 2 + t.rnd() * t.opts.spawnEvery[0] / 2;

  w.climbers.groups = [];
  w.idle.units.clear();
  for (const a of w.combat.arms.values()) Object.assign(a, { target: null, auto: false, post: null, returning: false, burstLeft: 0, aim: 0 });
  w.combat.stagger.clear();

  // residents: out of any vehicle and back home (those busy taking someone in finish the job first)
  const byId = new Map(units.map(u => [u.id, u]));
  for (const v of units) {
    if (!isVehicle(v) || !v.crew.length || !homes.has(v.id)) continue;
    for (const id of v.crew) { const p = byId.get(id); if (p) p.vehicle = null; }
    v.crew = []; v.engine = 'off'; v.engineT = 0; v.unload = false;
  }
  for (const u of units) {
    const h = homes.get(u.id);
    if (!h || u.busy || u.captive || u.hp <= 0 || u.vehicle !== null) continue;
    Object.assign(u, { x: h.x, y: h.y, heading: h.heading, path: [], speedNow: 0, stuck: 0, noProg: 0, boarding: null, boardTries: 0 });
    u.face = undefined; u.speedMul = 1; u.slowMul = 1; u.waitingFor = null; u.waitT = 0;
    if (u.stamina) u.stamina.active = false;
  }
  return removed;
}
