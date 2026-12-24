import { PRESETS, generateField, encodeField, decodeField, T, CELL } from '../site/fields.js';
import { compileField, createGame, stepGame, botCounts, fieldProblems, generatePlayable, surfH } from '../site/sim.js';

const GL = '.DRSBTOUMPWX';
function ascii(f, F) {
  let out = '';
  for (let z = 0; z < f.h; z++) { let row = ''; for (let x = 0; x < f.w; x++) { const c = z * f.w + x; row += f.t[c] ? GL[f.t[c]] + (f.t[c] === T.RAMP || f.t[c] === T.SLIDE ? '^>v<'[f.r[c]] : f.l[c]) : ' .'; } out += row + '\n'; }
  return out;
}
const mode = process.argv[2] || 'all';
const fields = PRESETS.map(p => p.make()).concat([generatePlayable(11), generatePlayable(222), generatePlayable(3333)]);
for (const f of fields) {
  const F = compileField(f);
  const rt = decodeField(encodeField(f));
  const same = rt.t.every((v, i) => v === f.t[i] && rt.l[i] === f.l[i] && rt.r[i] === f.r[i]);
  console.log(`\n=== ${f.name}  stats=${JSON.stringify(F.stats)} roundtrip=${same} codeLen=${encodeField(f).length}`);
  for (const p of fieldProblems(F, 8)) console.log('  problem:', p.fatal ? 'FATAL' : 'warn', p.text);
  if (mode === 'map') console.log(ascii(f, F));
  if (mode === 'map') continue;
  const res = { humans: 0, vampires: 0, sunrise: 0, timeout: 0 }; let tot = 0, stuns = 0, ghosts = 0, nan = 0, howls = 0, thanks = 0, jumps = 0, invokes = 0, bats = 0, snatches = 0, mes = 0, counts = 0, stuck = 0; const durs = [];
  const G = +process.argv[3] || 12;
  for (let s = 0; s < G; s++) {
    const g = createGame(F, { players: 8, skill: 'normal', conceal: true, sunrise: 150, botsOnly: true, hightower: false }, 1000 + s * 17);
    let tick = 0;
    while (g.phase !== 'over' && g.t < 900) {
      stepGame(g, 1 / 30, null); tick++;
      if (tick % 60 === 0) botCounts(g);
      for (const e of g.events) { if (e.type === 'stun') stuns++; if (e.type === 'ghosted') ghosts++; if (e.type === 'howl') howls++; if (e.type === 'thanks') thanks++; if (e.type === 'invoke') invokes++; if (e.type === 'bat') bats++; if (e.type === 'snatch') snatches++; if (e.type === 'mes' && e.ok) mes++; if (e.type === 'countcall') counts++; }
      g.events.length = 0;
      for (const a of g.agents) { if (!Number.isFinite(a.x + a.y + a.z)) nan++; if (a.jumped) { jumps++; a.jumped = false; } }
    }
    for (const a of g.agents) stuck += a.ai.stuckN;
    res[g.over ? g.over.result : 'timeout']++; tot += g.t; durs.push(Math.round(g.t));
  }
  console.log(`  results=${JSON.stringify(res)} avg=${(tot / G).toFixed(0)}s durs=${durs.join(',')}`);
  console.log(`  per game: howls=${(howls / G).toFixed(1)} stakings=${(thanks / G).toFixed(1)} stuns=${(stuns / G).toFixed(1)} jumps=${(jumps / G).toFixed(1)} invokes=${(invokes / G).toFixed(1)} bats=${(bats / G).toFixed(1)} snatch=${(snatches / G).toFixed(1)} mes=${(mes / G).toFixed(1)} counts=${(counts / G).toFixed(1)} ghosts=${ghosts} stuckEvents=${(stuck / G).toFixed(1)} nan=${nan}`);
}
