import { describe, expect, it } from 'vitest';
import { frontPage, newsItems, pageLines, PAPER_NAME } from '../src/campaign/newspaper';
import { Campaign } from '../src/campaign/campaign';
import { createState } from '../src/campaign/state';
import type { ShiftReport } from '../src/campaign/shift';
import { createEconomy } from '../src/economy/economy';

const report = (over: Partial<ShiftReport> = {}): ShiftReport => ({
  day: 4, admitted: 8, denied: 2, earned: 20, lost: 0, mistakes: 0, processed: 10, net: 20,
  earlyFine: 0, closedEarly: false, overtime: 0, funds: 120, ...over,
});

describe('front page', () => {
  it('leads with the day\'s story event', () => {
    const p = frontPage(report({ events: ['Bombing nearby'], perfect: true }));
    expect(p.day).toBe(5);
    expect(p.headline).toBe('BOMBING NEARBY');
    expect(p.stories).toHaveLength(3);
  });
  it('picks the most newsworthy thing the player did', () => {
    expect(frontPage(report({ meterChange: { security: -8 } })).headline).toBe('SMUGGLERS SLIP PAST BORDERTOWN');
    expect(frontPage(report({ rule: { title: 'No Aldermoor', kept: 1, broken: 2 } })).headline).toBe('COMMANDER IGNORES MINISTRY ORDER');
    expect(frontPage(report({ perfect: true })).headline).toBe('SPOTLESS SHIFT AT BORDERTOWN');
    expect(frontPage(report({ closedEarly: true })).headline).toBe('CROSSING SHUTS EARLY, QUEUE FUMES');
    expect(frontPage(report()).headline).toBe('ANOTHER DAY ON THE LINE');
  });
  it('bribes make the front page once integrity is low', () => {
    expect(frontPage(report({ bribes: { taken: 1, refused: 0 }, integrity: 75, perfect: true })).headline).toBe('SPOTLESS SHIFT AT BORDERTOWN');
    expect(frontPage(report({ bribes: { taken: 1, refused: 0 }, integrity: 50, perfect: true })).headline).toBe('ENVELOPES AT THE BOOTH?');
    expect(newsItems(report({ bribes: { taken: 0, refused: 1 } })).some(i => i.headline.includes('HONEST'))).toBe(true);
  });
  it('popup lines start with the masthead', () => {
    expect(pageLines(frontPage(report()))[0]).toBe(`${PAPER_NAME}, DAY 5`);
  });
});

describe('the paper in the campaign', () => {
  it('arrives each morning after the first, before the rule card', () => {
    const c = new Campaign(createEconomy(100), createState({ day: 2 }), undefined, 100);
    c.rng = () => 0.99;
    const order: string[] = [];
    c.bus.on('newspaper', p => order.push(`paper:${p.day}`));
    c.bus.on('ruleCardDrawn', e => order.push(`rule:${e.day}`));
    c.begin();
    c.tick(200); c.endShift(); c.nextDay();
    expect(order).toEqual(['rule:2', 'paper:3', 'rule:3']);
  });
});
