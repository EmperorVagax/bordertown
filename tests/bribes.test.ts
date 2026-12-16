import { describe, expect, it } from 'vitest';
import { BRIBES, bribeAmount, bribesTaken, corrupted, crooked, integrity, takeBribe } from '../src/campaign/bribes';
import { Campaign } from '../src/campaign/campaign';
import { CAMPAIGN, pickEnding } from '../src/campaign/endings';
import { checkLose } from '../src/campaign/meters';
import { reportRows } from '../src/campaign/shift';
import { createState } from '../src/campaign/state';
import { createEconomy } from '../src/economy/economy';
import { EVENT_POOL } from '../src/content';

describe('bribes and integrity', () => {
  it('the offer grows with the day', () => {
    expect(bribeAmount(10)).toBe(BRIBES.base + 10 * BRIBES.perDay);
    expect(EVENT_POOL.find(e => e.id === BRIBES.eventId)!.effect).toBeUndefined();
  });
  it('each bribe costs integrity; the fourth gets you caught', () => {
    const s = createState();
    expect(integrity(s)).toBe(100);
    for (let i = 0; i < 3; i++) takeBribe(s);
    expect(bribesTaken(s)).toBe(3);
    expect(crooked(s)).toBe(true);
    expect(checkLose(s)).toBeNull();
    takeBribe(s);
    expect(corrupted(s)).toBe(true);
    expect(crooked(s)).toBe(false);
    s.meters.trust = 50; s.meters.security = 50;
    expect(checkLose(s)).toBe('corrupted');
  });
  it('the Crooked Commander wins over the meters', () => {
    expect(pickEnding({ security: 50, trade: 50, trust: 50 }, true)).toBe('crookedCommander');
  });
});

describe('bribes in the campaign', () => {
  const run = (day: number) => {
    const c = new Campaign(createEconomy(0), createState({ day }), undefined, 100);
    c.rng = () => 0.99; c.begin();
    c.today = [{ def: EVENT_POOL.find(e => e.id === BRIBES.eventId)!, kind: 'random', at: 1, fired: false }];
    return c;
  };
  it('the event puts an envelope on the counter; taking it pays and costs integrity', () => {
    const c = run(5); const offers: number[] = [];
    c.bus.on('bribeOffered', e => offers.push(e.amount));
    c.tick(2);
    expect(offers).toEqual([bribeAmount(5)]);
    expect(c.answerBribe(true)).toBe(true);
    expect(c.eco.funds).toBe(bribeAmount(5));
    expect(integrity(c.state)).toBe(100 - BRIBES.integrityCost);
    expect(c.answerBribe(true)).toBe(false); // nothing left on the counter
    c.tick(200);
    expect(reportRows(c.endShift()!).some(r => r.label === 'Integrity')).toBe(true);
  });
  it('handing it back earns trust', () => {
    const c = run(5); c.tick(2);
    const before = c.meters.trust;
    c.answerBribe(false);
    expect(c.meters.trust).toBe(before + BRIBES.refuseTrust);
    expect(c.eco.funds).toBe(0);
  });
  it('three bribes and no arrest by Treaty Day: the Crooked Commander', () => {
    const c = run(CAMPAIGN.days);
    for (let i = 0; i < 3; i++) takeBribe(c.state);
    c.tick(200);
    expect(c.endShift()!.ending).toBe('crookedCommander');
  });
});
