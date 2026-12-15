import type { TrafficUnlockDef } from './types';
/**
 * Who arrives at the crossing, by day (design doc: Progression, "Traffic unlock order").
 * Each entry adds kinds from its day on; earlier kinds keep coming.
 */
export const TRAFFIC_UNLOCKS: TrafficUnlockDef[] = [
  { day: 1, kinds: ['pedestrian'], note: 'Pedestrians only' },
  { day: 6, kinds: ['car'], note: 'Private cars on the road' },
  { day: 10, kinds: ['truck', 'bus'], note: 'Trucks and buses' },
  { day: 16, kinds: ['military', 'convoy', 'vip'], note: 'Military vehicles, convoys and VIP cars' },
];
