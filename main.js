// main.js — the page: options, the field designer, input from keyboard, touch
// and WebXR controllers, the HUD, sound, and the frame loop that ties the
// simulation (sim.js) to the picture (world.js).

import { createWorld, THREE } from './world.js';
import { PRESETS, PIECES, T, U, GW, GH, CELL, LVL, MAXL, blankField, cloneField, setCell, setUnder, canHaveCatacomb, encodeField, decodeField } from './fields.js';
import { compileField, createGame, stepGame, movePlayer, handTouch, botCounts, fieldProblems, generatePlayable, functional, batLanding, nearestWood, cellAt, cellX, cellZ, PICKUP, POST_EYE, CALL_T } from './sim.js';
import { joinRoom, cleanRoom, randomRoom, encodeStart, encodeSnap, makeGuestGame, applySnap, guestTick } from './net.js';
import { createVoice, DEFAULT_ICE } from './voice.js';
import { LINE, variants, clipKey, publicCharacter, cleanCharacter } from './cast.js';
import { initCast } from './castui.js';

const $ = id => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
};
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
const PLAYER_SPEED = 3.5, STEP_DT = 1 / 60;

const S = {
  field: null, F: null, problems: [], source: 'castle',
  opts: { players: 8, startAs: 'deal', skill: 'normal', conceal: true, sunrise: 120, hightower: false, ground: 'mulch', dark: 'dark', speech: true },
  mode: 'preview', g: null, me: null, paused: false, tab: 'game',
  tool: { t: T.DECK, l: 1, r: 0, erase: false, under: 0 }, digging: true, woodT: null, undo: [], slots: [],
  orbit: { yaw: 0.5, pitch: 0.55, dist: 31, auto: true },
  look: { yaw: 0, pitch: 0 }, keys: new Set(), pending: {}, hold: { shield: false, run: false }, sneak: false,
  touchUI: false, stick: { id: null, x0: 0, y0: 0, x: 0, y: 0 }, lookPtr: { id: null, x: 0, y: 0, moved: 0 },
  net: null, voice: null, seatOf: {}, ear: { x: 0, y: 1.6, z: 0 }, needCard: false,
  cast: [], clips: new Map(), castSel: null, castGroup: '', castPlay: '', chars: [], lineT: new Map(), castOrbit: { yaw: 0.45, pitch: 0.08, dist: 2.5 }, castClose: false,
  howls: 0, logLines: [], bannerUntil: 0, acc: 0, last: 0, countLine: '', batAim: 0, batT: 0, stepT: new Map(), botT: 0,
};
let world = null, castUI = null;

// =============================== sound ===============================

const audio = {
  ctx: null, out: null,
  init() {
    if (!this.ctx) {
      try { const AC = window.AudioContext || window.webkitAudioContext; this.ctx = new AC(); this.out = this.ctx.createGain(); this.out.gain.value = 0.55; this.out.connect(this.ctx.destination); } catch { this.ctx = null; }
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  },
  at(x, y, z) {
    const p = this.ctx.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 3; p.rolloffFactor = 1.1; p.maxDistance = 70;
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; } else p.setPosition(x, y, z);
    p.connect(this.out); return p;
  },
  listen(px, py, pz, fx, fz) {
    if (!this.ctx) return; const l = this.ctx.listener;
    if (l.positionX) { l.positionX.value = px; l.positionY.value = py; l.positionZ.value = pz; l.forwardX.value = fx; l.forwardY.value = 0; l.forwardZ.value = fz; l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0; }
    else { l.setPosition(px, py, pz); l.setOrientation(fx, 0, fz, 0, 1, 0); }
  },
  tone(dest, type, f0, f1, dur, vol, when = 0) {
    const c = this.ctx, t = c.currentTime + when, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.05, dur / 4)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
  },
  noise(dest, dur, vol, freq) {
    const c = this.ctx, n = Math.floor(c.sampleRate * dur), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
    const s = c.createBufferSource(); s.buffer = b; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq; const g = c.createGain(); g.gain.value = vol;
    s.connect(f); f.connect(g); g.connect(dest); s.start();
  },
  // A wolf's howl: a nearly pure tone that climbs, holds with a slow waver, then sags away, with breath behind it.
  howl(x, y, z) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, p = this.at(x, y, z), dur = 3.6, base = 0.92 + Math.random() * 0.2;
    const env = c.createGain(); env.connect(p);
    env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(0.5, t + 0.35); env.gain.linearRampToValueAtTime(1.0, t + 0.9); env.gain.setValueAtTime(1.0, t + 2.1); env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    // throat: soften the buzz and give it an "oo" then "ow" shape
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(700, t); lp.frequency.linearRampToValueAtTime(1500, t + 1.0); lp.frequency.linearRampToValueAtTime(900, t + dur); lp.Q.value = 0.7;
    const f1 = c.createBiquadFilter(); f1.type = 'peaking'; f1.frequency.value = 520; f1.Q.value = 2.5; f1.gain.value = 7;
    lp.connect(f1); f1.connect(env);
    const pitch = [[0, 175], [0.5, 330], [0.95, 425], [1.5, 440], [2.1, 452], [2.7, 380], [3.2, 270], [dur, 205]];
    const lfo = c.createOscillator(), lfoG = c.createGain(); lfo.frequency.value = 4.6; lfoG.gain.setValueAtTime(0, t); lfoG.gain.linearRampToValueAtTime(0, t + 1.0); lfoG.gain.linearRampToValueAtTime(5, t + 2.0); lfo.connect(lfoG); lfo.start(t); lfo.stop(t + dur + 0.1);
    for (const [mult, type, vol] of [[1, 'triangle', 0.8], [1.003, 'sawtooth', 0.16], [2, 'sine', 0.09]]) {
      const o = c.createOscillator(), g = c.createGain(); o.type = type; g.gain.value = vol;
      o.frequency.setValueAtTime(pitch[0][1] * base * mult, t);
      for (let i = 1; i < pitch.length; i++) o.frequency.linearRampToValueAtTime(pitch[i][1] * base * mult, t + pitch[i][0]);
      lfoG.connect(o.frequency); o.connect(g); g.connect(lp); o.start(t); o.stop(t + dur + 0.1);
    }
    // breath
    const n = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(); src.buffer = buf; const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 800; bp.Q.value = 1.2; const ng = c.createGain(); ng.gain.value = 0.05;
    src.connect(bp); bp.connect(ng); ng.connect(env); src.start(t); src.stop(t + dur);
  },
  thunk(x, y, z) { if (this.ctx) { const p = this.at(x, y, z); this.noise(p, 0.16, 1.2, 500); this.tone(p, 'sine', 140, 60, 0.18, 0.8); } },
  chime(x, y, z) { if (this.ctx) { const p = this.at(x, y, z); this.tone(p, 'sine', 880, 880, 1.2, 0.5); this.tone(p, 'sine', 1320, 1320, 1.0, 0.35, 0.06); this.tone(p, 'triangle', 660, 660, 1.4, 0.3, 0.02); } },
  blip(f, vol = 0.25) { if (this.ctx) this.tone(this.out, 'triangle', f, f, 0.14, vol); },
  stun() { if (this.ctx) this.tone(this.out, 'square', 320, 90, 0.5, 0.25); },
  whoosh(x, y, z) { if (this.ctx) this.noise(this.at(x, y, z), 0.5, 1.4, 1800); },
  step(x, y, z, vol) { if (this.ctx) this.noise(this.at(x, y, z), 0.07, vol, 320); },
  shout(x, y, z, reply) { if (this.ctx) { const p = this.at(x, y, z), f = reply ? 520 : 400; this.tone(p, 'sawtooth', f, f * 1.5, 0.28, 0.5); this.tone(p, 'sawtooth', f * 1.5, f * 1.2, 0.45, 0.5, 0.26); if (!reply) this.tone(p, 'sawtooth', f * 1.25, f * 1.9, 0.5, 0.5, 0.7); } },
  hiss() {                                                 // two seconds of white noise, made once
    if (!this.nb) { const c = this.ctx, b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.nb = b; }
    const s = this.ctx.createBufferSource(); s.buffer = this.nb; s.loop = true; return s;
  },
  // Under a vampire's words: a growl so low it beats against itself, a breath of hiss drawn in
  // ahead of the line, and two notes a semitone apart that sag as they fade.
  dread(dest, dur, vol = 1) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime, end = t + dur + 0.9;
    const g = c.createGain(), lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 230; lp.Q.value = 5;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.27 * vol, t + 0.3); g.gain.setValueAtTime(0.27 * vol, t + dur); g.gain.exponentialRampToValueAtTime(0.0001, end);
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 5.2; lg.gain.value = 70; lfo.connect(lg); lg.connect(lp.frequency); lfo.start(t); lfo.stop(end);
    for (const [f, type, v] of [[46.2, 'sawtooth', 0.9], [48.9, 'sawtooth', 0.9], [65.4, 'sine', 0.7], [92.5, 'triangle', 0.35]]) { const o = c.createOscillator(), og = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.94, end); og.gain.value = v; o.connect(og); og.connect(lp); o.start(t); o.stop(end); }
    lp.connect(g); g.connect(dest);
    const n = this.hiss(), bp = c.createBiquadFilter(), ng = c.createGain(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(5200, t); bp.frequency.exponentialRampToValueAtTime(2400, t + 0.55); bp.Q.value = 1.4;
    ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(0.16 * vol, t + 0.42); ng.gain.exponentialRampToValueAtTime(0.02 * vol, t + 0.75); ng.gain.exponentialRampToValueAtTime(0.0001, end);
    n.connect(bp); bp.connect(ng); ng.connect(dest); n.start(t); n.stop(end);
    for (const f of [311.1, 329.6]) { const o = c.createOscillator(), og = c.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.9, end); og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.05 * vol, t + 0.5); og.gain.exponentialRampToValueAtTime(0.0001, end); o.connect(og); og.connect(dest); o.start(t); o.stop(end); }
  },
  // Under a human's: a snatched breath, a heart going far too fast, and a shaky breath out after.
  panic(dest, dur, vol = 1, heart = true) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime;
    const breath = (at, len, f0, f1, v, shake) => { const n = this.hiss(), bp = c.createBiquadFilter(), g = c.createGain(); bp.type = 'bandpass'; bp.Q.value = 1.1; bp.frequency.setValueAtTime(f0, at); bp.frequency.exponentialRampToValueAtTime(f1, at + len);
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(v * vol, at + len * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
      if (shake) { const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = 13; lg.gain.value = v * vol * 0.6; l.connect(lg); lg.connect(g.gain); l.start(at); l.stop(at + len); }
      n.connect(bp); bp.connect(g); g.connect(dest); n.start(at); n.stop(at + len + 0.05); };
    breath(t, 0.24, 600, 2600, 0.7, false);
    breath(t + dur + 0.1, 0.5, 2000, 900, 0.34, true);
    if (heart) for (let b = t + 0.12; b < t + dur + 0.7; b += 0.35) { this.tone(dest, 'sine', 72, 44, 0.1, 0.6 * vol, b - t); this.tone(dest, 'sine', 62, 40, 0.09, 0.4 * vol, b - t + 0.13); }
  },
  gameOn() { if (this.ctx) { this.tone(this.out, 'triangle', 392, 392, 0.2, 0.3); this.tone(this.out, 'triangle', 587, 587, 0.35, 0.3, 0.18); } },
};

// =============================== spoken lines ===============================
// The things players say out loud are spoken, not beeped. Inside Claude that is Claude's
// own text-to-speech; anywhere else it is the browser's. If neither is there, the caller
// falls back to the old tones. One line at a time: a short queue, and stale lines are dropped.

// What the two speech engines let a page control is small: which voice, how fast, and (in the
// browser's own engine) how high. Neither has a setting for menace or fear. So a line is "acted"
// three ways at once: how it is cut up and paced (a vampire lets each word drop, with a pause before
// the last; a human blurts, stammers the first word and gets faster and higher), which voice and
// pitch it gets, and a bed of sound under it (audio.dread, audio.panic) placed where the speaker is.
// A vampire only ever sounds like one on lines that already give the game away: powers, and a
// vampire count. Everything anyone might say is in the human voice, so a voice tells you nothing new.
const SAY = {
  // style: { voice for Claude speech, [rate first, rate last], browser [pitch first, pitch last], browser [rate first, rate last], pause between pieces (ms), bed }
  price: { voice: 'rounded', rate: [0.78, 0.7], pitch: [0.32, 0.12], srate: [0.74, 0.62], gap: 520, bed: 'dread' },
  vamp: { voice: 'rounded', rate: [0.8, 0.7], pitch: [0.28, 0.02], srate: [0.8, 0.6], gap: 380, bed: 'dread' },
  human: { voice: null, rate: [1.5, 1.38], pitch: [1.65, 1.95], srate: [1.55, 1.35], gap: 60, bed: 'panic' },
  ghost: { voice: 'airy', rate: [1.2, 0.85], pitch: [1.8, 1.45], srate: [1.2, 0.8], gap: 220, bed: 'breath' },
  hero: { voice: 'buttery', rate: [0.95, 0.95], pitch: [0.95, 0.95], srate: [0.95, 0.95], gap: 0 },
  scream: { voice: 'glassy', rate: [1.3, 1.3], pitch: [1.7, 1.7], srate: [1.3, 1.3], gap: 0 },
  plain: { voice: null, rate: [1.15, 1.15], pitch: null, srate: [1.15, 1.15], gap: 0 },
};
// How particular lines are cut up. Anything not listed: a vampire's line is split before its last
// word, a human's has its first word blurted ahead of it.
const CUTS = {
  'The game, is afoot!': ['The game', 'is afoot.'],
  'Throw it.': ['Throw', 'it.'], 'Bat!': ['Bat.'], 'Snatch!': ['Snatch.'],
  'Flee, evil hellspawn!': ['Flee!', 'Flee, evil hellspawn!'], 'I was human!': ['No. No!', 'I was human!'],
  'Stake up!': ['Stake!', 'Stake up!'], 'Cross up!': ['Cross!', 'Cross up!'], 'Touch this.': ['Touch this!', 'Touch it!'],
};
function cutLine(text, style) {
  if (CUTS[text]) return CUTS[text];
  const words = text.split(' ');
  if (style === 'vamp') return /^\d+!?$/.test(text) ? [text.replace('!', '.')] : words.length > 1 ? [words.slice(0, -1).join(' '), words[words.length - 1].replace('!', '.')] : [text.replace('!', '.')];
  if (style === 'human' && words.length > 1) return [words[0].replace(/[.,!]$/, '') + '!', text.replace(/\.$/, '!')];
  return [text.replace(/\.$/, style === 'human' ? '!' : '.')];
}

const speech = {
  tts: null, synth: null, voices: [], busy: false, q: [], coolUntil: 0, guard: 0, off: false, bed: null,
  init() {
    try {
      if (window.claude && window.claude.use) window.claude.use('tts').then(t => {
        this.tts = t || null;
        // the bed starts with the first sound, not with the request for it
        try { if (t && t.onState) t.onState(({ state }) => { if (state === 'speaking') this.startBed(); }); } catch { /* older build */ }
      }).catch(() => {});
    } catch { /* not in Claude */ }
    try {
      this.synth = window.speechSynthesis || null;
      if (this.synth) { const load = () => { this.voices = this.synth.getVoices().filter(v => /^en/i.test(v.lang)); }; load(); if (this.synth.addEventListener) this.synth.addEventListener('voiceschanged', load); }
    } catch { this.synth = null; }
  },
  ready() { return S.opts.speech !== false && !this.off && performance.now() > this.coolUntil && !!(this.tts || (this.synth && this.voices.length)); },
  // style: 'price' the call, slow and theatrical; 'vamp' sinister; 'human' desperate; 'ghost' a wail; 'hero' steady;
  // 'scream' high and fast; 'plain' varies by speaker. Returns true if the line will be spoken, so the caller can skip its stand-in sound.
  say(text, style, who, dist, range = 16, prio = 1, bare = false) {
    if (!this.ready() || dist > range) return false;
    const line = { text, style, who: who || 0, vol: range > 30 ? 1 : Math.max(0.15, 1 - dist / range), prio, bare, at: performance.now() };
    if (this.busy) {
      if (prio === 0) this.q = this.q.filter(l => l.prio > 0);          // only the newest count number waits
      if (this.q.length >= 2) { const low = this.q.findIndex(l => l.prio < prio); if (low < 0) return true; this.q.splice(low, 1); }
      this.q.push(line); return true;
    }
    this.speak(line); return true;
  },
  startBed() { const b = this.bed; this.bed = null; clearTimeout(this.bedT); if (b) try { b(); } catch { /* sound is optional */ } },
  speak(l) {
    this.busy = true;
    const done = () => { clearTimeout(this.guard); if (!this.busy) return; this.busy = false; this.bed = null; let n; while ((n = this.q.shift())) { if (performance.now() - n.at < 2500) { this.speak(n); break; } } };
    this.guard = setTimeout(done, 9000);
    const P = SAY[l.style] || SAY.plain, parts = cutLine(l.text, l.style), n = parts.length, mix = i => (n > 1 ? i / (n - 1) : 1), lerp = (r, i) => r[0] + (r[1] - r[0]) * mix(i);
    // each speaker has their own small leaning, so two vampires, or two frightened people, do not sound like one
    const lean = ((l.who * 37) % 7) / 6;
    const secs = parts.reduce((t, x, i) => t + (0.25 + x.length * 0.07) / lerp(P.srate, i), 0) + (n - 1) * P.gap / 1000;
    if (P.bed && !l.bare && audio.ctx) {
      const a = S.g && S.g.agents[l.who], here = !a || a === S.me || l.style === 'price';
      this.bed = () => { const dest = here ? audio.out : audio.at(a.x, a.y + 1.5, a.z); if (P.bed === 'dread') audio.dread(dest, secs, l.vol * (l.style === 'price' ? 0.8 : 1)); else audio.panic(dest, secs, l.vol, P.bed === 'panic'); };
      this.bedT = setTimeout(() => this.startBed(), 1500);                 // if nothing tells us the voice has started
    }
    if (this.tts) {
      const voice = P.voice || ['airy', 'glassy', 'buttery', 'rounded'][l.who % (l.style === 'human' ? 3 : 4)];
      const lines = parts.map((text, i) => ({ text, voice, rate: lerp(P.rate, i), language: 'en', gapBeforeMs: i ? P.gap : 0 }));
      let pr; try { pr = n > 1 ? this.tts.speak(lines) : this.tts.speak(lines[0].text, { voice, rate: lines[0].rate, language: 'en' }); } catch { pr = Promise.reject({}); }
      if (!this.tts.onState) this.startBed();
      Promise.resolve(pr).then(done, e => { const code = e && e.code; if (code === 'rate_limited') this.coolUntil = performance.now() + Math.max(20000, (e && e.retryAfterMs) || 0); if (code === 'no_gesture') this.coolUntil = performance.now() + Math.max(6500, (e && e.retryAfterMs) || 0);
        if (code === 'not_granted' || code === 'unavailable') this.off = true;      // they turned reading aloud off: respect it, in every voice
        done(); });
      return;
    }
    try {
      const V = this.voices;
      const male = V.filter(v => /(daniel|arthur|oliver|george|ryan|fred|alex|aaron|gordon|male|david|mark|james|thomas|guy|brian)/i.test(v.name));
      const brit = male.filter(v => /gb|uk/i.test(v.lang + v.name));
      const voice = l.style === 'price' ? (brit[0] || male[0] || V[0]) : l.style === 'hero' ? (male.find(v => /us/i.test(v.lang)) || male[0] || V[0]) : l.style === 'vamp' ? (male[l.who % Math.max(1, male.length)] || V[0]) : V[(l.who * 7 + 3) % V.length];
      const next = i => {
        const u = new SpeechSynthesisUtterance(parts[i]);
        u.voice = voice; u.lang = (voice && voice.lang) || 'en-US'; u.volume = l.vol;
        u.pitch = P.pitch ? Math.max(0, Math.min(2, lerp(P.pitch, i) + (l.style === 'vamp' ? lean * 0.14 : l.style === 'human' ? (lean - 0.5) * 0.3 : 0))) : 0.8 + ((l.who * 37) % 60) / 100;
        u.rate = lerp(P.srate, i) * (l.style === 'human' ? 0.94 + lean * 0.12 : 1);
        if (i === 0) u.onstart = () => this.startBed();
        const after = () => { if (!this.busy) return; if (i + 1 < n) setTimeout(() => { if (this.busy) next(i + 1); }, P.gap); else done(); };
        u.onend = after; u.onerror = done;
        this.synth.speak(u);
      };
      next(0);
    } catch { done(); }
  },
  stop() { this.q = []; this.bed = null; clearTimeout(this.bedT); try { if (this.tts) Promise.resolve(this.tts.stop()).catch(() => {}); else if (this.synth) this.synth.cancel(); } catch { /* nothing playing */ } this.busy = false; },
};

// =============================== field handling ===============================

function setField(field, source, keepUndo) {
  if (!keepUndo && S.field) pushUndo();
  S.field = field; S.source = source || 'custom';
  $('fieldName').value = field.name;
  recompile(true);
  fillFieldSelect();
}

let rebuildTimer = 0;
function recompile(now) {
  S.F = compileField(S.field);
  S.problems = fieldProblems(S.F, S.opts.players);
  const fatal = S.problems.some(p => p.fatal);
  $('btnPlay').disabled = fatal || !!(S.net && S.net.role === 'guest'); $('btnVR').disabled = fatal || !xr.supported;
  const s = S.F.stats;
  $('fieldTitle').textContent = S.field.name;
  $('fieldSub').textContent = fatal ? 'Not playable yet. See the field designer.' : `${s.wood} cells of wood, ${(s.wood * CELL * CELL).toFixed(0)} m² to run on`;
  const ul = $('checks'); ul.textContent = '';
  const add = (cls, text) => { const li = document.createElement('li'); li.className = cls; li.textContent = text; ul.appendChild(li); };
  if (!S.problems.length) add('ok', `Ready to play: ${s.wood} cells of wood, all joined up, ${s.entries} ways back up from the ground.`);
  for (const p of S.problems) add(p.fatal ? 'fatal' : '', p.text);
  drawMap();
  clearTimeout(rebuildTimer);
  if (S.net && S.net.role === 'host') S.net.fieldName = S.field.name;
  if (now) { if (world && S.mode === 'preview') world.setField(S.F); }
  else rebuildTimer = setTimeout(() => { if (world && S.mode === 'preview') world.setField(S.F); }, 180);
  store.set('vt.work', encodeField(S.field)); store.set('vt.source', S.source);
  $('codeBox').value = encodeField(S.field);
}

function pushUndo() { S.undo.push(cloneField(S.field)); if (S.undo.length > 60) S.undo.shift(); $('btnUndo').disabled = false; }

function fillFieldSelect() {
  const sel = $('optField'); sel.textContent = '';
  const opt = (v, label) => { const o = document.createElement('option'); o.value = v; o.textContent = label; sel.appendChild(o); };
  for (const p of PRESETS) opt(p.id, p.name);
  S.slots.forEach((s, i) => opt('slot' + i, 'Saved: ' + s.name));
  opt('random', 'A new one, drawn at random');
  if (S.source === 'custom') opt('custom', 'In the designer: ' + S.field.name);
  sel.value = S.source;
  const p = PRESETS.find(q => q.id === S.source);
  $('optFieldNote').textContent = p ? p.note : S.source === 'custom' ? 'Your own layout. Change it under Field designer.' : '';
}

// =============================== designer ===============================

const WOOD = l => `hsl(38 32% ${22 + l * 7}%)`;
function drawPiece(g, x, y, s, t, l, r) {
  g.save(); g.translate(x, y);
  const turn = q => { g.translate(s / 2, s / 2); g.rotate(q * Math.PI / 2); g.translate(-s / 2, -s / 2); };
  const line = (x0, y0, x1, y1) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  g.lineWidth = Math.max(1, s / 16); g.strokeStyle = 'rgba(20,14,8,.55)';
  if (t === T.DECK || t === T.TOWER || t === T.TURRET || t === T.RAMP) { g.fillStyle = WOOD(l); g.fillRect(0.5, 0.5, s - 1, s - 1); }
  if (t === T.DECK) { for (let i = 1; i < 4; i++) line(0, s * i / 4, s, s * i / 4); }
  if (t === T.RAMP) { turn(r); g.strokeStyle = '#1b1408'; g.lineWidth = Math.max(1.5, s / 9); for (const o of [0.62, 0.3]) { g.beginPath(); g.moveTo(s * 0.22, s * (o + 0.16)); g.lineTo(s * 0.5, s * (o - 0.1)); g.lineTo(s * 0.78, s * (o + 0.16)); g.stroke(); } }
  if (t === T.SLIDE) { turn(r); g.fillStyle = '#8796a3'; g.fillRect(s * 0.14, 0.5, s * 0.72, s - 1); g.fillStyle = '#1b2530'; g.beginPath(); g.moveTo(s * 0.5, s * 0.14); g.lineTo(s * 0.74, s * 0.5); g.lineTo(s * 0.58, s * 0.5); g.lineTo(s * 0.58, s * 0.86); g.lineTo(s * 0.42, s * 0.86); g.lineTo(s * 0.42, s * 0.5); g.lineTo(s * 0.26, s * 0.5); g.fill(); }
  if (t === T.BRIDGE) { turn(r & 1); g.fillStyle = WOOD(Math.max(1, l - 1)); g.fillRect(s * 0.1, 0, s * 0.8, s); for (let i = 0; i < 5; i++) line(s * 0.1, s * (i + 0.5) / 5, s * 0.9, s * (i + 0.5) / 5); g.strokeStyle = '#d8c79a'; g.setLineDash([s / 8, s / 10]); line(s * 0.08, 0, s * 0.08, s); line(s * 0.92, 0, s * 0.92, s); g.setLineDash([]); }
  if (t === T.TUNNEL) { turn(r & 1); g.fillStyle = '#30261b'; g.fillRect(0, 0, s, s); g.fillStyle = WOOD(l); g.fillRect(0, 0, s * 0.16, s); g.fillRect(s * 0.84, 0, s * 0.16, s); g.fillStyle = 'rgba(228,233,245,.16)'; g.fillRect(s * 0.4, 0, s * 0.2, s); }
  if (t === T.TOWER) { g.fillStyle = '#7a4f3e'; g.beginPath(); g.moveTo(s / 2, s * 0.1); g.lineTo(s * 0.9, s / 2); g.lineTo(s / 2, s * 0.9); g.lineTo(s * 0.1, s / 2); g.fill(); g.strokeStyle = '#2a1a12'; line(s * 0.1, s / 2, s * 0.9, s / 2); line(s / 2, s * 0.1, s / 2, s * 0.9); }
  if (t === T.TURRET) { g.fillStyle = '#4f6283'; g.beginPath(); g.arc(s / 2, s / 2, s * 0.36, 0, 7); g.fill(); g.fillStyle = '#e4e9f5'; g.beginPath(); g.arc(s / 2, s / 2, s * 0.07, 0, 7); g.fill(); g.fillStyle = '#2a1a12'; for (const [a, b] of [[0.2, 0], [0.62, 0], [0.2, 0.86], [0.62, 0.86], [0, 0.2], [0, 0.62], [0.86, 0.2], [0.86, 0.62]]) g.fillRect(s * a, s * b, s * 0.16, s * 0.14); }
  if (t === T.BEAM) { turn(r & 1); g.fillStyle = WOOD(l + 1); g.fillRect(s * 0.4, 0, s * 0.2, s); }
  if (t === T.STUMPS) { turn(r & 1); g.fillStyle = WOOD(l + 1); for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(s * (i & 1 ? 0.58 : 0.42), s * (i + 0.5) / 3, s * 0.15, 0, 7); g.fill(); } }
  if (t === T.WALL) { g.fillStyle = '#4a3626'; g.fillRect(0.5, 0.5, s - 1, s - 1); g.strokeStyle = '#1d140c'; line(0, 0, s, s); line(s, 0, 0, s); }
  if (t === T.NET) { g.fillStyle = '#1b150f'; g.fillRect(0.5, 0.5, s - 1, s - 1); g.strokeStyle = '#d8c79a'; g.lineWidth = Math.max(1, s / 22); for (let i = -3; i < 4; i++) { line(s * i / 4, 0, s * (i + 4) / 4, s); line(s * (i + 4) / 4, 0, s * i / 4, s); } g.strokeStyle = WOOD(l + 1); g.lineWidth = Math.max(1.5, s / 9); g.strokeRect(s / 18, s / 18, s - s / 9, s - s / 9); }
  if (t === T.BARS) { turn(r & 1); g.strokeStyle = WOOD(l + 2); g.lineWidth = Math.max(1.5, s / 10); line(s * 0.24, 0, s * 0.24, s); line(s * 0.76, 0, s * 0.76, s); g.strokeStyle = '#aab0ba'; g.lineWidth = Math.max(1, s / 20); for (let i = 0; i < 4; i++) line(s * 0.24, s * (i + 0.5) / 4, s * 0.76, s * (i + 0.5) / 4); }
  if (t === T.SWING) { turn(r & 1); g.strokeStyle = '#8a7a5c'; g.lineWidth = Math.max(1, s / 10); line(s / 2, s * 0.06, s / 2, s * 0.94); g.strokeStyle = '#0f1014'; g.lineWidth = Math.max(2, s / 6); g.beginPath(); g.arc(s / 2, s / 2, s * 0.2, 0, 7); g.stroke(); }
  g.restore();
}

let hoverCell = -1;
function drawMap() {
  const cv = $('map'); if (!cv.clientWidth || !S.field) return;
  const size = cv.clientWidth, dpr = Math.min(2, window.devicePixelRatio || 1);
  if (cv.width !== Math.round(size * dpr)) { cv.width = cv.height = Math.round(size * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cs = size / GW, f = S.field, F = S.F;
  g.fillStyle = S.opts.ground === 'lava' ? '#2b100b' : '#231b14'; g.fillRect(0, 0, size, size);
  g.fillStyle = 'rgba(228,233,245,.10)';
  for (let z = 1; z < GH; z++) for (let x = 1; x < GW; x++) g.fillRect(x * cs - 0.5, z * cs - 0.5, 1, 1);
  for (let c = 0; c < f.t.length; c++) if (f.t[c]) drawPiece(g, (c % GW) * cs, ((c / GW) | 0) * cs, cs, f.t[c], f.l[c], f.r[c]);
  // height numbers and railings
  g.font = `700 ${Math.max(7, cs * 0.34)}px sans-serif`; g.textBaseline = 'top'; g.textAlign = 'left';
  for (let c = 0; c < f.t.length; c++) {
    const t = f.t[c]; if (!t) continue;
    const x = (c % GW) * cs, y = ((c / GW) | 0) * cs;
    // what is underneath: a bar along the bottom for the lower catacomb, one above it for the upper, a ring for a hatch
    const u = f.u[c];
    if (u) {
      const bad = k => F.unode && F.unode[c * 2 + k] >= 0 && (!F.nodes[F.unode[c * 2 + k]].open || F.nodes[F.unode[c * 2 + k]].comp !== F.mainComp);
      let k = 0;
      if (u & U.LOWER) { g.fillStyle = bad(k) ? '#d2504a' : '#0d0906'; g.fillRect(x + 2, y + cs - cs * 0.2 - 1, cs - 4, cs * 0.2); g.fillStyle = '#d6ee58'; g.fillRect(x + 2, y + cs - 2.5, cs - 4, 1.5); k++; }
      if ((u & U.UPPER) && f.l[c] >= 4) { g.fillStyle = bad(k) ? '#d2504a' : '#0d0906'; g.fillRect(x + 2, y + cs - cs * 0.44 - 1, cs - 4, cs * 0.2); g.fillStyle = '#9fd0ff'; g.fillRect(x + 2, y + cs - cs * 0.24 - 2.5, cs - 4, 1.5); }
      if (u & U.HATCH) { g.strokeStyle = '#d6ee58'; g.lineWidth = 1.5; g.strokeRect(x + cs * 0.56, y + cs * 0.1, cs * 0.34, cs * 0.34); g.fillStyle = '#0d0906'; g.fillRect(x + cs * 0.6, y + cs * 0.14, cs * 0.26, cs * 0.26); }
    }
    if (t !== T.SWING && t !== T.WALL && cs > 13) { g.fillStyle = f.l[c] > 4 ? 'rgba(20,14,8,.85)' : 'rgba(255,250,235,.85)'; g.fillText(String(f.l[c]), x + 2, y + 1); }
    for (let d = 0; d < 4; d++) {
      const rt = F.rail[c * 4 + d]; if (!rt) continue;
      g.strokeStyle = rt === 3 ? '#e4e9f5' : rt === 2 ? '#0d0906' : '#f3e2b3'; g.lineWidth = rt === 2 ? 3 : 2; g.setLineDash(rt === 4 ? [3, 2] : rt === 3 ? [4, 3] : []);
      g.beginPath();
      if (d === 0) { g.moveTo(x + 1, y + 1.5); g.lineTo(x + cs - 1, y + 1.5); } else if (d === 2) { g.moveTo(x + 1, y + cs - 1.5); g.lineTo(x + cs - 1, y + cs - 1.5); }
      else if (d === 1) { g.moveTo(x + cs - 1.5, y + 1); g.lineTo(x + cs - 1.5, y + cs - 1); } else { g.moveTo(x + 1.5, y + 1); g.lineTo(x + 1.5, y + cs - 1); }
      g.stroke(); g.setLineDash([]);
    }
  }
  if (hoverCell >= 0) { g.strokeStyle = '#d6ee58'; g.lineWidth = 2; g.strokeRect((hoverCell % GW) * cs + 1, ((hoverCell / GW) | 0) * cs + 1, cs - 2, cs - 2); }
}

function pieceOf(t) { return PIECES.find(p => p.t === t); }
const toast = text => { $('toolTip').textContent = text; };
function refreshTool() {
  const tl = S.tool, p = tl.erase ? null : pieceOf(tl.t);
  for (const b of $('palette').children) b.setAttribute('aria-pressed', String(tl.under ? b.dataset.t === 'u' + tl.under : tl.erase ? b.dataset.t === 'erase' : +b.dataset.t === tl.t));
  $('lvOut').textContent = `Level ${tl.l} · ${(tl.l * LVL).toFixed(1)} m`;
  const rb = $('btnRotate');
  rb.disabled = !p || !p.dir;
  rb.textContent = !p || !p.dir ? 'Turn' : p.dir === 4 ? 'Turn ' + '↑→↓←'[tl.r & 3] : 'Turn ' + (tl.r & 1 ? '↔' : '↕');
  if (tl.under) { rb.disabled = true; rb.textContent = 'Turn'; }
  $('toolTip').textContent = tl.under === U.LOWER ? 'Catacomb, lower: a crawl under a deck, tower or turret of level 2 or more. Low decks mean going on your belly; under tall ones you can crouch. Doorways open by themselves wherever a low deck or the foot of a ramp meets it. Click again to fill it in.'
    : tl.under === U.UPPER ? 'Catacomb, upper: a second storey, half way up, under decks of level 4 or more. Reach it from a deck about a metre high beside it, or by a hatch.'
    : tl.under === U.HATCH ? 'Hatch: a trapdoor and ladder joining the deck to every catacomb under it. Needs a catacomb in that cell.'
    : tl.erase ? 'Rub out: click or drag over cells to clear them back to mulch.' : p.tip + (p.dir ? ' Click a placed one again to turn it.' : '');
}

function buildPalette() {
  const pal = $('palette');
  const mk = (key, label, draw) => {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.t = key; b.setAttribute('aria-pressed', 'false');
    const c = document.createElement('canvas'); c.width = c.height = 60; const g = c.getContext('2d'); g.fillStyle = '#231b14'; g.fillRect(0, 0, 60, 60); draw(g);
    b.appendChild(c); b.appendChild(document.createTextNode(label));
    b.addEventListener('click', () => { S.tool.under = 0; if (key[0] === 'u') S.tool.under = +key.slice(1); else if (key === 'erase') S.tool.erase = true; else { S.tool.erase = false; S.tool.t = +key; } refreshTool(); });
    pal.appendChild(b);
  };
  for (const p of PIECES) mk(String(p.t), p.name, g => drawPiece(g, 6, 6, 48, p.t, 3, p.dir === 2 ? 1 : 0));
  const cell = g => { g.fillStyle = WOOD(4); g.fillRect(6, 6, 48, 48); };
  mk('u' + U.LOWER, 'Catacomb, lower', g => { cell(g); g.fillStyle = '#0d0906'; g.fillRect(9, 40, 42, 11); g.fillStyle = '#d6ee58'; g.fillRect(9, 50, 42, 2); });
  mk('u' + U.UPPER, 'Catacomb, upper', g => { cell(g); g.fillStyle = '#0d0906'; g.fillRect(9, 26, 42, 11); g.fillStyle = '#9fd0ff'; g.fillRect(9, 36, 42, 2); });
  mk('u' + U.HATCH, 'Hatch', g => { cell(g); g.strokeStyle = '#d6ee58'; g.lineWidth = 3; g.strokeRect(18, 18, 24, 24); g.fillStyle = '#0d0906'; g.fillRect(21, 21, 18, 18); });
  mk('erase', 'Rub out', g => { g.strokeStyle = '#d2504a'; g.lineWidth = 6; g.beginPath(); g.moveTo(16, 16); g.lineTo(44, 44); g.moveTo(44, 16); g.lineTo(16, 44); g.stroke(); });
}

function initDesigner() {
  buildPalette();
  const cv = $('map');
  let down = false, lastC = -1;
  const cellAtEv = e => { const r = cv.getBoundingClientRect(); const x = Math.floor((e.clientX - r.left) / r.width * GW), z = Math.floor((e.clientY - r.top) / r.height * GH); return (x < 0 || z < 0 || x >= GW || z >= GH) ? -1 : z * GW + x; };
  const paint = (c, first) => {
    if (c < 0 || c === lastC) return; lastC = c;
    const f = S.field, tl = S.tool, x = c % GW, z = (c / GW) | 0;
    if (tl.under) {
      // the first cell touched decides whether this stroke digs or fills in
      if (first) S.digging = !(f.u[c] & tl.under) || (tl.under === U.UPPER && f.l[c] < 4);
      if (!canHaveCatacomb(f.t[c], f.l[c])) { if (first) toast('Catacombs go under decks, towers and turrets of level 2 or more.'); return; }
      if (tl.under === U.UPPER && f.l[c] < 4) { if (first) toast('An upper catacomb needs a deck of level 4 or more above it.'); return; }
      if (tl.under === U.HATCH && !(f.u[c] & 3)) { if (first) toast('Dig a catacomb under this cell first.'); return; }
      const now = S.digging ? f.u[c] | tl.under : f.u[c] & ~tl.under;
      if (now === f.u[c]) return;
      setUnder(f, x, z, now);
    }
    else if (tl.erase) { if (!f.t[c]) return; setCell(f, x, z, 0); }
    else {
      const p = pieceOf(tl.t);
      if (first && f.t[c] === tl.t && p.dir && (f.l[c] === tl.l || tl.t === T.SWING)) { tl.r = p.dir === 4 ? (f.r[c] + 1) & 3 : (f.r[c] + 1) & 1; refreshTool(); }
      else if (f.t[c] === tl.t && f.l[c] === tl.l && f.r[c] === tl.r) return;
      setCell(f, x, z, tl.t, tl.l, tl.r);
    }
    S.source = 'custom'; recompile(false);
  };
  cv.addEventListener('pointerdown', e => { e.preventDefault(); cv.setPointerCapture(e.pointerId); down = true; lastC = -1; pushUndo(); paint(cellAtEv(e), true); });
  cv.addEventListener('pointermove', e => { const c = cellAtEv(e); if (down) paint(c, false); if (c !== hoverCell && e.pointerType === 'mouse') { hoverCell = c; drawMap(); } });
  const up = () => { if (down) { down = false; fillFieldSelect(); } };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { if (hoverCell >= 0) { hoverCell = -1; drawMap(); } });
  $('lvDown').addEventListener('click', () => { S.tool.l = Math.max(1, S.tool.l - 1); refreshTool(); });
  $('lvUp').addEventListener('click', () => { S.tool.l = Math.min(MAXL, S.tool.l + 1); refreshTool(); });
  $('btnRotate').addEventListener('click', () => { const p = pieceOf(S.tool.t); if (p && p.dir) { S.tool.r = p.dir === 4 ? (S.tool.r + 1) & 3 : (S.tool.r + 1) & 1; refreshTool(); } });
  $('btnUndo').addEventListener('click', () => { const f = S.undo.pop(); if (f) { S.field = f; S.source = 'custom'; $('fieldName').value = f.name; recompile(true); fillFieldSelect(); } $('btnUndo').disabled = !S.undo.length; });
  $('btnUndo').disabled = true;
  $('btnClear').addEventListener('click', () => { const f = blankField(S.field.name); setField(f, 'custom'); });
  $('btnRandom').addEventListener('click', () => setField(generatePlayable((Math.random() * 1e9) | 0), 'custom'));
  $('fieldName').addEventListener('input', e => { S.field.name = e.target.value.trim() || 'Untitled playground'; S.source = 'custom'; $('fieldTitle').textContent = S.field.name; store.set('vt.work', encodeField(S.field)); $('codeBox').value = encodeField(S.field); });
  $('fieldName').addEventListener('change', fillFieldSelect);
  $('btnSave').addEventListener('click', () => {
    const name = S.field.name, code = encodeField(S.field), i = S.slots.findIndex(s => s.name === name);
    if (i >= 0) S.slots[i].code = code; else S.slots.unshift({ name, code });
    S.slots = S.slots.slice(0, 12);
    const ok = store.set('vt.slots', JSON.stringify(S.slots));
    drawSlots(ok ? '' : 'This browser would not keep the save. Copy the field code instead.'); fillFieldSelect();
  });
  $('btnCopy').addEventListener('click', async () => {
    const code = encodeField(S.field); $('codeBox').value = code;
    try { await navigator.clipboard.writeText(code); $('codeMsg').textContent = 'Copied. Paste it anywhere; it loads back in here.'; }
    catch { $('codeBox').select(); $('codeMsg').textContent = 'Copying was blocked. The code is selected in the box: copy it by hand.'; }
  });
  $('btnLoadCode').addEventListener('click', () => {
    try { setField(decodeField($('codeBox').value), 'custom'); $('codeMsg').textContent = 'Loaded ' + S.field.name + '.'; }
    catch (err) { $('codeMsg').textContent = err.message; }
  });
  new ResizeObserver(drawMap).observe(cv);
  refreshTool(); drawSlots('');
}

function drawSlots(msg) {
  const box = $('slots'); box.textContent = '';
  if (msg) { const p = document.createElement('p'); p.className = 'tip'; p.textContent = msg; box.appendChild(p); }
  S.slots.forEach((s, i) => {
    const row = document.createElement('div'), nm = document.createElement('span'); nm.textContent = s.name;
    const ld = document.createElement('button'); ld.type = 'button'; ld.textContent = 'Open';
    ld.addEventListener('click', () => { try { setField(decodeField(s.code), 'custom'); } catch { /* a damaged save stays listed */ } });
    const del = document.createElement('button'); del.type = 'button'; del.textContent = 'Delete'; del.setAttribute('aria-label', 'Delete ' + s.name);
    del.addEventListener('click', () => { S.slots.splice(i, 1); store.set('vt.slots', JSON.stringify(S.slots)); drawSlots(''); fillFieldSelect(); });
    row.append(nm, ld, del); box.appendChild(row);
  });
}

// =============================== options and tabs ===============================

function initOptions() {
  const o = S.opts;
  $('optPlayers').value = o.players; $('optStart').value = o.startAs; $('optSkill').value = o.skill; $('optConceal').checked = o.conceal; $('optSunrise').value = String(o.sunrise); if (o.hightower === true) o.hightower = 'you'; $('optHightower').value = ['npc', 'you'].includes(o.hightower) ? o.hightower : 'off'; $('optGround').value = o.ground === 'lava' ? 'lava' : 'mulch'; $('optDark').value = ['moonlit', 'dark', 'pitch'].includes(o.dark) ? o.dark : 'dark'; $('optSpeech').checked = o.speech !== false;
  $('optFigures').value = o.figures === 'simple' ? 'simple' : 'real'; $('optGraphics').value = o.graphics === 'plain' ? 'plain' : 'cinematic';
  const sync = () => {
    o.players = +$('optPlayers').value; o.startAs = $('optStart').value; o.skill = $('optSkill').value; o.conceal = $('optConceal').checked; o.sunrise = +$('optSunrise').value; o.hightower = $('optHightower').value; o.ground = $('optGround').value; o.dark = $('optDark').value; o.speech = $('optSpeech').checked; o.figures = $('optFigures').value; o.graphics = $('optGraphics').value; if (world) { world.setRealistic(o.figures === 'real'); world.setGraphics(o.graphics); } if (!o.speech) speech.stop();
    if (world && !(S.g && S.g.guest)) world.setGround(o.ground);
    $('optPlayersN').textContent = o.players;
    $('weaponNote').textContent = o.players > 10 ? 'Three stakes and two crosses are thrown onto the field.' : 'Two stakes and one cross are thrown onto the field.';
    store.set('vt.opts', JSON.stringify(o));
    if (S.field) recompile(true);
  };
  for (const id of ['optPlayers', 'optStart', 'optSkill', 'optConceal', 'optSunrise', 'optHightower', 'optGround', 'optDark', 'optFigures', 'optGraphics', 'optSpeech']) $(id).addEventListener('input', sync);
  $('optPlayersN').textContent = o.players;
  $('optField').addEventListener('change', e => {
    const v = e.target.value;
    if (v === 'custom') return;
    if (v === 'random') return setField(generatePlayable((Math.random() * 1e9) | 0), 'custom');
    if (v.startsWith('slot')) { try { setField(decodeField(S.slots[+v.slice(4)].code), 'custom'); } catch { fillFieldSelect(); } return; }
    setField(PRESETS.find(p => p.id === v).make(), v);
  });
  for (const k of ['game', 'design', 'cast', 'rules']) $('tabBtn-' + k).addEventListener('click', () => showTab(k));
}
const castView = () => S.tab === 'cast' && S.mode === 'preview' && S.cast.some(c => c.id === S.castSel && c.group === S.castGroup) && !xr.session;
// The group chosen to play tonight: nobody, if it is Strangers.
const playing = () => (S.castPlay === '~' ? [] : S.cast.filter(c => c.group === S.castPlay));
function showTab(k) {
  S.tab = k;
  for (const q of ['game', 'design', 'cast', 'rules']) { $('tab-' + q).hidden = q !== k; $('tabBtn-' + q).setAttribute('aria-selected', String(q === k)); }
  if (k === 'design') drawMap();
  if (castUI) { if (k === 'cast') castUI.show(); else castUI.hide(); }
}

// =============================== HUD ===============================

const setText = (el, t) => { if (el._t !== t) { el._t = t; el.textContent = t; } };
function banner(text, secs = 3) { const b = $('banner'); b.textContent = text; b.classList.add('on'); S.bannerUntil = performance.now() + secs * 1000; S.bannerText = text; }
function log(text) {
  S.logLines.push({ text, until: performance.now() + 8000 }); if (S.logLines.length > 4) S.logLines.shift();
  renderLog();
}
function renderLog() { const box = $('log'); box.textContent = ''; for (const l of S.logLines) { const d = document.createElement('div'); d.textContent = l.text; box.appendChild(d); } }
const tag = a => '#' + a.num + (a.name ? ' ' + a.name : '');

function whereabouts(a) {
  const me = S.me, dx = a.x - me.x, dz = a.z - me.z, d = Math.hypot(dx, dz), rel = angDiff(Math.atan2(dx, dz), me.yaw);
  const dir = Math.abs(rel) < 0.6 ? 'ahead of you' : Math.abs(rel) > 2.5 ? 'behind you' : rel > 0 ? 'to your left' : 'to your right';
  return (d < 7 ? 'close ' : d > 18 ? 'far off ' : '') + dir;
}

// ---- what people say -------------------------------------------------------------------------
const SAID = { 'Stake up!': 'stakeUp', 'Cross up!': 'crossUp', 'Touch this.': 'touch' };
const farOf = o => (o && S.me ? Math.hypot(o.x - S.me.x, o.z - S.me.z) : 0);
// One of a player's lines, in one of their ways of saying it: their own recording if this device holds one,
// else the computer voice. True if something will be heard, so the caller can skip its stand-in sound.
function sayLine(key, a, range = 16, prio = 1, opt = {}) {
  const def = LINE[key], ch = S.chars[a.id] || null, list = variants(ch, key), n = opt.n !== undefined ? opt.n : (Math.random() * list.length) | 0, text = list[n];
  if (!text) return false;
  const dist = opt.all ? 0 : farOf(a);
  if (opt.bubble !== false && (!opt.near || dist <= range)) world.say(a.id, text, opt.color || '#e4e9f5', opt.secs || 2.4);
  if (S.opts.speech === false || dist > range) return false;
  const clip = ch && ch.id ? S.clips.get(clipKey(ch.id, key, n)) : null;
  if (clip && clip.buf && audio.ctx && castUI) {
    const here = opt.all || a === S.me;
    castUI.playBuffer(clip, here ? audio.out : audio.at(a.x, a.y + 1.5, a.z), opt.all ? 1 : Math.min(1.6, 0.5 + (1 - dist / range)));
    return true;
  }
  return speech.say(key === 'call' ? 'The game, is afoot!' : text, def.style, a.id, dist, opt.all ? 99 : range, prio);
}
// Something said in character, unprompted by the rules. Only people from the cast do this, and not all the time.
function quip(key, a, range, chance = 1) {
  if (!a || !S.chars[a.id] || a.ghost) return;
  const now = performance.now();
  if (now - (S.lineT.get(a.id) || 0) < 6000 || Math.random() > chance) return;
  S.lineT.set(a.id, now); sayLine(key, a, range, 1, { near: true });
}
function later(ms, fn) { const g = S.g; setTimeout(() => { if (S.g === g && g.phase !== 'over') fn(); }, ms); }
// At the end, the nearest cast member on each side gets a word in.
function lastWords(o) {
  const g = S.g, won = a => (o.result === 'sunrise' ? a.id === o.agent : true);
  const near = g.agents.filter(a => S.chars[a.id] && !a.ghost && a !== S.me).sort((p, q) => farOf(p) - farOf(q));
  const w = near.find(won), l = near.find(a => !won(a));
  setTimeout(() => { if (S.g !== g) return; if (w) sayLine('win', w, 40, 1, {}); if (l) setTimeout(() => { if (S.g === g) sayLine('lose', l, 40, 1, {}); }, 2200); }, 1800);
}

function handleEvents() {
  const g = S.g, me = S.me, A = g.agents;
  const far = o => (o ? Math.hypot(o.x - me.x, o.z - me.z) : 0);
  for (const e of g.events) {
    const a = e.a !== undefined ? A[e.a] : null, b = e.b !== undefined ? A[e.b] : null;
    switch (e.type) {
      case 'place': $('card').hidden = true; banner('Go and hide. Nobody touches a weapon until the game is afoot.', 6); rebuildTouch(); break;
      case 'ready': if (a === me) { log('You are ready.'); rebuildTouch(); } else log(`${tag(a)} is ready.`); break;
      case 'live': rebuildTouch(); audio.blip(700, 0.15); if (me.role === 'human') log('Weapons are live.'); break;
      case 'gameon':
        banner(g.head === me.id ? 'The game is afoot. You are the vampire.' : 'The game is afoot.', 3.5); rebuildTouch();
        if (a && a !== me) world.say(a.id, 'THE GAME IS AFOOT!', '#d6ee58', 3);
        // the call, slow and low and relishing it; the old tones only if nothing here can speak
        if (!sayLine('call', a || me, 99, 3, { all: true, bubble: false })) { audio.gameOn(); if (a && a !== me) audio.shout(a.x, a.y + 1.5, a.z, 0); }
        break;
      case 'towercall': world.say(a.id, 'WHO WANTS TO FORM A TOWER?', '#d6ee58', 3.4); if (!sayLine('tower', a, 99, 3, { all: true, bubble: false })) audio.shout(a.x, a.y + 1.5, a.z, 0); log(`${tag(a)} screams ${whereabouts(a)}: who wants to form a tower?`); break;
      case 'toweryes': world.say(a.id, 'I DO!', '#d6ee58', 2.2); if (!sayLine('towerYes', a, 99, 3, { all: true, bubble: false })) audio.shout(a.x, a.y + 1.5, a.z, 1); break;
      case 'hightower':
        if (a === me || b === me) log(e.hit ? 'Hightower: one of you drew the vampire card. Now you both have it.' : 'Hightower: neither of you drew the vampire card.');
        else if (me.know[a.id] && me.know[b.id]) log(e.hit ? `Hightower: ${tag(a)} and ${tag(b)} are both vampires.` : `The tower was for nothing: ${tag(a)} and ${tag(b)} are both human.`);
        if (!e.hit) { sayLine('awkward', a, 16, 1, { secs: 2.6 }); world.say(b.id, '…', '#e4e9f5', 2); }
        break;
      case 'howl':
        S.howls++;
        { // most people howl; a few have something of their own to say instead, and say it just as loudly
          const own = variants(S.chars[a.id] || null, 'turned'), n = (Math.random() * own.length) | 0, cry = own[n] || '';
          if (!cry) { world.say(a.id, 'Awoooo!', '#ff8d84', 2.6); audio.howl(a.x, a.y + 1.5, a.z); }
          else if (!sayLine('turned', a, 40, 2, { n, color: '#ff8d84', secs: 2.6 })) audio.howl(a.x, a.y + 1.5, a.z);     // nothing here can speak: the howl stands in
          if (a === me) { banner('You have been turned. You are a vampire now.', 4); rebuildTouch(); }
          else if (me.know[a.id] === 2) log(cry ? `${tag(a)} ${whereabouts(a)}: “${cry}” Turned.` : `${tag(a)} howls ${whereabouts(a)}: turned.`);
          else log(cry ? `“${cry}” ${whereabouts(a)}. Someone has been turned.` : `A howl ${whereabouts(a)}. Someone has been turned.`);
        }
        if (e.by >= 0 && A[e.by] !== me) later(1600, () => quip('tagged', A[e.by], 7, 0.8));     // said low, to the one just bitten
        break;
      case 'thanks':
        world.say(a.id, 'Thank you, blessed mortal.', '#bfe0ff', 3.2); audio.thunk(a.x, a.y + 1.2, a.z); sayLine('thanks', a, 20, 2, { bubble: false });
        if (e.by >= 0) later(2600, () => quip('staked', A[e.by], 14, 0.9));
        if (a === me) { banner('Staked. “Thank you, blessed mortal.” You are human again.', 4.5); rebuildTouch(); }
        else if (e.by === me.id) log(`${tag(a)}: “Thank you, blessed mortal.” Human again. Stake up: you threw it over your shoulder, and it will land on wood somewhere.`);
        else if (me.know[a.id] === 1) log(`${tag(a)} was staked ${whereabouts(a)} and is human again.`);
        break;
      case 'stun': if (a === me) { audio.stun(); if (e.again) log('That was not the way to the nearest wood. Count again.'); } if (!e.again && g.phase === 'play') quip('stunned', a, 12, 0.6); break;
      case 'blocked':
        if (a === me) log('You cannot reach round the stake. Come from behind.');
        if (b === me) log(`${tag(a)} reached for you and met the stake: vampire.`);
        break;
      case 'side': if (a === me) log('The sides do not count. Front or back of the torso.'); break;
      case 'ghosted':
        sayLine('ghost', a, 20, 2, { color: '#ffffff', secs: 3 });
        if (e.by === me.id) banner(`${tag(a)} was human. They are a ghost now, and they will follow you.`, 5);
        break;
      case 'invoke':
        world.say(a.id, 'Flee, evil hellspawn!', '#d6ee58', 2.6); if (!sayLine('flee', a, 30, 2, { bubble: false })) audio.chime(a.x, a.y + 1.4, a.z);
        if (me.role === 'vampire' && me.flee > 0) banner('The cross drives you off. Ten seconds.', 3);
        else if (a === me) log(e.n ? `${e.n} vampire${e.n > 1 ? 's' : ''} sent running. Cross up: you threw it away.` : 'No vampire in sight. The cross is gone all the same.');
        break;
      case 'say': world.say(a.id, e.text, '#e4e9f5', 1.8); if (SAID[e.text]) sayLine(SAID[e.text], a, 14, 1, { bubble: false }); else speech.say(e.text, 'human', a.id, far(a), 14, 1); break;
      case 'toss': if (a && Math.hypot(a.x - me.x, a.z - me.z) < 14) audio.whoosh(a.x, a.y + 1.6, a.z); break;
      case 'pickup': if (g.phase === 'play' && !e.two) quip('gotWeapon', a, 11, 0.7);
        if (a === me) { log(e.two ? 'Two weapons in your hands: neither works until you drop one.' : `You have the ${e.kind}.`); audio.blip(520, 0.2); rebuildTouch(); } break;
      case 'drop': if (a === me) rebuildTouch(); break;
      case 'meswarn':
        if (b === me) banner('A voice in your head. Cover your eyes!', 1.6);
        if (a === me) log(`You fix ${tag(b)} with a stare…`);
        world.say(a.id, 'Throw it.', '#ff8d84', 1.6); sayLine('throwIt', a, 16, 2, { bubble: false });
        break;
      case 'mes':
        if (e.ok) { world.say(b.id, '…', '#e4e9f5', 1.2); if (b === me) { log('Mesmerized. You threw your weapons away.'); rebuildTouch(); } if (a === me) log(`${tag(b)} throws it away.`); }
        else { if (a === me) log(`${tag(b)} looked away in time. Mesmerize is not used up.`); if (b === me) log('You broke the stare.'); }
        break;
      case 'bat': world.say(a.id, 'Bat!', '#ff8d84', 1.4); audio.whoosh(a.x, a.y + 1, a.z); sayLine('bat', a, 16, 1, { bubble: false }); break;
      case 'snatch': world.say(a.id, 'Snatch!', '#ff8d84', 1.6); sayLine('snatch', a, 16, 2, { bubble: false }); if (b === me) log(`${tag(a)} snatched your arm.`); break;
      case 'vshake': if (a === me || b === me) log(`Vampire handshake with ${tag(a === me ? b : a)}.`); break;
      case 'hshake':
        if (a === me) log(e.ok ? `${tag(b)} touches your ${functional(me) ? functional(me).kind : 'weapon'}: human.` : `${tag(b)} will not touch it: vampire!`);
        else if (b === me && e.ok) log(`You touch ${tag(a)}'s ${a.held[0] ? a.held[0].kind : 'weapon'}. They know you are human.`);
        else if (b === me) log(`${tag(a)} held out a weapon and you could not touch it. They know.`);
        break;
      case 'countcall': S.countKind = e.kind; S.countLine = `${e.kind === 'vampire' ? 'Vampire' : 'Human'} count:`; banner(`${a === me ? 'You call' : tag(a) + ' calls'} a ${e.kind} count.`, 2.5); speech.say(`${e.kind === 'vampire' ? 'Vampire' : 'Human'} count!`, 'plain', a.id, 0, 99, 2); break;
      case 'countsay': S.countLine += ' ' + e.n; world.say(a.id, String(e.n) + '!', '#d6ee58', 0.9); if (!speech.say(String(e.n) + '!', S.countKind === 'vampire' ? 'vamp' : 'human', a.id, 0, 99, 0, true)) audio.blip(300 + e.n * 35); break;
      case 'countstop': banner(`The count stops at ${e.n}. Someone is still out there.`, 3.5); log(S.countLine + ' … silence.'); S.countLine = ''; break;
      case 'hint': if (a === me) log(e.text); break;
      case 'over': showOver(e); lastWords(e); break;
    }
  }
  g.events.length = 0;
}

function showOver(o) {
  const g = S.g, me = S.me;
  let title, text;
  if (o.result === 'sunrise') {
    const a = g.agents[o.agent];
    title = a === me ? 'Sunrise. You made it.' : `Sunrise for ${tag(a)}.`;
    text = a === me ? `The last ${o.kind} on the field, and nobody found you.` : `${tag(a)} was the last ${o.kind} and stayed out of sight until dawn.`;
  } else if (o.result === 'vampires') { title = 'Everyone is a vampire.'; text = `The count ran all the way to ${g.N}. ${me.role === 'vampire' ? 'A good night for your side.' : ''}`; }
  else { title = 'Everyone is human again.'; text = `The count ran all the way to ${g.N}. The night belongs to the living.`; }
  if (me.ghost) text += ' You watched the end as a ghost.';
  $('overTitle').textContent = title; $('overText').textContent = text;
  { const played = Math.max(0, g.t - g.playAt); $('stTime').textContent = `${Math.floor(played / 60)}:${String(Math.floor(played % 60)).padStart(2, '0')}`; }
  $('stTags').textContent = me.tags; $('stStakes').textContent = me.stakes; $('stHowls').textContent = S.howls;
  $('btnAgain').hidden = !!g.guest; if (g.guest) text += ' The host deals the next one.';
  $('overText').textContent = text;
  $('over').hidden = false; S.overText = [title, text];
  if (document.pointerLockElement) document.exitPointerLock();
}

function updateHud(now) {
  const g = S.g, me = S.me; if (!g) return;
  const chip = $('chipRole');
  let cls = me.role, chipText = me.ghost ? 'Ghost' : `${me.role === 'vampire' ? 'Vampire' : 'Human'} #${me.num}`;
  const amHead = g.head === me.id;
  if (g.phase !== 'play' && g.phase !== 'over') { chipText = amHead ? `Vampire #${me.num}` : `Human #${me.num}`; cls = amHead ? 'vampire' : 'human'; }
  if (me.grace > 0) { chipText = `Nothing for ${Math.ceil(me.grace)}`; cls = 'nothing'; }
  setText(chip, chipText); if (chip._c !== cls) { chip._c = cls; chip.className = 'chip ' + cls; }
  // status
  let status = '';
  const st = $('hudStatus');
  if (me.ghost) status = 'Out of the game. Walk where you like and watch.';
  else if (me.grace > 0) status = 'Just turned: nobody can touch you and the ground is safe.';
  else if (me.role === 'human' && g.phase === 'play') status = me.held.length === 2 ? 'Holding two weapons: neither works.' : me.held.length ? `Holding the ${me.held[0].kind}.` : 'Empty hands. Look for the glint of tape.';
  if (me.role === 'vampire' && g.phase === 'play' && me.grace <= 0) {
    const key = `${me.powers.bat}${me.powers.snatch}${me.powers.mes}`;
    if (st._t !== key) { st._t = key; st.textContent = 'Powers: '; for (const [k, n] of [['bat', 'Bat'], ['snatch', 'Snatch'], ['mes', 'Mesmerize']]) { const el = document.createElement(me.powers[k] ? 'span' : 's'); el.textContent = n; st.append(el, ' '); } }
  } else setText(st, status);
  st.hidden = !st.textContent;
  // stun
  $('stunBox').hidden = !(me.stun > 0);
  if (me.stun > 0) setText($('stunNum'), String(Math.min(10, Math.floor(10 - me.stun) + 1)));
  $('veil').classList.toggle('on', !!me.shield);
  // prompt
  let prompt = '';
  const K = (k, t) => S.touchUI ? t : k;
  if (g.phase === 'place') {
    const left = Math.max(0, g.playAt - CALL_T - g.t), clock = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
    let people = 0, ready = 0; for (const a of g.agents) if (a.isPlayer) { people++; if (a.ready) ready++; }
    if (left <= 0) prompt = 'Hands off: nothing is live until the call has been said.';
    else if (left < 2) prompt = 'Here it comes…';
    else if (!me.ready) prompt = `Hide. ${xr.session ? 'Pull a trigger' : K('Press R', 'Tap Ready')} when you are set${people > 1 ? ` (${ready} of ${people} ready)` : ''}. The call comes in ${clock} regardless.`;
    else prompt = people > ready ? `Ready. Waiting for ${people - ready} more, or ${clock}.` : g.tower ? 'Ready. Waiting for the tower.' : 'Ready.';
  }
  else if (g.phase === 'play' && !me.ghost && me.stun <= 0) {
    if (S.woodT && !me.onWood && me.grounded && me.grace <= 0) prompt = 'Now straight to the nearest wood: the marker shows where. Anywhere else and you count again.';
    else if (g.count) prompt = S.countLine;
    else if (me.role === 'vampire') {
      if (me.flee > 0) prompt = `Driven off by the cross for ${Math.ceil(me.flee)}.`;
      else if (me.ward) prompt = 'A cross is held against you. You cannot go closer.';
      else if (me.grace <= 0) prompt = xr.session ? 'Touch a shoulder to turn them.' : `${K('Click', 'Tag')} when you are at arm's length.`;
    } else if (me.grace <= 0) {
      let near = null;
      if (me.held.length < 2) for (const w of g.weapons) if (!w.holder && !w.fly && Math.hypot(w.x - me.x, w.z - me.z) < PICKUP && Math.abs(w.y - me.y) < 1.9 && (me.tossLock.get(w.id) || 0) <= g.t) near = w;
      const w = functional(me);
      if (near) prompt = `${xr.session ? 'Grip' : K('E', 'Grab')}: pick up the ${near.kind}.`;
      else if (w && w.kind === 'stake') prompt = xr.session ? 'Stab: touch a chest or back with the padded end.' : `${K('Click', 'Stab')} to stab: chest or back only. Wait for a stranger to touch it first.`;
      else if (w && w.kind === 'cross') prompt = xr.session ? 'Wave it to hold them off. Trigger invokes it: every vampire you can see runs.' : `${K('Click', 'Wave')} to wave it and hold them off. ${K('V', 'Invoke')} invokes it: every vampire you can see runs.`;
    }
  }
  // getting about: ducking, hatches, bars
  if (!me.ghost && me.stun <= 0 && g.phase !== 'deal' && g.phase !== 'over') {
    const F = g.F, hc = cellAt(F, me.x, me.z), onHatch = hc >= 0 && F.hatch[hc] && Math.hypot(me.x - cellX(F, hc), me.z - cellZ(F, hc)) < 0.6;
    const down = xr.session ? 'right stick down' : K('X', 'Duck'), up = xr.session ? 'right stick up' : K('Space', 'Jump');
    if (me.duck > 0) prompt = me.post === 0 ? `Too low to walk in. ${xr.session ? 'Crouch, or push the ' + down : (S.touchUI ? 'Tap ' : 'Press ') + down} to get down.` : `Lower still: ${xr.session ? 'get on your belly, or push the ' + down + ' again' : (S.touchUI ? 'tap ' : 'press ') + down + ' again'}.`;
    else if (onHatch && me.layer < 0) prompt = `A hatch. ${xr.session ? 'Push the ' + down : (S.touchUI ? 'Tap ' : 'Press ') + down} to climb down into the catacombs.`;
    else if (onHatch) prompt = `The ladder. ${up} goes up${me.layer > 0 ? ', ' + down + ' goes down' : ''}.`;
    else if (me.cling) prompt = xr.session ? 'Hanging on. Stick sideways to edge along, forward or A to climb up, back to drop.'
      : S.touchUI ? 'Hanging on. Stick sideways to edge along, up or Jump to climb over, down or Duck to drop.'
        : `Hanging on. ${K('A')} ${K('D')} edge along, ${K('W')} or ${K('Space')} climbs up and over, ${K('S')} or ${K('X')} lets go.`;
    else if (me.onBars) prompt = xr.session ? '' : `Hanging from the monkey bars. Keep moving, or ${K('X', 'Duck')} to let go.`;
    else if (me.layer >= 0 && !prompt && g.phase === 'play') prompt = me.post === 2 ? 'On your belly in the catacombs.' : 'In the catacombs.';
  }
  setText($('prompt'), prompt);
  { const gt = $('gait'), on = S.sneak && !me.ghost && g.phase !== 'over'; if (gt.hidden === on) gt.hidden = !on; }
  const sb = $('stam'), showS = g.phase !== 'deal' && g.phase !== 'over' && !me.ghost && (me.stam < 0.995 || me.running);
  if (sb.hidden === showS) sb.hidden = !showS;
  if (showS) { const pc = Math.round(me.stam * 100); if (sb._p !== pc) { sb._p = pc; $('stamFill').style.width = pc + '%'; sb.setAttribute('aria-valuenow', pc); } const w = me.winded ? 'winded' : ''; if (sb._w !== w) { sb._w = w; sb.className = 'stam ' + w; } }
  if (now > S.bannerUntil) $('banner').classList.remove('on');
  if (S.logLines.length && now > S.logLines[0].until) { S.logLines.shift(); renderLog(); }
  // the same, drawn inside the headset
  if (xr.session) {
    const lines = [];
    if (g.phase === 'deal') lines.push({ text: amHead ? 'You drew the ace of spades.' : 'You drew a plain card.', size: 30 }, { text: amHead ? 'You are the vampire. Nobody else knows.' : 'You are human. One of the others is not.', color: amHead ? '#ff8d84' : '#bfe0ff', size: 30 });
    else if (g.phase === 'over') lines.push({ text: S.overText[0], size: 34, color: '#c9ae7a' }, { text: S.overText[1], size: 22 }, { text: g.guest ? 'Waiting for the host to deal again.' : 'Pull a trigger to deal again.', size: 24, color: '#d6ee58' });
    else {
      lines.push({ text: chipText + (me.stun > 0 ? `   ·   stunned ${Math.min(10, Math.floor(10 - me.stun) + 1)} one-thousand` : ''), color: cls === 'vampire' ? '#ff8d84' : cls === 'nothing' ? '#d6ee58' : '#bfe0ff', size: 30 });
      lines.push({ text: me.role === 'vampire' && me.grace <= 0 && g.phase === 'play' ? 'Powers: ' + ['bat', 'snatch', 'mes'].filter(k => me.powers[k]).map(k => ({ bat: 'Bat', snatch: 'Snatch', mes: 'Mesmerize' })[k]).join(', ') : status, size: 22 });
      lines.push({ text: now < S.bannerUntil ? S.bannerText : prompt, size: 24, color: '#d6ee58' });
      if (me.stam < 0.995 && !me.ghost) lines.push({ text: (me.winded ? 'Winded  ' : 'Breath  ') + '▮'.repeat(Math.round(me.stam * 10)) + '▯'.repeat(10 - Math.round(me.stam * 10)), size: 20, color: me.winded ? '#ff8d84' : '#c3cbe0' });
      const last = S.logLines[S.logLines.length - 1]; lines.push({ text: last ? last.text : '', size: 21, color: '#c3cbe0' });
    }
    world.drawHud(lines);
  }
}

// The words on screen keep clear of the touch buttons, so the page needs to know how much room those take.
function rebuildTouch() { buildTouch(); sizeTouch(); }
function sizeTouch() {
  const st = $('stage'), r = $('tbtns').getBoundingClientRect(); st.classList.toggle('touchui', !!S.touchUI);
  st.style.setProperty('--tb', Math.round(r.height ? st.getBoundingClientRect().bottom - r.top : 0) + 'px'); st.style.setProperty('--tbw', Math.round(r.width ? st.getBoundingClientRect().right - r.left : 0) + 'px');
}
// Buttons that are still wanted are left where they are: a button taken off the page under a thumb never
// hears the thumb lift. One that does go while held is let go of first.
function buildTouch() {
  const box = $('tbtns'), want = !S.touchUI || !S.g ? [] : touchButtons(), old = new Map();
  for (const b of [...box.children]) { if (want.some(w => w[0] === b.textContent)) old.set(b.textContent, b); else { b.release(); b.remove(); } }
  let at = box.firstChild;
  for (const [label, onDown, onUp, cls] of want) {
    let b = old.get(label);
    if (b) at = b.nextSibling; else { b = touchButton(label, onDown, onUp); box.insertBefore(b, at); }
    b.classList.toggle('main', cls === 'main'); b.classList.toggle('spent', cls === 'spent');
  }
}
function touchButton(label, onDown, onUp) {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
  b.release = () => { if (!b.classList.contains('down')) return; b.classList.remove('down'); if (onUp) onUp(); };
  b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); b.classList.add('down'); onDown(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, b.release);
  b.addEventListener('contextmenu', e => e.preventDefault());
  return b;
}
// What is on offer now, in order: label, pressed, let go, look. S.pending is a new object after every step of the
// game, so a button has to look it up when it is pressed and must not keep hold of the one it was made with.
function touchButtons() {
  const me = S.me, tap = k => () => { S.pending[k] = true; }, hold = k => [() => { S.hold[k] = true; }, () => { S.hold[k] = false; }];
  const jump = ['Jump', tap('jump')];
  if (me.ghost) return [jump];
  const moves = [[S.sneak ? 'Walk' : 'Sneak', () => { S.sneak = !S.sneak; rebuildTouch(); }], ['Run', ...hold('run')], ['Duck', tap('lower')], jump];
  if (S.g.phase === 'deal') return moves;
  if (S.g.phase === 'place') return me.ready ? moves : [['Ready', tap('ready'), null, 'main'], ...moves];
  if (me.role === 'vampire') {
    const power = (label, k) => [label, tap(k), null, me.powers[k] ? '' : 'spent'];
    return [power('Bat', 'bat'), power('Snatch', 'snatch'), power('Mesmerize', 'mes'), ['Count', tap('count')], ['Tag', tap('use'), null, 'main'], ...moves];
  }
  const w = functional(me);
  return [['Shield', ...hold('shield')], [me.held.length ? 'Drop' : 'Grab', tap('grab')], ['Count', tap('count')],
    ...(w && w.kind === 'cross' ? [['Invoke', tap('invoke')], ['Wave', tap('use'), null, 'main']] : [['Stab', tap('use'), null, w ? 'main' : '']]), ...moves];
}
// Every finger is off the glass, whatever we were or were not told about each one.
function releaseTouch() {
  S.stick.id = null; S.stick.x = S.stick.y = 0; $('stickDot').style.transform = ''; S.lookPtr.id = null;
  for (const b of $('tbtns').children) b.release();
}

// =============================== starting and ending ===============================

function startGame() {
  if (S.problems.some(p => p.fatal)) return;
  if (S.net && S.net.role === 'guest') return;            // only the host deals
  audio.init();
  const o = Object.assign({}, S.opts), net = S.net;
  let seats = null;
  if (net) {
    // the host sits in seat 0, guests in the order they arrived, computer players in the rest
    seats = {}; const people = net.everyone().slice(0, 14);
    people.forEach((p, i) => { p.seat = i; seats[p.cid] = i; });
    o.humans = people.length; o.names = people.map(p => p.name); o.players = Math.max(o.players, people.length, 5); o.startAs = 'deal';
  }
  // who is who: me, the others in the room as they made themselves, then the rest of my cast as the computer players
  const troupe = playing(), mine = troupe.find(c => c.me) || null, chars = [];
  const seated = net ? o.humans : 1;
  // with more people than places, a different few turn up each time, still in the order listed
  let others = troupe.filter(c => !c.me); const room = o.players - seated;
  while (others.length > room && room >= 0) others.splice((Math.random() * others.length) | 0, 1);
  for (let i = 0; i < o.players; i++) {
    if (i === 0) chars[i] = mine;
    else if (i < seated) { const p = net.everyone()[i]; chars[i] = p && p.ch ? cleanCharacter(p.ch) : null; if (chars[i]) chars[i].id = ''; }
    else chars[i] = others[i - seated] || null;
  }
  o.names = chars.map((c, i) => (i < seated && net ? o.names[i] : c ? c.name : '')); o.looks = chars.map(c => (c ? c.look : null));
  S.chars = chars; S.lineT.clear(); if (castUI) castUI.decodeAll();
  const g = createGame(S.F, o, (Math.random() * 2 ** 31) | 0);
  if (net) {
    S.seatOf = seats; net.state = 'play'; net.fieldName = S.field.name; net.inputs.clear(); net.pend.clear(); net.lobbyT = 0;
    net.pub('start', encodeStart(g, encodeField(S.field), seats, chars.map(c => (c ? { look: publicCharacter(c).look, lines: c.lines } : 0)))); net.pub('snap', encodeSnap(g));
  }
  enterPlay(g, 0, S.F);
  showCard();
}

// Put this screen into a game: the host's real one, or a guest's copy of it.
function enterPlay(g, myId, F) {
  world.setModel(null);
  world.setField(F); world.setFog(g.opts.dark || 'dark');
  S.g = g; S.me = g.agents[myId]; S.mode = 'play'; S.paused = false; S.howls = 0; S.logLines = []; S.countLine = ''; S.acc = 0; S.pending = {}; S.stepT.clear(); S.woodT = null; S.under = false; xr.duck = 0; S.hold.run = false; S.sneak = false;
  S.look.yaw = S.me.yaw; S.look.pitch = 0;
  world.setGame(g);
  if (!xr.session) $('stage').classList.add('playing');
  $('stageBar').hidden = true; $('dragHint').hidden = true; $('hud').hidden = false; $('over').hidden = true; $('pausedBox').hidden = true; $('touch').hidden = !S.touchUI; $('card').hidden = true;
  $('btnPause').hidden = !!S.net;
  renderLog(); rebuildTouch(); drawRoom();
  $('view').focus({ preventScroll: true });
  world.resize();
}

function showCard() {
  const g = S.g, me = S.me;
  const vamp = g.head === me.id, suits = ['&hearts;', '&diams;', '&clubs;'], pick = me.num % 3, rank = ['7', '9', '4', 'J', '2', '10', '5', 'Q', '3', '8', '6'][me.num % 11];
  const face = $('cardFace'); face.innerHTML = vamp ? 'A<br>&spades;' : `${rank}<br>${suits[pick]}`; face.classList.toggle('red', !vamp && pick < 2);
  $('cardTitle').textContent = vamp ? 'You drew the ace of spades.' : 'You drew a plain card.';
  $('cardText').textContent = vamp ? `You are the vampire, and nobody else knows. You are number ${me.num}.` : `You are human. One of the other ${g.N - 1} is not. You are number ${me.num}.`;
  $('card').hidden = g.phase !== 'deal';
}

function endGame() {
  if (document.pointerLockElement) document.exitPointerLock();
  const wasGuest = S.g && S.g.guest;
  if (world) world.clearGame();
  speech.stop();
  S.g = null; S.me = null; S.mode = 'preview';
  $('stage').classList.remove('playing'); $('stageBar').hidden = false; $('dragHint').hidden = false; $('hud').hidden = true; $('over').hidden = true; $('card').hidden = true; $('touch').hidden = true;
  world.rig.position.set(0, 0, 0); world.rig.rotation.set(0, 0, 0);
  world.setFog('preview'); world.setGround(S.opts.ground);
  if (wasGuest) world.setField(S.F);
  if (S.net && S.net.role === 'host') { S.net.state = 'lobby'; S.net.lobbyT = 0; }
  if (xr.session && !S.net) xr.session.end().catch(() => {});
  S.chars = []; if (castUI && S.tab === 'cast') castUI.show();
  drawRoom();
  setTimeout(() => world.resize(), 0);
}

// =============================== playing together ===============================

const mpStatus = (text, bad) => { const el = $('mpStatus'); el.textContent = text; el.classList.toggle('bad', !!bad); };

function drawRoom() {
  const net = S.net, inRoom = !!net;
  $('btnHost').hidden = $('btnJoin').hidden = inRoom; $('btnLeaveRoom').hidden = !inRoom;
  $('mpName').disabled = $('mpRoom').disabled = $('mpUrl').disabled = $('mpToken').disabled = inRoom;
  $('btnVoice').hidden = !inRoom || !!(S.voice && S.voice.on); $('btnMic').hidden = $('btnHudMic').hidden = !(inRoom && S.voice && S.voice.on);
  if (S.voice) { $('btnMic').textContent = S.voice.muted ? 'Unmute my mic' : 'Mute my mic'; $('btnHudMic').textContent = S.voice.muted ? 'Mic off' : 'Mic on'; }
  const guest = inRoom && net.role === 'guest';
  $('btnPlay').textContent = !inRoom ? 'Play on this screen' : guest ? 'The host deals' : 'Deal to the room';
  $('btnPlay').disabled = guest || S.problems.some(p => p.fatal);
  const ul = $('mpRoster'); ul.textContent = '';
  if (!inRoom) return;
  for (const p of net.everyone()) {
    const li = document.createElement('li'), nm = document.createElement('span'), em = document.createElement('em');
    nm.textContent = p.name + (p.cid === net.cid ? ' (you)' : '');
    const vp = S.voice && S.voice.peers.get(p.cid);
    em.textContent = [p.cid === (net.hostCid || net.cid) ? 'host' : '', p.voice ? (p.cid === net.cid ? 'voice on' : vp && vp.state === 'connected' ? 'voice linked' : 'voice') : ''].filter(Boolean).join(' · ');
    li.append(nm, em); ul.appendChild(li);
  }
  if (S.mode !== 'play') mpStatus(net.role === 'host' ? `Hosting room ${net.room}. ${net.roster.size ? 'Deal when everyone is in.' : 'Give the others the code.'}` : net.state === 'play' ? `In room ${net.room}. A game is on; you are in the next deal.` : `In room ${net.room}. Waiting for ${net.hostName || 'the host'} to deal.`);
}

async function openRoom(host) {
  if (S.net) return;
  audio.init();
  const name = $('mpName').value.trim() || 'Player';
  let room = cleanRoom($('mpRoom').value);
  if (!room) { if (!host) { mpStatus('Type the room code the host gave you.', true); return; } room = randomRoom(); }
  $('mpRoom').value = room;
  const url = $('mpUrl').value.trim() || 'wss://demo.nats.io:8443';
  store.set('vt.mp', JSON.stringify({ name, room, url, ice: $('mpIce').value }));
  $('btnHost').disabled = $('btnJoin').disabled = true;
  mpStatus('Reaching the relay…');
  try {
    S.net = await joinRoom({ url, token: $('mpToken').value, room, name, host, who: () => publicCharacter(playing().find(c => c.me)), on: {
      roster() { drawRoom(); if (S.voice) for (const p of S.net ? S.net.everyone() : []) if (p.voice) S.voice.meet(p.cid); if (S.net && S.net.role === 'guest' && S.net.state === 'lobby' && S.g && S.g.guest && S.g.phase !== 'over') endGame(); },
      start(m) { guestStart(m); },
      snap(m) { const g = S.g; if (g && g.guest) { const first = g.fresh; applySnap(g, m, performance.now()); if (first) { S.look.yaw = g.spawnYaw || 0; showCard(); } } },
      events(list) { if (S.g && S.g.guest) S.g.events.push(...list); },
      lost(reason) { leaveRoom(reason); },
      rtc(from, m) { if (S.voice) S.voice.signal(from, m); },
      peerGone(cid, seat) {
        if (S.voice) S.voice.drop(cid);
        // a guest who drops out mid-game is played by the computer from then on
        if (S.net && S.net.role === 'host' && S.g && seat > 0 && S.g.agents[seat]) { S.g.agents[seat].isPlayer = false; S.g.agents[seat].ai.think = 0; }
      },
    } });
    S.net.fieldName = S.field.name;
    drawRoom();
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    mpStatus(/Room |Nobody is hosting/.test(msg) ? msg : `Could not reach the relay (${msg}). Inside Claude's viewer outside connections are blocked: open the page from your own site. Otherwise check the address under Relay and voice settings.`, true);
  }
  $('btnHost').disabled = $('btnJoin').disabled = false;
}

function leaveRoom(reason) {
  const net = S.net; if (!net) return;
  S.net = null;
  if (S.voice) { S.voice.close(); S.voice = null; }
  net.leave();
  if (S.g && (S.g.guest || net.role === 'host')) endGame();
  drawRoom(); mpStatus(typeof reason === 'string' ? reason : 'You left the room.', typeof reason === 'string');
}

function guestStart(m) {
  const seat = m.seats ? m.seats[S.net.cid] : undefined;
  if (seat === undefined) return;                        // arrived after the deal: wait for the next one
  let F;
  try { F = compileField(decodeField(m.field)); } catch { mpStatus('The host sent a field this copy cannot read.', true); return; }
  S.seatOf = m.seats;
  world.setGround(m.opts.ground);
  const g = makeGuestGame(F, m, seat), mine = playing().find(c => c.me) || null;
  // the host's word on who everyone is, checked before use; my own character from here, so my recordings are found
  S.chars = g.agents.map((a, i) => { const c = Array.isArray(m.cast) && m.cast[i] ? cleanCharacter({ name: a.name, look: m.cast[i].look, lines: m.cast[i].lines }) : null; if (c) { c.id = ''; a.look = c.look; } return i === seat && mine && c ? Object.assign({}, mine, { look: c.look }) : c; });
  S.lineT.clear(); if (castUI) castUI.decodeAll();
  enterPlay(g, seat, F);
}

async function voiceOn() {
  const net = S.net; if (!net || (S.voice && S.voice.on)) return;
  audio.init();
  let ice = DEFAULT_ICE;
  try { const j = JSON.parse($('mpIce').value || '[]'); if (Array.isArray(j) && j.length) ice = j; } catch { mpStatus('The ICE servers box is not valid JSON; using the default.', true); }
  const v = createVoice({ myCid: net.cid, ice, getCtx: () => audio.ctx, onChange: drawRoom, send: (to, msg) => net.relay.publish(`vtag.${net.room}.rtc.${to}`, Object.assign({ from: net.cid }, msg)) });
  try { await v.enable(); } catch (err) { mpStatus(`No voice: ${err && err.name === 'NotAllowedError' ? 'the microphone was not allowed' : (err && err.message) || err}.`, true); return; }
  S.voice = v; net.setVoice(true);
  for (const p of net.everyone()) if (p.voice) v.meet(p.cid);
  drawRoom();
}
function toggleMic() { if (S.voice) { S.voice.setMuted(!S.voice.muted); drawRoom(); } }

function initRoom() {
  let saved = {}; try { saved = JSON.parse(store.get('vt.mp') || '{}') || {}; } catch { saved = {}; }
  $('mpName').value = saved.name || ''; $('mpRoom').value = saved.room || ''; $('mpUrl').value = saved.url || 'wss://demo.nats.io:8443';
  $('mpIce').value = saved.ice || JSON.stringify(DEFAULT_ICE);
  $('btnHost').addEventListener('click', () => openRoom(true));
  $('btnJoin').addEventListener('click', () => openRoom(false));
  $('btnLeaveRoom').addEventListener('click', () => leaveRoom());
  $('btnVoice').addEventListener('click', voiceOn);
  $('btnMic').addEventListener('click', toggleMic); $('btnHudMic').addEventListener('click', toggleMic);
  window.addEventListener('pagehide', () => { if (S.net) S.net.leave(); });
  drawRoom();
}

// Host: gather what each guest last said, as input for their seat.
function hostInputs(mine, first) {
  const byId = { 0: mine }, net = S.net;
  for (const p of net.roster.values()) {
    if (!(p.seat > 0)) continue;
    const m = net.inputs.get(p.seat), inp = {};
    if (m && Array.isArray(m.p)) {
      inp.pos = { x: +m.p[0], y: +m.p[1], z: +m.p[2] }; inp.tp = m.tp; inp.yaw = +m.yw || 0; inp.moving = !!m.m; inp.shield = !!m.s; inp.post = Math.max(0, Math.min(2, m.ps | 0)); inp.layer = m.ly === undefined ? undefined : (m.ly | 0); inp.onBars = !!m.ob; inp.running = !!m.rn; inp.clingLip = typeof m.cl === 'number' ? m.cl : null; inp.clingD = m.cd | 0; inp.sneakNow = !!m.sn;
      if (Array.isArray(m.h)) inp.hands = m.h.map(v => ({ x: +v[0], y: +v[1], z: +v[2] }));
      if (Array.isArray(m.k)) inp.tips = m.k.map(v => ({ x: +v[0], y: +v[1], z: +v[2] }));
    }
    const e = first && net.pend.get(p.seat);
    if (e) {
      net.pend.delete(p.seat);
      inp.use = !!e.use; inp.snatch = !!e.snatch; inp.mes = !!e.mes; inp.count = !!e.count; inp.ready = !!e.ready; inp.invoke = !!e.invoke;
      if (e.grab !== undefined) { inp.grab = e.grab | 0; inp.anyHand = !!e.anyHand; }
      if (typeof e.bat === 'number') inp.bat = e.bat;
    }
    byId[p.seat] = inp;
  }
  return { byId };
}

// Guest: tell the host where I am, and at once about anything I pressed.
const q2 = v => Math.round(v * 100) / 100;
function guestSend(inp, edges, now) {
  const net = S.net, me = S.me; if (!net) return;
  if (edges) net.pub('act', { cid: net.cid, e: edges });
  if (now - net.inT < 66) return; net.inT = now;
  const m = { cid: net.cid, p: [q2(me.x), q2(me.y), q2(me.z)], yw: q2(me.yaw), m: me.moving ? 1 : 0, s: me.shield ? 1 : 0, tp: me.tp, ps: me.post | 0, ly: me.layer | 0, ob: me.onBars ? 1 : 0, rn: me.running ? 1 : 0, cl: me.cling ? Math.round(me.cling.lip * 100) / 100 : null, cd: me.cling ? me.cling.d : 0, sn: me.sneak ? 1 : 0 };
  if (inp.hands && inp.hands.length) m.h = inp.hands.map(h => [q2(h.x), q2(h.y), q2(h.z)]);
  if (inp.tips && inp.tips.length) m.k = inp.tips.map(h => [q2(h.x), q2(h.y), q2(h.z)]);
  net.pub('in', m);
}

// =============================== WebXR ===============================

const xr = { duck: 0, phys: 0, stickY: 0, supported: false, session: null, eye: 0, ctrls: [], grips: [], rigYaw: 0, hx: 0, hz: 0, snapReady: true, prev: {}, handObjs: [null, null], v: null, v2: null,
  grabs: [{ on: false, x: 0, y: 0, z: 0 }, { on: false, x: 0, y: 0, z: 0 }], vel: { x: 0, y: 0, z: 0 }, wasHang: false };

function initXR() {
  const note = $('xrNote'), btn = $('btnVR');
  btn.disabled = true;
  if (!navigator.xr) { note.textContent = 'No WebXR in this browser. Open this page in a headset browser to play in VR; it plays here with keys, mouse or touch.'; return; }
  navigator.xr.isSessionSupported('immersive-vr').then(ok => {
    xr.supported = ok; btn.disabled = !ok || S.problems.some(p => p.fatal);
    note.textContent = ok ? 'Headset found. Stand somewhere with room to turn.' : 'This device does not offer a VR session here. It plays on this screen with keys, mouse or touch.';
  }).catch(() => { note.textContent = 'VR is blocked in this frame. The game still plays on this screen; for a headset, host these files on your own https site.'; });
  xr.v = new THREE.Vector3(); xr.v2 = new THREE.Vector3();
  for (let i = 0; i < 2; i++) {
    const c = world.renderer.xr.getController(i), g = world.renderer.xr.getControllerGrip(i);
    c.addEventListener('connected', e => { c.userData.src = e.data; });
    c.addEventListener('disconnected', () => { c.userData.src = null; c.userData.sel = false; });
    c.addEventListener('selectstart', () => { c.userData.sel = true; c.userData.selEdge = true; });
    c.addEventListener('selectend', () => { c.userData.sel = false; });
    c.addEventListener('squeezestart', () => { c.userData.sqEdge = true; });
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), new THREE.MeshLambertMaterial({ color: 0xbfc6d8 })); g.add(hand);
    world.rig.add(c); world.rig.add(g); xr.ctrls.push(c); xr.grips.push(g);
  }
  btn.addEventListener('click', async () => {
    if (S.problems.some(p => p.fatal)) return;
    try {
      const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] });
      xr.eye = 0;
      try { world.renderer.xr.setReferenceSpaceType('local-floor'); await world.renderer.xr.setSession(session); }
      catch { world.renderer.xr.setReferenceSpaceType('local'); await world.renderer.xr.setSession(session); xr.eye = 1.6; }   // no floor tracking: assume standing height
      xr.session = session; xr.rigYaw = 0; xr.hx = 0; xr.hz = 0; world.hud.visible = true;
      session.addEventListener('end', () => {
        xr.session = null; world.hud.visible = false;
        if (S.mode !== 'play') return;
        if (S.net) $('stage').classList.add('playing'); else endGame();       // in a room, carry on at the screen
      });
      if (!S.g && !(S.net && S.net.role === 'guest')) startGame();
      $('stage').classList.remove('playing');
    } catch (err) {
      note.textContent = 'The headset refused the session (' + (err && err.name ? err.name : 'error') + '). If this page is inside another site\'s frame, open or host it directly.';
    }
  });
}

function xrInput(inp, dt) {
  const cam = world.camera, v = xr.v, v2 = xr.v2, me = S.me, P = S.pending;
  const cs = Math.cos(xr.rigYaw), sn = Math.sin(xr.rigYaw);
  // steps taken in the room
  let ddx = cam.position.x - xr.hx, ddz = cam.position.z - xr.hz; xr.hx = cam.position.x; xr.hz = cam.position.z;
  if (Math.hypot(ddx, ddz) > 0.5) { ddx = 0; ddz = 0; }
  inp.rdx = ddx * cs + ddz * sn; inp.rdz = -ddx * sn + ddz * cs;
  cam.getWorldDirection(v); inp.yaw = Math.atan2(v.x, v.z);
  cam.getWorldPosition(v2); const hx = v2.x, hy = v2.y, hz = v2.z;
  let mx = 0, mz = 0, pinchL = false, pinchR = false, anyStick = false, pullX = 0, pullY = 0, pullZ = 0, grabbing = 0;
  xr.handObjs[0] = xr.handObjs[1] = null;
  inp.hands = []; inp.tips = []; inp.shield = false;
  const live = xr.ctrls.filter(c => c.userData.src).length;
  xr.ctrls.forEach((c, i) => {
    const src = c.userData.src; if (!src) return;
    const hand = src.handedness, hi = hand === 'left' ? 1 : 0, gp = src.gamepad, grip = xr.grips[i];
    const hasStick = !!gp && gp.axes.length >= 4;
    xr.handObjs[hi] = grip;
    if (hasStick) {
      anyStick = true;
      const ax = gp.axes[2], ay = gp.axes[3];
      if (hand === 'left' || live === 1) { mx = ax; mz = -ay; }
      if (hand === 'right') {
        // right stick down gets you lower without getting down yourself, up brings you back (or jumps)
        const sy2 = ay > 0.7 ? 1 : ay < -0.7 ? -1 : 0;
        if (sy2 !== xr.stickY) { xr.stickY = sy2; if (sy2 > 0) { P.lower = true; xr.duck = Math.min(2, Math.max(xr.duck, xr.phys) + 1); } else if (sy2 < 0) { if (xr.duck > 0) xr.duck--; else P.jump = true; } }
        if (Math.abs(ax) > 0.6 && xr.snapReady) { xr.rigYaw -= Math.sign(ax) * Math.PI / 6; xr.snapReady = false; }
        if (Math.abs(ax) < 0.3) xr.snapReady = true;
      }
      const edge = k => { const b = gp.buttons[k], on = !!b && b.pressed, key = hand + k, was = xr.prev[key]; xr.prev[key] = on; return on && !was; };
      if (hand === 'right') { if (edge(4)) P.jump = true; if (edge(5)) { c.getWorldDirection(v); P.batYaw = Math.atan2(-v.x, -v.z); P.bat = true; } if (edge(3)) P.count = true; }
      else { if (edge(4)) P.snatch = true; if (edge(5)) P.mes = true; inp.run = !!(gp.buttons[3] && gp.buttons[3].pressed); }
      if (hand === 'right') { c.getWorldDirection(v); S.batAim = Math.atan2(-v.x, -v.z); }
      if (c.userData.selEdge) P.use = true;
      // Grip: with a weapon in easy reach it picks that up (or drops the one you hold); with an empty
      // hand on a deck, wall or railing it takes hold, and your body follows the hand until you let go.
      const gr = xr.grabs[hi], held = me.held.find(w => w.hand === hi), sq = !!(gp.buttons[1] && gp.buttons[1].pressed);
      if (grip.visible) grip.getWorldPosition(v);
      if (c.userData.sqEdge) {
        let weaponNear = false;
        for (const w of S.g.weapons) if (!w.holder && !w.fly && Math.hypot(w.x - v.x, w.y - v.y, w.z - v.z) < 0.7) weaponNear = true;
        if (!held && !weaponNear && grip.visible && me.stun <= 0 && handTouch(S.g.F, v.x, v.y, v.z, 0.1)) { gr.on = true; gr.x = v.x; gr.y = v.y; gr.z = v.z; }
        else { P.grab = true; P.grabHand = hi; }
      }
      if (gr.on) {
        if (!sq || !grip.visible || me.stun > 0) gr.on = false;
        else { pullX += gr.x - v.x; pullY += gr.y - v.y; pullZ += gr.z - v.z; grabbing++; }
      }
    } else {
      if (hand === 'left') pinchL = c.userData.sel; else pinchR = c.userData.sel;
      if (c.userData.selEdge && hand !== 'left') P.use = true;
      S.batAim = inp.yaw;
    }
    c.userData.selEdge = false; c.userData.sqEdge = false;
    grip.getWorldPosition(v);
    if (grip.visible) {
      inp.hands.push({ x: v.x, y: v.y, z: v.z });
      const holding = me.held.find(w => w.hand === hi);
      if (holding && holding.kind === 'stake') { grip.getWorldDirection(v2); inp.tips.push({ x: v.x - v2.x * 0.6, y: v.y - v2.y * 0.6, z: v.z - v2.z * 0.6 }); }
      if (!holding && Math.hypot(v.x - hx, v.y - hy, v.z - hz) < 0.28) inp.shield = true;
    }
  });
  if (grabbing) {
    inp.hang = true; inp.pull = { x: pullX / grabbing, y: pullY / grabbing, z: pullZ / grabbing };
    const k = 0.45, sdt = Math.max(dt, 1 / 120);
    xr.vel.x += (inp.pull.x / sdt - xr.vel.x) * k; xr.vel.y += (inp.pull.y / sdt - xr.vel.y) * k; xr.vel.z += (inp.pull.z / sdt - xr.vel.z) * k;
  } else {
    if (xr.wasHang) P.fling = { x: xr.vel.x * 1.1, y: xr.vel.y * 1.1, z: xr.vel.z * 1.1 };     // let go mid-swing and you keep going
    xr.vel.x = xr.vel.y = xr.vel.z = 0;
  }
  xr.wasHang = grabbing > 0;
  if (!anyStick) {
    if (pinchL && pinchR && !xr.prev.both) P.jump = true;
    xr.prev.both = pinchL && pinchR;
    if (pinchL) mz = 1;
    // no grip button on bare hands: pick up what you walk over
    if (me.role === 'human' && !me.held.length && S.g.phase === 'play') for (const w of S.g.weapons) if (!w.holder && !w.fly && Math.hypot(w.x - me.x, w.z - me.z) < 0.9 && (me.tossLock.get(w.id) || 0) <= S.g.t) { P.grab = true; P.grabHand = 0; }
  }
  // how low is your head really? Crouch or lie down and the game follows; the stick can take you lower still
  const headH = cam.position.y + xr.eye;
  xr.phys = headH < 0.72 ? 2 : headH < 1.18 ? 1 : 0;
  inp.post = Math.max(xr.duck, xr.phys);
  inp.autoHang = !anyStick;                                 // with controllers the monkey bars are yours to grab
  if (Math.hypot(mx, mz) < 0.15) { mx = 0; mz = 0; }
  const sy = Math.sin(inp.yaw), cy = Math.cos(inp.yaw);
  inp.wx = (sy * mz - cy * mx) * PLAYER_SPEED; inp.wz = (cy * mz + sy * mx) * PLAYER_SPEED;
}

// =============================== keyboard, mouse, touch ===============================

function flatInput(inp) {
  const k = S.keys; let mx = 0, mz = 0;
  if (k.has('KeyW') || k.has('ArrowUp')) mz += 1; if (k.has('KeyS') || k.has('ArrowDown')) mz -= 1;
  if (k.has('KeyD') || k.has('ArrowRight')) mx += 1; if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
  if (S.stick.id !== null) { mx += S.stick.x; mz += -S.stick.y; }
  const m = Math.hypot(mx, mz); if (m > 1) { mx /= m; mz /= m; }
  inp.yaw = S.look.yaw;
  const sy = Math.sin(inp.yaw), cy = Math.cos(inp.yaw);
  inp.wx = (sy * mz - cy * mx) * PLAYER_SPEED; inp.wz = (cy * mz + sy * mx) * PLAYER_SPEED;
  inp.shield = k.has('KeyQ') || S.hold.shield;
  inp.run = k.has('ShiftLeft') || k.has('ShiftRight') || S.hold.run;
  inp.sneak = S.sneak && !inp.run;
  S.batAim = inp.yaw;
}

function initInput() {
  const cv = $('view');
  window.addEventListener('keydown', e => {
    if (S.mode !== 'play' || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    S.keys.add(e.code);
    if (e.repeat) return;
    const P = S.pending;
    if (e.code === 'Space') P.jump = true;
    if (e.code === 'KeyX') P.lower = true;
    if (e.code === 'KeyZ' && !e.repeat) { S.sneak = !S.sneak; rebuildTouch(); }
    if (e.code === 'KeyE') P.grab = true;
    if (e.code === 'KeyR') P.ready = true;
    if (e.code === 'KeyV') P.invoke = true;
    if (e.code === 'KeyF') P.use = true;
    if (e.code === 'Digit1') P.bat = true;
    if (e.code === 'Digit2') P.snatch = true;
    if (e.code === 'Digit3') P.mes = true;
    if (e.code === 'KeyC') P.count = true;
    if (e.code === 'KeyP' && !S.net) togglePause();
    if (e.code === 'KeyM') toggleMic();
    if (S.g && S.g.phase === 'over' && e.code === 'Enter' && !S.g.guest) startGame();
  });
  window.addEventListener('keyup', e => S.keys.delete(e.code));
  window.addEventListener('blur', () => { S.keys.clear(); ptrs.clear(); releaseTouch(); });
  document.addEventListener('mousemove', e => {
    if (S.mode === 'play' && document.pointerLockElement === cv) turnLook(e.movementX, e.movementY, 0.0024);
  });
  let pinch = 0; const ptrs = new Map();
  S.touchUI = matchMedia('(pointer: coarse)').matches;
  // An iPhone or iPad takes a thumb held on the picture for a long press, selects the nearest words and cancels the
  // touch. touch-action and user-select do not stop that; refusing the touch itself does. The parts that work by
  // click, or scroll, are left alone, since refusing a touch also refuses its click.
  const mine = e => e.target === cv || (S.mode === 'play' && !e.target.closest('.hud-btns, .paused, .card > div, .over'));
  for (const ev of ['touchstart', 'touchmove']) $('stage').addEventListener(ev, e => { if (e.cancelable && mine(e)) e.preventDefault(); }, { passive: false });
  // Safari sometimes never says that a finger was lifted, and a stick still waiting for that finger ignores every
  // other one. When the last finger leaves, or a first one lands, nothing older can still be down.
  for (const ev of ['touchend', 'touchcancel']) window.addEventListener(ev, e => { if (!e.touches.length) { ptrs.clear(); releaseTouch(); } }, true);
  window.addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && e.isPrimary) { ptrs.clear(); releaseTouch(); } }, true);
  cv.addEventListener('pointerdown', e => {
    try { cv.setPointerCapture(e.pointerId); } catch { /* a touch is captured anyway */ }
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (e.pointerType === 'touch' && !S.touchUI) { S.touchUI = true; if (S.mode === 'play') { $('touch').hidden = false; rebuildTouch(); } }
    if (S.mode === 'preview') { S.orbit.auto = false; if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); } return; }
    if (e.pointerType === 'touch') {
      const r = cv.getBoundingClientRect();
      if (e.clientX - r.left < r.width * 0.42 && S.stick.id === null) { S.stick.id = e.pointerId; S.stick.x0 = e.clientX; S.stick.y0 = e.clientY; S.stick.x = S.stick.y = 0; }
      else if (S.lookPtr.id === null) { S.lookPtr.id = e.pointerId; S.lookPtr.x = e.clientX; S.lookPtr.y = e.clientY; }
      return;
    }
    if (document.pointerLockElement === cv) { if (e.button === 0) S.pending.use = true; return; }
    S.lookPtr.id = e.pointerId; S.lookPtr.x = e.clientX; S.lookPtr.y = e.clientY; S.lookPtr.moved = 0;
    try { const p = cv.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* drag to look instead */ }
  });
  cv.addEventListener('pointermove', e => {
    const p = ptrs.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (S.mode === 'preview') {
      const cv2 = castView(), ob = cv2 ? S.castOrbit : S.orbit, lim = cv2 ? [1.3, 7, -0.1, 1.2] : [14, 70, 0.12, 1.45];
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) ob.dist = Math.max(lim[0], Math.min(lim[1], ob.dist * pinch / d)); pinch = d; }
      else { ob.yaw -= dx * 0.006; ob.pitch = Math.max(lim[2], Math.min(lim[3], ob.pitch + dy * 0.005)); }
      return;
    }
    if (e.pointerId === S.stick.id) { const sx = (e.clientX - S.stick.x0) / 48, sy = (e.clientY - S.stick.y0) / 48, m = Math.hypot(sx, sy); S.stick.x = m > 1 ? sx / m : sx; S.stick.y = m > 1 ? sy / m : sy; $('stickDot').style.transform = `translate(${S.stick.x * 30}px,${S.stick.y * 30}px)`; }
    else if (e.pointerId === S.lookPtr.id && document.pointerLockElement !== cv) { turnLook(dx, dy, e.pointerType === 'touch' ? 0.0055 : 0.0045); S.lookPtr.moved += Math.abs(dx) + Math.abs(dy); }
  });
  const up = e => {
    ptrs.delete(e.pointerId); pinch = 0;
    if (e.pointerId === S.stick.id) { S.stick.id = null; S.stick.x = S.stick.y = 0; $('stickDot').style.transform = ''; }
    if (e.pointerId === S.lookPtr.id) { S.lookPtr.id = null; if (S.mode === 'play' && e.pointerType === 'mouse' && S.lookPtr.moved < 5 && e.type === 'pointerup' && document.pointerLockElement !== cv) S.pending.use = true; }
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => { if (S.mode === 'preview' && (e.ctrlKey || e.shiftKey)) { e.preventDefault(); const k = 1 + Math.sign(e.deltaY) * 0.08; if (castView()) S.castOrbit.dist = Math.max(1.3, Math.min(7, S.castOrbit.dist * k)); else S.orbit.dist = Math.max(14, Math.min(70, S.orbit.dist * k)); } }, { passive: false });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  $('btnPlay').addEventListener('click', startGame);
  $('btnLeave').addEventListener('click', () => { if (S.net && S.net.role === 'guest') leaveRoom(); else endGame(); });
  $('btnBack').addEventListener('click', endGame);
  $('btnAgain').addEventListener('click', startGame);
  $('btnPause').addEventListener('click', togglePause);
  // the time-out screen covers everything, so the way back has to be on it: a tap anywhere, or its own buttons
  $('pausedBox').addEventListener('click', e => { if (e.target.closest('#btnPausedLeave')) { S.paused = false; $('btnLeave').click(); } else if (S.paused) togglePause(); });
  // the dealt card goes away when tapped; it also goes by itself when the hiding starts
  $('card').firstElementChild.addEventListener('click', () => { $('card').hidden = true; });
  addEventListener('resize', () => { if (S.mode === 'play') sizeTouch(); });
}
function turnLook(dx, dy, k) { S.look.yaw -= dx * k; S.look.pitch = Math.max(-1.35, Math.min(1.35, S.look.pitch - dy * k)); }
function togglePause() { if (!S.g || S.g.phase === 'over' || S.net) return; S.paused = !S.paused; $('pausedBox').hidden = !S.paused; }

// =============================== frame loop ===============================

function frame(time) {
  const dt = Math.min(0.05, (time - (S.last || time)) / 1000); S.last = time;
  world.resize(); world.tickGround(dt);
  const cam = world.camera, rig = world.rig;
  if (S.mode === 'play' && S.g) {
    const g = S.g, me = S.me, inXR = !!xr.session, guest = !!g.guest, hosting = !!S.net && !guest;
    const inp = {};
    if (inXR) xrInput(inp, dt); else flatInput(inp);
    if (g.phase === 'over' && inXR && S.pending.use) { S.pending = {}; if (!guest) { startGame(); return; } }
    if (!S.paused) {
      S.acc += dt; let first = true, n = 0, edges = null;
      while (S.acc >= STEP_DT && n < 4) {
        if (first) {
          const P = S.pending;
          inp.jump = !!P.jump; inp.use = !!P.use; inp.snatch = !!P.snatch; inp.mes = !!P.mes; inp.count = !!P.count;
          inp.ready = !!P.ready || (inXR && g.phase === 'place' && !!P.use);      // in a headset, a trigger says you are ready
          inp.invoke = !!P.invoke || (inXR && !!P.use);                           // and with the cross in hand, invokes it: the waving you do yourself
          if (P.grab) { inp.grab = P.grabHand || 0; inp.anyHand = !inXR; }
          if (P.bat) inp.bat = P.batYaw !== undefined ? P.batYaw : S.batAim;
          if (P.fling) inp.fling = P.fling;
          inp.lower = !!P.lower;
          S.pending = {};
          if (guest && (inp.use || inp.snatch || inp.mes || inp.count || inp.ready || inp.invoke || P.grab || P.bat)) {
            edges = {}; if (inp.ready) edges.ready = 1; if (inp.invoke) edges.invoke = 1; if (inp.use) edges.use = 1; if (inp.snatch) edges.snatch = 1; if (inp.mes) edges.mes = 1; if (inp.count) edges.count = 1;
            if (P.grab) { edges.grab = inp.grab; if (inp.anyHand) edges.anyHand = 1; } if (P.bat) edges.bat = inp.bat;
          }
        } else { inp.lower = inp.jump = inp.use = inp.snatch = inp.mes = inp.count = inp.ready = inp.invoke = false; inp.grab = null; inp.bat = null; inp.rdx = inp.rdz = 0; inp.pull = null; inp.fling = null; }
        if (guest) { if (g.phase !== 'deal' && g.phase !== 'over' && !me.bat) movePlayer(g, me, STEP_DT, inp); }
        else stepGame(g, STEP_DT, hosting ? hostInputs(inp, first) : inp);
        first = false; S.acc -= STEP_DT; n++;
      }
      if (n === 4) S.acc = 0;
      if (guest) {
        if (inp.yaw !== undefined) me.yaw = inp.yaw;
        me.shield = !!inp.shield && me.role === 'human';
        guestTick(g, dt, time); guestSend(inp, edges, time);
      } else {
        S.botT += dt; if (S.botT > 2) { S.botT = 0; botCounts(g); }
        if (hosting && (g.events.length || time - S.net.snapT > 80)) {
          // guests draw from these; anything that just happened goes out with a fresh picture of the field
          S.net.snapT = time; S.net.pub('snap', encodeSnap(g));
          if (g.events.length) S.net.pub('ev', { l: g.events });
        }
      }
      handleEvents();
      if (!S.g) return;
      // footsteps on the boards, so you can hear who is running
      for (const a of g.agents) {
        if (!a.moving || !a.grounded || a.ghost || a.post === 2) continue;
        const t0 = S.stepT.get(a.id) || 0;
        if (g.t - t0 > (a.running ? 0.24 : a.sneak ? 0.62 : a.post === 1 ? 0.5 : 0.34)) { S.stepT.set(a.id, g.t); const d = Math.hypot(a.x - me.x, a.z - me.z), loud = a.sneak ? 0.1 : a.running ? 1.3 : a.post === 1 ? 0.5 : 1; if (d < 13) audio.step(a.x, a.y, a.z, (a === me ? 0.35 : 0.9) * loud); }
      }
    }
    // camera
    if (inXR) {
      const cs = Math.cos(xr.rigYaw), sn = Math.sin(xr.rigYaw), hx = cam.position.x, hz = cam.position.z;
      rig.rotation.set(0, xr.rigYaw, 0);
      // ducked with the stick rather than your knees: the whole room sinks so your eyes are where they should be
      const sink = xr.duck > xr.phys ? Math.min(0, POST_EYE[me.post] - cam.position.y) : 0;
      rig.position.set(me.x - (hx * cs + hz * sn), me.y + xr.eye + sink, me.z - (-hx * sn + hz * cs));
    } else {
      rig.rotation.set(0, 0, 0); rig.position.set(me.x, me.y, me.z);
      const eye = me.cling ? Math.min(1.62, me.cling.lip + 0.1 - me.y) : me.stun > 0 ? 1.3 : me.onBars ? 1.55 : POST_EYE[me.post || 0];
      cam.position.set(0, cam.position.y + (eye - cam.position.y) * Math.min(1, dt * 8), 0);
      cam.rotation.set(S.look.pitch, S.look.yaw + Math.PI, 0, 'YXZ');
    }
    // where Bat would land
    S.batT -= dt;
    if (S.batT <= 0) {
      S.batT = 0.15;
      const L = me.role === 'vampire' && me.powers.bat && g.phase === 'play' && me.stun <= 0 && !me.bat ? batLanding(g, me, S.batAim) : null;
      world.batRing.visible = !!L; if (L) world.batRing.position.set(L.x, L.y + 0.06, L.z);
    }
    // darker still down in the catacombs; and after a count on the ground, a marker on the nearest wood
    const under = me.layer >= 0 && !me.ghost;
    if (S.under !== under) { S.under = under; world.setFog(g.opts.dark || 'dark', under); }
    if (me.onWood || me.ghost || me.grace > 0 || g.phase !== 'play') S.woodT = null;
    else if (me.stun > 0 && !S.woodT && me.grounded) { const e = nearestWood(g.F, me.x, me.z); S.woodT = e ? { x: e.wx, y: g.F.nodes[e.node].y, z: e.wz } : null; }
    world.woodMark.visible = !!S.woodT; if (S.woodT) world.woodMark.position.set(S.woodT.x, S.woodT.y, S.woodT.z);
    world.sync(g, dt, me, { firstPerson: true, handObjs: inXR ? xr.handObjs : null });
    updateHud(time);
    audio.listen(me.x, me.y + 1.6, me.z, Math.sin(inp.yaw || 0), Math.cos(inp.yaw || 0));
    S.ear.x = me.x; S.ear.y = me.y + 1.6; S.ear.z = me.z;
  } else {
    const o = S.orbit; if (o.auto) o.yaw += dt * 0.07;
    rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0);
    if (xr.session) {
      // waiting in the headset for the host to deal: stand at the edge of the lot
      rig.position.set(0, xr.eye, 23);
      world.drawHud([{ text: S.net ? `Room ${S.net.room}` : 'Vampire tag', size: 34, color: '#c9ae7a' }, { text: 'Waiting for the host to deal.', size: 26 }]);
    } else {
      if (castView()) {
        // the cast page: stand close to the one being made, who turns on the spot
        const c = S.castOrbit, M = world.MODEL_AT;
        cam.position.set(M.x + Math.sin(c.yaw) * Math.cos(c.pitch) * c.dist, M.y + 0.9 + Math.sin(c.pitch) * c.dist, M.z + Math.cos(c.yaw) * Math.cos(c.pitch) * c.dist);
        cam.lookAt(M.x, M.y + 0.72, M.z); world.tickModel(time, S.castClose ? c.yaw + Math.sin(time * 0.0006) * 0.7 : null);
        const p = S.castClose && world.modelPerson();                      // working on the face: come in close to it
        if (p) { const y = M.y + p.av.headY - 0.02, d = 0.34 * c.dist / 2.5 + 0.24; cam.position.set(M.x + Math.sin(c.yaw) * Math.cos(c.pitch) * d, y + Math.sin(c.pitch) * d, M.z + Math.cos(c.yaw) * Math.cos(c.pitch) * d); cam.lookAt(M.x, y - 0.01, M.z); }
      } else {
        cam.position.set(Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist, Math.sin(o.pitch) * o.dist + 1, Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist);
        cam.lookAt(0, 1.2, 0);
      }
    }
  }
  if (S.net) S.net.tick(time);
  if (S.voice) {
    // voices come from where their owners are standing; in the lobby everyone is at your ear
    for (const cid of S.voice.peers.keys()) {
      const seat = S.seatOf[cid], a = S.g && seat !== undefined ? S.g.agents[seat] : null;
      if (a && S.mode === 'play') S.voice.place(cid, a.x, a.y + 1.5, a.z); else S.voice.place(cid, S.ear.x, S.ear.y, S.ear.z);
    }
  }
  if (!S.skipRender) world.renderer.render(world.scene, cam);
}

// =============================== boot ===============================

function start(saved) {
  saved = saved || {};
  try { const o = JSON.parse(store.get('vt.opts') || 'null'); if (o) Object.assign(S.opts, o); } catch { /* defaults */ }
  if (saved.opts) Object.assign(S.opts, saved.opts);
  S.opts.players = Math.max(5, Math.min(14, S.opts.players | 0 || 8));
  try { const sl = JSON.parse(store.get('vt.slots') || '[]'); if (Array.isArray(sl)) S.slots = sl.filter(s => s && typeof s.name === 'string' && typeof s.code === 'string').slice(0, 12); } catch { /* none */ }
  world = createWorld($('view'));
  world.setGround(S.opts.ground); world.setRealistic(S.opts.figures !== 'simple'); world.setGraphics(S.opts.graphics);
  speech.init();
  initOptions(); initDesigner(); initInput(); initXR(); initRoom();
  castUI = initCast({ S, world, audio, speech, modelAt: () => ({ x: 0, y: 0, z: 21 }) });
  let field = null, source = 'castle';
  const code = saved.field || store.get('vt.work');
  if (code) { try { field = decodeField(code); source = saved.source || store.get('vt.source') || 'custom'; } catch { field = null; } }
  if (!field || (source !== 'custom' && !PRESETS.some(p => p.id === source))) { field = PRESETS[0].make(); source = 'castle'; }
  setField(field, source, true);
  if (saved.tab) showTab(saved.tab);
  world.renderer.setAnimationLoop(frame);
  window.claude?.hot?.snapshot?.(() => ({ field: encodeField(S.field), source: S.source, opts: S.opts, tab: S.tab }));
  window.__vt = { S, world, xr, frame, audio, speech, sayLine, cast: castUI };   // handy in the console
}
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data ?? {});
