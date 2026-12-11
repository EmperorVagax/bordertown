import { describe, it, expect } from 'vitest';
import { makeUnit, updateUnits, type Unit } from '../src/sim/units';
import { cellCenter } from '../src/world/map';
import { createIdle, updateIdle, idleRun, playIdle } from '../src/idle/idle';
import { IDLE_TYPES } from '../src/idle/anims';
import { createBlood, addBlood, bloodWithin, removeBlood } from '../src/combat/blood';
import { bloodSplat } from '../src/combat/effects';
import { createCleanup, callCleanup, updateCleanup, cleanupBlocked, stopShort, planDrive, rearSpot, isBody, sweepSwing, nearestDock,
  CLEANUP, VAN_SPAWN, type Cleanup, type CleanupEvent, type CrewJob } from '../src/cleanup/cleanup';
import type { Blood } from '../src/combat/blood';
import type { Idle } from '../src/idle/idle';
import { createBarrier, updateBarrier, removeBarrier, type Barrier } from '../src/sim/barrier';
import { createRoadGate, updateRoadGate, removeRoadGate } from '../src/sim/roadGate';
import { createTraffic, updateTraffic } from '../src/sim/traffic';
import { findPath, freeCellsNear } from '../src/sim/pathfinding';
import { isRoadCell, cellOf } from '../src/world/map';
import { routeLegs, northOfWall, GATE_SOUTH } from '../src/cleanup/cleanup';
import { TYPES } from '../src/sim/templates';

const DT = 1 / 30;
const lcg = (seed: number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const SPOT = { x: cellCenter(18), y: cellCenter(21) };

interface World { units: Unit[]; c: Cleanup; blood: Blood; idle: Idle; t: number; events: (CleanupEvent & { at: number })[] }
const setup = (): World => ({ units: [], c: createCleanup(), blood: createBlood(), idle: createIdle(), t: 0, events: [] });

/** Step the world until `until` (or the time runs out). */
function run(w: World, seconds: number, until?: () => boolean, each?: () => void, barrier?: Barrier) {
  const rnd = lcg(5);
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    w.t += DT;
    if (barrier) updateBarrier(barrier, w.units, DT);
    for (const e of updateCleanup(w.c, w.units, w.blood, DT, { idle: w.idle, rnd, barrier })) w.events.push({ ...e, at: w.t });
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

  it('up to two crews are out at a time', () => {
    const w = setup();
    call(w);
    expect(cleanupBlocked(w.c, w.units)).toMatch(/west edge/); // the first van is still in the way
    run(w, 6);
    call(w, { x: cellCenter(40), y: cellCenter(21) });
    expect(w.c.jobs).toHaveLength(2);
    run(w, 6);
    expect(cleanupBlocked(w.c, w.units)).toMatch(/already out/);
    expect(callCleanup(w.c, w.units, SPOT).ok).toBe(false);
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
    const far = corpse(w, SPOT.x + CLEANUP.sight + 120, SPOT.y);
    const rnd = lcg(11);
    addBlood(w.blood, bloodSplat(a, 0.4, rnd, 1.6));
    addBlood(w.blood, bloodSplat(b, 2.2, rnd, 1.6));
    const farBlood = bloodSplat({ x: SPOT.x, y: SPOT.y + CLEANUP.sight + 90 }, 0, rnd);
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
    expect(byId(w, far.id)).toBeDefined();          // out of sight of anything they cleared: left where it lies
    expect(bloodWithin(w.blood, SPOT, CLEANUP.sight)).toHaveLength(0);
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

describe('searching further', () => {
  it('a trail of bodies leads them on past what they could see from the spot, but not past their range', () => {
    const w = setup();
    const trail = [1, 2, 3, 4, 5, 6, 7, 8].map(i => corpse(w, SPOT.x + i * 100, SPOT.y));
    const job = call(w);
    run(w, 400, () => !w.c.jobs.length || job.phase === 'leaving');
    expect(job.seen.length).toBeGreaterThan(1);       // they saw on from what they cleared
    const taken = trail.filter(b => job.loaded.includes(b.id));
    expect(taken.map(b => b.id)).toEqual(trail.slice(0, taken.length).map(b => b.id)); // nearest first, in a chain
    expect(taken.length * 100).toBeGreaterThan(CLEANUP.sight + 100); // well past the first look (body i lay i * 100 px out)
    expect(taken.length).toBeLessThan(trail.length);   // the far end is beyond their range from the van
    for (const b of trail.slice(taken.length)) expect(byId(w, b.id)!.vehicle).toBeNull();
  });

  it('a body just out of sight of everything is left alone', () => {
    const w = setup();
    const near = corpse(w, SPOT.x + 30, SPOT.y), lone = corpse(w, SPOT.x + 30 + CLEANUP.sight + 40, SPOT.y);
    const job = call(w);
    run(w, 200, () => !w.c.jobs.length);
    expect(job.loaded).toEqual([near.id]);
    expect(byId(w, lone.id)!.vehicle).toBeNull();
  });
});

describe('two crews', () => {
  it('never go for the same body or the same blood', () => {
    const w = setup();
    const bodies = [0, 1, 2, 3, 4].map(i => corpse(w, SPOT.x - 40 + i * 30, SPOT.y + (i % 2) * 30));
    for (const b of bodies) addBlood(w.blood, bloodSplat(b, 1, lcg(b.id), 1.4));
    const a = call(w);
    run(w, 5);
    const b = call(w, { x: SPOT.x + 20, y: SPOT.y + 10 });
    run(w, 300, () => !w.c.jobs.length, () => {
      const onBody = [...a.workers, ...b.workers].map(x => x.body).filter(x => x !== null);
      expect(new Set(onBody).size).toBe(onBody.length);
      const blobs = [...a.workers, ...b.workers].flatMap(x => x.patch?.blobs ?? []);
      expect(new Set(blobs).size).toBe(blobs.length);
    });
    expect(w.c.jobs).toHaveLength(0);
    const loaded = [...a.loaded, ...b.loaded];
    expect(loaded.sort()).toEqual(bodies.map(x => x.id).sort());
    expect(w.blood.blobs).toHaveLength(0);
    expect(w.c.claimed.size).toBe(0);
    expect(w.c.claimedBlobs.size).toBe(0);
  });
});

describe('driving on the roads', () => {
  /** Share of a path's length that lies on paved road. */
  const onRoad = (path: { x: number; y: number }[], from: { x: number; y: number }) => {
    let all = 0, road = 0, prev = from;
    for (const p of path) {
      const n = Math.ceil(Math.hypot(p.x - prev.x, p.y - prev.y) / 4);
      for (let i = 0; i < n; i++) {
        const x = prev.x + (p.x - prev.x) * (i + 0.5) / n, y = prev.y + (p.y - prev.y) * (i + 0.5) / n;
        all++; if (isRoadCell(cellOf(x), cellOf(y))) road++;
      }
      prev = p;
    }
    return road / all;
  };

  it('the van keeps to the road where plain pathfinding would cut across the grass', () => {
    const to = { x: cellCenter(31), y: cellCenter(19) }; // on the main road, south of the gate
    const plain = findPath(VAN_SPAWN.x, VAN_SPAWN.y, 15, to.x, to.y, 'vehicle')!;
    const roads = findPath(VAN_SPAWN.x, VAN_SPAWN.y, 15, to.x, to.y, 'vehicle', true)!;
    expect(onRoad(roads, VAN_SPAWN)).toBeGreaterThan(0.8); // the first cells, at the map edge, are grass
    expect(onRoad(roads, VAN_SPAWN)).toBeGreaterThan(onRoad(plain, VAN_SPAWN) + 0.2);
  });

  it('only the player\'s own vehicles are marked controllable (seat markers show on those alone)', () => {
    expect(TYPES.jeep.controllable).toBe(true);
    expect(TYPES.cleanupVan.controllable).toBe(false);
    expect(TYPES.carA.controllable).toBe(false);
    expect(TYPES.cleanupVan.roads).toBe(true);
  });

  it('a spot across the wall is reached through the road gate', () => {
    const legs = routeLegs(VAN_SPAWN, { x: cellCenter(40), y: cellCenter(10) }, true);
    expect(legs).toHaveLength(2);
    expect(legs[0].to).toEqual(GATE_SOUTH);
    expect(legs[1]).toMatchObject({ gate: true, park: true });
    expect(routeLegs(VAN_SPAWN, SPOT)).toHaveLength(1);
  });

  it('with the barrier down it raises it, drives through, lowers it behind itself, and does the same on the way back', () => {
    const barrier = createBarrier(false);
    try {
      const w = setup();
      const [cx, cy] = freeCellsNear(cellCenter(40), cellCenter(11), 1, 'vehicle')[0];
      const north = { x: cellCenter(cx), y: cellCenter(cy) };
      const dead = corpse(w, north.x - 40, north.y);
      const job = call(w, north);
      let raised = 0, vanNorth = false;
      run(w, 200, () => job.phase !== 'driving', () => { if (barrier.open) raised = 1; }, barrier);
      const van = byId(w, job.vanId)!;
      expect(raised).toBe(1);                         // it went up for the van ...
      expect(northOfWall(van)).toBe(true);            // ... the van got through ...
      expect(Math.hypot(van.x - north.x, van.y - north.y)).toBeLessThan(CLEANUP.parkDist + 60);
      run(w, 3, undefined, undefined, barrier);
      expect(barrier.open).toBe(false);               // ... and it came down again behind it
      raised = 0;
      const gone = run(w, 300, () => !w.c.jobs.length, () => { if (barrier.open) raised = 1; if (byId(w, job.vanId) && northOfWall(byId(w, job.vanId)!)) vanNorth = true; }, barrier);
      expect(gone).toBe(true);                        // back out through the gate and off the west edge
      expect(vanNorth).toBe(true);
      expect(raised).toBe(1);
      expect(barrier.open).toBe(false);
      expect(job.loaded).toEqual([dead.id]);
    } finally { removeBarrier(barrier); }
  });
});

describe('the van and the game\'s road gates', () => {
  it('with the sliding gate shut, the staff open it for the van and shut it behind; the automatic boom lifts and drops by itself', () => {
    const barrier = createBarrier(false, false), gate = createRoadGate(false);
    try {
      const w = setup();
      const traffic = createTraffic(w.units, { spawnEvery: null }, lcg(9));
      const [cx, cy] = freeCellsNear(cellCenter(40), cellCenter(8), 1, 'vehicle')[0];
      const north = { x: cellCenter(cx), y: cellCenter(cy) };
      corpse(w, north.x - 40, north.y);
      const job = call(w, north);
      const rnd = lcg(5);
      let gateOpened = false, boomUp = false;
      const step = () => {
        updateBarrier(barrier, w.units, DT); updateRoadGate(gate, w.units, DT);
        updateCleanup(w.c, w.units, w.blood, DT, { idle: w.idle, rnd, barrier, roadGate: gate });
        updateTraffic(traffic, w.units, barrier, gate, DT);
        updateUnits(w.units, DT); updateIdle(w.idle, w.units, undefined, DT, rnd);
        gateOpened ||= gate.open; boomUp ||= barrier.open;
      };
      for (let i = 0; i < 300 / DT && job.phase === 'driving'; i++) step();
      const van = byId(w, job.vanId)!;
      expect(gateOpened && boomUp).toBe(true);
      expect(northOfWall(van)).toBe(true);
      for (let i = 0; i < 5 / DT; i++) step();
      expect(gate.open).toBe(false);     // shut again behind the van, as the player left it
      expect(barrier.open).toBe(false);  // and the boom came down by itself
    } finally { removeBarrier(barrier); removeRoadGate(gate); }
  });
});

describe('helpers', () => {
  it('a body goes in through the nearest door: either side or the back', () => {
    const van = makeUnit(1, 'cleanupVan', cellCenter(18), cellCenter(21), 'service');
    van.heading = 0; // facing east: left is north, right is south
    expect(nearestDock(van, { x: van.x - 80, y: van.y }).dock).toBe('rear');
    expect(nearestDock(van, { x: van.x - 4, y: van.y - 60 }).dock).toBe('left');
    expect(nearestDock(van, { x: van.x - 4, y: van.y + 60 }).dock).toBe('right');
    const side = nearestDock(van, { x: van.x, y: van.y + 60 }).at;
    expect(side.y - van.y).toBeGreaterThan(14);
  });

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
