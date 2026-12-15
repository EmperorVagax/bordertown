import { describe, expect, it } from 'vitest';
import { EventBus } from '../src/campaign/events';
import { addMeter, buyUpgrade, createState, loadState, saveState, unlock } from '../src/campaign/state';
import { DayFlow } from '../src/campaign/dayFlow';
import { dayDef, pickRandomEvent } from '../src/content';

const memStore = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };

describe('event bus', () => {
  it('delivers to listeners and supports unsubscribe', () => {
    const bus = new EventBus(); const seen: number[] = [];
    const off = bus.on('travellerAdmitted', e => seen.push(e.id));
    bus.emit('travellerAdmitted', { id: 1 }); off(); bus.emit('travellerAdmitted', { id: 2 });
    expect(seen).toEqual([1]);
  });
});

describe('state store', () => {
  it('round-trips through storage', () => {
    const store = memStore(); const s = createState({ day: 3, funds: 50 });
    addMeter(s, 'trust', 20); unlock(s, 'radio'); saveState(s, store);
    expect(loadState(store)).toEqual(s);
  });
  it('falls back to fresh state on missing or corrupt saves', () => {
    const store = memStore();
    expect(loadState(store)).toEqual(createState());
    store.setItem('bordertown.campaign', '{nope');
    expect(loadState(store)).toEqual(createState());
    store.setItem('bordertown.campaign', JSON.stringify({ version: 99, day: 5, funds: 1 }));
    expect(loadState(store).day).toBe(1);
  });
  it('clamps meters and checks upgrade purchases', () => {
    const s = createState({ funds: 10 });
    expect(addMeter(s, 'heat', 500)).toBe(100);
    expect(buyUpgrade(s, 'a', 20)).toBe(false);
    expect(buyUpgrade(s, 'a', 10)).toBe(true);
    expect(buyUpgrade(s, 'a', 0)).toBe(false);
    expect(s.funds).toBe(0);
  });
});

describe('day flow', () => {
  it('runs morning, shift, report, then the next day', () => {
    const bus = new EventBus(); const s = createState(); const log: string[] = [];
    bus.on('phaseChanged', e => log.push(`${e.day}:${e.phase}`));
    bus.on('dayEnded', e => log.push(`end${e.day}`));
    const f = new DayFlow(s, bus); f.start(); f.advance(); f.advance(); f.advance();
    expect(log).toEqual(['1:morning', '1:shift', '1:report', 'end1', '2:morning']);
    expect(s.day).toBe(2);
  });
});

describe('content', () => {
  it('looks up days and picks weighted events', () => {
    expect(dayDef(1)?.day).toBe(1);
    const pool = [{ id: 'a', title: '', text: '', weight: 1 }, { id: 'b', title: '', text: '', minDay: 5 }];
    expect(pickRandomEvent(1, () => 0.99, pool)?.id).toBe('a');
    expect(pickRandomEvent(5, () => 0.99, pool)?.id).toBe('b');
    expect(pickRandomEvent(1, () => 0, [])).toBeNull();
  });
});
