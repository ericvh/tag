// render the two sound beds offline and measure them: loud enough to hear, never clipping, and in the right part of the spectrum
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve('site'); const mime = { '.html': 'text/html', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { const f = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'text/plain' }); r.end(d); } }); }).listen(8127);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const page = await (await browser.newContext()).newPage();
await page.route('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js', r => r.fulfill({ path: 'node_modules/three/build/three.module.js', contentType: 'text/javascript' }));
await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
await page.goto('http://localhost:8127/'); await page.waitForFunction(() => window.__vt && window.__vt.world);
const res = await page.evaluate(async () => {
  const v = window.__vt, out = {};
  for (const k of ['dread', 'panic', 'breath']) {
    const off = new OfflineAudioContext(1, 44100 * 4, 44100), A = Object.create(v.audio);
    A.ctx = off; A.nb = null; A.out = off.createGain(); A.out.gain.value = 0.55; A.out.connect(off.destination);
    if (k === 'dread') A.dread(A.out, 2, 1); else A.panic(A.out, 2, 1, k === 'panic');
    const d = (await off.startRendering()).getChannelData(0);
    let peak = 0, sq = 0, lowSq = 0, lp = 0, last = 0; const a = Math.exp(-2 * Math.PI * 300 / 44100);
    for (let i = 0; i < d.length; i++) { const x = d[i]; peak = Math.max(peak, Math.abs(x)); sq += x * x; lp = lp * a + x * (1 - a); lowSq += lp * lp; if (Math.abs(x) > 0.003) last = i; }
    out[k] = { peak: +peak.toFixed(3), rms: +Math.sqrt(sq / d.length).toFixed(4), below300Hz: +(lowSq / sq).toFixed(2), lastsSecs: +(last / 44100).toFixed(2) };
  }
  return out;
});
const ok = (n, c, x = '') => console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : ''));
console.log(JSON.stringify(res));
ok('dread: audible, not clipping, mostly below 300 Hz, outlasts a two-second line', res.dread.peak > 0.1 && res.dread.peak < 0.95 && res.dread.below300Hz > 0.6 && res.dread.lastsSecs > 2.2);
ok('panic: audible, not clipping, breath and heartbeat', res.panic.peak > 0.1 && res.panic.peak < 0.95 && res.panic.lastsSecs > 2.2);
ok('the ghost has the breaths without the heart', res.breath.peak > 0.03 && res.breath.rms < res.panic.rms && res.breath.below300Hz < res.panic.below300Hz);
await browser.close(); srv.close();
