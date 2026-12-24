// print a field as text: test/map.mjs <preset id | seed>
import { PRESETS, T, U, generateField } from '../site/fields.js';
import { compileField, generatePlayable } from '../site/sim.js';
const arg = process.argv[2] || 'mecca';
const p = PRESETS.find(q => q.id === arg);
const f = p ? p.make() : (process.argv[3] ? generateField(+arg) : generatePlayable(+arg));
const F = compileField(f);
const G = ' DRSBTOUbsW~NM';
const sealed = new Set(F.nodes.filter(n => n.under && (!n.open || n.comp !== F.mainComp)).map(n => n.c + ':' + n.k));
for (const mode of ['top', 'low', 'up']) {
  console.log('--- ' + mode);
  for (let z = 0; z < f.h; z++) {
    let row = '';
    for (let x = 0; x < f.w; x++) {
      const c = z * f.w + x;
      if (mode === 'top') row += f.t[c] ? G[f.t[c]] + f.l[c] : ' .';
      else {
        const fl = F.fl[c], bit = mode === 'low' ? U.LOWER : U.UPPER;
        const k = !fl ? -1 : mode === 'low' ? ((f.u[c] & U.LOWER) ? 0 : -1) : ((f.u[c] & U.UPPER) && f.l[c] >= 4 ? fl.length - 1 : -1);
        const room = k < 0 ? 0 : F.ct[c][k] - 0.12 - fl[k];
        row += k < 0 ? (f.t[c] ? ' :' : ' .') : (F.hatch[c] ? 'H' : sealed.has(c + ':' + k) ? 'X' : '#') + (room >= 1.7 ? 's' : room >= 1.0 ? 'c' : 'b');
      }
    }
    console.log(row);
  }
}
console.log(JSON.stringify(F.stats));
