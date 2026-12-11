const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => m.type()==='error' && errs.push(m.text()));
  await pg.goto('file://' + require('path').resolve(__dirname, '../prototype/index.html') + '');
  await pg.waitForTimeout(300);
  const res = []; const ok = (n, c, x='') => { res.push([n, !!c, x]); };
  const U = () => pg.evaluate(() => game.units.map(u => ({ id:u.id, type:u.type, x:u.x, y:u.y, sel:u.selected, n:u.path.length })));
  const scr = (wx, wy) => pg.evaluate(([x,y]) => game.toScreen(x,y), [wx, wy]);

  // 1. loaded
  let us = await U(); ok('8 units spawned', us.length === 8, us.length);
  await pg.screenshot({ path: '' + require('os').tmpdir() + '/bordertown-s0.png' });

  // center camera on town/gate
  await pg.evaluate(() => { game.cam.x = 600; game.cam.y = 240; });
  await pg.waitForTimeout(100);

  // 2. click select a single ranger
  us = await U(); const r0 = us[0]; let p = await scr(r0.x, r0.y);
  await pg.mouse.click(p.x, p.y);
  us = await U(); ok('click selects exactly 1', us.filter(u=>u.sel).length === 1 && us[0].sel);

  // 3. right-click move: ranger goes to target
  const tgt = { x: 800, y: 700 };
  p = await scr(tgt.x, tgt.y);
  await pg.mouse.click(p.x, p.y, { button: 'right' });
  await pg.waitForTimeout(3500);
  us = await U(); const d = Math.hypot(us[0].x - tgt.x, us[0].y - tgt.y);
  ok('ranger reached A→B', d < 6, 'dist=' + d.toFixed(1));

  // 4. box select all (drag)
  await pg.evaluate(() => { game.cam.x = 400; game.cam.y = 300; });
  await pg.mouse.move(5, 5); await pg.mouse.down(); await pg.mouse.move(1270, 700, { steps: 5 }); await pg.mouse.up();
  us = await U(); ok('box select picks all visible', us.filter(u=>u.sel).length === us.filter(u => { const s = {x:u.x-400,y:u.y-300}; return s.x>5&&s.x<1270&&s.y>5&&s.y<700; }).length && us.filter(u=>u.sel).length >= 6, us.filter(u=>u.sel).length);

  // 5. click empty deselects
  await pg.mouse.click(1200, 100);
  us = await U(); ok('click empty deselects', us.every(u => !u.sel));

  // 6. cross border through gate: send everyone north of wall, check no sample inside wall cells
  await pg.evaluate(() => { game.cam.x = 400; game.cam.y = 0; });
  await pg.keyboard.down('Control'); await pg.keyboard.press('a'); await pg.keyboard.up('Control');
  us = await U(); ok('Ctrl+A selects all', us.every(u => u.sel));
  p = await scr(1300, 150); // far NE, beyond border, off road
  await pg.mouse.click(p.x, p.y, { button: 'right' });
  let bad = 0, samples = 0, crossedGate = 0;
  for (let i = 0; i < 80; i++) {
    await pg.waitForTimeout(100);
    const s = await pg.evaluate(() => game.units.map(u => ({x:u.x,y:u.y,r:u.r})));
    for (const u of s) { samples++; const cy = Math.floor(u.y/32), cx = Math.floor(u.x/32);
      if (cy>=18 && cy<=19) { crossedGate++; if (cx<30||cx>33) bad++; } }
  }
  us = await U();
  const north = us.filter(u => u.y < 18*32).length;
  ok('no unit ever inside wall', bad === 0, 'bad=' + bad);
  ok('units used gate', crossedGate > 0, crossedGate);
  ok('all 8 crossed to north', north === 8, north + '/8');
  ok('none overlapping badly', (() => { for (let i=0;i<us.length;i++) for(let j=i+1;j<us.length;j++) if (Math.hypot(us[i].x-us[j].x, us[i].y-us[j].y) < 10) return false; return true; })());
  await pg.screenshot({ path: '' + require('os').tmpdir() + '/bordertown-s1.png' });

  // 7. stop command
  await pg.mouse.click(5,5,{button:'left'});
  us = await U(); await pg.mouse.move(5,5); await pg.mouse.down(); await pg.mouse.move(1270,700,{steps:4}); await pg.mouse.up();
  p = await scr(300, 900); await pg.mouse.click(Math.max(10,Math.min(1200,p.x)), 600, { button: 'right' });
  await pg.waitForTimeout(300); await pg.keyboard.press('x');
  us = await U(); ok('X stops orders', us.every(u => u.n === 0));

  // 8. click on a wall: unit paths to nearest free spot, doesn't enter wall
  console.log(res.map(r => (r[1]?'PASS':'FAIL') + '  ' + r[0] + (r[2]!==''?'  ('+r[2]+')':'')).join('\n'));
  console.log('page errors:', errs.length ? errs : 'none');
  await b.close();
  process.exit(res.every(r => r[1]) && !errs.length ? 0 : 1);
})();
