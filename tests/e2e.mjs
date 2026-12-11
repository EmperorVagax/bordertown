// End-to-end checks in headless Chromium: phone (touch, DPR 2) and desktop (mouse).
// Usage: npm run build && node tests/e2e.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const PORT = 4173, URL = `http://localhost:${PORT}/`, OUT = tmpdir();
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
const results = []; const errs = [];
const ok = (n, c, x = '') => results.push([n, !!c, x]);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function waitServer() {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(URL)).ok) return; } catch {} await sleep(250); }
  throw new Error('preview server did not start');
}

const units = pg => pg.evaluate(() => { const g = __game; return g.units.map(u => ({ id: u.id, type: u.type, x: u.x, y: u.y, r: u.r, sel: u.selected, n: u.path.length })); });
const view = pg => pg.evaluate(() => ({ x: __game.view.x, y: __game.view.y, zoom: __game.view.zoom, dpr: __game.DPR, vw: __game.view.vw }));
// world -> CSS px on screen
const css = (pg, wx, wy) => pg.evaluate(([x, y]) => { const s = __game.view.toScreen(x, y); return { x: s.x / __game.DPR, y: s.y / __game.DPR }; }, [wx, wy]);
const setView = (pg, x, y, zoomCss) => pg.evaluate(([x, y, z]) => { const v = __game.view; if (z) v.zoom = z * __game.DPR; v.x = x; v.y = y; v.clamp(); }, [x, y, zoomCss]);
const settle = async (pg, ms = 25000) => { const t0 = Date.now(); await sleep(250); while (Date.now() - t0 < ms) { if ((await units(pg)).every(u => u.n === 0)) return; await sleep(150); } };
const selCount = async pg => (await units(pg)).filter(u => u.sel).length;

async function crossingCheck(pg, tapFn, label) {
  let bad = 0, inWall = 0;
  for (let i = 0; i < 400; i++) {
    await sleep(100);
    for (const u of await units(pg)) { const cy = Math.floor(u.y / 32), cx = Math.floor(u.x / 32); if (cy >= 18 && cy <= 19) { inWall++; if (cx < 30 || cx > 33) bad++; } }
    if ((await units(pg)).every(u => u.n === 0) && i > 5) break;
  }
  const us = await units(pg);
  ok(`${label}: nobody ever inside the wall`, bad === 0, 'bad=' + bad);
  ok(`${label}: units passed through the gate`, inWall > 0, inWall);
  ok(`${label}: all 8 ended north of the wall`, us.filter(u => u.y < 18 * 32).length === 8, us.filter(u => u.y < 18 * 32).length + '/8');
}

async function phone(browser) {
  const ctx = await browser.newContext({ ...devices['Pixel 7'], viewport: { width: 844, height: 390 }, screen: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const pg = await ctx.newPage(); pg.on('pageerror', e => errs.push('phone: ' + e.message));
  const cdp = await ctx.newCDPSession(pg);
  const T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: p.id ?? i })) });
  const tap = async (x, y) => { await T('touchStart', [{ x, y }]); await sleep(40); await T('touchEnd', []); await sleep(60); };
  const drag = async (x0, y0, x1, y1) => { await T('touchStart', [{ x: x0, y: y0 }]); for (let i = 1; i <= 8; i++) { await T('touchMove', [{ x: x0 + (x1 - x0) * i / 8, y: y0 + (y1 - y0) * i / 8 }]); await sleep(16); } await T('touchEnd', []); await sleep(80); };

  await pg.goto(URL); await pg.waitForFunction(() => window.__game); await sleep(500);
  const v0 = await view(pg);
  ok('phone: canvas is device-pixel resolution', await pg.evaluate(() => { const c = document.querySelector('canvas'); return c.width === Math.round(innerWidth * __game.DPR) && __game.DPR === 2; }));
  ok('phone: page does not scroll / zoom', await pg.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1 && visualViewport.scale === 1));
  await pg.screenshot({ path: join(OUT, 'bt-phone-0.png') });

  // tap select a ranger
  await setView(pg, 600, 640, 1.15);
  let us = await units(pg); let p = await css(pg, us[0].x, us[0].y);
  await tap(p.x, p.y);
  ok('phone: tap selects one unit', (await selCount(pg)) === 1 && (await units(pg))[0].sel);

  // tap ground moves it
  const tgt = { x: 800, y: 700 }; p = await css(pg, tgt.x, tgt.y);
  await tap(p.x, p.y);
  await settle(pg);
  us = await units(pg); ok('phone: tap-ground moves selected unit A→B', Math.hypot(us[0].x - tgt.x, us[0].y - tgt.y) < 6, Math.hypot(us[0].x - tgt.x, us[0].y - tgt.y).toFixed(1));

  // tapping the only selected unit deselects
  p = await css(pg, us[0].x, us[0].y); await tap(p.x, p.y);
  ok('phone: tap selected unit toggles it off', (await selCount(pg)) === 0);

  // one finger drag pans (and does not move/select)
  await setView(pg, 600, 640, 1.15); const va = await view(pg);
  await drag(500, 300, 400, 250);
  const vb = await view(pg);
  ok('phone: one-finger drag pans camera', vb.x > va.x + 40 && vb.y > va.y + 20, `dx=${(vb.x - va.x).toFixed(0)} dy=${(vb.y - va.y).toFixed(0)}`);
  ok('phone: pan did not select or order anything', (await selCount(pg)) === 0 && (await units(pg)).every(u => u.n === 0));

  // pinch zoom (two fingers moving apart) keeps point under fingers
  await setView(pg, 700, 500, 1.0);
  const z0 = await view(pg); const cx = 422, cy = 195;
  const anchor = await pg.evaluate(([x, y]) => __game.view.toWorld(x * __game.DPR, y * __game.DPR), [cx, cy]);
  await T('touchStart', [{ x: cx - 40, y: cy, id: 0 }, { x: cx + 40, y: cy, id: 1 }]);
  for (let i = 1; i <= 10; i++) { await T('touchMove', [{ x: cx - 40 - i * 8, y: cy, id: 0 }, { x: cx + 40 + i * 8, y: cy, id: 1 }]); await sleep(16); }
  await T('touchEnd', []); await sleep(100);
  const z1 = await view(pg);
  const anchor2 = await pg.evaluate(([x, y]) => __game.view.toWorld(x * __game.DPR, y * __game.DPR), [cx, cy]);
  ok('phone: pinch zooms in', z1.zoom > z0.zoom * 1.5, `${z0.zoom.toFixed(2)} → ${z1.zoom.toFixed(2)}`);
  ok('phone: pinch keeps the world point under the fingers', Math.hypot(anchor.x - anchor2.x, anchor.y - anchor2.y) < 6, Math.hypot(anchor.x - anchor2.x, anchor.y - anchor2.y).toFixed(1));
  ok('phone: pinch did not select or move anything', (await selCount(pg)) === 0 && (await units(pg)).every(u => u.n === 0));
  // pinch out back
  await T('touchStart', [{ x: cx - 100, y: cy, id: 0 }, { x: cx + 100, y: cy, id: 1 }]);
  for (let i = 1; i <= 10; i++) { await T('touchMove', [{ x: cx - 100 + i * 9, y: cy, id: 0 }, { x: cx + 100 - i * 9, y: cy, id: 1 }]); await sleep(16); }
  await T('touchEnd', []); await sleep(100);
  ok('phone: pinch out zooms out (clamped at map fit)', (await view(pg)).zoom < z1.zoom);

  // select mode: taps add, ground taps do nothing, drag boxes
  await setView(pg, 600, 640, 1.15);
  await pg.click('#btn-mode');
  ok('phone: Select button toggles mode', await pg.evaluate(() => document.getElementById('btn-mode').classList.contains('active')));
  us = await units(pg);
  p = await css(pg, us[0].x, us[0].y); await tap(p.x, p.y);
  p = await css(pg, us[1].x, us[1].y); await tap(p.x, p.y);
  ok('phone: select mode, taps add units', (await selCount(pg)) === 2);
  p = await css(pg, 900, 600); await tap(p.x, p.y);
  ok('phone: select mode, ground tap does not move', (await units(pg)).every(u => u.n === 0));
  const a = await css(pg, us[2].x - 30, us[2].y - 25), b = await css(pg, us[5].x + 30, us[5].y + 25);
  await drag(a.x, a.y, b.x, b.y);
  ok('phone: select mode, drag box adds units', (await selCount(pg)) >= 5, await selCount(pg));
  await pg.screenshot({ path: join(OUT, 'bt-phone-1.png') });
  await pg.click('#btn-mode');

  // buttons
  await pg.click('#btn-clear'); ok('phone: Clear button', (await selCount(pg)) === 0);
  await pg.click('#btn-all'); ok('phone: All button', (await selCount(pg)) === 8);
  // minimap tap recentres camera
  const mm = await pg.evaluate(() => { const r = document.getElementById('mini').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
  await tap(mm.x + mm.w * 0.8, mm.y + mm.h * 0.2);
  const vm = await view(pg);
  ok('phone: minimap tap moves camera', vm.x > 800, `x=${vm.x.toFixed(0)}`);

  // cross the border with everyone, touch only
  await setView(pg, 560, 150, 0.9);
  p = await css(pg, 1100, 170);
  await tap(p.x, p.y);
  await pg.screenshot({ path: join(OUT, 'bt-phone-2.png') });
  await crossingCheck(pg, null, 'phone');
  await pg.click('#btn-all'); p = await css(pg, 1000, 520);
  if (p.x > 0 && p.x < 844 && p.y > 0 && p.y < 390) await tap(p.x, p.y);
  await sleep(300); await pg.click('#btn-stop');
  ok('phone: Stop button cancels orders', (await units(pg)).every(u => u.n === 0));
  await ctx.close();
}

async function desktop(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const pg = await ctx.newPage(); pg.on('pageerror', e => errs.push('desktop: ' + e.message));
  await pg.goto(URL); await pg.waitForFunction(() => window.__game); await sleep(500);
  await pg.screenshot({ path: join(OUT, 'bt-desktop-0.png') });
  await setView(pg, 600, 240, 1.0);
  let us = await units(pg); let p = await css(pg, us[0].x, us[0].y);
  await pg.mouse.click(p.x, p.y);
  ok('desktop: click selects one', (await selCount(pg)) === 1);
  p = await css(pg, 800, 700); // may be off-screen at this view; recentre first
  await setView(pg, 500, 380, 1.0); us = await units(pg);
  p = await css(pg, 800, 700);
  await pg.mouse.click(p.x, p.y, { button: 'right' }); await settle(pg);
  us = await units(pg); ok('desktop: right-click moves A→B', Math.hypot(us[0].x - 800, us[0].y - 700) < 6, Math.hypot(us[0].x - 800, us[0].y - 700).toFixed(1));

  // --- walking behaviour: slower, slower turns, dust ---
  await pg.evaluate(() => { __game.units.forEach(u => (u.selected = false)); });
  await setView(pg, 600, 480, 1.0);
  const r0 = (await units(pg)).find(u => u.type === 'ranger');
  const rp = await css(pg, r0.x, r0.y); await pg.mouse.click(rp.x, rp.y);
  const back = await css(pg, r0.x, r0.y + 120);                       // ranger starts facing north: send it south
  await pg.mouse.click(back.x, back.y, { button: 'right' });
  // measure per simulation update (not wall-clock samples, which jitter)
  await pg.evaluate(id => {
    const g = __game, u = g.units.find(q => q.id === id), st = { h: 0, x: 0, y: 0 }; g.walk = { maxT: 0, maxV: 0, early: 0, t: 0 };
    g.scene.events.on('preupdate', () => { st.h = u.heading; st.x = u.x; st.y = u.y; });
    g.scene.events.on('postupdate', (_t, d) => {
      const dt = d / 1000; if (!dt) return;
      g.walk.maxT = Math.max(g.walk.maxT, Math.abs(Math.atan2(Math.sin(u.heading - st.h), Math.cos(u.heading - st.h))) / dt);
      g.walk.maxV = Math.max(g.walk.maxV, Math.hypot(u.x - st.x, u.y - st.y) / dt);
    });
  }, r0.id);
  let maxDust = 0, movedEarly = 0;
  const topSpeed = await pg.evaluate(() => __game.TYPES.ranger.speed), turnRate = await pg.evaluate(() => __game.TYPES.ranger.turnRate);
  for (let i = 0; i < 70; i++) {
    await sleep(50);
    const cur = await pg.evaluate(id => { const u = __game.units.find(q => q.id === id); return { x: u.x, y: u.y, d: __game.dustCount }; }, r0.id);
    maxDust = Math.max(maxDust, cur.d);
    if (i === 4) movedEarly = Math.hypot(cur.x - r0.x, cur.y - r0.y);
  }
  const { maxT: maxTurn, maxV: maxSpeed } = await pg.evaluate(() => __game.walk);
  ok('walk: turns no faster than its turn rate', maxTurn <= turnRate * 1.05, `${maxTurn.toFixed(2)} vs ${turnRate} rad/s`);
  ok('walk: stays under the slower top speed', maxSpeed <= topSpeed * 1.05 && topSpeed < 95, `${maxSpeed.toFixed(0)} vs ${topSpeed} px/s`);
  ok('walk: pivots before walking off (barely moved in first 250ms)', movedEarly < 6, movedEarly.toFixed(1));
  ok('walk: kicks up dust while walking', maxDust >= 3, 'peak particles=' + maxDust);
  await pg.screenshot({ path: join(OUT, 'bt-desktop-dust.png') });
  await settle(pg);
  await sleep(1400);
  ok('walk: dust fades away once stopped', (await pg.evaluate(() => __game.dustCount)) === 0);
  await pg.evaluate(() => { __game.units.forEach(u => (u.selected = false)); });

  await setView(pg, 400, 300, 1.0);
  await pg.mouse.move(5, 5); await pg.mouse.down(); await pg.mouse.move(1270, 700, { steps: 5 }); await pg.mouse.up();
  const vis = (await units(pg)).filter(u => { const s = { x: u.x - 400, y: u.y - 300 }; return s.x > 5 && s.x < 1270 && s.y > 5 && s.y < 700; }).length;
  ok('desktop: drag box selects visible units', (await selCount(pg)) === vis && vis >= 6, `${await selCount(pg)}/${vis}`);
  await pg.mouse.click(1200, 100);
  ok('desktop: click empty deselects', (await selCount(pg)) === 0);
  const z0 = (await view(pg)).zoom;
  await pg.mouse.move(640, 360); await pg.mouse.wheel(0, -400); await sleep(100);
  ok('desktop: wheel zooms in', (await view(pg)).zoom > z0 * 1.2);
  await setView(pg, 600, 300, 1.0); const vx = (await view(pg)).x;
  await pg.keyboard.down('d'); await sleep(400); await pg.keyboard.up('d');
  ok('desktop: D key pans right', (await view(pg)).x > vx + 50);
  await pg.keyboard.down('Control'); await pg.keyboard.press('a'); await pg.keyboard.up('Control');
  ok('desktop: Ctrl+A selects all', (await selCount(pg)) === 8);
  await setView(pg, 400, 0, 1.0); p = await css(pg, 1300, 150);
  await pg.mouse.click(p.x, p.y, { button: 'right' });
  await crossingCheck(pg, null, 'desktop');
  await pg.screenshot({ path: join(OUT, 'bt-desktop-1.png') });
  await ctx.close();
}

try {
  await waitServer();
  const browser = await chromium.launch();
  await phone(browser); await desktop(browser);
  await browser.close();
} finally { server.kill(); }
console.log(results.map(r => (r[1] ? 'PASS' : 'FAIL') + '  ' + r[0] + (r[2] !== '' ? `  (${r[2]})` : '')).join('\n'));
console.log('page errors:', errs.length ? errs : 'none');
process.exit(results.every(r => r[1]) && !errs.length ? 0 : 1);
