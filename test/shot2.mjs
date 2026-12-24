// pictures of the new things: faces up close, postures, catacombs, Mecca
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve('site'); const mime = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); }).listen(8125);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
const errs = []; page.on('pageerror', e => errs.push('PAGEERROR ' + e.message + (e.stack || '').slice(0, 300))); page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
await page.route('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js', r => r.fulfill({ path: 'node_modules/three/build/three.module.js', contentType: 'text/javascript' }));
await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
await page.goto('http://localhost:8125/'); await page.waitForFunction(() => window.__vt && window.__vt.world);
await page.evaluate(() => { const v = window.__vt; v.world.renderer.setAnimationLoop(null); v.T = 1000; v.adv = secs => { const n = Math.round(secs * 30); for (let i = 0; i < n; i++) { v.T += 33.34; v.S.skipRender = i < n - 1; v.frame(v.T); } v.S.skipRender = false; }; });
const steps = (process.argv[2] || 'mecca,faces,poses,crypt').split(',');
const start = async (field, players = 12) => { await page.selectOption('#optField', field); await page.selectOption('#optDark', 'moonlit'); await page.selectOption('#optStart', 'human'); await page.selectOption('#optHightower', 'off'); await page.fill('#optPlayers', String(players)); await page.click('#btnPlay'); await page.evaluate(() => window.__vt.adv(4)); await page.keyboard.press('KeyR'); await page.evaluate(() => window.__vt.adv(5.5)); };
const leave = async () => { await page.click('#btnLeave'); };
for (const st of steps) {
  if (st === 'mecca') { await page.selectOption('#optField', 'mecca'); await page.evaluate(() => { const v = window.__vt; v.S.orbit.auto = false; v.S.orbit.yaw = 0.6; v.S.orbit.pitch = 0.62; v.S.orbit.dist = 38; v.adv(0.1); }); await page.screenshot({ path: 'test/out-d-mecca.png' });
    await page.evaluate(() => { const v = window.__vt; v.S.orbit.yaw = 0.2; v.S.orbit.pitch = 0.2; v.S.orbit.dist = 24; v.adv(0.1); }); await page.screenshot({ path: 'test/out-d-mecca2.png' }); }
  if (st === 'faces' || st === 'poses') {
    await start('maze', 14);
    await page.evaluate(which => { const v = window.__vt, g = v.S.g, me = v.S.me, F = g.F; const cx = x => F.ox + (x + 0.5) * 1.5, cz = z => F.oz + (z + 0.5) * 1.5;
      me.x = cx(4); me.z = cz(19); me.y = 0.5; me.yaw = v.S.look.yaw = Math.PI / 2; v.S.look.pitch = -0.05; let i = 0;
      for (const a of g.agents) { if (a === me) continue; a.stun = 0; a.held = []; a.moving = false; a.grace = 0;
        if (which === 'faces') { if (i < 5) { a.x = me.x + 1.25 + (i % 2) * 0.35; a.z = me.z + (i - 2) * 0.52; a.y = 0.5; a.yaw = -Math.PI / 2 + (i - 2) * 0.12; } else a.x = 90; }
        else { if (i < 6) { a.x = me.x + 2.6 + (i % 2) * 0.5; a.z = me.z + (i - 2.5) * 1.0; a.y = 0.5; a.yaw = -Math.PI / 2 + 0.7; a.post = i === 1 ? 1 : i === 2 ? 2 : 0; a.moving = i !== 0; a.running = i === 3; a.onBars = i === 4; if (i === 4) a.y = 0.55; if (i === 5) { a.stun = 4; a.moving = false; } } else a.x = 90; }
        i++; }
      g.phase = 'over'; v.S.paused = true; v.world.camera.position.y = 1.62; v.world.camera.rotation.set(which === 'faces' ? -0.05 : -0.2, Math.PI / 2 + Math.PI, 0, 'YXZ'); v.world.rig.position.set(me.x, me.y, me.z);
      for (let k = 0; k < 40; k++) v.world.sync(g, 0.03, me, { firstPerson: true, handObjs: null }); v.world.renderer.render(v.world.scene, v.world.camera); }, st);
    await page.screenshot({ path: `test/out-d-${st}.png` }); await leave();
  }
  if (st === 'crypt') {
    await start('mecca', 10);
    const info = await page.evaluate(() => { const v = window.__vt, g = v.S.g, me = v.S.me, F = g.F; const cx = x => F.ox + (x + 0.5) * 1.5, cz = z => F.oz + (z + 0.5) * 1.5;
      // a long straight in the lower maze
      let best = null; for (let z = 0; z < 22; z++) { let s = -1; for (let x = 0; x <= 22; x++) { const c = z * 22 + x, okc = x < 22 && F.fl[c] && (F.u[c] & 1) && F.l[c] === 5; if (okc && s < 0) s = x; if (!okc && s >= 0) { if (!best || x - s > best.n) best = { z, x0: s, n: x - s }; s = -1; } } }
      me.x = cx(best.x0) - 0.3; me.z = cz(best.z); me.y = 0.1; me.layer = 0; me.post = 1; me.grounded = true; me.onWood = true; me.yaw = v.S.look.yaw = Math.PI / 2; v.S.look.pitch = 0;
      let i = 0; for (const a of g.agents) { if (a === me) continue; a.stun = 9999; if (i < 2) { a.stun = 0; a.x = cx(best.x0 + 1 + i * 1.4); a.z = cz(best.z) + (i ? 0.25 : -0.2); a.y = 0.1; a.layer = 0; a.post = i ? 2 : 1; a.yaw = -Math.PI / 2; a.moving = true; } else a.x = 90; i++; }
      g.phase = 'over'; v.S.paused = true; v.world.setFog('moonlit', true); v.world.camera.position.y = 0.95; v.world.camera.rotation.set(0, Math.PI / 2 + Math.PI, 0, 'YXZ'); v.world.rig.position.set(me.x, me.y, me.z);
      for (let k = 0; k < 40; k++) v.world.sync(g, 0.03, me, { firstPerson: true, handObjs: null }); v.world.renderer.render(v.world.scene, v.world.camera); return best; });
    console.log('crypt straight', JSON.stringify(info)); await page.screenshot({ path: 'test/out-d-crypt2.png' }); await leave();
  }
}
if (steps.includes('hang')) {
  await start('castle', 10);
  await page.evaluate(() => { const v = window.__vt, g = v.S.g, me = v.S.me, F = g.F; const cx = x => F.ox + (x + 0.5) * 1.5, cz = z => F.oz + (z + 0.5) * 1.5;
    me.x = cx(13.4); me.z = cz(4) + 0.5; me.y = 0; me.yaw = v.S.look.yaw = 0; let i = 0;
    for (const a of g.agents) { if (a === me) continue; a.stun = 0; a.held = []; a.grace = 0;
      if (i < 3) { a.x = cx(10 + i * 1.1); a.z = F.oz + 6 * 1.5 - 0.34; a.y = 0.45; a.cling = { lip: 2, d: 2 }; a.moving = i === 1; a.grounded = false; }
      else if (i === 3) { a.x = cx(12.6); a.z = cz(6) - 0.2; a.y = 2; a.yaw = Math.PI; a.moving = false; }
      else a.x = 90; i++; }
    g.phase = 'over'; v.S.paused = true; v.world.setFog('moonlit', false); v.world.camera.position.y = 1.45; v.world.camera.rotation.set(0.0, Math.PI - 1.0, 0, 'YXZ'); v.world.rig.position.set(me.x, me.y, me.z);
    for (let k = 0; k < 40; k++) v.world.sync(g, 0.03, me, { firstPerson: true, handObjs: null }); v.world.renderer.render(v.world.scene, v.world.camera); });
  await page.screenshot({ path: 'test/out-d-hang3.png' }); await leave();
}
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no console errors');
await browser.close(); srv.close();
