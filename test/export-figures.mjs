// Writes native/data/figures.json: the shapes the figures are made of, and each figure (the cast that
// comes with the game, and the strangers a game can deal) as the web game builds it. The native
// game puts them back together from this, so the two look the same. Needs a browser, because the
// figure builder lives in the page:  node test/export-figures.mjs
// Playwright: `npm i -D playwright` in the repository, or point PLAYWRIGHT at its index.mjs. CHROME can name a browser to use.
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright').catch(() => import('/opt/npm-tools/node_modules/playwright/index.mjs'));
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve('site'); const mime = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); }).listen(8151);
const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
const browser = await chromium.launch({ executablePath: chrome, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const page = await browser.newPage();
page.on('pageerror', e => { console.error('PAGEERROR', e.message); process.exitCode = 1; });
if (fs.existsSync('node_modules/three/build/three.module.js')) await page.route('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js', r => r.fulfill({ path: 'node_modules/three/build/three.module.js', contentType: 'text/javascript' }));
await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
await page.goto('http://localhost:8151/'); await page.waitForFunction(() => window.__vt && window.__vt.world);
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
await browser.close(); srv.close();
