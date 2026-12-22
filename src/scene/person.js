// The person who lives here: a jointed figure posed by code, so there are no animation files to load.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const SKIN = '#c98d63', HAIR = '#241a1a', HOODIE = '#e8a33a', TRIM = '#fff1d6', JEANS = '#33507f', SHOE = '#f4f5fa', INK = '#171a26';
// Which of the person's own choices a colour follows, and how light it is beside it.
const FOLLOWS = { [SKIN]: ['skin', 1], '#b97c55': ['skin', 0.82], [HAIR]: ['hair', 1], [HOODIE]: ['hoodie', 1], '#c98527': ['hoodie', 0.72], '#d8922d': ['hoodie', 0.85] };
const damp = (a, b, k) => a + (b - a) * k;

export function createPerson(material) {
  const tmp = new THREE.Object3D(), col = new THREE.Color(), dyed = [];
  const part = (list) => {
    let from = 0; const spans = [];
    const m = new THREE.Mesh(mergeGeometries(list.map(([geo, c, p, r = [0, 0, 0], s = [1, 1, 1]]) => {
      const g = geo.index ? geo.toNonIndexed() : geo.clone(); g.deleteAttribute('uv');
      tmp.position.set(...p); tmp.rotation.set(...r); tmp.scale.set(...s); tmp.updateMatrix(); g.applyMatrix4(tmp.matrix);
      const n = g.attributes.position.count, a = new Float32Array(n * 3); if (FOLLOWS[c]) spans.push([...FOLLOWS[c], from, n]); from += n; col.set(c); for (let i = 0; i < n; i++) col.toArray(a, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
    })), material);
    if (spans.length) dyed.push([m.geometry.attributes.color, spans]);
    return m;
  };
  const rb = (w, h, d, r = 0.05) => new RoundedBoxGeometry(w, h, d, 3, r);
  const ball = new THREE.SphereGeometry(1, 18, 12);
  const joint = (parent, x, y, z, ...meshes) => { const g = new THREE.Group(); g.position.set(x, y, z); if (meshes.length) g.add(...meshes); parent.add(g); return g; };

  const root = new THREE.Group(); root.name = 'person';
  const hips = joint(root, 0, 0.88, 0, part([[rb(0.33, 0.2, 0.22, 0.07), JEANS, [0, 0, 0]]]));
  const chest = joint(hips, 0, 0.06, 0, part([
    [rb(0.42, 0.52, 0.25, 0.1), HOODIE, [0, 0.27, 0]], [rb(0.4, 0.07, 0.25, 0.03), '#c98527', [0, 0.03, 0]], [rb(0.25, 0.13, 0.04, 0.02), '#d8922d', [0, 0.14, 0.12]],
    [new THREE.TorusGeometry(0.115, 0.05, 10, 20), '#d8922d', [0, 0.52, -0.035], [1.25, 0, 0], [1.1, 1.1, 1]],
    [new THREE.CylinderGeometry(0.007, 0.007, 0.13, 6), TRIM, [0.045, 0.43, 0.127]], [new THREE.CylinderGeometry(0.007, 0.007, 0.13, 6), TRIM, [-0.045, 0.43, 0.127]],
  ]));
  const head = joint(chest, 0, 0.56, 0, part([
    [new THREE.CylinderGeometry(0.055, 0.06, 0.12, 12), SKIN, [0, 0, 0]], [rb(0.25, 0.28, 0.25, 0.11), SKIN, [0, 0.17, 0.005]],
    [ball, SKIN, [0.128, 0.16, 0], [0, 0, 0], [0.022, 0.04, 0.03]], [ball, SKIN, [-0.128, 0.16, 0], [0, 0, 0], [0.022, 0.04, 0.03]], [ball, '#b97c55', [0, 0.145, 0.133], [0, 0, 0], [0.018, 0.022, 0.018]],
    [new THREE.TorusGeometry(0.036, 0.006, 6, 14, Math.PI), '#7d4335', [0, 0.105, 0.126], [0.1, 0, Math.PI]],
    [ball, HAIR, [0, 0.24, -0.025], [0, 0, 0], [0.147, 0.105, 0.145]], [rb(0.265, 0.17, 0.1, 0.05), HAIR, [0, 0.2, -0.095]],
    [ball, HAIR, [0.05, 0.295, 0.085], [0.3, 0, -0.35], [0.085, 0.04, 0.06]], [ball, HAIR, [-0.045, 0.288, 0.09], [0.3, 0, 0.35], [0.075, 0.036, 0.055]], [ball, HAIR, [0.01, 0.345, 0.01], [0, 0, 0.2], [0.09, 0.04, 0.09]],
    [rb(0.055, 0.013, 0.012, 0.005), HAIR, [0.053, 0.226, 0.128], [0, 0, -0.08]], [rb(0.055, 0.013, 0.012, 0.005), HAIR, [-0.053, 0.226, 0.128], [0, 0, 0.08]],
  ]));
  const eyes = joint(head, 0, 0.183, 0.128, part([[ball, INK, [0.052, 0, 0], [0, 0, 0], [0.015, 0.022, 0.01]], [ball, INK, [-0.052, 0, 0], [0, 0, 0], [0.015, 0.022, 0.01]]]));
  const arm = (s) => {
    const up = joint(chest, s * 0.245, 0.45, 0, part([[rb(0.125, 0.32, 0.135, 0.06), HOODIE, [0, -0.12, 0]]]));
    const low = joint(up, 0, -0.26, 0, part([[rb(0.112, 0.25, 0.12, 0.05), HOODIE, [0, -0.09, 0]], [rb(0.108, 0.04, 0.115, 0.02), '#c98527', [0, -0.205, 0]], [rb(0.075, 0.1, 0.09, 0.035), SKIN, [0, -0.255, 0.005]]]));
    return { up, low };
  };
  const leg = (s) => {
    const up = joint(hips, s * 0.09, -0.04, 0, part([[rb(0.155, 0.46, 0.175, 0.06), JEANS, [0, -0.19, 0]]]));
    const low = joint(up, 0, -0.4, 0, part([[rb(0.135, 0.38, 0.15, 0.05), JEANS, [0, -0.16, 0]], [rb(0.14, 0.035, 0.155, 0.015), '#6f8fc4', [0, -0.335, 0]], [rb(0.135, 0.09, 0.27, 0.04), SHOE, [0, -0.385, 0.045]], [rb(0.14, 0.03, 0.28, 0.012), '#2ff0b0', [0, -0.42, 0.045]]]));
    return { up, low };
  };
  const L = arm(1), R = arm(-1), A = leg(1), B = leg(-1);
  const book = joint(chest, 0, 0.2, 0.36, part([[rb(0.17, 0.23, 0.014, 0.004), '#8f7bff', [0.083, 0, 0], [0, 0.22, 0]], [rb(0.17, 0.23, 0.014, 0.004), '#8f7bff', [-0.083, 0, 0], [0, -0.22, 0]], [rb(0.155, 0.21, 0.014, 0.004), TRIM, [0.079, 0, -0.01], [0, 0.22, 0]], [rb(0.155, 0.21, 0.014, 0.004), TRIM, [-0.079, 0, -0.01], [0, -0.22, 0]]]));
  book.rotation.x = 0.65; book.visible = false;

  const fade = document.createElement('canvas'); fade.width = fade.height = 64;
  { const g = fade.getContext('2d'), r = g.createRadialGradient(32, 32, 4, 32, 32, 32); r.addColorStop(0, 'rgba(0,0,0,.62)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(fade), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.022; root.add(shadow);

  // Joint angles each pose aims for: [arm L, elbow L, arm R, elbow R, leg L, knee L, leg R, knee R, back, nod, turn, hip height]
  const now = new Float32Array(12), want = new Float32Array(12); now[11] = 0.88; let step = 0;
  const POSES = {
    stand: (t) => [0.03, -0.18, 0.03, -0.18, 0, 0, 0, 0, Math.sin(t * 1.5) * 0.012, 0.02, Math.sin(t * 0.37) * 0.35, 0.88],
    look: (t) => [0.32, -0.55, 0.32, -0.55, 0, 0, 0, 0, -0.04, -0.12, Math.sin(t * 0.3) * 0.5, 0.88],
    browse: (t) => { const k = Math.sin(t * 0.55) > 0.1 ? 1 : 0; return [0.03, -0.2, k ? -1.75 : -0.3, k ? -0.5 : -1.2, 0, 0, 0, 0, 0, k ? -0.18 : 0.22, Math.sin(t * 0.4) * 0.45, 0.88]; },
    tinker: (t) => [-0.62 + Math.sin(t * 5) * 0.05, -0.95, -0.7 + Math.sin(t * 3.4) * 0.12, -0.85 + Math.sin(t * 6.1) * 0.08, 0, 0, 0, 0, 0.2, 0.32, Math.sin(t * 0.6) * 0.1, 0.87],
    type: (t) => [-0.62, -1.0 + Math.sin(t * 13) * 0.05, -0.62, -1.0 + Math.cos(t * 15) * 0.05, -1.5, 1.45, -1.5, 1.45, 0.08, 0.05 + Math.sin(t * 0.8) * 0.04, Math.sin(t * 0.45) * 0.22, 0.6],
    read: (t) => [-0.6, -1.15, -0.6, -1.15, -1.45, 1.35, -1.55, 1.2, -0.1, 0.36, Math.sin(t * 0.5) * 0.07, 0.6],
  };
  function setLooks(looks) {
    for (const [attr, spans] of dyed) { for (const [what, k, from, n] of spans) { col.set(looks[what]).multiplyScalar(k); for (let i = from; i < from + n; i++) attr.setXYZ(i, col.r, col.g, col.b); } attr.needsUpdate = true; }
  }
  return {
    root, head, setLooks,
    get shape() { return now; },
    update(dt, t, pose, speed) {
      let p;
      if (speed > 0.05) {
        step += dt * speed * 4.6; const s = Math.sin(step), c = Math.cos(step), k = Math.min(1, 0.5 + speed * 0.4);
        p = [-s * 0.55 * k, -0.35 - Math.max(0, -s) * 0.35, s * 0.55 * k, -0.35 - Math.max(0, s) * 0.35, s * 0.52 * k, Math.max(0, -c) * 0.95 * k + 0.06, -s * 0.52 * k, Math.max(0, c) * 0.95 * k + 0.06, 0.05 * k, 0, 0, 0.865 + Math.abs(c) * 0.022];
      } else p = (POSES[pose] || POSES.stand)(t);
      want.set(p);
      const f = 1 - Math.exp(-dt * (speed > 0.05 ? 16 : 7)); for (let i = 0; i < 12; i++) now[i] = damp(now[i], want[i], f);
      L.up.rotation.set(now[0], 0, 0.1); L.low.rotation.x = now[1]; R.up.rotation.set(now[2], 0, -0.1); R.low.rotation.x = now[3];
      if (pose === 'read' && speed < 0.05) { L.low.rotation.z = -0.35; R.low.rotation.z = 0.35; } else L.low.rotation.z = R.low.rotation.z = 0;
      A.up.rotation.x = now[4]; A.low.rotation.x = now[5]; B.up.rotation.x = now[6]; B.low.rotation.x = now[7];
      chest.rotation.x = now[8]; head.rotation.set(now[9], now[10], 0); hips.position.y = now[11];
      book.visible = pose === 'read' && speed < 0.05 && now[11] < 0.68;
      eyes.scale.y = t % 4.3 < 0.13 ? 0.12 : 1;
    },
  };
}
