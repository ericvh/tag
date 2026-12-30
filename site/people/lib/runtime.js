// From HumanForge by abdulrehman043 (MIT, see LICENSE), src/human/runtime.ts at 0.9.0, types removed. Changed here: the skin,
// hair and cloth materials (look.js), dye masks, hair length (hang), rounded hair normals, joint() and onReshape.
// Realistic human runtime: loads the CC0 MakeHuman-derived package built by
// tools/build-human.ts and reshapes it on the CPU (shape sliders change rarely),
// keeping only facial expressions as GPU morph targets.
//
// Platform-neutral: no DOM, no GLTFLoader. Textures come from a pluggable loader
// (TextureLoader on the web by default; see src/native/humanTextures.ts for React Native).
import { Bone, BufferAttribute, BufferGeometry, DoubleSide, FrontSide, Group, Matrix4, MeshStandardMaterial, Quaternion, RepeatWrapping, SRGBColorSpace, Skeleton, SkinnedMesh, TextureLoader, Vector3, } from 'three';
import { DETAIL_SLIDERS } from './sliders.js';
import { readGlb, toFloat } from './glb.js';
import { clothingInfo } from './catalog.js';
import { clothMaterial, hairMaterial, skinMaterial } from './look.js';
import { moodBlendshapes } from './mood.js';
export const DEFAULT_HUMAN = {
    gender: 0.5, age: 0.15, muscle: 0.5, weight: 0.5, height: 0.5, proportions: 0.5, cupSize: 0.5, firmness: 0.5,
    african: 1 / 3, asian: 1 / 3, caucasian: 1 / 3, detail: {},
    skin: 'young_caucasian_female', skinTint: '#ffffff', eyes: 'brownlight', eyebrows: 'eyebrow001', eyebrowColor: '#3b2a1e',
    eyelashes: 'eyelashes01', hair: 'bob02', hairColor: '#3b2a1e', clothes: ['female_casualsuit01', 'shoes01'],
};
const TIER_PX = { '512': 512, '1k': 1024, '2k': 2048 };
const tierFor = (px) => (px >= 2048 ? '2k' : px >= 1024 ? '1k' : '512');
export const webTextureLoader = async (url) => new TextureLoader().loadAsync(url);
/** Undo build-human's wrapping delta coding + byte planes. */
function unplane16(src, at, n, signed) {
    const out = signed ? new Int16Array(n) : new Uint16Array(n);
    let acc = 0;
    for (let i = 0; i < n; i++) {
        acc = (acc + (src[at + i] | (src[at + n + i] << 8))) & 0xffff;
        out[i] = acc;
    }
    return out;
}
function unplane8(src, at, n) {
    const out = new Int16Array(n);
    let acc = 0;
    for (let i = 0; i < n; i++) {
        acc = (acc + src[at + i]) & 0xff;
        out[i] = acc > 127 ? acc - 256 : acc;
    }
    return out;
}
/** Load the human package (manifest + shapes + body). Proxies/textures load lazily per config. */
export async function loadHumanPackage(baseUrl, opts = {}) {
    const root = baseUrl.replace(/\/$/, '');
    const rawFetch = opts.fetch ?? (async (u) => (await fetch(u)).arrayBuffer());
    // Meshes travel as JSON holding base64, which every host serves; anything else is taken as raw bytes.
    const fetchBinary = async (u) => {
        const buf = await rawFetch(u);
        if (!u.endsWith('.json')) return buf;
        const text = atob(JSON.parse(new TextDecoder().decode(buf)).data), out = new Uint8Array(text.length);
        for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
        return out.buffer;
    };
    const manifestBytes = new Uint8Array(await rawFetch(`${root}/manifest.json`));
    let text = '';
    for (let i = 0; i < manifestBytes.length; i += 8192)
        text += String.fromCharCode(...manifestBytes.subarray(i, i + 8192));
    const manifest = JSON.parse(text);
    const [bin, bodyBuf] = await Promise.all([fetchBinary(`${root}/${manifest.shapes.file}`), fetchBinary(`${root}/${manifest.body.file}`)]);
    const bytes = new Uint8Array(bin);
    const N = manifest.vertexCount, sh = manifest.shapes;
    const base = new Float32Array(N * 3);
    for (let k = 0; k < 3; k++) {
        const q = unplane16(bytes, sh.baseOffset + k * N * 2, N, false);
        for (let i = 0; i < N; i++)
            base[i * 3 + k] = sh.baseMin[k] + q[i] * sh.baseScale[k];
    }
    const morphs = new Map();
    for (const m of sh.morphs) {
        const idx = unplane16(bytes, m.offset, m.count, false);
        const d = new Int16Array(m.count * 3);
        let at = m.offset + m.count * 2;
        for (let k = 0; k < 3; k++) {
            const v = m.bits === 8 ? unplane8(bytes, at, m.count) : unplane16(bytes, at, m.count, true);
            at += m.count * (m.bits === 8 ? 1 : 2);
            for (let i = 0; i < m.count; i++)
                d[i * 3 + k] = v[i];
        }
        morphs.set(m.name, { idx, d, scale: m.scale });
    }
    const loadTexture = opts.loadTexture ?? webTextureLoader;
    const mobile = manifest.mobileTextures;
    const textureFormat = opts.textureFormat === 'mobile' && mobile ? 'mobile' : 'webp';
    if (opts.textureFormat === 'mobile' && !mobile)
        console.warn('humanforge: this asset package has no mobile texture pack (npm run build:mobile); using WebP');
    const mobileBase = (opts.mobileBaseUrl ?? mobile?.baseUrl ?? `${root}/${mobile?.dir ?? 'mobile'}`).replace(/\/$/, '');
    const textureCache = new Map();
    const resolveTexture = (key, tier, nativeSize) => {
        const entry = textureFormat === 'mobile' ? mobile.files[key] : undefined;
        if (entry) {
            const px = Math.min(TIER_PX[tier], entry.max, nativeSize);
            return { url: `${mobileBase}/${key}_${tierFor(px)}.${entry.ext}`, size: px };
        }
        // WebP: skins come in 1k and 2k; everything else at its native size
        if (key.startsWith('skins/'))
            return tier === '2k' ? { url: `${root}/${key}_2k.webp`, size: manifest.textureSizes.skin2k } : { url: `${root}/${key}_1k.webp`, size: manifest.textureSizes.skin1k };
        return { url: `${root}/${key}.webp`, size: nativeSize };
    };
    const getTexture = (key, tier, nativeSize) => {
        const { url, size } = resolveTexture(key, tier, nativeSize);
        let t = textureCache.get(url);
        if (!t) {
            t = loadTexture(url, size).then((tex) => {
                tex.colorSpace = key.endsWith('_n') || key.startsWith('masks/') ? '' : SRGBColorSpace;
                tex.flipY = false;
                tex.needsUpdate = true;
                return tex;
            });
            textureCache.set(url, t);
            t.catch(() => textureCache.delete(url));
        }
        return t;
    };
    // where the lips, the beard and the scalp are, as a texture and as pixels to pick vertices by
    const skinMasks = await getTexture('masks/skin', '2k', 1024);
    const cv = document.createElement('canvas'); cv.width = cv.height = 512;
    const g2 = cv.getContext('2d', { willReadFrequently: true }); g2.drawImage(skinMasks.image, 0, 0, 512, 512);
    return {
        skinMasks, maskPixels: g2.getImageData(0, 0, 512, 512), baseUrl: root, manifest, base, morphs, body: readGlb(bodyBuf), loadTexture,
        fetchBinary, proxyCache: new Map(), textureCache, textureFormat, resolveTexture, getTexture,
    };
}
/** Texture key of a proxy texture path ('textures/hair-bob02.webp' -> 'textures/hair-bob02'). */
const keyOf = (file) => file.replace(/\.(webp|png|jpe?g)$/, '');
/**
 * Every file a config needs for its first textured frame (proxy meshes + textures), so apps can
 * download them ahead of time. Used by preloadHumanPackage.
 */
export function humanAssetsFor(pkg, config, opts = {}) {
    const c = { ...DEFAULT_HUMAN, ...config };
    const tier = opts.textureSize ?? '1k';
    const ids = ['eyes-high-poly', 'teeth-teeth_base', 'tongue-tongue01'];
    if (c.eyebrows)
        ids.push(`eyebrows-${c.eyebrows}`);
    if (c.eyelashes)
        ids.push(`eyelashes-${c.eyelashes}`);
    const metaOf = (id) => pkg.manifest.proxies.find((p) => `${p.kind}-${p.id}` === id);
    const hidden = c.clothes.some((id) => metaOf(`clothes-${id}`)?.hidesHair);
    if (c.hair && !hidden)
        ids.push(`hair-${c.hair}`);
    for (const id of c.clothes)
        ids.push(`clothes-${id}`);
    const proxies = ids.map(metaOf).filter((p) => !!p);
    const textures = [
        { key: `skins/${c.skin}`, nativeSize: pkg.manifest.textureSizes.skin2k },
        { key: `eyes/${c.eyes}`, nativeSize: pkg.manifest.textureSizes.eyes },
    ];
    for (const p of proxies) {
        if (p.texture)
            textures.push({ key: keyOf(p.texture), nativeSize: p.textureSize });
        if (p.normalTexture && opts.normalMaps !== false)
            textures.push({ key: keyOf(p.normalTexture), nativeSize: 1024 });
    }
    return {
        meshes: proxies.map((p) => ({ id: `${p.kind}-${p.id}`, url: `${pkg.baseUrl}/${p.file}` })),
        textures: textures.map((t) => ({ ...t, ...pkg.resolveTexture(t.key, tier, t.nativeSize) })),
    };
}
/**
 * Load the package and download everything the first textured frame of `config` needs. Resolves
 * when those files are fetched (and, with the Expo loaders, on disk), not just the manifest.
 */
export async function preloadHumanPackage(baseUrl, opts = {}) {
    const pkg = await loadHumanPackage(baseUrl, opts);
    await warmHumanPackage(pkg, opts);
    return pkg;
}
/** Download the meshes and textures for a config into the package caches (see preloadHumanPackage). */
export async function warmHumanPackage(pkg, opts = {}) {
    const { meshes, textures } = humanAssetsFor(pkg, opts.config ?? {}, opts);
    const total = meshes.length + textures.length;
    let done = 0;
    const tick = () => opts.onProgress?.(++done, total);
    await Promise.all([
        ...meshes.map(async (m) => {
            let p = pkg.proxyCache.get(m.id);
            if (!p) {
                p = pkg.fetchBinary(m.url).then(readGlb);
                pkg.proxyCache.set(m.id, p);
                p.catch(() => pkg.proxyCache.delete(m.id));
            }
            await p;
            tick();
        }),
        ...textures.map(async (t) => { await pkg.getTexture(t.key, opts.textureSize ?? '1k', t.nativeSize); tick(); }),
    ]);
}
// ---------------------------------------------------------------- shape evaluation
const clamp01 = (v) => Math.min(1, Math.max(0, v));
/** Weights of the baked macro basis for a config (see VARIANTS in tools/build-human.ts). */
export function macroWeights(c) {
    const w = {};
    const g = clamp01(c.gender);
    w['macro/sexF'] = Math.max(0, 1 - 2 * g);
    w['macro/sexM'] = Math.max(0, 2 * g - 1);
    const split = (v, up, down) => {
        const x = clamp01(v);
        const [k, amt] = x >= 0.5 ? [up, 2 * x - 1] : [down, 1 - 2 * x];
        w[`macro/${k}F`] = (w[`macro/${k}F`] ?? 0) + amt * (1 - g);
        w[`macro/${k}M`] = (w[`macro/${k}M`] ?? 0) + amt * g;
    };
    split(c.muscle, 'muscleUp', 'muscleDown');
    split(c.weight, 'weightUp', 'weightDown');
    // the heavy end goes past MakeHuman's own limit, which is only a little overweight
    for (const k of ['macro/weightUpF', 'macro/weightUpM']) if (w[k]) w[k] *= 1 + 2.1 * Math.max(0, 2 * clamp01(c.weight) - 1) + (c.heavy || 0);
    // MakeHuman's height range spans dwarf..giant (1.2-2.45 m); use its realistic middle band.
    split(0.5 + (clamp01(c.height) - 0.5) * 0.36, 'heightUp', 'heightDown');
    split(c.proportions, 'proportionsUp', 'proportionsDown');
    split(c.cupSize, 'cupUp', 'cupDown');
    split(c.firmness, 'firmUp', 'firmDown');
    // age slider 0..1 -> 18..90 years -> MakeHuman age value
    const years = 18 + 72 * clamp01(c.age);
    if (years < 25) {
        const t = (25 - years) / 7;
        w['macro/ageYoungF'] = t * (1 - g);
        w['macro/ageYoungM'] = t * g;
    }
    else {
        const t = (years - 25) / 65;
        w['macro/ageOldF'] = t * (1 - g);
        w['macro/ageOldM'] = t * g;
    }
    const rs = c.african + c.asian + c.caucasian || 1;
    for (const r of ['african', 'asian', 'caucasian']) {
        const x = c[r] / rs;
        w[`macro/${r}F`] = x * (1 - g);
        w[`macro/${r}M`] = x * g;
    }
    return w;
}
/** Full shape (all MakeHuman vertices incl. helpers), metres, before grounding. */
export function evaluateShape(pkg, c, out = new Float32Array(pkg.base.length)) {
    out.set(pkg.base);
    const add = (name, weight) => {
        const m = pkg.morphs.get(name);
        if (!m || Math.abs(weight) < 1e-4)
            return;
        const s = m.scale * weight;
        for (let i = 0; i < m.idx.length; i++) {
            const o = m.idx[i] * 3;
            out[o] += m.d[i * 3] * s;
            out[o + 1] += m.d[i * 3 + 1] * s;
            out[o + 2] += m.d[i * 3 + 2] * s;
        }
    };
    for (const [k, v] of Object.entries(macroWeights(c)))
        add(k, v);
    for (const s of DETAIL_SLIDERS) {
        const v = c.detail[s.id] ?? 0;
        if (v > 0)
            s.pos.forEach((t) => add(t, v));
        else if (v < 0)
            s.neg.forEach((t) => add(t, -v));
    }
    return out;
}
function morphDeltas(pkg, name) {
    const m = pkg.morphs.get(name);
    if (!m)
        return null;
    const d = new Float32Array(pkg.base.length);
    for (let i = 0; i < m.idx.length; i++) {
        const o = m.idx[i] * 3;
        d[o] = m.d[i * 3] * m.scale;
        d[o + 1] = m.d[i * 3 + 1] * m.scale;
        d[o + 2] = m.d[i * 3 + 2] * m.scale;
    }
    return d;
}
// ---------------------------------------------------------------- avatar
const tmpA = new Vector3(), tmpB = new Vector3(), tmpC = new Vector3();
const asU16 = (a) => (a.array instanceof Uint16Array ? a.array : Uint16Array.from(a.array));
/** Geometry with float position/normal storage (recomputed on the CPU) plus uv/skin from the GLB. */
function geometryFrom(prim, joints, weights) {
    const g = new BufferGeometry();
    const n = prim.attributes.POSITION.array.length / 3;
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('uv', new BufferAttribute(toFloat(prim.attributes.TEXCOORD_0), 2));
    g.setAttribute('skinIndex', new BufferAttribute(asU16(prim.attributes[joints]), 4));
    g.setAttribute('skinWeight', new BufferAttribute(toFloat(prim.attributes[weights]), 4));
    g.setIndex(new BufferAttribute(prim.index, 1));
    if (prim.attributes.COLOR_0)
        g.setAttribute('color', new BufferAttribute(toFloat(prim.attributes.COLOR_0), prim.attributes.COLOR_0.itemSize));
    return g;
}
/**
 * Vertices split only for texture seams share refs/weights/offsets. Pairs (dup, first) so
 * normals can be averaged across the seam after computeVertexNormals.
 */
function seamPairs(refs, refw, offs) {
    const first = new Map(), pairs = [];
    for (let i = 0; i < refs.length / 3; i++) {
        let k = '';
        for (let c = 0; c < 3; c++)
            k += `${refs[i * 3 + c]},${Math.round(refw[i * 3 + c] * 1e4)},${Math.round(offs[i * 3 + c] * 1e5)},`;
        const f = first.get(k);
        if (f === undefined)
            first.set(k, i);
        else
            pairs.push(i, f);
    }
    return Uint32Array.from(pairs);
}
/**
 * Hair cards: the texture's transparent texels are near-white, which shows as a light halo
 * around strands once alpha is blended. Darken texels by their coverage so tips fade naturally.
 */
function hairShading(m) {
    m.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n\tdiffuseColor.rgb *= mix(0.35, 1.0, smoothstep(0.05, 0.85, diffuseColor.a));');
    };
    m.customProgramCacheKey = () => 'humanforge-hair';
}
const LIGHT_FACE = /^(eyeBlink|eyeSquint|mouthSmile|mouthPress)/;
export class HumanAvatar {
    group = new Group();
    pkg;
    body;
    skeleton;
    mh;
    fullIndex;
    positions;
    proxies = new Map();
    config = { ...DEFAULT_HUMAN };
    exprNames;
    exprDeltas;
    skinMat;
    version = 0;
    /** Texture tier; set before the first setConfig (changing it later reloads textures). */
    textureSize = '2k';
    /** Anisotropic filtering for textures (1 = off). Lower is cheaper on phones. */
    anisotropy = 4;
    /** Load clothing normal maps. Turn off for lighter mobile materials. */
    normalMaps = true;
    /** opts.light: for a crowd. No teeth, tongue or eyelashes, and only the expressions a blink and a smile need. */
    constructor(pkg, opts = {}) {
        this.pkg = pkg; this.light = !!opts.light;
        const geo = geometryFrom(pkg.body, 'JOINTS_0', 'WEIGHTS_0');
        this.mh = asU16(pkg.body.attributes._MH);
        this.fullIndex = pkg.body.index.slice();
        const bones = pkg.manifest.bones.map((b) => Object.assign(new Bone(), { name: b.name }));
        pkg.manifest.bones.forEach((b, i) => { if (b.parent >= 0)
            bones[b.parent].add(bones[i]); });
        this.skeleton = new Skeleton(bones);
        this.skinMat = skinMaterial(pkg.skinMasks);
        this.body = new SkinnedMesh(geo, this.skinMat);
        this.body.name = 'body';
        this.body.frustumCulled = false;
        this.body.add(bones[0]);
        this.group.add(this.body);
        this.positions = new Float32Array(pkg.base.length);
        // expressions: GPU morph targets (body + face proxies)
        this.exprNames = Object.keys(pkg.manifest.expressions).filter((u) => pkg.morphs.has(`expr/${u}`) && (!this.light || LIGHT_FACE.test(pkg.manifest.expressions[u] ?? u)));
        this.exprDeltas = this.exprNames.map((u) => ((pkg.deltas ??= {})[u] ??= morphDeltas(pkg, `expr/${u}`)));
        this.attachMorphs(geo, (i, k) => this.mh[i] * 3 + k);
        this.body.updateMorphTargets();
        this.body.morphTargetDictionary = Object.fromEntries(this.exprNames.map((u, i) => [this.alias(u), i]));
    }
    get bones() { return this.skeleton.bones; }
    alias(unit) { return this.pkg.manifest.expressions[unit] ?? unit; }
    /** Expression morph attributes from full-shape deltas, either by direct lookup or via proxy refs. */
    attachMorphs(geo, lookup, refs) {
        const n = geo.getAttribute('position').count;
        geo.morphAttributes.position = this.exprDeltas.map((d) => {
            const arr = new Float32Array(n * 3);
            for (let i = 0; i < n; i++)
                for (let k = 0; k < 3; k++) {
                    arr[i * 3 + k] = refs
                        ? refs.w[i * 3] * d[refs.r[i * 3] * 3 + k] + refs.w[i * 3 + 1] * d[refs.r[i * 3 + 1] * 3 + k] + refs.w[i * 3 + 2] * d[refs.r[i * 3 + 2] * 3 + k]
                        : d[lookup(i, k)];
                }
            return new BufferAttribute(arr, 3);
        });
        geo.morphTargetsRelative = true;
    }
    /** Apply a full or partial config. Loads any new hair/clothes/textures, then reshapes. */
    async setConfig(patch) {
        const prev = this.config;
        const c = (this.config = { ...prev, ...patch, detail: { ...prev.detail, ...(patch.detail ?? {}) } });
        const v = ++this.version;
        const wanted = new Map(); // slot -> proxy id
        wanted.set('eyes', 'eyes-high-poly');
        if (c.eyebrows)
            wanted.set('eyebrows', `eyebrows-${c.eyebrows}`);
        if (c.eyelashes && !this.light)
            wanted.set('eyelashes', `eyelashes-${c.eyelashes}`);
        if (!this.light) { wanted.set('teeth', 'teeth-teeth_base'); wanted.set('tongue', 'tongue-tongue01'); }
        const meta = (id) => this.pkg.manifest.proxies.find((p) => p.kind === 'clothes' && p.id === id);
        if (c.hair && !c.clothes.some((id) => meta(id)?.hidesHair))
            wanted.set('hair', `hair-${c.hair}`);
        c.clothes.forEach((id) => wanted.set(`clothes:${id}`, `clothes-${id}`));
        const loads = [...wanted.entries()].map(async ([slot, id]) => {
            const cur = this.proxies.get(slot);
            if (cur && `${cur.meta.kind}-${cur.meta.id}` === id)
                return null;
            return [slot, await this.loadProxy(id)];
        });
        const sizes = this.pkg.manifest.textureSizes;
        const skin = this.texture(`skins/${c.skin}`, sizes.skin2k);
        const eyes = this.texture(`eyes/${c.eyes}`, sizes.eyes);
        const loaded = await Promise.all(loads);
        const [skinTex, eyeTex] = await Promise.all([skin, eyes]);
        if (v !== this.version)
            return; // a newer setConfig superseded this one
        for (const slot of [...this.proxies.keys()])
            if (!wanted.has(slot))
                this.removeProxy(slot);
        for (const entry of loaded) {
            if (!entry || !entry[1])
                continue;
            this.removeProxy(entry[0]);
            this.proxies.set(entry[0], entry[1]);
            this.group.add(entry[1].mesh);
            if (entry[1].soft)
                this.group.add(entry[1].soft);
        }
        // only touch the material when the texture really changed (slider edits keep the same one)
        if (this.skinMat.map !== skinTex) {
            if (!this.skinMat.map)
                this.skinMat.needsUpdate = true; // null -> texture changes the shader
            this.skinMat.map = skinTex;
        }
        this.skinMat.color.set(c.skinTint);
        for (const [slot, p] of this.proxies) {
            const m = p.mesh.material;
            if (slot === 'hair') {
                m.color.set(c.hairColor);
                p.soft?.material?.color.set(c.hairColor);
            }
            if (slot === 'eyebrows')
                m.color.set(c.eyebrowColor);
            if (slot === 'eyes' && m.map !== eyeTex) {
                if (!m.map)
                    m.needsUpdate = true;
                m.map = eyeTex;
            }
            if (p.meta.kind === 'clothes' && p.meta.tintable)
                m.color.set(c.garmentColors?.[clothingInfo(p.meta.id).slot] ?? p.meta.color ?? '#ffffff');
        }
        this.reshape();
    }
    getConfig() { return this.config; }
    /**
     * Re-apply textures after changing textureSize, anisotropy or normalMaps (meshes stay as they
     * are; already-loaded files come from the cache).
     */
    async reloadTextures() {
        const c = this.config, sizes = this.pkg.manifest.textureSizes;
        const v = this.version;
        const [skin, eyes] = await Promise.all([this.texture(`skins/${c.skin}`, sizes.skin2k), this.texture(`eyes/${c.eyes}`, sizes.eyes)]);
        const maps = await Promise.all([...this.proxies.values()].map(async (p) => [p,
            p.meta.texture ? await this.texture(keyOf(p.meta.texture), p.meta.textureSize) : null,
            p.meta.normalTexture && this.normalMaps ? await this.texture(keyOf(p.meta.normalTexture), 1024) : null]));
        if (v !== this.version)
            return; // a setConfig happened meanwhile and used the new settings
        this.skinMat.map = skin;
        for (const [p, map, normal] of maps) {
            for (const m of [p.mesh.material, p.soft?.material].filter(Boolean)) {
                const shaderChange = !!m.normalMap !== !!normal;
                if (p.meta.tileable)
                    for (const t of [map, normal])
                        if (t && t.wrapS !== RepeatWrapping) {
                            t.wrapS = t.wrapT = RepeatWrapping;
                            t.needsUpdate = true;
                        }
                if (p.meta.kind === 'eyes')
                    m.map = eyes;
                else if (map)
                    m.map = map;
                m.normalMap = normal;
                if (shaderChange)
                    m.needsUpdate = true;
            }
        }
    }
    /** Expression by ARKit-style name (e.g. 'jawOpen', 'mouthSmile') or MPFB unit name, weight 0..1. */
    setExpression(name, weight) {
        const unit = this.exprNames.findIndex((u) => u === name || this.alias(u) === name);
        if (unit < 0)
            return;
        for (const m of [this.body, ...[...this.proxies.values()].map((p) => p.mesh)]) {
            if (m.morphTargetInfluences && unit < m.morphTargetInfluences.length)
                m.morphTargetInfluences[unit] = weight;
        }
    }
    get expressionNames() { return this.exprNames.map((u) => this.alias(u)); }
    /**
     * Show a mood ('joy', 'smiling', 'sad', 'angry', ...): resets every expression, then applies the mood's
     * blendshape preset scaled by `intensity` (0..1). `overrides` are extra ARKit weights that win per name.
     */
    setMood(mood, intensity = 1, overrides) {
        const w = moodBlendshapes(mood, intensity, overrides);
        for (const name of this.expressionNames)
            this.setExpression(name, w[name] ?? 0);
    }
    texture(key, nativeSize) {
        return this.pkg.getTexture(key, this.textureSize, nativeSize).then((tex) => {
            if (tex.anisotropy !== this.anisotropy) {
                tex.anisotropy = this.anisotropy;
                tex.needsUpdate = true;
            }
            return tex;
        });
    }
    async loadProxy(fullId) {
        const meta = this.pkg.manifest.proxies.find((p) => `${p.kind}-${p.id}` === fullId);
        if (!meta)
            return null;
        let p = this.pkg.proxyCache.get(fullId);
        if (!p) {
            p = this.pkg.fetchBinary(`${this.pkg.baseUrl}/${meta.file}`).then(readGlb);
            this.pkg.proxyCache.set(fullId, p);
        }
        const [prim, map, normalMap, region] = await Promise.all([
            p,
            meta.texture ? this.texture(keyOf(meta.texture), meta.textureSize) : null,
            meta.normalTexture && this.normalMaps ? this.texture(keyOf(meta.normalTexture), 1024) : null,
            meta.regionMask ? this.texture(keyOf(meta.regionMask), 512) : null,
        ]);
        const geo = geometryFrom(prim, '_JOINTS', '_WEIGHTS');
        const refs = asU16(prim.attributes._REFS), refw = toFloat(prim.attributes._REFW), offs = toFloat(prim.attributes._OFFS);
        const mat = meta.kind === 'hair' ? hairMaterial(map, normalMap, false) : clothMaterial({
            map, normalMap, metalness: 0,
            roughness: meta.roughness ?? (meta.kind === 'eyes' ? 0.12 : meta.id.startsWith('shoes') ? 0.55 : 0.88),
            side: meta.kind === 'clothes' || meta.doubleSided ? DoubleSide : FrontSide,
            vertexColors: !!geo.getAttribute('color'),
        }, region, meta.regionLum);
        if (meta.kind === 'clothes') { mat.polygonOffset = true; mat.polygonOffsetUnits = -250; }   // cloth wins over the skin right under it when a joint bends
        if (meta.kind === 'eyes') mat.envMapIntensity = 0.45;
        if (normalMap && meta.kind === 'clothes') mat.normalScale.set(1.5, 1.5);
        if (meta.tileable)
            for (const t of [map, normalMap])
                if (t && t.wrapS !== RepeatWrapping) {
                    t.wrapS = t.wrapT = RepeatWrapping;
                    t.needsUpdate = true;
                }
        let soft;
        if (meta.kind === 'hair') {
            // Two passes: a solid core (alpha-tested, writes depth, so strands sort correctly) and a
            // blended pass for the soft strand tips the cutout would otherwise chop off.
            const tips = hairMaterial(map, normalMap, true);
            soft = new SkinnedMesh(geo, tips);
            soft.name = `${fullId}-tips`;
            soft.userData.softPass = true;
            soft.frustumCulled = false;
            soft.renderOrder = 3;
        }
        else if (meta.transparent) {
            mat.transparent = true;
            mat.depthWrite = false;
        }
        const mesh = new SkinnedMesh(geo, mat);
        mesh.name = fullId;
        mesh.frustumCulled = false;
        mesh.renderOrder = meta.transparent ? 2 + meta.zDepth / 100 : 0;
        if (['eyebrows', 'eyelashes', 'teeth', 'tongue'].includes(meta.kind)) {
            this.attachMorphs(geo, () => 0, { r: refs, w: refw });
            mesh.updateMorphTargets();
            mesh.morphTargetDictionary = this.body.morphTargetDictionary;
            mesh.morphTargetInfluences = [...(this.body.morphTargetInfluences ?? [])];
        }
        const seams = meta.kind === 'clothes' ? seamPairs(refs, refw, offs) : undefined;
        return { meta, mesh, soft, refs, refw, offs, seams: seams?.length ? seams : undefined };
    }
    removeProxy(slot) {
        const p = this.proxies.get(slot);
        if (!p)
            return;
        this.group.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
        if (p.soft) {
            this.group.remove(p.soft);
            p.soft.material.dispose();
        }
        this.proxies.delete(slot);
    }
    /** Which way the hairs run at each vertex (up the texture), and one normal for all the vertices that share a place, so that highlights flow over the seams. */
    combStrands(p, g) {
        const P = g.getAttribute('position').array, N = g.getAttribute('normal').array, uv = g.getAttribute('uv').array, I = g.index.array, n = P.length / 3;
        if (!p.weld) {
            const m = new Map(); p.weld = new Uint32Array(n);
            for (let i = 0; i < n; i++) { const k = `${Math.round(P[i * 3] * 4e3)},${Math.round(P[i * 3 + 1] * 4e3)},${Math.round(P[i * 3 + 2] * 4e3)}`; if (!m.has(k)) m.set(k, i); p.weld[i] = m.get(k); }
            g.setAttribute('strand', new BufferAttribute(new Float32Array(n * 3), 3));
        }
        const S = g.getAttribute('strand').array, w = p.weld, sum = new Float32Array(n * 3); S.fill(0);
        for (let i = 0; i < I.length; i += 3) {
            const a = I[i], b = I[i + 1], c = I[i + 2], u1 = uv[b * 2] - uv[a * 2], v1 = uv[b * 2 + 1] - uv[a * 2 + 1], u2 = uv[c * 2] - uv[a * 2], v2 = uv[c * 2 + 1] - uv[a * 2 + 1], d = u1 * v2 - u2 * v1;
            if (Math.abs(d) < 1e-12) continue; const t = []; let l = 0, area = 0;
            for (let k = 0; k < 3; k++) { const e1 = P[b * 3 + k] - P[a * 3 + k], e2 = P[c * 3 + k] - P[a * 3 + k]; t[k] = (e2 * u1 - e1 * u2) / d; l += t[k] * t[k]; area += Math.abs(e1) + Math.abs(e2); }
            l = area / (Math.sqrt(l) || 1); for (const q of [a, b, c]) for (let k = 0; k < 3; k++) S[w[q] * 3 + k] += t[k] * l;
        }
        for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const j = w[i] * 3; sum[j + k] += N[i * 3 + k] * (N[i * 3] * N[j] + N[i * 3 + 1] * N[j + 1] + N[i * 3 + 2] * N[j + 2] < 0 ? -1 : 1); }
        for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { S[i * 3 + k] = S[w[i] * 3 + k]; N[i * 3 + k] = sum[w[i] * 3 + k]; }
        for (let i = 0; i < n; i++) for (const A of [S, N]) { const l = Math.hypot(A[i * 3], A[i * 3 + 1], A[i * 3 + 2]) || 1; A[i * 3] /= l; A[i * 3 + 1] /= l; A[i * 3 + 2] /= l; }
        g.getAttribute('strand').needsUpdate = true;
    }
    /** Hair cards are flat; lean their normals out from the middle of the head so that they shade as one round mass. */
    roundNormals(P, N) {
        const h = this.joint('Head'), c = [h.x, h.y + 0.09, h.z + 0.02];
        for (let i = 0; i < P.length; i += 3) {
            const y = Math.max(-0.02, P[i + 1] - c[1]), x = P[i] - c[0], z = P[i + 2] - c[2], l = Math.hypot(x, y, z) || 1;
            const s = N[i] * x + N[i + 1] * y + N[i + 2] * z < 0 ? -0.35 : 0.35, nx = N[i] * s + x / l * 0.65, ny = N[i + 1] * s + y / l * 0.65, nz = N[i + 2] * s + z / l * 0.65, k = Math.hypot(nx, ny, nz) || 1;
            N[i] = nx / k; N[i + 1] = ny / k; N[i + 2] = nz / k;
        }
    }
    /** Where a joint is with the body at rest, from the current shape. */
    joint(name) {
        const b = this.pkg.manifest.bones.find((q) => q.name === `mixamorig:${name}`), P = this.positions, v = new Vector3();
        for (const i of b.head) { v.x += P[i * 3]; v.y += P[i * 3 + 1]; v.z += P[i * 3 + 2]; }
        return v.divideScalar(b.head.length);
    }
    /** CPU reshape: body, proxies, skeleton, faces hidden under clothes. */
    reshape() {
        const P = evaluateShape(this.pkg, this.config, this.positions);
        const man = this.pkg.manifest;
        let gy = 0;
        for (const i of man.groundVerts)
            gy += P[i * 3 + 1];
        gy /= man.groundVerts.length;
        for (let i = 1; i < P.length; i += 3)
            P[i] -= gy;
        // body positions + seam-aware normals (accumulated per MakeHuman vertex)
        const geo = this.body.geometry;
        const pos = geo.getAttribute('position');
        const mh = this.mh;
        for (let i = 0; i < mh.length; i++)
            pos.setXYZ(i, P[mh[i] * 3], P[mh[i] * 3 + 1], P[mh[i] * 3 + 2]);
        pos.needsUpdate = true;
        const hidden = new Uint8Array(man.vertexCount);
        for (const p of this.proxies.values())
            p.meta.deleteVerts?.forEach(([a, b]) => hidden.fill(1, a, b + 1));
        const full = this.fullIndex;
        const kept = [];
        const nAcc = new Float32Array(P.length);
        for (let i = 0; i < full.length; i += 3) {
            const a = mh[full[i]], b = mh[full[i + 1]], c = mh[full[i + 2]];
            if (this.light ? !(hidden[a] && hidden[b] && hidden[c]) : !(hidden[a] || hidden[b] || hidden[c]))   // larger triangles, so only those wholly under cloth go
                kept.push(full[i], full[i + 1], full[i + 2]);
            tmpA.fromArray(P, a * 3);
            tmpB.fromArray(P, b * 3).sub(tmpA);
            tmpC.fromArray(P, c * 3).sub(tmpA);
            tmpB.cross(tmpC);
            for (const v of [a, b, c]) {
                nAcc[v * 3] += tmpB.x;
                nAcc[v * 3 + 1] += tmpB.y;
                nAcc[v * 3 + 2] += tmpB.z;
            }
        }
        geo.setIndex(kept);
        const nor = geo.getAttribute('normal');
        for (let i = 0; i < mh.length; i++) {
            tmpA.fromArray(nAcc, mh[i] * 3).normalize();
            nor.setXYZ(i, tmpA.x, tmpA.y, tmpA.z);
        }
        nor.needsUpdate = true;
        geo.computeBoundingSphere();
        // proxies: barycentric refs + offsets scaled by the body's local proportions (shoes first: high tops shape the trousers over them)
        for (const p of [...this.proxies.values()].sort((a, b) => b.meta.id.startsWith('shoes') - a.meta.id.startsWith('shoes'))) {
            const s = p.meta.scale.map(([a, b, d], k) => Math.abs(P[a * 3 + k] - P[b * 3 + k]) / d);
            const g = p.mesh.geometry;
            const pp = g.getAttribute('position');
            const r = p.refs, w = p.refw, o = p.offs;
            for (let i = 0; i < pp.count; i++) {
                const a = r[i * 3] * 3, b = r[i * 3 + 1] * 3, c = r[i * 3 + 2] * 3;
                const wa = w[i * 3], wb = w[i * 3 + 1], wc = w[i * 3 + 2];
                pp.setXYZ(i, wa * P[a] + wb * P[b] + wc * P[c] + o[i * 3] * s[0], wa * P[a + 1] + wb * P[b + 1] + wc * P[c + 1] + o[i * 3 + 1] * s[1], wa * P[a + 2] + wb * P[b + 2] + wc * P[c + 2] + o[i * 3 + 2] * s[2]);
            }
            pp.needsUpdate = true;
            if (p.meta.kind === 'hair') this.hang?.(p, pp.array);
            if (p.meta.id.startsWith('shoes')) this.tuck?.(p, pp.array); else if (p.meta.kind === 'clothes') this.cuffs?.(p, pp.array);
            g.computeVertexNormals();
            if (p.meta.kind === 'hair') { this.combStrands(p, g); this.roundNormals(pp.array, g.getAttribute('normal').array); }
            if (p.seams) {
                const nn = g.getAttribute('normal'), q = p.seams;
                for (let i = 0; i < q.length; i += 2) {
                    tmpA.fromBufferAttribute(nn, q[i]);
                    tmpB.fromBufferAttribute(nn, q[i + 1]).add(tmpA);
                    nn.setXYZ(q[i + 1], tmpB.x, tmpB.y, tmpB.z);
                }
                for (let i = q.length - 2; i >= 0; i -= 2) {
                    tmpA.fromBufferAttribute(nn, q[i + 1]).normalize();
                    nn.setXYZ(q[i + 1], tmpA.x, tmpA.y, tmpA.z);
                    nn.setXYZ(q[i], tmpA.x, tmpA.y, tmpA.z);
                }
            }
            g.computeBoundingSphere();
        }
        // skeleton: heads/tails follow the reshaped joint helpers; +Y points down the bone
        const mean = (idx, out) => {
            out.set(0, 0, 0);
            for (const i of idx) {
                out.x += P[i * 3];
                out.y += P[i * 3 + 1];
                out.z += P[i * 3 + 2];
            }
            return out.divideScalar(idx.length);
        };
        const world = man.bones.map((b) => {
            const h = mean(b.head, new Vector3()), t = mean(b.tail, new Vector3());
            const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), t.sub(h).normalize());
            return new Matrix4().compose(h, q, new Vector3(1, 1, 1));
        });
        this.restWorld = world;
        const bones = this.skeleton.bones;
        man.bones.forEach((b, i) => {
            const local = b.parent < 0 ? world[i].clone() : world[b.parent].clone().invert().multiply(world[i]);
            local.decompose(bones[i].position, bones[i].quaternion, bones[i].scale);
        });
        this.group.updateMatrixWorld(true);
        this.body.bind(this.skeleton); // recomputes bone inverses for the new rest pose
        for (const p of this.proxies.values()) {
            p.mesh.bind(this.skeleton, this.body.bindMatrix);
            p.soft?.bind(this.skeleton, this.body.bindMatrix);
        }
        this.onReshape?.();
    }
    /** Head height and total height (world space at rest), for camera framing. */
    metrics() {
        const head = this.skeleton.bones.find((b) => /Head$/.test(b.name));
        const hp = head ? head.getWorldPosition(new Vector3()) : new Vector3(0, 1.5, 0);
        this.body.geometry.computeBoundingBox();
        const box = this.body.geometry.boundingBox;
        return { headY: hp.y + 0.1, height: box.max.y };
    }
    dispose() {
        for (const k of [...this.proxies.keys()])
            this.removeProxy(k);
        this.body.geometry.dispose();
        this.skinMat.dispose();
    }
}
