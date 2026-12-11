import { WORLD_W, WORLD_H } from '../config';

/** Camera state in device pixels: screen = (world - (x,y)) * zoom. */
export class View {
  x = 0; y = 0; zoom = 1; vw = 1; vh = 1; maxZoom = 3;
  get minZoom() { return Math.max(this.vw / WORLD_W, this.vh / WORLD_H); }

  resize(vw: number, vh: number) { this.vw = vw; this.vh = vh; this.clamp(); }

  clamp() {
    this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom));
    this.x = Math.min(Math.max(0, WORLD_W - this.vw / this.zoom), Math.max(0, this.x));
    this.y = Math.min(Math.max(0, WORLD_H - this.vh / this.zoom), Math.max(0, this.y));
  }
  toWorld(px: number, py: number) { return { x: this.x + px / this.zoom, y: this.y + py / this.zoom }; }
  toScreen(wx: number, wy: number) { return { x: (wx - this.x) * this.zoom, y: (wy - this.y) * this.zoom }; }
  panBy(dpx: number, dpy: number) { this.x -= dpx / this.zoom; this.y -= dpy / this.zoom; this.clamp(); }
  /** Zoom so the world point under (ax, ay) ends up under (bx, by) (pinch / wheel). */
  zoomAnchored(newZoom: number, ax: number, ay: number, bx = ax, by = ay) {
    const w = this.toWorld(ax, ay);
    this.zoom = newZoom;
    this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom));
    this.x = w.x - bx / this.zoom; this.y = w.y - by / this.zoom;
    this.clamp();
  }
  centerOn(wx: number, wy: number) { this.x = wx - this.vw / this.zoom / 2; this.y = wy - this.vh / this.zoom / 2; this.clamp(); }
}
