import { sealSvg } from '../src/ui/seals';
import { describe, it, expect } from 'vitest';
import { panelRows, statusText, revealedItems, itemsHtml, personHtml, coverColor, faceLook, photoLook, watchListHtml } from '../src/ui/personPanel';
import type { Traveller, Checkpoint } from '../src/sim/checkpoint';
import { GAME_DATE } from '../src/sim/papers';

const traveller = (seen: number, over: Partial<Traveller> = {}): Traveller => ({
  id: 7, stage: 'checking', checkTime: 4, checkT: 4 * seen, target: null, retry: 0, tries: 0, seen, outcome: null, reasons: [], behavior: 'normal', impatience: 0, patience: 120,
  identity: { passport: { name: 'Irina Volkar', sex: 'F', heightCm: 168, photoMatches: false, country: 'aldermoor', expires: '1987-11-02', issued: '1990-01-01', seal: 'tarsia' },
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

  it('shows the whole passport and the items at once, as soon as the papers are handed over', () => {
    expect(panelRows(traveller(0.05), GAME_DATE).every(r => !r.hidden)).toBe(true);
    expect(revealedItems(traveller(0.05))!.map(i => i.name)).toEqual(['Embassy papers']);
    const done = panelRows(traveller(1), GAME_DATE);
    expect(done.every(r => !r.hidden)).toBe(true);
    expect(done.find(r => r.label === 'Country')!.value).toBe('Republic of Aldermoor');
    // photo and dates are the player's to judge: no flags until those checks are automated; the seal is never flagged
    expect(done.find(r => r.label === 'Expires')).toEqual({ label: 'Expires', value: '2 Nov 1987', hidden: false });
    expect(done.find(r => r.label === 'Photo')!.flag).toBeUndefined();
    expect(done.find(r => r.label === 'Issued')!.flag).toBeUndefined();
    expect(done.find(r => r.label === 'Seal')!.flag).toBeUndefined();
    expect(done.find(r => r.label === 'Seal')!.value).toMatch(/registry/);
    const auto = panelRows(traveller(1), GAME_DATE, new Set(['photo', 'dates']));
    expect(auto.find(r => r.label === 'Expires')).toMatchObject({ value: '2 Nov 1987 (expired)', flag: 'bad' });
    expect(auto.find(r => r.label === 'Photo')).toMatchObject({ flag: 'bad' });
    expect(auto.find(r => r.label === 'Issued')).toMatchObject({ flag: 'bad' });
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
    expect(statusText(cp, traveller(1, { stage: 'gone', outcome: 'admitted' })).text).toBe('Entered Rhosenburg');
  });
});

describe('graphical passport', () => {
  const cp = { opts: { today: GAME_DATE }, line: [], travellers: new Map(), closed: false } as unknown as Checkpoint;
  it('draws a portrait and the stamped seal once read, without saying whether the seal is right', () => {
    const html = personHtml(cp, traveller(1));
    expect(html).toContain('<svg');
    expect(html).toContain(coverColor('aldermoor'));
    expect(html).toContain(sealSvg('tarsia')); // the forged seal, drawn as stamped
    expect(html).not.toMatch(/wrong|forged/i);
  });
  it('shows the debug answer badge only when asked', () => {
    expect(personHtml(cp, traveller(1))).not.toContain('dbg-answer');
    const deny = personHtml(cp, traveller(1), undefined, 'traveller', false, { admit: false, why: ['Forged: seal'] });
    expect(deny).toContain('Debug: DENY');
    expect(deny).toContain('Forged: seal');
    expect(personHtml(cp, traveller(1), undefined, 'traveller', false, { admit: true, why: [] })).toContain('Debug: ALLOW');
  });
  it('shows no portrait before the check', () => {
    expect(personHtml(cp, traveller(0))).not.toContain('<svg');
  });

  const list = [{ name: 'Irina Volkar', country: 'aldermoor', sex: 'F' as const, reason: 'Known agitator' }, { name: 'Oleg Malek', country: 'aldermoor', sex: 'M' as const, reason: 'Forger' }];
  const cpWith = (automated: string[]) => ({ ...cp, watchList: list, automated: new Set(automated) }) as unknown as Checkpoint;

  it('shows the holder\'s face beside the photo and today\'s date for the player to compare', () => {
    const html = personHtml(cp, traveller(1));
    expect(html).toContain('Holder');
    expect(html).toContain('Today: 12 Mar 1988');
    expect(html).not.toContain('(expired)');
    expect(html).not.toContain('Light box');
  });
  it('a matching photo is the holder\'s own face; a forged one differs in skin and hair', () => {
    const id = traveller(1).identity;
    expect(photoLook({ ...id, passport: { ...id.passport, photoMatches: true } })).toEqual(faceLook(id.passport.name));
    const fake = photoLook(id), own = faceLook(id.passport.name);
    expect(fake.skin).not.toBe(own.skin);
    expect(fake.hair).not.toBe(own.hair);
  });
  it('opens the watch list on request, and marks the holder only once the telex is in', () => {
    expect(personHtml(cpWith([]), traveller(1))).toContain('Watch list (2)');
    const open = personHtml(cpWith([]), traveller(1), undefined, 'traveller', true);
    expect(open).toContain('Oleg Malek');
    expect(open).not.toContain('wl-row bad');
    const telex = personHtml(cpWith(['watchList']), traveller(1), undefined, 'traveller', true);
    expect(telex).toContain('wl-row bad');
    expect(telex).toContain('Ministry telex: On the watch list: known agitator');
    expect(watchListHtml([], new Set())).toContain('No names today');
  });
});
