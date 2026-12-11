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

// Border checkpoint, on the north approach to the gate (all in cells). Travellers walk down the west
// lane of the road, wait behind the stop line, then step up to the booth one at a time.
export const LANE_X = GATE_X0;              // the inbound lane travellers use
export const BOOTH_X = GATE_X0 - 1;         // the inspector's booth, beside the lane
export const BOOTH_Y = WALL_Y0 - 4;         // two cells tall: BOOTH_Y, BOOTH_Y + 1
export const CHECK_Y = WALL_Y0 - 2;         // row where the traveller stands to be checked (inspector beside them)
export const STOP_LINE_Y = WALL_Y0 - 4;     // the stop line is painted along the top edge of this row
export const QUEUE_Y0 = STOP_LINE_Y - 1;    // first waiting spot, right behind the stop line; the queue grows north
