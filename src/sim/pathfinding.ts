import { TS, W, H, WORLD_W, WORLD_H } from '../config';
import { isBlockedCell, isRoadCell, laneOk, cellOf, cellCenter, type Layer } from '../world/map';
export type { Layer } from '../world/map';

export interface Pt { x: number; y: number }

export function canStand(x: number, y: number, r: number, layer: Layer = 'foot'): boolean {
  if (x < r || y < r || x > WORLD_W - r || y > WORLD_H - r) return false;
  const d = r * 0.7;
  const pts = [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [d, d], [-d, d], [d, -d], [-d, -d]];
  for (const [dx, dy] of pts) if (isBlockedCell(cellOf(x + dx), cellOf(y + dy), layer)) return false;
  return true;
}

export function los(x0: number, y0: number, x1: number, y1: number, r: number, layer: Layer = 'foot'): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 6));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (!canStand(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r, layer)) return false;
  }
  return true;
}

const blockedFor = isBlockedCell;

const DIRS: [number, number, number][] = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142],
];

class MinHeap {
  private a: [number, number][] = [];
  get size() { return this.a.length; }
  push(item: [number, number]) {
    const a = this.a; a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]]; i = p;
    }
  }
  pop(): [number, number] {
    const a = this.a, top = a[0], last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
}

/** With `roads`, a step off the paved road costs this many times a step on it, so drivers keep to the road. */
export const OFF_ROAD_COST = 3;
/** ... and a step along the wrong side of the road this many (right-hand traffic). Cheaper than the grass. */
export const WRONG_LANE_COST = 2.2;
const stepCost = (x: number, y: number, dx: number, dy: number, roads: boolean) =>
  !roads ? 1 : !isRoadCell(x, y) ? OFF_ROAD_COST : laneOk(x, y, dx, dy) ? 1 : WRONG_LANE_COST;

/**
 * Grid A* (8-directional, no corner cutting). Returns cells start..goal or null. `roads`: prefer paved
 * road, on its own side (on by default for vehicles).
 */
export function astar(sx: number, sy: number, gx: number, gy: number, layer: Layer = 'foot', roads = layer === 'vehicle'): [number, number][] | null {
  const isBlockedCell = (x: number, y: number) => blockedFor(x, y, layer);
  if (isBlockedCell(gx, gy) || isBlockedCell(sx, sy)) return null;
  const N = W * H;
  const g = new Float32Array(N).fill(Infinity);
  const came = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const h = (x: number, y: number) => {
    const dx = Math.abs(x - gx), dy = Math.abs(y - gy);
    return Math.max(dx, dy) + 0.4142 * Math.min(dx, dy);
  };
  const si = sy * W + sx, gi = gy * W + gx;
  const open = new MinHeap();
  g[si] = 0; open.push([h(sx, sy), si]);
  while (open.size) {
    const [, cur] = open.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === gi) {
      const path: [number, number][] = [];
      for (let c = cur; c !== -1; c = came[c]) path.push([c % W, (c / W) | 0]);
      return path.reverse();
    }
    const cx = cur % W, cy = (cur / W) | 0;
    for (const [dx, dy, cost] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (isBlockedCell(nx, ny)) continue;
      if (dx && dy && (isBlockedCell(cx + dx, cy) || isBlockedCell(cx, cy + dy))) continue;
      const ni = ny * W + nx;
      if (closed[ni]) continue;
      const ng = g[cur] + cost * stepCost(nx, ny, dx, dy, roads);
      if (ng < g[ni]) { g[ni] = ng; came[ni] = cur; open.push([ng + h(nx, ny), ni]); }
    }
  }
  return null;
}

/**
 * A straight line from a to b keeps to the road, on its own side, except in cells of `allowed` (the
 * cells the grid path itself crossed; cell index y * W + x).
 */
function keepsToLanes(a: Pt, b: Pt, allowed: Set<number>): boolean {
  const vx = b.x - a.x, vy = b.y - a.y, len = Math.hypot(vx, vy);
  const sx = Math.abs(vx) > 0.3 * len ? Math.sign(vx) : 0, sy = Math.abs(vy) > 0.3 * len ? Math.sign(vy) : 0;
  const steps = Math.max(1, Math.ceil(len / 8));
  for (let i = 0; i <= steps; i++) {
    const cx = cellOf(a.x + vx * i / steps), cy = cellOf(a.y + vy * i / steps);
    if (allowed.has(cy * W + cx)) continue;
    if (!isRoadCell(cx, cy) || !laneOk(cx, cy, sx, sy)) return false;
  }
  return true;
}

/**
 * Path from (x,y) to (tx,ty) for a unit of radius r, smoothed with clearance. `roads` (on by default for
 * vehicles): keep to the paved road, on the right-hand side, leaving it only for the last stretch; the
 * smoothing then never cuts a corner across the grass or the other lane that the grid path kept off.
 */
export function findPath(x: number, y: number, r: number, tx: number, ty: number, layer: Layer = 'foot', roads = layer === 'vehicle'): Pt[] | null {
  const cells = astar(cellOf(x), cellOf(y), cellOf(tx), cellOf(ty), layer, roads);
  if (!cells) return null;
  if (cells.length === 1) return los(x, y, tx, ty, r, layer) ? [{ x: tx, y: ty }] : []; // a step within the same cell
  const pts: Pt[] = cells.map(([cx, cy]) => ({ x: cellCenter(cx), y: cellCenter(cy) }));
  pts[0] = { x, y };
  pts[pts.length - 1] = { x: tx, y: ty };
  const out: Pt[] = [pts[0]];
  let i = 0;
  while (i < pts.length - 1) {
    let j = pts.length - 1;
    const shortcutOk = (j: number) => {
      if (!los(pts[i].x, pts[i].y, pts[j].x, pts[j].y, r, layer)) return false;
      if (!roads) return true;
      // keep to the road and its own side of it: else only through the cells the grid path itself crossed
      return keepsToLanes(pts[i], pts[j], new Set(cells.slice(i, j + 1).map(([cx, cy]) => cy * W + cx)));
    };
    while (j > i + 1 && !shortcutOk(j)) j--;
    out.push(pts[j]); i = j;
  }
  out.shift();
  return out;
}

/** Distinct free cells near a point, nearest first. */
export function freeCellsNear(px: number, py: number, count: number, layer: Layer = 'foot'): [number, number][] {
  const cx = cellOf(px), cy = cellOf(py);
  const res: [number, number][] = [];
  const seen = new Set<number>();
  for (let ring = 0; ring < 20 && res.length < count; ring++) {
    const cand: [number, number, number][] = [];
    for (let dy = -ring; dy <= ring; dy++) for (let dx = -ring; dx <= ring; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
      const x = cx + dx, y = cy + dy, k = y * W + x;
      if (isBlockedCell(x, y, layer) || seen.has(k)) continue;
      seen.add(k);
      cand.push([x, y, Math.hypot(cellCenter(x) - px, cellCenter(y) - py)]);
    }
    cand.sort((a, b) => a[2] - b[2]);
    for (const c of cand) if (res.length < count) res.push([c[0], c[1]]);
  }
  return res;
}

export { TS };
