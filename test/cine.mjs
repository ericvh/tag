// The cinematic look beside the plain one: pictures of the same views, what each costs to draw, and the
// distance at which a person is lost in the dark, which must be the same in both.
//   node test/cine.mjs            one darkness, simple figures: what the browser tests run
//   node test/cine.mjs full       all three, with pictures of realistic people, into OUT (or a temp folder)
import { launch, serve, offline, out, ok, finish } from './browser.mjs';
const site = await serve();
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })).newPage();
const errs = [];
page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 400)); });
page.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
// the same deal every time, so that the same people in the same clothes are measured
await page.addInitScript(() => { let s = 20261230; Math.random = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; });
await offline(page);
await page.goto(site.url);
await page.waitForFunction(() => window.__vt && window.__vt.world, null, { timeout: 20000 });
await page.evaluate(() => {
  const v = window.__vt; v.world.renderer.setAnimationLoop(null); v.T = 1000;
  v.adv = (secs) => { const n = Math.round(secs * 30); for (let i = 0; i < n; i++) { v.T += 33.34; v.S.skipRender = i < n - 1; v.frame(v.T); } v.S.skipRender = false; };
  v.S.orbit.auto = false; v.S.orbit.yaw = 0.45; v.adv(0.1);
});
const quick = !process.argv.includes('full');
await page.selectOption('#optFigures', 'simple'); await page.selectOption('#optHightower', 'off'); await page.selectOption('#optStart', 'human');
await page.selectOption('#optField', { index: 0 });
const fieldName = await page.evaluate(() => document.querySelector('#optField').selectedOptions[0].textContent);

// --- the lobby, both ways
for (const mode of ['plain', 'cinematic']) {
  await page.selectOption('#optGraphics', mode); await page.evaluate(() => window.__vt.adv(0.7));
  await page.screenshot({ path: out(`cine-lobby-${mode}.png`) });
}
ok('the switch is kept with the other options', await page.evaluate(() => JSON.parse(localStorage.getItem('vt.opts') || '{}').graphics === 'cinematic'));

// --- in a game: the same three views at each darkness, and the distance at which a person is lost
const rows = [];
for (const dark of quick ? ['dark'] : ['moonlit', 'dark', 'pitch']) {
  await page.selectOption('#optDark', dark);
  await page.click('#btnPlay'); await page.evaluate(() => window.__vt.adv(4)); await page.keyboard.press('KeyR'); await page.evaluate(() => window.__vt.adv(3));
  // freeze the game with everyone else out of the way; stand on the ground at one corner looking along the field
  await page.evaluate(() => { const v = window.__vt, g = v.S.g, me = v.S.me; v.startY = me.y; v.startAt = [me.x, me.z]; g.phase = 'over'; v.S.paused = true; for (const a of g.agents) if (a !== me) { a.x = 300; a.z = 300; a.stun = 0; } });
  const view = (mode, yaw, pitch, who, n = 1) => page.evaluate(({ mode, yaw, pitch, who, n }) => {
    const v = window.__vt, g = v.S.g, me = v.S.me, w = v.world;
    if (w.graphics() !== mode) { document.querySelector('#optGraphics').value = mode; document.querySelector('#optGraphics').dispatchEvent(new Event('input')); }
    if (window.__exp && mode === 'cinematic') w.renderer.toneMappingExposure = window.__exp;
    me.x = 0; me.z = 0; me.y = 40; me.grounded = true; me.yaw = v.S.look.yaw = yaw; v.S.look.pitch = pitch;      // high over the middle, with nothing but the dark behind
    for (const a of g.agents) if (a !== me) { a.x = 300; a.z = 300; }
    const b = g.agents[n];
    if (who) { b.x = me.x + Math.sin(yaw) * who; b.z = me.z + Math.cos(yaw) * who; b.y = me.y + 0.7; b.yaw = yaw + Math.PI; } else { b.x = 300; b.z = 300; }
    w.rig.rotation.set(0, 0, 0); w.rig.position.set(me.x, me.y, me.z); w.camera.position.set(0, 1.6, 0); w.camera.rotation.set(pitch, yaw + Math.PI, 0, 'YXZ');
    for (let k = 0; k < 3; k++) w.sync(g, 0.03, me, { firstPerson: true, handObjs: null });
    w.tickGround(0.6); w.renderer.render(w.scene, w.camera); w.renderer.render(w.scene, w.camera);
    const c = document.createElement('canvas'); c.width = 320; c.height = 180; const x = c.getContext('2d'); x.drawImage(w.renderer.domElement, 0, 0, 320, 180);
    return Array.from(x.getImageData(110, 30, 100, 120).data);
  }, { mode, yaw, pitch, who, n });
  const differs = (a, b) => { let m = 0; for (let i = 0; i < a.length; i += 4) m = Math.max(m, Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])); return m; };
  // towards the moon and away from it: the fog's colour differs most between those two
  const MOONWARD = Math.atan2(-0.45, -0.64);
  for (const [name, yaw] of [['towards the moon', MOONWARD], ['away from it', MOONWARD + Math.PI]]) {
    const lost = {};
    if (process.env.EXP) await page.evaluate(e => { window.__exp = e; }, +process.env.EXP);
    for (const mode of ['plain', 'cinematic']) {
      const empty = await view(mode, yaw, 0, 0);
      lost[mode] = 0;
      for (const n of [1, 2, 3]) {                           // three different people; the one seen furthest counts
        let lo = 2, hi = 70;                                 // the nearest distance at which a person changes no pixel by more than 6 in 765
        for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; if (differs(await view(mode, yaw, 0, mid, n), empty) > 6) lo = mid; else hi = mid; }
        lost[mode] = Math.max(lost[mode], hi);
      }
    }
    rows.push({ dark, name, ...lost });
    const off = Math.abs(lost.cinematic - lost.plain) / lost.plain;
    ok(`${dark}, ${name}: a person is lost at ${lost.plain.toFixed(1)} m plain, ${lost.cinematic.toFixed(1)} m cinematic`, off < 0.12, `${(off * 100).toFixed(0)}% apart`);
  }
  // pictures from where a player stands
  if (!quick) { await page.evaluate(() => { document.querySelector('#optFigures').value = 'real'; document.querySelector('#optFigures').dispatchEvent(new Event('input')); }); await page.waitForFunction(() => { window.__vt.world.sync(window.__vt.S.g, 0.03, window.__vt.S.me, { firstPerson: true, handObjs: null }); return window.__vt.world.peopleState() !== 'loading'; }, null, { timeout: 60000 }).catch(() => {}); }
  for (const mode of ['plain', 'cinematic']) {
    await page.evaluate(({ mode }) => {
      const v = window.__vt, g = v.S.g, me = v.S.me, w = v.world;
      document.querySelector('#optGraphics').value = mode; document.querySelector('#optGraphics').dispatchEvent(new Event('input'));
      me.x = v.startAt[0]; me.z = v.startAt[1]; me.y = v.startY; me.grounded = true; const yaw = 0.5; me.yaw = v.S.look.yaw = yaw; v.S.look.pitch = 0.02;
      let i = 0; for (const a of g.agents) { if (a === me) continue; const d = 2.2 + i * 2.4, side = (i % 2 ? 1 : -1) * (0.5 + i * 0.25); a.x = me.x + Math.sin(yaw) * d + Math.cos(yaw) * side; a.z = me.z + Math.cos(yaw) * d - Math.sin(yaw) * side; a.y = me.y; a.yaw = yaw + Math.PI + (i - 2) * 0.3; a.grounded = true; if (++i > 4) break; }
      w.rig.rotation.set(0, 0, 0); w.rig.position.set(me.x, me.y, me.z); w.camera.position.set(0, 1.6, 0); w.camera.rotation.set(0.02, yaw + Math.PI, 0, 'YXZ');
      for (let k = 0; k < 4; k++) w.sync(g, 0.03, me, { firstPerson: true, handObjs: null });
      w.tickGround(0.6); w.renderer.render(w.scene, w.camera); w.renderer.render(w.scene, w.camera);
    }, { mode });
    await page.screenshot({ path: out(`cine-${dark}-${mode}.png`), clip: { x: 0, y: 0, width: 1280, height: 720 } });
    const cost = await page.evaluate(() => { const w = window.__vt.world, t0 = performance.now(); for (let i = 0; i < 20; i++) w.renderer.render(w.scene, w.camera); w.renderer.getContext().finish(); return { ...w.drawCost(), ms: (performance.now() - t0) / 20 }; });
    console.log(`cost ${dark} ${mode}: ${cost.calls} draw calls, ${cost.triangles} triangles, ${cost.ms.toFixed(1)} ms a frame (software drawing)`);
  }
  await page.selectOption('#optFigures', 'simple'); await page.evaluate(() => { const v = window.__vt; v.S.paused = false; document.querySelector('#btnLeave').click(); v.adv(0.3); });
}
console.log(fieldName, JSON.stringify(rows));
ok('no errors on the page', errs.length === 0, errs.join(' | '));
await finish(browser, site, []);
