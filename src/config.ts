export const TS = 32;
export const W = 64;
export const H = 40;
export const WORLD_W = W * TS;
export const WORLD_H = H * TS;

export const GATE_X0 = 30;
export const GATE_X1 = 33;
// border wall rows: kept a few rows north of the town's main road so there is open ground between them
export const WALL_Y0 = 16;
export const WALL_Y1 = 17;

// Border checkpoint, on the north side of the wall (all in cells). Travellers keep off the road: they walk
// a dirt footpath just west of it, which goes through its own gap in the wall. They wait behind the stop
// line on the path, then step up to the booth window one at a time. The inspector sits inside the booth.
export const FOOT_X = GATE_X0 - 1;          // the footpath column, right beside the road
// Staff-only path, west of the crossing: a dirt track from the town road to a metal gate in the wall that
// only rangers and guards use. Deported people are let go just north of it.
export const STAFF_X = 24;
export const STAFF_PATH_Y0 = WALL_Y0 - 3;     // the track runs from here (north of the wall) ...
export const STAFF_PATH_Y1 = 23;              // ... down to the town road
export const BOOTH_X = FOOT_X - 1;          // the inspector's booth, west of the path
export const BOOTH_Y = WALL_Y0 - 4;         // two cells tall: BOOTH_Y, BOOTH_Y + 1 (window faces the path)
export const CHECK_Y = BOOTH_Y + 1;         // row where the traveller stands at the window (inspector seated beside them)
export const STOP_LINE_Y = BOOTH_Y;         // the stop line is painted along the top edge of this row
export const QUEUE_Y0 = STOP_LINE_Y - 1;    // first waiting spot, right behind the stop line; the queue grows north
/**
 * The zig-zag queue pen west of the footpath (see src/sim/queuePen.ts): fenced switchback lanes leading to the
 * booth. Tweak these and the slots, fences and capacity follow. The footpath column stays open beside it, for
 * people leaving or turned back.
 */
export const PEN = { frontRow: QUEUE_Y0, eastX: FOOT_X - 1, westX: FOOT_X - 7, lanes: 5, spacing: 26, tile: TS };

// Road barrier (boom gate) across the vehicle gate, hinged on the west post. Stops vehicles only.
export const BARRIER_Y = WALL_Y0;           // the row of gate cells it closes to vehicles

// Road checkpoint for migrants' cars (world px / cells). Cars come south down the west lane, stop in
// the stopping zone just north of the barrier, and the road staff wait on the east verge.
export const CAR_LANE_X = (GATE_X0 + 1) * TS;          // centre of the southbound lane
export const CAR_STOP_Y = (BARRIER_Y - 1) * TS;        // car centre when parked in the stopping zone
export const ROAD_POST_X = GATE_X1 + 1;                // east verge column where the officer and customs guard wait
// the road staff's hut on the east verge, north of the guard house: 2x2 cells, open-topped like the booth,
// door in the west wall onto the verge. Closed to vehicles; people walk in through the door.
export const HUT_X = ROAD_POST_X + 1, HUT_Y = BARRIER_Y - 5, HUT_W = 2, HUT_H = 2;
/** Ranger HQ's footprint in cells; new hires walk out of its door, on the side facing the border. */
export const HQ = { x: 22, y: 26, w: 5, h: 4, door: { cx: 24, cy: 25 } };
// the sliding metal gate across the road on the town side of the wall, just south of the guard houses
// (in front of the barrier as seen from town): the player's stop for cars going into town
export const SLIDE_Y = WALL_Y1 + 3;
