/**
 * Radial menu geometry, kept pure for tests. Angles are in radians, 0 pointing up and growing
 * clockwise (screen coordinates, y down). The first slice is centred on the top; with one option the
 * whole ring is that option, with n options each gets 1/n of the ring.
 */
export interface Slice { index: number; start: number; end: number; mid: number }

export const RADIAL = {
  inner: 30, outer: 92, labelAt: 0.58, gap: 0.035, // css px; gap in rad between slices
  dockBelowWidth: 560,  // css px: narrower screens dock the ring low and centred, clear of the info panel
  dockFromBottom: 196,  // css px from the bottom edge to the ring's lowest point when docked (bar + context bar)
};

export function radialSlices(n: number): Slice[] {
  if (n <= 0) return [];
  const w = (Math.PI * 2) / n;
  return Array.from({ length: n }, (_, i) => ({ index: i, start: i * w - w / 2, end: i * w + w / 2, mid: i * w }));
}

/** Screen offset (dx, dy) from the centre of a point at angle `a` and radius `r`. */
export const polar = (a: number, r: number) => ({ x: Math.sin(a) * r, y: -Math.cos(a) * r });

/** Which slice is under offset (dx, dy) from the centre; null in the hole or outside the ring. */
export function sliceAt(n: number, dx: number, dy: number, inner = RADIAL.inner, outer = RADIAL.outer + 24): number | null {
  const r = Math.hypot(dx, dy);
  if (n <= 0 || r < inner || r > outer) return null;
  if (n === 1) return 0;
  const w = (Math.PI * 2) / n;
  let a = Math.atan2(dx, -dy);              // 0 up, clockwise
  a = (a + w / 2 + Math.PI * 4) % (Math.PI * 2);
  return Math.floor(a / w) % n;
}

/** SVG path for a ring slice around (cx, cy). One slice (`full`) is the whole ring. */
export function slicePath(cx: number, cy: number, inner: number, outer: number, start: number, end: number, full = false): string {
  const f = (n: number) => n.toFixed(2);
  if (full) {
    const ring = (r: number, sweep: number) =>
      `M ${f(cx)} ${f(cy - r)} A ${r} ${r} 0 1 ${sweep} ${f(cx)} ${f(cy + r)} A ${r} ${r} 0 1 ${sweep} ${f(cx)} ${f(cy - r)} Z`;
    return `${ring(outer, 1)} ${ring(inner, 0)}`;
  }
  const p = (a: number, r: number) => { const q = polar(a, r); return `${f(cx + q.x)} ${f(cy + q.y)}`; };
  const large = end - start > Math.PI ? 1 : 0;
  return `M ${p(start, outer)} A ${outer} ${outer} 0 ${large} 1 ${p(end, outer)} L ${p(end, inner)} A ${inner} ${inner} 0 ${large} 0 ${p(start, inner)} Z`;
}
