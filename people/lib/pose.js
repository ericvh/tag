// Puts the skeleton in a pose and keeps it alive: standing, walking, running, sitting and steering, with breathing and blinking.
// Turns are given as in a photograph of the figure at rest (x to its left, y up, z forward), whatever way each bone's own axes point.
import { Matrix4, Quaternion, Vector3 } from 'three';

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1), Q = () => new Quaternion(), V = (x, y, z) => new Vector3(x, y, z);
const turn = (axis, a) => Q().setFromAxisAngle(axis, a);
/** The wheel in the steering pose: its radius, m. Poser.wheel says where its hub is. */
export const WHEEL = { r: 0.30 };
export const POSES = ['stand', 'walk', 'run', 'crouch', 'sneak', 'prone', 'crawl', 'sit', 'helm'];

const trunkOf = (q) => 2 * Math.atan2(q.x, q.w);
const LOW = { crouch: 1, sneak: 1, prone: 1, crawl: 1 };

export class Poser {
  constructor(avatar) { this.a = avatar; this.i = {}; avatar.bones.forEach((b, k) => { this.i[b.name.replace(/^mixamorig:?/, '')] = k; }); this.next = 2; this.shut = 0; this.rest(); }

  /** Remember the body at rest. Call after every change of shape. */
  rest() {
    const a = this.a; this.local = a.bones.map((b) => ({ q: b.quaternion.clone(), p: b.position.clone() }));
    this.world = a.restWorld.map((m) => ({ q: Q().setFromRotationMatrix(m), p: V().setFromMatrixPosition(m) }));
    this.parent = a.bones.map((b) => a.bones.indexOf(b.parent));
    const P = a.positions; let hip = 0.1, belly = 0.1; const hy = this.at('Hips').y, hand = this.at('LeftArm').y - this.len('LeftArm', 'LeftForeArm') - this.len('LeftForeArm', 'LeftHand');
    for (let i = 0; i < 13380; i++) { const y = P[i * 3 + 1], x = P[i * 3]; if (Math.abs(y - hand) < 0.09 && Math.abs(x) < 0.32) hip = Math.max(hip, x); if (Math.abs(y - hy) < 0.12 && Math.abs(x) < 0.15) belly = Math.max(belly, P[i * 3 + 2]); }
    this.wheel = { y: hy + 0.09, z: Math.max(belly + 0.17, 0.30) };
    this.hip = hip; this.belly = belly; this.toe = Math.min(this.at('LeftToeBase').y, this.at('RightToeBase').y); this.heel = this.at('LeftFoot').y;
  }
  at(n) { return this.world[this.i[n]].p; }
  len(a, b) { return this.at(a).distanceTo(this.at(b)); }
  dir(a, b) { return this.at(b).clone().sub(this.at(a)).normalize(); }

  /** t: seconds; pose: one of POSES; o: { look: how far the head turns, breath, still, phase: where in the stride, radians, instead of by the clock, high: creep nearly upright }. Returns blink, 0 to 1. */
  update(t, pose = 'stand', o = {}) {
    if (LOW[pose]) return this.low(t, pose, o);
    const D = {}, abs = {}, a = this.a, set = (n, q) => { D[n] = D[n] ? D[n].premultiply(q) : q; }, live = o.still ? 0 : 1;
    const walk = pose === 'walk', run = pose === 'run', sit = pose === 'sit', helm = pose === 'helm', breath = Math.sin(t * 1.5) * live;
    set('Spine2', turn(X, -0.012 * breath)); set('Neck', turn(X, 0.012 * breath));
    let lift = 0, sway = Math.sin(t * 0.55) * live; const stride = run ? 2.75 : 1.85, p = o.phase ?? t * Math.PI * stride;

    // legs
    for (const [s, k] of [['Left', 1], ['Right', -1]]) {
      const ph = p + (k > 0 ? 0 : Math.PI), up = this.dir(`${s}UpLeg`, `${s}Leg`), low = this.dir(`${s}Leg`, `${s}Foot`), tuck = turn(Z, -k * Math.atan2(k * up.x, -up.y) * 0.72);
      let hip = 0, knee = 0.03, foot = 0;
      if (walk) { hip = -0.40 * Math.sin(ph) - 0.06; knee = 0.10 + 1.0 * Math.max(0, Math.cos(ph)) ** 1.6; foot = -0.08 + 0.28 * Math.max(0, -Math.sin(ph - 0.35)) ** 2 - 0.16 * Math.max(0, Math.sin(ph)); }
      if (run) { hip = -0.72 * Math.sin(ph) - 0.22; knee = 0.38 + 1.45 * Math.max(0, Math.cos(ph + 0.2)) ** 1.4; foot = 0.02 + 0.5 * Math.max(0, -Math.sin(ph - 0.3)) ** 2; }
      if (sit) { hip = -1.46; knee = 1.42; foot = 0; }
      if (helm) { hip = k > 0 ? -0.10 : 0.07; knee = k > 0 ? 0.14 : 0.05; }
      if (pose === 'stand') { hip = k > 0 ? -0.05 : 0; knee = k > 0 ? 0.10 : 0.02; }
      abs[`${s}UpLeg`] = turn(Y, k * (sit ? 0.16 : 0.10)).multiply(turn(X, hip)).multiply(tuck);
      abs[`${s}Leg`] = turn(Y, k * (sit ? 0.05 : 0.10)).multiply(turn(X, hip + knee)).multiply(turn(Z, -k * Math.atan2(k * low.x, -low.y) * 0.72));
      abs[`${s}Foot`] = turn(Y, k * 0.10).multiply(turn(X, foot + (walk || run ? (hip + knee) * 0.55 : 0)));
    }
    // hips and spine
    if (walk || run) {
      const w = run ? 1.5 : 1; set('Hips', turn(Y, 0.09 * w * Math.sin(p))); set('Hips', turn(Z, 0.028 * w * Math.cos(p))); set('Hips', turn(X, run ? 0.10 : 0.02));
      set('Spine1', turn(Y, -0.17 * w * Math.sin(p))); set('Spine', turn(Z, -0.024 * w * Math.cos(p))); set('Head', turn(Y, 0.07 * w * Math.sin(p))); if (run) { set('Spine', turn(X, 0.08)); set('Neck', turn(X, -0.12)); lift = 0.05 * Math.abs(Math.sin(p + 0.6)); }
    } else if (sit) { set('Hips', turn(X, -0.10)); set('Spine1', turn(X, 0.10)); set('Spine2', turn(X, 0.04)); set('Neck', turn(X, -0.03)); }
    else { set('Hips', turn(Z, 0.018 + 0.012 * sway)); set('Spine', turn(Z, -0.020 - 0.014 * sway)); set('Spine1', turn(Y, 0.02 * sway)); if (helm) { set('Spine', turn(X, 0.03)); } }
    if (o.look) set('Head', turn(Y, o.look)); set('Head', turn(Y, 0.05 * Math.sin(t * 0.37) * live)); set('Head', turn(X, 0.02 * Math.sin(t * 0.29 + 1) * live));

    // arms: hung clear of the hips, swung, laid on the thighs, or reaching for the wheel
    for (const [s, k] of [['Left', 1], ['Right', -1]]) {
      const S = this.at(`${s}Arm`), L1 = this.len(`${s}Arm`, `${s}ForeArm`), L2 = this.len(`${s}ForeArm`, `${s}Hand`), r1 = this.dir(`${s}Arm`, `${s}ForeArm`), r2 = this.dir(`${s}ForeArm`, `${s}Hand`);
      let d1, d2, grip = 0.32; const sw = Math.sin(p + (k > 0 ? Math.PI : 0));
      if (sit || helm) {
        const T = sit ? V(k * (Math.abs(this.at(`${s}UpLeg`).x) + 0.045), this.at(`${s}UpLeg`).y + 0.105, this.at(`${s}UpLeg`).z + 0.31) : V(k * WHEEL.r * 0.94, this.wheel.y + WHEEL.r * 0.3, this.wheel.z - 0.05);
        const pole = V(k * 0.55, -0.6, -0.6), to = T.sub(S), L = Math.min(to.length(), (L1 + L2) * 0.985); to.normalize();
        const c = (L1 * L1 + L * L - L2 * L2) / (2 * L1 * L), side = pole.addScaledVector(to, -pole.dot(to)).normalize(), e = to.clone().multiplyScalar(c * L1).addScaledVector(side, Math.sqrt(Math.max(0, 1 - c * c)) * L1);
        d1 = e.clone().normalize(); d2 = to.multiplyScalar(L).sub(e).normalize(); grip = helm ? 1.15 : 0.18;
      } else {
        const out = Math.max(0.10, (this.hip + 0.075 - Math.abs(S.x)) / (L1 + L2) + 0.03);
        d1 = V(k * (out + 0.05), -1, run ? -0.05 : 0.0).normalize().applyQuaternion(turn(X, run ? -0.75 * sw + 0.15 : walk ? -0.36 * sw + 0.03 : 0.04));
        d2 = V(k * out * 0.55, -1, 0).normalize().applyQuaternion(turn(X, run ? -0.75 * sw - 1.45 : walk ? -0.40 * sw - 0.26 - 0.12 * Math.max(0, sw) : -0.20 - 0.01 * breath)); grip = run ? 1.0 : 0.36;
      }
      abs[`${s}Arm`] = Q().setFromUnitVectors(r1, d1); abs[`${s}ForeArm`] = Q().setFromUnitVectors(r2, d2);
      if (sit) abs[`${s}ForeArm`].premultiply(turn(d2, -k * 0.35)); if (helm) abs[`${s}ForeArm`].premultiply(turn(d2, k * 0.75));
      D[`${s}Shoulder`] = turn(Z, -k * (sit || helm ? 0.02 : 0.10));
      const across = this.at(`${s}HandPinky1`).clone().sub(this.at(`${s}HandIndex1`)).normalize().multiplyScalar(k);
      ['Index', 'Middle', 'Ring', 'Pinky'].forEach((f, j) => { for (const q of [1, 2, 3]) D[`${s}Hand${f}${q}`] = turn(across, (grip * (0.72 + j * 0.14)) * (q === 1 ? 0.75 : 1)); });
      D[`${s}HandThumb2`] = turn(across, grip * 0.25); D[`${s}HandThumb3`] = turn(across, grip * 0.35);
      if (sit) D[`${s}Hand`] = turn(across, -0.12);
    }

    this.apply(D, abs, lift); return this.blink(t, o);
  }

  /** Down low: a crouch, creeping along in one, flat on the belly, and crawling. Hands and feet are put where they belong and the limbs bent to reach. */
  low(t, pose, o) {
    const live = o.still ? 0 : 1, breath = Math.sin(t * 1.5) * live, abs = {}, D = {}, flat = pose === 'prone' || pose === 'crawl', move = pose === 'sneak' || pose === 'crawl';
    const p = o.phase ?? t * Math.PI * (pose === 'crawl' ? 1.25 : 1.5), limb = (n, m, d) => { abs[n] = Q().setFromUnitVectors(this.dir(n, m), d.normalize()); };
    // two bones from a to a target, bending toward the pole
    const reach = (from, to, l1, l2, pole) => {
      const d = to.clone().sub(from), L = Math.min(d.length(), (l1 + l2) * 0.985); d.normalize(); const c = (l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), side = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
      const e = d.clone().multiplyScalar(c * l1).addScaledVector(side, Math.sqrt(Math.max(0, 1 - c * c)) * l1); return [e.clone(), d.multiplyScalar(L).sub(e)];
    };
    const H = this.at('Hips'), leg = this.len('LeftUpLeg', 'LeftLeg') + this.len('LeftLeg', 'LeftFoot'), bones = this.a.bones; let hipY, hipZ = 0;
    // the trunk
    const trunk = flat ? turn(X, Math.PI / 2 - 0.10) : turn(X, pose === 'sneak' ? 0.42 : 0.30), roll = move ? Math.sin(p) : 0;
    if (flat) {
      hipY = 0.105 + this.belly * 0.35;
      abs.Hips = turn(Y, roll * 0.10).multiply(turn(Z, roll * 0.06)).multiply(turn(X, Math.PI / 2 - 0.02));
      abs.Spine = turn(Y, roll * 0.03).multiply(turn(X, Math.PI / 2 - 0.10)); abs.Spine1 = turn(Y, -roll * 0.05).multiply(turn(X, Math.PI / 2 - 0.26)); abs.Spine2 = turn(Y, -roll * 0.10).multiply(turn(X, Math.PI / 2 - 0.40 + 0.01 * breath));
      abs.Neck = turn(X, Math.PI / 2 - 0.85); abs.Head = turn(Y, 0.08 * Math.sin(t * 0.4) * live).multiply(turn(X, 0.16));
    } else {
      hipY = leg * (pose === 'sneak' ? (o.high ? 0.84 : 0.60) : 0.46) + 0.05 + (move ? 0.012 * Math.cos(p * 2) : 0.004 * breath); hipZ = pose === 'sneak' ? -0.08 : -0.10;
      abs.Hips = turn(Y, roll * 0.10).multiply(trunk); abs.Spine = turn(X, trunkOf(trunk) + 0.10); abs.Spine1 = turn(Y, -roll * 0.08).multiply(turn(X, trunkOf(trunk) + 0.20)); abs.Spine2 = turn(Y, -roll * 0.12).multiply(turn(X, trunkOf(trunk) + 0.26 + 0.01 * breath));
      abs.Neck = turn(X, 0.25); abs.Head = turn(Y, (o.look || 0) + 0.12 * Math.sin(t * 0.45) * live).multiply(turn(X, 0.05));
    }
    // where a joint of the trunk ends up, the hips being at (0, hipY, hipZ)
    const spot = (n) => { let k = this.i[n]; const chain = []; while (k >= 0) { chain.unshift(k); k = this.parent[k]; } const v = V(0, hipY, hipZ); let q = Q(); chain.forEach((c, j) => { if (j) v.add(this.world[c].p.clone().sub(this.world[chain[j - 1]].p).applyQuaternion(q)); const m = bones[c].name.replace(/^mixamorig:?/, ''); if (abs[m]) q = abs[m]; }); return v; };
    for (const [s, k] of [['Left', 1], ['Right', -1]]) {
      const hip = spot(`${s}UpLeg`), l1 = this.len(`${s}UpLeg`, `${s}Leg`), l2 = this.len(`${s}Leg`, `${s}Foot`), ph = p + (k > 0 ? 0 : Math.PI), ankle = this.heel;
      let foot, pitch, pole;
      if (pose === 'crouch') { foot = V(k * 0.15, ankle + (k > 0 ? 0 : 0.055), k > 0 ? 0.10 : -0.16); pitch = k > 0 ? 0 : 0.62; pole = V(k * 0.35, 0.35, 1); }
      else if (pose === 'sneak') { const f = Math.cos(ph), up = Math.max(0, -Math.sin(ph)); foot = V(k * 0.10, ankle + up * 0.085 + Math.max(0, -f - 0.35) * 0.09, 0.02 + f * 0.25); pitch = Math.max(0, -f - 0.2) * 0.75 - up * Math.max(0, f) * 0.3; pole = V(k * 0.22, 0.2, 1); }
      else if (pose === 'prone') { foot = V(k * (0.13 + (k > 0 ? 0.04 : 0)), 0.075, hip.z - (l1 + l2) * (k > 0 ? 0.955 : 0.98)); pitch = Math.PI / 2 + 0.55; pole = V(k, 0, 0); }
      else { const f = Math.max(0, Math.sin(ph)) ** 0.8; foot = V(k * (0.15 + 0.16 * f), 0.08, hip.z - (l1 + l2) * (0.97 - 0.40 * f)); pitch = Math.PI / 2 + 0.5 - 0.3 * f; pole = V(k, 0.02, 0.1); }
      const [d1, d2] = reach(hip, foot, l1, l2, pole);
      if (flat) { const lay = (d, n, m) => { const base = turn(X, Math.PI / 2), v = this.dir(n, m).applyQuaternion(base); return Q().setFromUnitVectors(v, d.clone().normalize()).multiply(base); }; abs[`${s}UpLeg`] = lay(d1, `${s}UpLeg`, `${s}Leg`); abs[`${s}Leg`] = lay(d2, `${s}Leg`, `${s}Foot`); }
      else { limb(`${s}UpLeg`, `${s}Leg`, d1); limb(`${s}Leg`, `${s}Foot`, d2); }
      abs[`${s}Foot`] = turn(Y, k * (flat ? 0.25 : 0.14)).multiply(turn(X, pitch)); if (pitch > 0.3 && !flat) abs[`${s}ToeBase`] = turn(Y, k * 0.14);
    }
    for (const [s, k] of [['Left', 1], ['Right', -1]]) {
      const S = spot(`${s}Arm`), l1 = this.len(`${s}Arm`, `${s}ForeArm`), l2 = this.len(`${s}ForeArm`, `${s}Hand`), ph = p + (k > 0 ? Math.PI : 0); let hand, pole, grip = 0.35, face = 0;
      if (pose === 'crouch') { const knee = V(k * 0.20, 0, 0); hand = k > 0 ? V(knee.x, hipY + 0.10, 0.36) : V(k * 0.13, hipY + 0.04, 0.32); pole = V(k * 0.8, -0.5, -0.5); }
      else if (pose === 'sneak') { hand = V(k * 0.24, S.y - 0.24 + 0.03 * Math.sin(ph), S.z + 0.27 + 0.09 * Math.cos(ph)); pole = V(k * 0.7, -0.8, -0.4); grip = 0.45; }
      else { const f = pose === 'crawl' ? Math.cos(ph) : k * 0.15, up = pose === 'crawl' ? Math.max(0, -Math.sin(ph)) : 0; hand = V(k * (0.17 + 0.05 * up), 0.056 + 0.05 * up, S.z + 0.27 + 0.13 * f); pole = V(k * 0.85, -0.55, -0.25); grip = 0.04; face = 1; }
      const [d1, d2] = reach(S, hand, l1, l2, pole); limb(`${s}Arm`, `${s}ForeArm`, d1.clone()); limb(`${s}ForeArm`, `${s}Hand`, d2.clone());
      const across = this.at(`${s}HandPinky1`).clone().sub(this.at(`${s}HandIndex1`)).normalize().multiplyScalar(k);
      if (face) {                                                      // palms on the ground, fingers forward
        const fing = this.dir(`${s}Hand`, `${s}HandMiddle1`), side = across.clone().multiplyScalar(k), palm = new Matrix4().makeBasis(side, fing, side.clone().cross(fing)), want = V(k * -0.18, 0.07, 1).normalize(), out = V(k, 0, 0).addScaledVector(want, -want.x * k).normalize();
        abs[`${s}Hand`] = Q().setFromRotationMatrix(new Matrix4().makeBasis(out, want, out.clone().cross(want))).multiply(Q().setFromRotationMatrix(palm).invert());
      }
      D[`${s}Shoulder`] = turn(Z, -k * 0.04);
      ['Index', 'Middle', 'Ring', 'Pinky'].forEach((f, j) => { for (const q of [1, 2, 3]) D[`${s}Hand${f}${q}`] = turn(across, grip * (0.72 + j * 0.14) * (q === 1 ? 0.75 : 1)); });
    }
    this.apply(D, abs, null);
    bones[0].position.set(this.local[0].p.x, hipY, this.local[0].p.z + hipZ); this.drop = hipY - H.y; this.lie = flat ? 1 : 0;
    return this.blink(t, o);
  }

  /** Hand the turns to the bones, parents first, and stand the figure on the ground. D: turns on top of the parent's; abs: turns in the figure's own space. */
  apply(D, abs, lift = 0) {
    const a = this.a; if (this.over) Object.assign(abs, this.over);   // turns somebody else has decided, such as an arm holding something
   
    const total = []; const bones = a.bones, name = Object.fromEntries(Object.entries(this.i).map(([n, k]) => [k, n]));
    const order = this.order ??= (() => { const out = []; const go = (k) => { out.push(k); this.parent.forEach((q, j) => { if (q === k) go(j); }); }; go(0); return out; })();
    for (const k of order) {
      const up = this.parent[k] < 0 ? Q() : total[this.parent[k]], n = name[k];
      const d = abs[n] ? up.clone().invert().multiply(abs[n]) : D[n] || Q(); total[k] = up.clone().multiply(d);
      const w = this.world[k].q; bones[k].quaternion.copy(this.local[k].q).multiply(w.clone().invert().multiply(d).multiply(w)); bones[k].position.copy(this.local[k].p);
    }
    this.total = total;
    // feet on the ground: how far has the lower foot moved from where it rests?
    if (lift === null) return;
    const spot = (n) => { let k = this.i[n]; const v = V(0, 0, 0); const chain = []; while (k >= 0) { chain.unshift(k); k = this.parent[k]; } chain.forEach((c, j) => { const from = j ? this.world[chain[j - 1]].p : V(0, 0, 0); v.add(this.world[c].p.clone().sub(from).applyQuaternion(j ? total[chain[j - 1]] : Q())); }); return v; };
    const low = Math.min(...['Left', 'Right'].map((s) => { const f = spot(`${s}Foot`).y - this.heel, e = spot(`${s}ToeBase`).y - this.toe; return Math.min(f, e); }));
    bones[0].position.y += (bones[0].parent?.scale.y || 1) * (lift - low);
    this.drop = lift - low;
  }
  blink(t, o) {
    if (o.still) return 0;
    if (t > this.next) { this.shut = t; this.next = t + 2.2 + Math.random() * 3.6; }
    const b = (t - this.shut) / 0.17; return b > 0 && b < 1 ? Math.sin(b * Math.PI) : 0;
  }
}
