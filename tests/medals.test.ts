import { describe, expect, it } from 'vitest';
import { award, hasMedal, MEDAL_IDS, MEDAL_RULES, MEDALS, medalsOf } from '../src/campaign/medals';
import { Campaign } from '../src/campaign/campaign';
import { CAMPAIGN } from '../src/campaign/endings';
import { EventBus } from '../src/campaign/events';
import { takeBribe } from '../src/campaign/bribes';
import { createState } from '../src/campaign/state';
import { createEconomy, transact } from '../src/economy/economy';

const run = (day = 2) => {
  const c = new Campaign(createEconomy(100), createState({ day }), undefined, 100);
  c.rng = () => 0.99; c.begin(); c.rule = null;
  const got: string[] = [];
  c.bus.on('medalAwarded', m => got.push(m.id));
  return { c, got };
};
const process = (c: Campaign, n: number) => { for (let i = 0; i < n; i++) c.bus.emit('travellerAdmitted', { id: i }); };

describe('medals', () => {
  it('every medal has text, and each is awarded once', () => {
    for (const id of MEDAL_IDS) expect(MEDALS[id].title).toBeTruthy();
    const s = createState(), bus = new EventBus();
    expect(award(s, bus, 'hotStreak')).toBe(true);
    expect(award(s, bus, 'hotStreak')).toBe(false);
    expect(medalsOf(s)).toEqual(['hotStreak']);
  });
  it('a perfect shift and a seizure earn their medals, listed in the report', () => {
    const { c, got } = run();
    transact(c.eco, 15, 'seizure');
    process(c, 6); c.tick(200);
    const r = c.endShift()!;
    expect(got).toEqual(['smugglerCatch', 'firstPerfect']);
    expect(r.medals).toEqual([MEDALS.firstPerfect.title, MEDALS.smugglerCatch.title]); // in MEDAL_IDS order
  });
  it('twenty correct calls in a row: Hot Streak', () => {
    const { c, got } = run();
    for (let i = 0; i < MEDAL_RULES.hotStreak; i++) c.recordCall(true);
    expect(got).toEqual(['hotStreak']);
  });
  it('seven clean shifts in a row: Clean Week; a bad day resets the count', () => {
    const { c } = run();
    for (let d = 0; d < MEDAL_RULES.cleanWeek - 1; d++) { process(c, 1); c.tick(200); c.endShift(); c.nextDay(); c.rule = null; }
    transact(c.eco, -3, 'fine'); process(c, 1); c.tick(200); c.endShift(); c.nextDay(); c.rule = null;
    expect(hasMedal(c.state, 'cleanWeek')).toBe(false);
    for (let d = 0; d < MEDAL_RULES.cleanWeek; d++) { process(c, 1); c.tick(200); c.endShift(); c.nextDay(); c.rule = null; }
    expect(hasMedal(c.state, 'cleanWeek')).toBe(true);
  });
  it('Treaty Day hands out the end-of-campaign medals', () => {
    const { c, got } = run(CAMPAIGN.days);
    c.tick(200); c.endShift();
    expect(got).toEqual(expect.arrayContaining(['treatySigned', 'peacemaker', 'cleanHands', 'zeroCasualties']));
    const b = run(CAMPAIGN.days);
    takeBribe(b.c.state); b.c.recordKill(); b.c.tick(200); b.c.endShift();
    expect(b.got).not.toContain('cleanHands');
    expect(b.got).not.toContain('zeroCasualties');
    expect(b.got).toContain('treatySigned');
  });
});
