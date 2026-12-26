// Plays by touch alone, with real touch input: does the stick move you and does every button do its job?
// Needs Playwright where require() can find it. The last part repeats what iPhones do that Chromium does not.
import { createRequire } from 'node:module'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = path.resolve('site'), mime = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); r.end(d); } }); });
await new Promise(r => srv.listen(0, r));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let pass = 0, fail = 0; const ok = (n, c, x = '') => { if (c) pass++; else fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + JSON.stringify(x) : '')); };
const page = await (await browser.newContext({ ...devices['iPhone 14'], deviceScaleFactor: 1 })).newPage(); page.on('pageerror', e => ok('no page error', false, e.message));
await page.route('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js', r => r.fulfill({ path: 'node_modules/three/build/three.module.js', contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } }));
await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
await page.addInitScript(() => localStorage.setItem('vt.opts', JSON.stringify({ figures: 'simple', startAs: 'human', speech: false })));
await page.goto(`http://localhost:${srv.address().port}/`); await page.waitForFunction(() => window.__vt && window.__vt.cast);
// time is stepped by hand; what the player's input came to is read back from the game
await page.evaluate(() => { const v = window.__vt; v.world.renderer.setAnimationLoop(null); v.T = 1000; v.S.skipRender = true; v.adv = secs => { for (let i = 0; i < Math.round(secs * 30); i++) { v.T += 33.34; v.frame(v.T); } };
  v.alone = () => { for (const a of v.S.g.agents) if (a !== v.S.me) { a.stun = 99; a.x = 40; a.z = 40; } }; });
const adv = s => page.evaluate(s => window.__vt.adv(s), s), get = f => page.evaluate(f);
const cdp = await page.context().newCDPSession(page), touch = (type, pts = []) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([id, x, y]) => ({ id, x, y })) });
const mid = async l => { const b = await l.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; }, btn = n => page.locator('#tbtns button', { hasText: new RegExp(`^${n}$`) });
const press = async (n, f) => { const [x, y] = await mid(btn(n)); await touch('touchStart', [[0, x, y]]); await adv(0.1); const v = f && await get(f); await touch('touchEnd'); return v; };
const where = () => get(() => [window.__vt.S.me.x, window.__vt.S.me.z]), dist = (a, b) => +Math.hypot(a[0] - b[0], a[1] - b[1]).toFixed(2);

await page.locator('#btnPlay').tap(); ok('the stick and buttons are up as soon as the game is', await get(() => !document.getElementById('touch').hidden && document.querySelectorAll('#tbtns button').length === 4));
await adv(4);
const [sx, sy] = await mid(page.locator('#stick'));
let a = await where(); await touch('touchStart', [[0, sx, sy]]); await touch('touchMove', [[0, sx, sy - 48]]); await adv(0.4); let b = await where(); ok('stick: pushed, you walk', dist(a, b) > 0.5, dist(a, b));
let y0 = await get(() => window.__vt.S.look.yaw); await touch('touchStart', [[0, sx, sy - 48], [1, 300, 300]]); await touch('touchMove', [[0, sx, sy - 48], [1, 220, 300]]); const turned = await page.waitForFunction(y => window.__vt.S.look.yaw !== y, y0, { timeout: 3000 }).then(() => true, () => false); ok('the other thumb looks round meanwhile', turned && await get(() => window.__vt.S.stick.id !== null));
await touch('touchEnd'); await adv(0.1); a = await where(); await adv(0.5); ok('stick: let go, you stop', dist(a, await where()) < 0.05);

await press('Duck'); await adv(0.3); ok('Duck', await get(() => window.__vt.S.me.post) === 1); await press('Jump'); await adv(0.3); ok('Jump gets you up again', await get(() => window.__vt.S.me.post) === 0);
ok('Run, while held', await press('Run', () => window.__vt.S.hold.run) && !await get(() => window.__vt.S.hold.run));
await press('Sneak'); ok('Sneak', await get(() => window.__vt.S.sneak)); await press('Walk'); ok('Walk', !await get(() => window.__vt.S.sneak));
await press('Ready'); ok('Ready', await get(() => window.__vt.S.me.ready) && !await btn('Ready').count());
await get(() => { const v = window.__vt; for (let i = 0; i < 40 && v.S.g.phase !== 'play'; i++) v.adv(1); });

// each button of the game proper, by what the rules engine is handed on the next step
const seen = async (n, k) => { await get(() => { const v = window.__vt; v.alone(); v.S.pending = {}; }); const [x, y] = await mid(btn(n)); await touch('touchStart', [[0, x, y]]); const r = await page.evaluate(k => !!window.__vt.S.pending[k], k); await adv(0.1); await touch('touchEnd'); return r; };
const role = (r, kind) => page.evaluate(([r, kind]) => { const v = window.__vt, g = v.S.g, me = v.S.me; v.alone(); me.role = r; me.grace = me.stun = 0; me.held = []; me.powers = { bat: true, snatch: true, mes: true }; if (kind) { const c = g.weapons.find(w => w.kind === kind); if (c.holder) c.holder.held = []; c.holder = me; c.fly = null; me.held = [c]; } g.events.push({ type: 'live' }); v.S.g.phase = 'play'; v.adv(0.04); }, [r, kind]);
await role('human'); for (const [n, k] of [['Grab', 'grab'], ['Stab', 'use'], ['Count', 'count'], ['Jump', 'jump']]) ok('human: ' + n, await seen(n, k));
ok('human: Shield, while held', await press('Shield', () => window.__vt.S.me.shield) && !await get(() => window.__vt.S.hold.shield));
await role('human', 'cross'); for (const [n, k] of [['Invoke', 'invoke'], ['Wave', 'use'], ['Drop', 'grab']]) { await role('human', 'cross'); ok('cross in hand: ' + n, await seen(n, k)); }
for (const [n, k] of [['Bat', 'bat'], ['Snatch', 'snatch'], ['Mesmerize', 'mes'], ['Tag', 'use'], ['Count', 'count']]) { await role('vampire'); ok('vampire: ' + n, await seen(n, k)); }

// the buttons change while one is held: it must neither be lost nor stick
await role('human'); { const [x, y] = await mid(btn('Run')); await touch('touchStart', [[0, x, y]]); await role('vampire'); ok('Run stays held when the other buttons change', await get(() => window.__vt.S.hold.run)); await touch('touchEnd'); ok('and lets go afterwards', !await get(() => window.__vt.S.hold.run)); }
await role('human'); { const [x, y] = await mid(btn('Shield')); await touch('touchStart', [[0, x, y]]); await role('vampire'); ok('a held button that is taken away is let go of', !await get(() => window.__vt.S.hold.shield)); await touch('touchEnd'); }

// what an iPhone does
const fire = (type, id, x, y, primary = true) => page.evaluate(([type, id, x, y, primary]) => { document.getElementById('view').dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: primary, clientX: x, clientY: y, bubbles: true, cancelable: true })); return window.__vt.S.stick.y; }, [type, id, x, y, primary]);
await fire('pointerdown', 50, sx, sy); await fire('pointermove', 50, sx, sy - 48);                                          // and its pointerup never comes
await fire('pointerdown', 51, sx, sy); ok('a finger whose lift was never reported does not jam the stick', await fire('pointermove', 51, sx, sy + 48) === 1); await fire('pointerup', 51, sx, sy);
const refused = sel => page.evaluate(sel => !document.querySelector(sel).dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true })), sel);
ok('a touch on the picture or a game button is refused to the browser, so a held thumb is not a long press', await refused('#view') && await refused('#tbtns button'));
ok('a touch on Time out or Leave is not, so it still clicks', !await refused('#btnPause') && !await refused('#btnLeave'));
await page.locator('#btnPause').tap(); ok('Time out', await get(() => window.__vt.S.paused)); await page.locator('#btnResume').tap(); ok('Carry on', !await get(() => window.__vt.S.paused));
await page.locator('#btnLeave').tap(); ok('Leave', await get(() => !window.__vt.S.g));
console.log(`\n${pass} passed, ${fail} failed`); await browser.close(); srv.close(); process.exit(fail ? 1 : 0);
