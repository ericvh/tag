// voice.js — voice between everyone in a room, peer to peer over WebRTC.
// The relay only carries the handshakes (offers, answers, ICE candidates).
// During a game each voice is placed at its speaker's position, so people
// nearby are loud and people across the field are faint.
//
// The headset app (native/net/voice.gd) can only open data channels, not audio tracks, so every
// call also has a data channel both sides agree on beforehand: number 1, "voice", unordered, no
// resending. The app says {"voice":"mulaw16"} on it, and from then on each side sends sound there:
// packets of a two-byte sequence number and 20 ms of 16 kHz mono, one mu-law byte a sample.

export const DEFAULT_ICE = [{ urls: 'stun:stun.l.google.com:19302' }];

const RAW_RATE = 16000, RAW_CHUNK = 320;
const muEnc = v => { let s = Math.trunc(Math.max(-1, Math.min(1, v)) * 32635), g = 0; if (s < 0) { g = 0x80; s = -s; } s += 132; let e = 7; for (let m = 0x4000; e > 0 && !(s & m); m >>= 1) e--; return ~(g | (e << 4) | ((s >> (e + 3)) & 15)) & 255; };
const MU = Float32Array.from({ length: 256 }, (_, i) => { const b = ~i & 255, s = (((b & 15) << 3) + 132 << ((b >> 4) & 7)) - 132; return (b & 128 ? -s : s) / 32768; });

// Two small audio processors: one turns the microphone into 16 kHz chunks, one plays such chunks back.
const WORKLET = `
registerProcessor('vt-raw-mic', class extends AudioWorkletProcessor {
  constructor() { super(); this.out = new Float32Array(${RAW_CHUNK}); this.n = 0; this.ph = 0; this.sum = 0; this.k = 0; }
  process([input]) {
    const ch = input[0]; if (!ch) return true;
    for (const v of ch) {
      this.sum += v; this.k++; this.ph += ${RAW_RATE} / sampleRate;
      if (this.ph >= 1) { this.ph -= 1; this.out[this.n++] = this.sum / this.k; this.sum = 0; this.k = 0; if (this.n === ${RAW_CHUNK}) { this.port.postMessage(this.out.slice()); this.n = 0; } }
    }
    return true;
  }
});
registerProcessor('vt-raw-play', class extends AudioWorkletProcessor {
  constructor() { super(); this.q = []; this.have = 0; this.at = 0; this.dry = true; this.port.onmessage = e => { if (this.have < ${RAW_RATE} / 4) { this.q.push(e.data); this.have += e.data.length; } }; }
  process(_, [output]) {
    const ch = output[0], step = ${RAW_RATE} / sampleRate;
    if (this.dry && this.have >= ${RAW_CHUNK} * 3) this.dry = false;      // hold a little back, so that late packets are not gaps
    if (this.dry) return true;
    for (let i = 0; i < ch.length; i++) {
      const c = this.q[0]; if (!c) { this.dry = true; break; }
      const j = this.at | 0, a = c[j], b = j + 1 < c.length ? c[j + 1] : this.q[1] ? this.q[1][0] : a;
      ch[i] = a + (b - a) * (this.at - j); this.at += step;
      if (this.at >= c.length) { this.at -= c.length; this.have -= c.length; this.q.shift(); }
    }
    return true;
  }
});`;

// send(toCid, msg) delivers a handshake message; getCtx() returns the page's AudioContext
export function createVoice({ myCid, send, getCtx, ice, onChange }) {
  const peers = new Map();          // cid -> { pc, el, pan, gain, state }
  let stream = null, muted = false, on = false, worklet = null, mic = null, seq = 0;

  const loadWorklet = ctx => worklet || (worklet = ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))));

  // The far end is the headset app: send my microphone, and expect theirs, on the data channel.
  async function rawVoice(p) {
    const ctx = getCtx(); if (p.raw || !ctx || !ctx.audioWorklet) return;
    p.raw = true;
    await loadWorklet(ctx);
    if (!on || p.pc.connectionState === 'closed') return;
    p.play = new AudioWorkletNode(ctx, 'vt-raw-play', { numberOfInputs: 0, outputChannelCount: [1] });
    placed(p, p.play, ctx);
    if (!mic) {
      mic = { src: ctx.createMediaStreamSource(stream), node: new AudioWorkletNode(ctx, 'vt-raw-mic', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' }) };
      mic.src.connect(mic.node);
      mic.node.port.onmessage = e => {
        if (muted) return;
        const b = new Uint8Array(RAW_CHUNK + 2); b[0] = seq & 255; b[1] = (seq >> 8) & 255; seq++;
        for (let i = 0; i < RAW_CHUNK; i++) b[i + 2] = muEnc(e.data[i]);
        for (const q of peers.values()) if (q.raw && q.dc.readyState === 'open' && q.dc.bufferedAmount < 16000) { try { q.dc.send(b); } catch { /* closing */ } }
      };
    }
    onChange && onChange();
  }

  // a voice, made to come from somewhere
  function placed(p, src, ctx) {
    p.gain = ctx.createGain(); p.gain.gain.value = 1.6;
    p.pan = ctx.createPanner(); p.pan.panningModel = 'HRTF'; p.pan.distanceModel = 'inverse'; p.pan.refDistance = 2.5; p.pan.rolloffFactor = 1.5; p.pan.maxDistance = 60;
    src.connect(p.gain); p.gain.connect(p.pan); p.pan.connect(ctx.destination);
  }

  async function enable() {
    if (on) return;
    if (!window.RTCPeerConnection || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('This browser, or the frame this page is in, does not allow voice.');
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    on = true; setMuted(muted);
  }

  function peer(cid) {
    let p = peers.get(cid);
    if (p) return p;
    const pc = new RTCPeerConnection({ iceServers: ice && ice.length ? ice : DEFAULT_ICE });
    p = { pc, el: null, pan: null, gain: null, state: 'new', queued: [], haveRemote: false };
    peers.set(cid, p);
    for (const t of stream.getAudioTracks()) pc.addTrack(t, stream);
    p.dc = pc.createDataChannel('voice', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 }); p.dc.binaryType = 'arraybuffer';
    p.dc.onmessage = e => {
      if (typeof e.data === 'string') { let m; try { m = JSON.parse(e.data); } catch { return; } if (m && m.voice === 'mulaw16') rawVoice(p).catch(err => console.warn('voice', err)); return; }
      if (!p.play || e.data.byteLength < 3 || e.data.byteLength > 2000) return;
      const b = new Uint8Array(e.data, 2), f = new Float32Array(b.length);
      for (let i = 0; i < b.length; i++) f[i] = MU[b[i]];
      p.heard = (p.heard || 0) + 1; p.play.port.postMessage(f, [f.buffer]);
    };
    pc.onicecandidate = e => { if (e.candidate) send(cid, { t: 'ice', c: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => { p.state = pc.connectionState; if (pc.connectionState === 'failed' || pc.connectionState === 'closed') drop(cid); onChange && onChange(); };
    pc.ontrack = e => {
      const ms = e.streams[0] || new MediaStream([e.track]);
      // Chrome only lets a remote stream into Web Audio once an element is playing it, so play it muted
      p.el = new Audio(); p.el.srcObject = ms; p.el.muted = true; p.el.play().catch(() => {});
      const ctx = getCtx();
      if (ctx) {
        placed(p, ctx.createMediaStreamSource(ms), ctx);
      } else { p.el.muted = false; }
      onChange && onChange();
    };
    return p;
  }

  // Both sides learn about each other at about the same time; the one with the smaller id makes the call.
  async function meet(cid) {
    if (!on || cid === myCid || peers.has(cid) || !(myCid < cid)) return;
    const p = peer(cid);
    const offer = await p.pc.createOffer(); await p.pc.setLocalDescription(offer);
    send(cid, { t: 'offer', sdp: p.pc.localDescription.sdp });
  }

  async function signal(from, m) {
    if (!on) return;
    try {
      if (m.t === 'offer') {
        if (peers.has(from)) drop(from);
        const p = peer(from);
        await p.pc.setRemoteDescription({ type: 'offer', sdp: m.sdp }); p.haveRemote = true;
        const ans = await p.pc.createAnswer(); await p.pc.setLocalDescription(ans);
        send(from, { t: 'answer', sdp: p.pc.localDescription.sdp });
        for (const c of p.queued.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
      } else if (m.t === 'answer') {
        const p = peers.get(from); if (!p) return;
        await p.pc.setRemoteDescription({ type: 'answer', sdp: m.sdp }); p.haveRemote = true;
        for (const c of p.queued.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
      } else if (m.t === 'ice') {
        const p = peers.get(from); if (!p) return;
        if (p.haveRemote) await p.pc.addIceCandidate(m.c).catch(() => {}); else p.queued.push(m.c);
      }
    } catch (e) { console.warn('voice handshake', e); }
  }

  function drop(cid) {
    const p = peers.get(cid); if (!p) return;
    peers.delete(cid);
    try { p.pc.close(); } catch { /* already closed */ }
    if (p.el) { p.el.srcObject = null; }
    if (p.play) p.play.disconnect();
    if (p.pan) p.pan.disconnect();
    onChange && onChange();
  }

  // where to hear this person from; null puts them right at your ear (the lobby)
  function place(cid, x, y, z) {
    const p = peers.get(cid); if (!p || !p.pan) return;
    if (p.pan.positionX) { p.pan.positionX.value = x; p.pan.positionY.value = y; p.pan.positionZ.value = z; } else p.pan.setPosition(x, y, z);
  }

  function setMuted(m) { muted = m; if (stream) for (const t of stream.getAudioTracks()) t.enabled = !m; onChange && onChange(); }
  function close() { for (const cid of [...peers.keys()]) drop(cid); if (mic) { mic.src.disconnect(); mic.node.port.onmessage = null; mic = null; } if (stream) for (const t of stream.getTracks()) t.stop(); stream = null; on = false; }

  return { enable, meet, signal, drop, place, setMuted, close, get on() { return on; }, get muted() { return muted; }, peers,
    connected: () => [...peers.values()].filter(p => p.state === 'connected').length };
}
