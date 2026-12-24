import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve('site'); const mime = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); }).listen(8126);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const ok = (n, c, x = '') => console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : ''));
const errs = [];
async function open(kind) {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 620 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', e => errs.push(kind + ' PAGEERROR: ' + e.message + '\n' + (e.stack || '').slice(0, 400)));
  await page.addInitScript(kind => {
    window.__said = [];
    if (kind === 'claude') window.claude = { use: async n => n === 'tts' ? { speak: (text, o) => { if (Array.isArray(text)) window.__said.push(...text.map(l => ({ ...l, list: text.length }))); else window.__said.push({ text, ...o }); return new Promise(r => setTimeout(r, 30)); }, stop() {} } : null };
    if (kind === 'denied') window.claude = { use: async n => n === 'tts' ? { speak: () => { window.__asked = (window.__asked || 0) + 1; return Promise.reject({ code: 'not_granted' }); }, stop() {} } : null };
    if (kind === 'browser' || kind === 'denied') {
      const voices = [{ name: 'Daniel', lang: 'en-GB' }, { name: 'Samantha', lang: 'en-US' }, { name: 'Alex', lang: 'en-US' }, { name: 'Amelie', lang: 'fr-FR' }];
      window.SpeechSynthesisUtterance = function (t) { this.text = t; };
      Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => voices, addEventListener() {}, cancel() {}, speak(u) { window.__said.push({ text: u.text, voice: u.voice && u.voice.name, pitch: u.pitch, rate: u.rate, volume: u.volume }); setTimeout(() => { if (u.onstart) u.onstart(); }, 5); setTimeout(() => u.onend && u.onend(), 30); } } });
    }
    if (kind === 'none') Object.defineProperty(window, 'speechSynthesis', { value: undefined });
  }, kind);
  await page.route('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js', r => r.fulfill({ path: 'node_modules/three/build/three.module.js', contentType: 'text/javascript' }));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.goto('http://localhost:8126/'); await page.waitForFunction(() => window.__vt && window.__vt.world);
  await page.evaluate(() => { const v = window.__vt; v.world.renderer.setAnimationLoop(null); v.S.skipRender = true; v.T = 1000; v.adv = async (secs) => { const n = Math.round(secs * 30); for (let i = 0; i < n; i++) { v.T += 33.34; v.frame(v.T); if (i % 6 === 0) await new Promise(r => setTimeout(r, 8)); } }; });
  await page.selectOption('#optHightower', 'npc'); await page.selectOption('#optStart', 'human');
  await page.click('#btnPlay'); await page.evaluate(() => window.__vt.adv(5)); await page.keyboard.press('KeyR'); await page.evaluate(() => window.__vt.adv(14));
  // stake a vampire standing in front of us, so the thank-you is heard
  await page.evaluate(async () => { const v = window.__vt, g = v.S.g, me = v.S.me; if (g.phase !== 'play') await v.adv(6); for (const w of g.weapons) { if (w.holder) w.holder.held = []; w.holder = null; w.fly = null; } const st = g.weapons.find(w => w.kind === 'stake'); st.holder = me; me.held = [st]; me.role = 'human'; me.grace = 0; me.stun = 0;
    const b = g.agents.find(a => a !== me); b.role = 'vampire'; b.grace = 0; b.stun = 50;
    // nobody else gets a say in this: a bot staring you down or snatching your arm at the wrong moment spoils the staking
    for (const a of g.agents) if (a !== me && a !== b) { a.stun = 50; a.x += 40; }
    me.flee = 0; me.ward = null; me.reachT = 0; me.tossLock.clear(); g.mes = null;
    // face a way that has wood a step ahead at this height, so the one about to be staked does not drop off an edge
    { const { surfH } = await import('/sim.js'); for (let i = 0; i < 16; i++) { const y = v.S.look.yaw + i * Math.PI / 8; if (Math.abs(surfH(g.F, me.x + Math.sin(y), me.z + Math.cos(y), me.y) - me.y) < 0.05) { v.S.look.yaw = me.yaw = y; break; } } }
    b.x = me.x + Math.sin(v.S.look.yaw) * 1.0; b.z = me.z + Math.cos(v.S.look.yaw) * 1.0; b.y = me.y; b.yaw = v.S.look.yaw + Math.PI; });
  // the clock in here runs faster than the voices do: let whatever is being said finish before the staking
  await page.waitForFunction(() => !window.__vt.speech.busy && !window.__vt.speech.q.length, null, { timeout: 15000 }).catch(() => {});
  await page.keyboard.press('KeyF'); await page.evaluate(() => window.__vt.adv(2)); await page.waitForTimeout(2500);
  console.log('  DBG', kind, JSON.stringify(await page.evaluate(() => { const v = window.__vt, g = v.S.g, me = v.S.me; const b = g.agents.find(a => a !== me && a.stun > 30) || {}; return { phase: g.phase, t: +g.t.toFixed(1), playAt: g.playAt, meRole: me.role, meHeld: me.held.map(w => w.kind), bRole: b.role, d: b.x !== undefined ? +Math.hypot(b.x - me.x, b.z - me.z).toFixed(2) : -1, dy: b.y !== undefined ? +(b.y - me.y).toFixed(2) : 0, log: document.getElementById('log').textContent.slice(-160), stun: +me.stun.toFixed(1), grace: +me.grace.toFixed(1), reach: +me.reachT.toFixed(2), yawOff: +(v.S.look.yaw - me.yaw).toFixed(2), paused: v.S.paused, focus: document.activeElement && document.activeElement.id, mePost: me.post, cling: !!me.cling, bars: me.onBars, said: (window.__said || []).map(l => l.text) }; })));
  return { page, said: await page.evaluate(() => window.__said) };
}
for (const kind of ['browser', 'claude', 'denied', 'none']) {
  const { page, said } = await open(kind);
  const find = t => said.find(l => l.text.includes(t));
  if (kind === 'browser') {
    const call = find('afoot'), thanks = find('blessed mortal'), tower = find('form a tower');
    ok('browser voice: the call is spoken low and slow by a British male voice', call && call.voice === 'Daniel' && call.pitch <= 0.35 && call.rate <= 0.75, JSON.stringify(call));
    ok('browser voice: the thanks are spoken in a steady voice', thanks && thanks.pitch > 0.9 && thanks.pitch < 1.05 && /Alex|Daniel/.test(thanks.voice), JSON.stringify(thanks));
    ok('browser voice: the tower is screamed', tower && tower.pitch > 1.5 && tower.rate > 1.2, JSON.stringify(tower));
    ok('only English voices are used', said.every(l => l.voice !== 'Amelie'));
    console.log('  lines spoken:', said.map(l => l.text).join(' | '));
    await page.click('#btnLeave'); await page.uncheck('#optSpeech'); const n0 = (await page.evaluate(() => window.__said.length)); await page.click('#btnPlay'); await page.evaluate(() => window.__vt.adv(5)); await page.keyboard.press('KeyR'); await page.evaluate(() => window.__vt.adv(16));
    ok('switched off, nothing is spoken', (await page.evaluate(() => window.__said.length)) === n0);
  }
  if (kind === 'claude') {
    const call = find('afoot'), thanks = find('blessed mortal');
    ok('inside Claude: the call uses Claude speech, slowed', call && call.voice === 'rounded' && call.rate < 0.8, JSON.stringify(call));
    ok('inside Claude: the thanks use a different voice at normal pace', thanks && thanks.voice === 'buttery' && thanks.rate > 0.9, JSON.stringify(thanks));
  }
  if (kind === 'browser' || kind === 'claude') {
    // a vampire's line and a human's, said by two computer players standing near
    const r = await page.evaluate(async () => {
      const v = window.__vt, g = v.S.g, me = v.S.me; window.__beds = [];
      for (const k of ['dread', 'panic']) { const f = v.audio[k].bind(v.audio); v.audio[k] = (dest, dur, vol, heart) => { window.__beds.push({ k, dur, vol, heart, placed: dest !== v.audio.out }); return f(dest, dur, vol, heart); }; }
      const wait = ms => new Promise(r => setTimeout(r, ms));
      v.speech.stop(); v.speech.coolUntil = 0; v.S.opts.speech = true; const n0 = window.__said.length;
      v.speech.say('Throw it.', 'vamp', 2, 3, 16, 2); await wait(900);
      v.speech.say('Flee, evil hellspawn!', 'human', 3, 3, 30, 2); await wait(500);
      v.speech.say('I was human!', 'ghost', 4, 3, 20, 2); await wait(700);
      v.speech.say('3!', 'vamp', 2, 0, 99, 0, true); await wait(300);
      return { said: window.__said.slice(n0), beds: window.__beds, ctx: !!v.audio.ctx };
    });
    const [t1, t2, f1, f2, n1, n2, three] = r.said;
    console.log('  ' + kind + ':', r.said.map(l => `"${l.text}" ${l.pitch !== undefined ? 'pitch ' + l.pitch.toFixed(2) + ' ' : ''}rate ${l.rate.toFixed(2)}${l.gapBeforeMs ? ' after ' + l.gapBeforeMs + ' ms' : ''}${l.voice ? ' ' + l.voice : ''}`).join(' | '));
    if (kind === 'browser') {
      ok('a vampire drops each word, low and slow, sinking at the end', t1.text === 'Throw' && t2.text === 'it.' && t1.pitch < 0.45 && t2.pitch < t1.pitch && t2.rate < 0.7 && t1.voice !== 'Samantha', JSON.stringify([t1, t2]));
      ok('a human blurts, stammers the first word, and climbs', f1.text === 'Flee!' && /hellspawn/.test(f2.text) && f1.pitch > 1.45 && f2.pitch > f1.pitch && f1.rate > 1.4, JSON.stringify([f1, f2]));
      ok('a ghost wails and trails off', n1.text === 'No. No!' && n2.rate < n1.rate && n2.pitch > 1.3, JSON.stringify([n1, n2]));
    } else {
      ok('inside Claude a vampire is slowed to the floor with a pause before the last word', t1.rate <= 0.8 && t2.rate <= 0.7 && t2.gapBeforeMs >= 300 && t1.voice === t2.voice && t1.list === 2, JSON.stringify([t1, t2]));
      ok('inside Claude a human is hurried and stammers', f1.text === 'Flee!' && f1.rate >= 1.45 && f2.rate >= 1.35 && f1.voice === f2.voice && f1.voice !== 'rounded', JSON.stringify([f1, f2]));
    }
    ok('a count number in a vampire count is said flat, with nothing under it', three && three.text === '3.' && r.beds.length === 3, JSON.stringify(three));
    ok('each line has its bed: dread under the vampire, panic under the human, breath only under the ghost', r.ctx && r.beds.map(b => b.k + (b.k === 'panic' ? (b.heart ? '+heart' : '') : '')).join(',') === 'dread,panic+heart,panic' && r.beds.every(b => b.placed && b.dur > 0.5 && b.dur < 4), JSON.stringify(r.beds));
  }
  if (kind === 'denied') {
    const st = await page.evaluate(() => ({ asked: window.__asked || 0, off: window.__vt.speech.off, ready: window.__vt.speech.ready() }));
    ok('reading aloud turned off in Claude is respected: asked once, and no other voice steps in', st.asked === 1 && st.off && !st.ready && said.length === 0, JSON.stringify({ ...st, browserLines: said.length }));
  }
  if (kind === 'none') ok('with no speech available the game still runs on tones', said.length === 0 && await page.evaluate(() => window.__vt.S.g.phase === 'play'));
  await page.context().close();
}
console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no page errors');
await browser.close(); srv.close();
