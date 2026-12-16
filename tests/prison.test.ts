import { describe, it, expect } from 'vitest';
import { createUnits, updateUnits, layerOf, type Unit } from '../src/sim/units';
import { createCheckpoint, updateCheckpoint, spawnTraveller, travellerById, sendHome, type Checkpoint } from '../src/sim/checkpoint';
import { DOWNED_ACTIONS, CELL_ACTIONS, actionsFor } from '../src/prison/actions';
import { WALL_Y0, TS, STAFF_X } from '../src/config';
import { findPath } from '../src/sim/pathfinding';
import { createStaffGate, updateStaffGate, STAFF_GATE } from '../src/world/staffGate';
import { DEFAULT_PAPERS } from '../src/sim/papers';
import { createCombat, updateCombat, canAttack, cancelAttack, type Combat } from '../src/combat/combat';
import { applySubdual } from '../src/combat/subdual';
import { canStand } from '../src/sim/pathfinding';
import { isBlockedCell, world } from '../src/world/map';
import { createPrison, PRISON_LAYOUT as L, doorOutside, cellSpot, cellRect, bunkRect, slotAt, cellAt, freeCell, isFull } from '../src/prison/prison';
import { buildCell, buildBlocked, CELL_COST } from '../src/prison/build';
import { createLife, updateLife, activityOf, LIFE, type Activity } from '../src/prison/life';
import { createEconomy, transact } from '../src/economy/economy';
import { createIdle, updateIdle, idleRun } from '../src/idle/idle';
import { createDetention, updateDetention, assignJobs, isDetainable, orderDetain, orderDeport, jobFor, DEPORT_SPOT, type Detention } from '../src/prison/detention';

const DT = 1 / 60;
const lcg = (s: number) => () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;

function setup() {
  const units = createUnits(lcg(3)).filter(u => u.role !== 'citizen');
  const cp = createCheckpoint(units, { papers: { ...DEFAULT_PAPERS, expiredChance: 0 } }, lcg(7));
  cp.spawnT = 1e9;
  const combat = createCombat(units);
  const det = createDetention(createPrison());
  return { units, cp, combat, det };
}
/** Same order as the scene: checkpoint, combat, detention, movement. */
function tick(units: Unit[], cp: Checkpoint, c: Combat, det: Detention, rnd: () => number, by: Map<number, number>) {
  updateCheckpoint(cp, units, DT);
  for (const s of updateCombat(c, units, DT, rnd)) if (s.downed) by.set(s.target, s.shooter);
  for (const id of updateDetention(det, c, units, DT, by)) sendHome(cp, id);
  updateUnits(units, DT);
}
/** Knock `u` out on the spot, as a full blue bar would. */
function knockOut(c: Combat, u: Unit) {
  const r = c.resist.get(u.id) ?? { value: 0, max: 100 };
  c.resist.set(u.id, r); applySubdual(r, r.max); u.down = true; u.path = []; u.speedNow = 0;
}

describe('prison building', () => {
  it('is a solid, roofless town building with open ground at its door, two cells built and room for five', () => {
    const b = world.buildings.find(x => x.label === 'Prison')!;
    expect(b.roofless).toBe(true);
    for (let y = L.y; y < L.y + L.h; y++) for (let x = L.x; x < L.x + L.w; x++) expect(isBlockedCell(x, y)).toBe(true);
    const d = doorOutside();
    expect(canStand(d.x, d.y, 9)).toBe(true);
    const p = createPrison();
    expect(p.cells.length).toBe(2);
    expect(L.maxCells).toBe(5);
    const spots = Array.from({ length: L.maxCells }, (_, i) => cellSpot(i));
    expect(new Set(spots.map(s => s.x)).size).toBe(5);
    for (const s of spots) { expect(s.y).toBeGreaterThan((L.y + 1) * 32); expect(s.y).toBeLessThan((L.y + L.h) * 32); }
    for (let i = 0; i < L.maxCells; i++) { // every cell has room to pace beside its bunk
      const r = cellRect(i), b = bunkRect(i);
      expect(r.x1 - b.x1).toBeGreaterThanOrEqual(2 * 9 + 8);
      expect(r.y1 - r.y0).toBeGreaterThanOrEqual(80);
      expect(slotAt(L, (r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2)).toBe(i);
    }
  });
});

describe('detainment', () => {
  it('a knocked-out fugitive is cuffed by whoever downed them, walked to a cell and locked in, without an order', () => {
    const { units, cp, combat, det } = setup();
    const u = spawnTraveller(cp, units, 'fleeing')!;
    const tr = travellerById(cp, u.id)!;
    const by = new Map<number, number>(), rnd = lcg(5);
    let escortId: number | null = null, sawCuffed = false, sawBusy = false;
    for (let t = 0; t < 240 && u.captive !== 'jailed'; t += DT) {
      tick(units, cp, combat, det, rnd, by);
      if (det.jobs.length && escortId === null) { escortId = det.jobs[0].escort; expect(escortId).toBe(by.get(u.id)); }
      if (u.captive === 'cuffed') sawCuffed = true;
      if (escortId !== null && units.find(x => x.id === escortId)!.busy) sawBusy = true;
    }
    expect(tr.outcome).toBe('caught');
    expect(sawCuffed && sawBusy).toBe(true);
    expect(u.captive).toBe('jailed');
    const cell = det.prison.cells.find(c => c.occupant === u.id)!;
    expect(cell).toBeDefined();
    expect(Math.hypot(u.x - cellSpot(cell.index).x, u.y - cellSpot(cell.index).y)).toBeLessThan(4);
    expect(det.jailed).toBe(1);
    // the escort walks back out and is free again; the door is shut and stays shut
    for (let t = 0; t < 10; t += DT) tick(units, cp, combat, det, rnd, by);
    const e = units.find(x => x.id === escortId)!;
    expect(e.busy).toBeUndefined(); expect(e.scripted).toBe(false);
    expect(cell.door).toBe(0);
    expect(det.jobs.length).toBe(0);
    const px = u.x, py = u.y;
    for (let t = 0; t < 5; t += DT) tick(units, cp, combat, det, rnd, by);
    expect([u.x, u.y]).toEqual([px, py]);
    expect(isDetainable(combat, u)).toBe(false);
  });

  it('a busy escort can\'t attack and nobody attacks a prisoner', () => {
    const { units, combat, det } = setup();
    const soldier = units.find(u => u.type === 'soldier')!;
    knockOut(combat, soldier);
    assignJobs(det, combat, units);
    const e = units.find(u => u.id === det.jobs[0].escort)!;
    expect(e.busy).toBe('escort');
    soldier.captive = 'cuffed';
    for (const r of units.filter(x => combat.arms.has(x.id))) expect(canAttack(combat, r, soldier)).toBe(false);
  });

  it('with every cell taken, the knocked-out are left where they fell', () => {
    const { units, combat, det } = setup();
    for (const c of det.prison.cells) c.occupant = 900 + c.index;
    expect(isFull(det.prison)).toBe(true);
    const soldier = units.find(u => u.type === 'soldier')!;
    knockOut(combat, soldier);
    const x = soldier.x, y = soldier.y;
    for (let t = 0; t < 3; t += DT) { updateDetention(det, combat, units, DT); updateUnits(units, DT); }
    expect(det.jobs.length).toBe(0);
    expect(units.some(u => u.busy)).toBe(false);
    expect([soldier.x, soldier.y]).toEqual([x, y]);
    // a cell frees up: now someone comes for them
    det.prison.cells[1].occupant = null;
    updateDetention(det, combat, units, DT);
    expect(det.jobs.length).toBe(1);
    expect(det.jobs[0].cell).toBe(1);
  });

  it('one cell per prisoner: two knocked out, two cells reserved, two escorts', () => {
    const { units, cp, combat, det } = setup();
    const a = spawnTraveller(cp, units)!;
    a.faction = 'fugitive';
    const soldier = units.find(u => u.type === 'soldier')!;
    knockOut(combat, soldier); knockOut(combat, a);
    assignJobs(det, combat, units);       // both are taken in on their own
    expect(det.jobs.length).toBe(2);
    expect(new Set(det.jobs.map(j => j.cell)).size).toBe(2);
    expect(new Set(det.jobs.map(j => j.escort)).size).toBe(2);
    expect(freeCell(det.prison)).toBeUndefined(); // both starting cells spoken for
  });

  it('townsfolk and travellers who are not enemies are never taken in', () => {
    const { units, cp, combat } = setup();
    const t = spawnTraveller(cp, units)!;
    knockOut(combat, t);
    expect(isDetainable(combat, t)).toBe(false);
  });
});

describe('back to post', () => {
  const homes = (units: Unit[], c: Combat) => new Map(units.filter(u => c.arms.has(u.id)).map(u => [u.id, { x: u.x, y: u.y }]));
  const awayFrom = (units: Unit[], h: Map<number, { x: number; y: number }>) =>
    Math.max(...[...h].map(([id, p]) => { const u = units.find(x => x.id === id)!; return Math.hypot(u.x - p.x, u.y - p.y); }));

  it('after taking a prisoner in, the escort and the other chasers walk back to where they stood', () => {
    const { units, cp, combat, det } = setup();
    const home = homes(units, combat);
    const u = spawnTraveller(cp, units, 'fleeing')!;
    const by = new Map<number, number>(), rnd = lcg(5);
    let maxAway = 0;
    for (let t = 0; t < 240 && !(u.captive === 'jailed' && det.jobs.length === 0); t += DT) {
      tick(units, cp, combat, det, rnd, by); maxAway = Math.max(maxAway, awayFrom(units, home));
    }
    expect(u.captive).toBe('jailed');
    expect(maxAway).toBeGreaterThan(3 * 32);
    for (let t = 0; t < 40; t += DT) tick(units, cp, combat, det, rnd, by);
    expect(awayFrom(units, home)).toBeLessThan(16);
    expect([...combat.arms.values()].every(a => a.post === null)).toBe(true);
  });

  it('with the prison full, they knock them out, leave them and go back', () => {
    const { units, cp, combat, det } = setup();
    for (const c of det.prison.cells) c.occupant = 900 + c.index;
    const home = homes(units, combat);
    const u = spawnTraveller(cp, units, 'fleeing')!;
    const tr = travellerById(cp, u.id)!;
    const by = new Map<number, number>(), rnd = lcg(5);
    for (let t = 0; t < 120 && tr.outcome !== 'caught'; t += DT) tick(units, cp, combat, det, rnd, by);
    expect(tr.outcome).toBe('caught');
    for (let t = 0; t < 40; t += DT) tick(units, cp, combat, det, rnd, by);
    expect(u.down).toBe(true); expect(u.captive).toBeUndefined();
    expect(awayFrom(units, home)).toBeLessThan(16);
  });

  it('a move order from the player cancels the walk back', () => {
    const { units, combat } = setup();
    const r = units.find(u => u.type === 'ranger')!;
    const a = combat.arms.get(r.id)!;
    a.post = { x: r.x - 200, y: r.y };
    updateCombat(combat, units, DT);
    expect(a.returning).toBe(true);
    cancelAttack(combat, [r]);
    expect(a.post).toBeNull(); expect(a.returning).toBe(false);
  });
});

describe('deport and the radial actions', () => {
  /** A migrant knocked out on our side of the wall, by the road. */
  function downedMigrant() {
    const w = setup();
    const u = spawnTraveller(w.cp, w.units)!;
    u.faction = 'fugitive'; u.x = 31 * TS + 16; u.y = 21 * TS + 16;
    w.cp.line.splice(w.cp.line.indexOf(u.id), 1);
    const tr = travellerById(w.cp, u.id)!; tr.stage = 'caught'; tr.outcome = 'caught';
    knockOut(w.combat, u);
    return { ...w, u, tr };
  }

  it('a knocked-out migrant offers Deport and Detain; Detain greys out when the prison is full', () => {
    const { units, combat, det, u } = downedMigrant();
    const ctx = { det, combat, units };
    expect(actionsFor(DOWNED_ACTIONS, ctx, u).map(a => [a.action.id, a.blocked])).toEqual([['deport', null], ['detain', null]]);
    for (const c of det.prison.cells) c.occupant = 900 + c.index;
    expect(actionsFor(DOWNED_ACTIONS, ctx, u).find(a => a.action.id === 'detain')!.blocked).toBe('The prison is full');
    expect(actionsFor(DOWNED_ACTIONS, ctx, u).find(a => a.action.id === 'deport')!.blocked).toBeNull();
    // an enemy soldier is not offered Deport
    const soldier = units.find(x => x.type === 'soldier')!;
    knockOut(combat, soldier);
    expect(actionsFor(DOWNED_ACTIONS, ctx, soldier).map(a => a.action.id)).toEqual(['detain']);
  });

  it('Deport: a guard drags them north of the wall and lets go; they walk home and the guard goes back', () => {
    const { units, cp, combat, det, u, tr } = downedMigrant();
    units.splice(units.findIndex(x => x.type === 'soldier'), 1); // the Aldermoor soldier just north of the wall would start a fight
    const r = DOWNED_ACTIONS[0].run({ det, combat, units }, u);
    expect(r).toMatch(/north of the wall/);
    const escort = units.find(x => x.id === jobFor(det, u.id)!.escort)!;
    expect(escort.type).toBe('guard');
    const home = { x: escort.x, y: escort.y };
    const by = new Map<number, number>(), rnd = lcg(3);
    let released = false;
    for (let t = 0; t < 120 && !released; t += DT) { tick(units, cp, combat, det, rnd, by); released = !u.down && !u.captive; }
    expect(released).toBe(true);
    expect(u.y).toBeLessThan(WALL_Y0 * TS);                    // north of the wall
    expect(Math.hypot(u.x - DEPORT_SPOT.x, u.y - DEPORT_SPOT.y)).toBeLessThan(40);
    expect(tr.stage).toBe('turnedBack'); expect(tr.outcome).toBe('deported');
    expect(det.deported).toBe(1); expect(cp.deported).toBe(1);
    expect(canAttack(combat, escort, u)).toBe(false);          // just a traveller again
    for (let t = 0; t < 120 && travellerById(cp, u.id)!.stage !== 'gone'; t += DT) tick(units, cp, combat, det, rnd, by);
    expect(travellerById(cp, u.id)!.stage).toBe('gone');       // walked off the north edge
    for (let t = 0; t < 30; t += DT) tick(units, cp, combat, det, rnd, by);
    expect(escort.busy).toBeUndefined();
    expect(Math.hypot(escort.x - home.x, escort.y - home.y)).toBeLessThan(16);
  });

  it('a prisoner in a cell can be deported: the guard fetches them, the cell frees up and they go north', () => {
    const { units, cp, combat, det, u, tr } = downedMigrant();
    const by = new Map<number, number>(), rnd = lcg(3);
    expect(orderDetain(det, combat, units, u)).toBeNull();
    for (let t = 0; t < 120 && det.jobs.length; t += DT) tick(units, cp, combat, det, rnd, by);
    expect(u.captive).toBe('jailed');
    const cell = det.prison.cells.find(c => c.occupant === u.id)!;
    expect(actionsFor(CELL_ACTIONS, { det, combat, units }, u).map(a => [a.action.id, a.blocked])).toEqual([['deport', null]]);
    expect(orderDeport(det, combat, units, u)).toBeNull();
    expect(orderDeport(det, combat, units, u)).toBe('Already being deported');
    let sawOpen = false;
    for (let t = 0; t < 120 && u.captive; t += DT) { tick(units, cp, combat, det, rnd, by); if (cell.door >= 1) sawOpen = true; }
    expect(sawOpen).toBe(true);
    expect(u.captive).toBeUndefined();
    expect(cell.occupant).toBeNull();
    expect(u.y).toBeLessThan(WALL_Y0 * TS);
    expect(tr.outcome).toBe('deported');
    for (let t = 0; t < 3; t += DT) tick(units, cp, combat, det, rnd, by);
    expect(cell.door).toBe(0);
  });
});

describe('staff gate', () => {
  it('only rangers and guards can use it; everyone else goes round by the crossing', () => {
    for (let y = WALL_Y0; y < WALL_Y0 + 2; y++) {
      expect(isBlockedCell(STAFF_X, y, 'staff')).toBe(false);
      expect(isBlockedCell(STAFF_X, y, 'foot')).toBe(true);
      expect(isBlockedCell(STAFF_X, y, 'vehicle')).toBe(true);
    }
    const from = { x: STAFF_X * TS + 16, y: (WALL_Y0 + 4) * TS + 16 }, to = DEPORT_SPOT;
    const crosses = (p: { x: number; y: number }[]) => p.some(q => Math.floor(q.x / TS) === STAFF_X && Math.floor(q.y / TS) >= WALL_Y0 && Math.floor(q.y / TS) <= WALL_Y0 + 1);
    const staff = findPath(from.x, from.y, 9, to.x, to.y, 'staff')!, foot = findPath(from.x, from.y, 9, to.x, to.y, 'foot')!;
    expect(staff.length).toBeGreaterThan(0); expect(foot.length).toBeGreaterThan(0);
    const len = (p: { x: number; y: number }[]) => p.reduce((a, q, i) => a + (i ? Math.hypot(q.x - p[i - 1].x, q.y - p[i - 1].y) : 0), 0);
    expect(len([from, ...staff])).toBeLessThan(len([from, ...foot]) / 2); // straight through vs round by the footpath
    expect(crosses(foot)).toBe(false);
    const { units } = setup();
    expect(layerOf(units.find(u => u.type === 'guard')!)).toBe('staff');
    expect(layerOf(units.find(u => u.type === 'ranger')!)).toBe('staff');
    expect(layerOf(units.find(u => u.role === 'inspector')!)).toBe('foot');
  });

  it('deported people are let go just north of the staff gate, and the guard takes them through it', () => {
    expect(Math.abs(Math.floor(DEPORT_SPOT.x / TS) - STAFF_X)).toBeLessThanOrEqual(1);
    expect(DEPORT_SPOT.y).toBeLessThan(WALL_Y0 * TS);
    const { units, cp, combat, det } = setup();
    units.splice(units.findIndex(x => x.type === 'soldier'), 1);
    const u = spawnTraveller(cp, units)!;
    u.faction = 'fugitive'; u.x = 31 * TS + 16; u.y = 21 * TS + 16; cp.line.splice(cp.line.indexOf(u.id), 1);
    travellerById(cp, u.id)!.stage = 'caught';
    knockOut(combat, u);
    const by = new Map<number, number>(), rnd = lcg(3);
    tick(units, cp, combat, det, rnd, by);
    expect(jobFor(det, u.id)!.kind).toBe('detain');                         // taken to a cell by default
    expect(orderDeport(det, combat, units, u)).toBeNull();                   // ... unless the player says otherwise
    expect(jobFor(det, u.id)!.kind).toBe('deport');
    expect(det.prison.cells.every(c => c.reserved === null)).toBe(true);     // the cell is free again
    let throughGate = false;
    for (let t = 0; t < 120; t += DT) {
      tick(units, cp, combat, det, rnd, by);
      if (Math.floor(u.x / TS) === STAFF_X && Math.floor(u.y / TS) >= WALL_Y0 && Math.floor(u.y / TS) <= WALL_Y0 + 1) throughGate = true;
      if (!u.down && !u.captive) break;
    }
    expect(throughGate).toBe(true);
    expect(travellerById(cp, u.id)!.outcome).toBe('deported');
  });

  it('with the prison full, a knocked-out migrant stays down until the player deports them', () => {
    const { units, cp, combat, det } = setup();
    for (const c of det.prison.cells) c.occupant = 900 + c.index;
    const u = spawnTraveller(cp, units)!;
    u.faction = 'fugitive'; u.x = 31 * TS + 16; u.y = 21 * TS + 16; cp.line.splice(cp.line.indexOf(u.id), 1);
    knockOut(combat, u);
    const by = new Map<number, number>(), rnd = lcg(3);
    for (let t = 0; t < 3; t += DT) tick(units, cp, combat, det, rnd, by);
    expect(jobFor(det, u.id)).toBeUndefined();
    const acts = actionsFor(DOWNED_ACTIONS, { det, combat, units }, u);
    expect(acts.map(a => [a.action.id, a.blocked])).toEqual([['deport', null], ['detain', 'The prison is full']]);
  });
});

describe('staff gate look', () => {
  it('swings open when a ranger or guard comes near, not for anyone else, and shuts again', () => {
    const { units } = setup();
    const g = createStaffGate();
    const guard = units.find(u => u.type === 'guard')!, cx = STAFF_GATE.x + STAFF_GATE.w / 2, cy = STAFF_GATE.y + STAFF_GATE.h / 2;
    const others = units.filter(u => u !== guard);
    for (const u of others) { u.x = 2 * TS; u.y = 30 * TS; }
    guard.x = cx; guard.y = cy - TS;
    for (let t = 0; t < 1; t += DT) updateStaffGate(g, units, DT);
    expect(g.open).toBe(true); expect(g.k).toBe(1);
    guard.x = cx + 10 * TS;
    const tr = units.find(u => u.role === 'inspector')!; tr.x = cx; tr.y = cy - TS;
    for (let t = 0; t < 1; t += DT) updateStaffGate(g, units, DT);
    expect(g.open).toBe(false); expect(g.k).toBe(0);
  });
});

describe('building cells', () => {
  it('costs $50 a cell, needs the money, and stops at five', () => {
    const p = createPrison(), eco = createEconomy(0);
    expect(buildBlocked(p, eco)).toMatch(/money/);
    expect(buildCell(p, eco)).toMatch(/money/);
    expect(p.cells.length).toBe(2);
    transact(eco, 500, 'adjustment');
    for (let n = 3; n <= 5; n++) { expect(buildCell(p, eco)).toBeNull(); expect(p.cells.length).toBe(n); expect(p.cells[n - 1].index).toBe(n - 1); }
    expect(eco.funds).toBe(500 - 3 * CELL_COST);
    expect(eco.ledger[eco.ledger.length - 1].reason).toBe('construction');
    expect(buildBlocked(p, eco)).toMatch(/All 5/);
    expect(buildCell(p, eco)).not.toBeNull();
    expect(eco.funds).toBe(500 - 3 * CELL_COST);
  });

  it('a new cell takes the next prisoner when the first two are full, and taps find them there', () => {
    const { units, combat, det } = setup();
    for (const c of det.prison.cells) c.occupant = 900 + c.index;
    const eco = createEconomy(CELL_COST);
    expect(buildCell(det.prison, eco)).toBeNull();
    const soldier = units.find(u => u.type === 'soldier')!;
    knockOut(combat, soldier);
    for (let t = 0; t < 240 && soldier.captive !== 'jailed'; t += DT) { updateDetention(det, combat, units, DT); updateUnits(units, DT); }
    expect(soldier.captive).toBe('jailed');
    expect(det.prison.cells[2].occupant).toBe(soldier.id);
    expect(cellAt(det.prison, soldier.x, soldier.y)?.index).toBe(2);
  });
});

describe('life in a cell', () => {
  /** A prisoner already locked in cell `i`, as detention leaves them. */
  function lockUp(i: number) {
    const { units, combat, det } = setup();
    while (det.prison.cells.length <= i) det.prison.cells.push({ index: det.prison.cells.length, occupant: null, reserved: null, door: 0, doorOpen: false });
    const u = units.find(x => x.type === 'soldier')!;
    knockOut(combat, u);
    const s = cellSpot(i); u.x = s.x; u.y = s.y; u.captive = 'jailed'; u.scripted = true;
    det.prison.cells[i].occupant = u.id;
    return { units, combat, det, u };
  }

  it('paces, sits, sleeps on the bunk and smokes, and never leaves the cell', () => {
    const { units, combat, det, u } = lockUp(1);
    const life = createLife(), idle = createIdle(), rnd = lcg(11), r = cellRect(1);
    const seen = new Set<Activity>();
    let slept = false, smoked = false;
    for (let t = 0; t < 900; t += DT) {
      updateLife(life, det, units, idle, DT, rnd);
      updateIdle(idle, units, combat, DT, rnd);
      const a = activityOf(life, u.id)!;
      seen.add(a);
      expect(u.x).toBeGreaterThanOrEqual(r.x0); expect(u.x).toBeLessThanOrEqual(r.x1);
      expect(u.y).toBeGreaterThanOrEqual(r.y0); expect(u.y).toBeLessThanOrEqual(r.y1);
      if (u.pose === 'lie') { slept = true; expect(a).toBe('sleep'); }
      if (idleRun(idle, u.id)?.def.id === 'smoke') smoked = true; // the scheduler does not cancel it, though they count as subdued
    }
    for (const a of ['walk', 'sit', 'sleep', 'smoke', 'look'] as Activity[]) expect(seen.has(a)).toBe(true);
    expect(slept && smoked).toBe(true);
    expect(LIFE.walkSpeed).toBeLessThan(30);
  });

  it('a guard coming for them stops it at once: on their feet, cigarette gone, the job leads them out', () => {
    const { units, combat, det, u } = lockUp(0);
    const life = createLife(), idle = createIdle(), rnd = lcg(5);
    for (let t = 0; t < 600 && !(u.pose || idleRun(idle, u.id)); t += DT) updateLife(life, det, units, idle, DT, rnd);
    expect(!!u.pose || !!idleRun(idle, u.id)).toBe(true);
    expect(orderDeport(det, combat, units, u)).toBeNull();
    updateLife(life, det, units, idle, DT, rnd);
    expect(u.pose).toBeUndefined();
    expect(idleRun(idle, u.id)).toBeNull();
    expect(activityOf(life, u.id)).toBeUndefined();
    for (let t = 0; t < 120 && jobFor(det, u.id); t += DT) { updateDetention(det, combat, units, DT); updateLife(life, det, units, idle, DT, rnd); updateUnits(units, DT); }
    expect(jobFor(det, u.id)).toBeUndefined();
    expect(u.captive).toBeUndefined();
    expect(det.prison.cells[0].occupant).toBeNull();
  });
});
