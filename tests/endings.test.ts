import { describe, expect, it } from 'vitest';
import { CAMPAIGN, ENDINGS, isFinale, pickEnding } from '../src/campaign/endings';
import { Campaign } from '../src/campaign/campaign';
import { createState, loadState, saveState } from '../src/campaign/state';
import { reportRows } from '../src/campaign/shift';
import { createEconomy } from '../src/economy/economy';

const m = (security: number, trade: number, trust: number) => ({ security, trade, trust });

describe('picking an ending', () => {
  it('reads the meters', () => {
    expect(pickEnding(m(55, 60, 50))).toBe('fairBorder');
    expect(pickEnding(m(30, 80, 75))).toBe('openGate');
    expect(pickEnding(m(85, 30, 20))).toBe('ironWall');
    expect(pickEnding(m(20, 50, 90))).toBe('uneasyPeace');
    expect(pickEnding(m(35, 35, 35))).toBe('uneasyPeace'); // balanced but all low
  });
  it('every ending has text', () => {
    for (const e of Object.values(ENDINGS)) { expect(e.title).toBeTruthy(); expect(e.body).toBeTruthy(); }
  });
});

describe('Treaty Day', () => {
  const run = (day: number) => {
    const c = new Campaign(createEconomy(100), createState({ day }), undefined, 100);
    c.rng = () => 0.99; c.begin(); return c;
  };
  it('meter moves count double during the finale shift only', () => {
    const c = run(CAMPAIGN.days);
    expect(isFinale(c.day)).toBe(true);
    expect(c.moveMeters({ trade: 3 }).trade).toBe(3 * CAMPAIGN.finaleScale);
    const d = run(CAMPAIGN.days - 1);
    expect(d.moveMeters({ trade: 3 }).trade).toBe(3);
  });
  it('ending the last shift ends the campaign with an ending', () => {
    const c = run(CAMPAIGN.days);
    const won: string[] = [];
    c.bus.on('campaignWon', e => won.push(e.ending));
    c.tick(200);
    const r = c.endShift()!;
    expect(r.ending).toBe(c.ending);
    expect(won).toEqual([c.ending]);
    c.nextDay();
    expect(c.day).toBe(CAMPAIGN.days); // no day 31
    expect(reportRows(r).length).toBeGreaterThan(0);
  });
  it('earlier days do not end the campaign; a lost finale gets no ending', () => {
    const c = run(5); c.tick(200);
    expect(c.endShift()!.ending).toBeNull();
    const l = run(CAMPAIGN.days); l.state.meters.trust = 0; l.tick(200);
    const r = l.endShift()!;
    expect(r.loseReason).toBe('dismissed');
    expect(r.ending).toBeNull();
  });
  it('the ending is saved', () => {
    const mem = new Map<string, string>(); const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    saveState(createState({ day: 30, ending: 'ironWall' }), store);
    expect(loadState(store).ending).toBe('ironWall');
  });
});
