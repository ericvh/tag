// voice.js — voice between everyone in a room, peer to peer over WebRTC.
// The relay only carries the handshakes (offers, answers, ICE candidates).
// During a game each voice is placed at its speaker's position, so people
// nearby are loud and people across the field are faint.

export const DEFAULT_ICE = [{ urls: 'stun:stun.l.google.com:19302' }];

// send(toCid, msg) delivers a handshake message; getCtx() returns the page's AudioContext
export function createVoice({ myCid, send, getCtx, ice, onChange }) {
  const peers = new Map();          // cid -> { pc, el, pan, gain, state }
  let stream = null, muted = false, on = false;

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
    pc.onicecandidate = e => { if (e.candidate) send(cid, { t: 'ice', c: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => { p.state = pc.connectionState; if (pc.connectionState === 'failed' || pc.connectionState === 'closed') drop(cid); onChange && onChange(); };
    pc.ontrack = e => {
      const ms = e.streams[0] || new MediaStream([e.track]);
      // Chrome only lets a remote stream into Web Audio once an element is playing it, so play it muted
      p.el = new Audio(); p.el.srcObject = ms; p.el.muted = true; p.el.play().catch(() => {});
      const ctx = getCtx();
      if (ctx) {
        const src = ctx.createMediaStreamSource(ms);
        p.gain = ctx.createGain(); p.gain.gain.value = 1.6;
        p.pan = ctx.createPanner(); p.pan.panningModel = 'HRTF'; p.pan.distanceModel = 'inverse'; p.pan.refDistance = 2.5; p.pan.rolloffFactor = 1.5; p.pan.maxDistance = 60;
        src.connect(p.gain); p.gain.connect(p.pan); p.pan.connect(ctx.destination);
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
    if (p.pan) p.pan.disconnect();
    onChange && onChange();
  }

  // where to hear this person from; null puts them right at your ear (the lobby)
  function place(cid, x, y, z) {
    const p = peers.get(cid); if (!p || !p.pan) return;
    if (p.pan.positionX) { p.pan.positionX.value = x; p.pan.positionY.value = y; p.pan.positionZ.value = z; } else p.pan.setPosition(x, y, z);
  }

  function setMuted(m) { muted = m; if (stream) for (const t of stream.getAudioTracks()) t.enabled = !m; onChange && onChange(); }
  function close() { for (const cid of [...peers.keys()]) drop(cid); if (stream) for (const t of stream.getTracks()) t.stop(); stream = null; on = false; }

  return { enable, meet, signal, drop, place, setMuted, close, get on() { return on; }, get muted() { return muted; }, peers,
    connected: () => [...peers.values()].filter(p => p.state === 'connected').length };
}
