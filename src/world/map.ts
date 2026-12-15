import { TS, W, H, GATE_X0, GATE_X1, WALL_Y0, FOOT_X, BOOTH_X, BOOTH_Y, STAFF_X, HUT_X, HUT_Y, HUT_W, HUT_H, HQ, SLIDE_Y } from '../config';
import { PRISON_LAYOUT as PL } from '../prison/prison';

/**
 * `label` names the building; only those with `showLabel` (Ranger HQ) print it on the map. A `ruin` is a
 * bombed-out lot: rubble you can build a garage on (see src/town/lots.ts); the footprint stays solid.
 */
export interface Building { x: number; y: number; w: number; h: number; color: string; label: string; showLabel: boolean; roofless?: boolean; kind?: 'ruin' | 'apartment' }
export interface Tree { x: number; y: number; r: number; rock: boolean }
export interface World { blocked: Uint8Array; buildings: Building[]; trees: Tree[] }

export function buildWorld(): World {
  const blocked = new Uint8Array(W * H);
  const buildings: Building[] = [];
  const trees: Tree[] = [];
  let seed = 1337;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;

  const setBlocked = (x0: number, y0: number, w: number, h: number) => {
    for (let y = y0; y < y0 + h; y++)
      for (let x = x0; x < x0 + w; x++)
        if (x >= 0 && y >= 0 && x < W && y < H) blocked[y * W + x] = 1;
  };
  const addBuilding = (x: number, y: number, w: number, h: number, color: string, label: string, showLabel = false, kind?: Building['kind']) => {
    buildings.push({ x, y, w, h, color, label, showLabel, ...(kind ? { kind } : {}) });
    setBlocked(x, y, w, h);
  };

  // Border wall with a gate gap
  for (let x = 0; x < W; x++) {
    if ((x >= GATE_X0 && x <= GATE_X1) || x === FOOT_X || x === STAFF_X) continue; // road gate, footpath gap, staff gate
    setBlocked(x, WALL_Y0, 1, 2);
  }
  addBuilding(27, WALL_Y0 - 2, 2, 6, '#7a6a52', 'Guard');
  addBuilding(35, WALL_Y0 - 2, 2, 6, '#7a6a52', 'Guard');
  setBlocked(BOOTH_X, BOOTH_Y, 1, 2); // inspection booth (open-topped, drawn in terrain; the inspector sits inside)
  addBuilding(HQ.x, HQ.y, HQ.w, HQ.h, '#4f6f9a', 'Ranger HQ', true);
  // the rest of the town is in ruins, all but one apartment block the townsfolk live in
  addBuilding(36, 26, 5, 4, '#8a6a3a', 'Ruin', false, 'ruin');
  addBuilding(22, 31, 5, 3, '#9a5a4a', 'Ruin', false, 'ruin');
  addBuilding(36, 31, 5, 3, '#a08a6e', 'Apartments', false, 'apartment');
  // the prison: open-topped like the booth, drawn in terrain (see src/prison/prison.ts)
  buildings.push({ x: PL.x, y: PL.y, w: PL.w, h: PL.h, color: '#8a8f94', label: 'Prison', showLabel: false, roofless: true });
  setBlocked(PL.x, PL.y, PL.w, PL.h);
  for (const [x, y] of [[8, 26], [8, 31], [13, 31], [46, 26], [51, 26], [46, 31], [51, 31]])
    addBuilding(x, y, 4, 3, ['#a0705a', '#8e8068', '#b08a60', '#7f6f74'][(x + y) % 4], 'Ruin', false, 'ruin');

  for (let i = 0; i < 90; i++) {
    const x = (rnd() * W) | 0, y = (rnd() * (WALL_Y0 - 2)) | 0;
    if (x >= 27 && x <= 36) continue;
    if (x >= FOOT_X - 4 && x <= FOOT_X && y <= BOOTH_Y) { rnd(); rnd(); continue; } // keep the queue pen clear (same random draws, so other trees stay put)
    if (blocked[y * W + x]) continue;
    blocked[y * W + x] = 1;
    trees.push({ x, y, r: 10 + rnd() * 6, rock: rnd() < 0.35 });
  }
  // a boulder west of the queue pen, at the end of the pen's open rows (cover for the combat tests)
  if (!trees.some(t => t.x === 23 && t.y === 11)) { blocked[11 * W + 23] = 1; trees.push({ x: 23, y: 11, r: 13, rock: true }); }
  for (let i = 0; i < 25; i++) {
    const x = (rnd() * W) | 0, y = 36 + ((rnd() * 4) | 0);
    if (x >= 28 && x <= 35) continue;
    if (blocked[y * W + x]) continue;
    blocked[y * W + x] = 1;
    trees.push({ x, y, r: 10 + rnd() * 6, rock: false });
  }
  return { blocked, buildings, trees };
}

export const world: World = buildWorld();

/**
 * Who is moving: people on foot, staff on foot (rangers and guards), or vehicles. Some cells stop
 * vehicles but let people through: the footpath's gap in the wall (always) and the road gate while its
 * barrier is down. The staff gate lets staff through and nobody else.
 */
export type Layer = 'foot' | 'staff' | 'vehicle';

/** Cells only staff may enter: the staff gate in the wall. */
const staffOnly = new Uint8Array(W * H);
for (let y = WALL_Y0; y < WALL_Y0 + 2; y++) staffOnly[y * W + STAFF_X] = 1;
export const isStaffOnly = (cx: number, cy: number) => cx >= 0 && cy >= 0 && cx < W && cy < H && staffOnly[cy * W + cx] === 1;

/** Cells closed to vehicles only. Counts, so several sources can block the same cell. */
const vehicleBlock = new Uint8Array(W * H);
for (let y = WALL_Y0; y < WALL_Y0 + 2; y++) vehicleBlock[y * W + FOOT_X] = 1; // a jeep must not squeeze through the footpath gap
// the sliding gate's posts, one cell either side of it: with the guard houses north of them they close the
// gap between the wall and the gate, so a closed gate can't be driven round (people still walk past)
vehicleBlock[SLIDE_Y * W + FOOT_X] = 1; vehicleBlock[SLIDE_Y * W + GATE_X1 + 1] = 1;
// the road staff's hut: solid to vehicles, but its staff walk in and out through the door (see src/sim/traffic.ts)
for (let y = HUT_Y; y < HUT_Y + HUT_H; y++) for (let x = HUT_X; x < HUT_X + HUT_W; x++) vehicleBlock[y * W + x] = 1;

/** Close (`on`) or reopen cells to vehicles; people on foot are unaffected. */
export function setVehicleBlock(cells: [number, number][], on: boolean) {
  for (const [x, y] of cells) {
    const i = y * W + x;
    vehicleBlock[i] = on ? vehicleBlock[i] + 1 : Math.max(0, vehicleBlock[i] - 1);
  }
}

export const isBlockedCell = (cx: number, cy: number, layer: Layer = 'foot'): boolean =>
  cx < 0 || cy < 0 || cx >= W || cy >= H || world.blocked[cy * W + cx] === 1 ||
  (layer === 'vehicle' && vehicleBlock[cy * W + cx] > 0) || (layer !== 'staff' && staffOnly[cy * W + cx] === 1);
export const cellOf = (v: number): number => Math.floor(v / TS);

/** Paved road: the main road north-south through the gate, and the town road east-west (as painted in terrain.ts). */
export const isRoadCell = (cx: number, cy: number): boolean =>
  (cx >= GATE_X0 && cx <= GATE_X1 && cy >= 0 && cy < H) || ((cy === 23 || cy === 24) && cx >= 6 && cx < 58);

/** The main road's two lanes split here: columns west of it run south, from it eastward run north. */
export const MAIN_ROAD_MID_X = GATE_X0 + 2;

/**
 * Right-hand traffic: is a step in direction (dx, dy) (signs, -1/0/1) through road cell (cx, cy) on
 * its own side of the road? Heading north you keep to the east lane, south the west lane, east the
 * south lane (row 24), west the north lane (row 23). Steps across a road, and cells off it, are fine.
 */
export function laneOk(cx: number, cy: number, dx: number, dy: number): boolean {
  let checked = false, ok = false;
  if (cx >= GATE_X0 && cx <= GATE_X1 && dy !== 0) { checked = true; if (dy < 0 ? cx >= MAIN_ROAD_MID_X : cx < MAIN_ROAD_MID_X) ok = true; }
  if ((cy === 23 || cy === 24) && cx >= 6 && cx < 58 && dx !== 0) { checked = true; if (dx > 0 ? cy === 24 : cy === 23) ok = true; }
  return !checked || ok;
}
export const cellCenter = (c: number): number => c * TS + TS / 2;
