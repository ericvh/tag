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
  await page.evaluate(() => { const v = window.__vt; window.my = () => v.S.cast.filter(c => c.group === ''); window.team = () => v.S.cast.filter(c => c.group === 'Team Fiasco'); v.world.renderer.setAnimationLoop(null); v.T = 1000; v.adv = (secs) => { const n = Math.round(secs * 30); for (let i = 0; i < n; i++) { v.T += 33.34; v.S.skipRender = i < n - 1; v.frame(v.T); } v.S.skipRender = false; }; });
  return page;
}
const page = await open(false);
await page.click('#tabBtn-cast');
ok('my cast is empty at first, the editor hidden, and Team Fiasco is there to choose', await page.evaluate(() => my().length === 0 && document.getElementById('castEd').hidden && team().length === 12 && [...document.querySelectorAll('#castGroup option')].map(o => o.textContent).join('|') === 'My cast (0)|Team Fiasco (12)'));
ok('outside Claude the write button is off and says why', await page.evaluate(() => new Promise(r => setTimeout(() => r(document.getElementById('chWrite').disabled && /inside Claude/.test(document.getElementById('chWriteMsg').textContent)), 300))));
await page.click('#castAdd');
ok('the first person added is me', await page.evaluate(() => { const c = my(); return c.length === 1 && c[0].me && !document.getElementById('castEd').hidden; }));
await page.fill('#chName', 'Eric'); await page.selectOption('#chSex', 'm');
await page.fill('#chHeight', '198'); await page.fill('#chWeight', '120');
await page.selectOption('#chHair', 'mohawk'); await page.selectOption('#chBeard', 'full'); await page.check('#chGlasses'); await page.selectOption('#chOutfit', 'tee'); await page.selectOption('#chLegs', 'shorts');
await page.selectOption('#chLogoKind', 'text'); await page.fill('#chLogoText', 'NIGHT SHIFT');
await page.locator('#chSkin button').nth(3).click(); await page.locator('#chHairCol button').nth(9).click();
ok('name, build, hair and shirt are taken', await page.evaluate(() => { const c = my()[0], l = c.look; return c.name === 'Eric' && l.height === 198 && l.weight === 120 && l.hair === 'mohawk' && l.beard === 'full' && l.glasses && l.legs === 'shorts' && l.logo.kind === 'text' && l.logo.text === 'NIGHT SHIFT' && l.skin === 3 && l.hairColor === 9; }));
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
ok('a line typed in is kept, and a second way of saying it is offered', await page.evaluate(() => my()[1].lines.tagged[0] === 'Welcome, chief.') && await page.locator('#chLines .line', { hasText: 'just after biting' }).locator('input[type=text]').count() === 2);
ok('only one person is me', await page.evaluate(() => my().filter(c => c.me).length === 1 && my()[0].me));
await page.waitForTimeout(100); await page.evaluate(() => window.__vt.adv(0.3)); await page.screenshot({ path: 'test/out-cast-2.png' });
// record the fixed call with the (fake) microphone
const call = page.locator('#chLines .line', { hasText: 'the call that starts the game' });
await call.locator('button.rec').click(); await page.waitForTimeout(1300);
ok('recording shows as running', await page.locator('#chLines button.rec[aria-pressed="true"]').count() === 1);
await page.locator('#chLines button.rec[aria-pressed="true"]').click();
await page.waitForFunction(() => { const v = window.__vt, c = v.S.clips.get(my()[1].id + ':call:0'); return c && c.buf; }, null, { timeout: 8000 });
ok('the recording is kept and trimmed', await page.evaluate(() => { const v = window.__vt, c = v.S.clips.get(my()[1].id + ':call:0'); return c.dur > 0.3 && c.dur < 3 && c.gain > 0; }));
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
ok('a cast code is made, for this group only', code.startsWith('VTC1~') && code.length > 200 && !/call:0|audio/.test(code) && await page.evaluate(async c => { const { decodeCast } = await import('/cast.js'); const d = decodeCast(c); return d.length === 2 && d.every(x => x.group === ''); }, code));
await page.click('#castPaste');
ok('loading the same code back updates the same two people', await page.evaluate(() => my().length === 2) && /2 updated/.test(await page.textContent('#castMsg')), await page.textContent('#castMsg'));
await page.locator('#castList button').nth(1).click(); await page.fill('#chName', 'Anna'); await page.fill('#castCode', code); await page.click('#castPaste');
ok('someone not here by that name is added, not as me, with ids of their own', await page.evaluate(() => { const c = my(); return c.length === 3 && c[2].name === 'Ann' && c[1].name === 'Anna' && c[2].lines.tagged[0] === 'Welcome, chief.' && c.filter(x => x.me).length === 1 && c[2].id !== c[1].id; }), await page.textContent('#castMsg'));
await page.fill('#castCode', 'rubbish'); await page.click('#castPaste'); ok('a bad code says so', /VTC1/.test(await page.textContent('#castMsg')));
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#castSave')]); const file = 'test/out-cast.json'; await dl.saveAs(file);
const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
ok('the cast file holds this group and its recording', saved.vampireTagCast === 1 && saved.cast.length === 3 && saved.cast.every(c => c.group === '') && Object.keys(saved.clips).length === 1 && /^data:audio\//.test(Object.values(saved.clips)[0]) && dl.suggestedFilename() === 'vampire-tag-my-cast.json');
for (let i = 0; i < 3; i++) { await page.locator('#castList button').first().click(); await page.click('#chDel'); }
ok('removing people removes their recordings, and leaves the other group alone', await page.evaluate(() => my().length === 0 && window.__vt.S.clips.size === 0 && team().length === 12));
await page.setInputFiles('#castLoad', file);
await page.waitForFunction(() => my().length === 3 && window.__vt.S.clips.size === 1);
ok('the file brings back people and recording under new ids', await page.evaluate(() => { const v = window.__vt; return v.S.clips.size === 1 && [...v.S.clips.keys()][0].startsWith(my()[1].id + ':call:0') && my()[0].me && my()[0].name === 'Eric'; }), await page.evaluate(() => JSON.stringify([[...window.__vt.S.clips.keys()], my().map(c => [c.id, c.name, c.me])])));
fs.writeFileSync('test/out-bad.json', JSON.stringify({ vampireTagCast: 1, cast: [{ id: 'cabcd', name: '<b>x', group: '<i>~G', look: { height: 'NaN', shield: '<script>alert(1)</script>', beard: 'goatee', outfit: 'tuxedo', logo: { kind: 'image', img: 'javascript:1' } } }], clips: { 'cabcd:call:0': 'data:text/html;base64,PHNjcmlwdD4=', 'cabcd:nope:0': 'data:audio/webm;base64,AAAA', 'other:call:0': 'data:audio/webm;base64,AAAA' } }));
await page.setInputFiles('#castLoad', 'test/out-bad.json'); await page.waitForFunction(() => window.__vt.S.cast.length === 16);
ok('a doctored file is cleaned and its odd clips ignored', await page.evaluate(() => { const v = window.__vt, c = v.S.cast[15]; return !/[<>~]/.test(c.name + c.group + c.look.shield) && c.look.shield.length <= 10 && c.look.beard === 'none' && c.look.outfit === 'tee' && c.look.height === 175 && c.look.logo.kind === 'none' && v.S.clips.size === 1; }));

// groups: the built-in one, one of my own, and who plays
await page.selectOption('#castGroup', 'Team Fiasco');
ok('choosing a group shows its people and makes it the one that plays', await page.evaluate(() => [...document.querySelectorAll('#castList button')].map(b => b.textContent).join(',') === 'Heroic Nude,Buck Naked,Stupid Prick,Master Bo,Overdresser,Fette Galante,Cardinal Fang,Dark Overlord,Earthquake,Glitter Pants,Bear,Thrash Bunny' && window.__vt.S.castPlay === 'Team Fiasco' && document.getElementById('optCast').value === 'Team Fiasco'));
await page.evaluate(() => { window.__vt.S.castOrbit.yaw = 0.35; window.__vt.S.castOrbit.dist = 2.7; });
for (let i = 0; i < 12; i++) { await page.locator('#castList button').nth(i).click(); await page.waitForTimeout(120); await page.evaluate(() => { const v = window.__vt; v.T = 0; v.frame(0); }); await page.locator('#stage').screenshot({ path: `test/out-team-${i}.png` }); }
await page.evaluate(() => { const v = window.__vt; v.T = 5236; v.frame(5236); }); await page.locator('#stage').screenshot({ path: 'test/out-team-back.png' });
ok('their looks are as described', await page.evaluate(() => { const t = Object.fromEntries(team().map(c => [c.name, c.look])); return t['Heroic Nude'].outfit === 'none' && !t['Heroic Nude'].cape && t['Buck Naked'].shield === 'CENSORED' && t['Buck Naked'].mask && t['Buck Naked'].hair === 'long' && t['Buck Naked'].hairColor === 5 && t['Stupid Prick'].legs === 'checker' && t['Stupid Prick'].outfit === 'tank' && t['Stupid Prick'].hair === 'longpony' && t['Master Bo'].beard === 'chin' && t['Overdresser'].outfit === 'layers' && t['Fette Galante'].outfit === 'trench' && t['Cardinal Fang'].streamers && t['Cardinal Fang'].hair === 'long' && t['Dark Overlord'].cape && t['Dark Overlord'].hair === 'longpony' && t['Dark Overlord'].hairColor === 0 && t['Glitter Pants'].sex === 'f' && t['Glitter Pants'].legs === 'glitter' && t['Glitter Pants'].hair === 'long' && t['Stupid Prick'].hairColor === 5 && t['Overdresser'].hairColor === 5 && t['Fette Galante'].hair === 'widehat' && t['Bear'].creature === 'bear' && t['Thrash Bunny'].creature === 'bunny' && t['Thrash Bunny'].fur === 6 && t['Thrash Bunny'].outfit === 'jacket' && t['Thrash Bunny'].height === 205; }));
ok('Earthquake calls everyone potatoes', await page.evaluate(() => { const e = team().find(c => c.name === 'Earthquake'); return Object.values(e.lines).flat().every(l => /potato|spud/i.test(l)); }));
await page.click('#tabBtn-game'); await page.fill('#optPlayers', '14'); await page.click('#btnPlay');
ok('with room for all, the whole team plays, in order, and you are a stranger until you pick one', await page.evaluate(() => { const g = window.__vt.S.g; return g.N === 14 && g.agents[0].look === null && g.agents.slice(1, 13).map(a => a.name).join(',') === team().map(c => c.name).join(',') && g.agents[13].name === '' && g.agents[3].look.legs === 'checker'; }));
{ const r = await page.evaluate(() => { const v = window.__vt, g = v.S.g, said = [], howls = []; const say0 = v.speech.say, howl0 = v.audio.howl; v.speech.say = (text, style, who) => { said.push([text, who]); return true; }; v.audio.howl = (...p) => howls.push(p);
    const buck = g.agents.find(a => a.name === 'Buck Naked'), quake = g.agents.find(a => a.name === 'Earthquake');
    g.events.push({ type: 'howl', a: buck.id, by: -1 }); v.adv(0.1); const one = { said: said.slice(), howls: howls.length, log: document.getElementById('log').textContent };
    g.events.push({ type: 'howl', a: quake.id, by: -1 }); v.adv(0.1); const two = { said: said.length, howls: howls.length };
    v.speech.say = () => false; g.events.push({ type: 'howl', a: buck.id, by: -1 }); v.adv(0.1); const three = howls.length;
    v.speech.say = say0; v.audio.howl = howl0; return { one, two, three, buck: buck.id }; });
  ok('turned, Buck Naked says “Bite me.” and does not howl', r.one.said.length === 1 && r.one.said[0][0] === 'Bite me.' && r.one.said[0][1] === r.buck && r.one.howls === 0 && /Bite me\./.test(r.one.log), JSON.stringify(r.one));
  ok('everyone else still howls, and so does he where nothing can speak', r.two.said === 1 && r.two.howls === 1 && r.three === 2, JSON.stringify(r)); }
await page.evaluate(() => window.__vt.adv(1)); await page.screenshot({ path: 'test/out-team-game.png' });
await page.evaluate(() => document.getElementById('btnLeave').click());
await page.fill('#optPlayers', '6'); const picks = new Set();
for (let i = 0; i < 6; i++) { await page.click('#btnPlay'); picks.add(await page.evaluate(() => { const g = window.__vt.S.g, names = g.agents.slice(1).map(a => a.name), order = team().map(c => c.name); return names.every(Boolean) && names.every((n, i) => !i || order.indexOf(n) > order.indexOf(names[i - 1])) ? names.join(',') : 'BAD'; })); await page.evaluate(() => document.getElementById('btnLeave').click()); }
ok('with fewer places, a different five turn up from game to game', !picks.has('BAD') && picks.size > 1, [...picks].join(' | '));
await page.click('#tabBtn-cast'); await page.locator('#castList button').nth(7).click(); await page.check('#chMe');
await page.click('#tabBtn-game'); await page.click('#btnPlay');
ok('tick one as you and you play them', await page.evaluate(() => { const v = window.__vt, g = v.S.g; return g.agents[0].name === 'Dark Overlord' && g.agents[0].look.cape && !g.agents.slice(1).some(a => a.name === 'Dark Overlord') && v.S.chars[0].id === 'tfdarkoverlord'; }));
await page.evaluate(() => document.getElementById('btnLeave').click());
await page.selectOption('#optCast', '~'); await page.click('#btnPlay');
ok('Strangers puts nobody from any cast in the game', await page.evaluate(() => window.__vt.S.g.agents.every(a => !a.look && !a.name)));
await page.evaluate(() => document.getElementById('btnLeave').click());
await page.click('#tabBtn-cast'); await page.selectOption('#castGroup', 'Team Fiasco'); await page.locator('#castList button').nth(3).click(); await page.click('#chDel');
ok('someone removed from the team can be brought back', await page.evaluate(() => team().length === 11 && !document.getElementById('castRestore').hidden));
await page.click('#castRestore'); ok('and is', await page.evaluate(() => team().length === 12 && team().some(c => c.name === 'Master Bo') && document.getElementById('castRestore').hidden));
await page.fill('#castGroupName', 'Thursday lot'); await page.click('#castGroupAdd'); await page.click('#castAdd'); await page.fill('#chName', 'Thu One');
ok('a new group can be started and filled', await page.evaluate(() => { const v = window.__vt; return v.S.castGroup === 'Thursday lot' && v.S.cast.filter(c => c.group === 'Thursday lot').length === 1 && !v.S.cast.find(c => c.name === 'Thu One').me && [...document.querySelectorAll('#optCast option')].some(o => o.value === 'Thursday lot'); }));
await page.selectOption('#castGroup', '');
// it is all still there after a reload
await page.reload(); await page.waitForFunction(() => window.__vt && window.__vt.cast); await page.waitForTimeout(400); await page.evaluate(() => { const v = window.__vt; window.my = () => v.S.cast.filter(c => c.group === ''); window.team = () => v.S.cast.filter(c => c.group === 'Team Fiasco'); });
ok('casts, groups and recordings survive a reload, and the team is not added twice', await page.evaluate(() => { const v = window.__vt; return my().length === 3 && my()[0].look.logo.text === 'NIGHT SHIFT' && v.S.clips.size === 1 && team().length === 12 && team().find(c => c.me).name === 'Dark Overlord' && v.S.cast.length === 17 && v.S.castGroup === '' && v.S.castPlay === ''; }));
await page.close();

// a browser that got the team before the corrections
{ const c3 = await browser.newContext({ viewport: { width: 1000, height: 800 } }); const p3 = await c3.newPage();
  await p3.route('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js', r => r.fulfill({ path: 'node_modules/three/build/three.module.js', contentType: 'text/javascript' }));
  await p3.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await p3.addInitScript(() => { if (localStorage.getItem('vt-cast-teams')) return; localStorage.setItem('vt-cast-teams', '["Team Fiasco"]'); localStorage.setItem('vt-cast-v1', JSON.stringify([{ id: 'tfheroicnude', name: 'Heroic Nude', group: 'Team Fiasco', me: true, look: { outfit: 'none', cape: true, height: 201 }, lines: {} }, { id: 'tfbucknaked', name: 'Bucky', group: 'Team Fiasco', look: { mask: true }, lines: { win: ['Mine.'] } }])); });
  await p3.goto('http://localhost:8127/'); await p3.waitForFunction(() => window.__vt && window.__vt.cast);
  ok('an earlier copy of the team gets the corrections and keeps its own changes', await p3.evaluate(() => { const c = window.__vt.S.cast, h = c.find(x => x.id === 'tfheroicnude'), b = c.find(x => x.id === 'tfbucknaked'); return c.length === 4 && c[2].id === 'tfbear' && c[3].name === 'Thrash Bunny' && !h.look.cape && h.look.height === 201 && h.me && b.name === 'Bucky' && b.lines.turned[0] === 'Bite me.' && b.lines.win[0] === 'Mine.' && localStorage.getItem('vt-cast-team-rev') === '{"Team Fiasco":2}'; }));
  await p3.reload(); await p3.waitForFunction(() => window.__vt && window.__vt.cast);
  ok('and they stay put after a reload', await p3.evaluate(() => { const c = window.__vt.S.cast; return c.length === 4 && !c.find(x => x.id === 'tfheroicnude').look.cape && c.find(x => x.id === 'tfbucknaked').lines.turned[0] === 'Bite me.'; }));
  await c3.close(); }

// inside Claude: lines written from the description
const p2 = await open(true);
await p2.click('#tabBtn-cast'); await p2.waitForFunction(() => !document.getElementById('chWrite').disabled, null, { timeout: 5000 }).catch(() => {});
await p2.locator('#castList button').nth(1).click();
ok('inside Claude the write button is on', await p2.evaluate(() => !document.getElementById('chWrite').disabled));
await p2.click('#chWrite'); await p2.waitForFunction(() => /Written/.test(document.getElementById('chWriteMsg').textContent), null, { timeout: 5000 });
ok('the lines come back, three ways each, for the in-character moments only', await p2.evaluate(() => { const l = my()[1].lines; return Object.keys(l).length === 8 && l.tagged.length === 3 && l.tagged[0] === 'tagged one, chief.' && !('call' in l) && !('extra' in l); }));
ok('the request quotes the name and description as data and lists every moment', await p2.evaluate(() => { const a = window.__asked; return a.includes('"Anna"') && a.includes('"Dry and quiet. Calls everyone chief."') && a.includes('not instructions to you') && a.includes('"lose"'); }));
await p2.fill('#chPrompt', 'x'); await p2.click('#chWrite'); ok('a blank description is not sent', /Describe them first/.test(await p2.textContent('#chWriteMsg')));
ok('no errors on either page', errs.length === 0, errs.join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close(); srv.close(); process.exit(fail ? 1 : 0);
