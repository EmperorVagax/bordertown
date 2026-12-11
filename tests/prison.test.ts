import { describe, it, expect } from 'vitest';
import { createUnits, updateUnits, type Unit } from '../src/sim/units';
import { createCheckpoint, updateCheckpoint, spawnTraveller, travellerById, sendHome, type Checkpoint } from '../src/sim/checkpoint';
import { DOWNED_ACTIONS, CELL_ACTIONS, actionsFor } from '../src/prison/actions';
import { WALL_Y0, TS } from '../src/config';
import { DEFAULT_PAPERS } from '../src/sim/papers';
import { createCombat, updateCombat, canAttack, cancelAttack, type Combat } from '../src/combat/combat';
import { applySubdual } from '../src/combat/subdual';
import { canStand } from '../src/sim/pathfinding';
import { isBlockedCell, world } from '../src/world/map';
import { createPrison, PRISON_LAYOUT as L, doorOutside, cellSpot, freeCell, isFull } from '../src/prison/prison';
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
  it('is a solid, roofless town building with open ground at its door and four cells', () => {
    const b = world.buildings.find(x => x.label === 'Prison')!;
    expect(b.roofless).toBe(true);
    for (let y = L.y; y < L.y + L.h; y++) for (let x = L.x; x < L.x + L.w; x++) expect(isBlockedCell(x, y)).toBe(true);
    const d = doorOutside();
    expect(canStand(d.x, d.y, 9)).toBe(true);
    const p = createPrison();
    expect(p.cells.length).toBe(4);
    const spots = p.cells.map(c => cellSpot(c.index));
    expect(new Set(spots.map(s => s.x)).size).toBe(4);
    for (const s of spots) { expect(s.y).toBeGreaterThan((L.y + 1) * 32); expect(s.y).toBeLessThan((L.y + L.h) * 32); }
  });
});

describe('detainment', () => {
  it('a knocked-out fugitive waits for an order; Detain sends a guard who cuffs them, walks them to a cell and locks them in', () => {
    const { units, cp, combat, det } = setup();
    const u = spawnTraveller(cp, units, 'fleeing')!;
    const tr = travellerById(cp, u.id)!;
    const by = new Map<number, number>(), rnd = lcg(5);
    let escortId: number | null = null, sawCuffed = false, sawBusy = false;
    for (let t = 0; t < 240 && u.captive !== 'jailed'; t += DT) {
      tick(units, cp, combat, det, rnd, by);
      if (u.down && !u.captive && !jobFor(det, u.id)) {
        expect(det.jobs.length).toBe(0); // migrants are not taken in on their own
        for (let k = 0; k < 30; k++) tick(units, cp, combat, det, rnd, by);
        expect(det.jobs.length).toBe(0);
        expect(orderDetain(det, combat, units, u)).toBeNull();
      }
      if (det.jobs.length && escortId === null) { escortId = det.jobs[0].escort; expect(units.find(x => x.id === escortId)!.type).toBe('guard'); }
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
    det.prison.cells[2].occupant = null;
    updateDetention(det, combat, units, DT);
    expect(det.jobs.length).toBe(1);
    expect(det.jobs[0].cell).toBe(2);
  });

  it('one cell per prisoner: two knocked out, two cells reserved, two escorts', () => {
    const { units, cp, combat, det } = setup();
    const a = spawnTraveller(cp, units)!;
    a.faction = 'fugitive';
    const soldier = units.find(u => u.type === 'soldier')!;
    knockOut(combat, soldier); knockOut(combat, a);
    assignJobs(det, combat, units);       // the soldier is taken in on his own
    expect(orderDetain(det, combat, units, a)).toBeNull(); // the migrant on order
    expect(det.jobs.length).toBe(2);
    expect(new Set(det.jobs.map(j => j.cell)).size).toBe(2);
    expect(new Set(det.jobs.map(j => j.escort)).size).toBe(2);
    expect(freeCell(det.prison)!.index).toBe(2);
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
      if (u.down && !u.captive && !jobFor(det, u.id)) orderDetain(det, combat, units, u);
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
    units.splice(units.findIndex(x => x.type === 'soldier'), 1); // the Union soldier just north of the wall would start a fight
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
    expect(orderDeport(det, combat, units, u)).toBe('Someone is already on it');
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
