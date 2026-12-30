// world.js — everything you see: the night playground built from a compiled
// field, the players, the weapons, speech bubbles and the in-headset HUD.

import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
import { T, DX, DZ, CELL, LVL } from './fields.js';
import { surfH, cellX, cellZ } from './sim.js';
import { SKIN, HAIRCOL, FUR, lookFor, drawLogo } from './cast.js';
import { createCine } from './cine.js';

export { THREE };

const FLAT = t => t === T.DECK || t === T.BRIDGE || t === T.TUNNEL || t === T.TOWER || t === T.TURRET || t === T.NET;

// ---- small procedural textures ------------------------------------------------

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  return t;
}
const rnd = (() => { let s = 12345; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();

function makeTextures() {
  const grain = canvasTex(64, 256, (g, w, h) => {
    g.fillStyle = '#e9e9e9'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) { { const v = rnd() < 0.55 ? 30 : 255; g.fillStyle = `rgba(${v},${v * 0.95},${v * 0.85},${0.04 + rnd() * 0.07})`; } g.fillRect(rnd() * w, 0, 1 + rnd() * 2, h); }
    for (let i = 0; i < 5; i++) { g.fillStyle = 'rgba(40,30,20,0.25)'; g.beginPath(); g.ellipse(rnd() * w, rnd() * h, 2 + rnd() * 3, 4 + rnd() * 6, 0, 0, 7); g.fill(); }
  });
  const pickets = canvasTex(256, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const n = 7, pw = w / n;
    for (let i = 0; i < n; i++) { const v = 150 + rnd() * 50; g.fillStyle = `rgb(${v},${v * 0.93},${v * 0.74})`; g.fillRect(i * pw + pw * 0.16, 0, pw * 0.68, h); }
  });
  const net = canvasTex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h); g.strokeStyle = '#c9b88a'; g.lineWidth = 7;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32, h); g.stroke(); g.beginPath(); g.moveTo(0, i * 32); g.lineTo(w, i * 32); g.stroke(); }
  });
  const mulch = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#4a3828'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { const v = 40 + rnd() * 70; g.fillStyle = `rgb(${v + 20},${v},${v * 0.7})`; g.save(); g.translate(rnd() * w, rnd() * h); g.rotate(rnd() * 3.14); g.fillRect(0, 0, 2 + rnd() * 7, 1 + rnd() * 2); g.restore(); }
  }, 34);
  const lava = canvasTex(256, 256, (g, w, h) => {
    const pts = []; for (let i = 0; i < 30; i++) pts.push([rnd() * w, rnd() * h]);
    const img = g.createImageData(w, h), d = img.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let d1 = 1e9, d2 = 1e9;
      for (const [px, py] of pts) {                       // nearest two plate centres, wrapping at the edges so it tiles
        let dx = Math.abs(x - px), dy = Math.abs(y - py); if (dx > w / 2) dx = w - dx; if (dy > h / 2) dy = h - dy;
        const dd = Math.hypot(dx, dy); if (dd < d1) { d2 = d1; d1 = dd; } else if (dd < d2) d2 = dd;
      }
      const seam = Math.max(0, 1 - (d2 - d1) / 9), hot = seam * seam, n = rnd();
      const crust = 0.55 + 0.45 * Math.min(1, d1 / 26);    // plates are darkest at their edges, ashy in the middle
      const i = (y * w + x) * 4;
      d[i] = Math.min(255, 44 * crust + n * 14 + hot * 150 + seam * 36);     // seams stay a dull red-orange: no brighter than moonlit wood
      d[i + 1] = Math.min(255, 24 * crust + n * 8 + hot * hot * 52 + seam * 5);
      d[i + 2] = Math.min(255, 22 * crust + n * 8 + hot * hot * hot * 10);
      d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, 22);
  const glow = canvasTex(64, 64, (g, w, h) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  return { grain, pickets, net, mulch, lava, glow };
}

const numTex = new Map();
function numberTexture(n) {
  if (!numTex.has(n)) numTex.set(n, canvasTex(64, 64, (g) => {
    g.clearRect(0, 0, 64, 64); g.fillStyle = '#fff'; g.font = '700 46px "Atkinson Hyperlegible", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 32, 35);
  }));
  return numTex.get(n);
}


// =============================== world ===============================

export function createWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  const NIGHT = 0x070c1c;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(NIGHT);
  scene.fog = new THREE.FogExp2(NIGHT, 0.014);
  const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 420);
  const rig = new THREE.Group(); rig.add(camera); scene.add(rig);
  const tex = makeTextures();

  // moonlight, sky glow, and one sodium lamp at the edge of the lot
  const hemi = new THREE.HemisphereLight(0x93a8dc, 0x2a2118, 1.9); scene.add(hemi);
  const moonDir = new THREE.Vector3(-0.45, 0.62, -0.64).normalize();
  const moonLight = new THREE.DirectionalLight(0xc6d4ff, 2.6); moonLight.position.copy(moonDir).multiplyScalar(50); scene.add(moonLight);
  const lamp = new THREE.PointLight(0xffb060, 260, 34, 1.8); lamp.position.set(19.5, 5.2, 19.5); scene.add(lamp);
  const lampPost = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 5.2, 8), new THREE.MeshLambertMaterial({ color: 0x30343c })); lampPost.position.set(19.5, 2.6, 19.5); scene.add(lampPost);
  const lampHead = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffc98a, fog: false })); lampHead.position.copy(lamp.position); scene.add(lampHead);

  const moon = new THREE.Mesh(new THREE.SphereGeometry(9, 24, 16), new THREE.MeshBasicMaterial({ color: 0xeef2ff, fog: false })); moon.position.copy(moonDir).multiplyScalar(300); scene.add(moon);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.glow, color: 0x9db2ff, transparent: true, opacity: 0.35, fog: false, depthWrite: false })); halo.scale.set(110, 110, 1); halo.position.copy(moon.position); scene.add(halo);
  {
    const n = 700, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const a = rnd() * 6.283, e = Math.asin(0.04 + rnd() * 0.96), r = 380; pos[i * 3] = Math.cos(a) * Math.cos(e) * r; pos[i * 3 + 1] = Math.sin(e) * r; pos[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r; }
    const gm = new THREE.BufferGeometry(); gm.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    scene.add(new THREE.Points(gm, new THREE.PointsMaterial({ color: 0xcfd8ff, size: 1.6, sizeAttenuation: false, fog: false })));
  }
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(170, 170), new THREE.MeshLambertMaterial({ map: tex.mulch, color: 0x9a9a9a }));
  ground.rotation.x = -Math.PI / 2; scene.add(ground);
  // The ground can be dressed as lava. It is only a surface: no light of its own, so the night stays dark.
  let groundKind = 'mulch';
  const stillLava = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function setGround(kind) {
    groundKind = kind === 'lava' ? 'lava' : 'mulch';
    ground.material.map = groundKind === 'lava' ? tex.lava : tex.mulch;
    ground.material.color.setHex(groundKind === 'lava' ? 0xa8a8a8 : 0x9a9a9a);
    ground.material.needsUpdate = true;
    if (cine) cine.setGround();
  }
  // How thick the dark is. Thin for looking over a field, thick while a game is on so there is somewhere to hide.
  const FOG = { preview: 0.014, moonlit: 0.03, dark: 0.085, pitch: 0.13 };
  function setFog(level, under) { scene.fog.density = (FOG[level] || FOG.preview) * (under ? 1.5 : 1); }
  function tickGround(dt) { if (cine) cine.tick(dt); if (groundKind === 'lava' && !stillLava) { tex.lava.offset.x += dt * 0.006; tex.lava.offset.y += dt * 0.0035; } }
  {
    // a dark tree line round the lot
    const n = 90, trees = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 7), new THREE.MeshLambertMaterial({ color: 0x0d1a16 }), n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
    for (let i = 0; i < n; i++) { const a = i / n * 6.283 + rnd() * 0.05, r = 40 + rnd() * 22, h = 8 + rnd() * 10; p.set(Math.cos(a) * r, h / 2, Math.sin(a) * r); s.set(2.2 + rnd() * 2.2, h, 2.2 + rnd() * 2.2); trees.setMatrixAt(i, m.compose(p, q, s)); }
    scene.add(trees);
  }

  // shared materials and geometry
  const M = {
    wood: new THREE.MeshLambertMaterial({ map: tex.grain }),
    panel: new THREE.MeshLambertMaterial({ map: tex.pickets, alphaTest: 0.5, side: THREE.DoubleSide }),
    net: new THREE.MeshLambertMaterial({ map: tex.net, alphaTest: 0.4, side: THREE.DoubleSide }),
    plain: new THREE.MeshLambertMaterial({ color: 0xffffff }),
    tire: new THREE.MeshLambertMaterial({ color: 0x1b1d22 }),
  };
  // The cinematic look (cine.js). Plain is the game as it was drawn before.
  const cine = createCine({ renderer, scene, camera, hemi, moonLight, lamp, ground, tex, M });
  function setGraphics(mode) { cine.set(mode); }
  const G = {
    box: new THREE.BoxGeometry(1, 1, 1), plane: new THREE.PlaneGeometry(1, 1), cyl: new THREE.CylinderGeometry(1, 1, 1, 9),
    pyr: new THREE.ConeGeometry(1, 1, 4), cone: new THREE.ConeGeometry(1, 1, 12), tire: new THREE.TorusGeometry(0.3, 0.11, 8, 16),
  };

  let fieldGroup = null;

  function setField(F) {
    if (fieldGroup) { scene.remove(fieldGroup); fieldGroup.traverse(o => { if (o.isInstancedMesh) o.dispose(); }); }
    fieldGroup = buildField(F);
    scene.add(fieldGroup);
  }

  function buildField(F) {
    const grp = new THREE.Group();
    const L = { box: [], panel: [], net: [], cyl: [], pyr: [], cone: [], tire: [] };
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ');
    const P = new THREE.Vector3(), S = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
    const col = new THREE.Color();
    const woodCol = (k, dark = 1) => { const h = Math.sin(k * 12.9898) * 43758.5453, f = h - Math.floor(h); return col.setRGB((0.52 + f * 0.16) * dark, (0.40 + f * 0.13) * dark, (0.24 + f * 0.08) * dark).getHex(); };
    const put = (list, x, y, z, sx, sy, sz, yaw, c, pitch = 0) => { e.set(pitch, yaw, 0); q.setFromEuler(e); list.push({ m: new THREE.Matrix4().compose(P.set(x, y, z), q, S.set(sx, sy, sz)), c }); };
    // place with explicit axes (may be sheared): used for anything that follows a slope
    const putB = (list, x, y, z, ax, ay, az, sx, sy, sz, c) => { const mm = new THREE.Matrix4().makeBasis(X.copy(ax).multiplyScalar(sx), Y.copy(ay).multiplyScalar(sy), Z.copy(az).multiplyScalar(sz)); mm.setPosition(x, y, z); list.push({ m: mm, c }); };
    const edge = (c, d) => surfH(F, F.ox + (c % F.w + 0.5 + DX[d] * 0.46) * CELL, F.oz + (((c / F.w) | 0) + 0.5 + DZ[d] * 0.46) * CELL);
    const nbr = (c, d) => { const x = c % F.w + DX[d], z = ((c / F.w) | 0) + DZ[d]; return (x < 0 || z < 0 || x >= F.w || z >= F.h) ? -1 : z * F.w + x; };
    const UP = new THREE.Vector3(0, 1, 0), ax = new THREE.Vector3(), ay = new THREE.Vector3(), az = new THREE.Vector3();
    const H2 = CELL / 2;

    const planks = (cx, cz, h, alongX, k, n = 5, sag = 0) => {
      const w = CELL / n;
      for (let i = 0; i < n; i++) {
        const o = -H2 + w * (i + 0.5), dy = sag ? -sag * Math.sin(Math.PI * (i + 0.5) / n) : 0;
        if (alongX) put(L.box, cx, h - 0.03 + dy, cz + o, CELL, 0.06, w - 0.025, 0, woodCol(k * 7 + i));
        else put(L.box, cx + o, h - 0.03 + dy, cz, w - 0.025, 0.06, CELL, 0, woodCol(k * 7 + i));
      }
    };

    for (let c = 0; c < F.n; c++) {
      const t = F.t[c]; if (!t) continue;
      const cx = cellX(F, c), cz = cellZ(F, c), h = F.l[c] * LVL, r = F.r[c], ew = (r & 1) === 1;
      if (t === T.DECK || t === T.TOWER || t === T.TURRET) planks(cx, cz, h, (F.l[c] & 1) === 0, c);
      if (t === T.BRIDGE) planks(cx, cz, h, !ew, c, 7, 0.05);
      if (t === T.TUNNEL) {
        planks(cx, cz, h, ew, c);
        planks(cx, cz, h + 1.78, !ew, c + 3, 4);
        for (const s of [-1, 1]) put(L.box, cx + (ew ? 0 : s * (H2 - 0.06)), h + 1.69, cz + (ew ? s * (H2 - 0.06) : 0), ew ? CELL : 0.1, 0.1, ew ? 0.1 : CELL, 0, woodCol(c, 0.8));
      }
      if (t === T.TOWER || t === T.TURRET) {
        const ph = t === T.TOWER ? 2.15 : 2.5, inset = H2 - 0.09;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(L.box, cx + sx * inset, h + ph / 2, cz + sz * inset, 0.12, ph, 0.12, 0, woodCol(c + sx + sz * 3, 0.8));
        if (t === T.TOWER) {
          put(L.pyr, cx, h + ph + 0.6, cz, CELL * 0.86, 1.2, CELL * 0.86, Math.PI / 4, [0x6a4a3a, 0x4d6278, 0x5a6b4a][c % 3]);
          put(L.cone, cx, h + ph + 1.5, cz, 0.05, 0.7, 0.05, 0, 0x8a8f9a);
          put(L.box, cx + 0.17, h + ph + 1.68, cz, 0.3, 0.17, 0.015, 0, [0xb5483f, 0xd0b04a, 0x4f79b0][c % 3]);
        } else {
          put(L.cone, cx, h + ph + 0.85, cz, CELL * 0.7, 1.7, CELL * 0.7, 0, 0x44546e);
          put(L.box, cx + 0.15, h + ph + 1.9, cz, 0.26, 0.15, 0.015, 0, 0xb5483f);
          put(L.cone, cx, h + ph + 1.85, cz, 0.04, 0.5, 0.04, 0, 0x8a8f9a);
        }
      }
      if (t === T.RAMP || t === T.SLIDE) {
        const hb = F.hB[c], hf = F.hF[c], rise = hf - hb, len = Math.hypot(CELL, rise);
        ax.set(DX[r] * CELL / len, rise / len, DZ[r] * CELL / len);          // up the slope
        az.set(-DZ[r], 0, DX[r]);                                             // across it
        ay.crossVectors(az, ax).normalize(); if (ay.y < 0) ay.negate();
        const my = (hb + hf) / 2;
        if (t === T.SLIDE) {
          putB(L.box, cx - ay.x * 0.03, my - 0.03, cz - ay.z * 0.03, ax, ay, az, len, 0.05, CELL - 0.34, 0x8796a3);
          for (const s of [-1, 1]) putB(L.box, cx + az.x * s * (H2 - 0.13), my + 0.12, cz + az.z * s * (H2 - 0.13), ax, ay, az, len, 0.34, 0.07, woodCol(c + s, 0.85));
        } else if (Math.abs(rise) > 1.05) {
          // cargo net between two rails
          putB(L.net, cx, my + 0.02, cz, az, ax, ay, CELL - 0.2, len, 1, 0xffffff);
          for (const s of [-1, 1]) putB(L.box, cx + az.x * s * (H2 - 0.07), my - 0.04, cz + az.z * s * (H2 - 0.07), ax, ay, az, len, 0.12, 0.12, woodCol(c + s, 0.8));
          for (const u of [0.02, 0.98]) putB(L.box, cx + DX[r] * (u - 0.5) * CELL, hb + rise * u - 0.04, cz + DZ[r] * (u - 0.5) * CELL, ax, ay, az, 0.1, 0.1, CELL - 0.1, woodCol(c + u, 0.8));
        } else {
          putB(L.box, cx, my - 0.03, cz, ax, ay, az, len, 0.06, CELL - 0.06, woodCol(c));
          for (let i = 1; i <= 4; i++) { const u = i / 5; putB(L.box, cx + DX[r] * (u - 0.5) * CELL, hb + rise * u + 0.015, cz + DZ[r] * (u - 0.5) * CELL, ax, ay, az, 0.05, 0.035, CELL - 0.25, woodCol(c + i, 0.8)); }
        }
        // side rails follow the slope, pickets stay upright
        for (const s of [-1, 1]) {
          const d = (r + (s > 0 ? 1 : 3)) & 3;
          if (F.rail[c * 4 + d] !== 1 || t === T.SLIDE) continue;
          const ox = DX[d] * (H2 - 0.04), oz = DZ[d] * (H2 - 0.04);
          putB(L.panel, cx + ox, my + 0.5, cz + oz, ax, UP, az, len, 0.9, 1, 0xffffff);
          putB(L.box, cx + ox, my + 0.98, cz + oz, ax, ay, az, len, 0.07, 0.09, woodCol(c + d, 0.85));
        }
      }
      if (t === T.BEAM) {
        put(L.box, cx, h - 0.07, cz, ew ? CELL : 0.32, 0.14, ew ? 0.32 : CELL, 0, woodCol(c));
        put(L.box, cx, (h - 0.14) / 2, cz, 0.13, Math.max(0.05, h - 0.14), 0.13, 0, woodCol(c + 1, 0.75));
      }
      if (t === T.STUMPS) {
        for (let i = 0; i < 4; i++) {
          const o = -H2 + CELL * (i + 0.5) / 4, zz = (i & 1 ? 0.1 : -0.1), rad = 0.2 + ((c * 3 + i) % 3) * 0.02;
          put(L.cyl, cx + (ew ? o : zz), h / 2, cz + (ew ? zz : o), rad, h + ((i * 7 + c) % 3 - 1) * 0.02, rad, 0, woodCol(c * 5 + i, 0.9));
        }
      }
      if (t === T.WALL) {
        const hh = (F.l[c] + 4) * LVL - 0.6;
        put(L.box, cx, hh / 2, cz, CELL * 0.94, hh, CELL * 0.94, 0, woodCol(c, 0.72));
        put(L.pyr, cx, hh + 0.35, cz, CELL * 0.8, 0.7, CELL * 0.8, Math.PI / 4, 0x5b4034);
        put(L.box, cx, hh * 0.55, cz + CELL * 0.47, 0.5, 0.5, 0.03, 0, 0x1a1612);
      }
      if (t === T.NET) {
        // a preacher trap: a square of cargo netting slung inside a timber frame
        put(L.net, cx, h - 0.07, cz, CELL - 0.16, CELL - 0.16, 1, 0, 0xffffff, -Math.PI / 2);
        for (const s of [-1, 1]) { put(L.box, cx + s * (H2 - 0.05), h - 0.05, cz, 0.1, 0.1, CELL, 0, woodCol(c + s, 0.8)); put(L.box, cx, h - 0.05, cz + s * (H2 - 0.05), CELL, 0.1, 0.1, 0, woodCol(c + s + 5, 0.8)); }
      }
      if (t === T.BARS) {
        // monkey bars: two rails overhead with a rung every foot or so, posts at the ends of the run
        const top = h + 2.05, ax2 = ew ? 1 : 0;
        for (const s of [-1, 1]) put(L.box, cx + (ew ? 0 : s * 0.42), top, cz + (ew ? s * 0.42 : 0), ew ? CELL : 0.07, 0.07, ew ? 0.07 : CELL, 0, woodCol(c + s, 0.8));
        for (let i = 0; i < 5; i++) { const o = -H2 + CELL * (i + 0.5) / 5; put(L.cyl, cx + (ew ? o : 0), top, cz + (ew ? 0 : o), 0.017, 0.84, 0.017, ew ? 0 : Math.PI / 2, 0x8d9199, Math.PI / 2); }
        for (const e2 of [-1, 1]) {
          const nc = nbr(c, ew ? (e2 > 0 ? 1 : 3) : (e2 > 0 ? 2 : 0));
          if (nc >= 0 && F.t[nc] === T.BARS && (F.r[nc] & 1) === (r & 1)) continue;
          for (const s of [-1, 1]) put(L.box, cx + (ew ? e2 * (H2 - 0.05) : s * 0.42), top / 2, cz + (ew ? s * 0.42 : e2 * (H2 - 0.05)), 0.1, top, 0.1, 0, woodCol(c + s + e2, 0.78));
        }
        void ax2;
      }
      // catacombs: a floor for every storey, boards on every side that is not a doorway, a trapdoor and ladder at a hatch
      const fl = F.fl && F.fl[c];
      if (fl) {
        for (let k = 0; k < fl.length; k++) {
          const lo = fl[k], hi = F.ct[c][k];
          put(L.box, cx, lo - 0.035, cz, CELL, 0.07, CELL, 0, woodCol(c * 3 + k, 0.13));
          if (hi < h - 0.01 && !(k + 1 < fl.length)) put(L.box, cx, hi - 0.05, cz, CELL, 0.1, CELL, 0, woodCol(c * 3 + k + 1, 0.08));   // a lid on a lower room with nothing over it
          for (let d = 0; d < 4; d++) {
            const ns = d === 0 || d === 2, ex = cx + DX[d] * (H2 - 0.025), ez = cz + DZ[d] * (H2 - 0.025), yaw = ns ? 0 : Math.PI / 2;
            // the solid part between a lower room's lid and the deck, wherever it shows from outside
            if (hi < h - 0.01 && !(k + 1 < fl.length) && (nbr(c, d) >= 0 ? edge(nbr(c, d), (d + 2) & 3) : 0) < h - 0.3) put(L.box, ex, (hi + h - 0.13) / 2, ez, CELL, h - 0.13 - hi, 0.05, yaw, woodCol(c * 4 + d + 7, 0.66));
            if (!F.uopen[(c * 4 + d) * 2 + k]) {                 // boards: weathered outside, black as a cellar inside
              put(L.box, ex + DX[d] * 0.012, (lo + hi) / 2 - 0.05, ez + DZ[d] * 0.012, CELL, hi - lo + 0.1, 0.025, yaw, woodCol(c * 4 + d + k, 0.66));
              put(L.box, ex - DX[d] * 0.012, (lo + hi) / 2 - 0.05, ez - DZ[d] * 0.012, CELL, hi - lo + 0.1, 0.025, yaw, woodCol(c * 4 + d + k, 0.07));
            }
            else { const nc = nbr(c, d); if (!(nc >= 0 && F.fl[nc])) for (const s of [-1, 1]) put(L.box, ex + (ns ? s * (H2 - 0.06) : 0), (lo + hi) / 2 - 0.06, ez + (ns ? 0 : s * (H2 - 0.06)), 0.1, hi - lo - 0.1, 0.1, 0, woodCol(c + d + s, 0.7)); }
          }
        }
        if (F.hatch[c]) {
          put(L.box, cx, h + 0.012, cz, 0.74, 0.02, 0.74, 0, 0x16110d);                                   // the trapdoor
          for (const s of [-1, 1]) { put(L.box, cx + s * 0.39, h + 0.02, cz, 0.05, 0.05, 0.83, 0, woodCol(c + s, 0.6)); put(L.box, cx, h + 0.02, cz + s * 0.39, 0.83, 0.05, 0.05, 0, woodCol(c + s + 2, 0.6)); }
          put(L.cyl, cx, h + 0.03, cz + 0.26, 0.05, 0.012, 0.05, 0, 0x8d9199);
          const lb = fl[0], lt = h - 0.06;
          for (const s of [-1, 1]) put(L.box, cx + s * 0.2, (lb + lt) / 2, cz - 0.3, 0.05, lt - lb, 0.05, 0, woodCol(c + s + 9, 0.8));
          for (let y = lb + 0.25; y < lt - 0.05; y += 0.28) put(L.box, cx, y, cz - 0.3, 0.4, 0.04, 0.04, 0, woodCol(c + y * 10, 0.85));
        }
      }
      if (t === T.SWING) {
        const px = ew ? 0.62 : 0, pz = ew ? 0 : 0.62;
        for (const s of [-1, 1]) put(L.box, cx + s * px, 1.25, cz + s * pz, 0.13, 2.5, 0.13, 0, woodCol(c + s, 0.8));
        put(L.box, cx, 2.5, cz, ew ? 1.5 : 0.13, 0.13, ew ? 0.13 : 1.5, 0, woodCol(c, 0.8));
        for (const s of [-1, 1]) put(L.box, cx + (ew ? s * 0.16 : 0), 1.67, cz + (ew ? 0 : s * 0.16), 0.02, 1.55, 0.02, 0, 0x6f737a);
        put(L.tire, cx, 0.85, cz, 1, 1, 1, 0, 0x1b1d22, Math.PI / 2);
      }

      // edges: risers, skirts and railings
      if (!FLAT(t)) continue;
      for (let d = 0; d < 4; d++) {
        const nc = nbr(c, d);
        const nh = nc >= 0 ? edge(nc, (d + 2) & 3) : 0;
        if (nc >= 0 && F.t[nc] === T.WALL) continue;
        const drop = h - nh, ns = d === 0 || d === 2;
        const ex = cx + DX[d] * H2, ez = cz + DZ[d] * H2, yaw = ns ? 0 : Math.PI / 2;
        if (drop > 0.03) {
          if (drop <= 0.56) put(L.box, ex, h - drop / 2 - 0.03, ez, CELL, Math.max(0.05, drop - 0.06), 0.04, yaw, woodCol(c + d, 0.7));
          else {
            put(L.box, ex, h - 0.13, ez, CELL, 0.15, 0.05, yaw, woodCol(c + d, 0.78));
            if (!fl) put(L.panel, ex, nh + (drop - 0.2) / 2, ez, CELL, drop - 0.2, 1, yaw, 0xb4b4b4);
            else if (!(F.u[c] & 1) && fl[0] - nh > 0.3) put(L.panel, ex, nh + (fl[0] - nh - 0.1) / 2, ez, CELL, fl[0] - nh - 0.1, 1, yaw, 0xb4b4b4);   // only an upper room: pickets below it
          }
        }
        const rt = F.rail[c * 4 + d];
        const ix = cx + DX[d] * (H2 - 0.04), iz = cz + DZ[d] * (H2 - 0.04);
        if (rt === 1) { put(L.panel, ix, h + 0.5, iz, CELL, 0.9, 1, yaw, 0xffffff); put(L.box, ix, h + 0.98, iz, CELL, 0.07, 0.09, yaw, woodCol(c + d, 0.85)); }
        else if (rt === 4) { put(L.net, ix, h + 0.5, iz, CELL, 0.9, 1, yaw, 0xffffff); for (const yy of [0.5, 0.97]) put(L.box, ix, h + yy, iz, CELL, 0.04, 0.04, yaw, 0xb9a57a); }
        else if (rt === 2) { for (let i = 0; i < 4; i++) put(L.box, ix, h + 0.2 + i * 0.42, iz, CELL, 0.3, 0.04, yaw, woodCol(c * 4 + d + i, 0.82)); }
        else if (rt === 3) {
          put(L.box, ix, h + 0.31, iz, CELL, 0.62, 0.1, yaw, woodCol(c + d, 0.8));
          for (const s of [-1, 1]) put(L.box, ix + (ns ? s * 0.42 : 0), h + 0.81, iz + (ns ? 0 : s * 0.42), ns ? 0.38 : 0.1, 0.38, ns ? 0.1 : 0.38, 0, woodCol(c + d + s, 0.8));
        }
      }
    }

    // posts at the corners of the grid wherever a deck needs holding up
    for (let iz = 0; iz <= F.h; iz++) for (let ix = 0; ix <= F.w; ix++) {
      let maxH = 0, minH = 99, rail = false, cnt = 0;
      for (const [dx, dz, da, db] of [[-1, -1, 1, 2], [0, -1, 3, 2], [-1, 0, 1, 0], [0, 0, 3, 0]]) {
        const x = ix + dx, z = iz + dz;
        if (x < 0 || z < 0 || x >= F.w || z >= F.h) { minH = 0; continue; }
        const c = z * F.w + x, t = F.t[c];
        if (!FLAT(t)) { minH = 0; continue; }
        const hh = F.l[c] * LVL; cnt++;
        if (hh > maxH) maxH = hh; if (hh < minH) minH = hh;
        if (F.rail[c * 4 + da] === 1 || F.rail[c * 4 + db] === 1 || F.rail[c * 4 + da] === 4 || F.rail[c * 4 + db] === 4) rail = true;
      }
      if (!cnt || (cnt === 4 && maxH === minH)) continue;
      const top = maxH + (rail ? 1.1 : 0.02);
      const px = F.ox + ix * CELL, pz = F.oz + iz * CELL;
      put(L.box, px, top / 2, pz, 0.14, top, 0.14, 0, woodCol(ix * 31 + iz, 0.78));
      if (rail) put(L.pyr, px, top + 0.05, pz, 0.11, 0.1, 0.11, Math.PI / 4, woodCol(ix + iz, 0.7));
    }
    // border timbers
    const bw = F.w * CELL + 1.2, bh = F.h * CELL + 1.2;
    for (const s of [-1, 1]) { put(L.box, 0, 0.1, s * bh / 2, bw, 0.2, 0.2, 0, woodCol(s, 0.7)); put(L.box, s * bw / 2, 0.1, 0, 0.2, 0.2, bh, 0, woodCol(s + 2, 0.7)); }

    const mk = (list, geo, mat) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((o, i) => { im.setMatrixAt(i, o.m); im.setColorAt(i, col.setHex(o.c)); });
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.frustumCulled = false;
      grp.add(im);
    };
    mk(L.box, G.box, M.wood); mk(L.panel, G.plane, M.panel); mk(L.net, G.plane, M.net); mk(L.cyl, G.cyl, M.wood);
    mk(L.pyr, G.pyr, M.plain); mk(L.cone, G.cone, M.plain); mk(L.tire, G.tire, M.tire);
    grp.userData.count = L.box.length + L.panel.length + L.net.length;
    return grp;
  }

  // =============================== weapons ===============================

  const tapeMat = new THREE.MeshBasicMaterial({ color: 0xd6ee58 });
  function weaponMesh(kind) {
    const g = new THREE.Group();
    const tube = new THREE.MeshLambertMaterial({ color: 0xb89a6a }), pad = new THREE.MeshLambertMaterial({ color: 0x9a4038 });
    if (kind === 'stake') {
      const a = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.75, 8), tube); a.position.y = 0.375; g.add(a);
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), pad); p.position.y = 0.78; g.add(p);
      for (const y of [0.12, 0.6]) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.05, 8), tapeMat); r.position.y = y; g.add(r); }
    } else {
      const a = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.62, 8), tube); a.position.y = 0.31; g.add(a);
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.38, 8), tube); b.position.y = 0.43; b.rotation.z = Math.PI / 2; g.add(b);
      for (const [x, y] of [[0, 0.08], [0, 0.6], [-0.17, 0.43], [0.17, 0.43]]) { const r = new THREE.Mesh(new THREE.SphereGeometry(0.043, 8, 6), tapeMat); r.position.set(x, y, 0); g.add(r); }
    }
    return g;
  }

  // =============================== players ===============================

  // People. Each one is modelled part by part (skull, jaw, ears, brows, hands with thumbs, laced
  // high-top canvas sneakers) and then every rigid piece of the body is baked into a single
  // mesh, so a detailed figure still costs only a dozen draw calls. Everyone wears black; what
  // differs is build, skin, hair and how they wear it.
  const PG = {
    sph: new THREE.SphereGeometry(1, 14, 10), lo: new THREE.SphereGeometry(1, 8, 6), box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 12), tube: new THREE.CylinderGeometry(1, 1, 1, 12, 1, true), cone4: new THREE.ConeGeometry(1, 1, 4),
    cap: new THREE.CapsuleGeometry(1, 4, 3, 10),                       // radius 1, straight part 4: scale to taste
    crown: new THREE.SphereGeometry(1, 14, 8, 0, 6.2832, 0, 1.5),      // the top of a head of hair
    shell: new THREE.SphereGeometry(1, 14, 10, Math.PI / 2 + 0.95, 6.2832 - 1.9, 0, 2.25),   // hair that leaves the face open
    hood: new THREE.SphereGeometry(1, 14, 10, Math.PI / 2 + 0.75, 6.2832 - 1.5, 0, 2.5),
    cape: new THREE.CylinderGeometry(0.56, 1, 1, 8, 1, true, Math.PI / 2, Math.PI),
    // a heater shield: flat along the top, curving in to a point. One wide, about 1.2 tall, one deep.
    shield: (() => { const sh = new THREE.Shape(); sh.moveTo(-0.5, 0.5); sh.lineTo(0.5, 0.5); sh.lineTo(0.5, 0.12); sh.quadraticCurveTo(0.48, -0.42, 0, -0.72); sh.quadraticCurveTo(-0.48, -0.42, -0.5, 0.12); sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: false, curveSegments: 7 }); g.translate(0, 0, -0.5); return g; })(),   // the back half of a cone: hangs from the shoulders
    skirt: new THREE.CylinderGeometry(0.62, 1, 1, 14, 1, true), ring: new THREE.TorusGeometry(1, 0.16, 5, 12),
    bib: (() => { const g = new THREE.BufferGeometry(), w = 0.07, z = 0.001;
      g.setAttribute('position', new THREE.Float32BufferAttribute([-w, -w, z, w, -w, z, w, w, z, -w, -w, z, w, w, z, -w, w, z], 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2)); return g; })(),
  };
  const lathe = pts => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 16);
  // torso profiles from the waist (y 0) up to the base of the neck, and the pelvis from the hip joint
  const TORSO = [
    lathe([[0.001, -0.02], [0.14, -0.02], [0.15, 0.06], [0.165, 0.18], [0.188, 0.3], [0.2, 0.38], [0.185, 0.44], [0.1, 0.49], [0.052, 0.52], [0.001, 0.52]]),
    lathe([[0.001, -0.02], [0.125, -0.02], [0.128, 0.05], [0.146, 0.17], [0.168, 0.29], [0.176, 0.37], [0.16, 0.43], [0.088, 0.48], [0.046, 0.51], [0.001, 0.51]]),
  ];
  const PELVIS = [
    lathe([[0.001, -0.1], [0.11, -0.09], [0.158, -0.02], [0.16, 0.06], [0.142, 0.13], [0.001, 0.13]]),
    lathe([[0.001, -0.1], [0.12, -0.09], [0.172, -0.02], [0.174, 0.05], [0.128, 0.13], [0.001, 0.13]]),
  ];
  // names for the shapes, so that a figure can be written out as data for the native game
  const GEO_NAME = new Map(Object.entries(PG).map(([k, v]) => [v, k])); TORSO.forEach((t, i) => GEO_NAME.set(t, 'torso' + i)); PELVIS.forEach((t, i) => GEO_NAME.set(t, 'pelvis' + i));
  let recording = false;
  const BLACKS = [0x0c0c0f, 0x111114, 0x0e0f13, 0x141316, 0x0b0d10, 0x17181c];
  const RUBBER = 0xd9d6cc, CANVAS = 0x101013;
  const flatGeo = new Map();
  const nonIdx = geo => { let g = flatGeo.get(geo); if (!g) { g = geo.index ? geo.toNonIndexed() : geo; flatGeo.set(geo, g); } return g; };
  const bM = new THREE.Matrix4(), bN = new THREE.Matrix3(), bV = new THREE.Vector3(), bC = new THREE.Color(), bE = new THREE.Euler(), bQ = new THREE.Quaternion(), bS = new THREE.Vector3(), bP = new THREE.Vector3();
  // parts: [geometry, colour, x, y, z, sx, sy, sz, rx, ry, rz]
  // Checkered cloth: one small picture, wrapped round each limb by where its surface is.
  const checkTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'); x.fillStyle = '#d6d3ca'; x.fillRect(0, 0, 32, 32); x.fillStyle = '#0b0b0e'; x.fillRect(0, 0, 16, 16); x.fillRect(16, 16, 16, 16);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace; return t; })();
  // Glitter: silver cloth thick with specks. The specks catch the light and give a little of their own, so they show in the dark.
  const glitterTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#8d8f9c'; x.fillRect(0, 0, 64, 64);
    let h = 7; const r = () => { h = (h * 1103515245 + 12345) >>> 0; return (h >>> 8) / 16777216; };
    for (let i = 0; i < 900; i++) { x.fillStyle = ['#ffffff', '#e8ecff', '#fff3c9', '#c9d2ff', '#ffd9f2', '#5d5f6c'][(r() * 6) | 0]; const s = r() < 0.2 ? 2 : 1; x.fillRect((r() * 64) | 0, (r() * 64) | 0, s, s); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; return t; })();
  function wrapUV(geo, around, cell) {
    const P = geo.attributes.position, uv = new Float32Array(P.count * 2);
    for (let i = 0; i < P.count; i += 3) {
      const u = [0, 1, 2].map(k => Math.atan2(P.getX(i + k), P.getZ(i + k)) / 6.2832);
      const hi = Math.max(...u); for (let k = 0; k < 3; k++) { if (hi - u[k] > 0.5) u[k] += 1; uv[(i + k) * 2] = u[k] * around / 2; uv[(i + k) * 2 + 1] = P.getY(i + k) / (cell * 2); }
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return geo;
  }
  // A few words on a dark board, for a shield.
  function wordTexture(text) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d');
    x.fillStyle = '#e9e6dc'; x.textAlign = 'center'; x.textBaseline = 'middle'; let px = 60;
    do { x.font = `700 ${px}px "Atkinson Hyperlegible", Arial, sans-serif`; px -= 2; } while (x.measureText(text).width > 236 && px > 12);
    x.fillText(text, 128, 68); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }
  function bake(parts) {
    let n = 0; for (const p of parts) n += nonIdx(p[0]).attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
    for (const [geo, color, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0] of parts) {
      const g = nonIdx(geo), P = g.attributes.position, N = g.attributes.normal;
      bM.compose(bP.set(x, y, z), bQ.setFromEuler(bE.set(rx, ry, rz)), bS.set(sx, sy, sz)); bN.getNormalMatrix(bM); bC.setHex(color);
      for (let i = 0; i < P.count; i++, o += 3) {
        bV.fromBufferAttribute(P, i).applyMatrix4(bM); pos[o] = bV.x; pos[o + 1] = bV.y; pos[o + 2] = bV.z;
        bV.fromBufferAttribute(N, i).applyMatrix3(bN).normalize(); nor[o] = bV.x; nor[o + 1] = bV.y; nor[o + 2] = bV.z;
        col[o] = bC.r; col[o + 1] = bC.g; col[o + 2] = bC.b;
      }
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (recording) out.userData.parts = parts.map(p => [GEO_NAME.get(p[0]) || '?', p[1], ...[0, 0, 0, 1, 1, 1, 0, 0, 0].map((d, i) => (p[i + 2] === undefined ? d : p[i + 2]))]);
    return out;
  }

  function makeBubble() {
    const c = document.createElement('canvas'); c.width = 384; c.height = 80;
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));   // fades into the dark like everything else
    s.scale.set(1.9, 0.4, 1); s.position.y = 2.05; s.visible = false; s.renderOrder = 5;
    s.userData = { c, t, text: '', until: 0 };
    return s;
  }
  function setBubble(s, text, color) {
    if (s.userData.text === text) { s.visible = true; return; }
    const { c, t } = s.userData, g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.font = '700 34px "Atkinson Hyperlegible", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const w = Math.min(c.width - 8, g.measureText(text).width + 36);
    g.fillStyle = 'rgba(8,12,26,0.78)'; g.beginPath(); g.roundRect((c.width - w) / 2, 10, w, 60, 16); g.fill();
    g.fillStyle = color || '#e4e9f5'; g.fillText(text, c.width / 2, 41, c.width - 30);
    t.needsUpdate = true; s.userData.text = text; s.visible = true;
  }

  function makeAgent(a) {
    // how they look: designed in the cast, or else decided by their number
    const L = a.look || lookFor(a.num);
    let hs = ((a.num * 2654435761) >>> 0) || 1;
    const rnd = () => { hs ^= hs << 13; hs >>>= 0; hs ^= hs >>> 17; hs ^= hs << 5; hs >>>= 0; return hs / 4294967296; };
    const pick = arr => arr[(rnd() * arr.length) | 0];
    const creature = L.creature && L.creature !== 'none' ? L.creature : '';
    const f = L.sex === 'f' && !creature ? 1 : 0;
    const skin = creature ? FUR[L.fur % FUR.length] : SKIN[L.skin % SKIN.length], hairC = HAIRCOL[L.hairColor % HAIRCOL.length], top0 = pick(BLACKS), bottom0 = pick(BLACKS), lip = pick([0x6a3a36, 0x7a4038, 0x241014, 0x4a1c22]);
    // weight against height sets the build: 1 is medium, 0.8 slight, 1.5 very heavy. Limbs thicken less than the trunk does.
    const bmi = L.weight / (L.height / 100) ** 2;
    const build = Math.max(0.8, Math.min(1.55, 1 + (bmi - 22) * 0.032)) * (L.outfit === 'layers' ? 1.16 : 1), lb = 1 + (build - 1) * 0.6;
    const top = L.outfit === 'none' ? skin : top0, bottom = L.outfit === 'none' || creature ? skin : bottom0;      // fur all the way down
    const sw = (f ? 0.168 : 0.192) * (1 + (lb - 1) * 0.25);              // half shoulder width
    const tzs = (f ? 0.6 : 0.64) * build * (bmi > 26 ? 1 + (bmi - 26) * 0.012 : 1);   // how deep the chest is
    const style = L.hair, outfit = L.outfit, legwear = creature ? 'jeans' : L.legs;
    const nude = outfit === 'none', tank = outfit === 'tank', coat = outfit === 'trench' || outfit === 'robe' || outfit === 'layers', bundled = outfit === 'layers';
    const sleeves = outfit === 'tee' || tank || nude ? 0 : 1, glasses = !!L.glasses, mood = (rnd() - 0.5) * 0.5;
    const beardKind = L.beard === true ? 'full' : L.beard || 'none', beard = beardKind === 'full' && style !== 'hood';
    const glitter = legwear === 'glitter' && !nude, checker = (legwear === 'checker' || glitter) && !nude, INK = 0x08080a, extras = [];   // checker: the legs are cut from patterned cloth
    const dark = (c, k) => { const C = new THREE.Color(c).multiplyScalar(k); return C.getHex(); };
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0c0c10 });
    const bibMat = new THREE.MeshLambertMaterial({ map: numberTexture(a.num), color: 0x7d8087, emissive: 0x18181a, transparent: true, depthWrite: false });
    const geos = [];
    const mesh = (parent, parts, m = mat) => { const g = bake(parts); geos.push(g); const o = new THREE.Mesh(g, m); parent.add(o); return o; };
    const g = new THREE.Group(), fig = new THREE.Group(), hip = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group();
    g.add(fig); fig.add(hip); hip.position.y = 0.88; hip.add(body); body.position.y = 0.12; body.add(head); head.position.y = f ? 0.56 : 0.57;
    const { sph, lo, box, cyl, tube, cone4, cap, crown, shell } = PG;

    // pelvis, belt, and a skirt for some
    const hipZ = (f ? 0.094 : 0.104) * build;
    const checkMat = glitter ? new THREE.MeshPhongMaterial({ map: glitterTex, emissive: 0xffffff, emissiveMap: glitterTex, emissiveIntensity: 0.3, specular: 0xffffff, shininess: 90 }) : checker ? new THREE.MeshLambertMaterial({ map: checkTex }) : null;
    const cloth = (parent, parts, around, cell) => { const o = mesh(parent, parts, checkMat); wrapUV(o.geometry, around, cell); o.geometry.userData.wrap = [around, cell]; return o; };
    const pel = [[cyl, 0x1d1d21, 0, 0.105, 0, (f ? 0.132 : 0.146) * build, 0.035, hipZ], [box, 0x6c6f76, 0, 0.105, hipZ, 0.034, 0.028, 0.008]];
    if (nude || creature) pel.length = 0;
    if (nude && !creature) for (const s of [-1, 1]) pel.push([box, INK, 0, -0.015, s * (hipZ + 0.05), 0.36 * build, 0.15, 0.012]);   // nothing on, so: a black bar, fore and aft
    if (creature === 'bunny') pel.push([sph, 0xf0eef2, 0, 0.0, -(hipZ + 0.06), 0.07, 0.07, 0.07]);
    if (creature === 'bear') pel.push([sph, skin, 0, 0.03, -(hipZ + 0.04), 0.045, 0.045, 0.045]);
    if (checker) cloth(hip, [[PELVIS[f], 0xffffff, 0, 0, 0, build, 1, 0.7 * build]], 10, 0.055); else pel.push([PELVIS[f], bottom, 0, 0, 0, build, 1, 0.7 * build]);
    if (legwear === 'skirt' && !nude && !coat) pel.push([PG.skirt, top, 0, -0.13, 0, 0.27 * build, 0.3, 0.215 * build]);
    // long coats and robes hang from the waist over the legs
    if (outfit === 'trench') pel.push([PG.skirt, top, 0, -0.245, 0, 0.255 * build, 0.55, 0.2 * build], [cyl, 0x232327, 0, 0.1, 0, (f ? 0.14 : 0.154) * build, 0.04, hipZ + 0.012], [box, 0x6c6f76, 0.02, 0.1, hipZ + 0.012, 0.04, 0.034, 0.008], [box, 0x232327, 0.07, 0.02, hipZ + 0.02, 0.03, 0.14, 0.008, 0, 0, -0.25]);
    if (outfit === 'robe') pel.push([PG.skirt, top, 0, -0.375, 0, 0.29 * build, 0.82, 0.24 * build], [cyl, 0x34343a, 0, 0.09, 0, (f ? 0.142 : 0.156) * build, 0.07, hipZ + 0.014], [box, 0x34343a, -0.06, -0.06, hipZ + 0.03, 0.05, 0.26, 0.01, 0, 0, 0.06]);
    if (bundled) pel.push([PG.skirt, top, 0, -0.17, 0, 0.27 * build, 0.4, 0.215 * build], [PG.skirt, 0x1b1b20, 0, -0.1, 0, 0.275 * build, 0.24, 0.222 * build]);
    mesh(hip, pel);

    // torso
    const chestZ = (f ? 0.168 : 0.188) * tzs + 0.004, tor = [[TORSO[f], top, 0, 0, 0, build, 1, tzs], [cyl, skin, 0, 0.535, 0, 0.05, 0.1, 0.05]];
    if (f) for (const s of [-1, 1]) tor.push([sph, top, s * 0.06, 0.3, chestZ - 0.062, 0.064 * lb, 0.058, 0.05 * lb]);
    if (bmi > 26.5) tor.push([sph, top, 0, 0.11, chestZ - 0.1, 0.15 * build, 0.15, 0.085 + (bmi - 26.5) * 0.011]);
    if (outfit === 'hoodie') {
      tor.push([box, dark(top, 1.25), 0, 0.09, chestZ - 0.045, 0.2, 0.1, 0.02], [box, 0x8a8c90, -0.03, 0.36, chestZ - 0.008, 0.006, 0.12, 0.006], [box, 0x8a8c90, 0.03, 0.36, chestZ - 0.008, 0.006, 0.12, 0.006]);
      if (style !== 'hood') tor.push([sph, top, 0, 0.46, -0.085, 0.13, 0.085, 0.07]);
    } else if (outfit === 'jacket') {
      tor.push([box, 0x232327, 0, 0.24, chestZ - 0.012, 0.07, 0.4, 0.012], [box, top, -0.062, 0.455, chestZ - 0.03, 0.07, 0.022, 0.05, 0, 0, 0.5], [box, top, 0.062, 0.455, chestZ - 0.03, 0.07, 0.022, 0.05, 0, 0, -0.5]);
      tor.push([box, 0x6c6f76, 0.006, 0.24, chestZ - 0.004, 0.006, 0.38, 0.004]);
    } else if (outfit === 'tee') tor.push([PG.ring, skin, 0, 0.5, 0, 0.062, 0.062, 0.05, Math.PI / 2, 0, 0]);
    else if (tank) { tor.push([sph, skin, 0, 0.47, chestZ - 0.075, 0.085, 0.075, 0.05], [sph, skin, 0, 0.475, -chestZ + 0.085, 0.09, 0.06, 0.05]); for (const s of [-1, 1]) tor.push([sph, skin, s * sw * 0.86 * build, 0.435, 0, 0.06, 0.07, 0.085 * tzs]); }
    else if (outfit === 'trench' || bundled) {
      // lapels, a turned-up collar, buttons down the front
      tor.push([box, 0x232327, 0, 0.22, chestZ - 0.012, 0.09, 0.44, 0.012], [box, top, -0.07, 0.44, chestZ - 0.022, 0.09, 0.024, 0.05, 0, 0, 0.6], [box, top, 0.07, 0.44, chestZ - 0.022, 0.09, 0.024, 0.05, 0, 0, -0.6]);
      for (const s of [-1, 1]) tor.push([box, top, s * 0.085, 0.53, -0.02, 0.02, 0.1, 0.15, 0, 0, s * -0.2]);
      tor.push([box, top, 0, 0.53, -0.09, 0.17, 0.1, 0.02]);
      for (let i = 0; i < 3; i++) for (const s of [-1, 1]) tor.push([lo, 0x6c6f76, s * 0.035, 0.34 - i * 0.1, chestZ, 0.011, 0.011, 0.006]);
      if (bundled) tor.push([PG.ring, 0x3a3a42, 0, 0.515, 0, 0.082, 0.082, 0.22, Math.PI / 2, 0, 0], [box, 0x3a3a42, 0.06, 0.36, chestZ + 0.012, 0.07, 0.3, 0.02, 0, 0, 0.06], [box, 0x2c2c33, 0.06, 0.2, chestZ + 0.014, 0.074, 0.02, 0.022, 0, 0, 0.06], [sph, top, 0, 0.46, -0.1, 0.14, 0.1, 0.08]);
    } else if (outfit === 'robe') {
      // the robe crosses over at the chest
      tor.push([box, 0x34343a, -0.02, 0.36, chestZ - 0.012, 0.024, 0.36, 0.012, 0, 0, -0.5], [box, 0x34343a, 0.04, 0.38, chestZ - 0.014, 0.024, 0.3, 0.012, 0, 0, 0.5], [sph, skin, 0, 0.49, chestZ - 0.07, 0.05, 0.05, 0.03]);
    }
    // a pale belly on a bear; a seam and a patch on something stuffed
    if (creature === 'bear' && nude) tor.push([sph, dark(skin, 1.5), 0, 0.2, chestZ - 0.075, 0.12 * build, 0.17, 0.085]);
    if (creature === 'bunny') { tor.push([sph, 0xf0eef2, 0, 0.49, chestZ - 0.07, 0.06, 0.05, 0.03]); if (nude) tor.push([box, dark(skin, 0.55), 0, 0.24, chestZ + 0.002, 0.006, 0.44, 0.006], [box, dark(skin, 0.7), 0.07, 0.14, chestZ - 0.002, 0.07, 0.06, 0.01, 0, 0, 0.2]); }
    if (nude && f) tor.push([box, INK, 0, 0.3, chestZ + 0.035, 0.34 * build, 0.1, 0.012]);
    // the cape is drawn twice: once for its outside, and once mirrored so that its lining shows from the front
    if (L.cape) tor.push([PG.cape, 0x0a0a0d, 0, -0.07, -0.015, 0.37 * build, 1.06, 0.34 * tzs / 0.62], [PG.cape, 0x1a1a22, 0, -0.07, -0.015, -0.37 * build, 1.06, 0.34 * tzs / 0.62], [PG.cape, 0x1c1c24, 0, 0.475, -0.01, 0.33 * build, 0.07, 0.3 * tzs / 0.62], [lo, 0x8a8c90, 0, 0.47, chestZ - 0.03, 0.018, 0.018, 0.01], [box, 0x0a0a0d, 0, 0.475, chestZ - 0.045, 0.3 * build, 0.03, 0.012]);
    mesh(body, tor);
    const bib = new THREE.Mesh(PG.bib, bibMat); bib.position.set(0, 0.27, chestZ + 0.004); body.add(bib);
    let logoMat = null;
    if (L.logo && L.logo.kind !== 'none' && outfit !== 'jacket' && outfit !== 'trench' && !bundled && !nude) {
      // whatever is on the shirt goes on the chest; the number drops to the hem
      const lt = new THREE.CanvasTexture(drawLogo(L.logo, () => { lt.needsUpdate = true; })); lt.colorSpace = THREE.SRGBColorSpace; lt.anisotropy = 4;
      logoMat = new THREE.MeshLambertMaterial({ map: lt, color: 0xb9b9b4, emissive: 0x161616, transparent: true, depthWrite: false });
      const lm = new THREE.Mesh(PG.bib, logoMat); lm.scale.setScalar(1.45); lm.position.set(0, 0.31, chestZ + (f ? 0.014 : 0.006)); body.add(lm);
      bib.scale.setScalar(0.55); bib.position.set(-0.075 * build, 0.1, chestZ - 0.012 + (bmi > 26.5 ? 0.03 : 0));
    }
    const bibBack = new THREE.Mesh(PG.bib, bibMat); bibBack.position.set(0, 0.3, -(f ? 0.172 : 0.19) * tzs - 0.004); bibBack.rotation.y = Math.PI; body.add(bibBack);

    // head: skull, jaw, ears, nose, eyes, brows, mouth, then hair
    const hp = [[sph, skin, 0, 0.088, 0, 0.094, 0.112, 0.103], [sph, skin, 0, 0.04, 0.012, f ? 0.068 : 0.076, 0.07, 0.078], [cone4, skin, 0, 0.066, 0.104, 0.014, 0.04, 0.02, Math.PI / 2, 0, 0],
      [box, lip, 0, 0.026, 0.083, 0.04, 0.008, 0.01]];
    for (const s of [-1, 1]) {
      hp.push([lo, skin, s * 0.094, 0.075, -0.004, 0.012, 0.027, 0.018], [lo, 0xd6d4cc, s * 0.036, 0.088, 0.085 + (L.mask ? 0.016 : 0), 0.017, 0.011, 0.01]);
      if (style !== 'bald' || rnd() < 0.7) hp.push([box, hairC, s * 0.036, 0.111, 0.092, 0.036, 0.007, 0.012, 0, 0, s * mood]);
      if (glasses) hp.push([PG.ring, 0x2a2a30, s * 0.036, 0.088, 0.1, 0.021, 0.019, 0.02], [box, 0x2a2a30, s * 0.077, 0.09, 0.05, 0.004, 0.006, 0.1]);
    }
    if (glasses) hp.push([box, 0x2a2a30, 0, 0.092, 0.101, 0.02, 0.005, 0.005]);
    if (beard) hp.push([sph, hairC, 0, 0.03, 0.014, 0.08, 0.062, 0.082], [box, hairC, 0, 0.042, 0.092, 0.05, 0.01, 0.012]);
    if (beardKind === 'chin') { hp.push([cap, hairC, 0, -0.085, 0.074, 0.011, 0.024, 0.011, 0.1, 0, 0], [cone4, hairC, 0, -0.175, 0.064, 0.011, 0.05, 0.011, Math.PI + 0.1, 0, 0]); for (const s of [-1, 1]) hp.push([cap, hairC, s * 0.03, 0.002, 0.086, 0.005, 0.012, 0.005, 0, 0, s * 0.25]); }
    if (L.mask) hp.push([sph, INK, 0, 0.09, 0.003, 0.098, 0.03, 0.1045], [box, INK, 0, 0.09, -0.108, 0.03, 0.05, 0.012], [box, INK, 0.02, 0.05, -0.112, 0.016, 0.07, 0.008, 0, 0, 0.3], [box, INK, -0.02, 0.05, -0.112, 0.016, 0.07, 0.008, 0, 0, -0.3]);
    const eyeZ = L.mask ? 0.016 : 0;                                     // eyes show through the holes in a mask
    const R = [0.094, 0.112, 0.103], cy = 0.088, H = (k, extra = 0) => [R[0] + k + extra, R[1] + k, R[2] + k + extra];
    const crownOn = (k, tilt = -0.32) => hp.push([crown, hairC, 0, cy, -0.004, ...H(k), tilt, 0, 0]);
    if (style === 'buzz') crownOn(0.004, -0.2);
    else if (style === 'crop') { crownOn(0.012); hp.push([box, hairC, 0.015, 0.178, 0.07, 0.11, 0.03, 0.06, 0.35, 0, 0.12]); }
    else if (style === 'shag') { crownOn(0.016); hp.push([shell, hairC, 0, cy, -0.004, ...H(0.014), 0, 0, 0]); for (const s of [-1, 1]) hp.push([lo, hairC, s * 0.05, 0.168, 0.075, 0.05, 0.03, 0.04]); }
    else if (style === 'curly') { hp.push([sph, hairC, 0, cy + 0.03, -0.014, 0.125, 0.118, 0.125]); for (let i = 0; i < 9; i++) { const an = i / 9 * 6.283; hp.push([lo, hairC, Math.cos(an) * 0.105, cy + 0.035 + (i % 3) * 0.03, -0.02 + Math.sin(an) * 0.1, 0.05, 0.05, 0.05]); } }
    else if (style === 'long') { crownOn(0.014); hp.push([shell, hairC, 0, cy, -0.004, ...H(0.012), 0, 0, 0], [box, hairC, 0, -0.12, -0.085, 0.2, 0.3, 0.05, 0.12, 0, 0]); for (const s of [-1, 1]) hp.push([box, hairC, s * 0.092, -0.07, 0.0, 0.035, 0.24, 0.09]); }
    else if (style === 'bob') { crownOn(0.016); hp.push([shell, hairC, 0, cy - 0.012, -0.004, R[0] + 0.022, R[1] + 0.026, R[2] + 0.02, 0, 0, 0], [box, hairC, 0, 0.165, 0.086, 0.15, 0.03, 0.03, 0.2, 0, 0]); }
    else if (style === 'pony') { crownOn(0.012); hp.push([shell, hairC, 0, cy + 0.02, -0.004, ...H(0.008), 0.25, 0, 0], [lo, hairC, 0, 0.15, -0.115, 0.03, 0.03, 0.03], [cap, hairC, 0, 0.03, -0.165, 0.028, 0.028, 0.028, 0.5, 0, 0]); }
    else if (style === 'longpony') { crownOn(0.012); hp.push([shell, hairC, 0, cy + 0.02, -0.004, ...H(0.008), 0.25, 0, 0], [lo, hairC, 0, 0.14, -0.115, 0.032, 0.032, 0.032], [lo, 0x8a8c90, 0, 0.1, -0.135, 0.02, 0.014, 0.02], [cap, hairC, 0, -0.1, -0.165, 0.026, 0.066, 0.026, 0.13, 0, 0], [cone4, hairC, 0, -0.33, -0.196, 0.024, 0.07, 0.024, Math.PI + 0.13, 0, 0]); }
    else if (style === 'widehat') { hp.push([shell, hairC, 0, cy - 0.006, -0.004, R[0] + 0.012, R[1] + 0.012, R[2] + 0.012, 0, 0, 0], [cyl, 0x0b0b0e, 0, cy + 0.066, -0.004, 0.37, 0.014, 0.37, -0.07, 0, 0.04], [cyl, 0x0d0d11, 0, cy + 0.125, -0.008, 0.102, 0.12, 0.11, -0.07, 0, 0.04], [cyl, 0x3a3a42, 0, cy + 0.088, -0.006, 0.105, 0.03, 0.113, -0.07, 0, 0.04], [sph, 0x0d0d11, 0, cy + 0.185, -0.012, 0.1, 0.03, 0.108]); }
    else if (style === 'bun') { crownOn(0.012); hp.push([shell, hairC, 0, cy + 0.02, -0.004, ...H(0.008), 0.25, 0, 0], [sph, hairC, 0, 0.205, -0.065, 0.048, 0.044, 0.048]); }
    else if (style === 'braids') { crownOn(0.014); hp.push([shell, hairC, 0, cy + 0.01, -0.004, ...H(0.01), 0.1, 0, 0]); for (const s of [-1, 1]) { hp.push([cap, hairC, s * 0.098, -0.07, 0.02, 0.021, 0.036, 0.021, 0.1, 0, s * -0.08]); hp.push([lo, 0x8a8c90, s * 0.105, -0.165, 0.03, 0.014, 0.014, 0.014]); } }
    else if (style === 'mohawk') { crownOn(0.003, -0.2); hp[hp.length - 1][1] = dark(hairC, 0.6); for (let i = 0; i < 6; i++) { const an = -0.5 + i * 0.5; hp.push([box, hairC, 0, cy + Math.cos(an) * 0.135, Math.sin(an) * -0.118 + 0.01, 0.022, 0.085, 0.075, an, 0, 0]); } }
    else if (style === 'beanie') { hp.push([crown, top, 0, cy + 0.008, -0.004, ...H(0.012), -0.18, 0, 0], [cyl, dark(top, 1.4), 0, cy + 0.03, -0.006, R[0] + 0.014, 0.034, R[2] + 0.014, -0.18, 0, 0]); if (rnd() < 0.6 || a.look) hp.push([shell, hairC, 0, cy - 0.03, -0.004, R[0] + 0.01, R[1] - 0.01, R[2] + 0.008, 0, 0, 0]); }   // hair shows under it, always for someone designed
    else if (style === 'hood') { hp.push([PG.hood, top, 0, cy, -0.012, R[0] + 0.03, R[1] + 0.03, R[2] + 0.034, -0.1, 0, 0]); crownOn(0.006, -0.25); }
    if (creature) {
      // not a person's head at all: everything above is set aside
      hp.length = 0; const pale = dark(skin, 1.45), NOSE = 0x0a0a0c;
      if (creature === 'bear') {
        hp.push([sph, skin, 0, 0.095, 0, 0.118, 0.115, 0.118], [sph, pale, 0, 0.06, 0.088, 0.058, 0.046, 0.055], [lo, NOSE, 0, 0.078, 0.14, 0.021, 0.015, 0.012], [box, NOSE, 0, 0.046, 0.138, 0.004, 0.03, 0.004]);
        for (const s of [-1, 1]) hp.push([sph, skin, s * 0.088, 0.196, -0.005, 0.042, 0.042, 0.02], [sph, pale, s * 0.088, 0.194, 0.009, 0.025, 0.025, 0.012]);
      } else {
        const PINK = 0xe58fb3, WHITE = 0xf0eef2, SEAM = dark(skin, 0.5);
        hp.push([sph, skin, 0, 0.095, 0, 0.112, 0.118, 0.112], [lo, PINK, 0, 0.074, 0.12, 0.015, 0.011, 0.01], [box, WHITE, 0, 0.022, 0.11, 0.028, 0.032, 0.008], [box, 0x9a98a0, 0, 0.022, 0.1145, 0.002, 0.032, 0.002]);
        for (const s of [-1, 1]) hp.push([sph, WHITE, s * 0.028, 0.055, 0.09, 0.035, 0.03, 0.031]);
        // one ear up, one bent over; a seam over the top of the head and a patch, because it has been through a few pits
        hp.push([cap, skin, -0.052, 0.37, -0.012, 0.032, 0.054, 0.014, -0.1, 0, 0.12], [cap, PINK, -0.052, 0.37, 0.001, 0.017, 0.042, 0.008, -0.1, 0, 0.12]);
        hp.push([cap, skin, 0.05, 0.285, -0.012, 0.032, 0.03, 0.014, -0.1, 0, -0.12], [cap, skin, 0.125, 0.385, 0.0, 0.032, 0.028, 0.014, 0.1, 0, -1.25], [cap, PINK, 0.125, 0.382, 0.012, 0.017, 0.02, 0.008, 0.1, 0, -1.25]);
        hp.push([box, dark(skin, 0.7), -0.062, 0.155, 0.082, 0.045, 0.04, 0.012, -0.35, -0.6, 0.2]);
        for (let i = 0; i < 5; i++) hp.push([box, SEAM, 0, 0.212 - i * i * 0.004, 0.02 + i * 0.02, 0.018, 0.004, 0.004, 0, 0, i % 2 ? 0.5 : -0.5]);
      }
    }
    mesh(head, hp);
    const pupils = []; for (const s of [-1, 1]) pupils.push(creature === 'bear' ? [lo, 0xffffff, s * 0.046, 0.11, 0.105, 0.013, 0.014, 0.008] : creature ? [lo, 0xffffff, s * 0.044, 0.112, 0.097, 0.018, 0.018, 0.008] : [lo, 0xffffff, s * 0.036, 0.088, 0.0915 + eyeZ, 0.0085, 0.0095, 0.006]);
    const eyes = mesh(head, pupils, eyeMat);

    // arms: shoulder, sleeve, forearm, a hand with a thumb
    let shieldG = null;
    const ua = (f ? 0.041 : 0.048) * lb, fa = (f ? 0.034 : 0.04) * lb, arms = [], legs = [];
    const th = (f ? 0.074 : 0.072) * lb, sh = (f ? 0.048 : 0.052) * (1 + (lb - 1) * 0.7);
    for (const s of [-1, 1]) {
      const p = new THREE.Group(); p.position.set(s * (sw + 0.012) * build, 0.405, 0); body.add(p);
      const up = [[sph, tank ? skin : top, 0, 0, 0, ua + 0.007, ua + 0.006, ua + 0.007], [cap, sleeves ? top : skin, 0, -0.14, 0, ua, ua * 1.02, ua]];
      if (!sleeves && !tank && !nude) up.push([cyl, top, 0, -0.07, 0, ua + 0.007, 0.14, ua + 0.007]);
      const thick = outfit === 'hoodie' || outfit === 'jacket' || outfit === 'trench' || outfit === 'robe' ? 0.008 : bundled ? 0.02 : 0;
      if (thick) { up[1][5] = up[1][7] = ua + thick; up[0][5] = up[0][7] = ua + thick + 0.006; }
      mesh(p, up);
      const elbow = new THREE.Group(); elbow.position.y = -0.28; p.add(elbow);
      const fat = sleeves ? thick * 0.9 : 0, hand = bundled ? 0x17171b : skin;                        // gloves, on someone wearing everything
      const lowp = [[cap, sleeves ? top : skin, 0, -0.115, 0, fa + fat, fa * 0.95, fa + fat], [box, hand, 0, -0.268, 0.004, 0.064, 0.074, 0.026], [box, hand, 0, -0.325, 0.008, 0.058, 0.05, 0.02, 0.25, 0, 0], [cap, hand, s * -0.036, -0.268, 0.02, 0.011, 0.008, 0.011, 0.5, 0, s * 0.5]];
      if (outfit === 'robe') lowp.push([PG.skirt, top, 0, -0.16, 0, fa + 0.05, 0.17, fa + 0.05]);                // wide sleeves
      else if (sleeves) lowp.push([cyl, dark(top, 1.3), 0, -0.225, 0, fa + fat + 0.004, 0.03, fa + fat + 0.004]);
      else if (!nude && !L.streamers && rnd() < 0.4) lowp.push([cyl, 0x1a1a1e, 0, -0.215, 0, fa + 0.004, 0.035, fa + 0.004]);      // a wristband
      if (L.streamers) {
        // handlebar streamers, tied on at the wrist
        lowp.push([cyl, 0x1a1a1e, 0, -0.215, 0, fa + 0.005, 0.03, fa + 0.005]);
        for (let i = 0; i < 7; i++) { const an = i * 0.9 + s, r = fa + 0.012; lowp.push([box, [0xc9ccd4, 0x8a8c90, 0xe6e3da][i % 3], Math.cos(an) * r + s * 0.015, -0.3 - (i % 3) * 0.012, Math.sin(an) * r - 0.015, 0.007, 0.15 + (i % 2) * 0.04, 0.012, (i % 3 - 1) * 0.12, an, s * 0.16]); }
      }
      mesh(elbow, lowp);
      if (L.shield && s === 1) {
        // carried on the left forearm, facing forward: a black board with the words on it
        const sg = shieldG = new THREE.Group(); sg.position.set(0.03, -0.1, fa + 0.055); elbow.add(sg);
        // shield-shaped: a steel rim round a black face, rivets at the corners, a strap behind, the word across the top
        const SW = 0.46, sp = [[PG.shield, 0x4a4b54, 0, 0, -0.004, SW + 0.04, SW + 0.04, 0.018], [PG.shield, INK, 0, 0.002, 0.004, SW, SW, 0.022], [box, 0x26262c, 0, 0.02, -0.03, 0.05, 0.14, 0.04]];
        for (const [rx, ry] of [[-0.4, 0.4], [0.4, 0.4], [-0.38, 0.0], [0.38, 0.0], [0, -0.56]]) sp.push([lo, 0x8a8c90, rx * SW, ry * SW, 0.016, 0.011, 0.011, 0.006]);
        mesh(sg, sp);
        const wm = new THREE.MeshLambertMaterial({ map: wordTexture(L.shield.toUpperCase()), color: 0xcfcfca, emissive: 0x1a1a1a, transparent: true, depthWrite: false }); extras.push(wm);
        const wp = new THREE.Mesh(PG.bib, wm); wp.scale.set(2.7, 1.35, 1); wp.position.set(0, 0.085, 0.017); sg.add(wp);
      }
      const hold = new THREE.Group(); hold.position.y = -0.275; hold.rotation.x = Math.PI / 2; elbow.add(hold);
      arms.push({ p, elbow, hold });

      // legs, and the sneakers: canvas upper to the ankle, rubber sole and toe cap, laces
      const lp = new THREE.Group(); lp.position.set(s * 0.085 * build, 0, 0); hip.add(lp);
      const bare = legwear === 'shorts' && !nude, tights = legwear === 'skirt' && !nude;
      const puff = bundled ? 0.014 : 0;
      const thi = checker ? [] : [[cap, bare ? skin : tights ? 0x18181c : bottom, 0, -0.21, 0, th + puff, th * 1.02, th + puff], [sph, bare ? skin : tights ? 0x18181c : bottom, 0, -0.42, 0.004, sh + 0.012 + puff, sh + 0.014, sh + 0.014 + puff]];
      if (bare) thi.push([cyl, bottom, 0, -0.12, 0, th + 0.012, 0.26, th + 0.012]);
      if (checker) cloth(lp, [[cap, 0xffffff, 0, -0.21, 0, th, th * 1.02, th], [sph, 0xffffff, 0, -0.42, 0.004, sh + 0.012, sh + 0.014, sh + 0.014]], 6, 0.07); else mesh(lp, thi);
      const knee = new THREE.Group(); knee.position.y = -0.42; lp.add(knee);
      if (checker) cloth(knee, [[cap, 0xffffff, 0, -0.19, 0, sh, sh * 1.2, sh]], 6, 0.07);
      const shin = [checker ? [lo, CANVAS, 0, -0.3, 0, 0.01, 0.01, 0.01] : [cap, bare ? skin : tights ? 0x18181c : bottom, 0, -0.19, 0, sh + puff, sh * 1.2, sh + puff],
        [box, RUBBER, 0, -0.447, 0.045, 0.098, 0.026, 0.27], [box, 0x1a1a1c, 0, -0.436, 0.045, 0.1, 0.006, 0.272],        // sole, with the stripe round it
        [box, CANVAS, 0, -0.405, 0.02, 0.088, 0.062, 0.2], [sph, CANVAS, 0, -0.41, 0.115, 0.044, 0.036, 0.06],            // the upper
        [sph, RUBBER, 0, -0.418, 0.148, 0.045, 0.03, 0.036],                                                           // toe cap
        [cyl, CANVAS, 0, -0.33, -0.004, 0.05, 0.11, 0.056], [cyl, RUBBER, 0, -0.277, -0.004, 0.052, 0.008, 0.058],         // the high top, and its rim
        [box, CANVAS, 0, -0.35, 0.05, 0.04, 0.09, 0.02, -0.5, 0, 0]];                                                   // tongue
      for (let i = 0; i < 4; i++) shin.push([box, RUBBER, 0, -0.378 + i * 0.022, 0.075 - i * 0.013, 0.06, 0.006, 0.008, -0.5, 0, i & 1 ? 0.25 : -0.25]);   // laces
      if (bare) shin.push([cyl, pick([0x0e0e11, 0xcfcdc6]), 0, -0.255, -0.002, sh + 0.004, 0.06, sh + 0.006]);          // a sock showing
      mesh(knee, shin);
      legs.push({ p: lp, knee });
    }
    const bubble = makeBubble(); g.add(bubble);
    const tall = L.height / 175.5;                                      // the figure as modelled stands 1.755 m
    g.scale.setScalar(tall);
    scene.add(g);
    const view = { who: a, shieldG, logoMat, extras, g, fig, hip, body, head, eyes, mats: checkMat ? [mat, checkMat] : [mat], geos, eyeMat, bibMat, arms, legs, bubble, tall, op: 1, phase: Math.random() * 6, lastRole: '', pk: 0, female: !!f, style, outfit };
    person(view, a);
    return view;
  }

  // ---- realistic people, over the figures above ----
  // The figure is always there and always moves; once its person has loaded, the person is what is drawn. The code and the
  // bodies for them (about 6 MB) are only fetched when they are first wanted, and if that fails the figures simply stay.
  let people = null, realistic = false, peopleState = 'off', canBe = () => false;
  const peopleArt = { number: numberTexture, logo: l => { const t = new THREE.CanvasTexture(drawLogo(l, () => { t.needsUpdate = true; })); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; } };
  function getPeople() {
    if (!people) { peopleState = 'loading'; people = import('./people.js').then(async m => { const p = new m.People(peopleArt); await p.load(); peopleState = 'ready'; canBe = m.canBePerson; return { p, look: m.lookToPerson }; }).catch(e => { console.warn('people: ' + (e && e.message)); peopleState = 'failed'; return null; }); }
    return people;
  }
  function person(v, a) {
    if (!realistic || recording) return;
    const L = a.look || lookFor(a.num); let off = () => {}; v.callOff = () => { v.gone = true; off(); };
    getPeople().then(q => {
      if (v.gone) return; if (!q || !canBe(L)) { if (v.settled) v.settled(); return; }
      off = q.p.ask(L, a.num, v.eyeMat, p => { if (!p || v.gone) { if (p) q.p.give(p); else if (v.settled) v.settled(); return; } v.person = p; v.keeper = q.p; v.g.add(p.root); v.fig.visible = false; if (v === model) { p.follow(v, STILL, 0, 2); } if (v.shieldG) { v.shieldHome = v.shieldG.parent; const at = p.along('Left'); at.add(v.shieldG); v.shieldG.position.set(0.02, 0.09, 0.075); } if (v.settled) v.settled(); });
    });
  }
  // For the Cast page: the finer points a realistic person ends up with, and the weight of someone from the Avatar workshop.
  const personLook = async (L, num) => { const q = realistic ? await getPeople() : null; return q && canBe(L) ? q.look(L, num).look : null; }, personKilos = async look => { const q = await getPeople(); return q ? q.p.kilos(look) : 0; };
  function noPerson(v) { if (v.callOff) v.callOff(); if (v.person) { if (v.shieldG) v.shieldHome.add(v.shieldG); v.keeper.give(v.person); v.person = null; v.fig.visible = true; } }
  function setRealistic(on) { if (realistic === !!on) return; realistic = !!on; for (const v of model ? [...views, model] : views) { noPerson(v); v.gone = false; if (realistic) person(v, v.who); } }

  let views = [], wviews = [], gameRef = null;
  const firstPerson = { stake: weaponMesh('stake'), cross: weaponMesh('cross') };
  for (const k of ['stake', 'cross']) { firstPerson[k].visible = false; camera.add(firstPerson[k]); }
  firstPerson.stake.position.set(0.3, -0.42, -0.55); firstPerson.stake.rotation.set(-0.5, 0, -0.25);
  firstPerson.cross.position.set(-0.3, -0.5, -0.6); firstPerson.cross.rotation.set(-0.15, 0, 0.1);

  const batRing = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 24), new THREE.MeshBasicMaterial({ color: 0xc8443c, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthTest: false }));
  batRing.rotation.x = -Math.PI / 2; batRing.visible = false; batRing.renderOrder = 6; scene.add(batRing);

  const woodMark = new THREE.Group();
  {
    const ringM = new THREE.MeshBasicMaterial({ color: 0xd6ee58, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthTest: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.4, 24), ringM); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; ring.renderOrder = 6; woodMark.add(ring);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.4, 6), ringM); pole.position.y = 1.2; pole.renderOrder = 6; woodMark.add(pole);
    woodMark.visible = false; scene.add(woodMark);
  }
  function setGame(g) {
    clearGame();
    gameRef = g;
    views = g.agents.map(a => makeAgent(a));
    wviews = g.weapons.map(w => {
      const mesh = weaponMesh(w.kind);
      const glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex.glow, color: 0xd6ee58, transparent: true, opacity: 0.55, depthWrite: false })); glint.scale.set(0.9, 0.9, 1); glint.position.y = 0.3;
      const grp = new THREE.Group(); grp.add(mesh); grp.add(glint); scene.add(grp);
      return { grp, mesh, glint, parent: null };
    });
  }
  // ---- the same figures as data, for the native game (test/export-figures.mjs writes them out) ----
  const r4 = v => Math.round(v * 1e4) / 1e4;
  function exportShapes() { const out = {}; for (const [geo, name] of GEO_NAME) { const g = nonIdx(geo); out[name] = { p: Array.from(g.attributes.position.array, r4), n: Array.from(g.attributes.normal.array, r4) }; } return out; }
  function exportFigure(look, num) {
    recording = true; const v = makeAgent({ num, look }); recording = false;
    const L = look || lookFor(num), names = new Map([[v.g, 'g'], [v.fig, 'fig'], [v.hip, 'hip'], [v.body, 'body'], [v.head, 'head']]);
    v.arms.forEach((a, i) => { names.set(a.p, 'arm' + i); names.set(a.elbow, 'elbow' + i); names.set(a.hold, 'hold' + i); });
    v.legs.forEach((l, i) => { names.set(l.p, 'leg' + i); names.set(l.knee, 'knee' + i); });
    const walk = o => {
      const d = { p: o.position.toArray().map(r4), r: [o.rotation.x, o.rotation.y, o.rotation.z].map(r4), s: o.scale.toArray().map(r4) };
      if (names.has(o)) d.name = names.get(o);
      if (o.isMesh) {
        const m = o.material;
        d.mat = m === v.eyeMat ? 'eye' : m === v.bibMat ? 'bib' : m === v.logoMat ? 'logo' : v.extras.includes(m) ? 'word' : m === v.mats[1] ? (L.legs === 'glitter' ? 'glitter' : 'check') : 'body';
        if (o.geometry.userData.parts) d.parts = o.geometry.userData.parts.map(q => q.map((x, i) => (i > 1 ? r4(x) : x)));
        if (o.geometry.userData.wrap) d.wrap = o.geometry.userData.wrap;
        if (d.mat === 'logo') d.img = m.map.image.toDataURL('image/png');
        if (d.mat === 'word') d.text = String(L.shield || '').toUpperCase();
      }
      const kids = o.children.filter(c => !c.isSprite).map(walk); if (kids.length) d.c = kids;
      return d;
    };
    const out = { tall: r4(v.tall), tree: walk(v.g) };
    dropView(v);
    return out;
  }
  function dropView(v) { noPerson(v); scene.remove(v.g); for (const m of v.mats) m.dispose(); for (const gg of v.geos) gg.dispose(); v.eyeMat.dispose(); v.bibMat.dispose(); if (v.logoMat) { v.logoMat.map.dispose(); v.logoMat.dispose(); } for (const m of v.extras) { m.map.dispose(); m.dispose(); } v.bubble.material.map.dispose(); v.bubble.material.dispose(); }
  // One figure on its own, for the cast page: stands on the mulch beside the field and turns slowly.
  let model = null; const STILL = { held: [] };
  const MODEL_AT = { x: 0, y: 0, z: 0 };
  // a torch held up to them, so that someone dressed in black at night can be seen while they are being made
  const torch = new THREE.PointLight(0xffe6c4, 0, 9, 1.6), torchFill = new THREE.PointLight(0xaec4ff, 0, 9, 1.6); scene.add(torch, torchFill);
  function setModel(look, num, at) {
    // someone already made up stays until the next one is ready to take their place, so that a change does not flicker
    let last = null; if (model) { last = model.person ? model : model.last; if (last !== model) { model.last = null; dropView(model); } model = null; }
    torch.intensity = look ? 26 : 0; torchFill.intensity = look ? 9 : 0;
    if (!look) { if (last) dropView(last); return; }
    if (at) Object.assign(MODEL_AT, at);
    torch.position.set(MODEL_AT.x + 1.6, MODEL_AT.y + 2.3, MODEL_AT.z + 2.2); torchFill.position.set(MODEL_AT.x - 2.2, MODEL_AT.y + 1.4, MODEL_AT.z - 1.2);
    model = makeAgent({ num: num || 7, look }); model.bubble.visible = false;
    if (last) { if (realistic && !model.person && people && canBe(look)) { model.last = last; model.fig.visible = false; model.settled = () => { dropView(last); model.last = null; if (!model.person) model.fig.visible = true; }; } else dropView(last); }
    model.g.position.set(MODEL_AT.x, MODEL_AT.y, MODEL_AT.z);
    for (const s of [0, 1]) { model.arms[s].elbow.rotation.x = -0.22; model.arms[s].p.rotation.z = s ? -0.06 : 0.06; }
  }
  function tickModel(time, facing = null) { const now = model; if (now && now.last) { now.last.g.rotation.y = facing ?? time * 0.0006; now.last.person.follow(now.last, STILL, 0, 2); } if (model) { model.g.rotation.y = facing ?? time * 0.0006; model.body.rotation.y = Math.sin(time * 0.0011) * 0.05; model.head.rotation.y = Math.sin(time * 0.0007) * 0.25; if (model.person) { model.person.follow(model, STILL, Math.min(0.1, Math.max(0, (time - (model.at || time)) / 1000)), 2); model.at = time; } } }
  function clearGame() {
    for (const v of views) dropView(v);
    for (const w of wviews) { if (w.grp.parent) w.grp.parent.remove(w.grp); }
    views = []; wviews = []; gameRef = null; batRing.visible = false; woodMark.visible = false;
    firstPerson.stake.visible = firstPerson.cross.visible = false;
  }

  function say(id, text, color, secs = 2.2) {
    const v = views[id]; if (!v || !gameRef) return;
    setBubble(v.bubble, text, color); v.bubble.userData.until = gameRef.t + secs;
  }

  // Draw the game. `me` is the viewer (their own body is not drawn in first person).
  const eyeAt = new THREE.Vector3();
  function sync(g, dt, me, opts) {
    const time = g.t;
    for (const a of g.agents) {
      const v = views[a.id]; if (!v) continue;
      const own = me && a === me && opts.firstPerson;
      v.g.visible = !own;
      v.g.position.set(a.x, a.y + (a.ghost ? 0.25 + Math.sin(time * 2 + a.id) * 0.08 : 0), a.z);
      v.g.rotation.y = a.cling && a.cling.d !== undefined ? [Math.PI, Math.PI / 2, 0, -Math.PI / 2][a.cling.d & 3] : a.yaw;
      // Nobody's eyes give them away: you learn what someone is by what they do. Only with hidden
      // identities switched off (the easy game) do eyes glow, red for vampires and blue for humans.
      const k = g.opts && g.opts.conceal === false && a !== me ? (a.ghost ? 3 : a.role === 'vampire' ? 2 : 1) : 0;
      v.eyeMat.color.setHex(k === 2 ? 0xff2a1a : k === 1 ? 0x9fd0ff : k === 3 ? 0xffffff : 0x0c0c10);
      const op = a.ghost ? 0.3 : 1;      // only a ghost looks like one; someone just turned looks like anybody else
      if (v.op !== op) { v.op = op; for (const mm of v.mats) { mm.opacity = op; mm.transparent = op < 1; mm.needsUpdate = true; } v.bibMat.opacity = Math.min(1, op + 0.2); }
      if (a.ghost && v.lastRole !== 'ghost') { for (const mm of v.mats) { mm.vertexColors = false; mm.color.setHex(0xcfe0ff); mm.needsUpdate = true; } v.lastRole = 'ghost'; }
      // posture: 0 standing, 1 a deep crouch, 2 flat on the belly. v.pk follows it smoothly.
      const post = a.stun > 0 ? 0 : (a.post || 0), kk = Math.min(1, dt * 14);
      v.pk += (post - v.pk) * Math.min(1, dt * 9);
      const cr = Math.min(1, v.pk), pr = Math.max(0, v.pk - 1);
      // gait: thighs swing, each knee folds as its leg comes forward, the body leans into a run
      const run = a.moving && a.stun <= 0 ? 1 : 0, fast = a.running ? 1 : 0;
      if (run) v.phase += dt * (post === 2 ? 6 : post === 1 ? 8 : fast ? 15 : a.sneak ? 5.5 : 11);
      const sw = run ? Math.sin(v.phase) * (fast ? 0.95 : 0.75) : 0, cph = Math.cos(v.phase), bars = a.onBars ? 1 : 0;
      let lT = sw, rT = -sw, lK = run ? 0.18 + Math.max(0, -cph) * (1.05 + fast * 0.4) : 0.04, rK = run ? 0.18 + Math.max(0, cph) * (1.05 + fast * 0.4) : 0.04;
      let lean = run ? 0.13 + fast * 0.16 : 0, hipY = 0.88, headX = 0;
      if (bars) { lT = Math.sin(v.phase) * 0.18; rT = -lT; lK = rK = 0.35; lean = 0; }
      if (a.sneak && run && !post && !bars) { lT *= 0.6; rT *= 0.6; lK += 0.25; rK += 0.25; lean = 0.3; hipY = 0.8; }   // creeping: knees soft, weight forward, short steps
      const cling = a.cling || a.clinging ? 1 : 0;
      if (cling) { lT = -0.75 + (run ? Math.sin(v.phase) * 0.25 : 0); rT = -0.75 - (run ? Math.sin(v.phase) * 0.25 : 0); lK = rK = 1.25; lean = -0.06; }   // knees up, feet against the boards
      if (cr > 0.01) {                                                   // squat: thighs forward, shins folded under, chest down over the knees
        const q = cr * (1 - pr);
        lT += (-1.7 + sw * 0.3 - lT) * q; rT += (-1.7 - sw * 0.3 - rT) * q; lK += (2.3 - lK) * q; rK += (2.3 - rK) * q;
        lean += (0.85 - lean) * q; hipY += (0.36 - hipY) * q; headX = -0.55 * q;
      }
      if (pr > 0.01) {                                                   // belly crawl: flat out, knees and elbows working
        lT = lT * (1 - pr) + pr * (run ? Math.max(0, Math.sin(v.phase)) * -0.5 : -0.05); rT = rT * (1 - pr) + pr * (run ? Math.max(0, -Math.sin(v.phase)) * -0.5 : -0.05);
        lK = lK * (1 - pr) + pr * (run ? Math.max(0, Math.sin(v.phase)) * 0.9 : 0.1); rK = rK * (1 - pr) + pr * (run ? Math.max(0, -Math.sin(v.phase)) * 0.9 : 0.1);
        lean *= 1 - pr; hipY += (0.88 - hipY) * pr; headX = headX * (1 - pr) - 1.05 * pr;
      }
      v.fig.rotation.x = pr * Math.PI / 2; v.fig.position.set(0, pr * 0.14, -pr * 0.95);
      v.hip.position.y += (hipY - v.hip.position.y) * kk;
      v.legs[0].p.rotation.x += (lT - v.legs[0].p.rotation.x) * kk; v.legs[1].p.rotation.x += (rT - v.legs[1].p.rotation.x) * kk;
      v.legs[0].knee.rotation.x += (lK - v.legs[0].knee.rotation.x) * kk; v.legs[1].knee.rotation.x += (rK - v.legs[1].knee.rotation.x) * kk;
      v.body.rotation.x += (lean - v.body.rotation.x) * kk;
      v.head.rotation.x += (headX - v.head.rotation.x) * kk;
      v.body.position.y = 0.12 + (run && !post && !bars ? Math.abs(Math.sin(v.phase)) * 0.03 : 0);
      v.bubble.position.y = 2.05 - cr * 0.85 - pr * 0.55;
      const crouch = a.stun > 0 ? 0.86 : 1;
      v.g.scale.y += (v.tall * crouch - v.g.scale.y) * Math.min(1, dt * 8);
      // arms: [shoulder, elbow bend] for the weapon arm (r) and the other (l)
      let rArm = -sw * 0.6, lArm = sw * 0.6, rEl = 0.25 + run * (0.75 + fast * 0.5), lEl = 0.25 + run * (0.75 + fast * 0.5), lz = 0, rz = 0;
      const jab = a.reachT > 0 ? Math.sin(Math.min(1, (0.3 - a.reachT) / 0.3) * Math.PI) : 0;
      if (cr > 0.5 && pr < 0.5) { rArm = -0.9 - sw * 0.3; lArm = -0.9 + sw * 0.3; rEl = lEl = 1.2; }                    // hands forward for balance
      if (pr >= 0.5) { rArm = -2.7 + (run ? Math.sin(v.phase) * 0.35 : 0); lArm = -2.7 - (run ? Math.sin(v.phase) * 0.35 : 0); rEl = lEl = 1.25; rz = -0.5; lz = 0.5; }   // elbows out, dragging along
      if (a.held.length && pr < 0.5) { rArm = -0.75; rEl = 0.95; }           // carried upright in front
      if (a.held.length > 1 && pr < 0.5) { lArm = -0.75; lEl = 0.95; }
      if (a.reachT > 0) { if (a.held.length) { rArm = -0.75 - jab * 0.8 - pr * 1.6; rEl = 0.95 - jab * 0.9; } else { rArm = -1.2 - jab * 0.4 - pr * 1.4; rEl = 0.5 - jab * 0.45; } }   // the stab, or a hand out for a shoulder
      if (a.waveT > 0 && a.held.length === 1) { rArm = -1.35 - pr * 1.2; rEl = 0.55; rz = Math.sin(time * 13) * 0.7; }                                                 // the cross, swept side to side
      if (a.shield) { lArm = -1.9; lEl = 1.7; lz = -0.55; }                  // forearm across the eyes
      if (a.climb || a.hang || a.climbing) { rArm = lArm = -2.9; rEl = lEl = 0.25; lz = rz = 0; }   // hauling themselves up
      if (cling) { const sh = run ? Math.sin(v.phase) * 0.3 : 0; rArm = -1.6; lArm = -1.6; rEl = lEl = 1.45; rz = -0.12 - Math.max(0, sh); lz = 0.12 + Math.max(0, -sh); }   // elbows bent, hands on the lip, shuffling sideways
      if (bars) { rArm = -3.0 + Math.max(0, Math.sin(v.phase)) * 0.3; lArm = -3.0 + Math.max(0, -Math.sin(v.phase)) * 0.3; rEl = lEl = 0.12; lz = rz = 0; }   // hand over hand along the bars
      if (a.pose) { rArm = lArm = -2.5; rEl = lEl = 0.05; lz = rz = 0; }     // Hightower: both arms up to meet the partner's
      if (a.stun > 0) { rArm = lArm = -2.5; rEl = lEl = 1.5; }               // hands on head, counting
      v.arms[1].p.rotation.x += (rArm - v.arms[1].p.rotation.x) * kk; v.arms[0].p.rotation.x += (lArm - v.arms[0].p.rotation.x) * kk;
      v.arms[1].elbow.rotation.x += (-rEl - v.arms[1].elbow.rotation.x) * kk; v.arms[0].elbow.rotation.x += (-lEl - v.arms[0].elbow.rotation.x) * kk;
      v.arms[0].p.rotation.z = lz; v.arms[1].p.rotation.z = rz;
      // bubbles
      if (a.stun > 0 && !own) { setBubble(v.bubble, `${Math.min(10, Math.floor(10 - a.stun) + 1)} one-thousand`, '#d6ee58'); v.bubble.userData.until = time + 0.3; }
      if (time > v.bubble.userData.until) v.bubble.visible = false;
      if (v.person && !own) { if (a.ghost) v.person.haunt(); v.person.shine(k); v.person.follow(v, a, dt, camera.getWorldPosition(eyeAt).distanceTo(v.g.position)); }
    }
    // weapons ride in a hand, or lie glinting where they fell
    g.weapons.forEach((w, i) => {
      const wv = wviews[i]; if (!wv) return;
      let parent = scene;
      if (w.holder) {
        const own = me && w.holder === me && opts.firstPerson;
        if (own) parent = opts.handObjs && opts.handObjs[w.hand] ? opts.handObjs[w.hand] : null;
        else { const v = views[w.holder.id]; const i = w.holder.held.indexOf(w) === 0 ? 1 : 0; parent = v.person ? v.person.grips[i] : v.arms[i].hold; }
      }
      if (parent !== wv.parent) { if (wv.grp.parent) wv.grp.parent.remove(wv.grp); if (parent) parent.add(wv.grp); wv.parent = parent; }
      if (parent === scene) {
        wv.grp.position.set(w.x, w.y + (w.fly ? 0 : 0.06), w.z);
        wv.grp.rotation.set(w.fly ? time * 14 : 0, i * 1.3, w.fly ? time * 5 : Math.PI / 2 - 0.12);
        wv.glint.visible = true; wv.glint.material.opacity = 0.35 + 0.25 * Math.sin(time * 3 + i);
      } else if (parent) {
        wv.glint.visible = false; wv.grp.position.set(0, 0, 0);
        if (opts.handObjs && parent === opts.handObjs[w.hand] && w.holder === me) wv.grp.rotation.set(-Math.PI / 2, 0, 0);
        else wv.grp.rotation.set(w.kind === 'stake' ? Math.PI / 2 : 0, 0, 0);      // a stake points out along the forearm, a cross stands up from the fist
      }
    });
    // the viewer's own weapons when playing on a flat screen
    const showFP = me && opts.firstPerson && !opts.handObjs;
    firstPerson.stake.visible = !!(showFP && me.held.some(w => w.kind === 'stake'));
    firstPerson.cross.visible = !!(showFP && me.held.some(w => w.kind === 'cross'));
    // your own stab and wave
    const jab = showFP && me.reachT > 0 ? Math.sin(Math.min(1, (0.3 - me.reachT) / 0.3) * Math.PI) : 0;
    firstPerson.stake.position.set(0.3 - jab * 0.22, -0.42 + jab * 0.2, -0.55 - jab * 0.6); firstPerson.stake.rotation.set(-0.5 - jab * 0.95, 0, -0.25 + jab * 0.2);
    const wv = showFP && me.waveT > 0 ? Math.sin(time * 13) * Math.min(1, me.waveT * 3) : 0, lift = showFP && me.waveT > 0 ? Math.min(1, me.waveT * 3) : 0;
    firstPerson.cross.position.set(-0.3 + lift * 0.3 + wv * 0.24, -0.5 + lift * 0.2, -0.6 - lift * 0.1); firstPerson.cross.rotation.set(-0.15, 0, 0.1 - wv * 0.5);
  }

  // =============================== headset HUD ===============================

  const hudC = document.createElement('canvas'); hudC.width = 640; hudC.height = 256;
  const hudT = new THREE.CanvasTexture(hudC); hudT.colorSpace = THREE.SRGBColorSpace;
  const hud = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.28), new THREE.MeshBasicMaterial({ map: hudT, transparent: true, depthTest: false, depthWrite: false, fog: false }));
  hud.position.set(0, -0.3, -1.0); hud.rotation.x = -0.28; hud.renderOrder = 999; hud.visible = false; camera.add(hud);
  let hudKey = '';
  function drawHud(lines) {
    // lines: [{text, color, size}] top to bottom
    const key = lines.map(l => l.text + l.color).join('|');
    if (key === hudKey) return; hudKey = key;
    const g = hudC.getContext('2d');
    g.clearRect(0, 0, 640, 256);
    g.fillStyle = 'rgba(7,12,28,0.62)'; g.beginPath(); g.roundRect(0, 0, 640, 256, 22); g.fill();
    let y = 16;
    for (const l of lines) {
      if (!l.text) { y += 10; continue; }
      const size = l.size || 26;
      g.font = `700 ${size}px "Atkinson Hyperlegible", Arial, sans-serif`; g.fillStyle = l.color || '#e4e9f5'; g.textBaseline = 'top'; g.textAlign = 'center';
      g.fillText(l.text, 320, y, 610); y += size + 9;
    }
    hudT.needsUpdate = true;
  }

  function resize() {
    if (renderer.xr.isPresenting) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    }
  }

  return { setGraphics, graphics: cine.mode, drawCost: cine.cost, personLook, personKilos, modelPerson: () => model && model.person, modelReady: () => !!model && (!!model.person || peopleState === 'failed'), setRealistic, peopleState: () => peopleState, viewsReady: () => views.filter(v => v.person).length, setModel, tickModel, MODEL_AT, exportShapes, exportFigure, woodMark, THREE, renderer, scene, camera, rig, setGround, setFog, tickGround, setField, setGame, clearGame, sync, say, drawHud, hud, batRing, resize, weaponMesh, lamp };
}
