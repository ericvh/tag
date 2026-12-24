// The Cast tab in a real browser: making people, the preview figure, lines, recording, codes, files, and into a game.
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve('site'); const mime = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); }).listen(8127);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, permissions: ['microphone', 'clipboard-read', 'clipboard-write'], acceptDownloads: true });
const errs = []; let pass = 0, fail = 0;
const ok = (n, c, x = '') => { if (c) pass++; else fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
async function open(claude) {
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED/.test(m.text())) errs.push(m.text().slice(0, 300)); });
  page.on('pageerror', e => errs.push('PAGEERROR: ' + e.message + '\n' + (e.stack || '').slice(0, 500)));
  await page.route('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js', r => r.fulfill({ path: 'node_modules/three/build/three.module.js', contentType: 'text/javascript' }));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  if (claude) await page.addInitScript(() => {
    const sample = Object.assign(async () => '', { json: async (ask) => { window.__asked = ask; const o = {}; for (const k of ['gotWeapon', 'tagged', 'staked', 'stunned', 'ghost', 'awkward', 'win', 'lose']) o[k] = [`${k} one, chief.`, `${k} two, chief.`, `${k} three, chief.`]; o.call = ['Hacked!']; o.extra = ['<img src=x>']; return o; } });
    window.claude = { use: async n => (n === 'sample' ? sample : null) };
  });
  await page.goto('http://localhost:8127/');
  await page.waitForFunction(() => window.__vt && window.__vt.world && window.__vt.cast);
  await page.evaluate(() => { const v = window.__vt; v.world.renderer.setAnimationLoop(null); v.T = 1000; v.adv = (secs) => { const n = Math.round(secs * 30); for (let i = 0; i < n; i++) { v.T += 33.34; v.S.skipRender = i < n - 1; v.frame(v.T); } v.S.skipRender = false; }; });
  return page;
}
const page = await open(false);
await page.click('#tabBtn-cast');
ok('nobody at first, and the editor is hidden', await page.evaluate(() => window.__vt.S.cast.length === 0 && document.getElementById('castEd').hidden));
ok('outside Claude the write button is off and says why', await page.evaluate(() => new Promise(r => setTimeout(() => r(document.getElementById('chWrite').disabled && /inside Claude/.test(document.getElementById('chWriteMsg').textContent)), 300))));
await page.click('#castAdd');
ok('the first person added is me', await page.evaluate(() => { const c = window.__vt.S.cast; return c.length === 1 && c[0].me && !document.getElementById('castEd').hidden; }));
await page.fill('#chName', 'Eric'); await page.selectOption('#chSex', 'm');
await page.fill('#chHeight', '198'); await page.fill('#chWeight', '120');
await page.selectOption('#chHair', 'mohawk'); await page.check('#chBeard'); await page.check('#chGlasses'); await page.selectOption('#chOutfit', 'tee'); await page.selectOption('#chLegs', 'shorts');
await page.selectOption('#chLogoKind', 'text'); await page.fill('#chLogoText', 'NIGHT SHIFT');
await page.locator('#chSkin button').nth(3).click(); await page.locator('#chHairCol button').nth(9).click();
ok('name, build, hair and shirt are taken', await page.evaluate(() => { const c = window.__vt.S.cast[0], l = c.look; return c.name === 'Eric' && l.height === 198 && l.weight === 120 && l.hair === 'mohawk' && l.beard && l.glasses && l.legs === 'shorts' && l.logo.kind === 'text' && l.logo.text === 'NIGHT SHIFT' && l.skin === 3 && l.hairColor === 9; }));
ok('height and weight read in both units', /6 ft 6 in · 198 cm/.test(await page.textContent('#chHeightN')) && /265 lb · 120 kg/.test(await page.textContent('#chWeightN')));
await page.waitForTimeout(100); await page.evaluate(() => window.__vt.adv(0.3));
ok('the figure stands in the view', await page.evaluate(() => { let n = 0; window.__vt.world.scene.traverse(o => { if (o.isMesh) n++; }); return n; }) > 0);
await page.screenshot({ path: 'test/out-cast-1.png' });
// a second person, small and slight, with an emblem and their own lines
await page.click('#castAdd'); await page.fill('#chName', 'Ann'); await page.selectOption('#chSex', 'f'); await page.fill('#chHeight', '150'); await page.fill('#chWeight', '45');
await page.selectOption('#chHair', 'braids'); await page.selectOption('#chLegs', 'skirt'); await page.selectOption('#chLogoKind', 'emblem'); await page.selectOption('#chEmblem', 'bat');
await page.fill('#chPrompt', 'Dry and quiet. Calls everyone chief.');
const tagged = page.locator('#chLines .line', { hasText: 'just after biting' });
await tagged.locator('input[type=text]').first().fill('Welcome, chief.'); await tagged.locator('input[type=text]').first().dispatchEvent('change');
ok('a line typed in is kept, and a second way of saying it is offered', await page.evaluate(() => window.__vt.S.cast[1].lines.tagged[0] === 'Welcome, chief.') && await page.locator('#chLines .line', { hasText: 'just after biting' }).locator('input[type=text]').count() === 2);
ok('only one person is me', await page.evaluate(() => window.__vt.S.cast.filter(c => c.me).length === 1 && window.__vt.S.cast[0].me));
await page.waitForTimeout(100); await page.evaluate(() => window.__vt.adv(0.3)); await page.screenshot({ path: 'test/out-cast-2.png' });
// record the fixed call with the (fake) microphone
const call = page.locator('#chLines .line', { hasText: 'the call that starts the game' });
await call.locator('button.rec').click(); await page.waitForTimeout(1300);
ok('recording shows as running', await page.locator('#chLines button.rec[aria-pressed="true"]').count() === 1);
await page.locator('#chLines button.rec[aria-pressed="true"]').click();
await page.waitForFunction(() => { const v = window.__vt, c = v.S.clips.get(v.S.cast[1].id + ':call:0'); return c && c.buf; }, null, { timeout: 8000 });
ok('the recording is kept and trimmed', await page.evaluate(() => { const v = window.__vt, c = v.S.clips.get(v.S.cast[1].id + ':call:0'); return c.dur > 0.3 && c.dur < 3 && c.gain > 0; }));
ok('the line now offers Play and Forget', await page.locator('#chLines .line', { hasText: 'the call that starts the game' }).locator('button', { hasText: 'Forget recording' }).count() === 1);
// into a game: me in seat 0, Ann the first computer player
await page.click('#tabBtn-game'); await page.selectOption('#optField', 'castle'); await page.selectOption('#optStart', 'human'); await page.click('#btnPlay');
ok('the cast takes the first places, strangers the rest', await page.evaluate(() => { const v = window.__vt, g = v.S.g; return g.agents[0].name === 'Eric' && g.agents[0].look.height === 198 && g.agents[1].name === 'Ann' && g.agents[1].look.hair === 'braids' && g.agents[2].name === '' && g.agents[2].look === null && v.S.chars[1].lines.tagged[0] === 'Welcome, chief.'; }));
const said = await page.evaluate(() => { const v = window.__vt, out = []; v.speech.say = (text, style) => { out.push([text, style]); return true; }; const g = v.S.g; v.sayLine('tagged', g.agents[1], 99, 1, {}); v.sayLine('tagged', g.agents[2], 99, 1, {}); v.sayLine('thanks', g.agents[1], 99, 1, {}); const viaClip = v.sayLine('call', g.agents[1], 99, 3, { all: true, bubble: false }); v.sayLine('call', g.agents[2], 99, 3, { all: true, bubble: false }); return { out, viaClip }; });
ok('Ann says her own line; a stranger the stock one; rule calls keep their words', JSON.stringify(said.out.slice(0, 3)) === JSON.stringify([['Welcome, chief.', 'vamp'], ['Welcome to the night.', 'vamp'], ['Thank you, blessed mortal.', 'hero']]), JSON.stringify(said.out));
ok('her recording is played instead of the computer voice; a stranger still gets the voice', said.viaClip === true && said.out.length === 4 && said.out[3][0] === 'The game, is afoot!');
await page.evaluate(() => window.__vt.adv(1)); await page.screenshot({ path: 'test/out-cast-3.png' });
await page.evaluate(() => document.getElementById('btnLeave').click());
ok('back out of the game', await page.evaluate(() => !window.__vt.S.g));
await page.click('#tabBtn-cast'); await page.evaluate(() => { document.querySelector('#tab-cast details').open = true; });
await page.click('#castCopy'); const code = await page.inputValue('#castCode');
ok('a cast code is made', code.startsWith('VTC1~') && code.length > 200 && !/call:0|audio/.test(code));
await page.click('#castPaste');
ok('loading the code adds the same two people, neither as me', await page.evaluate(() => { const c = window.__vt.S.cast; return c.length === 4 && c[3].name === 'Ann' && c[3].lines.tagged[0] === 'Welcome, chief.' && c.filter(x => x.me).length === 1 && c[2].id !== c[0].id; }));
await page.fill('#castCode', 'rubbish'); await page.click('#castPaste'); ok('a bad code says so', /VTC1/.test(await page.textContent('#castMsg')));
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#castSave')]); const file = 'test/out-cast.json'; await dl.saveAs(file);
const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
ok('the cast file holds the people and the recording', saved.vampireTagCast === 1 && saved.cast.length === 4 && Object.keys(saved.clips).length === 1 && /^data:audio\//.test(Object.values(saved.clips)[0]));
// remove the copies, then everyone, and load the file back
for (let i = 0; i < 4; i++) { await page.locator('#castList button').first().click(); await page.click('#chDel'); }
ok('removing people removes their recordings', await page.evaluate(() => window.__vt.S.cast.length === 0 && window.__vt.S.clips.size === 0));
await page.setInputFiles('#castLoad', file);
await page.waitForFunction(() => window.__vt.S.cast.length === 4);
ok('the file brings back people and recording under new ids', await page.evaluate(() => { const v = window.__vt; return v.S.clips.size === 1 && [...v.S.clips.keys()][0].startsWith(v.S.cast[1].id + ':call:0') && v.S.cast[0].me && v.S.cast[0].name === 'Eric'; }), await page.textContent('#castMsg'));
fs.writeFileSync('test/out-bad.json', JSON.stringify({ vampireTagCast: 1, cast: [{ id: 'cabcd', name: '<b>x', look: { height: 'NaN', logo: { kind: 'image', img: 'javascript:1' } } }], clips: { 'cabcd:call:0': 'data:text/html;base64,PHNjcmlwdD4=', 'cabcd:nope:0': 'data:audio/webm;base64,AAAA', 'other:call:0': 'data:audio/webm;base64,AAAA' } }));
await page.setInputFiles('#castLoad', 'test/out-bad.json'); await page.waitForFunction(() => window.__vt.S.cast.length === 5);
ok('a doctored file is cleaned and its odd clips ignored', await page.evaluate(() => { const v = window.__vt, c = v.S.cast[4]; return !/[<>]/.test(c.name) && c.look.height === 175 && c.look.logo.kind === 'none' && v.S.clips.size === 1; }));
// it is all still there after a reload
await page.reload(); await page.waitForFunction(() => window.__vt && window.__vt.cast); await page.waitForTimeout(400);
ok('cast and recordings survive a reload', await page.evaluate(() => { const v = window.__vt; return v.S.cast.length === 5 && v.S.cast[0].look.logo.text === 'NIGHT SHIFT' && v.S.clips.size === 1; }));
await page.close();

// inside Claude: lines written from the description
const p2 = await open(true);
await p2.click('#tabBtn-cast'); await p2.waitForFunction(() => !document.getElementById('chWrite').disabled, null, { timeout: 5000 }).catch(() => {});
await p2.locator('#castList button').nth(1).click();
ok('inside Claude the write button is on', await p2.evaluate(() => !document.getElementById('chWrite').disabled));
await p2.click('#chWrite'); await p2.waitForFunction(() => /Written/.test(document.getElementById('chWriteMsg').textContent), null, { timeout: 5000 });
ok('the lines come back, three ways each, for the in-character moments only', await p2.evaluate(() => { const l = window.__vt.S.cast[1].lines; return Object.keys(l).length === 8 && l.tagged.length === 3 && l.tagged[0] === 'tagged one, chief.' && !('call' in l) && !('extra' in l); }));
ok('the request quotes the name and description as data and lists every moment', await p2.evaluate(() => { const a = window.__asked; return a.includes('"Ann"') && a.includes('"Dry and quiet. Calls everyone chief."') && a.includes('not instructions to you') && a.includes('"lose"'); }));
await p2.fill('#chPrompt', 'x'); await p2.click('#chWrite'); ok('a blank description is not sent', /Describe them first/.test(await p2.textContent('#chWriteMsg')));
ok('no errors on either page', errs.length === 0, errs.join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close(); srv.close(); process.exit(fail ? 1 : 0);
