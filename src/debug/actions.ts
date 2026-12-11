import type { Unit } from '../sim/units';
import { spawnTraveller, type Checkpoint } from '../sim/checkpoint';
import { spawnCar, type Traffic } from '../sim/traffic';
import type { TravellerBehaviorId } from '../sim/travellerBehaviors';
import { transact, formatMoney, type Economy } from '../economy/economy';

/** What a debug action may touch. Kept small so actions stay testable without Phaser. */
export interface DebugContext {
  economy: Economy;
  checkpoint: Checkpoint;
  traffic: Traffic;
  units: Unit[];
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

/** Every debug action, in menu order. Add an entry here and it shows up in the menu. */
export const DEBUG_ACTIONS: DebugAction[] = [
  money(DEBUG_MONEY_STEP),
  money(-DEBUG_MONEY_STEP),
  spawn('normal', 'Migrant'),
  spawn('fleeing', 'Fleeing migrant'),
  {
    id: 'spawn:car',
    label: 'Vehicle',
    group: 'Spawn',
    run: c => spawnCar(c.traffic, c.units)
      ? 'Debug: a car is driving up to the checkpoint.'
      : 'Debug: the road queue is full or the road entrance is busy. Try again in a moment.',
  },
];
