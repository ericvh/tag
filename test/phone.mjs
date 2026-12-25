
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve('site'); const mime = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); }).listen(8141);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
let pass = 0, fail = 0; const ok = (n, c, x = '') => { if (c) pass++; else fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
// which of the words on screen overlap a button or the stick, and which buttons cannot be tapped
const audit = () => { const R = e => e.getBoundingClientRect(), vis = e => e && !e.hidden && e.offsetParent !== null && R(e).width > 0 && getComputedStyle(e).opacity !== '0';
  const btns = [...document.querySelectorAll('#tbtns button, #hud .hud-btns button'), document.getElementById('stick')].filter(vis);
  const words = ['log', 'prompt', 'stam', 'gait', 'stunBox', 'banner', 'hudStatus'].map(id => document.getElementById(id)).filter(vis); const cardBox = document.querySelector('#card > div'); if (vis(document.getElementById('card'))) words.push(cardBox);
  const hit = []; for (const w of words) for (const b of btns) { const a = R(w), c = R(b); if (a.left < c.right - 1 && a.right > c.left + 1 && a.top < c.bottom - 1 && a.bottom > c.top + 1) hit.push((w.id || 'card') + ' over ' + (b.textContent.trim() || 'stick')); }
  const dead = btns.filter(b => b.id !== 'stick').filter(b => { const r = R(b), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !(t === b || b.contains(t)); }).map(b => b.textContent.trim());
  const off = btns.concat(words).filter(e => { const r = R(e); return r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1; }).map(e => e.id || e.textContent.trim().slice(0, 12) || 'card');
  for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) { const a = R(words[i]), c = R(words[j]); if (a.left < c.right - 1 && a.right > c.left + 1 && a.top < c.bottom - 1 && a.bottom > c.top + 1) hit.push((words[i].id || 'card') + ' over ' + (words[j].id || 'card')); }
  return { hit: [...new Set(hit)], dead, off }; };
for (const [name, w, h] of [['iphone-portrait', 390, 844], ['iphone-landscape', 844, 390], ['small-portrait', 375, 667], ['small-landscape', 667, 375], ['landscape-with-bars', 844, 340]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
  const page = await ctx.newPage(); page.on('pageerror', e => { fail++; console.log('PAGEERROR', e.message); });
  await page.route('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js', r => r.fulfill({ path: 'node_modules/three/build/three.module.js', contentType: 'text/javascript' }));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.goto('http://localhost:8141/'); await page.waitForFunction(() => window.__vt && window.__vt.cast);
  await page.evaluate(() => { const v = window.__vt; v.world.renderer.setAnimationLoop(null); v.T = 1000; v.adv = (secs) => { const n = Math.round(secs * 30); for (let i = 0; i < n; i++) { v.T += 33.34; v.S.skipRender = i < n - 1; v.frame(v.T); } v.S.skipRender = false; }; });
  await page.selectOption('#optStart', 'human'); await page.locator('#btnPlay').tap(); await page.evaluate(() => window.__vt.adv(0.4));
  let a = await page.evaluate(audit);
  ok(`${name}: with the card up, every button can be tapped and nothing sits on one`, !a.hit.length && !a.dead.length && !a.off.length, JSON.stringify(a));
  await page.screenshot({ path: `test/out-ph-${name}-card.png` });
  await page.locator('#card > div').tap(); ok(`${name}: tapping the card puts it away`, await page.evaluate(() => document.getElementById('card').hidden));
  // into play, with everything showing at once: cross in hand, sneaking, out of breath, rooted on the ground, a full log, a long prompt and a banner
  await page.evaluate(() => { const v = window.__vt, g = v.S.g, me = v.S.me; for (let i = 0; i < 40 && g.phase !== 'play'; i++) { for (const a of g.agents) a.ready = true; v.adv(1); } });
  await page.evaluate(() => { const v = window.__vt, g = v.S.g, me = v.S.me; const c = g.weapons.find(w => w.kind === 'cross'); if (c.holder) c.holder.held = []; c.holder = me; c.fly = null; me.held = [c]; me.role = 'human'; v.S.sneak = true; me.stam = 0.3; me.stun = 8; me.grace = 0; for (const o of g.agents) if (o !== me) { o.stun = 30; }
    g.events.push({ type: 'pickup', a: me.id, kind: 'cross' }); v.adv(0.2); v.S.sneak = true; me.stun = 8; v.S.logLines.length = 0; for (const t of ['#11 Earthquake touched the ground over by the dragon and is rooted for ten.', 'A howl from the far tower. Someone has been turned.', '#4 Fette Galante picked up the stake near the suspension bridge.', 'That was not the way to the nearest wood. Count again.']) v.S.logLines.push({ text: t, until: performance.now() + 60000 });
    const box = document.getElementById('log'); box.textContent = ''; for (const l of v.S.logLines) { const d = document.createElement('div'); d.textContent = l.text; box.appendChild(d); }
    document.getElementById('prompt').textContent = 'Space: pull yourself up onto the deck · X: let go · A/D: shuffle along the edge'; const b = document.getElementById('banner'); b.textContent = 'Go and hide. Nobody touches a weapon until the game is afoot.'; b.classList.add('on'); document.getElementById('stunBox').hidden = false; document.getElementById('stam').hidden = false; document.getElementById('gait').hidden = false; });
  await page.waitForTimeout(600); a = await page.evaluate(audit); const n = await page.evaluate(() => document.querySelectorAll('#tbtns button').length);
  ok(`${name}: in play with ${n} buttons and every message showing, nothing sits on a button or on another message, and all can be tapped`, n >= 9 && !a.hit.length && !a.dead.length && !a.off.length, JSON.stringify(a));
  await page.screenshot({ path: `test/out-ph-${name}-play.png` });
  // time out, and back, by touch alone
  await page.evaluate(() => { document.getElementById('stunBox').hidden = true; }); await page.locator('#btnPause').tap();
  ok(`${name}: Time out stops the game`, await page.evaluate(() => window.__vt.S.paused && !document.getElementById('pausedBox').hidden));
  await page.screenshot({ path: `test/out-ph-${name}-pause.png` });
  await page.locator('#btnResume').tap(); ok(`${name}: Carry on starts it again`, await page.evaluate(() => !window.__vt.S.paused && document.getElementById('pausedBox').hidden));
  await page.locator('#btnPause').tap(); await page.touchscreen.tap(w / 2, 60); ok(`${name}: so does a tap anywhere on the time-out screen`, await page.evaluate(() => !window.__vt.S.paused));
  await page.locator('#btnPause').tap(); await page.locator('#btnPausedLeave').tap(); ok(`${name}: and the game can be left from there`, await page.evaluate(() => !window.__vt.S.g && !window.__vt.S.paused && window.__vt.S.mode === 'preview'));
  await ctx.close();
}
console.log(`\n${pass} passed, ${fail} failed`); await browser.close(); srv.close(); process.exit(fail ? 1 : 0);
