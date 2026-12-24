import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve('site'); const mime = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); }).listen(8123);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const mobile = process.argv.includes('mobile');
const ctx = await browser.newContext({ viewport: mobile ? { width: 390, height: 800 } : { width: 1280, height: 800 }, deviceScaleFactor: 1, hasTouch: mobile, isMobile: mobile });
const page = await ctx.newPage();
const errs = [];
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text().slice(0, 300)); });
page.on('pageerror', e => errs.push('PAGEERROR: ' + e.message + '\n' + (e.stack || '').slice(0, 400)));
await page.route('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js', r => r.fulfill({ path: 'node_modules/three/build/three.module.js', contentType: 'text/javascript' }));
await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
await page.goto('http://localhost:8123/');
await page.waitForFunction(() => window.__vt && window.__vt.world, null, { timeout: 20000 });
const tag = mobile ? 'm' : 'd';
// stop the live loop; draw frames by hand
await page.evaluate(() => { const v = window.__vt; v.world.renderer.setAnimationLoop(null); v.T = 1000; v.adv = (secs) => { const n = Math.round(secs * 30); for (let i = 0; i < n; i++) { v.T += 33.34; v.S.skipRender = i < n - 1; v.frame(v.T); } v.S.skipRender = false; }; v.S.orbit.auto = false; v.S.orbit.yaw = 0.45; v.adv(0.1); });
const steps = (process.argv[2] || 'preview').split(',');
for (const st of steps) {
  if (st === 'preview') { await page.screenshot({ path: `test/out-${tag}-preview.png` }); }
  if (st.startsWith('field:')) { await page.selectOption('#optField', st.slice(6)); await page.evaluate(() => window.__vt.adv(0.1)); await page.screenshot({ path: `test/out-${tag}-${st.slice(6)}.png` }); }
  if (st === 'lava') { await page.selectOption('#optGround', 'lava'); await page.evaluate(() => window.__vt.adv(0.2)); await page.screenshot({ path: `test/out-${tag}-lava.png` }); }
  if (st.startsWith('dark:')) { await page.selectOption('#optDark', st.slice(5)); }
  if (st === 'tower') {
    await page.selectOption('#optHightower', 'npc'); await page.selectOption('#optDark', 'moonlit');
    await page.click('#btnPlay'); await page.evaluate(() => window.__vt.adv(13));
    const info = await page.evaluate(() => { const v = window.__vt, g = v.S.g, tw = g.tower, me = v.S.me; const mx = (tw.ax + tw.bx) / 2, mz = (tw.az + tw.bz) / 2, px = -(tw.bz - tw.az), pz = tw.bx - tw.ax, pl = Math.hypot(px, pz); me.x = mx + px / pl * 2.4; me.z = mz + pz / pl * 2.4; me.y = tw.a.y; me.grounded = true; v.S.look.yaw = Math.atan2(mx - me.x, mz - me.z); v.S.look.pitch = 0.05; v.adv(0.05); return { phase: g.phase, t: g.t, pose: [tw.a.pose, tw.b.pose], prompt: document.getElementById('prompt').textContent, log: document.getElementById('log').textContent }; });
    console.log('tower', JSON.stringify(info)); await page.screenshot({ path: `test/out-${tag}-tower.png` });
  }
  if (st === 'motions') {
    await page.selectOption('#optDark', 'moonlit'); await page.selectOption('#optStart', 'human');
    await page.click('#btnPlay'); await page.evaluate(() => window.__vt.adv(4)); await page.keyboard.press('KeyR'); await page.evaluate(() => window.__vt.adv(3));
    const info = await page.evaluate(() => { const v = window.__vt, g = v.S.g, me = v.S.me; for (const w of g.weapons) { if (w.holder) w.holder.held = []; w.holder = null; w.fly = null; }
      const st = g.weapons.find(w => w.kind === 'stake'), cr = g.weapons.find(w => w.kind === 'cross'); st.holder = me; st.hand = 0; me.held = [st];
      const b = g.agents[1], c = g.agents[2]; for (const a of g.agents) if (a !== me) { a.stun = 0; a.x = 90; } me.yaw = v.S.look.yaw = 0; v.S.look.pitch = -0.08;
      b.x = me.x + 0.15; b.z = me.z + 2.3; b.y = me.y; b.yaw = Math.PI; b.held = [cr]; cr.holder = b; b.waveT = 5; b.role = 'human';
      c.x = me.x + 1.0; c.z = me.z + 2.6; c.y = me.y; c.yaw = Math.PI; c.role = 'vampire'; c.grace = 9;
      g.phase = 'over'; v.S.paused = true; v.world.camera.rotation.set(-0.1, Math.PI, 0, 'YXZ'); me.reachT = 0.15; me.waveT = 0; g.t += 0.07; v.world.sync(g, 0.2, me, { firstPerson: true, handObjs: null }); v.world.sync(g, 0.2, me, { firstPerson: true, handObjs: null }); v.world.renderer.render(v.world.scene, v.world.camera); return { me: [me.x, me.z], b: [b.x, b.z, b.held.length, b.waveT], c: [c.x, c.z] }; });
    console.log('motions', JSON.stringify(info)); await page.screenshot({ path: `test/out-${tag}-motions.png` });
  }
  if (st === 'people') {
    await page.selectOption('#optDark', 'moonlit'); await page.selectOption('#optStart', 'human'); await page.selectOption('#optHightower', 'off');
    await page.click('#btnPlay'); await page.evaluate(() => window.__vt.adv(4)); await page.keyboard.press('KeyR'); await page.evaluate(() => window.__vt.adv(3));
    await page.evaluate(() => { const v = window.__vt, g = v.S.g, me = v.S.me; me.yaw = 0; let i = 0; for (const a of g.agents) { if (a === me) continue; a.x = me.x + (i - 3) * 0.75; a.z = me.z + 2.6 + (i % 2) * 0.5; a.y = me.y; a.yaw = Math.PI + (i - 3) * 0.25; a.moving = i % 2 === 0; a.stun = i === 5 ? 5 : 0; a.shield = i === 1; i++; }
      g.phase = 'over'; v.S.paused = true; v.world.camera.rotation.set(-0.12, Math.PI, 0, 'YXZ'); for (let k = 0; k < 6; k++) v.world.sync(g, 0.05, me, { firstPerson: true, handObjs: null }); v.world.renderer.render(v.world.scene, v.world.camera); });
    await page.screenshot({ path: `test/out-${tag}-people.png` });
  }
  if (st === 'design') { await page.click('#tabBtn-design'); await page.evaluate(() => window.__vt.adv(0.1)); await page.screenshot({ path: `test/out-${tag}-design.png`, fullPage: true }); }
  if (st === 'rules') { await page.click('#tabBtn-rules'); await page.screenshot({ path: `test/out-${tag}-rules.png`, fullPage: true }); }
  if (st.startsWith('play')) {
    await page.click('#btnPlay'); await page.evaluate(() => window.__vt.adv(0.2)); await page.screenshot({ path: `test/out-${tag}-card.png` });
    await page.evaluate(() => window.__vt.adv(4)); await page.keyboard.press('KeyR'); await page.evaluate(() => window.__vt.adv(8)); await page.screenshot({ path: `test/out-${tag}-play1.png` });
    const info = await page.evaluate(() => { const v = window.__vt, g = v.S.g; return { phase: g.phase, t: g.t, me: { role: g.agents[0].role, x: g.agents[0].x, y: g.agents[0].y, z: g.agents[0].z }, n: g.N }; });
    console.log('game', JSON.stringify(info));
  }
  if (st === 'look') {
    // turn to face the nearest other player and take a picture
    await page.evaluate(() => { const v = window.__vt, g = v.S.g, me = v.S.me; let best = null, bd = 1e9; for (const a of g.agents) { if (a === me) continue; const d = Math.hypot(a.x - me.x, a.z - me.z); if (d < bd) { bd = d; best = a; } } v.S.look.yaw = Math.atan2(best.x - me.x, best.z - me.z); v.S.look.pitch = -0.05; v.adv(0.1); });
    await page.screenshot({ path: `test/out-${tag}-look.png` });
  }
  if (st === 'long') {
    const r = await page.evaluate(() => { const v = window.__vt; const t0 = performance.now(); let n = 0; while (v.S.g && v.S.g.phase !== 'over' && n < 400) { v.adv(1); n++; } return { secs: n, ms: performance.now() - t0, over: v.S.g && v.S.g.over, role: v.S.me && v.S.me.role, howls: v.S.howls }; });
    console.log('long', JSON.stringify(r)); await page.screenshot({ path: `test/out-${tag}-over.png` });
  }
}
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no console errors');
await browser.close(); srv.close();
