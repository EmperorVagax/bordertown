import { describe, expect, it } from 'vitest';
import { DAYS, RULE_CARDS, type RuleCardDef } from '../src/content';
import { COUNTRIES } from '../src/data/people';
import { drawRuleCard, judgeRule, ruleEligible, ruleRefuses, RULES } from '../src/campaign/ruleCards';
import { Campaign } from '../src/campaign/campaign';
import { reportRows } from '../src/campaign/shift';
import { createState } from '../src/campaign/state';
import { createEconomy } from '../src/economy/economy';
import { generateIdentity, type Identity } from '../src/sim/papers';

const card = (id: string) => RULE_CARDS.find(c => c.id === id)!;
const person = (country: string, embassy = false): Identity => {
  const id = generateIdentity(() => 0.5);
  return { passport: { ...id.passport, country }, items: embassy ? [{ kind: 'embassyPapers' }] : [] };
};

describe('rule card content', () => {
  it('has unique ids, real countries, and every scripted card exists', () => {
    const ids = RULE_CARDS.map(c => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    const countries = COUNTRIES.map(c => c.id);
    for (const c of RULE_CARDS) if (c.rule.kind !== 'search') for (const k of c.rule.countries ?? []) expect(countries).toContain(k);
    for (const d of DAYS) for (const id of d.ruleCards) expect(ids).toContain(id);
  });
  it('day 10 brings the double inspection on trucks', () => {
    expect(drawRuleCard(10, () => 0, ['traffic:truck'])?.id).toBe('search-trucks');
  });
});

describe('drawing a card', () => {
  it('gives no card on the tutorial day', () => {
    expect(drawRuleCard(1, () => 0)).toBeNull();
    expect(drawRuleCard(RULES.firstDay, () => 0)).not.toBeNull();
  });
  it('gates search cards on the traffic that is unlocked', () => {
    expect(ruleEligible(card('search-cars'), 7)).toBe(false);
    expect(ruleEligible(card('search-cars'), 7, ['traffic:car'])).toBe(true);
    for (let i = 0; i < 50; i++) expect(drawRuleCard(5, () => i / 50)?.rule.kind).not.toBe('search');
  });
  it('avoids yesterday\'s card when there is another choice', () => {
    const pool: RuleCardDef[] = [card('no-tarsians'), card('no-velmarkish')];
    for (let i = 0; i < 20; i++) expect(drawRuleCard(3, () => i / 20, [], 'no-tarsians', pool)?.id).toBe('no-velmarkish');
    expect(drawRuleCard(3, () => 0, [], 'no-tarsians', [card('no-tarsians')])?.id).toBe('no-tarsians');
  });
});

describe('judging against the card', () => {
  it('refuse cards cover only their countries', () => {
    const c = card('no-tarsians');
    expect(judgeRule(c, { on: 'foot', identity: person('tarsia'), admitted: false })).toBe('kept');
    expect(judgeRule(c, { on: 'foot', identity: person('tarsia'), admitted: true })).toBe('broken');
    expect(judgeRule(c, { on: 'foot', identity: person('aldermoor'), admitted: true })).toBeNull();
    expect(judgeRule(c, { on: 'road', vehicle: 'car', searched: false })).toBeNull();
  });
  it('embassy cards refuse only those without the papers', () => {
    const c = card('tarsian-embassy');
    expect(ruleRefuses(c, person('tarsia'))).toBe(true);
    expect(ruleRefuses(c, person('tarsia', true))).toBe(false);
    expect(ruleRefuses(c, person('aldermoor'))).toBe(false);
    expect(ruleRefuses(null, person('tarsia'))).toBe(false);
  });
  it('search cards want their vehicles searched', () => {
    const c = card('search-trucks');
    expect(judgeRule(c, { on: 'road', vehicle: 'truck', searched: true })).toBe('kept');
    expect(judgeRule(c, { on: 'road', vehicle: 'truck', searched: false })).toBe('broken');
    expect(judgeRule(c, { on: 'road', vehicle: 'car', searched: false })).toBeNull();
    expect(judgeRule(c, { on: 'foot', identity: person('tarsia'), admitted: true })).toBeNull();
  });
});

describe('rule cards in the campaign', () => {
  it('draws a card each morning, moves Trust, and reports the tally', () => {
    const c = new Campaign(createEconomy(100), createState({ day: 2 }), undefined, 100);
    c.rng = () => 0.99; // no random events; last eligible card
    const drawn: string[] = []; c.bus.on('ruleCardDrawn', e => drawn.push(e.id));
    c.begin();
    expect(drawn).toEqual([c.rule!.id]);
    c.rule = card('no-tarsians');
    expect(c.checkRule({ on: 'foot', identity: person('tarsia'), admitted: false })).toBe('kept');
    expect(c.checkRule({ on: 'foot', identity: person('tarsia'), admitted: true })).toBe('broken');
    expect(c.checkRule({ on: 'foot', identity: person('aldermoor'), admitted: true })).toBeNull();
    expect(c.meters.trust).toBe(50 + (RULES.follow.trust ?? 0) + (RULES.break.trust ?? 0));
    const r = c.endShift()!;
    expect(r.rule).toEqual({ title: 'No Tarsians', kept: 1, broken: 1 });
    expect(reportRows(r).map(x => `${x.label}: ${x.value}`)).toContain('Rule: No Tarsians: 1 kept, 1 broken');
    expect(c.checkRule({ on: 'foot', identity: person('tarsia'), admitted: true })).toBeNull(); // shift is over
    c.nextDay();
    expect(c.day).toBe(3);
    expect(c.rule?.id).not.toBe('no-tarsians');
    expect(c.ruleTally).toEqual({ kept: 0, broken: 0 });
  });
  it('has no card on day 1', () => {
    const c = new Campaign(createEconomy(), undefined, undefined, 100);
    c.rng = () => 0.99;
    c.begin();
    expect(c.rule).toBeNull();
    expect(c.endShift()!.rule).toBeUndefined();
  });
});
