/**
 * The border checkpoint: travellers arrive from the north, wait in line behind the stop line, are
 * called forward one at a time to the inspector's booth, get their paperwork checked (a few seconds,
 * different per person) and then walk on through the gate into town.
 * Pure game logic, no Phaser: the scene draws the booth, stop line and progress bar from this state.
 */
import { TS, H, GATE_X1, ZEBRA_Y, FOOT_X, BOOTH_X, BOOTH_Y, CHECK_Y, QUEUE_Y0, STOP_LINE_Y } from '../config';
import { cellCenter } from '../world/map';
import { findPath, type Pt } from './pathfinding';
import { makeUnit, nextId, TRAVELLER_TYPES, type Unit } from './units';
import { generateIdentity, forgeries, DEFAULT_PAPERS, GAME_DATE, type Identity, type PapersOptions, type GameDate } from './papers';
import { steer, type Unstick } from './unstick';
import { inspect } from './inspection';
import { inspectorCanSpot, makeWanted, makeWatchList, onWatchList, type Automation, type WatchEntry } from './manualChecks';
import { TRAVELLER_BEHAVIORS, FLEE, type TravellerBehaviorId, type TravellerBehavior } from './travellerBehaviors';

export type Stage = 'queue' | 'called' | 'checking' | 'leaving' | 'turnedBack' | 'fleeing' | 'caught' | 'gone' | 'climbing';

export interface Traveller {
  id: number;
  stage: Stage;
  checkTime: number; // s the inspector needs for this person's papers
  checkT: number;    // s spent checking so far
  target: Pt | null; // where we last sent them
  retry: number;     // s until we may re-plan a path to `target`
  leg?: number;      // turned-back walk: 1 to the zebra's west kerb, 2 across it, 3 off north
  tries: number;     // re-plans while leaving (gives up and despawns when stuck for good)
  identity: Identity; // passport and items
  seen: number;      // 0..1 how much of their papers the inspector has gone through (revealed to the player)
  outcome: Outcome | null;
  reasons: string[]; // why they were denied
  behavior: TravellerBehaviorId; // how they act (see travellerBehaviors.ts)
  impatience: number; // 0..1 how fed up they are with waiting in line; fills slowly while queued (see IMPATIENCE_TIME)
  patience: number;   // s of waiting it takes them to fill up
  awaiting?: boolean; // checked and waiting at the booth for the player's Approve / Deny (see `decide`)
  hint?: string[];    // what the inspector noticed wrong (forgeries only, and only sometimes); shown while awaiting
  unstick?: Unstick; // set for wall climbers: detours round obstacles that snag them (see unstick.ts)
}

/**
 * How their crossing ended: let in, refused (papers), sent back because the booth closed on them,
 * or refused and ran for it: got away (`escaped`) or was stopped (`caught`).
 */
export type Outcome = 'admitted' | 'denied' | 'sentBack' | 'escaped' | 'caught' | 'deported';
/** `legit`: the papers were in order (not expired, not forged), so the right call was to admit them. */
/** `wanted`: their name was on today's watch list. */
export interface CheckResult { id: number; admit: boolean; reasons: string[]; forged: boolean; legit: boolean; wanted: boolean }

export interface CheckpointOptions {
  maxQueue: number;              // waiting spots behind the stop line
  spawnEvery: [number, number];  // s between arrivals (random in range)
  checkTime: [number, number];   // s per check (random in range)
  papers: PapersOptions;         // how travellers' papers are generated
  catchChance: number;           // 0..1 chance the inspector spots a forgery (wrong photo, seal or issue date)
  judge: 'player' | 'auto';      // who makes the call: the player taps Approve / Deny (the inspector only hints), or the inspector decides alone
  today: GameDate;               // the in-game date the inspector checks expiry against
  wantedChance: number;          // 0..1 share of arrivals whose name is on the watch list
}

export const QUEUE_RUN = 9;
export const QUEUE_COLS = 5;
export const QUEUE_CAP = QUEUE_RUN * QUEUE_COLS;

// arrivals are sparse and irregular: sometimes two close together, sometimes a long quiet spell
export const DEFAULT_OPTIONS: CheckpointOptions = { maxQueue: QUEUE_CAP, spawnEvery: [6, 28], checkTime: [3, 7], papers: DEFAULT_PAPERS, catchChance: 0.6, judge: 'auto', today: GAME_DATE, wantedChance: 0.05 };

export interface Checkpoint {
  inspectorId: number;
  inspectorNav: { target: Pt | null; retry: number };
  travellers: Map<number, Traveller>;
  gone: Map<number, Traveller>;  // the last few who left the map, so their details can still be looked at
  line: number[];          // waiting, front first
  current: number | null;  // called forward or being checked
  spawnT: number;          // s until the next arrival
  flow: number;            // migrant flow multiplier (debug slider): 0 = nobody arrives, 1 = normal
  clock: number;           // s since the checkpoint opened: drives the slow ramp-up of arrivals
  served: number;          // travellers cleared so far
  turnedBack: number;      // travellers sent back north (booth closed on them)
  deported: number;        // taken north of the wall by a guard and let go
  denied: number;          // travellers refused entry by the inspector
  escaped: number;         // refused travellers who ran for it and made it across
  caught: number;          // refused travellers who ran for it and were stopped
  closed: boolean;         // booth closed: nobody is called forward; the line waits
  shut?: boolean;          // closed for the night (see dayCycle.ts): nobody new arrives
  gateK: number;           // footpath gate at the stop line: 0 down (closed) .. 1 up; follows `closed`
  opts: CheckpointOptions;
  rnd: () => number;
  watchList: WatchEntry[]; // today's names to stop (see manualChecks.ts)
  automated: Automation;   // manual checks the player has automated
}

// travellers keep to the dirt footpath beside the road
const PATH_X = cellCenter(FOOT_X);
export const CHECK_SPOT: Pt = { x: PATH_X, y: cellCenter(CHECK_Y) };
export const INSPECTOR_SPOT: Pt = { x: cellCenter(BOOTH_X), y: cellCenter(CHECK_Y) };
export const SPAWN_SPOT: Pt = { x: PATH_X, y: cellCenter(0) };
export const EXIT_SPOT: Pt = { x: PATH_X, y: cellCenter(H - 1) };
/** Where someone who is turned back heads: north, on the grass beside the path, past the people in line. */
export const RETURN_SPOT: Pt = { x: cellCenter(GATE_X1 + 1), y: cellCenter(0) };
/** People turned back cross the road on the zebra north of the line: west kerb, then east kerb, then off the map. */
export const ZEBRA_W: Pt = { x: PATH_X, y: cellCenter(ZEBRA_Y) };
export const ZEBRA_E: Pt = { x: cellCenter(GATE_X1 + 1), y: cellCenter(ZEBRA_Y) };
/** The small boom across the footpath at the stop line, hinged on the booth side (world px). */
export const FOOT_GATE = { x: FOOT_X * TS + 1, y: STOP_LINE_Y * TS + 1, len: TS - 6 };
export const FOOT_GATE_SWING = 0.8; // s for a full swing

/**
 * The line zigzags over five columns west of the stop line, nine spots each: up the footpath, back down
 * beside it, and so on, ending on a run that goes up. Both ends of the zigzag sit at the top of the pen, so new arrivals walk
 * along the open rows north of it to the back of the line.
 */

/** Waiting spot `i` in the line (0 = right behind the stop line). */
export const queueSpot = (i: number): Pt => {
  const col = Math.floor(i / QUEUE_RUN), j = i % QUEUE_RUN;
  const row = col % 2 === 0 ? QUEUE_Y0 - j : QUEUE_Y0 - (QUEUE_RUN - 1 - j); // even runs go north, odd runs come back south
  return { x: cellCenter(FOOT_X - col), y: cellCenter(row) };
};

/** Arrival ramp: the flow starts at RAMP_START of the base rate and climbs to RAMP_END over RAMP_TIME seconds. */
export const RAMP_START = 0.5, RAMP_END = 2, RAMP_TIME = 900;
export const arrivalRate = (cp: Checkpoint) => cp.shut ? 0 : cp.flow * (RAMP_START + (RAMP_END - RAMP_START) * Math.min(1, cp.clock / RAMP_TIME));
/** Typical seconds a migrant waits before their impatience bar is full (each person varies around it). */
export const IMPATIENCE_TIME: [number, number] = [90, 180];

const GONE_KEPT = 20; // departed travellers remembered for the info panel
const ARRIVE = 3;   // px: close enough to a spot to count as standing on it
const between = (r: () => number, [a, b]: [number, number]) => a + r() * (b - a);
/** Time to the next arrival: skewed toward short gaps with an occasional long lull, so people come in clumps. */
const gap = (r: () => number, [a, b]: [number, number]) => a + Math.pow(r(), 1.6) * (b - a);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Sets up the checkpoint and adds its inspector to `units`. */
export function createCheckpoint(units: Unit[], opts: Partial<CheckpointOptions> = {}, rnd: () => number = Math.random): Checkpoint {
  const o = { ...DEFAULT_OPTIONS, ...opts };
  // the line can't run off the top of the map
  o.maxQueue = Math.max(1, Math.min(o.maxQueue, QUEUE_CAP));
  const insp = makeUnit(nextId(units), 'inspector', INSPECTOR_SPOT.x, INSPECTOR_SPOT.y, 'inspector');
  insp.heading = 0; // faces the lane
  units.push(insp);
  return { inspectorId: insp.id, inspectorNav: { target: null, retry: 0 }, travellers: new Map(), gone: new Map(), line: [], current: null, spawnT: 1, flow: 1, clock: 0, served: 0, turnedBack: 0, denied: 0, escaped: 0, caught: 0, deported: 0, closed: false, gateK: 1, opts: o, rnd, watchList: makeWatchList(rnd), automated: new Set() };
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

  // arrivals: one at a time from the north edge, while there is room in the line
  cp.clock += dt;
  const rate = arrivalRate(cp);
  if (rate > 0) cp.spawnT -= dt * rate; // a higher flow counts the wait down faster
  if (rate > 0 && cp.spawnT <= 0) {
    const u = spawnTraveller(cp, units);
    if (u) { byId.set(u.id, u); cp.spawnT = gap(cp.rnd, cp.opts.spawnEvery); }
    else cp.spawnT = 0.5; // line full or someone in the way: look again shortly
  }

  // waiting wears people down: impatience creeps up while they stand in line (it just stays full once it is)
  const waiting = cp.current !== null && cp.travellers.get(cp.current)?.awaiting ? [...cp.line, cp.current] : cp.line;
  for (const id of waiting) { const tr = cp.travellers.get(id); if (tr) tr.impatience = Math.min(1, tr.impatience + dt / tr.patience); }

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
      // the player reads the papers themselves, so they are handed over in one go; the automatic inspector takes his time
      if (!inspector || standing(inspector, INSPECTOR_SPOT)) tr.checkT += cp.opts.judge === 'player' ? tr.checkTime : dt; // paused if the inspector got shoved away
      tr.seen = Math.max(tr.seen, Math.min(1, tr.checkT / tr.checkTime));
      if (tr.checkT >= tr.checkTime && !tr.awaiting) {
        tr.checkT = tr.checkTime; tr.seen = 1;
        if (cp.opts.judge === 'player') {
          // everything is on the panel now: the traveller waits (and gets more impatient) until the player decides
          tr.awaiting = true;
          // the inspector may notice what he reads himself; the photo, dates and watch list are the player's to check until automated
          const fake = inspectorCanSpot(cp.automated, tr.identity, cp.opts.today);
          if (fake.length && cp.rnd() < cp.opts.catchChance) tr.hint = fake;
        } else {
          let v = inspect(tr.identity, cp.opts.today);
          const fake = forgeries(tr.identity, cp.opts.today);
          // the inspector only sometimes notices a forgery; the rest get through (the player can still spot them in the panel)
          if (v.admit && fake.length && cp.rnd() < cp.opts.catchChance) v = { admit: false, reasons: fake.map(f => `Forged papers: ${f}`) };
          const listed = cp.automated.has('watchList') && onWatchList(cp.watchList, tr.identity.passport);
          if (v.admit && listed) v = { admit: false, reasons: [`On the watch list: ${listed.reason.toLowerCase()}`] };
          const r = resolve(cp, u, tr, v.admit, v.reasons);
          if (r) results.push(r);
        }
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
    let dest = EXIT_SPOT;
    if (tr.stage === 'turnedBack') { // via the zebra: west kerb, east kerb, then away north on the far side
      if (!tr.leg) tr.leg = 1;
      if (tr.leg === 1 && Math.hypot(u.x - ZEBRA_W.x, u.y - ZEBRA_W.y) <= 12) tr.leg = 2;
      if (tr.leg === 2 && Math.hypot(u.x - ZEBRA_E.x, u.y - ZEBRA_E.y) <= 12) tr.leg = 3;
      dest = tr.leg === 1 ? ZEBRA_W : tr.leg === 2 ? ZEBRA_E : RETURN_SPOT;
    }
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

/** Settle a checked traveller: let them in, send them back, or (if they are the type) watch them run for it. */
function resolve(cp: Checkpoint, u: Unit, tr: Traveller, admit: boolean, reasons: string[]): CheckResult {
  const fake = forgeries(tr.identity, cp.opts.today);
  const wanted = !!onWatchList(cp.watchList, tr.identity.passport);
  const legit = inspect(tr.identity, cp.opts.today).admit && fake.length === 0 && !wanted;
  tr.checkT = tr.checkTime; tr.seen = 1; tr.reasons = reasons; tr.tries = 0; tr.awaiting = false; tr.hint = undefined;
  if (admit) { tr.stage = 'leaving'; tr.outcome = 'admitted'; cp.served++; }
  else if (TRAVELLER_BEHAVIORS[tr.behavior].onDenied === 'flee') { // runs for it, south across the border
    tr.stage = 'fleeing'; tr.outcome = 'denied'; cp.denied++; tr.target = null;
    u.faction = 'fugitive'; u.speedMul = FLEE.speedMul;
  }
  else { tr.stage = 'turnedBack'; tr.outcome = 'denied'; cp.denied++; } // back to their own country
  cp.current = null;
  return { id: u.id, admit, reasons, forged: fake.length > 0, legit, wanted };
}

/**
 * The right call on these papers (debug aid): admit only when nothing is wrong. `ruled` is true when
 * today's rule card says to turn them away. `why` lists what is wrong, empty when they should go in.
 */
export function rightCall(cp: Checkpoint, id: Identity, ruled = false): { admit: boolean; why: string[] } {
  const listed = onWatchList(cp.watchList, id.passport);
  const why = [...inspect(id, cp.opts.today).reasons, ...forgeries(id, cp.opts.today).map(f => `Forged: ${f}`),
    ...(listed ? [`On the watch list: ${listed.reason.toLowerCase()}`] : []), ...(ruled ? ["Today's rule card"] : [])];
  return { admit: why.length === 0, why };
}

/** The traveller at the booth who is waiting for the player's call, if any. */
export function awaitingDecision(cp: Checkpoint): Traveller | null {
  const tr = cp.current === null ? undefined : cp.travellers.get(cp.current);
  return tr?.awaiting ? tr : null;
}

/**
 * The player's call on the traveller at the booth. Returns the result (same shape as the automatic
 * check, so rewards and fines work the same way), or null when nobody is waiting.
 */
export function decide(cp: Checkpoint, units: Unit[], admit: boolean): CheckResult | null {
  const tr = awaitingDecision(cp), u = tr && units.find(x => x.id === tr.id);
  if (!tr || !u) return null;
  const real = inspect(tr.identity, cp.opts.today).reasons;
  const fake = forgeries(tr.identity, cp.opts.today);
  // a refusal is explained by whatever was really wrong; refusing a clean passport is just a refusal
  const listed = onWatchList(cp.watchList, tr.identity.passport);
  const reasons = admit ? [] : [...real, ...fake.map(f => `Forged papers: ${f}`), ...(listed ? [`On the watch list: ${listed.reason.toLowerCase()}`] : [])];
  return resolve(cp, u, tr, admit, admit || reasons.length ? reasons : ['Turned away by the inspector']);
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
  const checkTime = between(cp.rnd, cp.opts.checkTime);
  let identity = generateIdentity(cp.rnd, cp.opts.today, papers);
  if (cp.opts.wantedChance > 0 && cp.watchList.length && cp.rnd() < cp.opts.wantedChance) identity = makeWanted(identity, cp.watchList[Math.floor(cp.rnd() * cp.watchList.length) % cp.watchList.length]);
  cp.travellers.set(u.id, { id: u.id, stage: 'queue', checkTime, checkT: 0, target: null, retry: 0, tries: 0,
    identity, seen: 0, outcome: null, reasons: [], behavior, impatience: 0, patience: between(cp.rnd, IMPATIENCE_TIME) });
  cp.line.push(u.id);
  return u;
}

/** A new day: the Ministry sends a fresh watch list. */
export function newWatchList(cp: Checkpoint) { cp.watchList = makeWatchList(cp.rnd); }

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
    tr.awaiting = false; tr.hint = undefined;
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
  return tr.stage === 'checking' && !tr.awaiting ? { id: tr.id, k: Math.min(1, tr.checkT / tr.checkTime) } : null;
}
