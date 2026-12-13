/**
 * Migrants who go over the border wall instead of through the gate: one with a ladder (and friends),
 * or one with a rope. They run up to a stretch of wall away from the checkpoint, set up their gear,
 * climb (scripted, with a `lift` so they are drawn over the wall) and drop down on the town side, where
 * they become ordinary fleeing migrants (see checkpoint.ts: guards and soldiers treat them as fair game).
 * Pure game logic, no Phaser: ClimbLayer draws the ladder and rope from this state.
 */
import { TS, W, WALL_Y0 } from '../config';
import { cellCenter, isBlockedCell } from '../world/map';
import { makeUnit, nextId, TRAVELLER_TYPES, type Unit } from './units';
import { walkTo, standing, type Checkpoint, type Traveller } from './checkpoint';
import { steer, newUnstick, nearestStand, type Unstick } from './unstick';
import { generateIdentity } from './papers';
import { TRAVELLER_BEHAVIORS, FLEE } from './travellerBehaviors';
import { CLIMB_EVENTS, type ClimbEvent, type ClimbEventId } from './climbEvents';

/** Wall columns that may be used: well clear of the booth, guard houses, staff gate, footpath and road gate. */
export const CLIMB_COLUMNS: [number, number][] = [[3, 21], [39, 60]];
/** World y of the wall's north face, and where a climber stands to start, and where they land. */
export const WALL_TOP = WALL_Y0 * TS;
export const FOOT_Y = WALL_TOP - 12;
export const LAND_Y = (WALL_Y0 + 2) * TS + 12;
const LEAVE_GEAR = 6; // s the ladder / rope stays up after the last person is over
const GIVE_UP = 40; // s: members who still have not reached the wall are released as plain fugitives

export type ClimberPhase = 'run' | 'wait' | 'up' | 'landed';
export interface Climber { id: number; slot: number; spot: { x: number; y: number }; unstick: Unstick; phase: ClimberPhase; t: number; nav: { target: { x: number; y: number } | null; retry: number } }
export interface ClimbGroup {
  event: ClimbEvent;
  cx: number;               // wall column
  x: number;                // world x of the ladder / rope
  phase: 'approach' | 'setup' | 'climb' | 'done';
  t: number;                // s since the group started
  setupT: number;           // s spent placing the gear
  placed: boolean;          // ladder leaning on the wall / rope hanging over it
  carrierId: number;
  members: Climber[];
}
export interface Climbers { groups: ClimbGroup[] }
export const createClimbers = (): Climbers => ({ groups: [] });

/** Where member `slot` waits at the foot of the wall (slot 0 is at the ladder / rope itself). */
export const slotSpot = (x: number, slot: number) => ({ x: x + (slot % 2 ? 9 : slot ? -9 : 0), y: FOOT_Y - Math.ceil(slot / 2) * 16 });

/** Where a climber is, `k` (0..1) of the way through the climb: up the north face, then over and down. */
export function climbPose(ev: ClimbEvent, x: number, k: number): { x: number; y: number; lift: number } {
  k = Math.max(0, Math.min(1, k));
  if (k < ev.upFrac) { const a = k / ev.upFrac; return { x, y: FOOT_Y + (WALL_TOP + 4 - FOOT_Y) * a, lift: ev.lift * a }; }
  const j = (k - ev.upFrac) / (1 - ev.upFrac);
  return { x, y: WALL_TOP + 4 + (LAND_Y - WALL_TOP - 4) * j, lift: ev.lift * (1 - j * j) };
}

/** A wall column whose cells north and south of the wall are open, picked with `rnd`; null if none. */
export function pickColumn(rnd: () => number): number | null {
  const ok: number[] = [];
  for (const [a, b] of CLIMB_COLUMNS) for (let cx = a; cx <= Math.min(b, W - 2); cx++) {
    let free = true;
    for (let dx = -1; dx <= 1; dx++) for (const cy of [WALL_Y0 - 2, WALL_Y0 - 1, WALL_Y0 + 2, WALL_Y0 + 3]) if (isBlockedCell(cx + dx, cy)) free = false;
    if (free) ok.push(cx);
  }
  return ok.length ? ok[Math.floor(rnd() * ok.length) % ok.length] : null;
}

/** Register `u` with the checkpoint as a traveller who is on the wall (shows in the info panel). */
function registerClimber(cp: Checkpoint, u: Unit): Traveller {
  const tr: Traveller = { id: u.id, stage: 'climbing', checkTime: 0, checkT: 0, target: null, retry: 0, tries: 0,
    identity: generateIdentity(cp.rnd, cp.opts.today, { ...cp.opts.papers, ...TRAVELLER_BEHAVIORS.fleeing.papers }),
    seen: 0, outcome: null, reasons: ['Crossed the wall illegally'], behavior: 'fleeing', impatience: 0, patience: 120, unstick: newUnstick() };
  cp.travellers.set(u.id, tr);
  return tr;
}

/** From here they are ordinary fleeing migrants: sprint for the south edge, fair game for the Warden's people. */
function startRun(cp: Checkpoint, u: Unit) {
  const tr = cp.travellers.get(u.id);
  if (tr) { tr.stage = 'fleeing'; tr.target = null; }
  u.scripted = false; u.lift = 0; u.path = [];
  u.faction = 'fugitive'; u.speedMul = FLEE.speedMul;
}

/**
 * Start an event: its people appear at the north edge above a wall column and sprint to the wall.
 * Returns the group, or null when there is no usable wall or the arrival spot is busy.
 */
export function startClimb(cl: Climbers, cp: Checkpoint, units: Unit[], id: ClimbEventId, rnd: () => number = Math.random): ClimbGroup | null {
  const ev: ClimbEvent = CLIMB_EVENTS[id];
  const cx = pickColumn(rnd);
  if (cx === null) return null;
  const x = cellCenter(cx);
  // the arrival spots and waiting spots may fall on a tree or rock: use the nearest place a person can stand
  const spots = Array.from({ length: ev.people }, (_, i) => nearestStand(x + (i % 2 ? 14 : i ? -14 : 0), cellCenter(0) + Math.floor((i + 1) / 2) * 20, 9));
  if (spots.some(s => units.some(u => Math.hypot(u.x - s.x, u.y - s.y) < u.r * 2 + 12))) return null;
  const members: Climber[] = spots.map((s, slot) => {
    const type = TRAVELLER_TYPES[Math.floor(rnd() * TRAVELLER_TYPES.length) % TRAVELLER_TYPES.length];
    const u = makeUnit(nextId(units), type, s.x, s.y, 'traveller');
    u.heading = Math.PI / 2; u.speedMul = FLEE.speedMul;
    units.push(u); registerClimber(cp, u);
    const sp = slotSpot(x, slot);
    return { id: u.id, slot, spot: nearestStand(sp.x, sp.y, u.r), unstick: newUnstick(), phase: 'run', t: 0, nav: { target: null, retry: 0 } };
  });
  const g: ClimbGroup = { event: ev, cx, x, phase: 'approach', t: 0, setupT: 0, placed: false, carrierId: members[0].id, members };
  cl.groups.push(g);
  return g;
}

/** One tick. Call after `updateCheckpoint` and before `updateUnits`. */
export function updateClimbers(cl: Climbers, cp: Checkpoint, units: Unit[], dt: number) {
  const byId = new Map(units.map(u => [u.id, u]));
  for (const g of cl.groups) {
    g.t += dt;
    const ev = g.event;
    for (const m of g.members) {
      const u = byId.get(m.id);
      if (!u || m.phase === 'landed') continue;
      if (u.hp <= 0 || u.down) { m.phase = 'landed'; u.scripted = false; u.lift = 0; continue; } // dropped out
      if (m.phase === 'run') {
        walkTo(u, m.nav, steer(u, m.unstick, m.spot, dt, cp.rnd), dt); // detours round trees and rocks that snag it
        const at = standing(u, m.spot);
        if (at || g.t > GIVE_UP) { m.phase = 'wait'; u.speedMul = 1; u.heading = -Math.PI / 2; if (!at) { startRun(cp, u); m.phase = 'landed'; } }
      }
    }
    if (g.phase === 'approach') {
      const carrier = g.members.find(m => m.id === g.carrierId);
      if (!carrier || carrier.phase !== 'run') g.phase = 'setup';
    }
    if (g.phase === 'setup') {
      g.setupT += dt;
      if (g.setupT >= ev.setupT) { g.placed = true; g.phase = 'climb'; g.t = 0; }
    }
    if (g.phase === 'climb') {
      // each person goes up once they are at the foot and the one before has had a head start
      for (const m of g.members) {
        const u = byId.get(m.id);
        if (!u || m.phase === 'landed') continue;
        if (m.phase === 'wait' && g.t >= m.slot * ev.stagger) { m.phase = 'up'; m.t = 0; u.scripted = true; u.path = []; u.speedNow = 0; u.heading = -Math.PI / 2; }
        if (m.phase !== 'up') continue;
        m.t += dt;
        const p = climbPose(ev, g.x, m.t / ev.climbT);
        u.x = p.x; u.y = p.y; u.lift = p.lift;
        if (m.t >= ev.climbT) { m.phase = 'landed'; u.x = g.x + (m.slot % 2 ? 6 : m.slot ? -6 : 0); u.y = LAND_Y; startRun(cp, u); u.heading = Math.PI / 2; }
      }
    }
    if (g.phase !== 'done' && g.members.every(m => m.phase === 'landed')) { g.phase = 'done'; g.t = 0; }
  }
  cl.groups = cl.groups.filter(g => g.phase !== 'done' || g.t < LEAVE_GEAR);
}
