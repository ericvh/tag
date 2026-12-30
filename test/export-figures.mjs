// Writes native/data/figures.json: the shapes the figures are made of, and each figure (the cast that
// comes with the game, and the strangers a game can deal) as the web game builds it. The native
// game puts them back together from this, so the two look the same. Needs a browser, because the
// figure builder lives in the page:  node test/export-figures.mjs
// Playwright: `npm i -D playwright` in the repository, or point PLAYWRIGHT at its index.mjs. CHROME can name a browser to use.
import { launch, serve, offline, playwright } from './browser.mjs';
import fs from 'node:fs';
const site = await serve();
const browser = await launch();
const page = await browser.newPage();
page.on('pageerror', e => { console.error('PAGEERROR', e.message); process.exitCode = 1; });
await offline(page);
await page.goto(site.url); await page.waitForFunction(() => window.__vt && window.__vt.world);
const out = await page.evaluate(async () => {
  const { TEAMS } = await import('/teams.js'), { cleanLook } = await import('/cast.js'), w = window.__vt.world;
  w.renderer.setAnimationLoop(null);
  const figures = {}, strangers = [null];
  for (const t of TEAMS) t.members.forEach((m, i) => { figures[m.id] = w.exportFigure(cleanLook(m.look), i + 1); });
  for (let n = 1; n <= 14; n++) strangers.push(w.exportFigure(null, n));
  return { shapes: w.exportShapes(), figures, strangers };
});
fs.writeFileSync('native/data/figures.json', JSON.stringify(out));
// the shirt emblems, drawn by the web game, for the looks people make on the headset
const emblems = await page.evaluate(async () => { const { drawLogo, EMBLEMS } = await import('/cast.js'); return Object.fromEntries(EMBLEMS.map(([k]) => [k, drawLogo({ kind: 'emblem', emblem: k }).toDataURL('image/png')])); });
fs.writeFileSync('native/data/emblems.json', JSON.stringify(emblems));
const parts = t => (t.parts ? t.parts.length : 0) + (t.c || []).reduce((s, c) => s + parts(c), 0);
console.log(`shapes: ${Object.keys(out.shapes).join(' ')}`);
console.log(`figures: ${Object.keys(out.figures).length} cast, ${out.strangers.length - 1} strangers; ${Object.values(out.figures).reduce((s, f) => s + parts(f.tree), 0)} parts in the cast; ${(fs.statSync('native/data/figures.json').size / 1024) | 0} KB`);
await browser.close(); site.close();
