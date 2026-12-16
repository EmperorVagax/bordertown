import { describe, it, expect } from 'vitest';
import { createUnits, updateUnits, type Unit } from '../src/sim/units';
import { createCheckpoint, updateCheckpoint, spawnTraveller, arrivalRate, type Checkpoint } from '../src/sim/checkpoint';
import { createTraffic, spawnCar, updateTraffic, type Traffic } from '../src/sim/traffic';
import { createClimbers, startClimb } from '../src/sim/climbers';
import { createCombat } from '../src/combat/combat';
import { createDetention } from '../src/prison/detention';
import { createPrison } from '../src/prison/prison';
import { createIdle } from '../src/idle/idle';
import { createBarrier } from '../src/sim/barrier';
import { createRoadGate } from '../src/sim/roadGate';
import { CLIMB_EVENTS, type ClimbEventId } from '../src/sim/climbEvents';
import { closeBorder, resetDay, recordHomes, visitorsAbout, type Home } from '../src/sim/dayCycle';

const DT = 1 / 60;
const seeded = (s = 7) => () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;

function world() {
  const units = createUnits(seeded(3));
  const checkpoint = createCheckpoint(units, { judge: 'player' }, seeded());
  const traffic = createTraffic(units, { kinds: ['car'] }, seeded(5));
  const w = { units, checkpoint, traffic, climbers: createClimbers(), combat: createCombat(units), detention: createDetention(createPrison()), idle: createIdle() };
  const homes = new Map<number, Home>();
  recordHomes(homes, units);
  return { w, homes };
}
function run(units: Unit[], cp: Checkpoint, t: Traffic, seconds: number) {
  const barrier = createBarrier(false, false), gate = createRoadGate(true);
  for (let i = 0; i < Math.round(seconds / DT); i++) { updateCheckpoint(cp, units, DT); updateTraffic(t, units, barrier, gate, DT); updateUnits(units, DT); }
}

describe('closing the border at the end of the day', () => {
  it('stops arrivals and turns the whole line back', () => {
    const { w } = world();
    for (let i = 0; i < 4; i++) spawnTraveller(w.checkpoint, w.units);
    run(w.units, w.checkpoint, w.traffic, 20);
    const queued = w.checkpoint.line.length + (w.checkpoint.current !== null ? 1 : 0);
    expect(queued).toBeGreaterThan(0);
    expect(closeBorder(w.checkpoint, w.traffic)).toBe(queued);
    expect(w.checkpoint.line).toEqual([]);
    expect(w.checkpoint.current).toBeNull();
    expect(arrivalRate(w.checkpoint)).toBe(0);
    for (const tr of w.checkpoint.travellers.values()) expect(tr.stage).toBe('turnedBack');
    const before = w.units.length;
    run(w.units, w.checkpoint, w.traffic, 60);
    expect(w.units.length).toBeLessThan(before); // they walk off the map
    expect(w.traffic.cars.length).toBe(0);       // and no car turns up while shut
  });
});

describe('a new day resets the map', () => {
  it('clears travellers, cars and climbers, empties the queue and sends the staff home', () => {
    const { w, homes } = world();
    for (let i = 0; i < 5; i++) spawnTraveller(w.checkpoint, w.units);
    spawnCar(w.traffic, w.units, 'car');
    startClimb(w.climbers, w.checkpoint, w.units, Object.keys(CLIMB_EVENTS)[0] as ClimbEventId, seeded(9));
    run(w.units, w.checkpoint, w.traffic, 15);
    const guard = w.units.find(u => u.type === 'guard')!, soldier = w.units.find(u => u.role === 'enemy')!;
    guard.x += 120; guard.path = [{ x: 0, y: 0 }]; soldier.y += 80;
    closeBorder(w.checkpoint, w.traffic);

    const removed = resetDay(w, homes);
    expect(removed.length).toBeGreaterThan(5);
    expect(visitorsAbout(w.units)).toBe(0);
    expect(w.units.some(u => u.role === 'motorist')).toBe(false);
    expect(w.checkpoint.line).toEqual([]);
    expect(w.checkpoint.current).toBeNull();
    expect(w.checkpoint.travellers.size).toBe(0);
    expect(w.checkpoint.closed).toBe(false);
    expect(arrivalRate(w.checkpoint)).toBeGreaterThan(0);
    expect(w.traffic.cars).toEqual([]);
    expect(w.traffic.shut).toBe(false);
    expect(w.climbers.groups).toEqual([]);
    for (const u of [guard, soldier]) {
      const h = homes.get(u.id)!;
      expect([u.x, u.y]).toEqual([h.x, h.y]);
      expect(u.path).toEqual([]);
    }
    expect(w.units.find(u => u.id === w.traffic.officerId)).toBeTruthy(); // road staff stay
    expect(w.units.find(u => u.id === w.checkpoint.inspectorId)).toBeTruthy();
  });

  it('keeps prisoners and the fallen where they are', () => {
    const { w, homes } = world();
    const a = spawnTraveller(w.checkpoint, w.units)!;
    run(w.units, w.checkpoint, w.traffic, 3);
    const b = spawnTraveller(w.checkpoint, w.units)!;
    a.captive = 'jailed'; b.hp = 0;
    resetDay(w, homes);
    expect(w.units).toContain(a);
    expect(w.units).toContain(b);
  });

  it('arrivals start again the next day', () => {
    const { w, homes } = world();
    closeBorder(w.checkpoint, w.traffic);
    resetDay(w, homes);
    run(w.units, w.checkpoint, w.traffic, 30);
    expect(w.checkpoint.travellers.size).toBeGreaterThan(0);
  });
});
