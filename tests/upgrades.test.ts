import { describe, expect, it } from 'vitest';
import { UPGRADES } from '../src/content';
import { Campaign } from '../src/campaign/campaign';
import { automationFrom, upgradeBlock, upgradeShop } from '../src/campaign/upgrades';
import { createState } from '../src/campaign/state';
import { CHECK_IDS } from '../src/sim/manualChecks';
import { createEconomy } from '../src/economy/economy';

const def = (id: string) => UPGRADES.find(u => u.id === id)!;

describe('upgrade content', () => {
  it('has unique ids and automates each manual check once', () => {
    const ids = UPGRADES.map(u => u.id);
    expect(new Set(ids).size).toBe(ids.length);
    const auto = UPGRADES.map(u => u.automates).filter(Boolean);
    expect([...auto].sort()).toEqual([...CHECK_IDS].sort());
    for (const u of UPGRADES) expect(u.cost).toBeGreaterThan(0);
  });
});

describe('upgrade shop', () => {
  it('locks by day, prerequisites, funds and ownership', () => {
    const u = { id: 'x', title: 'X', cost: 50, text: '', minDay: 5, requires: ['traffic:car'] };
    const s = createState({ day: 4 });
    expect(upgradeBlock(u, s, 100)).toBe('day');
    s.day = 5;
    expect(upgradeBlock(u, s, 100)).toBe('requires');
    s.unlocks.push('traffic:car');
    expect(upgradeBlock(u, s, 40)).toBe('funds');
    expect(upgradeBlock(u, s, 50)).toBeNull();
    s.upgrades.push('x');
    expect(upgradeBlock(u, s, 500)).toBe('owned');
  });
  it('explains each row', () => {
    const rows = upgradeShop(createState({ day: 3 }), 20);
    const lb = rows.find(r => r.def.id === 'photo-lightbox')!;
    expect(lb.block).toBe('funds');
    expect(lb.note).toBe(`Needs $${def('photo-lightbox').cost - 20} more`);
    expect(rows.find(r => r.def.id === 'ministry-telex')!.note).toMatch(/Ministry approval/);
  });
  it('maps owned upgrades to automated checks', () => {
    expect([...automationFrom(['date-stamp', 'other'])]).toEqual(['dates']);
  });
});

describe('buying and outages in the campaign', () => {
  it('spends funds, records the upgrade and announces the new automation', () => {
    const c = new Campaign(createEconomy(200), createState({ day: 3 }));
    const seen: string[][] = [];
    c.bus.on('automationChanged', e => seen.push(e.checks));
    expect(c.buyUpgrade('ministry-telex')).toBe('day');
    expect(c.buyUpgrade('nope')).toBe('unknown');
    expect(c.buyUpgrade('photo-lightbox')).toBeNull();
    expect(c.eco.funds).toBe(200 - def('photo-lightbox').cost);
    expect(c.state.funds).toBe(c.eco.funds);
    expect(c.state.upgrades).toEqual(['photo-lightbox']);
    expect(seen).toEqual([['photo']]);
    expect(c.buyUpgrade('photo-lightbox')).toBe('owned');
  });
  it('a power cut turns the machines off until the next shift', () => {
    const c = new Campaign(createEconomy(500), createState({ day: 6, upgrades: ['photo-lightbox', 'date-stamp'] }), undefined, 100);
    c.rng = () => 0.99;
    c.begin();
    c.today = [{ def: { id: 'power-cut', title: 'Power cut', text: '' }, kind: 'random', at: 1, fired: false }];
    const seen: boolean[] = [];
    c.bus.on('automationChanged', e => seen.push(e.down));
    expect(c.automation.size).toBe(2);
    c.tick(5);
    expect(c.outage).toBe(true);
    expect(c.automation.size).toBe(0);
    c.endShift(); c.nextDay();
    expect(c.outage).toBe(false);
    expect(c.automation.size).toBe(2);
    expect(seen).toEqual([true, false]);
  });
});
