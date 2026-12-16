import { describe, it, expect } from 'vitest';
import { createUnits, updateUnits, orderMove, type Unit } from '../src/sim/units';
import { createCheckpoint, updateCheckpoint, spawnTraveller, travellerById, EXIT_SPOT, type Checkpoint } from '../src/sim/checkpoint';
import { DEFAULT_PAPERS } from '../src/sim/papers';
import { TRAVELLER_BEHAVIORS, FLEE } from '../src/sim/travellerBehaviors';
import { createCombat, updateCombat, canAttack, hitChance, setStance, setForce, orderAttack, type Combat, type ShotEvent } from '../src/combat/combat';
import { WEAPONS } from '../src/combat/weapons';
import { PURSUIT, STAGGER, WOUND, woundMul } from '../src/combat/tactics';
import { areHostile } from '../src/combat/factions';
import { findPath } from '../src/sim/pathfinding';
import { DEBUG_ACTIONS, DEBUG_TOGGLES, newDebugFlags, toggleFlag } from '../src/debug/actions';
import { createEconomy } from '../src/economy/economy';
import { createClimbers } from '../src/sim/climbers';
import { createTraffic } from '../src/sim/traffic';

const DT = 1 / 60;
const lcg = (s: number) => () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;

/** No townsfolk (they stroll at random); valid papers for everyone else so only the fugitive is denied. */
function setup() {
  const units = createUnits(lcg(3)).filter(u => u.role !== 'citizen');
  const cp = createCheckpoint(units, { papers: { ...DEFAULT_PAPERS, expiredChance: 0 }, spawnEvery: [9999, 9999] }, lcg(7));
  cp.spawnT = 1e9; // only the travellers a test spawns
  const combat = createCombat(units);
  return { units, cp, combat };
}
/** One game tick in the same order as the scene: checkpoint, combat, movement. */
function tick(units: Unit[], cp: Checkpoint, c: Combat | null, rnd: () => number) {
  updateCheckpoint(cp, units, DT);
  if (c) updateCombat(c, units, DT, rnd);
  updateUnits(units, DT);
}

describe('traveller behaviours', () => {
  it('fleeing migrants always carry an expired passport and run when denied', () => {
    expect(TRAVELLER_BEHAVIORS.fleeing.papers?.expiredChance).toBe(1);
    expect(TRAVELLER_BEHAVIORS.fleeing.onDenied).toBe('flee');
    expect(TRAVELLER_BEHAVIORS.normal.onDenied).toBe('goBack');
    expect(FLEE.speedMul).toBeGreaterThan(1);
  });

  it('spawnTraveller adds one to the back of the line, and refuses when the line is full', () => {
    const { units, cp } = setup();
    const u = spawnTraveller(cp, units, 'fleeing')!;
    expect(u.role).toBe('traveller');
    expect(cp.line).toEqual([u.id]);
    expect(travellerById(cp, u.id)!.behavior).toBe('fleeing');
    expect(travellerById(cp, u.id)!.identity.passport.expires < cp.opts.today).toBe(true);
    cp.line.push(...Array(cp.opts.maxQueue).fill(-1));
    expect(spawnTraveller(cp, units)).toBeNull();
  });
});

describe('fleeing migrant', () => {
  it('queues, is denied, then sprints south as a fugitive; with nobody chasing it gets away', () => {
    const { units, cp } = setup();
    const u = spawnTraveller(cp, units, 'fleeing')!;
    const tr = travellerById(cp, u.id)!;
    const rnd = lcg(1);
    let t = 0, sawFlee = false, startY = 0;
    while (t < 120 && tr.outcome !== 'escaped') {
      tick(units, cp, null, rnd); t += DT;
      if (tr.stage === 'fleeing' && !sawFlee) {
        sawFlee = true; startY = u.y;
        expect(tr.reasons.length).toBeGreaterThan(0);
        expect(u.faction).toBe('fugitive');
        expect(u.speedMul).toBe(FLEE.speedMul);
      }
    }
    expect(sawFlee).toBe(true);
    expect(tr.outcome).toBe('escaped');
    expect(cp.escaped).toBe(1);
    expect(EXIT_SPOT.y).toBeGreaterThan(startY);
    expect(units.includes(u)).toBe(false);
  });

  it('a fugitive is hostile to rangers and guards, not to townsfolk', () => {
    const { units, cp, combat } = setup();
    const u = spawnTraveller(cp, units, 'fleeing')!;
    const ranger = units.find(x => x.type === 'ranger')!;
    expect(canAttack(combat, ranger, u)).toBe(false); // in line, still just a traveller
    u.faction = 'fugitive';
    expect(canAttack(combat, ranger, u)).toBe(true);
    expect(areHostile('ranger', 'citizen')).toBe(false);
  });

  it('aggressive rangers and guards with batons run it down, stagger it and knock it out', () => {
    const { units, cp, combat } = setup();
    const u = spawnTraveller(cp, units, 'fleeing')!;
    const tr = travellerById(cp, u.id)!;
    const rnd = lcg(5);
    let t = 0, sprinted = false, staggered = false;
    while (t < 120 && tr.outcome !== 'caught' && tr.outcome !== 'escaped') {
      tick(units, cp, combat, rnd); t += DT;
      if (units.some(x => combat.arms.has(x.id) && (x.speedMul ?? 1) === PURSUIT.sprintMul)) sprinted = true;
      if (combat.stagger.has(u.id)) { staggered = true; expect(u.slowMul).toBe(STAGGER.speedMul); }
    }
    expect(tr.outcome).toBe('caught');
    expect(u.down).toBe(true);
    expect(u.hp).toBeGreaterThan(0); // non-lethal: knocked out, not killed
    expect(sprinted).toBe(true);
    expect(staggered).toBe(true);
    expect(cp.caught).toBe(1);
  });

  it('defensive units leave it alone', () => {
    const { units, cp, combat } = setup();
    setStance(combat, units.filter(x => combat.arms.has(x.id)), 'defensive');
    const u = spawnTraveller(cp, units, 'fleeing')!;
    const tr = travellerById(cp, u.id)!;
    const rnd = lcg(5);
    for (let t = 0; t < 120 && !tr.outcome?.match(/escaped|caught/); t += DT) tick(units, cp, combat, rnd);
    expect(tr.outcome).toBe('escaped');
  });
});

describe('stagger', () => {
  it('data is sane: slows, helps hits land and hits fill the bar faster', () => {
    expect(STAGGER.duration).toBeGreaterThan(0);
    expect(STAGGER.speedMul).toBeGreaterThan(0); expect(STAGGER.speedMul).toBeLessThan(1);
    expect(STAGGER.subdualMul).toBeGreaterThan(1);
    expect(PURSUIT.sprintMul).toBeGreaterThan(FLEE.speedMul);
    const dummy = { id: 1 } as Unit;
    expect(hitChance(WEAPONS.baton, dummy, dummy, 10, true)).toBeGreaterThan(hitChance(WEAPONS.baton, dummy, dummy, 10, false));
    expect(hitChance(WEAPONS.baton, dummy, dummy, 10, true)).toBeLessThanOrEqual(1);
  });
});

describe('debug actions', () => {
  it('add and subtract money through the economy, and spawn both kinds of migrant', () => {
    const { units, cp } = setup();
    const economy = createEconomy();
    const ctx = { economy, checkpoint: cp, traffic: createTraffic(units), units, climbers: createClimbers(), flags: newDebugFlags() };
    const before = economy.funds;
    const act = (id: string) => DEBUG_ACTIONS.find(a => a.id === id)!.run(ctx);
    act('money+100'); expect(economy.funds).toBe(before + 100);
    act('money-100'); act('money-100'); expect(economy.funds).toBe(before - 100);
    act('spawn:normal');
    const rnd = lcg(2);
    for (let i = 0; i < 120; i++) tick(units, cp, null, rnd); // let them walk off the arrival spot
    act('spawn:fleeing');
    expect(cp.line.map(id => travellerById(cp, id)!.behavior)).toEqual(['normal', 'fleeing']);
  });
});

describe('lethal pursuit, gunshot stagger, wounds', () => {
  it('woundMul: full speed at full health, slower as health drops, never below the floor', () => {
    expect(woundMul(100, 100)).toBe(1);
    expect(woundMul(50, 100)).toBeCloseTo(WOUND.minSpeedMul + (1 - WOUND.minSpeedMul) / 2);
    expect(woundMul(0, 100)).toBe(WOUND.minSpeedMul);
    expect(woundMul(30, 100)).toBeLessThan(woundMul(60, 100));
  });

  it('a wounded person walks slower than a healthy one', () => {
    const walk = (hpFrac: number) => {
      const { units } = setup();
      const r = units.find(u => u.type === 'ranger')!;
      r.hp = r.maxHp * hpFrac;
      const x0 = r.x, y0 = r.y;
      orderMove([r], r.x + 6 * 32, r.y);
      for (let i = 0; i < 90; i++) updateUnits(units, DT);
      return Math.hypot(r.x - x0, r.y - y0);
    };
    expect(walk(0.3)).toBeLessThan(walk(1) * 0.75);
  });

  it('a bullet that does not kill staggers the target', () => {
    const { units, combat } = setup();
    const ranger = units.find(u => u.type === 'ranger')!, soldier = units.find(u => u.type === 'soldier')!;
    soldier.maxHp = soldier.hp = 10000;
    setForce(combat, [ranger], 'lethal');
    ranger.x = soldier.x; ranger.y = soldier.y + 120;
    orderAttack(combat, [ranger], soldier);
    let shot: ShotEvent | undefined;
    for (let i = 0; i < 600 && !shot; i++) { shot = updateCombat(combat, units, DT, () => 0).find(s => s.hit); updateUnits(units, DT); }
    expect(shot!.kind).toBe('ranged');
    expect(shot!.staggered).toBe(true);
    expect(combat.stagger.get(soldier.id)).toBeCloseTo(STAGGER.gunshotDuration, 1);
    expect(soldier.slowMul).toBe(STAGGER.speedMul);
  });

  it('with guns, aggressive units follow a runner at a run (no sprint) and stop them', () => {
    const { units, cp, combat } = setup();
    const armed = units.filter(x => combat.arms.has(x.id));
    setForce(combat, armed, 'lethal');
    const u = spawnTraveller(cp, units, 'fleeing')!;
    const tr = travellerById(cp, u.id)!;
    const start = new Map(armed.map(a => [a.id, { x: a.x, y: a.y }]));
    const rnd = lcg(9);
    let sprinted = false, shots = 0;
    for (let t = 0; t < 120 && tr.outcome !== 'caught' && tr.outcome !== 'escaped'; t += DT) {
      updateCheckpoint(cp, units, DT);
      shots += updateCombat(combat, units, DT, rnd).length;
      updateUnits(units, DT);
      if (armed.some(a => (a.speedMul ?? 1) > 1)) sprinted = true;
    }
    expect(tr.outcome).toBe('caught');
    expect(sprinted).toBe(false);
    expect(shots).toBeGreaterThan(0);
    void start;
  });

  it('a guard with a pistol keeps after an enemy walking out of range, at a run', () => {
    const { units, combat } = setup();
    const guard = units.find(u => u.type === 'guard')!, soldier = units.find(u => u.type === 'soldier')!;
    const others = units.filter(u => combat.arms.has(u.id) && u !== guard);
    setStance(combat, others, 'defensive');
    setForce(combat, [guard], 'lethal');
    soldier.maxHp = soldier.hp = 1e6;
    guard.x = 20 * 32 + 16; guard.y = 21 * 32 + 16; guard.path = [];
    soldier.x = guard.x + 150; soldier.y = guard.y; soldier.path = [];
    const gx = guard.x;
    let engaged = false, sprinted = false;
    for (let i = 0; i < 60 * 12; i++) {
      if (i === 60) soldier.path = findPath(soldier.x, soldier.y, soldier.r, 44 * 32 + 16, 21 * 32 + 16)!; // walks off east, out of pistol range
      updateCombat(combat, units, DT, () => 0.99);                   // every shot misses: the chase goes on
      updateUnits(units, DT);
      if (combat.arms.get(guard.id)!.target === soldier.id) engaged = true;
      if ((guard.speedMul ?? 1) > 1) sprinted = true;
    }
    expect(engaged).toBe(true);
    expect(sprinted).toBe(false);
    expect(combat.arms.get(guard.id)!.target).toBe(soldier.id);
    expect(guard.x - gx).toBeGreaterThan(8 * 32);
    expect(Math.hypot(soldier.x - guard.x, soldier.y - guard.y)).toBeLessThan(WEAPONS.pistol.range + 64);
  });
});

describe('debug switches', () => {
  it('"Show right call" starts off and flips on and off', () => {
    expect(DEBUG_TOGGLES.map(t => t.id)).toContain('showAnswer');
    const units = createUnits(() => 0.5);
    const ctx = { economy: createEconomy(), checkpoint: createCheckpoint(units), traffic: createTraffic(units), units, climbers: createClimbers(), flags: newDebugFlags() };
    expect(ctx.flags.showAnswer).toBe(false);
    expect(toggleFlag(ctx, 'showAnswer')).toBe('Debug: show right call on');
    expect(ctx.flags.showAnswer).toBe(true);
    expect(toggleFlag(ctx, 'showAnswer')).toBe('Debug: show right call off');
  });
});
