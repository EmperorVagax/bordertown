import type { Unit } from '../sim/units';
import { spawnTraveller, type Checkpoint } from '../sim/checkpoint';
import { spawnCar, type Traffic } from '../sim/traffic';
import type { TravellerBehaviorId } from '../sim/travellerBehaviors';
import { startClimb, type Climbers } from '../sim/climbers';
import type { ClimbEventId } from '../sim/climbEvents';
import { CLIMB_EVENTS } from '../sim/climbEvents';
import { transact, formatMoney, type Economy } from '../economy/economy';

/** What a debug action may touch. Kept small so actions stay testable without Phaser. */
export interface DebugContext {
  economy: Economy;
  checkpoint: Checkpoint;
  traffic: Traffic;
  units: Unit[];
  climbers: Climbers;
  flags: DebugFlags;
}

/** On/off debug switches the game reads each frame. */
export interface DebugFlags {
  /** Show the right call (allow or deny) on an open passport. */
  showAnswer: boolean;
}
export const newDebugFlags = (): DebugFlags => ({ showAnswer: false });

/** A switch in the debug menu, flipping one of the DebugFlags. */
export interface DebugToggle { id: keyof DebugFlags; label: string; group: string }
export const DEBUG_TOGGLES: DebugToggle[] = [
  { id: 'showAnswer', label: 'Show right call', group: 'Passport' },
];
/** Flip a debug switch; returns the toast line. */
export function toggleFlag(c: DebugContext, id: keyof DebugFlags): string {
  c.flags[id] = !c.flags[id];
  const t = DEBUG_TOGGLES.find(x => x.id === id);
  return `Debug: ${(t?.label ?? id).toLowerCase()} ${c.flags[id] ? 'on' : 'off'}`;
}

/** One button in the debug menu. `run` returns a short line to show as a toast. */
export interface DebugAction {
  id: string;
  label: string;
  group: string;
  run: (c: DebugContext) => string;
}

/** Money steps offered in the menu. */
export const DEBUG_MONEY_STEP = 100;

const money = (amount: number): DebugAction => ({
  id: `money${amount > 0 ? '+' : '-'}${Math.abs(amount)}`,
  label: `${amount > 0 ? '+' : '−'}${formatMoney(Math.abs(amount))}`,
  group: 'Money',
  run: c => { transact(c.economy, amount, 'adjustment', { note: 'debug' }); return `Debug: funds now ${formatMoney(c.economy.funds)}`; },
});

const spawn = (behavior: TravellerBehaviorId, label: string): DebugAction => ({
  id: `spawn:${behavior}`,
  label,
  group: 'Spawn',
  run: c => spawnTraveller(c.checkpoint, c.units, behavior)
    ? `Debug: ${label.toLowerCase()} joined the line.`
    : 'Debug: the line is full or the arrival spot is busy. Try again in a moment.',
});

const climb = (id: ClimbEventId): DebugAction => ({
  id: `climb:${id}`,
  label: CLIMB_EVENTS[id].label,
  group: 'Events',
  run: c => startClimb(c.climbers, c.checkpoint, c.units, id)
    ? `Debug: ${CLIMB_EVENTS[id].label.toLowerCase()} is heading for the wall.`
    : 'Debug: no clear stretch of wall or the arrival spot is busy. Try again in a moment.',
});

/** Every debug action, in menu order. Add an entry here and it shows up in the menu. */
export const DEBUG_ACTIONS: DebugAction[] = [
  money(DEBUG_MONEY_STEP),
  money(-DEBUG_MONEY_STEP),
  spawn('normal', 'Migrant'),
  spawn('fleeing', 'Fleeing migrant'),
  climb('ladder'),
  climb('rope'),
  {
    id: 'spawn:car',
    label: 'Vehicle',
    group: 'Spawn',
    run: c => spawnCar(c.traffic, c.units)
      ? 'Debug: a car is driving up to the checkpoint.'
      : 'Debug: the road queue is full or the road entrance is busy. Try again in a moment.',
  },
];

/** A slider in the debug menu: `get`/`set` read and write one game value, `show` formats it for the label. */
export interface DebugSlider {
  id: string;
  label: string;
  group: string;
  min: number;
  max: number;
  step: number;
  get: (c: DebugContext) => number;
  set: (c: DebugContext, v: number) => void;
  show: (v: number) => string;
}

export const DEBUG_SLIDERS: DebugSlider[] = [
  {
    id: 'flow', label: 'Migrant flow', group: 'Spawn', min: 0, max: 4, step: 0.25,
    get: c => c.checkpoint.flow,
    set: (c, v) => { c.checkpoint.flow = v; },
    show: v => (v === 0 ? 'off' : `${v}×`),
  },
];
