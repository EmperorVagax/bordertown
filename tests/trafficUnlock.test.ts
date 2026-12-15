import { describe, expect, it } from 'vitest';
import { newTrafficOn, trafficForDay, vehiclesForDay, TRAFFIC_UNLOCKS } from '../src/content';
import { Campaign } from '../src/campaign/campaign';
import { createEconomy } from '../src/economy/economy';
import { createTraffic, updateTraffic, spawnCar, CONVOY_SIZE, KIND_TYPES } from '../src/sim/traffic';
import { createBarrier, removeBarrier } from '../src/sim/barrier';
import { createRoadGate, removeRoadGate } from '../src/sim/roadGate';
import { TYPES } from '../src/sim/templates';
import type { Unit } from '../src/sim/units';

const lcg = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

describe('traffic unlock schedule', () => {
  it('follows the design doc day numbers', () => {
    expect(trafficForDay(1)).toEqual(['pedestrian']);
    expect(trafficForDay(5)).toEqual(['pedestrian']);
    expect(trafficForDay(6)).toEqual(['pedestrian', 'car']);
    expect(trafficForDay(9)).toEqual(['pedestrian', 'car']);
    expect(trafficForDay(10)).toEqual(['pedestrian', 'car', 'truck', 'bus']);
    expect(trafficForDay(15)).toHaveLength(4);
    expect(trafficForDay(16)).toEqual(['pedestrian', 'car', 'truck', 'bus', 'military', 'convoy', 'vip']);
    expect(trafficForDay(30)).toEqual(trafficForDay(16));
  });
  it('splits out vehicles and the kinds new on a day', () => {
    expect(vehiclesForDay(5)).toEqual([]);
    expect(vehiclesForDay(10)).toEqual(['car', 'truck', 'bus']);
    expect(newTrafficOn(1)).toEqual(['pedestrian']);
    expect(newTrafficOn(6)).toEqual(['car']);
    expect(newTrafficOn(7)).toEqual([]);
    expect(newTrafficOn(16)).toEqual(['military', 'convoy', 'vip']);
  });
  it('reads any table it is given', () => {
    const table = [{ day: 1, kinds: ['car' as const], note: '' }, { day: 3, kinds: ['car' as const, 'bus' as const], note: '' }];
    expect(trafficForDay(3, table)).toEqual(['car', 'bus']);
  });
  it('keeps the data in day order with every vehicle kind backed by unit types', () => {
    const days = TRAFFIC_UNLOCKS.map(u => u.day);
    expect([...days].sort((a, b) => a - b)).toEqual(days);
    for (const types of Object.values(KIND_TYPES)) for (const t of types) expect(TYPES[t]).toBeDefined();
  });
});

describe('campaign records traffic unlocks', () => {
  it('unlocks kinds as days start and announces only new ones', () => {
    const c = new Campaign(createEconomy());
    const seen: [number, string[]][] = [];
    c.bus.on('trafficUnlocked', e => seen.push([e.day, e.kinds]));
    c.begin();
    for (let d = 1; d < 10; d++) for (let p = 0; p < 3; p++) c.flow.advance(); // morning, shift, report: next day
    expect(c.day).toBe(10);
    expect(c.state.unlocks).toEqual(expect.arrayContaining(['traffic:pedestrian', 'traffic:car', 'traffic:truck', 'traffic:bus']));
    expect(c.state.unlocks).not.toContain('traffic:convoy');
    expect(seen).toEqual([[1, ['pedestrian']], [6, ['car']], [10, ['truck', 'bus']]]);
  });
});

describe('road spawns by day', () => {
  const road = () => ({ barrier: createBarrier(false, false), gate: createRoadGate(true) });
  const tick = (kinds: Parameters<typeof createTraffic>[1], secs: number) => {
    const units: Unit[] = [], r = road();
    const t = createTraffic(units, { spawnEvery: [1, 1], maxCars: 3, ...kinds }, lcg(3));
    const kindsSeen = new Set<string>();
    for (let i = 0; i < secs * 10; i++) { updateTraffic(t, units, r.barrier, r.gate, 0.1); t.cars.forEach(c => kindsSeen.add(c.kind)); }
    removeBarrier(r.barrier); removeRoadGate(r.gate);
    return { t, kindsSeen };
  };
  it('sends no vehicles while none are unlocked', () => {
    expect(tick({ kinds: [] }, 30).kindsSeen.size).toBe(0);
  });
  it('sends only unlocked kinds', () => {
    const { kindsSeen } = tick({ kinds: ['truck', 'bus'] }, 30);
    expect(kindsSeen.size).toBeGreaterThan(0);
    for (const k of kindsSeen) expect(['truck', 'bus']).toContain(k);
  });
  it('a convoy arrives as several military trucks in a row', () => {
    const units: Unit[] = [];
    const t = createTraffic(units, { kinds: [], spawnEvery: null, maxCars: 5 }, lcg(1));
    const first = spawnCar(t, units, 'convoy')!;
    expect(first.kind).toBe('convoy');
    expect(units.find(u => u.id === first.id)!.type).toBe('militaryTruck');
    expect(t.convoyLeft).toBe(CONVOY_SIZE - 1);
  });
  it('the debug menu still spawns a car on a quiet day', () => {
    const units: Unit[] = [];
    const t = createTraffic(units, { kinds: [], spawnEvery: null }, lcg(1));
    expect(spawnCar(t, units)!.kind).toBe('car');
  });
});
