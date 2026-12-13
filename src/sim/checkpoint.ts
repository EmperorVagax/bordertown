/**
 * The border checkpoint: travellers arrive from the north, wait in line behind the stop line, are
 * called forward one at a time to the inspector's booth, get their paperwork checked (a few seconds,
 * different per person) and then walk on through the gate into town.
 * Pure game logic, no Phaser: the scene draws the booth, stop line and progress bar from this state.
 */
import { TS, H, FOOT_X, BOOTH_X, BOOTH_Y, CHECK_Y, STOP_LINE_Y, PEN } from '../config';
import { penSlots, penEntrance } from './queuePen';
import { cellCenter } from '../world/map';
import { findPath, type Pt } from './pathfinding';
import { makeUnit, nextId, TRAVELLER_TYPES, type Unit } from './units';
import { generateIdentity, forgeries, DEFAULT_PAPERS, GAME_DATE, type Identity, type PapersOptions, type GameDate } from './papers';
import { steer, type Unstick } from './unstick';
import { inspect } from './inspection';
import { TRAVELLER_BEHAVIORS, FLEE, type TravellerBehaviorId, type TravellerBehavior } from './travellerBehaviors';

export type Stage = 'queue' | 'called' | 'checking' | 'leaving' | 'turnedBack' | 'fleeing' | 'caught' | 'gone' | 'climbing';

export interface Traveller {
  id: number;
  stage: Stage;
  checkTime: number; // s the inspector needs for this person's papers
  checkT: number;    // s spent checking so far
  target: Pt | null; // where we last sent them
  retry: number;     // s until we may re-plan a path to `target`
  tries: number;     // re-plans while leaving (gives up and despawns when stuck for good)
  identity: Identity; // passport and items
  seen: number;      // 0..1 how much of their papers the inspector has gone through (revealed to the player)
  outcome: Outcome | null;
  reasons: string[]; // why they were denied
  behavior: TravellerBehaviorId; // how they act (see travellerBehaviors.ts)
  unstick?: Unstick; // set for wall climbers: detours round obstacles that snag them (see unstick.ts)
}

/**
 * How their crossing ended: let in, refused (papers), sent back because the booth closed on them,
 * or refused and ran for it: got away (`escaped`) or was stopped (`caught`).
 */
export type Outcome = 'admitted' | 'denied' | 'sentBack' | 'escaped' | 'caught' | 'deported';
export interface CheckResult { id: number; admit: boolean; reasons: string[]; forged: boolean }

export interface CheckpointOptions {
  maxQueue: number;              // most people who can wait in the pen (capped by the pen's size)
  spawnEvery: [number, number];  // s between arrivals (random in range); each arrival is a group
  groupSize: [number, number];   // people per arrival, whole numbers (random in range)
  groupGap: number;              // s between the members of a group walking in
  checkTime: [number, number];   // s per check (random in range)
  papers: PapersOptions;         // how travellers' papers are generated
  catchChance: number;           // 0..1 chance the inspector spots a forgery (wrong photo, seal or issue date)
  today: GameDate;               // the in-game date the inspector checks expiry against
}

// arrivals are irregular: small groups, sometimes two close together, sometimes a lull
export const DEFAULT_OPTIONS: CheckpointOptions = { maxQueue: 30, spawnEvery: [4, 14], groupSize: [1, 3], groupGap: 0.9, checkTime: [3, 7], papers: DEFAULT_PAPERS, catchChance: 0.6, today: GAME_DATE };

export interface Checkpoint {
  inspectorId: number;
  inspectorNav: { target: Pt | null; retry: number };
  travellers: Map<number, Traveller>;
  gone: Map<number, Traveller>;  // the last few who left the map, so their details can still be looked at
  line: number[];          // waiting, front first
  current: number | null;  // called forward or being checked
  spawnT: number;          // s until the next arrival
  groupLeft: number;       // more members of the current group still to walk in
  served: number;          // travellers cleared so far
  turnedBack: number;      // travellers sent back north (booth closed on them)
  deported: number;        // taken north of the wall by a guard and let go
  denied: number;          // travellers refused entry by the inspector
  escaped: number;         // refused travellers who ran for it and made it across
  caught: number;          // refused travellers who ran for it and were stopped
  closed: boolean;         // booth closed: nobody is called forward; the line waits
  gateK: number;           // footpath gate at the stop line: 0 down (closed) .. 1 up; follows `closed`
  opts: CheckpointOptions;
  rnd: () => number;
}

// travellers keep to the dirt footpath beside the road
const PATH_X = cellCenter(FOOT_X);
export const CHECK_SPOT: Pt = { x: PATH_X, y: cellCenter(CHECK_Y) };
export const INSPECTOR_SPOT: Pt = { x: cellCenter(BOOTH_X), y: cellCenter(CHECK_Y) };
export const SPAWN_SPOT: Pt = { x: PATH_X, y: cellCenter(0) };
export const EXIT_SPOT: Pt = { x: PATH_X, y: cellCenter(H - 1) };
/** Where someone who is turned back heads: north, on the grass beside the path, past the people in line. */
export const RETURN_SPOT: Pt = { x: cellCenter(BOOTH_X), y: cellCenter(0) };
/** The small boom across the footpath at the stop line, hinged on the booth side (world px). */
export const FOOT_GATE = { x: FOOT_X * TS + 1, y: STOP_LINE_Y * TS + 1, len: TS - 6 };
export const FOOT_GATE_SWING = 0.8; // s for a full swing

/** Waiting spots along the zig-zag pen, front first (0 = right behind the stop line). */
export const PEN_SLOTS: Pt[] = penSlots(PEN);
export const PEN_ENTRANCE: Pt = penEntrance(PEN);
/** Waiting spot `i` in the line (0 = right behind the stop line). */
export const queueSpot = (i: number): Pt => PEN_SLOTS[Math.min(i, PEN_SLOTS.length - 1)];

const GONE_KEPT = 20; // departed travellers remembered for the info panel
const ARRIVE = 3;   // px: close enough to a spot to count as standing on it
const between = (r: () => number, [a, b]: [number, number]) => a + r() * (b - a);
/** Time to the next arrival: skewed toward short gaps with an occasional long lull, so people come in clumps. */
const gap = (r: () => number, [a, b]: [number, number]) => a + Math.pow(r(), 1.6) * (b - a);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Sets up the checkpoint and adds its inspector to `units`. */
export function createCheckpoint(units: Unit[], opts: Partial<CheckpointOptions> = {}, rnd: () => number = Math.random): Checkpoint {
  const o = { ...DEFAULT_OPTIONS, ...opts };
  // the line can't be longer than the pen
  o.maxQueue = Math.max(1, Math.min(o.maxQueue, PEN_SLOTS.length));
  const insp = makeUnit(nextId(units), 'inspector', INSPECTOR_SPOT.x, INSPECTOR_SPOT.y, 'inspector');
  insp.heading = 0; // faces the lane
  units.push(insp);
  return { inspectorId: insp.id, inspectorNav: { target: null, retry: 0 }, travellers: new Map(), gone: new Map(), line: [], current: null, spawnT: 1, groupLeft: 0, served: 0, turnedBack: 0, denied: 0, escaped: 0, caught: 0, deported: 0, closed: false, gateK: 1, opts: o, rnd };
}

/** Send `u` to `p` (re-plans only when the target changes, or when it got pushed off and stopped). */
export function walkTo(u: Unit, tr: { target: Pt | null; retry: number }, p: Pt, dt: number) {
  const changed = !tr.target || tr.target.x !== p.x || tr.target.y !== p.y;
  tr.retry -= dt;
  const off = Math.hypot(u.x - p.x, u.y - p.y) > ARRIVE;
  if (changed || (!u.path.length && off && tr.retry <= 0)) {
    tr.target = p; tr.retry = 1;
    u.path = off ? findPath(u.x, u.y, u.r, p.x, p.y) ?? [] : [];
    u.stuck = 0; u.bestD = Infinity; u.noProg = 0;
  }
}

export const standing = (u: Unit, p: Pt) => !u.path.length && Math.hypot(u.x - p.x, u.y - p.y) <= ARRIVE;

/** Turn a standing person toward `a` at their walking turn rate. */
export function face(u: Unit, a: number, dt: number) {
  const d = wrap(a - u.heading), step = 3 * dt;
  u.heading = wrap(u.heading + Math.max(-step, Math.min(step, d)));
}

/**
 * One tick of the checkpoint. Call before `updateUnits` each frame. Adds arriving travellers to
 * `units` and removes the ones that have walked off the map. Returns the ids cleared this tick.
 */
export function updateCheckpoint(cp: Checkpoint, units: Unit[], dt: number): CheckResult[] {
  const byId = new Map(units.map(u => [u.id, u]));
  const results: CheckResult[] = [];

  // the footpath gate swings toward down (closed) or up (open)
  const gs = dt / FOOT_GATE_SWING;
  cp.gateK = cp.closed ? Math.max(0, cp.gateK - gs) : Math.min(1, cp.gateK + gs);

  // arrivals: small groups from the north edge, one member at a time, while there is room in the line
  cp.spawnT -= dt;
  if (cp.spawnT <= 0) {
    const u = spawnTraveller(cp, units);
    if (u) {
      byId.set(u.id, u);
      if (cp.groupLeft === 0) { // first of a new group
        const [lo, hi] = cp.opts.groupSize;
        cp.groupLeft = Math.max(1, Math.round(lo + cp.rnd() * (hi - lo))) - 1;
      } else cp.groupLeft--;
      cp.spawnT = cp.groupLeft > 0 ? cp.opts.groupGap : gap(cp.rnd, cp.opts.spawnEvery);
    } else { cp.spawnT = 0.5; if (cp.line.length >= cp.opts.maxQueue) cp.groupLeft = 0; } // line full or someone in the way: look again shortly
  }

  // the line: everyone shuffles up to their spot
  cp.line.forEach((id, i) => walkTo(byId.get(id)!, cp.travellers.get(id)!, queueSpot(i), dt));

  // booth open and free, and the front of the line is standing at the stop line: call them forward
  if (!cp.closed && cp.current === null && cp.line.length) {
    const front = byId.get(cp.line[0])!;
    if (standing(front, queueSpot(0))) {
      cp.current = cp.line.shift()!;
      cp.travellers.get(cp.current)!.stage = 'called';
    }
  }

  const inspector = byId.get(cp.inspectorId);
  if (inspector) {
    walkTo(inspector, cp.inspectorNav, INSPECTOR_SPOT, dt); // back to the booth if someone shoved them
    if (standing(inspector, INSPECTOR_SPOT)) face(inspector, 0, dt);
  }

  // the one at the booth
  if (cp.current !== null) {
    const u = byId.get(cp.current)!, tr = cp.travellers.get(cp.current)!;
    walkTo(u, tr, CHECK_SPOT, dt);
    if (standing(u, CHECK_SPOT)) {
      tr.stage = 'checking';
      face(u, Math.PI, dt); // faces the booth
      if (!inspector || standing(inspector, INSPECTOR_SPOT)) tr.checkT += dt; // paused if the inspector got shoved away
      tr.seen = Math.max(tr.seen, Math.min(1, tr.checkT / tr.checkTime));
      if (tr.checkT >= tr.checkTime) {
        let v = inspect(tr.identity, cp.opts.today);
        const fake = forgeries(tr.identity, cp.opts.today);
        // the inspector only sometimes notices a forgery; the rest get through (the player can still spot them in the panel)
        if (v.admit && fake.length && cp.rnd() < cp.opts.catchChance) v = { admit: false, reasons: fake.map(f => `Forged papers: ${f}`) };
        tr.checkT = tr.checkTime; tr.seen = 1; tr.reasons = v.reasons; tr.tries = 0;
        if (v.admit) { tr.stage = 'leaving'; tr.outcome = 'admitted'; cp.served++; }
        else if (TRAVELLER_BEHAVIORS[tr.behavior].onDenied === 'flee') { // runs for it, south across the border
          tr.stage = 'fleeing'; tr.outcome = 'denied'; cp.denied++; tr.target = null;
          u.faction = 'fugitive'; u.speedMul = FLEE.speedMul;
        }
        else { tr.stage = 'turnedBack'; tr.outcome = 'denied'; cp.denied++; } // back to their own country
        cp.current = null;
        results.push({ id: u.id, admit: v.admit, reasons: v.reasons, forged: fake.length > 0 });
      }
    } else if (tr.stage === 'checking') tr.stage = 'called'; // pushed off the spot: walk back, then carry on
  }

  // cleared: on through the gate and down the path; gone once they reach the south edge.
  // turned back: back north to their own country; gone at the north edge.
  for (const tr of cp.travellers.values()) {
    if (tr.stage === 'fleeing') {
      const u = byId.get(tr.id);
      if (!u) continue;
      if (u.down || u.hp <= 0) {                        // stopped: knocked down (or worse); they stay where they fell
        tr.stage = 'caught'; tr.outcome = 'caught'; cp.caught++; u.speedMul = 1; u.path = [];
        continue;
      }
      walkTo(u, tr, tr.unstick ? steer(u, tr.unstick, EXIT_SPOT, dt, cp.rnd) : EXIT_SPOT, dt);
      if (Math.hypot(u.x - EXIT_SPOT.x, u.y - EXIT_SPOT.y) <= 12) {
        tr.outcome = 'escaped'; cp.escaped++;
        cp.travellers.delete(tr.id); tr.stage = 'gone'; cp.gone.set(tr.id, tr);
        if (cp.gone.size > GONE_KEPT) cp.gone.delete(cp.gone.keys().next().value!);
        const i = units.indexOf(u);
        if (i >= 0) units.splice(i, 1);
      }
      continue;
    }
    if (tr.stage !== 'leaving' && tr.stage !== 'turnedBack') continue;
    const u = byId.get(tr.id)!;
    const dest = tr.stage === 'leaving' ? EXIT_SPOT : RETURN_SPOT;
    const hadPath = u.path.length > 0;
    walkTo(u, tr, dest, dt);
    if (!hadPath && u.path.length) tr.tries++;
    if (Math.hypot(u.x - dest.x, u.y - dest.y) <= 12 || tr.tries > 6) {
      cp.travellers.delete(tr.id);
      tr.stage = 'gone'; cp.gone.set(tr.id, tr);
      if (cp.gone.size > GONE_KEPT) cp.gone.delete(cp.gone.keys().next().value!);
      const i = units.indexOf(u);
      if (i >= 0) units.splice(i, 1);
    }
  }
  return results;
}

/**
 * A new traveller at the north edge, joining the back of the line. `behavior` picks how they act
 * (see travellerBehaviors.ts). Returns the unit, or null when the line is full or someone stands
 * on the arrival spot.
 */
export function spawnTraveller(cp: Checkpoint, units: Unit[], behavior: TravellerBehaviorId = 'normal'): Unit | null {
  const spawnFree = units.every(u => Math.hypot(u.x - SPAWN_SPOT.x, u.y - SPAWN_SPOT.y) > u.r * 2 + 12);
  if (cp.line.length >= cp.opts.maxQueue || !spawnFree) return null;
  const type = TRAVELLER_TYPES[Math.floor(cp.rnd() * TRAVELLER_TYPES.length) % TRAVELLER_TYPES.length];
  const u = makeUnit(nextId(units), type, SPAWN_SPOT.x, SPAWN_SPOT.y, 'traveller');
  u.heading = Math.PI / 2;
  units.push(u);
  const b: TravellerBehavior = TRAVELLER_BEHAVIORS[behavior];
  const papers = { ...cp.opts.papers, ...b.papers };
  cp.travellers.set(u.id, { id: u.id, stage: 'queue', checkTime: between(cp.rnd, cp.opts.checkTime), checkT: 0, target: null, retry: 0, tries: 0,
    identity: generateIdentity(cp.rnd, cp.opts.today, papers), seen: 0, outcome: null, reasons: [], behavior });
  cp.line.push(u.id);
  return u;
}

/**
 * A traveller who was taken north of the wall and let go (deported) walks back to their own country.
 * Returns false if they are not one of ours.
 */
export function sendHome(cp: Checkpoint, id: number): boolean {
  const tr = cp.travellers.get(id);
  if (!tr) return false;
  tr.stage = 'turnedBack'; tr.outcome = 'deported'; tr.target = null; tr.tries = 0; tr.retry = 0;
  cp.deported++;
  return true;
}

/**
 * Close or reopen the booth. Closing cancels a check in progress: that traveller is sent back north.
 * The people in line stay and wait for it to open again. Returns the id of anyone turned back.
 */
export function toggleCheckpoint(cp: Checkpoint): { closed: boolean; turnedBack: number | null } {
  cp.closed = !cp.closed;
  let sent: number | null = null;
  if (cp.closed && cp.current !== null) {
    const tr = cp.travellers.get(cp.current)!;
    tr.stage = 'turnedBack'; tr.outcome = 'sentBack'; tr.checkT = 0; tr.tries = 0;
    sent = cp.current; cp.current = null; cp.turnedBack++;
  }
  return { closed: cp.closed, turnedBack: sent };
}

/** Is world point (x, y) on the booth, within `pad` px? For taps. */
export function hitBooth(x: number, y: number, pad: number): boolean {
  const x0 = BOOTH_X * TS, y0 = BOOTH_Y * TS;
  return x >= x0 - pad && x <= x0 + TS + pad && y >= y0 - pad && y <= y0 + 2 * TS + pad;
}

/** A traveller on the map or recently gone, by unit id. */
export const travellerById = (cp: Checkpoint, id: number): Traveller | undefined => cp.travellers.get(id) ?? cp.gone.get(id);

/** Their place in line, 1 = next to be called; 0 when not waiting. */
export const placeInLine = (cp: Checkpoint, id: number): number => cp.line.indexOf(id) + 1;

/** The check in progress: who, and how far along (0..1). */
export function checkProgress(cp: Checkpoint): { id: number; k: number } | null {
  if (cp.current === null) return null;
  const tr = cp.travellers.get(cp.current)!;
  return tr.stage === 'checking' ? { id: tr.id, k: Math.min(1, tr.checkT / tr.checkTime) } : null;
}
