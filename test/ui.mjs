import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve('site'); const mime = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); }).listen(8124);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage(); const errs = [];
page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED/.test(m.text())) errs.push(m.text().slice(0, 300)); });
page.on('pageerror', e => errs.push('PAGEERROR: ' + e.message + '\n' + (e.stack || '').slice(0, 500)));
await page.route('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js', r => r.fulfill({ path: 'node_modules/three/build/three.module.js', contentType: 'text/javascript' }));
await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
await page.goto('http://localhost:8124/');
await page.waitForFunction(() => window.__vt && window.__vt.world);
await page.evaluate(() => { const v = window.__vt; v.world.renderer.setAnimationLoop(null); v.T = 1000; v.adv = (secs) => { const n = Math.round(secs * 30); for (let i = 0; i < n; i++) { v.T += 33.34; v.S.skipRender = i < n - 1; v.frame(v.T); } v.S.skipRender = false; }; });
const ok = (n, c, x = '') => console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : ''));
const cellOf = (x, z) => page.evaluate(([x, z]) => { const f = window.__vt.S.field, c = z * 22 + x; return [f.t[c], f.l[c], f.r[c]]; }, [x, z]);
await page.click('#tabBtn-design');
const map = page.locator('#map');
const at = async (x, z) => { await map.scrollIntoViewIfNeeded(); const box = await map.boundingBox(); const cs = box.width / 22; return { x: box.x + (x + 0.5) * cs, y: box.y + (z + 0.5) * cs }; };
// tower at level 5 on an empty cell
await page.click('#palette button[data-t="6"]'); for (let i = 0; i < 4; i++) await page.click('#lvUp');
let p = await at(0, 21); await page.mouse.click(p.x, p.y);
ok('paint a tower at level 5', JSON.stringify(await cellOf(0, 21)) === '[6,5,0]', JSON.stringify(await cellOf(0, 21)));
// drag a row of bridge
await page.click('#palette button[data-t="4"]'); p = await at(1, 21); const q = await at(5, 21);
await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move((p.x + q.x) / 2, p.y, { steps: 4 }); await page.mouse.move(q.x, q.y, { steps: 4 }); await page.mouse.up();
ok('drag paints a run of bridge', (await cellOf(1, 21))[0] === 4 && (await cellOf(5, 21))[0] === 4 && (await cellOf(3, 21))[0] === 4);
const r0 = (await cellOf(3, 21))[2]; p = await at(3, 21); await page.mouse.click(p.x, p.y);
ok('clicking a placed piece turns it', (await cellOf(3, 21))[2] !== r0);
await page.click('#btnUndo'); ok('undo', (await cellOf(3, 21))[2] === r0);
await page.click('#palette button[data-t="erase"]'); p = await at(0, 21); await page.mouse.click(p.x, p.y); ok('rub out', (await cellOf(0, 21))[0] === 0);
ok('source becomes custom, listed in the game tab', await page.evaluate(() => window.__vt.S.source === 'custom' && [...document.querySelectorAll('#optField option')].some(o => o.value === 'custom')));
// code round trip
const code = await page.inputValue('#codeBox');
await page.click('#btnClear');
ok('an empty lot cannot be played', await page.evaluate(() => document.getElementById('btnPlay').disabled && document.querySelector('#checks li.fatal') !== null));
await page.evaluate(() => { document.querySelector('#tab-design details').open = true; });
await page.fill('#codeBox', code); await page.click('#btnLoadCode');
ok('field code loads back', await page.evaluate(() => !document.getElementById('btnPlay').disabled && window.__vt.S.F.stats.wood > 200), await page.textContent('#codeMsg'));
await page.fill('#codeBox', 'nonsense'); await page.click('#btnLoadCode'); ok('bad code gives a message', /VT2/.test(await page.textContent('#codeMsg')));
{
  const before = await page.evaluate(() => { const f = window.__vt.S.field; const c = f.t.findIndex((t, i) => t === 1 && f.l[i] >= 4); f.u[c] = 0; return { c, x: c % 22, z: (c / 22) | 0 }; });
  const tap = async () => { const b = await page.locator('#map').boundingBox(); await page.locator('#map').click({ position: { x: (before.x + 0.5) * b.width / 22, y: (before.z + 0.5) * b.height / 22 } }); };
  await page.click('#palette button[data-t="u1"]'); await tap();
  await page.click('#palette button[data-t="u2"]'); await tap();
  await page.click('#palette button[data-t="u4"]'); await tap();
  ok('catacomb and hatch tools dig under a deck', await page.evaluate(c => window.__vt.S.field.u[c] === 7 && window.__vt.S.F.fl[c].length === 2 && window.__vt.S.F.hatch[c] === 1, before.c));
  await page.click('#palette button[data-t="u1"]'); await tap();
  ok('clicking again fills it in', await page.evaluate(c => (window.__vt.S.field.u[c] & 1) === 0, before.c));
  ok('the palette offers the preacher trap and monkey bars', await page.evaluate(() => [...document.querySelectorAll('#palette button')].map(b => b.textContent).filter(t => /Preacher trap|Monkey bars/.test(t)).length === 2));
}
await page.click('#btnSave'); ok('save lists a slot', await page.evaluate(() => document.querySelectorAll('#slots div').length === 1));
await page.click('#btnRandom'); ok('random field is playable', await page.evaluate(() => !document.getElementById('btnPlay').disabled && window.__vt.S.F.stats.pockets === 0));
await page.evaluate(() => window.__vt.adv(0.3));
await page.screenshot({ path: 'test/out-d-random.png' });
// game tab + options
await page.click('#tabBtn-game'); await page.selectOption('#optField', 'ship'); await page.selectOption('#optStart', 'vampire'); await page.fill('#optPlayers', '12');
ok('options stick', await page.evaluate(() => { const o = window.__vt.S.opts; return o.startAs === 'vampire' && o.players === 12 && window.__vt.S.field.name === 'Shipwreck cove'; }));
await page.click('#btnPlay'); await page.evaluate(() => window.__vt.adv(4)); const hidePrompt = await page.textContent('#prompt'); await page.evaluate(() => window.__vt.adv(8)); ok('nothing starts until you say ready, with two minutes on the clock', await page.evaluate(() => window.__vt.S.g.phase === 'place') && /Press R/.test(hidePrompt) && /1:5\d/.test(hidePrompt), hidePrompt); await page.keyboard.press('KeyR'); await page.evaluate(() => window.__vt.adv(1.5)); const callPrompt = await page.evaluate(() => ({ phase: window.__vt.S.g.phase, held: window.__vt.S.g.weapons.filter(w => w.holder).length, banner: document.getElementById('banner') ? document.getElementById('banner').textContent : '', prompt: document.getElementById('prompt').textContent })); ok('the call is made first: nothing is live while it is being said', callPrompt.phase === 'place' && callPrompt.held === 0 && /Hands off/.test(callPrompt.prompt), JSON.stringify(callPrompt)); await page.evaluate(() => window.__vt.adv(4));
ok('game starts with 12 players, you as the vampire, 3 stakes 2 crosses', await page.evaluate(() => { const g = window.__vt.S.g; return g.N === 12 && g.agents[0].role === 'vampire' && g.weapons.length === 5 && g.phase === 'play'; }));
// walk with the keyboard
const p0 = await page.evaluate(() => [window.__vt.S.me.x, window.__vt.S.me.z]);
await page.keyboard.down('KeyW'); await page.evaluate(() => window.__vt.adv(0.4)); await page.keyboard.up('KeyW');
const p1 = await page.evaluate(() => [window.__vt.S.me.x, window.__vt.S.me.z]);
ok('W walks', Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 0.5, Math.hypot(p1[0] - p0[0], p1[1] - p0[1]).toFixed(2) + ' m');
{ // somewhere with room to walk north, whatever field and spawn this run drew
  await page.evaluate(() => { const v = window.__vt, me = v.S.me, F = v.S.g.F; let c = -1;
    for (let i = 66; i < F.t.length && c < 0; i++) if ([i, i - 22, i - 44].every(k => F.t[k] === 1 && F.l[k] === F.l[i])) c = i;
    Object.assign(me, { x: F.ox + (c % 22 + 0.5) * 1.5, z: F.oz + (((c / 22) | 0) + 0.5) * 1.5, y: F.l[c] * 0.5, grounded: true, onWood: true, layer: -1, post: 0, stun: 0, climb: null, cling: null, vy: 0, grace: 99 }); v.S.look.yaw = 0; });
  await page.evaluate(() => window.__vt.adv(0.1));
  await page.keyboard.press('KeyZ'); const q0 = await page.evaluate(() => [window.__vt.S.me.x, window.__vt.S.me.z]);
  await page.keyboard.down('KeyS'); await page.evaluate(() => window.__vt.adv(0.5)); await page.keyboard.up('KeyS');
  const q = await page.evaluate(() => ({ p: [window.__vt.S.me.x, window.__vt.S.me.z], chip: !document.getElementById('gait').hidden, sneak: window.__vt.S.me.sneak }));
  await page.keyboard.press('KeyZ'); await page.evaluate(() => window.__vt.adv(0.1));
  const d = Math.hypot(q.p[0] - q0[0], q.p[1] - q0[1]);
  ok('Z sneaks: slow, marked on screen, and off again with another press', d > 0.5 && d < 0.8 && q.chip && await page.evaluate(() => document.getElementById('gait').hidden), d.toFixed(2) + ' m in half a second'); }
await page.keyboard.press('KeyP'); ok('time out pauses', await page.evaluate(() => window.__vt.S.paused && !document.getElementById('pausedBox').hidden)); await page.keyboard.press('KeyP');
await page.keyboard.press('Digit1'); await page.keyboard.press('KeyC'); await page.keyboard.press('Space'); await page.keyboard.press('KeyF'); await page.evaluate(() => window.__vt.adv(3));
await page.screenshot({ path: 'test/out-d-vamp.png' });
// new: running, ducking, hatches, the breath meter, the catacomb tools
{
  const r = await page.evaluate(async () => {
    const v = window.__vt, g = v.S.g, me = v.S.me, F = g.F, out = {};
    for (const a of g.agents) if (a !== me) { a.stun = 9999; a.x = F.ox + 2; a.z = F.oz + 2; }
    const cx = x => F.ox + (x + 0.5) * 1.5, cz = z => F.oz + (z + 0.5) * 1.5;
    const hc = F.hatch.findIndex(h => h); out.hatchCell = [hc % 22, (hc / 22) | 0, F.l[hc]];
    Object.assign(me, { x: cx(hc % 22), z: cz((hc / 22) | 0), y: F.l[hc] * 0.5, grounded: true, onWood: true, layer: -1, post: 0, stun: 0, climb: null, cling: null, vy: 0 });
    return out;
  });
  await page.evaluate(() => window.__vt.adv(0.2));
  const pr1 = await page.textContent('#prompt');
  await page.keyboard.press('KeyX'); await page.evaluate(() => window.__vt.adv(1.2));
  const st = await page.evaluate(() => { const me = window.__vt.S.me; return { layer: me.layer, y: me.y, post: me.post, eye: window.__vt.world.camera.position.y, fog: window.__vt.world.scene.fog.density }; });
  ok('X on a hatch climbs down into the catacombs', /hatch/i.test(pr1) && st.layer >= 0 && st.post > 0, `${pr1} -> layer ${st.layer} y ${st.y.toFixed(2)} post ${st.post}`);
  ok('your eyes come down with you and the dark closes in', st.eye < 1.1 && st.fog > 0.1, `eye ${st.eye.toFixed(2)} fog ${st.fog.toFixed(3)}`);
  await page.screenshot({ path: 'test/out-d-crypt.png' });
  await page.keyboard.press('Space'); await page.evaluate(() => window.__vt.adv(1.2));
  ok('Space climbs back up', await page.evaluate(() => window.__vt.S.me.layer < 0 && window.__vt.S.me.post === 0));
  const q0 = await page.evaluate(() => { const v = window.__vt, me = v.S.me, F = v.S.g.F; me.x = F.ox + 4.5 * 1.5; me.z = F.oz + 5.5 * 1.5; me.y = 0.5; me.layer = -1; v.S.look.yaw = Math.PI / 2; return [me.x, me.z]; });
  await page.keyboard.down('ShiftLeft'); await page.keyboard.down('KeyW'); await page.evaluate(() => window.__vt.adv(0.5));
  const q1 = await page.evaluate(() => { const me = window.__vt.S.me; return { d: [me.x, me.z], stam: me.stam, shown: !document.getElementById('stam').hidden, w: document.getElementById('stamFill').style.width }; });
  await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
  ok('Shift runs and the breath meter shows', Math.hypot(q1.d[0] - q0[0], q1.d[1] - q0[1]) > 2.2 && q1.stam < 0.95 && q1.shown && /%/.test(q1.w), `${Math.hypot(q1.d[0] - q0[0], q1.d[1] - q0[1]).toFixed(2)} m in half a second, breath ${q1.w}`);
  // the half climb, from the keyboard
  {
    const spot = await page.evaluate(() => { const v = window.__vt, g = v.S.g, me = v.S.me, F = g.F, DX = [0, 1, 0, -1], DZ = [-1, 0, 1, 0];
      const at = (c, d) => { const x = c % 22 + DX[d], z = ((c / 22) | 0) + DZ[d]; return x < 0 || z < 0 || x > 21 || z > 21 ? -1 : z * 22 + x; };
      const fl = c => c >= 0 && (F.t[c] === 1 || F.t[c] === 6 || F.t[c] === 7), h = c => (c < 0 || !F.t[c] ? 0 : F.t[c] === 1 ? F.l[c] * 0.5 : 99);
      let found = null;
      for (let i = 0; i < F.t.length && !found; i++) for (let d = 0; d < 4 && !found; d++) {
        const w = at(i, d), r = (d + 1) & 3, w2 = at(w, r), i2 = at(i, r);
        if (!fl(w) || h(i) > 50 || i2 < 0 || h(i2) !== h(i) || !fl(w2) || Math.abs(F.l[w2] - F.l[w]) > 1) continue;
        const rise = F.l[w] * 0.5 - h(i);
        if (rise >= 1.5 && rise <= 1.8) found = { i, d, lip: F.l[w] * 0.5, here: h(i) };
      }
      if (!found) { v.S.fieldName = v.S.field && v.S.field.name; return null; }
      const c = found.i;
      Object.assign(me, { x: F.ox + (c % 22 + 0.5) * 1.5 + DX[found.d] * 0.3, z: F.oz + (((c / 22) | 0) + 0.5) * 1.5 + DZ[found.d] * 0.3, y: found.here, grounded: true, onWood: found.here > 0, grace: 99, layer: -1, post: 0, stun: 0, climb: null, cling: null, vy: 0, stam: 1 });
      v.S.look.yaw = [Math.PI, Math.PI / 2, 0, -Math.PI / 2][found.d]; v.S.look.pitch = 0; return found; });
    if (spot === null) ok('found a wall to hang from in this field', false, await page.evaluate(() => window.__vt.S.fieldName));
    else {
      await page.evaluate(() => window.__vt.adv(0.2)); await page.keyboard.press('Space'); await page.evaluate(() => window.__vt.adv(0.9));
      const h1 = await page.evaluate(() => { const me = window.__vt.S.me; return { cling: !!me.cling, y: me.y, x: me.x, z: me.z, eye: window.__vt.world.camera.position.y, prompt: document.getElementById('prompt').textContent }; });
      ok('Space at a high ledge: you hang from it, eyes at the lip', h1.cling && Math.abs(h1.y - Math.max(spot.lip - 1.55, spot.here + 0.15)) < 0.02 && /Hanging on/.test(h1.prompt) && Math.abs(h1.eye - Math.min(1.62, spot.lip + 0.1 - h1.y)) < 0.05, `${h1.prompt}  eye ${h1.eye.toFixed(2)}`);
      await page.keyboard.down('KeyD'); await page.evaluate(() => window.__vt.adv(0.8)); await page.keyboard.up('KeyD');
      const h2 = await page.evaluate(() => { const me = window.__vt.S.me; return { cling: !!me.cling, x: me.x, z: me.z, y: me.y }; });
      ok('D edges you along the wall', h2.cling && Math.abs(Math.hypot(h2.x - h1.x, h2.z - h1.z) - 1.0) < 0.15, `${Math.hypot(h2.x - h1.x, h2.z - h1.z).toFixed(2)} m`);
      await page.screenshot({ path: 'test/out-d-hang.png' });
      await page.keyboard.down('KeyW'); await page.evaluate(() => window.__vt.adv(1.8)); await page.keyboard.up('KeyW'); await page.evaluate(() => window.__vt.adv(0.8));
      const h3 = await page.evaluate(() => { const me = window.__vt.S.me, F = window.__vt.S.g.F; return { cling: me.cling && { ...me.cling }, onWood: me.onWood, y: me.y, cx: (me.x - F.ox) / 1.5, cz: (me.z - F.oz) / 1.5, climb: !!me.climb, stun: me.stun }; });
      ok('W pulls you up and over', !h3.cling && h3.onWood && h3.y > 1.4, JSON.stringify(h3) + ' ' + JSON.stringify(spot));
    }
  }
  // off the wood: count, then the marker
  await page.evaluate(() => { const v = window.__vt, me = v.S.me, F = v.S.g.F; me.x = F.ox - 1; me.z = F.oz + 8; me.y = 0; me.grounded = true; me.onWood = false; me.grace = 0; me.layer = -1; me.groundFree = 0; me.toWood = null; me.stun = 0; me.cling = null; me.climb = null; });
  await page.evaluate(() => window.__vt.adv(1)); const stunned = await page.evaluate(() => window.__vt.S.me.stun > 0 && window.__vt.world.woodMark.visible);
  await page.evaluate(() => window.__vt.adv(9.6));
  ok('after the count the nearest wood is marked', stunned && await page.evaluate(() => window.__vt.S.me.stun <= 0 && window.__vt.world.woodMark.visible) && /nearest wood/.test(await page.textContent('#prompt')), await page.textContent('#prompt') + ' ' + JSON.stringify(await page.evaluate(() => { const me = window.__vt.S.me; return { stunned0: null, stun: me.stun, mark: window.__vt.world.woodMark.visible, onWood: me.onWood, y: me.y, grounded: me.grounded, grace: me.grace, phase: window.__vt.S.g.phase, role: me.role, ghost: me.ghost }; })) + ' first:' + stunned);
  await page.screenshot({ path: 'test/out-d-towood.png' });
}
await page.click('#btnLeave'); ok('leave returns to the preview', await page.evaluate(() => window.__vt.S.mode === 'preview' && !document.getElementById('stageBar').hidden && window.__vt.S.g === null));
await page.click('#tabBtn-rules'); await page.screenshot({ path: 'test/out-d-rules.png', fullPage: true });
// reload keeps the working field and options
await page.reload(); await page.waitForFunction(() => window.__vt && window.__vt.world);
ok('reload keeps options and field', await page.evaluate(() => window.__vt.S.opts.players === 12 && window.__vt.S.field.name === 'Shipwreck cove' && window.__vt.S.slots.length === 1));
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no console errors');
await browser.close(); srv.close();
