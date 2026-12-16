import { describe, expect, it } from 'vitest';
import { OPENING_STORY, Tutorial, TUTORIAL_STEPS } from '../src/campaign/tutorial';

describe('tutorial content', () => {
  it('has three story frames and unique step ids in day order', () => {
    expect(OPENING_STORY).toHaveLength(3);
    const ids = TUTORIAL_STEPS.map(s => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (let i = 1; i < TUTORIAL_STEPS.length; i++) expect(TUTORIAL_STEPS[i].day).toBeGreaterThanOrEqual(TUTORIAL_STEPS[i - 1].day);
    expect(TUTORIAL_STEPS.some(s => s.mismatch)).toBe(true);
  });
});

describe('tutorial flow', () => {
  it('shows each step once and waits for its signal', () => {
    const t = new Tutorial();
    expect(t.signal('passportOpened', 1)).toBe(false); // not shown yet
    expect(t.show(1)?.id).toBe('open-passport');
    expect(t.show(1)).toBeNull();
    expect(t.signal('decided', 1)).toBe(false);        // wrong signal
    expect(t.signal('passportOpened', 1)).toBe(true);
    expect(t.show(1)?.id).toBe('first-decision');
    t.signal('decided', 1);
    expect(t.show(1)?.mismatch).toBe(true);
    t.signal('decided', 1);
    expect(t.show(1)?.id).toBe('guards');               // info step: done once shown
    expect(t.show(1)?.id).toBe('end-shift');
    t.signal('shiftEnded', 1);
  });
  it('road steps wait for day 6', () => {
    const t = new Tutorial();
    t.skipTo(2);
    expect(t.current(2)).toBeNull();
    expect(t.show(5)).toBeNull();
    expect(t.show(6)?.id).toBe('first-car');
    t.signal('carPapers', 6);
    expect(t.show(6)?.id).toBe('first-search');
    t.signal('carSearched', 6);
    expect(t.done).toBe(true);
  });
  it('a campaign that starts later skips past steps; skipAll ends it', () => {
    const t = new Tutorial(); t.skipTo(7);
    expect(t.done).toBe(true);
    const u = new Tutorial(); u.skipAll();
    expect(u.show(1)).toBeNull();
  });
});
