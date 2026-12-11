/**
 * Missions: data definitions plus pure progress logic (no Phaser, no DOM).
 * Add a `MissionDef` to `MISSIONS` to add a mission; objectives count game events by `event` name.
 */
export type MissionEvent = 'admitted';

export interface ObjectiveDef {
  id: string;
  event: MissionEvent;
  target: number;
  /** HUD wording after the count: "0/50 passed immigrants". */
  label: string;
}

export interface MissionDef {
  id: string;
  title: string;
  /** Popup text when the mission arrives / is completed. */
  brief: string[];
  complete: string[];
  objectives: ObjectiveDef[];
}

export const MISSIONS: MissionDef[] = [
  {
    id: 'first-quota',
    title: 'Border quota',
    brief: ['NEW MISSION', 'Successfully allow 50 immigrants over the border.'],
    complete: ['MISSION COMPLETE', '50 immigrants have crossed the border. The Ministry is satisfied.'],
    objectives: [{ id: 'passed', event: 'admitted', target: 50, label: 'passed immigrants' }],
  },
];

export interface MissionLog {
  defs: MissionDef[];
  activeId: string | null;
  progress: Record<string, number>; // objective id -> count, for the active mission
  completed: string[];
}

export const createMissionLog = (defs: MissionDef[] = MISSIONS): MissionLog =>
  ({ defs, activeId: null, progress: {}, completed: [] });

export const activeMission = (log: MissionLog): MissionDef | null =>
  log.defs.find(d => d.id === log.activeId) ?? null;

/** Start the first mission not yet completed (nothing if one is active). Returns it, or null. */
export function startNextMission(log: MissionLog): MissionDef | null {
  if (log.activeId) return null;
  const next = log.defs.find(d => !log.completed.includes(d.id));
  if (!next) return null;
  log.activeId = next.id;
  log.progress = Object.fromEntries(next.objectives.map(o => [o.id, 0]));
  return next;
}

/** Count one or more events towards the active mission. Returns the mission if this completed it. */
export function recordMissionEvent(log: MissionLog, event: MissionEvent, n = 1): MissionDef | null {
  const m = activeMission(log);
  if (!m || n <= 0) return null;
  for (const o of m.objectives) if (o.event === event) log.progress[o.id] = Math.min(o.target, (log.progress[o.id] ?? 0) + n);
  if (!m.objectives.every(o => (log.progress[o.id] ?? 0) >= o.target)) return null;
  log.completed.push(m.id);
  log.activeId = null;
  return m;
}

/** HUD lines for the active mission, e.g. ["12/50 passed immigrants"]; empty when none is active. */
export function missionLines(log: MissionLog): string[] {
  const m = activeMission(log);
  return m ? m.objectives.map(o => `${log.progress[o.id] ?? 0}/${o.target} ${o.label}`) : [];
}
