// All the browser tests:  npm run test:browser   or some of them:  npm run test:browser -- ui touch
// Two at a time (JOBS=n for another number). `mp` needs nats-server: on the PATH, or named by NATS; without one it is left out,
// unless STRICT is set, as it is in the workflow, where a test that cannot run is a failure.
import { spawn, spawnSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { repo } from './browser.mjs';
const ALL = ['ui', 'speech', 'castui', 'phone', 'touch', 'beds', 'cine', 'mp'], want = process.argv.slice(2);
const odd = want.filter(t => !ALL.includes(t)); if (odd.length) { console.error(`no such test: ${odd.join(', ')}. There are: ${ALL.join(', ')}`); process.exit(2); }
const todo = want.length ? want : [...ALL], results = [];
const OUT = process.env.OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'vt-test-'));
let relay = null;
if (todo.includes('mp')) {
  const nats = process.env.NATS || 'nats-server';
  if (spawnSync(nats, ['--version']).error) { console.log(`mp: no nats-server here, ${process.env.STRICT ? 'and it was asked for' : 'so it is left out'}`); todo.splice(todo.indexOf('mp'), 1); if (process.env.STRICT) results.push(['mp', 1, 0]); }
  else { relay = spawn(nats, ['-c', path.join(repo, 'test/nats.conf')], { stdio: 'ignore' }); await new Promise(r => setTimeout(r, 500)); }
}
const one = t => new Promise(done => {
  const t0 = Date.now(), k = spawn(process.execPath, [`test/${t}.mjs`], { cwd: repo, env: { ...process.env, OUT: path.join(OUT, t) } }); let said = '';
  const stop = setTimeout(() => { said += '\nstopped: it took more than five minutes'; k.kill('SIGKILL'); }, 300000);
  k.stdout.on('data', d => { said += d; }); k.stderr.on('data', d => { said += d; });
  k.on('close', code => { clearTimeout(stop); console.log(`\n======== ${t} ========\n${said.trimEnd()}`); results.push([t, code ?? 1, Date.now() - t0]); done(); });
});
await Promise.all(Array.from({ length: Math.max(1, +process.env.JOBS || 2) }, async () => { for (let t; (t = todo.shift());) await one(t); }));
if (relay) relay.kill();
console.log(`\npictures: ${OUT}`);
for (const [t, code, ms] of results) console.log(`${code ? 'FAILED' : 'passed'}  ${t}  ${Math.round(ms / 1000)} s`);
process.exit(results.some(r => r[1]) ? 1 : 0);
