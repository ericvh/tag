// What the browser tests share: a browser, the game's page on a free port, and somewhere to put pictures.
//   PLAYWRIGHT  another copy of Playwright to use (the path to its index.mjs)
//   CHROME      another browser to use; otherwise the one Playwright installed (npx playwright install chromium)
//   OUT         where pictures and files go; otherwise a new folder in the system's temporary place
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

export const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const playwright = process.env.PLAYWRIGHT ? await import(process.env.PLAYWRIGHT) : createRequire(import.meta.url)('playwright');
const GL = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'];
export const FAKE_MIC = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'];
export const launch = (extra = []) => playwright.chromium.launch({ executablePath: process.env.CHROME || undefined, args: [...GL, ...extra] });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png' };
// The page as GitHub Pages would serve it, on whatever port is free. Gives { url, close }.
export async function serve() {
  const root = path.join(repo, 'site');
  const srv = http.createServer((q, r) => {
    const f = path.join(root, q.url === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0]));
    fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); r.end(d); } });
  });
  await new Promise((yes, no) => { srv.once('error', no); srv.listen(0, '127.0.0.1', yes); });
  return { url: `http://localhost:${srv.address().port}/`, close: () => { srv.closeAllConnections?.(); srv.close(); } };
}

// The libraries come from node_modules and not the network, and the typefaces are left out.
const cors = { 'access-control-allow-origin': '*' };
export async function offline(page) {
  // These tests keep time by the clock, and a machine with no graphics card draws the cinematic look's shadows too slowly for
  // that. So they start in Plain, unless a test has chosen otherwise. test/cine.mjs is the one that tests Cinematic.
  await page.addInitScript(() => { try { if (!localStorage.getItem('vt.opts')) localStorage.setItem('vt.opts', JSON.stringify({ graphics: 'plain' })); } catch { /* no storage */ } });
  await page.route('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js', r => r.fulfill({ path: path.join(repo, 'node_modules/three/build/three.module.js'), contentType: 'text/javascript', headers: cors }));
  await page.route('https://cdn.jsdelivr.net/npm/nats.ws@1.30.3/esm/nats.js', r => r.fulfill({ path: path.join(repo, 'node_modules/nats.ws/esm/nats.js'), contentType: 'text/javascript', headers: cors }));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
}

let folder = '';
export function out(name) {
  if (!folder) { folder = process.env.OUT ? path.resolve(process.env.OUT) : fs.mkdtempSync(path.join(os.tmpdir(), 'vt-test-')); fs.mkdirSync(folder, { recursive: true }); console.log(`pictures: ${folder}`); }
  return path.join(folder, name);
}

export const tally = { pass: 0, fail: 0 };
export function ok(name, good, more = '') {
  if (good) tally.pass++; else tally.fail++;
  console.log((good ? 'PASS ' : 'FAIL ') + name + (more !== '' && more !== undefined ? '  ' + (typeof more === 'string' ? more : JSON.stringify(more)) : ''));
}
// The last thing a test does: say how it went, tidy up, and leave with a code that says so too.
export async function finish(browser, site, errs = []) {
  console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'no page errors');
  console.log(`\n${tally.pass} passed, ${tally.fail} failed`);
  await browser.close(); site.close();
  process.exit(tally.fail || errs.length ? 1 : 0);
}
