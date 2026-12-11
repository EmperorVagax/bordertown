import { describe, it, expect } from 'vitest';
import { createUnits, updateUnits, type Unit } from '../src/sim/units';
import { createCheckpoint, updateCheckpoint, spawnTraveller, travellerById, EXIT_SPOT, type Checkpoint } from '../src/sim/checkpoint';
import { DEFAULT_PAPERS } from '../src/sim/papers';
import { TRAVELLER_BEHAVIORS, FLEE } from '../src/sim/travellerBehaviors';
import { createCombat, updateCombat, canAttack, hitChance, setStance, type Combat } from '../src/combat/combat';
import { WEAPONS } from '../src/combat/weapons';
import { PURSUIT, STAGGER } from '../src/combat/tactics';
import { areHostile } from '../src/combat/factions';
import { DEBUG_ACTIONS } from '../src/debug/actions';
import { createEconomy } from '../src/economy/economy';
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
    const ctx = { economy, checkpoint: cp, traffic: createTraffic(units), units };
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
