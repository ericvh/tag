// Rooms shared by the web game and the native one, on a relay on this machine:
//   GODOT=/path/to/godot NATS=/path/to/nats-server node test/rooms-native.mjs
// Two rooms at once: a native host with a browser and another native player as guests, and a browser
// host with a native guest. Voice is tested too if native/addons/webrtc is there (native/tools/get-webrtc.sh).
import { createRequire } from 'node:module'; import { spawn } from 'node:child_process';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { connect, JSONCodec } from 'nats.ws';
const { chromium } = (() => { try { return createRequire(import.meta.url)('playwright'); } catch { return createRequire('/opt/npm-tools/')('playwright'); } })();
const GODOT = process.env.GODOT || 'godot', RELAY = 'ws://localhost:9222', hasVoice = fs.existsSync('native/addons/webrtc/webrtc.gdextension');
const kids = []; const run = (cmd, args) => { const k = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] }); kids.push(k); return k; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failed = 0; const errs = [];
const ok = (n, c, x = '') => { if (!c) failed++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)) : '')); };
const until = async (fn, ms = 12000) => { const t = Date.now(); for (;;) { let v; try { v = await fn(); } catch { v = null; } if (v) return v; if (Date.now() - t > ms) return false; await sleep(120); } };

run(process.env.NATS || 'nats-server', ['-c', 'test/nats.conf']); await sleep(500);
const nc = await connect({ servers: RELAY }), jc = JSONCodec();
async function native(name, ...args) {
  const k = run(GODOT, ['--headless', '--xr-mode', 'off', '--max-fps', '60', '--path', 'native', '--script', 'tests/room_driver.gd', '--', `--name=${name}`, `--relay=${RELAY}`, '--fake-mic', ...args]);
  const watch = d => { for (const l of String(d).split('\n')) if (/SCRIPT ERROR|Parse Error|^\s+at: .*\.gd|ERROR/.test(l) && !/STUN server address/.test(l)) errs.push(`${name}: ${l}`); };
  k.stdout.on('data', watch); k.stderr.on('data', watch);
  const wait = new Map(); let id = 0;
  (async () => { for await (const m of nc.subscribe(`vtest.${name}.re`)) { const o = jc.decode(m.data); wait.get(o.id)?.(o); wait.delete(o.id); } })();
  const x = expr => new Promise((res, rej) => { const i = ++id; wait.set(i, o => (o.err ? rej(new Error(`${name}: ${expr}: ${o.err}`)) : res(o.v))); nc.publish(`vtest.${name}`, jc.encode({ id: i, x: expr })); setTimeout(() => { if (wait.delete(i)) rej(new Error(`${name} did not answer: ${expr}`)); }, 2500); });
  await until(() => x('true'), 10000);
  return { x, name };
}
const mime = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { const f = path.join(path.resolve('site'), q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); }).listen(8126);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
async function web(name, cast) {
  const page = await (await browser.newContext({ viewport: { width: 900, height: 620 }, permissions: ['microphone'] })).newPage();
  page.setDefaultTimeout(8000);
  if (cast) await page.addInitScript(c => localStorage.setItem('vt-cast-v1', c), JSON.stringify(cast));
  page.on('pageerror', e => errs.push(`${name}: ${e.message}`)); page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|GL Driver|404/.test(m.text())) errs.push(`${name}: ${m.text().slice(0, 300)}`); });
  await page.route('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js', r => r.fulfill({ path: 'node_modules/three/build/three.module.js', contentType: 'text/javascript' }));
  await page.route('https://cdn.jsdelivr.net/npm/nats.ws@1.30.3/esm/nats.js', r => r.fulfill({ path: 'node_modules/nats.ws/esm/nats.js', contentType: 'text/javascript' }));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await page.goto('http://localhost:8126/'); await page.waitForFunction(() => window.__vt && window.__vt.world);
  await page.evaluate(() => { window.__vt.S.skipRender = true; document.getElementById('mpAdv').open = true; });
  await page.fill('#mpUrl', RELAY); await page.fill('#mpName', name); await page.fill('#mpIce', '[]');
  return page;
}
const pos = n => n.x('rooms.debug_agents()');
const webPos = p => p.evaluate(() => window.__vt.S.g.agents.map(a => [a.x, a.y, a.z, a.role]));
const worst = (a, b) => Math.max(...a.map((v, i) => Math.hypot(v[0] - b[i][0], v[1] - b[i][1], v[2] - b[i][2])));
const webVoice = p => p.evaluate(() => [...window.__vt.S.voice.peers.values()].map(q => ({ st: q.state, raw: !!q.raw, heard: q.heard || 0 })));

const LK = { sex: 'f', height: 150, weight: 60, skin: 1, hair: 'braids', hairColor: 2, outfit: 'tee', legs: 'jeans', glasses: true, logo: { kind: 'emblem', emblem: 'skull' } };
// ---- a native host, with a browser and a native guest ----
async function nativeHosts() {
  const T = 'native host: ', H = await native('Hana', '--host=NATA'); await until(() => H.x('rooms.in_room()'));
  ok(T + 'opens a room', await H.x('rooms.hosting()'), await H.x('rooms.status'));
  const D = await native('Dup', '--host=NATA');
  ok(T + 'a second host on the same code is refused', await until(() => D.x('"already has a host" in rooms.status')));
  await D.x('rooms.set("code", "NOPE")'); await D.x('rooms.open(false)');
  ok(T + 'joining an empty code says nobody is hosting', await until(() => D.x('"Nobody is hosting" in rooms.status')));
  D.x('main.get_tree().quit()').catch(() => {});
  const W = await web('Wes', [{ id: 'cwes01', name: 'Wes C', me: true, look: LK, lines: { stunned: ['Rats.'] } }]), N = await native('Nat', '--join=NATA');
  await W.fill('#mpRoom', 'nata'); await W.click('#btnJoin');
  ok(T + 'a browser and a native guest join', await until(() => H.x('rooms.room.roster.size() == 2')) && await until(() => N.x('rooms.room.in_room')) && await until(() => W.evaluate(() => window.__vt.S.net.inRoom)));
  if (hasVoice) {
    await H.x('rooms.voice_on()'); await N.x('rooms.voice_on()'); await W.click('#btnVoice');
    ok(T + 'voice links all three', await until(() => H.x('rooms.voice.connected() == 2')) && await until(() => N.x('rooms.voice.connected() == 2')) && await until(async () => (await webVoice(W)).filter(q => q.raw).length === 2), await webVoice(W));
  }
  await N.x('main.set("me_i", 0)');
  const wantCh = await N.x('main._team()[0].name');
  await N.x('rooms.room.set("_hello_n", 0)');
  await until(() => H.x('rooms.has_character("Nat")'));
  await H.x('main.start_game()');
  ok(T + 'both guests are dealt in', await until(() => N.x('rooms.guesting() and not g.fresh')) && await until(() => W.evaluate(() => window.__vt.S.g && window.__vt.S.g.guest && !window.__vt.S.g.fresh)));
  const names = await H.x('rooms.debug_names()'), nn = await N.x('rooms.debug_names()'), wn = await W.evaluate(() => window.__vt.S.g.agents.map(a => a.name));
  ok(T + 'the same names in the same seats everywhere', JSON.stringify(names) === JSON.stringify(nn) && JSON.stringify(names) === JSON.stringify(wn) && names.includes('Nat') && names.includes('Wes'), names);
  const ns = names.indexOf('Nat'), ws = names.indexOf('Wes');
  ok(T + 'the native guest is seen as the character they chose', await H.x(`rooms.debug_look(${ns}, main._team()[0].look)`) && await W.evaluate(i => !!window.__vt.S.g.agents[i].look, ns), wantCh);
  ok(T + 'the browser guest is drawn as they designed themselves, with their lines', await H.x(`main.chars[${ws}].look.hair == "braids" and int(main.chars[${ws}].look.height) == 150 and main.chars[${ws}].lines.stunned[0] == "Rats."`) && await N.x(`main.chars[${ws}].look.hair == "braids"`));
  await until(() => H.x('g.phase == "place"'));
  await N.x('main.pending.merge({"ready": true})'); await W.locator('#view').focus(); await W.keyboard.press('KeyR');
  ok(T + "both guests' ready reaches the host", await until(() => H.x(`g.agents[${ns}].ready and g.agents[${ws}].ready`)) && await H.x('g.phase == "place"'));
  await H.x('main.pending.merge({"ready": true})');
  ok(T + 'the game starts for everyone', await until(() => H.x('g.phase == "play"')) && await until(() => N.x('g.phase == "play"')) && await until(() => W.evaluate(() => window.__vt.S.g.phase === 'play')));
  await H.x('rooms.debug_hold()'); await sleep(500);
  const hp = await pos(H); ok(T + 'the native guest sees everyone where the host has them', worst(hp, await pos(N)) < 0.3, worst(hp, await pos(N)).toFixed(2) + ' m');
  ok(T + 'and so does the browser', worst(hp, await webPos(W)) < 0.3, worst(hp, await webPos(W)).toFixed(2) + ' m');
  // both walk; the host follows
  await N.x('main.set("auto_secs", 1.0e9)'); await N.x('main.set("auto", true)'); await W.keyboard.down('KeyW'); await sleep(700); await N.x('main.set("auto", false)'); await W.keyboard.up('KeyW'); await sleep(1100);
  const h2 = await pos(H), n2 = await pos(N), w2 = await webPos(W), d = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
  ok(T + 'the native guest walks and the host follows', d(h2[ns], hp[ns]) > 0.4 && d(h2[ns], n2[ns]) < 0.2, `${d(h2[ns], hp[ns]).toFixed(2)} m, apart ${d(h2[ns], n2[ns]).toFixed(2)}`);
  ok(T + 'the browser walks and the host follows', d(h2[ws], hp[ws]) > 0.4 && d(h2[ws], w2[ws]) < 0.2, `${d(h2[ws], hp[ws]).toFixed(2)} m, apart ${d(h2[ws], w2[ws]).toFixed(2)}`);
  // each guest, made a vampire, tags a computer player put in front of them
  for (const [who, s, press] of [['native guest', ns, () => N.x('main.pending.merge({"use": true})')], ['browser', ws, () => W.keyboard.press('KeyF')]]) {
    const b = s === ns ? 4 : 5; await H.x(`rooms.debug_face(${s}, ${b})`); await sleep(500); await press();
    ok(T + `a tag by the ${who} lands on the host`, await until(() => H.x(`g.agents[${b}].role == "vampire" and g.agents[${s}].tags == 1`), 4000), await H.x(`rooms.debug_who(${s}, ${b})`));
    ok(T + '  and everyone sees who was turned', await until(() => N.x(`g.agents[${b}].role == "vampire"`), 3000) && await until(() => W.evaluate(i => window.__vt.S.g.agents[i].role === 'vampire', b), 3000));
  }
  if (hasVoice) {
    const a = await webVoice(W), na = await N.x('rooms.debug_voice()'); await sleep(1000); const b = await webVoice(W), nb = await N.x('rooms.debug_voice()');
    ok(T + 'sound arrives in the browser, about 50 packets a second from each', b.every((q, i) => q.heard - a[i].heard > 25), b.map((q, i) => q.heard - a[i].heard));
    ok(T + 'sound arrives in the headset app from both, and is not silence', nb.length === 2 && nb.every((q, i) => q[0] - na[i][0] > 25) && await until(async () => (await N.x('rooms.debug_voice()')).every(q => q[1] > 0.02), 5000), nb);
    await H.x('rooms.toggle_mic()'); await sleep(300); const m0 = await webVoice(W); await sleep(600); const m1 = await webVoice(W);
    ok(T + 'muting the host stops only their sound', m1.filter((q, i) => q.heard === m0[i].heard).length === 1);
  }
  // everyone is a vampire: the count ends it, for all three
  await H.x('rooms.debug_all("vampire")'); await H.x('main.pending.merge({"count": true})');
  ok(T + 'the game ends for everyone', await until(() => N.x('g.phase == "over" and not main.over_info.is_empty()'), 22000) && await until(() => W.evaluate(() => !document.getElementById('over').hidden)), await N.x('main.over_info.title'));
  await H.x('main.end_game()'); await H.x('main.start_game()');
  ok(T + 'the host deals again and both are back in', await until(() => N.x('rooms.guesting() and g.phase != "over" and not g.fresh')) && await until(() => W.evaluate(() => window.__vt.S.g.guest && window.__vt.S.g.phase !== 'over')));
  await N.x('rooms.leave()');
  ok(T + 'a guest who leaves is played by the computer', await until(() => H.x('rooms.room.roster.size() == 1 and rooms.debug_people() == 2')) && await N.x('main.mode == "lobby"'));
  await H.x('rooms.leave()');
  ok(T + 'closing the room sends the browser home', await until(() => W.evaluate(() => window.__vt.S.net === null && window.__vt.S.mode === 'preview')));
  await W.context().close(); for (const n of [H, N]) n.x('main.get_tree().quit()').catch(() => {});
}

// ---- a browser host, with a native guest ----
async function webHosts() {
  const T = 'browser host: ', H = await web('Hugo');
  await H.fill('#mpRoom', 'webb'); await H.click('#btnHost'); await until(() => H.evaluate(() => !!window.__vt.S.net));
  const N = await native('Nico', '--join=WEBB');
  ok(T + 'a native guest joins', await until(() => N.x('rooms.room.in_room')) && await until(() => H.evaluate(() => window.__vt.S.net.roster.size === 1)), await N.x('rooms.status'));
  ok(T + 'the native guest cannot deal', await N.x('not rooms.may_deal()'));
  if (hasVoice) { await N.x('rooms.voice_on()'); await H.click('#btnVoice'); ok(T + 'voice links', await until(() => N.x('rooms.voice.connected() == 1')) && await until(async () => (await webVoice(H))[0].raw)); }
  await H.selectOption('#optDark', 'pitch'); await H.click('#btnPlay');
  ok(T + "the guest is dealt in, on the host's field and settings", await until(() => N.x('rooms.guesting() and not g.fresh and me.id == 1 and g.opts.dark == "pitch"')) && await N.x('g.F.nodes.size()') === await H.evaluate(() => window.__vt.S.g.F.nodes.length));
  await until(() => N.x('g.phase == "place"')); await N.x('main.pending.merge({"ready": true})'); await until(() => H.evaluate(() => window.__vt.S.g.agents[1].ready));
  await H.locator('#view').focus(); await H.keyboard.press('KeyR');
  ok(T + 'the game starts for both', await until(() => H.evaluate(() => window.__vt.S.g.phase === 'play')) && await until(() => N.x('g.phase == "play"')));
  await H.evaluate(() => { for (const a of window.__vt.S.g.agents) if (!a.isPlayer) a.stun = 600; }); await sleep(500);
  ok(T + 'the guest sees everyone where the host has them', worst(await webPos(H), await pos(N)) < 0.3, worst(await webPos(H), await pos(N)).toFixed(2) + ' m');
  // a weapon in the guest's hand, then out of it
  await H.evaluate(() => { const g = window.__vt.S.g, a = g.agents[1], w = g.weapons[0]; for (const o of g.agents) { o.role = 'human'; } a.stun = 0; a.grace = 99; w.x = a.x; w.y = a.y; w.z = a.z; w.holder = null; w.fly = null; }); await sleep(300);
  await N.x('main.pending.merge({"grab": 0, "anyHand": true})');
  ok(T + 'the guest picks up a weapon', await until(() => H.evaluate(() => window.__vt.S.g.agents[1].held.length === 1), 4000) && await until(() => N.x('me.held.size() == 1'), 3000));
  await N.x('main.pending.merge({"grab": 0, "anyHand": true})');
  ok(T + 'and puts it down', await until(() => N.x('me.held.size() == 0'), 4000));
  // down on the belly, and the host sees it
  await N.x('main.pending.merge({"lower": true})'); await sleep(300);
  ok(T + 'the host sees the guest crouch', await until(() => H.evaluate(() => window.__vt.S.g.agents[1].post === 1), 3000));
  // the bat carries the guest: the host moves them, and then they move themselves again
  await H.evaluate(() => { const a = window.__vt.S.g.agents[1]; a.role = 'vampire'; a.grace = 0; a.powers = { bat: true, snatch: true, mes: true }; }); await until(() => N.x('me.role == "vampire" and me.powers.bat'));
  let b0, flew = false;                                     // not every spot has low wood within a bat's reach, so try a few
  for (let i = 1; i < 7 && !flew; i++) {
    if (i > 1) { await N.x(`rooms.debug_go(${i})`); await sleep(200); }
    b0 = (await pos(N))[1];
    for (let k = 0; k < 8 && !flew; k++) { await N.x(`main.pending.merge({"bat": ${(k * 0.785).toFixed(2)}})`); flew = await until(() => H.evaluate(() => !window.__vt.S.g.agents[1].powers.bat), 350); }
  }
  await until(() => N.x('me.bat == null')); await sleep(900);
  const b1 = (await pos(N))[1], bh = (await webPos(H))[1];
  ok(T + 'the bat carries the guest, and both agree where to', flew && Math.hypot(b1[0] - b0[0], b1[2] - b0[2]) > 2 && Math.hypot(b1[0] - bh[0], b1[2] - bh[2]) < 0.2, { from: b0, to: b1, host: bh });
  await H.evaluate(() => { const g = window.__vt.S.g; for (const a of g.agents) { a.role = 'vampire'; a.stun = 0; } }); await H.keyboard.press('KeyC');
  ok(T + 'the game ends for the guest too', await until(() => N.x('g.phase == "over" and not main.over_info.is_empty()'), 22000));
  await H.evaluate(() => document.getElementById('btnLeave').click()); await H.click('#btnLeaveRoom');
  ok(T + 'closing the room sends the guest to the lobby', await until(() => N.x('rooms.room == null and main.mode == "lobby"')), await N.x('rooms.status'));
  await H.context().close(); N.x('main.get_tree().quit()').catch(() => {});
}
try { const r = await Promise.allSettled([nativeHosts(), webHosts()]); for (const x of r) if (x.status === 'rejected') { failed++; console.log('FAIL', x.reason.stack); } }
finally { console.log(errs.length ? 'ERRORS:\n' + [...new Set(errs)].join('\n') : 'no script errors'); await browser.close(); srv.close(); for (const k of kids) k.kill(); }
process.exit(failed || errs.length ? 1 : 0);
