import { describe, it, expect } from 'vitest';
import { makeUnit, updateUnits, type Unit } from '../src/sim/units';
import { cellCenter } from '../src/world/map';
import { createIdle, updateIdle, idleRun, playIdle } from '../src/idle/idle';
import { IDLE_TYPES } from '../src/idle/anims';
import { createBlood, addBlood, bloodWithin, removeBlood } from '../src/combat/blood';
import { bloodSplat } from '../src/combat/effects';
import { createCleanup, callCleanup, updateCleanup, cleanupBlocked, stopShort, planDrive, rearSpot, isBody, sweepSwing,
  CLEANUP, VAN_SPAWN, type Cleanup, type CleanupEvent, type CrewJob } from '../src/cleanup/cleanup';
import type { Blood } from '../src/combat/blood';
import type { Idle } from '../src/idle/idle';

const DT = 1 / 30;
const lcg = (seed: number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const SPOT = { x: cellCenter(18), y: cellCenter(21) };

interface World { units: Unit[]; c: Cleanup; blood: Blood; idle: Idle; t: number; events: (CleanupEvent & { at: number })[] }
const setup = (): World => ({ units: [], c: createCleanup(), blood: createBlood(), idle: createIdle(), t: 0, events: [] });

/** Step the world until `until` (or the time runs out). */
function run(w: World, seconds: number, until?: () => boolean, each?: () => void) {
  const rnd = lcg(5);
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    w.t += DT;
    for (const e of updateCleanup(w.c, w.units, w.blood, DT, { idle: w.idle, rnd })) w.events.push({ ...e, at: w.t });
    updateUnits(w.units, DT);
    updateIdle(w.idle, w.units, undefined, DT, rnd);
    each?.();
    if (until?.()) return true;
  }
  return false;
}
/** A dead townsperson lying at (x, y). */
function corpse(w: World, x: number, y: number): Unit {
  const u = makeUnit(1000 + w.units.length, 'citizen', x, y, 'citizen');
  u.hp = 0; u.wander = null; w.units.push(u);
  return u;
}
const byId = (w: World, id: number) => w.units.find(u => u.id === id);
const call = (w: World, spot = SPOT): CrewJob => { const r = callCleanup(w.c, w.units, spot); if (!r.ok) throw new Error(r.reason); return r.job; };

describe('calling the cleanup crew', () => {
  it('a van with two crew in black inside comes in from the west edge of town', () => {
    const w = setup();
    const job = call(w);
    const van = byId(w, job.vanId)!;
    expect(van.type).toBe('cleanupVan');
    expect(van.x).toBeLessThan(cellCenter(1));
    expect(van).toMatchObject({ x: VAN_SPAWN.x, y: VAN_SPAWN.y });
    expect(van.crew).toHaveLength(2);
    for (const id of van.crew) expect(byId(w, id)).toMatchObject({ type: 'cleaner', vehicle: van.id, role: 'service' });
    expect(job.workers.map(x => x.id)).toEqual(van.crew);
  });

  it('drives like any vehicle: the engine catches first, then it speeds up gradually', () => {
    const w = setup();
    const van = byId(w, call(w).vanId)!;
    expect(van.engine).toBe('starting');
    const speeds: number[] = [];
    run(w, 3, undefined, () => speeds.push(van.speedNow));
    expect(speeds[5]).toBe(0);                     // still cranking
    const moving = speeds.findIndex(s => s > 0);
    expect(moving).toBeGreaterThan(0);
    expect(speeds[moving + 3]).toBeLessThan(40);   // pulls away slowly
    expect(van.x).toBeGreaterThan(VAN_SPAWN.x);
  });

  it('only one crew is out at a time', () => {
    const w = setup();
    call(w);
    expect(cleanupBlocked(w.c, w.units)).toMatch(/already out/);
    const r = callCleanup(w.c, w.units, SPOT);
    expect(r.ok).toBe(false);
  });

  it('the van stops a little short of the spot', () => {
    const w = setup();
    const job = call(w);
    const van = byId(w, job.vanId)!;
    run(w, 60, () => job.phase !== 'driving');
    expect(job.phase).toBe('unloading');
    const d = Math.hypot(van.x - SPOT.x, van.y - SPOT.y);
    expect(d).toBeLessThanOrEqual(CLEANUP.parkDist + 6);
    expect(d).toBeGreaterThan(20);
    expect(van.speedNow).toBeLessThan(1);
  });
});

describe('nothing to clean', () => {
  it('they get out, look around, get back in and drive off the west edge', () => {
    const w = setup();
    const job = call(w);
    const ids = [job.vanId, ...job.workers.map(x => x.id)];
    let looked = 0;
    const gone = run(w, 120, () => !w.c.jobs.length, () => {
      for (const x of job.workers) if (idleRun(w.idle, x.id)?.def.id === 'lookAround' && byId(w, x.id)?.vehicle === null) looked |= x.id === job.workers[0].id ? 1 : 2;
    });
    expect(gone).toBe(true);
    expect(looked).toBe(3);                         // both of them, standing outside
    expect(w.events.map(e => e.kind)).toEqual(['arrived', 'done', 'departed']);
    expect(w.events.find(e => e.kind === 'done')).toMatchObject({ bodies: 0, patches: 0 });
    for (const id of ids) expect(byId(w, id)).toBeUndefined();
    expect(w.c.served).toBe(1);
    expect(cleanupBlocked(w.c, w.units)).toBeNull(); // free for the next call
  });
});

describe('bodies and blood', () => {
  function scene() {
    const w = setup();
    const a = corpse(w, SPOT.x + 20, SPOT.y + 10), b = corpse(w, SPOT.x - 30, SPOT.y - 25);
    const far = corpse(w, SPOT.x + CLEANUP.radius + 60, SPOT.y);
    const rnd = lcg(11);
    addBlood(w.blood, bloodSplat(a, 0.4, rnd, 1.6));
    addBlood(w.blood, bloodSplat(b, 2.2, rnd, 1.6));
    const farBlood = bloodSplat({ x: SPOT.x, y: SPOT.y + CLEANUP.radius + 50 }, 0, rnd);
    addBlood(w.blood, farBlood);
    return { w, a, b, far, farBlood };
  }

  it('the bodies go into the van, the blood is swept away, and they leave with the bodies', () => {
    const { w, a, b, far, farBlood } = scene();
    const job = call(w);
    const done = run(w, 180, () => !w.c.jobs.length);
    expect(done).toBe(true);
    expect(byId(w, a.id)).toBeUndefined();
    expect(byId(w, b.id)).toBeUndefined();
    expect(byId(w, far.id)).toBeDefined();          // outside the radius: left where it lies
    expect(bloodWithin(w.blood, SPOT, CLEANUP.radius)).toHaveLength(0);
    for (const o of farBlood) expect(w.blood.blobs).toContain(o);
    const kinds = w.events.map(e => e.kind);
    expect(kinds.filter(k => k === 'loaded')).toHaveLength(2);
    expect(kinds.filter(k => k === 'swept').length).toBeGreaterThan(0);
    expect(w.events.find(e => e.kind === 'done')).toMatchObject({ bodies: 2 });
    expect(job.loaded).toEqual(expect.arrayContaining([a.id, b.id]));
  });

  it('they sweep only once every body is in the van', () => {
    const { w } = scene();
    call(w);
    run(w, 180, () => !w.c.jobs.length);
    const lastLoad = Math.max(...w.events.filter(e => e.kind === 'loaded').map(e => e.at));
    const firstSweep = Math.min(...w.events.filter(e => e.kind === 'swept').map(e => e.at));
    expect(firstSweep).toBeGreaterThan(lastLoad);
  });

  it('a body is dragged behind its worker to the back of the van, then rides inside, hidden', () => {
    const { w, a, b } = scene();
    const job = call(w);
    let dragged = 0, swung = 0;
    run(w, 180, () => job.loaded.length === 2, () => {
      for (const x of job.workers) {
        const u = byId(w, x.id)!;
        if (x.task === 'carry' && x.body !== null) {
          const body = byId(w, x.body)!;
          expect(body.scripted).toBe(true);
          expect(Math.hypot(body.x - u.x, body.y - u.y)).toBeLessThan(u.r + 12);
          dragged++;
        }
        if (sweepSwing(w.c, x.id) !== 0) swung++;
      }
    });
    expect(dragged).toBeGreaterThan(10);
    expect(swung).toBe(0);
    const van = byId(w, job.vanId)!;
    for (const body of [a, b]) {
      expect(body.vehicle).toBe(van.id);              // in the back, carried along (not on a seat)
      expect(van.crew).not.toContain(body.id);
    }
    // they were loaded at the rear doors
    const rear = rearSpot(van);
    expect(Math.hypot(rear.x - van.x, rear.y - van.y)).toBeGreaterThan(25);
  });

  it('the rear doors open while they work and shut before they drive off', () => {
    const { w } = scene();
    const job = call(w);
    let open = 0;
    run(w, 180, () => job.phase === 'leaving', () => { open = Math.max(open, job.doors); });
    expect(open).toBe(1);
    run(w, 2);
    expect(job.doors).toBe(0);
  });

  it('blood alone is swept up too, with the broom swinging', () => {
    const w = setup();
    addBlood(w.blood, bloodSplat(SPOT, 1, lcg(2), 1.4));
    const job = call(w);
    let swung = 0;
    run(w, 120, () => !w.c.jobs.length, () => { for (const x of job.workers) if (sweepSwing(w.c, x.id) !== 0) swung++; });
    expect(w.blood.blobs).toHaveLength(0);
    expect(swung).toBeGreaterThan(0);
    expect(w.events.find(e => e.kind === 'done')).toMatchObject({ bodies: 0 });
  });
});

describe('helpers', () => {
  it('stopShort ends the drive where it first comes within the distance', () => {
    const Y = cellCenter(21); // open ground
    const path = [{ x: 100, y: Y }, { x: 200, y: Y }, { x: 300, y: Y }];
    const cut = stopShort(path, { x: 60, y: Y }, { x: 300, y: Y }, 64);
    expect(cut).toHaveLength(3);
    expect(cut[2].x).toBeCloseTo(236, 0);
    expect(stopShort(path, { x: 290, y: Y }, { x: 300, y: Y }, 64)).toEqual([]);
    expect(stopShort(path, { x: 60, y: Y }, { x: 300, y: Y + 500 }, 64)).toEqual(path);
  });

  it('a spot vehicles cannot reach exactly still gets a drive to somewhere near', () => {
    const inBuilding = { x: cellCenter(24), y: cellCenter(27) }; // inside Ranger HQ
    expect(planDrive(VAN_SPAWN, inBuilding)).not.toBeNull();
  });

  it('only the dead lying on the ground count as bodies', () => {
    const alive = makeUnit(1, 'citizen', 0, 0, 'citizen');
    const dead = { ...alive, hp: 0 };
    expect(isBody(alive)).toBe(false);
    expect(isBody(dead)).toBe(true);
    expect(isBody({ ...dead, vehicle: 5 })).toBe(false);
    expect(isBody({ ...dead, scripted: true })).toBe(false);
  });

  it('removeBlood wipes only the given blobs', () => {
    const b = createBlood();
    const s = bloodSplat({ x: 50, y: 50 }, 0, lcg(1));
    addBlood(b, s);
    const v = b.version;
    removeBlood(b, s.slice(0, 2));
    expect(b.blobs).toHaveLength(s.length - 2);
    expect(b.version).toBeGreaterThan(v);
  });
});

describe('scripted idle animations', () => {
  it('playIdle plays the look-around on a type with no idle animations of its own, then stops', () => {
    expect(IDLE_TYPES).not.toContain('cleaner');
    const idle = createIdle();
    const u = makeUnit(1, 'cleaner', cellCenter(18), cellCenter(21), 'service');
    const r = playIdle(idle, u, 'lookAround', lcg(4))!;
    expect(r.def.id).toBe('lookAround');
    let t = 0;
    while (idleRun(idle, u.id) && t < 20) { updateIdle(idle, [u], undefined, DT, lcg(4)); t += DT; }
    expect(t).toBeGreaterThan(r.dur - 0.1);
    expect(t).toBeLessThan(r.dur + 0.5);
    for (let i = 0; i < 3000; i++) updateIdle(idle, [u], undefined, DT, lcg(4)); // never picks one at random
    expect(idleRun(idle, u.id)).toBeNull();
  });

  it('a scripted look-around stops when the unit is given something to do', () => {
    const idle = createIdle();
    const u = makeUnit(1, 'cleaner', cellCenter(18), cellCenter(21), 'service');
    playIdle(idle, u, 'lookAround');
    updateIdle(idle, [u], undefined, DT);
    expect(idleRun(idle, u.id)).not.toBeNull();
    u.path = [{ x: u.x + 40, y: u.y }];
    updateIdle(idle, [u], undefined, DT);
    expect(idleRun(idle, u.id)).toBeNull();
  });
});
