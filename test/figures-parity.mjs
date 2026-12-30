// The figures the native game builds for itself (native/world/figure_parts.gd) against the web game's own,
// part by part: the cast, the strangers, and a few hundred made-up looks.   node test/figures-parity.mjs /path/to/godot
// Needs a browser, as test/export-figures.mjs does.
import { execFileSync } from 'node:child_process';
import { TEAMS } from '../site/teams.js';
import { cleanLook, HAIR, OUTFITS, LEGS, BEARDS, CREATURES, EMBLEMS } from '../site/cast.js';
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright').catch(() => import('/opt/npm-tools/node_modules/playwright/index.mjs'));
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve('site'); const mime = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); }).listen(8152);
const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
const browser = await chromium.launch({ executablePath: chrome, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const page = await browser.newPage();
page.on('pageerror', e => { console.error('PAGEERROR', e.message); process.exitCode = 1; });
if (fs.existsSync('node_modules/three/build/three.module.js')) await page.route('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js', r => r.fulfill({ path: 'node_modules/three/build/three.module.js', contentType: 'text/javascript' }));
await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
await page.goto('http://localhost:8152/'); await page.waitForFunction(() => window.__vt && window.__vt.world);
const godot = process.argv[2]; if (!godot) { console.error('give the path to the Godot binary'); process.exit(2); }
let s = 7; const r = n => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; }, id = l => l[r(l.length)][0];
const asks = TEAMS.flatMap(t => t.members.map((m, i) => ({ look: cleanLook(m.look), num: i + 1 })));
for (let n = 1; n <= 99; n++) asks.push({ look: null, num: n });
for (let i = 0; i < 400; i++) asks.push({ num: 1 + r(99), look: cleanLook({ sex: r(2) ? 'f' : 'm', height: 140 + r(66), weight: 38 + r(103), skin: r(9), hair: HAIR[i % HAIR.length][0], hairColor: r(12), outfit: id(OUTFITS), legs: id(LEGS), glasses: !r(3), beard: id(BEARDS), cape: !r(3), mask: !r(3), streamers: !r(3), shield: r(3) ? '' : 'NO ENTRY', creature: r(4) ? 'none' : id(CREATURES), fur: r(10), logo: { kind: ['none', 'emblem', 'text'][r(3)], emblem: id(EMBLEMS), text: 'NIGHT SHIFT' } }) });
const web = await page.evaluate(asks => { const w = window.__vt.world; w.renderer.setAnimationLoop(null); return asks.map(a => w.exportFigure(a.look, a.num)); }, asks);
await browser.close(); srv.close();
fs.writeFileSync('/tmp/vt-looks.json', JSON.stringify(asks));
execFileSync(godot, ['--headless', '--xr-mode', 'off', '--path', 'native', '--script', 'tests/figures_dump.gd', '--', '/tmp/vt-looks.json', '/tmp/vt-figures.json'], { stdio: ['ignore', 'ignore', 'inherit'], timeout: 60000 });
const nat = JSON.parse(fs.readFileSync('/tmp/vt-figures.json', 'utf8')); let bad = 0, parts = 0;
const near = (a, b) => Math.abs(a - b) <= 0.00011;
function differs(a, b, at) {
  if ((a.name || '') !== (b.name || '') || (a.mat || '') !== (b.mat || '')) return `${at}: ${a.name}/${a.mat} is ${b.name}/${b.mat}`;
  for (const k of ['p', 'r', 's']) if (a[k].some((v, i) => !near(v, b[k][i]))) return `${at}.${k}: ${a[k]} is ${b[k]}`;
  if ((a.text || '') !== (b.text || '') || JSON.stringify(a.wrap || 0) !== JSON.stringify(b.wrap || 0)) return `${at}: words or cloth`;
  const pa = a.parts || [], pb = b.parts || []; if (pa.length !== pb.length) return `${at}: ${pa.length} parts, not ${pb.length}`;
  for (let i = 0; i < pa.length; i++) { parts++; if (pa[i].some((v, k) => (k === 0 ? v !== pb[i][k] : k === 1 ? v !== pb[i][k] : !near(v, pb[i][k])))) return `${at} part ${i}: ${pa[i]} is ${pb[i]}`; }
  const ca = a.c || [], cb = b.c || []; if (ca.length !== cb.length) return `${at}: ${ca.length} children, not ${cb.length}`;
  for (let i = 0; i < ca.length; i++) { const d = differs(ca[i], cb[i], `${at}>${ca[i].name || ca[i].mat || i}`); if (d) return d; }
  return '';
}
web.forEach((f, i) => { const d = differs(f.tree, nat[i].tree, 'g'); if (d && bad++ < 8) console.log(`figure ${i} ${JSON.stringify(asks[i].look && { o: asks[i].look.outfit, h: asks[i].look.hair, l: asks[i].look.legs, c: asks[i].look.creature })}\n  ${d}`); });
console.log(`${web.length} figures, ${parts} parts compared: ${bad ? bad + ' differ' : 'all the same'}`); process.exit(bad ? 1 : 0);
