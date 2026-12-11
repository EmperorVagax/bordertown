/**
 * The zig-zag queue pen behind the checkpoint's stop line: switchback lanes fenced off from each other,
 * like the barriers at an airport. Everything here is pure and driven by a `PenDef`, so the layout can be
 * tweaked in config.ts: slots, fences and the entrance are all generated from it.
 *
 * Lane 0 is the front lane, on row `frontRow`; it runs west from `eastX` (its first slot, level with the
 * booth) to `westX`. Each further lane sits `laneStep` rows north and runs the other way, joined to the
 * lane before it by a gap in the fence between them. The last lane's far end is the entrance.
 */
export interface PenDef {
  frontRow: number;   // row of lane 0 (the lane behind the stop line)
  eastX: number;      // east end of lane 0 (the first queue spot)
  westX: number;      // west end of every lane
  lanes: number;      // number of switchback lanes (>= 1)
  spacing: number;    // px between neighbouring people in line
  tile: number;       // px per cell
}
export interface Pt { x: number; y: number }
export type Cell = [number, number];

const lanesOk = (d: PenDef) => Math.max(1, Math.floor(d.lanes));
const laneRow = (d: PenDef, i: number) => d.frontRow - 2 * i;
/** Row of the fence above the last lane (it closes the pen's north side apart from the entrance). */
const topRow = (d: PenDef) => laneRow(d, lanesOk(d) - 1) - 1;
/** Does lane `i` run west (true) or east? Lane 0 runs west. */
const westward = (i: number) => i % 2 === 0;
/** The east end of lanes after the first: one cell short of `eastX`, where the east fence stands. */
const innerEastX = (d: PenDef) => d.eastX - 1;

/** The centre line of the queue in cells, corner to corner, front of the line first. */
export function penWaypoints(d: PenDef): Cell[] {
  const pts: Cell[] = [];
  for (let i = 0; i < lanesOk(d); i++) {
    const y = laneRow(d, i);
    const a = i === 0 ? d.eastX : innerEastX(d);
    const [from, to] = westward(i) ? [a, d.westX] : [d.westX, innerEastX(d)];
    pts.push([from, y], [to, y]);
  }
  return pts;
}

const centre = (d: PenDef, [cx, cy]: Cell): Pt => ({ x: cx * d.tile + d.tile / 2, y: cy * d.tile + d.tile / 2 });

/** Queue spots in world px, front first, evenly spaced along the centre line (corners included). */
export function penSlots(d: PenDef): Pt[] {
  const way = penWaypoints(d).map(c => centre(d, c));
  const slots: Pt[] = [{ ...way[0] }];
  let next = d.spacing; // arc length (from the start of the current leg) of the next slot
  for (let i = 1; i < way.length; i++) {
    const a = way[i - 1], b = way[i], len = Math.hypot(b.x - a.x, b.y - a.y);
    for (; next <= len + 1e-9; next += d.spacing) {
      slots.push({ x: a.x + (b.x - a.x) * next / len, y: a.y + (b.y - a.y) * next / len });
    }
    next -= len; // what is left of the gap carries into the next leg
  }
  return slots;
}

/** Cells that hold a fence: between the lanes (leaving a gap at each turn), and round the pen's edges. */
export function penFenceCells(d: PenDef): Cell[] {
  const n = lanesOk(d), out: Cell[] = [], top = topRow(d), inner = innerEastX(d);
  // between lane i and i+1: fence all along except the cell where the lanes join
  for (let i = 0; i < n - 1; i++) {
    const y = laneRow(d, i) - 1, gapX = westward(i) ? d.westX : inner;
    for (let x = d.westX; x <= d.eastX; x++) if (x !== gapX) out.push([x, y]);
  }
  // north side: shut, except above the far end of the last lane (the entrance)
  const entranceX = westward(n - 1) ? d.westX : inner;
  for (let x = d.westX; x <= d.eastX; x++) if (x !== entranceX) out.push([x, top]);
  // east wall (between the pen and the footpath), above lane 0
  for (let y = top + 1; y < d.frontRow; y++) out.push([d.eastX, y]);
  // west wall and the south side behind lane 0 (the booth closes its own cell)
  for (let y = top; y <= d.frontRow + 1; y++) out.push([d.westX - 1, y]);
  for (let x = d.westX; x < d.eastX; x++) out.push([x, d.frontRow + 1]);
  return out;
}

/** Where newcomers step in: the open cell just outside the north fence, above the last lane's far end. */
export function penEntrance(d: PenDef): Pt {
  const n = lanesOk(d);
  return centre(d, [westward(n - 1) ? d.westX : innerEastX(d), topRow(d)]);
}

/** Cells (x0..x1, y0..y1 inclusive) the pen occupies, fences and corridor included, so nothing else is built there. */
export function penBounds(d: PenDef) {
  return { x0: d.westX - 1, x1: d.eastX + 1, y0: topRow(d) - 1, y1: d.frontRow + 1 };
}
