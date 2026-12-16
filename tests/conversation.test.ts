import { describe, it, expect } from 'vitest';
import { conversation, talkHtml } from '../src/ui/conversation';
import type { Traveller } from '../src/sim/checkpoint';
import type { Passport } from '../src/sim/papers';
import { GAME_DATE } from '../src/sim/papers';

const traveller = (over: Partial<Traveller> = {}, pp: Partial<Passport> = {}): Traveller => ({
  id: 7, stage: 'checking', checkTime: 4, checkT: 0, target: null, retry: 0, tries: 0, seen: 0.5, outcome: null, reasons: [], behavior: 'normal', impatience: 0, patience: 120,
  identity: { passport: { name: 'Irina Volkar', sex: 'F', heightCm: 168, photoMatches: true, country: 'aldermoor', expires: '1990-11-02', issued: '1985-01-01', seal: 'aldermoor', ...pp }, items: [] },
  ...over,
});

describe('booth conversation', () => {
  it('alternates question and answer, and is the same every time for the same traveller', () => {
    const a = conversation(traveller(), GAME_DATE);
    expect(a).toEqual(conversation(traveller(), GAME_DATE));
    a.forEach((l, i) => expect(l.who).toBe(i % 2 === 0 ? 'insp' : 'subj'));
    expect(a[1].text).toBe('IRINA VOLKAR');
    expect(a.every(l => l.text === l.text.toUpperCase())).toBe(true);
  });

  it('an honest traveller names their country and issue date', () => {
    const lines = conversation(traveller(), GAME_DATE).map(l => l.text);
    expect(lines).toContain('REPUBLIC OF ALDERMOOR. 1 JAN 1985');
  });

  it('a returning Rhosenburger is not asked how long they stay', () => {
    const lines = conversation(traveller({}, { country: 'rhosenburg', seal: 'rhosenburg', name: 'Maren Cole' }), GAME_DATE).map(l => l.text);
    expect(lines).not.toContain('DURATION OF STAY');
  });

  it('mentions embassy papers when they carry them', () => {
    const tr = traveller();
    tr.identity.items.push({ kind: 'embassyPapers' });
    expect(conversation(tr, GAME_DATE).map(l => l.text)).toContain('A LETTER FROM THE EMBASSY. HERE');
  });

  it('forgers sometimes fumble the question about their papers', () => {
    let fumbles = 0;
    for (let id = 0; id < 60; id++) {
      const lines = conversation(traveller({ id }, { seal: 'tarsia' }), GAME_DATE).map(l => l.text);
      if (!lines.includes('REPUBLIC OF ALDERMOOR. 1 JAN 1985')) fumbles++;
    }
    expect(fumbles).toBeGreaterThan(10);
    expect(fumbles).toBeLessThan(50);
  });

  it('a fleeing migrant pleads', () => {
    const lines = conversation(traveller({ behavior: 'fleeing' }), GAME_DATE).map(l => l.text);
    expect(lines).toContain('AS LONG AS YOU WILL LET ME');
  });

  it('renders a telex: header only until they reach the booth, then the lines with STOP', () => {
    const idle = talkHtml(traveller({ stage: 'queue', seen: 0 }), GAME_DATE);
    expect(idle).toContain('BORDERTOWN BORDER POST');
    expect(idle).toContain('NOT AT BOOTH');
    const live = talkHtml(traveller({}, { name: 'A <b> & C' }), GAME_DATE);
    expect(live).toContain('REF 0007');
    expect(live).toContain('INSP&gt;</span> PAPERS. STATE YOUR NAME STOP');
    expect(live).toContain('A &lt;B&gt; &amp; C STOP');
    expect(live).toContain('END MSG');
  });
});
