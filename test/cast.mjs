// The cast: cleaners, codes, default looks, and looks carried into a game.
import { lookFor, cleanLook, cleanLines, cleanCharacter, cleanCast, encodeCast, decodeCast, publicCharacter, variants, LINES, LINE, clipKey, feet, pounds, newCharacter, LIMITS, HAIR } from '../site/cast.js';
import { PRESETS } from '../site/fields.js';
import { compileField, createGame, stepGame } from '../site/sim.js';
import { encodeStart, makeGuestGame } from '../site/net.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('PASS', m); } else { fail++; console.log('FAIL', m); } };

// default looks: the same every time, a mix of women and men
{ const a = lookFor(7), b = lookFor(7); ok(JSON.stringify(a) === JSON.stringify(b), 'a number always gets the same look');
  let f = 0; for (let n = 1; n <= 99; n++) if (lookFor(n).sex === 'f') f++; ok(f > 35 && f < 65, `about half women (${f} of 99)`);
  let bad = 0; for (let n = 1; n <= 99; n++) { const l = lookFor(n); if (JSON.stringify(cleanLook(l)) !== JSON.stringify(l)) bad++; } ok(bad === 0, 'every default look is already clean'); }
// the finer points of realistic people: cleaned, optional, and carried in codes
{ const l = cleanLook({ fine: { age: 900, muscle: NaN, eyes: 'blue', hair: '../x', hairColor: 'red', shoeColor: '#aa0000', face: { jaw: -400, __proto__x: 5, noseWidth: '7', chinWidth: 12.4 }, bogus: 1 } });
  ok(JSON.stringify(l.fine) === JSON.stringify({ age: 85, shoeColor: '#aa0000', eyes: 'blue', face: { jaw: -100, chinWidth: 12 } }), 'finer points are kept within limits and the rest is dropped');
  ok(!('fine' in cleanLook({})) && !('fine' in cleanLook({ fine: { nope: 1 } })) && JSON.stringify(cleanLook(l)) === JSON.stringify(l), 'and left out when there are none');
  const old = cleanLook({ height: 170, weight: 60 }); ok(old.face >= 0 && old.face < 1000 && cleanLook({ ...old, height: 190 }).face === old.face, 'someone made before faces is given one and keeps it when they change');
  const c = newCharacter('Fay', l), back = decodeCast(encodeCast([c])); ok(JSON.stringify(back[0].look) === JSON.stringify(l) && publicCharacter(c).look.fine.eyes === 'blue', 'a cast code and the other players get them'); }
// cleaners refuse nonsense
{ const l = cleanLook({ sex: 'x', height: 900, weight: -4, skin: 99, hair: '<script>', outfit: 'cape', legs: 7, logo: { kind: 'image', img: 'javascript:alert(1)', text: 'x'.repeat(99), emblem: 'swoosh' } });
  ok(l.sex === 'm' && l.height === LIMITS.height[1] && l.weight === LIMITS.weight[0] && l.skin === 8, 'out-of-range build is clamped');
  ok(HAIR.some(h => h[0] === l.hair) && l.outfit === 'tee' && l.legs === 'jeans', 'unknown styles fall back');
  ok(l.logo.kind === 'none' && l.logo.img === '' && l.logo.text.length === 28 && l.logo.emblem === 'moon', 'a picture that is not a small image is dropped');
  const good = 'data:image/png;base64,' + 'A'.repeat(400); ok(cleanLook({ logo: { kind: 'image', img: good } }).logo.img === good, 'a small PNG is kept');
  ok(cleanLook({ logo: { kind: 'image', img: 'data:image/svg+xml;base64,AAAA' } }).logo.kind === 'none', 'no SVG pictures');
  const ln = cleanLines({ gotWeapon: ['  Mine!  ', '', 'a<b>c', 'x'.repeat(200), 'five'], call: ['Nope'], bogus: ['x'], tagged: 'not a list' });
  ok(ln.gotWeapon.length === 3 && ln.gotWeapon[0] === 'Mine!' && !/[<>]/.test(ln.gotWeapon[1]) && ln.gotWeapon[2].length === 90, 'lines are trimmed, capped at three and 90 characters');
  ok(!('call' in ln) && !('bogus' in ln) && !('tagged' in ln), 'rule calls cannot be rewritten; unknown keys are dropped');
  const c = cleanCharacter({ name: '  <b>Vlad~the~Very~Long~Named~One', me: 1, prompt: 'p'.repeat(5000), id: '../../x' }, true);
  ok(c.name.length <= 18 && !/[<>~]/.test(c.name) && c.prompt.length === 1200 && /^c[a-z0-9]+$/.test(c.id), 'names, prompts and ids are made safe');
  const cast = cleanCast(Array.from({ length: 20 }, (_, i) => ({ name: 'P' + i, me: true })));
  ok(cast.length === 14 && cast.filter(x => x.me).length === 1, 'fourteen at most, and only one of them is me'); }
// lines
{ const ch = newCharacter('Ann'); ch.lines = { tagged: ['Shh.', 'Mine now.'] };
  ok(variants(ch, 'tagged').length === 2 && variants(ch, 'staked')[0] === LINE.staked.text[0] && variants(ch, 'call')[0] === 'The game is afoot!', 'own lines where written, stock ones elsewhere, rule calls fixed');
  ok(LINES.filter(l => l.fixed).every(l => typeof l.text === 'string') && LINES.filter(l => !l.fixed).every(l => Array.isArray(l.text)), 'line table is well formed');
  ok(clipKey('cab', 'tagged', 1) === 'cab:tagged:1' && feet(183) === '6 ft 0 in' && pounds(70) === '154 lb', 'keys and units'); }
// codes
{ const a = newCharacter('Ann', lookFor(4)); a.me = true; a.prompt = 'Dry. Says "chief" a lot — and “quotes”.'; a.lines = { tagged: ['Welcome, chief.'] };
  const b = newCharacter('Björn', lookFor(9)); b.look.logo = { kind: 'text', emblem: 'bat', text: 'NIGHT ✦ SHIFT', img: '' };
  const code = encodeCast([a, b]), back = decodeCast(code);
  ok(code.startsWith('VTC1~') && back.length === 2 && back[0].name === 'Ann' && back[0].me && back[1].name === 'Björn', 'a cast code comes back with the same people');
  ok(back[0].prompt === a.prompt && back[0].lines.tagged[0] === 'Welcome, chief.' && JSON.stringify(back[1].look) === JSON.stringify(b.look), 'with the same descriptions, lines and looks');
  ok(back[0].id !== a.id, 'loaded people get ids of their own, so recordings never cross over');
  let threw = 0; for (const bad of ['', 'VT2~abc', 'VTC1~!!!', 'VTC1~' + Buffer.from('{"a":1}').toString('base64url')]) { try { decodeCast(bad); } catch { threw++; } } ok(threw === 4, 'bad codes are refused');
  const big = newCharacter('Pic'); big.look.logo = { kind: 'image', emblem: 'moon', text: '', img: 'data:image/png;base64,' + 'A'.repeat(30000) };
  ok(publicCharacter(big).look.logo.img === '' && !('prompt' in publicCharacter(big)) && !('id' in publicCharacter(big)), 'what is sent to other players leaves out the description, the id and big pictures'); }
// into a game
{ const F = compileField(PRESETS[0].make()), looks = [lookFor(3), null, lookFor(8)], names = ['Me', '', 'Ann'];
  const g = createGame(F, { players: 6, names, looks, skill: 'normal', conceal: true, sunrise: 120 }, 5);
  ok(g.agents[0].look === looks[0] && g.agents[1].look === null && g.agents[2].look === looks[2] && g.agents[2].name === 'Ann', 'looks and names reach the players');
  for (let i = 0; i < 600; i++) stepGame(g, 1 / 60, {}); ok(g.agents.every(a => Number.isFinite(a.x)), 'and the game runs as before');
  const msg = JSON.parse(JSON.stringify(encodeStart(g, 'VT2~x', { h: 0 }, [{ look: looks[0], lines: {} }, 0, { look: looks[2], lines: { tagged: ['Hi.'] } }, 0, 0, 0])));
  const gg = makeGuestGame(F, msg, 1);
  ok(msg.cast[2].lines.tagged[0] === 'Hi.' && msg.cast[1] === 0 && gg.agents[2].name === 'Ann', 'the start message carries who everyone is'); }
// groups, and the cast that comes with the game
{ const { TEAMS } = await import('../site/teams.js'); const { restoreTeam, groupsOf, inGroup, GROUP_SIZE, MAX_GROUPS, LINES: LN } = await import('../site/cast.js');
  const t = TEAMS[0], cast = restoreTeam([], t.name);
  ok(t.name === 'Team Fiasco' && cast.length === t.members.length && cast.every(c => c.group === 'Team Fiasco' && !c.me), 'Team Fiasco comes as a group, nobody in it marked as me');
  ok(cast.every((c, i) => c.id === t.members[i].id && c.name === t.members[i].name && JSON.stringify(c.look) === JSON.stringify(cleanLook(t.members[i].look)) && JSON.stringify(c.lines) === JSON.stringify(t.members[i].lines) && c.prompt === t.members[i].prompt), 'its people survive cleaning unchanged: ids, names, looks, descriptions and every line');
  ok(cast.every(c => LN.filter(l => !l.fixed && !l.optional).every(l => (c.lines[l.key] || []).length >= 1)), 'each of them has a line for every in-character moment');
  const by = Object.fromEntries(cast.map(c => [c.name, c]));
  ok(!by['Heroic Nude'].look.cape && by['Heroic Nude'].look.outfit === 'none' && by['Buck Naked'].lines.turned[0] === 'Bite me.' && cast.filter(c => c.lines.turned).length === 1 && variants(by['Earthquake'], 'turned').length === 0, 'Heroic Nude has no cape; Buck Naked alone has something to say in place of the howl');
  { const { fixTeam } = await import('../site/cast.js'); const old = restoreTeam([], t.name); const h = old.find(c => c.id === 'tfheroicnude'), b = old.find(c => c.id === 'tfbucknaked'), e = old.find(c => c.id === 'tfearthquake'); h.look.cape = true; h.look.height = 150; delete b.lines.turned; b.me = true; e.name = 'Quake';
    const sp = old.find(c => c.id === 'tfstupidprick'), od = old.find(c => c.id === 'tfoverdresser'); sp.look.hairColor = 3; od.look.hairColor = 9;
    const fixed = fixTeam(old.filter(c => c.id !== 'tfbear' && c.id !== 'tfmasterbo'), t, 1), g = id => fixed.find(c => c.id === id);
    ok(!g('tfheroicnude').look.cape && g('tfheroicnude').look.height === 150 && g('tfbucknaked').lines.turned[0] === 'Bite me.' && g('tfbucknaked').me && g('tfearthquake').name === 'Quake' && g('tfstupidprick').look.hairColor === 5 && g('tfoverdresser').look.hairColor === 9 && g('tfbear') && !g('tfmasterbo') && fixTeam(old, t, 2).length === old.length, 'a copy made before these corrections gets them, and keeps its own changes'); }
  const less = cast.filter(c => c.name !== 'Cardinal Fang'); less[0].name = 'Renamed'; const back = restoreTeam(less, t.name);
  ok(back.length === cast.length && back.some(c => c.name === 'Cardinal Fang') && back[0].name === 'Renamed', 'restoring brings back only the missing and leaves edits alone');
  const many = []; for (let g = 0; g < 10; g++) for (let i = 0; i < 16; i++) many.push({ name: 'P' + i, group: 'G' + g, me: true });
  const c2 = cleanCast(many);
  ok(groupsOf(c2).length === MAX_GROUPS + 1 && groupsOf(c2)[0] === '' && inGroup(c2, 'G0').length === GROUP_SIZE && inGroup(c2, 'G9').length === 0, 'fourteen to a group and eight groups at most');
  ok(groupsOf(c2).slice(1).every(g => inGroup(c2, g).filter(c => c.me).length === 1), 'one me in each group');
  const code = encodeCast(inGroup(cast, 'Team Fiasco')), d = decodeCast(code);
  ok(d.length === cast.length && d.every(c => c.group === 'Team Fiasco') && d[1].look.shield === 'CENSORED', 'a cast code keeps the group'); }
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
