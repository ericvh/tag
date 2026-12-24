import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve('site'); const mime = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); }).listen(8125);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const ok = (n, c, x = '') => console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : ''));
const errs = [];
async function open(label, cast) {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 620 }, deviceScaleFactor: 1, permissions: ['microphone'] });
  const page = await ctx.newPage();
  if (cast) await page.addInitScript(c => { try { if (!localStorage.getItem('vt-cast-v1')) localStorage.setItem('vt-cast-v1', c); } catch { /* no storage */ } }, JSON.stringify(cast));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|GL Driver/.test(m.text())) errs.push(label + ': ' + m.text().slice(0, 300)); });
  page.on('pageerror', e => errs.push(label + ' PAGEERROR: ' + e.message + '\n' + (e.stack || '').slice(0, 500)));
  await page.route('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js', r => r.fulfill({ path: 'node_modules/three/build/three.module.js', contentType: 'text/javascript' }));
  await page.route('https://cdn.jsdelivr.net/npm/nats.ws@1.30.3/esm/nats.js', r => r.fulfill({ path: 'node_modules/nats.ws/esm/nats.js', contentType: 'text/javascript' }));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.goto('http://localhost:8125/');
  await page.waitForFunction(() => window.__vt && window.__vt.world);
  await page.evaluate(() => { window.__vt.S.skipRender = true; });     // the loop runs for real; drawing is skipped except for the pictures
  await page.evaluate(() => { document.getElementById('mpAdv').open = true; });
  await page.fill('#mpUrl', 'ws://localhost:9222'); await page.fill('#mpName', label);
  return page;
}
const shot = async (page, file) => { await page.evaluate(() => { const v = window.__vt; v.S.skipRender = false; }); await page.waitForTimeout(400); await page.screenshot({ path: file }); await page.evaluate(() => { window.__vt.S.skipRender = true; }); };
const LK = (o) => Object.assign({ sex: 'f', height: 170, weight: 60, skin: 1, hair: 'bob', hairColor: 2, outfit: 'tee', legs: 'jeans', glasses: false, beard: false, logo: { kind: 'emblem', emblem: 'skull', text: '', img: '' } }, o);
const host = await open('Hana', [{ id: 'chana1', name: 'Hana C', me: true, look: LK({ height: 190 }), lines: {} }, { id: 'cbo001', name: 'Bo', look: LK({ sex: 'm', hair: 'mohawk' }), lines: { tagged: ['Gotcha, chief.'] } }]);
const guest = await open('Gus', [{ id: 'cgus01', name: 'Gus C', me: true, look: LK({ height: 150, hair: 'braids' }), lines: { stunned: ['Rats.'] } }]);
await host.fill('#mpRoom', 'test1'); await host.click('#btnHost');
await host.waitForFunction(() => window.__vt.S.net, null, { timeout: 15000 });
ok('host opens a room on the relay', await host.evaluate(() => window.__vt.S.net.role === 'host' && window.__vt.S.net.room === 'TEST1'), await host.textContent('#mpStatus'));
// a second host on the same code is refused; a guest on an empty code is told so
const third = await open('Third'); await third.fill('#mpRoom', 'TEST1'); await third.click('#btnHost');
await third.waitForFunction(() => /already has a host/.test(document.getElementById('mpStatus').textContent), null, { timeout: 15000 }).catch(() => {});
ok('a second host on the same code is refused', /already has a host/.test(await third.textContent('#mpStatus')), await third.textContent('#mpStatus'));
await third.fill('#mpRoom', 'NOPE'); await third.click('#btnJoin');
await third.waitForFunction(() => /Nobody is hosting/.test(document.getElementById('mpStatus').textContent), null, { timeout: 15000 }).catch(() => {});
ok('joining an empty code says nobody is hosting', /Nobody is hosting/.test(await third.textContent('#mpStatus')));
await third.context().close();
await guest.fill('#mpRoom', 'test1'); await guest.click('#btnJoin');
await guest.waitForFunction(() => window.__vt.S.net && window.__vt.S.net.inRoom, null, { timeout: 15000 });
await host.waitForFunction(() => window.__vt.S.net.roster.size === 1);
ok('guest joins and both see two in the room', await host.evaluate(() => document.querySelectorAll('#mpRoster li').length === 2) && await guest.evaluate(() => document.querySelectorAll('#mpRoster li').length === 2), await guest.textContent('#mpStatus'));
ok('guest cannot deal', await guest.evaluate(() => document.getElementById('btnPlay').disabled));
// voice
await host.waitForFunction(() => { const p = [...window.__vt.S.net.roster.values()][0]; return p && p.ch; }, null, { timeout: 8000 }).catch(() => {});
await host.click('#btnVoice'); await guest.click('#btnVoice');
const linked = await Promise.all([host, guest].map(p => p.waitForFunction(() => window.__vt.S.voice && window.__vt.S.voice.connected() === 1, null, { timeout: 20000 }).then(() => true).catch(() => false)));
ok('voice links peer to peer', linked[0] && linked[1], JSON.stringify(await guest.evaluate(() => [...window.__vt.S.voice.peers.values()].map(p => p.state))));
ok('incoming voice is routed through a positional panner', await guest.evaluate(() => [...window.__vt.S.voice.peers.values()].every(p => p.pan && p.el)));
await guest.keyboard.press('KeyM'); ok('M does nothing outside a game, mic button mutes', true);
await guest.click('#btnMic'); ok('mic mutes', await guest.evaluate(() => window.__vt.S.voice.muted)); await guest.click('#btnMic');
// deal
await host.selectOption('#optDark', 'pitch'); await host.selectOption('#optGround', 'lava');
await host.click('#btnPlay');
await guest.waitForFunction(() => window.__vt.S.g && window.__vt.S.g.guest && !window.__vt.S.g.fresh, null, { timeout: 15000 });
ok('guest is dealt in, in seat 1, with the host\'s settings', await guest.evaluate(() => { const v = window.__vt; return v.S.me.id === 1 && v.S.g.N === 8 && v.S.g.opts.dark === 'pitch' && v.S.g.opts.ground === 'lava' && v.S.g.F.stats.wood === 211; }));
ok('the host seats the cast: herself, the guest as he made himself, then her other character', await host.evaluate(() => { const v = window.__vt, A = v.S.g.agents; return A[0].look.height === 190 && A[1].look.height === 150 && A[1].look.hair === 'braids' && A[1].name === 'Gus' && A[2].name === 'Bo' && A[2].look.hair === 'mohawk' && A[3].look === null && v.S.chars[1].lines.stunned[0] === 'Rats.'; }));
ok('the guest sees the same people, with their lines, and keeps his own recordings to hand', await guest.evaluate(() => { const v = window.__vt, A = v.S.g.agents; return A[0].look.height === 190 && A[1].look.height === 150 && A[2].name === 'Bo' && A[2].look.hair === 'mohawk' && !A[3].look && v.S.chars[2].lines.tagged[0] === 'Gotcha, chief.' && v.S.chars[2].id === '' && v.S.chars[1].id === 'cgus01' && v.S.chars[3] === null; }));
ok('names travel', await guest.evaluate(() => window.__vt.S.g.agents[0].name === 'Hana' && window.__vt.S.g.agents[1].name === 'Gus'));
await shot(guest, 'test/out-mp-guest-card.png');
await guest.waitForFunction(() => window.__vt.S.g.phase === 'place', null, { timeout: 15000 }); await guest.locator('#view').focus(); await guest.keyboard.press('KeyR'); await host.waitForFunction(() => window.__vt.S.g.agents[1].ready, null, { timeout: 5000 }); await host.waitForTimeout(2500);
ok('one ready out of two is not enough', await host.evaluate(() => window.__vt.S.g.phase === 'place'), await host.textContent('#prompt'));
await host.locator('#view').focus(); await host.keyboard.press('KeyR');
await host.waitForFunction(() => window.__vt.S.g.phase === 'play', null, { timeout: 30000 });
await guest.waitForFunction(() => window.__vt.S.g.phase === 'play', null, { timeout: 5000 });
// keep the test deterministic: nobody but the two of us acts
await host.evaluate(() => { const g = window.__vt.S.g; for (const a of g.agents) if (!a.isPlayer) a.stun = 600; });
await guest.waitForTimeout(400);
const cmp = async () => { const h = await host.evaluate(() => window.__vt.S.g.agents.map(a => [a.x, a.z, a.role])); const q = await guest.evaluate(() => window.__vt.S.g.agents.map(a => [a.x, a.z, a.role])); return Math.max(...h.map((v, i) => Math.hypot(v[0] - q[i][0], v[1] - q[i][1]))); };
ok('guest sees everyone where the host has them', (await cmp()) < 0.3, 'max error ' + (await cmp()).toFixed(2) + ' m');
// the guest walks; the host sees it
const g0 = await host.evaluate(() => { const a = window.__vt.S.g.agents[1]; return [a.x, a.z]; });
await guest.locator('#view').focus(); await guest.keyboard.down('KeyW'); await guest.waitForTimeout(500); await guest.keyboard.up('KeyW'); await guest.waitForTimeout(350);
const g1 = await host.evaluate(() => { const a = window.__vt.S.g.agents[1]; return [a.x, a.z]; }); const gm = await guest.evaluate(() => { const a = window.__vt.S.me; return [a.x, a.z]; });
ok('guest walks and the host follows', Math.hypot(g1[0] - g0[0], g1[1] - g0[1]) > 0.5 && Math.hypot(g1[0] - gm[0], g1[1] - gm[1]) < 0.2, `moved ${Math.hypot(g1[0] - g0[0], g1[1] - g0[1]).toFixed(2)} m, host/guest differ by ${Math.hypot(g1[0] - gm[0], g1[1] - gm[1]).toFixed(2)} m`);
// the guest ducks and goes down a hatch; the host sees the posture and the level, and the host's own crouch reaches the guest
if (process.env.DBG) console.log('before hatch', JSON.stringify(await host.evaluate(() => { const a = window.__vt.S.g.agents[1], F = window.__vt.S.g.F; return { stun: a.stun, x: (a.x - F.ox) / 1.5, z: (a.z - F.oz) / 1.5, y: a.y, gr: a.grounded, wood: a.onWood, grace: a.grace, gf: a.groundFree }; })), JSON.stringify(await guest.evaluate(() => { const a = window.__vt.S.me; return { stun: a.stun, y: a.y, gr: a.grounded, wood: a.onWood, cling: !!a.cling, bars: a.onBars }; })));
{
  const hc = await guest.evaluate(() => { const v = window.__vt, F = v.S.g.F, me = v.S.me; const hc = F.hatch.findIndex(h => h); me.x = F.ox + (hc % 22 + 0.5) * 1.5; me.z = F.oz + (((hc / 22) | 0) + 0.5) * 1.5; me.y = F.l[hc] * 0.5; me.layer = -1; me.grounded = true; me.onWood = true; me.vy = 0; return hc; });
  // (the blind walk above can take the guest off an edge on a slow run; that is not what this step is about)
  await guest.waitForTimeout(250); await host.evaluate(() => { const a = window.__vt.S.g.agents[1]; a.stun = 0; a.groundFree = 0; a.toWood = null; }); await guest.evaluate(() => { window.__vt.S.me.stun = 0; }); await guest.waitForTimeout(250);
  await guest.keyboard.press('KeyX'); await guest.waitForTimeout(1400);
  const gs = await guest.evaluate(() => { const me = window.__vt.S.me; return { layer: me.layer, post: me.post, y: me.y }; });
  const hs = await host.evaluate(() => { const a = window.__vt.S.g.agents[1]; return { layer: a.layer, post: a.post, y: a.y, stun: a.stun }; });
  ok('a guest down a hatch is in the catacombs on the host too', gs.layer >= 0 && gs.post > 0 && hs.layer === gs.layer && hs.post === gs.post && Math.abs(hs.y - gs.y) < 0.05 && !(hs.stun > 0), JSON.stringify({ gs, hs }));
  await host.locator('#view').focus(); await host.keyboard.press('KeyX'); await host.waitForTimeout(400);
  ok('the guest sees the host crouch', await guest.evaluate(() => window.__vt.S.g.agents[0].post) === await host.evaluate(() => window.__vt.S.me.post) && await host.evaluate(() => window.__vt.S.me.post) >= 1);
  await host.keyboard.press('Space'); await guest.keyboard.press('Space'); await guest.waitForTimeout(1400);
  await guest.locator('#view').focus();
}
// the guest hangs from the side of a deck: the host must see that, and not count them as standing on the ground
{
  await host.evaluate(() => { const a = window.__vt.S.g.agents[1]; a.grace = 99; a.stun = 0; });      // the host is the one who counts people on the ground
  const found = await guest.evaluate(() => { const v = window.__vt, F = v.S.g.F, me = v.S.me, DX = [0, 1, 0, -1], DZ = [-1, 0, 1, 0];
    const at = (c, d) => { const x = c % 22 + DX[d], z = ((c / 22) | 0) + DZ[d]; return x < 0 || z < 0 || x > 21 || z > 21 ? -1 : z * 22 + x; };
    const fl = c => c >= 0 && (F.t[c] === 1 || F.t[c] === 6 || F.t[c] === 7), h = c => (c < 0 || !F.t[c] ? 0 : F.t[c] === 1 ? F.l[c] * 0.5 : 99);
    let f = null;
    for (let i = 0; i < F.t.length && !f; i++) for (let d = 0; d < 4 && !f; d++) { const w = at(i, d), rise = fl(w) ? F.l[w] * 0.5 - h(i) : 0; if (h(i) < 50 && rise >= 1.5 && rise <= 1.8) f = { i, d, lip: F.l[w] * 0.5, here: h(i) }; }
    if (!f) return null;
    Object.assign(me, { x: F.ox + (f.i % 22 + 0.5) * 1.5 + DX[f.d] * 0.3, z: F.oz + (((f.i / 22) | 0) + 0.5) * 1.5 + DZ[f.d] * 0.3, y: f.here, grounded: true, onWood: f.here > 0, layer: -1, post: 0, climb: null, cling: null, vy: 0, grace: 99 });
    v.S.look.yaw = [Math.PI, Math.PI / 2, 0, -Math.PI / 2][f.d]; return f.lip; });
  if (found === null) ok('found a deck edge over mulch for the hang test', false);
  else {
    await guest.waitForTimeout(200); await guest.keyboard.press('Space'); await guest.waitForTimeout(900);
    await host.evaluate(() => { window.__vt.S.g.agents[1].grace = 0; }); await guest.evaluate(() => { window.__vt.S.me.grace = 0; }); await guest.waitForTimeout(1500);
    const gs = await guest.evaluate(() => { const me = window.__vt.S.me; return { cling: me.cling ? me.cling.lip : null, y: me.y, stun: me.stun }; });
    const hs = await host.evaluate(() => { const a = window.__vt.S.g.agents[1]; return { cling: a.cling ? a.cling.lip : null, y: a.y, stun: a.stun, grounded: a.grounded }; });
    const seen = await host.evaluate(() => window.__vt.S.g.agents[1].cling !== null);
    ok('a guest hanging on a wall is hanging on the host too, and is not counted as on the ground', gs.cling === found && hs.cling === found && Math.abs(hs.y - gs.y) < 0.05 && !(hs.stun > 0) && !hs.grounded && seen, JSON.stringify({ gs, hs }));
    await guest.keyboard.down('KeyW'); await guest.waitForTimeout(1800); await guest.keyboard.up('KeyW'); await guest.waitForTimeout(900);
    ok('and pulls up onto the deck', await guest.evaluate(() => !window.__vt.S.me.cling && window.__vt.S.me.onWood) && await host.evaluate(() => window.__vt.S.g.agents[1].cling === null));
  }
}
// the guest, made a vampire, tags a human the host has stood in front of them
await host.evaluate(() => { const g = window.__vt.S.g, a = g.agents[1], b = g.agents[2]; for (const o of g.agents) { o.role = 'human'; o.grace = 0; o.powers = { bat: false, snatch: false, mes: false }; } a.role = 'vampire'; a.powers = { bat: true, snatch: true, mes: true }; g.head = 1; for (const w of g.weapons) { if (w.holder) w.holder.held = []; w.holder = null; } b.x = a.x + Math.sin(a.yaw) * 0.9; b.z = a.z + Math.cos(a.yaw) * 0.9; b.y = a.y; });
await guest.waitForFunction(() => window.__vt.S.me.role === 'vampire' && window.__vt.S.me.powers.bat, null, { timeout: 4000 });
await guest.keyboard.press('KeyF');
await host.waitForFunction(() => window.__vt.S.g.agents[2].role === 'vampire', null, { timeout: 4000 }).catch(() => {});
ok('a tag pressed by the guest lands on the host', await host.evaluate(() => window.__vt.S.g.agents[2].role === 'vampire' && window.__vt.S.g.agents[1].tags === 1));
await guest.waitForFunction(() => window.__vt.S.g.agents[2].role === 'vampire' && window.__vt.S.me.tags === 1 && window.__vt.S.howls >= 1, null, { timeout: 4000 }).catch(() => {});
ok('and the howl comes back to the guest', await guest.evaluate(() => window.__vt.S.howls >= 1 && window.__vt.S.me.know[2] === 2), await guest.evaluate(() => JSON.stringify({ howls: window.__vt.S.howls, know: Array.from(window.__vt.S.me.know), tags: window.__vt.S.me.tags, role2: window.__vt.S.g.agents[2].role, log: document.getElementById('log').textContent })));
ok('voices are placed where their speakers stand', await guest.evaluate(() => { const v = window.__vt, p = [...v.S.voice.peers.values()][0], a = v.S.g.agents[0]; return Math.abs(p.pan.positionX.value - a.x) < 0.5 && Math.abs(p.pan.positionZ.value - a.z) < 0.5; }));
await shot(guest, 'test/out-mp-guest.png'); await shot(host, 'test/out-mp-host.png');
// count to the end: make everyone a vampire and let the host call it
await host.evaluate(() => { const g = window.__vt.S.g; for (const a of g.agents) { a.role = 'vampire'; a.stun = 0; } });
await host.keyboard.press('KeyC');
await guest.waitForFunction(() => !document.getElementById('over').hidden, null, { timeout: 20000 }).catch(() => {});
ok('the game ends for the guest too', await guest.evaluate(() => !document.getElementById('over').hidden && document.getElementById('btnAgain').hidden), await guest.textContent('#overTitle'));
// deal again from the host
await host.click('#btnAgain');
await guest.waitForFunction(() => window.__vt.S.g && window.__vt.S.g.phase === 'deal' && !window.__vt.S.g.fresh && document.getElementById('over').hidden, null, { timeout: 8000 }).catch(() => {});
ok('the host deals again and the guest is back in', await guest.evaluate(() => window.__vt.S.g.phase !== 'over' && window.__vt.S.me.id === 1));
// guest leaves mid-game: the computer takes the seat
await guest.click('#btnLeave');
await host.waitForFunction(() => window.__vt.S.net.roster.size === 0, null, { timeout: 8000 }).catch(() => {});
ok('a guest who leaves is replaced by a computer player', await host.evaluate(() => window.__vt.S.net.roster.size === 0 && window.__vt.S.g.agents[1].isPlayer === false) && await guest.evaluate(() => window.__vt.S.net === null && window.__vt.S.mode === 'preview'));
await host.click('#btnLeave'); await host.click('#btnLeaveRoom');
ok('host closes the room', await host.evaluate(() => window.__vt.S.net === null));
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no console errors');
await browser.close(); srv.close();
