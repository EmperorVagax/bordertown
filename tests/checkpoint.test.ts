import { describe, it, expect } from 'vitest';
import { createUnits, updateUnits, isControllable, type Unit } from '../src/sim/units';
import { createCheckpoint, updateCheckpoint, decide, awaitingDecision, checkProgress, toggleCheckpoint, hitBooth, queueSpot, RETURN_SPOT, CHECK_SPOT, INSPECTOR_SPOT, type Checkpoint, type CheckpointOptions, travellerById, rightCall } from '../src/sim/checkpoint';
import { DEFAULT_PAPERS } from '../src/sim/papers';
import { canStand } from '../src/sim/pathfinding';
import { STOP_LINE_Y, TS, WALL_Y0, WALL_Y1, FOOT_X, GATE_X0, BOOTH_X, BOOTH_Y } from '../src/config';
import { isBlockedCell, cellOf } from '../src/world/map';

const DT = 1 / 60;
/** Seeded randomness so runs are repeatable. */
const seeded = (s = 7) => () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;

/** Rangers and jeeps, no wandering townsfolk: they stroll at random and could bump a traveller aside. */
/** Valid papers for everyone unless a test asks otherwise: these tests are about the flow. */
function setup(opts: Partial<CheckpointOptions> = {}) {
  const units = createUnits(seeded(3)).filter(u => u.role !== 'citizen');
  const cp = createCheckpoint(units, { papers: { ...DEFAULT_PAPERS, expiredChance: 0 }, catchChance: 0, ...opts }, seeded());
  return { units, cp };
}
function run(units: Unit[], cp: Checkpoint, seconds: number, each?: (cleared: number[]) => void) {
  // `cleared`: ids let through this tick
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    const c = updateCheckpoint(cp, units, DT).filter(r => r.admit).map(r => r.id);
    updateUnits(units, DT);
    each?.(c);
  }
}

describe('border checkpoint', () => {
  it('the layout is walkable: queue and check spot are free ground on the footpath, north of the wall', () => {
    for (const p of [CHECK_SPOT, queueSpot(0), queueSpot(5)]) {
      expect(cellOf(p.x)).toBe(FOOT_X);
      expect(canStand(p.x, p.y, 9)).toBe(true);
      expect(p.y).toBeLessThan(WALL_Y0 * TS);
    }
    expect(queueSpot(0).y).toBeLessThan(STOP_LINE_Y * TS);  // waiting happens behind the stop line
    expect(CHECK_SPOT.y).toBeGreaterThan(STOP_LINE_Y * TS); // the check happens past it
  });

  it('the footpath runs beside the road and has its own gap in the wall', () => {
    expect(FOOT_X).toBeLessThan(GATE_X0);
    expect(isBlockedCell(FOOT_X, WALL_Y0)).toBe(false);
    expect(isBlockedCell(FOOT_X, WALL_Y1)).toBe(false);
  });

  it('the inspector sits inside the booth, facing the window, and stays put', () => {
    expect(cellOf(INSPECTOR_SPOT.x)).toBe(BOOTH_X);
    expect(cellOf(INSPECTOR_SPOT.y)).toBeGreaterThanOrEqual(BOOTH_Y);
    expect(cellOf(INSPECTOR_SPOT.y)).toBeLessThanOrEqual(BOOTH_Y + 1);
    expect(isBlockedCell(BOOTH_X, BOOTH_Y)).toBe(true); // nobody else can walk into the booth
    expect(Math.abs(INSPECTOR_SPOT.y - CHECK_SPOT.y)).toBeLessThan(1); // level with the window
  });

  it('adds a stationary inspector that the player does not control', () => {
    const { units, cp } = setup();
    const insp = units.find(u => u.id === cp.inspectorId)!;
    expect(insp.role).toBe('inspector');
    expect(insp.type).toBe('inspector');
    run(units, cp, 20);
    expect(Math.hypot(insp.x - INSPECTOR_SPOT.x, insp.y - INSPECTOR_SPOT.y)).toBeLessThan(4);
    expect(isControllable(insp)).toBe(false);
    expect(units.filter(u => u.role !== 'inspector' && u.role !== 'traveller').length).toBe(createUnits().filter(u => u.role !== 'citizen').length);
  });

  it('travellers arrive from the north and wait in line behind the stop line, one checked at a time', () => {
    const { units, cp } = setup({ spawnEvery: [1, 1], checkTime: [30, 30] }); // slow check: the line builds up
    let maxChecking = 0;
    run(units, cp, 25, () => {
      const travellers = units.filter(u => u.role === 'traveller');
      maxChecking = Math.max(maxChecking, [...cp.travellers.values()].filter(t => t.stage === 'checking').length);
      for (const id of cp.line) expect(units.find(u => u.id === id)!.y).toBeLessThan(STOP_LINE_Y * TS); // nobody waiting crosses the line
      expect(travellers.length).toBeLessThanOrEqual(cp.opts.maxQueue + 1);
    });
    expect(maxChecking).toBe(1);
    expect(cp.line.length).toBeGreaterThanOrEqual(3);
    // the front of the line stands on the first spot, the next one right behind
    const [a, b] = cp.line.map(id => units.find(u => u.id === id)!);
    expect(Math.hypot(a.x - queueSpot(0).x, a.y - queueSpot(0).y)).toBeLessThan(6);
    expect(Math.hypot(b.x - queueSpot(1).x, b.y - queueSpot(1).y)).toBeLessThan(6);
    const p = checkProgress(cp)!;
    expect(p).not.toBeNull();
    expect(p.k).toBeGreaterThan(0);
    expect(p.k).toBeLessThan(1);
  });

  it('the line stops growing when every waiting spot is taken', () => {
    const { units, cp } = setup({ spawnEvery: [0.5, 0.5], checkTime: [999, 999], maxQueue: 4 });
    run(units, cp, 40);
    expect(cp.line.length).toBe(4);
    expect(units.filter(u => u.role === 'traveller').length).toBe(5); // 4 waiting + 1 at the booth
  });

  it('the check progresses to done, then the traveller walks through the gate and leaves the map', () => {
    const { units, cp } = setup({ spawnEvery: [999, 999], checkTime: [4, 4] });
    const seen: number[] = [];
    let last = -1, id = -1, crossed = false;
    run(units, cp, 60, c => {
      const p = checkProgress(cp);
      if (p) { id = p.id; expect(p.k).toBeGreaterThanOrEqual(last === -1 ? 0 : last); last = p.k; }
      seen.push(...c);
      const u = units.find(x => x.id === id);
      if (u && u.y > (WALL_Y1 + 1) * TS) crossed = true;
    });
    expect(seen).toEqual([id]);
    expect(cp.served).toBe(1);
    expect(crossed).toBe(true);
    expect(units.some(u => u.id === id)).toBe(false);   // walked off the south edge
    expect(cp.travellers.size).toBe(0);
  });

  it('keeps a sparse, steady flow on the footpath over five minutes', () => {
    const { units, cp } = setup();
    let offPath = 0;
    run(units, cp, 300, () => {
      for (const u of units) if (u.role === 'traveller') {
        if (cellOf(u.x) !== FOOT_X) offPath++;
        expect(isControllable(u)).toBe(false);
        expect(u.wander).toBeNull(); // they head for the booth, they don't stroll
      }
    });
    expect(cp.served).toBeGreaterThanOrEqual(10);
    expect(cp.served).toBeLessThanOrEqual(40); // sparse: well under one every few seconds
    expect(offPath).toBe(0); // travellers keep to the footpath, never the road
    for (const u of units) if (u.role !== 'inspector') expect(canStand(u.x, u.y, u.r)).toBe(true);
  }, 20000); // five simulated minutes: slow on a busy CI runner

  it('still works with townsfolk wandering about', () => {
    const units = createUnits(seeded(11));
    const cp = createCheckpoint(units, { wantedChance: 0 }, seeded()); // nobody wanted: this is about the flow
    run(units, cp, 240);
    expect(cp.served).toBeGreaterThanOrEqual(8);
  });

  it('closing the booth mid-check sends that traveller back north; the line waits until it opens', () => {
    const { units, cp } = setup({ spawnEvery: [2, 2], checkTime: [20, 20] });
    run(units, cp, 25);
    const p = checkProgress(cp)!;
    expect(p).not.toBeNull();
    const waiting = cp.line.length;
    expect(waiting).toBeGreaterThan(0);
    expect(toggleCheckpoint(cp)).toEqual({ closed: true, turnedBack: p.id });
    expect(checkProgress(cp)).toBeNull();
    let minY = Infinity, maxX = 0;
    run(units, cp, 30, () => {
      const u = units.find(x => x.id === p.id);
      if (u) { minY = Math.min(minY, u.y); maxX = Math.max(maxX, u.x); }
      expect(cp.current).toBeNull(); // nobody is called while closed
    });
    expect(units.some(u => u.id === p.id)).toBe(false); // walked off the north edge
    expect(minY).toBeLessThan(RETURN_SPOT.y + 13);
    expect(maxX).toBeGreaterThan(30 * 32); // crossed the road on the zebra
    expect(cp.turnedBack).toBe(1);
    expect(cp.served).toBe(0);
    expect(cp.line.length).toBeGreaterThanOrEqual(waiting); // still waiting
    expect(toggleCheckpoint(cp)).toEqual({ closed: false, turnedBack: null });
    run(units, cp, 8);
    expect(cp.current).not.toBeNull();             // the next one is called forward again
  });

  it('closing an idle booth turns nobody back', () => {
    const { cp } = setup();
    expect(toggleCheckpoint(cp)).toEqual({ closed: true, turnedBack: null });
    expect(hitBooth(INSPECTOR_SPOT.x, INSPECTOR_SPOT.y, 0)).toBe(true);
    expect(hitBooth(CHECK_SPOT.x + 20, CHECK_SPOT.y, 4)).toBe(false);
  });

  it('every traveller carries a passport; details are seen bit by bit during the check', () => {
    const { units, cp } = setup({ spawnEvery: [999, 999], checkTime: [4, 4] });
    run(units, cp, 2);
    const tr = [...cp.travellers.values()][0];
    expect(tr.identity.passport.name).toMatch(/\w+ \w+/);
    expect(tr.seen).toBe(0);
    let half = false;
    run(units, cp, 40, () => { const p = checkProgress(cp); if (p && p.k > 0.4 && p.k < 0.6) { half = true; expect(tr.seen).toBeCloseTo(p.k, 1); } });
    expect(half).toBe(true);
    expect(tr.seen).toBe(1);
    expect(tr.outcome).toBe('admitted');
    expect(travellerById(cp, tr.id)).toBe(tr); // still there to look at after leaving the map
    expect(tr.stage).toBe('gone');
  });

  it('an expired passport is denied: the traveller walks back north, the next one is called', () => {
    const { units, cp } = setup({ spawnEvery: [3, 3], checkTime: [3, 3], papers: { ...DEFAULT_PAPERS, expiredChance: 1 } });
    const results: { id: number; admit: boolean; reasons: string[] }[] = [];
    for (let i = 0; i < 60 * 40; i++) { results.push(...updateCheckpoint(cp, units, DT)); updateUnits(units, DT); }
    expect(results.length).toBeGreaterThanOrEqual(3);
    for (const r of results) {
      expect(r.admit).toBe(false);
      expect(r.reasons[0]).toMatch(/^Passport expired on \d+ \w+ \d{4}$/);
      expect(travellerById(cp, r.id)!.outcome).toBe('denied');
    }
    expect(cp.served).toBe(0);
    expect(cp.denied).toBe(results.length);
    // denied people never cross the wall
    for (const u of units) if (u.role === 'traveller') expect(u.y).toBeLessThan(WALL_Y0 * TS);
    const first = travellerById(cp, results[0].id)!;
    expect(first.stage).toBe('gone'); // walked off the north edge
  });

  it('the footpath gate swings down when the booth closes and back up when it opens', () => {
    const { units, cp } = setup();
    expect(cp.gateK).toBe(1);
    toggleCheckpoint(cp);
    run(units, cp, 0.4);
    expect(cp.gateK).toBeGreaterThan(0.2);
    expect(cp.gateK).toBeLessThan(0.8);   // mid-swing
    run(units, cp, 1);
    expect(cp.gateK).toBe(0);
    toggleCheckpoint(cp);
    run(units, cp, 1);
    expect(cp.gateK).toBe(1);
  });
});

describe('forged papers at the booth', () => {
  it('the inspector refuses spotted forgeries and lets unspotted ones through, reporting both as forged', () => {
    for (const catchChance of [1, 0]) {
      const { units, cp } = setup({ catchChance, papers: { ...DEFAULT_PAPERS, expiredChance: 0, photoMismatch: 1 } });
      const results: { admit: boolean; forged: boolean; reasons: string[] }[] = [];
      for (let i = 0; i < Math.round(60 / DT) && results.length < 1; i++) { results.push(...updateCheckpoint(cp, units, DT)); updateUnits(units, DT); }
      expect(results[0].forged).toBe(true);
      expect(results[0].admit).toBe(catchChance === 0);
      if (catchChance === 1) expect(results[0].reasons[0]).toMatch(/^Forged papers: Photo/);
    }
  });
});

describe('queue pen, arrival ramp and impatience', () => {
  it('every spot of the zigzag is free ground, and spots are distinct and one cell apart', async () => {
    const { QUEUE_CAP } = await import('../src/sim/checkpoint');
    expect(QUEUE_CAP).toBeGreaterThan(6);
    for (let i = 0; i < QUEUE_CAP; i++) {
      const p = queueSpot(i);
      expect(canStand(p.x, p.y, 9)).toBe(true);
      if (i) { const q = queueSpot(i - 1); expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThanOrEqual(TS + 0.1); }
    }
  });

  it('arrivals ramp up slowly and follow the flow multiplier', async () => {
    const { arrivalRate, RAMP_TIME } = await import('../src/sim/checkpoint');
    const { cp } = setup();
    const r0 = arrivalRate(cp);
    cp.clock = RAMP_TIME / 2;
    const r1 = arrivalRate(cp);
    cp.clock = RAMP_TIME * 2;
    const r2 = arrivalRate(cp);
    expect(r0).toBeLessThan(r1); expect(r1).toBeLessThan(r2);
    cp.flow = 2; expect(arrivalRate(cp)).toBeCloseTo(r2 * 2);
    cp.flow = 0; expect(arrivalRate(cp)).toBe(0);
  });

  it('flow 0 stops arrivals', () => {
    const { units, cp } = setup({ spawnEvery: [1, 1] });
    cp.flow = 0;
    run(units, cp, 30);
    expect(cp.travellers.size).toBe(0);
  });

  it('impatience fills slowly while waiting in line, not at the booth', () => {
    const { units, cp } = setup({ spawnEvery: [999, 999], checkTime: [999, 999] });
    cp.spawnT = 0; cp.clock = 1e5;
    run(units, cp, 2);
    const first = [...cp.travellers.values()][0];
    run(units, cp, 60);
    expect(first.impatience).toBeGreaterThanOrEqual(0);
    const waiting = cp.line.length ? cp.travellers.get(cp.line[0])! : null;
    if (waiting) { expect(waiting.impatience).toBeGreaterThan(0); expect(waiting.impatience).toBeLessThan(1); }
    run(units, cp, 400);
    for (const id of cp.line) expect(cp.travellers.get(id)!.impatience).toBe(1);
    const atBooth = cp.current !== null ? cp.travellers.get(cp.current)! : null;
    if (atBooth) expect(atBooth.impatience).toBeLessThan(1);
  });
});

describe('player judges passports', () => {
  const forgedOpts = { judge: 'player' as const, papers: { ...DEFAULT_PAPERS, expiredChance: 0, photoMismatch: 0, sealForged: 1 }, wantedChance: 0 };
  function untilAwaiting(units: Unit[], cp: Checkpoint) {
    const results: unknown[] = [];
    for (let i = 0; i < Math.round(60 / DT) && !awaitingDecision(cp); i++) { results.push(...updateCheckpoint(cp, units, DT)); updateUnits(units, DT); }
    return results;
  }

  it('the traveller waits at the booth for a call: nothing is decided, and their impatience keeps filling', () => {
    const { units, cp } = setup({ judge: 'player' });
    expect(untilAwaiting(units, cp)).toEqual([]);
    const tr = awaitingDecision(cp)!;
    expect(tr).toBeTruthy();
    expect(tr.outcome).toBeNull();
    const before = tr.impatience;
    run(units, cp, 10);
    expect(awaitingDecision(cp)).toBe(tr);
    expect(tr.outcome).toBeNull();
    expect(tr.impatience).toBeGreaterThan(before);
    expect(checkProgress(cp)).toBeNull();
  });

  it('the papers are handed over in one go: waiting for the call on the first tick at the booth, however slow the check', () => {
    const { units, cp } = setup({ judge: 'player', checkTime: [30, 30] });
    for (let i = 0; i < Math.round(60 / DT) && !cp.current; i++) { updateCheckpoint(cp, units, DT); updateUnits(units, DT); }
    const tr = travellerById(cp, cp.current!)!;
    for (let i = 0; i < Math.round(60 / DT) && tr.stage !== 'checking'; i++) { updateCheckpoint(cp, units, DT); updateUnits(units, DT); }
    expect(tr.seen).toBe(1);
    expect(awaitingDecision(cp)).toBe(tr);
  });

  it('rightCall: allow clean papers; deny forged ones or anyone the rule card turns away', () => {
    const clean = setup({ judge: 'player', wantedChance: 0 });
    untilAwaiting(clean.units, clean.cp);
    const ok = awaitingDecision(clean.cp)!;
    expect(rightCall(clean.cp, ok.identity)).toEqual({ admit: true, why: [] });
    expect(rightCall(clean.cp, ok.identity, true)).toEqual({ admit: false, why: ["Today's rule card"] });
    const forged = setup(forgedOpts);
    untilAwaiting(forged.units, forged.cp);
    const bad = rightCall(forged.cp, awaitingDecision(forged.cp)!.identity);
    expect(bad.admit).toBe(false);
    expect(bad.why[0]).toMatch(/^Forged: /);
    // agrees with what decide() counts as legit
    expect(decide(forged.cp, forged.units, true)!.legit).toBe(false);
  });

  it('Approve lets them in; Deny sends them back; a second call with nobody waiting does nothing', () => {
    for (const admit of [true, false]) {
      const { units, cp } = setup({ judge: 'player' });
      untilAwaiting(units, cp);
      const r = decide(cp, units, admit)!;
      expect(r.admit).toBe(admit);
      expect(r.legit).toBe(true);
      expect(cp.current).toBeNull();
      expect(decide(cp, units, admit)).toBeNull();
    }
  });

  it('reports forgeries as forged whichever way the player calls it; the inspector never hints at a seal', () => {
    for (const catchChance of [1, 0]) {
      const { units, cp } = setup({ ...forgedOpts, catchChance });
      untilAwaiting(units, cp);
      expect(awaitingDecision(cp)!.hint).toBeUndefined(); // the player checks seals in the terminal
      const r = decide(cp, units, false)!;
      expect(r.forged).toBe(true);
      expect(r.legit).toBe(false);
      expect(r.reasons[0]).toMatch(/^Forged papers: Wrong seal/);
    }
    const { units, cp } = setup({ ...forgedOpts, catchChance: 1 });
    untilAwaiting(units, cp);
    const r = decide(cp, units, true)!;
    expect(r.admit && r.forged).toBe(true);
  });

  it('someone on the watch list is not legit: denying them is right and says why, admitting them is a miss', () => {
    for (const admit of [false, true]) {
      const { units, cp } = setup({ judge: 'player', wantedChance: 1 });
      untilAwaiting(units, cp);
      const r = decide(cp, units, admit)!;
      expect(r.wanted).toBe(true);
      expect(r.legit).toBe(false);
      if (!admit) expect(r.reasons[r.reasons.length - 1]).toMatch(/^On the watch list: /);
    }
  });

  it('closing the booth sends the waiting traveller back', () => {
    const { units, cp } = setup({ judge: 'player' });
    untilAwaiting(units, cp);
    const id = cp.current!;
    toggleCheckpoint(cp);
    expect(awaitingDecision(cp)).toBeNull();
    expect(travellerById(cp, id)!.outcome).toBe('sentBack');
  });
});
