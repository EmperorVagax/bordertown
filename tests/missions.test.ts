import { describe, it, expect } from 'vitest';
import { createMissionLog, startNextMission, recordMissionEvent, missionLines, activeMission, MISSIONS, type MissionDef } from '../src/sim/missions';
import { createQueue, enqueue, dismiss, revealedChars, sliceLines, totalChars } from '../src/ui/popupLogic';

describe('missions', () => {
  it('starts the first mission at 0/50', () => {
    const log = createMissionLog();
    expect(missionLines(log)).toEqual([]);
    expect(startNextMission(log)?.id).toBe(MISSIONS[0].id);
    expect(missionLines(log)).toEqual(['0/50 passed immigrants']);
  });
  it('counts admitted events and completes once at 50', () => {
    const log = createMissionLog(); startNextMission(log);
    for (let i = 0; i < 49; i++) expect(recordMissionEvent(log, 'admitted')).toBeNull();
    expect(missionLines(log)).toEqual(['49/50 passed immigrants']);
    expect(recordMissionEvent(log, 'admitted')?.id).toBe(MISSIONS[0].id);
    expect(activeMission(log)).toBeNull();
    expect(recordMissionEvent(log, 'admitted')).toBeNull(); // nothing active, no double count
    expect(startNextMission(log)).toBeNull(); // no further missions defined
  });
  it('ignores events when no mission is active', () => {
    expect(recordMissionEvent(createMissionLog(), 'admitted')).toBeNull();
  });
  it('chains into a later mission and keeps progress per mission', () => {
    const defs: MissionDef[] = [
      { id: 'a', title: 'A', brief: ['A'], complete: ['A'], objectives: [{ id: 'x', event: 'admitted', target: 1, label: 'people' }] },
      { id: 'b', title: 'B', brief: ['B'], complete: ['B'], objectives: [{ id: 'y', event: 'admitted', target: 2, label: 'more' }] },
    ];
    const log = createMissionLog(defs); startNextMission(log);
    expect(recordMissionEvent(log, 'admitted')?.id).toBe('a');
    expect(startNextMission(log)?.id).toBe('b');
    expect(missionLines(log)).toEqual(['0/2 more']);
  });
});

describe('crt popup logic', () => {
  it('queues messages in order', () => {
    const q = createQueue();
    enqueue(q, { id: '1', lines: ['a'] }); enqueue(q, { id: '2', lines: ['b'] });
    expect(q.current?.id).toBe('1');
    expect(dismiss(q)?.id).toBe('2');
    expect(dismiss(q)).toBeNull();
  });
  it('types out text over time and clamps', () => {
    expect(revealedChars(10, 0)).toBe(0);
    expect(revealedChars(10, 0.1, 50)).toBe(5);
    expect(revealedChars(10, 5)).toBe(10);
    expect(sliceLines(['abc', 'def'], 4)).toEqual(['abc', 'd']);
    expect(totalChars(['abc', 'def'])).toBe(6);
  });
});
