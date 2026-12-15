import { describe, it, expect } from 'vitest';
import { panelRows, statusText, revealedItems, itemsHtml, personHtml, coverColor } from '../src/ui/personPanel';
import type { Traveller, Checkpoint } from '../src/sim/checkpoint';
import { GAME_DATE } from '../src/sim/papers';

const traveller = (seen: number, over: Partial<Traveller> = {}): Traveller => ({
  id: 7, stage: 'checking', checkTime: 4, checkT: 4 * seen, target: null, retry: 0, tries: 0, seen, outcome: null, reasons: [], behavior: 'normal', impatience: 0, patience: 120,
  identity: { passport: { name: 'Irina Volkar', sex: 'F', heightCm: 168, photoMatches: false, country: 'korvan', expires: '1987-11-02', issued: '1990-01-01', seal: 'tarsia' },
    items: [{ kind: 'embassyPapers' }] },
  ...over,
});

describe('traveller info panel', () => {
  it('shows nothing of the papers before the check', () => {
    const rows = panelRows(traveller(0), GAME_DATE);
    expect(rows.map(r => r.label)).toEqual(['Name', 'Sex', 'Height', 'Country', 'Photo', 'Seal', 'Issued', 'Expires']);
    expect(revealedItems(traveller(0))).toBeNull();
    expect(itemsHtml(traveller(0))).toContain('Not checked yet');
    expect(rows.every(r => r.hidden)).toBe(true);
  });

  it('reveals the passport line by line as the check goes on; the items window fills in last', () => {
    const half = panelRows(traveller(0.5), GAME_DATE);
    expect(half.filter(r => !r.hidden).map(r => r.label)).toEqual(['Name', 'Sex', 'Height', 'Country']);
    const almost = panelRows(traveller(0.95), GAME_DATE);
    expect(almost.every(r => !r.hidden)).toBe(true);
    expect(revealedItems(traveller(0.95))).toBeNull(); // items are looked at last
    const done = panelRows(traveller(1), GAME_DATE);
    expect(done.every(r => !r.hidden)).toBe(true);
    expect(done.find(r => r.label === 'Country')!.value).toBe('Korvan Union');
    expect(done.find(r => r.label === 'Expires')).toMatchObject({ value: '2 Nov 1987 (expired)', flag: 'bad' });
    expect(done.find(r => r.label === 'Photo')).toMatchObject({ flag: 'bad' });
    expect(done.find(r => r.label === 'Seal')).toMatchObject({ flag: 'bad' });
    expect(done.find(r => r.label === 'Issued')).toMatchObject({ flag: 'bad' });
    expect(revealedItems(traveller(1))!.map(i => i.name)).toEqual(['Embassy papers']);
    const html = itemsHtml(traveller(1));
    expect(html).toContain('<svg');            // the papers are drawn
    expect(html).toContain('#3f9a4a');         // in green
    expect(itemsHtml(traveller(1, { identity: { ...traveller(1).identity, items: [] } }))).toContain('Nothing of note');
  });

  it('says where they are in the crossing', () => {
    const cp = { line: [3, 7], closed: false } as unknown as Checkpoint;
    expect(statusText(cp, traveller(0, { stage: 'queue' })).text).toBe('Waiting in line, 2nd');
    expect(statusText(cp, traveller(1, { stage: 'turnedBack', outcome: 'denied' }))).toEqual({ text: 'Denied entry: walking back north', tone: 'bad' });
    expect(statusText(cp, traveller(1, { stage: 'gone', outcome: 'admitted' })).text).toBe('Entered Halvik');
  });
});

describe('graphical passport', () => {
  const cp = { opts: { today: GAME_DATE }, line: [], travellers: new Map(), closed: false } as unknown as Checkpoint;
  it('draws a portrait and seal once read, and flags a wrong seal', () => {
    const html = personHtml(cp, traveller(1));
    expect(html).toContain('<svg');
    expect(html).toContain(coverColor('korvan'));
    expect(html).toContain('wrong one');
  });
  it('shows no portrait before the check', () => {
    expect(personHtml(cp, traveller(0))).not.toContain('<svg');
  });
});
