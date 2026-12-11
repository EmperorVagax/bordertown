import { describe, it, expect } from 'vitest';
import { panelRows, statusText } from '../src/ui/personPanel';
import type { Traveller, Checkpoint } from '../src/sim/checkpoint';
import { GAME_DATE } from '../src/sim/papers';

const traveller = (seen: number, over: Partial<Traveller> = {}): Traveller => ({
  id: 7, stage: 'checking', checkTime: 4, checkT: 4 * seen, target: null, retry: 0, tries: 0, seen, outcome: null, reasons: [],
  identity: { passport: { name: 'Irina Volkar', sex: 'F', heightCm: 168, photoMatches: false, country: 'korvan', expires: '1987-11-02' },
    items: [{ kind: 'embassyPapers' }] },
  ...over,
});

describe('traveller info panel', () => {
  it('shows nothing of the papers before the check', () => {
    const rows = panelRows(traveller(0), GAME_DATE);
    expect(rows.map(r => r.label)).toEqual(['Name', 'Sex', 'Height', 'Country', 'Photo', 'Expires', 'Carrying']);
    expect(rows.every(r => r.hidden)).toBe(true);
  });

  it('reveals the passport line by line as the check goes on, items last', () => {
    const half = panelRows(traveller(0.5), GAME_DATE);
    expect(half.filter(r => !r.hidden).map(r => r.label)).toEqual(['Name', 'Sex', 'Height']);
    const almost = panelRows(traveller(0.95), GAME_DATE);
    expect(almost.find(r => r.label === 'Carrying')!.hidden).toBe(true);
    const done = panelRows(traveller(1), GAME_DATE);
    expect(done.every(r => !r.hidden)).toBe(true);
    expect(done.find(r => r.label === 'Country')!.value).toBe('Korvan Union');
    expect(done.find(r => r.label === 'Expires')).toMatchObject({ value: '2 Nov 1987 (expired)', flag: 'bad' });
    expect(done.find(r => r.label === 'Photo')).toMatchObject({ flag: 'bad' });
    expect(done.find(r => r.label === 'Carrying')!.value).toBe('Embassy papers');
  });

  it('says where they are in the crossing', () => {
    const cp = { line: [3, 7], closed: false } as unknown as Checkpoint;
    expect(statusText(cp, traveller(0, { stage: 'queue' })).text).toBe('Waiting in line, 2nd');
    expect(statusText(cp, traveller(1, { stage: 'turnedBack', outcome: 'denied' }))).toEqual({ text: 'Denied entry: walking back north', tone: 'bad' });
    expect(statusText(cp, traveller(1, { stage: 'gone', outcome: 'admitted' })).text).toBe('Entered Halvik');
  });
});
