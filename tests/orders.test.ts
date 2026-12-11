import { describe, it, expect } from 'vitest';
import { ORDER_TABS } from '../src/sim/orders';

describe('orders', () => {
  it('lists the active mission and the Ministry regulation', () => {
    const missions = ORDER_TABS.find(t => t.id === 'missions')!;
    const regulations = ORDER_TABS.find(t => t.id === 'regulations')!;
    expect(missions.entries.map(e => e.title)).toEqual(['Survive']);
    expect(regulations.intro).toMatch(/Ministry/);
    expect(regulations.entries.map(e => e.title)).toEqual(['Have a valid passport']);
  });
});
