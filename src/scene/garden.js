// The island grows with your brain: a flower for each note, in its category's colour, and a tree for every ten.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CATS } from '../graph.js';
import { rng } from './sky.js';

const FLOWERS = 420, TREES = 26, EVERY = 10;
const FALLS = [0.41, 2.35, -2.0]; // the waterfalls need their edge free

/** free(x, z): open grass. edge(angle): how far the island reaches. clear(x, z, r): nothing solid that close. */
export function createGarden({ free, edge, ground, clear }) {
  const rand = rng(4242), group = new THREE.Group(), beds = [], roots = [];
  for (let t = 0; beds.length < FLOWERS && t < 20000; t++) {
    const a = rand() * 6.283, r = 3.6 + rand() * 5.6, x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (free(x, z) && clear(x, z, 0.12) && beds.every((b) => Math.hypot(b.x - x, b.z - z) > (beds.length < 160 ? 0.42 : 0.24))) beds.push({ x, z, y: ground(x, z), s: 0.8 + rand() * 0.5, turn: rand() * 6.283, lean: (rand() - 0.5) * 0.3 });
  }
  for (let t = 0; roots.length < TREES && t < 6000; t++) {
    // Along the rim, where nobody walks, so no path is ever blocked.
    const a = rand() * 6.283 - Math.PI, r = edge(a) - 0.42 - rand() * 0.1, x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (FALLS.some((f) => Math.abs(Math.atan2(Math.sin(a - f), Math.cos(a - f))) < 0.24) || !clear(x, z, 0.5) || roots.some((b) => Math.hypot(b.x - x, b.z - z) < 1.05)) continue;
    roots.push({ x, z, y: ground(x, z) - 0.1, s: 0.62 + rand() * 0.45, turn: rand() * 6.283, lean: (rand() - 0.5) * 0.12 });
  }
  const at = (g, p, s = [1, 1, 1], r = [0, 0, 0]) => { const n = (g.index ? g.toNonIndexed() : g).clone(); n.deleteAttribute('uv'); return n.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s))); };
  const ball = new THREE.IcosahedronGeometry(1, 1), cone = new THREE.CylinderGeometry(0.6, 1, 1, 6);
  const petals = Array.from({ length: 6 }, (_, i) => { const a = (i / 6) * 6.283; return at(ball, [Math.cos(a) * 0.085, 0.37, Math.sin(a) * 0.085], [0.068, 0.02, 0.046], [0, -a, 0.45]); });
  const make = (geos, mat, n) => { const m = new THREE.InstancedMesh(mergeGeometries(geos), mat, n); m.count = 0; m.frustumCulled = false; group.add(m); return m; };
  const stem = make([at(cone, [0, 0.18, 0], [0.012, 0.36, 0.012]), at(ball, [0.05, 0.13, 0], [0.065, 0.012, 0.028], [0, 0, 0.5]), at(ball, [-0.045, 0.2, 0.01], [0.055, 0.011, 0.024], [0, 0.4, -0.5])], new THREE.MeshStandardMaterial({ color: '#3f9d55', roughness: 0.9 }), FLOWERS);
  const bloom = make(petals, new THREE.MeshStandardMaterial({ roughness: 0.55, side: THREE.DoubleSide }), FLOWERS);
  const heart = make([at(ball, [0, 0.385, 0], [0.04, 0.03, 0.04])], new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe9a8') }), FLOWERS);
  const trunk = make([at(cone, [0, 0.55, 0], [0.085, 1.1, 0.085]), at(cone, [0.16, 1.02, 0], [0.04, 0.5, 0.04], [0, 0, -0.7]), at(cone, [-0.14, 0.98, 0.05], [0.036, 0.44, 0.036], [0.2, 0, 0.7])], new THREE.MeshStandardMaterial({ color: '#7b4f36', roughness: 0.95 }), TREES);
  const crown = make([[0, 1.5, 0, 0.46], [0.36, 1.3, 0.08, 0.33], [-0.33, 1.26, 0.1, 0.32], [0.05, 1.3, -0.3, 0.32], [0.04, 1.84, 0.04, 0.28]].map(([x, y, z, r]) => at(new THREE.IcosahedronGeometry(1, 2), [x, y, z], [r, r * 0.86, r])), new THREE.MeshStandardMaterial({ roughness: 0.85 }), TREES);

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), c = new THREE.Color();
  let flowers = [], trees = [], started = false, awake = false;
  function put(list, meshes) {
    list.forEach((f, i) => {
      if (f.done) return;
      // A small spring, so new ones pop up and settle.
      const k = f.age >= 1 ? 1 : 1 - Math.exp(-f.age * 6) * Math.cos(f.age * 9), b = f.bed; if (f.age >= 1) f.done = true;
      m.compose(P.set(b.x, b.y, b.z), q.setFromEuler(e.set(b.lean, b.turn, b.lean)), S.setScalar(Math.max(0.001, b.s * k)));
      for (const x of meshes) { x.setMatrixAt(i, m); x.instanceMatrix.needsUpdate = true; }
    });
  }
  return {
    group,
    get size() { return { flowers: flowers.length, trees: trees.length }; },
    /** Oldest notes first, so a new note never moves the flowers that already stand. */
    grow(notes) {
      const order = [...notes].sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id)), old = new Map(flowers.map((f) => [f.id, f])), used = new Set();
      flowers = order.slice(-beds.length).map((n) => { const f = old.get(n.id); if (f) used.add(f.bed); return { id: n.id, cat: n.category, bed: f?.bed, age: f ? f.age : started ? 0 : 1 }; });
      const spare = beds.filter((b) => !used.has(b)); for (const f of flowers) f.bed ||= spare.shift();
      const want = Math.min(roots.length, Math.floor(notes.length / EVERY)), had = trees.length;
      trees = roots.slice(0, want).map((bed, i) => ({ bed, age: started && i >= had ? 0 : trees[i]?.age ?? 1 }));
      for (const x of [stem, bloom, heart]) x.count = flowers.length; for (const x of [trunk, crown]) x.count = trees.length;
      flowers.forEach((f, i) => bloom.setColorAt(i, c.set(CATS[f.cat].color).multiplyScalar(0.95)));
      trees.forEach((_t, i) => crown.setColorAt(i, c.set(['#f29ac4', '#ffc2d8', '#f7b267', '#8fd694'][i % 4])));
      for (const x of [bloom, crown]) if (x.instanceColor) x.instanceColor.needsUpdate = true;
      started = true; awake = true;
    },
    update(dt) {
      if (!awake) return; awake = false;
      for (const f of [...flowers, ...trees]) if (f.age < 1) { f.age = Math.min(1, f.age + dt * 0.8); awake = true; }
      put(flowers, [stem, bloom, heart]); put(trees, [trunk, crown]);
    },
  };
}
