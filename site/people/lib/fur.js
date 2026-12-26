// Short hair that stands on the skin: beards and buzz cuts. The patch of skin is drawn again a dozen times, each layer a
// little further out along the hairs and with fewer, thinner hairs left in it.
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, MeshStandardMaterial, RepeatWrapping, ShaderChunk, SkinnedMesh } from 'three';

const NO_SHINE = ShaderChunk.lights_physical_pars_fragment.replace(/reflectedLight\.directSpecular \+= irradiance \* BRDF_GGX\([^;]*;/, '');
let strands;
function strandMap() {
  if (strands) return strands;
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), im = g.createImageData(N, N);
  const v = new Uint8Array(64 * 64).map(() => Math.random() * 255);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {          // 64 by 64 hairs, each a small cone of its own height
    const cx = x >> 2, cy = y >> 2, h = v[cy * 64 + cx], d = Math.hypot((x & 3) - 1.5, (y & 3) - 1.5) / 2.2, o = (y * N + x) * 4;
    im.data[o] = Math.max(0, h * (1 - d * 0.75)); im.data[o + 1] = v[(cy * 64 + cx + 777) & 4095]; im.data[o + 2] = 0; im.data[o + 3] = 255;
  }
  g.putImageData(im, 0, 0); strands = new CanvasTexture(c); strands.wrapS = strands.wrapT = RepeatWrapping; strands.anisotropy = 4;
  return strands;
}

/** Which vertices of the body lie in one channel of the mask image (0 lips, 1 beard, 2 scalp). */
export function patch(body, pixels, channel) {
  const { data, width: W, height: H } = pixels, uv = body.uv, n = uv.length / 2, on = new Float32Array(n);
  for (let i = 0; i < n; i++) on[i] = data[(Math.min(H - 1, (uv[i * 2 + 1] * H) | 0) * W + Math.min(W - 1, (uv[i * 2] * W) | 0)) * 4 + channel] / 255;
  const map = new Map(), from = [], index = [];
  for (let i = 0; i < body.index.length; i += 3) {
    const t = [body.index[i], body.index[i + 1], body.index[i + 2]]; if (Math.max(...t.map((q) => on[q])) < 0.05) continue;
    for (const q of t) { if (!map.has(q)) { map.set(q, from.length); from.push(q); } index.push(map.get(q)); }
  }
  return { from: Uint16Array.from(from), index: Uint16Array.from(index) };
}

export class Fur {
  /** src: the body's geometry; p: from patch(); channel of the mask; layers: how many shells. */
  constructor(src, p, masks, channel, layers = 14) {
    this.p = p; this.layers = layers; const n = p.from.length, L = layers, g = this.geo = new BufferGeometry(), pick = (name) => {
      const a = src.getAttribute(name), k = a.itemSize, out = new a.array.constructor(n * L * k);
      for (let l = 0; l < L; l++) for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) out[(l * n + i) * k + j] = a.array[p.from[i] * k + j];
      g.setAttribute(name, new BufferAttribute(out, k, a.normalized));
    };
    ['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].forEach(pick);
    const lay = new Float32Array(n * L), idx = new Uint32Array(p.index.length * L);
    for (let l = 0; l < L; l++) { lay.fill((l + 0.5) / L, l * n, (l + 1) * n); for (let i = 0; i < p.index.length; i++) idx[l * p.index.length + i] = p.index[i] + l * n; }
    g.setAttribute('shell', new BufferAttribute(lay, 1)); g.setIndex(new BufferAttribute(idx, 1));
    if (channel === 1) {                                              // a beard follows the jaw
      g.morphAttributes.position = src.morphAttributes.position.map((a) => { const out = new Float32Array(n * L * 3); for (let l = 0; l < L; l++) for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) out[(l * n + i) * 3 + j] = a.array[p.from[i] * 3 + j]; return new BufferAttribute(out, 3); });
      g.morphTargetsRelative = true;
    }
    const u = this.u = { masks: { value: masks }, strands: { value: strandMap() }, furLong: { value: 0.01 }, dense: { value: 1 } }, ch = 'rgb'[channel];
    const m = this.mat = new MeshStandardMaterial({ roughness: 1, envMapIntensity: 0.5, side: DoubleSide, transparent: true });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float shell; uniform float furLong; uniform sampler2D masks; varying float vShell; varying vec2 vF;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
	vShell = shell; vF = uv; transformed += normalize( objectNormal + vec3( 0.0, ${channel === 1 ? '-0.9' : '-0.25'}, ${channel === 1 ? '0.15' : '-0.1'} ) * shell ) * shell * furLong * smoothstep( 0.15, 0.95, texture2D( masks, uv ).${ch} );`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D masks, strands; uniform float dense; varying float vShell; varying vec2 vF;')
        .replace('#include <lights_physical_pars_fragment>', NO_SHINE).replace('#include <map_fragment>', `
	float zone = texture2D( masks, vF ).${ch}; vec4 st = texture2D( strands, vF * ${channel === 1 ? '21.0' : '23.0'} );
	float keep = st.r * smoothstep( 0.1, 0.9, zone ) * dense - vShell * 0.5; if ( keep < 0.02 ) discard; diffuseColor.a = smoothstep( 0.02, 0.22, keep ) * smoothstep( 0.2, 0.75, zone );
	diffuseColor.rgb *= ( 0.55 + 0.9 * vShell ) * ( 0.7 + 0.6 * st.g );`);
    };
    m.customProgramCacheKey = () => `avatar-fur-${ch}`;
    this.mesh = new SkinnedMesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
  }
  /** Take the shape of the body again after it has been reshaped. */
  follow(src) {
    for (const name of ['position', 'normal']) {
      const a = src.getAttribute(name).array, b = this.geo.getAttribute(name), n = this.p.from.length;
      for (let l = 0; l < this.layers; l++) for (let i = 0; i < n; i++) { const o = (l * n + i) * 3, q = this.p.from[i] * 3; b.array[o] = a[q]; b.array[o + 1] = a[q + 1]; b.array[o + 2] = a[q + 2]; }
      b.needsUpdate = true;
    }
  }
  /** metres long, colour, how thick (0 to 1). */
  style(long, color, dense = 1) { this.u.furLong.value = long; this.u.dense.value = dense; this.mat.color = new Color(color); }
  dispose() { this.geo.dispose(); this.mat.dispose(); }
}
