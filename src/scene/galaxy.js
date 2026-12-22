// Notes as planets, tags as moons, connections as lines carrying pulses. Everything is instanced:
// a handful of draw calls however many notes there are.
import * as THREE from 'three';
import { CATS, hash, layout } from '../graph.js';

const SEG = 26, BEADS = 3;
/** How far to turn light down when this many planets share one place. */
const soften = (n) => Math.max(0.3, Math.min(1, (22 / n) ** 0.6));
const damp = (k, dt) => 1 - Math.exp(-k * dt);

const shared = { time: { value: 0 }, px: { value: 1 } };
const instVert = `
  attribute vec3 aColor; attribute vec2 aData; varying vec3 vC, vN, vV, vP; varying float vG, vS;
  void main() {
    vC = aColor; vG = aData.x; vS = aData.y; vP = position;
    vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.);
    vN = normalize(normalMatrix * mat3(instanceMatrix) * normal); vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;
const coreMat = new THREE.ShaderMaterial({
  vertexShader: instVert,
  fragmentShader: `varying vec3 vC,vN,vV,vP; varying float vG,vS;
    void main(){ float f = max(dot(vN,vV),0.); gl_FragColor = vec4(mix(vC*1.05, mix(vC, vec3(1.), .62)*1.3, smoothstep(.0,.95,f)) * (.2+.8*vG), 1.); }`,
});
const shellMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: shared,
  vertexShader: instVert,
  fragmentShader: `uniform float time; varying vec3 vC,vN,vV,vP; varying float vG,vS;
    void main(){
      float f = clamp(1. - dot(vN,vV), 0., 1.); vec3 p = normalize(vP);
      float band = sin(p.y*(9.+vS*9.) + sin(p.x*4.+time*.35+vS*30.)*1.3 + sin(p.z*5.-time*.25)*.9);
      float a = .1 + .13*smoothstep(-.2,1.,band) + .8*pow(f,2.4);
      gl_FragColor = vec4(vC * a * vG, 1.);
    }`,
});
const ringMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  vertexShader: instVert,
  fragmentShader: `varying vec3 vC,vN,vV,vP; varying float vG,vS;
    void main(){ float r = length(vP.xy); float e = smoothstep(1.42,1.5,r)*smoothstep(2.05,1.95,r);
      float b = .35 + .65*smoothstep(.2,.8,.5+.5*sin(r*38.+vS*20.)); b *= 1. - .8*smoothstep(.03,.0,abs(r-1.76));
      gl_FragColor = vec4(mix(vC,vec3(1.),.12)*e*b*.75*vG, 1.); }`,
});
const moonMat = new THREE.ShaderMaterial({
  vertexShader: instVert,
  fragmentShader: `varying vec3 vC,vN,vV,vP; varying float vG,vS;
    void main(){ gl_FragColor = vec4(mix(vC,vec3(1.),.6)*(.35+.75*max(dot(vN,vV),0.))*(.1+.9*vG), 1.); }`,
});
const lineMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: shared,
  vertexShader: `attribute vec3 aColor; attribute vec4 aInfo; varying vec3 vC; varying vec4 vI;
    void main(){ vC=aColor; vI=aInfo; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform float time; varying vec3 vC; varying vec4 vI; // t, seed, strength, dashed
    void main(){
      float ends = smoothstep(0.,.05,vI.x)*smoothstep(1.,.95,vI.x);
      float dash = mix(1., smoothstep(.35,.5,abs(fract(vI.x*22.)-.5)*1.6), vI.w);
      float head = fract(time*(.09+.07*vI.y)+vI.y*7.); float d = fract(head-vI.x);
      float pulse = exp(-d*16.)*smoothstep(0.,.02,d);
      float base = (.17*dash + pulse*1.5)*ends;
      gl_FragColor = vec4(mix(vC,vec3(.85,.92,1.),.12+.5*pulse)*base*vI.z, 1.);
    }`,
});
const beadMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: shared,
  vertexShader: `attribute vec3 aA, aB, aMid, aColor; attribute vec3 aBead; uniform float time, px; varying vec3 vC;
    void main(){
      float speed = aBead.y < .34 ? .09+.07*aBead.x : .012; // the first bead rides the pulse, the rest drift
      float t = fract(time*speed + aBead.x*7. + (aBead.y < .34 ? 0. : aBead.y)); float u = 1.-t;
      vec3 p = u*u*aA + 2.*u*t*aMid + t*t*aB;
      vec4 mv = modelViewMatrix*vec4(p,1.); gl_Position = projectionMatrix*mv;
      float lead = step(aBead.y,.34);
      vC = mix(aColor, vec3(1.), .55)*(.45+1.5*lead)*aBead.z*smoothstep(0.,.08,t)*smoothstep(1.,.92,t);
      gl_PointSize = clamp(px*(190.+230.*lead)/-mv.z, 1.5, 15.*px);
    }`,
  fragmentShader: `varying vec3 vC; void main(){ float r=length(gl_PointCoord-.5); gl_FragColor=vec4(vC*smoothstep(.5,.12,r),1.); }`,
});

const dot = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'), f = g.createRadialGradient(16, 16, 0, 16, 16, 16); f.addColorStop(0.25, '#fff'); f.addColorStop(1, '#fff0'); g.fillStyle = f; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); })();
const geo = {
  ball: new THREE.SphereGeometry(1, 28, 18), shell: new THREE.SphereGeometry(1, 36, 24),
  ring: new THREE.RingGeometry(1.4, 2.08, 72, 1), moon: new THREE.IcosahedronGeometry(1, 2),
};
function instanced(g, mat, n) {
  const own = g.clone();
  own.setAttribute('aColor', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3));
  own.setAttribute('aData', new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage));
  const mesh = new THREE.InstancedMesh(own, mat, n);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  return mesh;
}

export function createGalaxy() {
  const group = new THREE.Group();
  const nodes = new Map();
  const list = [], ringed = [], moons = [];
  let links = [], meshes = {}, moving = 0, time = 0;
  let focus = { on: false, id: null, near: new Set(), match: null };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), e = new THREE.Euler();

  for (const [cat, c] of Object.entries(CATS)) {
    const p = new THREE.Vector3(...c.hub);
    nodes.set(`hub:${cat}`, { id: `hub:${cat}`, hub: cat, title: c.name, cat, color: new THREE.Color(c.color), pos: p.clone(), to: p, size: 2.7, scale: 0, clear: 1, shown: 0, glow: 0, seed: hash(cat), degree: 0, tags: [] });
  }
  const bursts = Object.entries(CATS).map(([cat, c], k) => {
    const pts = [];
    for (let i = 0; i < 34; i++) {
      const u = hash(cat + i) * 2 - 1, a = hash(i + cat) * Math.PI * 2, r = 4.2 + hash(`${i}${cat}r`) * 4.6, w = Math.sqrt(1 - u * u);
      pts.push(0, 0, 0, Math.cos(a) * w * r, u * r, Math.sin(a) * w * r);
    }
    const lg = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const tips = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts.filter((_, i) => i % 6 > 2), 3));
    const opt = { color: c.color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ ...opt, opacity: 0.2 }));
    const dots = new THREE.Points(tips, new THREE.PointsMaterial({ ...opt, map: dot, size: 0.62, opacity: 0.95 }));
    const g = new THREE.Group(); g.add(lines, dots); g.position.set(...c.hub); g.userData = { cat, k, lines, dots };
    group.add(g);
    return g;
  });

  function drop() {
    for (const m of Object.values(meshes)) { group.remove(m); m.geometry.dispose(); m.dispose?.(); }
    meshes = {};
  }

  function setData(notes, conns) {
    const first = !links.length && nodes.size === 6;
    const places = layout(notes, conns);
    const degree = new Map();
    for (const { a, b } of conns) { degree.set(a, (degree.get(a) || 0) + 1); degree.set(b, (degree.get(b) || 0) + 1); }
    const crowd = {}; for (const n of notes) crowd[n.category] = (crowd[n.category] || 0) + 1;
    const alive = new Set(notes.map((n) => n.id));
    for (const id of nodes.keys()) if (!id.startsWith('hub:') && !alive.has(id)) nodes.delete(id);
    notes.forEach((n, i) => {
      const to = new THREE.Vector3(...places.get(n.id));
      const old = nodes.get(n.id);
      const node = old || { id: n.id, pos: to.clone(), scale: 0, clear: 1, shown: 0, glow: first ? 0 : 5, delay: first ? 1.1 + (i / notes.length) * 1.6 : 0, seed: hash(n.id) };
      const deg = degree.get(n.id) || 0;
      Object.assign(node, { title: n.title, cat: n.category, source: n.source, color: new THREE.Color(CATS[n.category].color), crowd: soften(crowd[n.category]), to, degree: deg, tags: n.tags, size: 0.95 + 0.26 * Math.sqrt(deg) });
      nodes.set(n.id, node);
    });
    links = [
      ...conns.map((l) => ({ ...l, A: nodes.get(l.a), B: nodes.get(l.b), glow: 0 })),
      ...notes.map((n) => ({ a: `hub:${n.category}`, b: n.id, kind: 'home', A: nodes.get(`hub:${n.category}`), B: nodes.get(n.id), glow: 0 })),
    ];
    links.forEach((l) => { l.seed = hash(l.a + l.b); });
    list.length = ringed.length = moons.length = 0;
    list.push(...nodes.values());
    ringed.push(...list.filter((n) => n.hub || n.degree >= 4));
    for (const n of list) n.tags.slice(0, 5).forEach((_t, i) => moons.push({ n, i, seed: hash(n.id + i) }));

    drop();
    meshes.core = instanced(geo.ball, coreMat, list.length);
    meshes.shell = instanced(geo.shell, shellMat, list.length);
    meshes.ring = instanced(geo.ring, ringMat, ringed.length);
    if (moons.length) meshes.moon = instanced(geo.moon, moonMat, moons.length);
    const paint = (mesh, arr, node = (x) => x) => arr.forEach((x, i) => { node(x).color.toArray(mesh.geometry.attributes.aColor.array, i * 3); mesh.geometry.attributes.aData.array[i * 2 + 1] = x.seed; });
    paint(meshes.core, list); paint(meshes.shell, list); paint(meshes.ring, ringed);
    if (meshes.moon) paint(meshes.moon, moons, (x) => x.n);

    if (links.length) {
      const lg = new THREE.BufferGeometry(), nv = links.length * SEG * 2;
      lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3).setUsage(THREE.DynamicDrawUsage));
      lg.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
      lg.setAttribute('aInfo', new THREE.BufferAttribute(new Float32Array(nv * 4), 4).setUsage(THREE.DynamicDrawUsage));
      const c = new THREE.Color(); let i = 0;
      for (const l of links) for (let k = 0; k < SEG; k++) for (const t of [k / SEG, (k + 1) / SEG]) {
        c.copy(l.A.color).lerp(l.B.color, t).toArray(lg.attributes.aColor.array, i * 3);
        lg.attributes.aInfo.array.set([t, l.seed, 0, l.kind === 'found' ? 1 : 0], i * 4); i++;
      }
      meshes.lines = new THREE.LineSegments(lg, lineMat);
      const real = links.filter((l) => l.kind !== 'home');
      if (real.length) {
        const bg = new THREE.BufferGeometry(), nb = real.length * BEADS;
        for (const k of ['aA', 'aB', 'aMid', 'aColor', 'aBead']) bg.setAttribute(k, new THREE.BufferAttribute(new Float32Array(nb * 3), 3));
        bg.setAttribute('position', bg.attributes.aA);
        real.forEach((l, n) => { for (let b = 0; b < BEADS; b++) { l.A.color.toArray(bg.attributes.aColor.array, (n * BEADS + b) * 3); bg.attributes.aBead.array.set([l.seed, b / BEADS + (b ? 0.03 : 0), 0], (n * BEADS + b) * 3); } });
        meshes.beads = new THREE.Points(bg, beadMat);
        meshes.beads.userData.real = real;
      }
    }
    for (const m of Object.values(meshes)) { m.frustumCulled = false; group.add(m); }
    moving = 1.6;
    placeLinks();
  }

  function placeLinks() {
    if (!meshes.lines) return;
    const pos = meshes.lines.geometry.attributes.position, mid = new THREE.Vector3();
    let i = 0;
    for (const l of links) {
      const A = l.A.pos, B = l.B.pos;
      mid.addVectors(A, B).multiplyScalar(0.5);
      const reach = A.distanceTo(B);
      if (l.kind !== 'home') { // bow outwards so long links pass around the island
        const len = mid.length() || 1;
        mid.multiplyScalar((len + reach * 0.3 + Math.max(0, 30 - len) * 0.9) / len); mid.y += reach * 0.06;
      }
      l.mid = mid.clone();
      for (let k = 0; k < SEG; k++) for (const t of [k / SEG, (k + 1) / SEG]) {
        const u = 1 - t;
        pos.array[i++] = u * u * A.x + 2 * u * t * mid.x + t * t * B.x;
        pos.array[i++] = u * u * A.y + 2 * u * t * mid.y + t * t * B.y;
        pos.array[i++] = u * u * A.z + 2 * u * t * mid.z + t * t * B.z;
      }
    }
    pos.needsUpdate = true;
    if (meshes.beads) {
      const at = meshes.beads.geometry.attributes;
      meshes.beads.userData.real.forEach((l, n) => { for (let b = 0; b < BEADS; b++) { const o = (n * BEADS + b) * 3; l.A.pos.toArray(at.aA.array, o); l.B.pos.toArray(at.aB.array, o); l.mid.toArray(at.aMid.array, o); } });
      at.aA.needsUpdate = at.aB.needsUpdate = at.aMid.needsUpdate = true;
    }
  }

  const levelOf = (n) => {
    if (focus.match) return focus.match.has(n.id) ? 1.35 * focus.soft : n.hub ? 0.3 : 0.1;
    if (focus.id) return n.id === focus.id ? 1.25 : focus.near.has(n.id) ? 1.1 : n.hub ? 0.4 : 0.22;
    return n.hub ? 0.85 : n.crowd; // many planets in one place would add up to a white blob
  };

  function update(dt, px, eye, clearance, onFoot) {
    time += dt; shared.time.value = time; shared.px.value = px;
    if (!list.length) return;
    if (moving > 0) {
      moving -= dt;
      for (const n of list) n.pos.lerp(n.to, damp(4, dt));
      if (moving <= 0) for (const n of list) n.pos.copy(n.to);
      placeLinks();
    }
    const fade = damp(6, dt);
    const dim = onFoot ? THREE.MathUtils.clamp((70 / list.length) ** 0.8, 0.16, 1) : 1; // hundreds of planets up close would drown the room in light
    list.forEach((n, i) => {
      if (n.delay > 0) n.delay -= dt;
      else {
        const big = n.id === focus.id ? 1.25 : n.id === focus.hover ? 1.18 : 1;
        n.scale += (big - n.scale) * damp(5, dt);
        n.glow += (levelOf(n) * dim - n.glow) * fade;
      }
      // In the island view, planets between you and the house step aside. On foot they keep their size:
      // the layout already keeps them clear of the island, and shrinking as you walk closer looks wrong.
      const open = clearance ? THREE.MathUtils.smoothstep(n.pos.distanceTo(eye), clearance, clearance + 14) : 1;
      n.clear += (open - n.clear) * damp(7, dt);
      n.shown = n.scale * n.clear;
      const size = n.size * n.shown * (1 + 0.03 * Math.sin(time * 1.3 + n.seed * 40));
      q.setFromEuler(e.set(n.seed * 2, time * (0.1 + n.seed * 0.15), n.seed));
      meshes.core.setMatrixAt(i, m4.compose(n.pos, q, s.setScalar(Math.max(size * 0.46, 1e-4))));
      meshes.shell.setMatrixAt(i, m4.compose(n.pos, q, s.setScalar(Math.max(size, 1e-4))));
      meshes.core.geometry.attributes.aData.array[i * 2] = meshes.shell.geometry.attributes.aData.array[i * 2] = n.glow;
    });
    ringed.forEach((n, i) => {
      q.setFromEuler(e.set(1.25 + n.seed * 0.5, (n.seed - 0.5) * 0.9, time * 0.05));
      meshes.ring.setMatrixAt(i, m4.compose(n.pos, q, s.setScalar(Math.max(n.size * n.shown, 1e-4))));
      meshes.ring.geometry.attributes.aData.array[i * 2] = n.glow;
    });
    moons.forEach((o, i) => {
      const r = o.n.size * o.n.shown * (2.15 + o.i * 0.42), a = time * (0.5 - o.i * 0.06) + o.seed * 6.28;
      e.set(o.seed * 2.4 - 1.2, 0, o.n.seed * 2 - 1);
      v.set(Math.cos(a) * r, 0, Math.sin(a) * r).applyEuler(e).add(o.n.pos);
      meshes.moon.setMatrixAt(i, m4.compose(v, q.identity(), s.setScalar(Math.max(0.17 * o.n.shown, 1e-4))));
      meshes.moon.geometry.attributes.aData.array[i * 2] = o.n.glow;
    });
    for (const k of ['core', 'shell', 'ring', 'moon']) if (meshes[k]) { meshes[k].instanceMatrix.needsUpdate = true; meshes[k].geometry.attributes.aData.needsUpdate = true; }

    if (meshes.lines) {
      const info = meshes.lines.geometry.attributes.aInfo;
      let dirty = false;
      links.forEach((l, i) => {
        const born = Math.min(1, l.A.scale, l.B.scale);
        let want = (l.kind === 'home' ? 0.42 : 1) * born;
        if (focus.match) want *= focus.match.has(l.a) && focus.match.has(l.b) ? 1.3 * focus.soft : 0.1;
        else if (focus.id) want *= l.a === focus.id || l.b === focus.id ? 2.8 : 0.16;
        else want *= Math.min(l.A.crowd ?? 1, l.B.crowd ?? 1);
        if (Math.abs(want - l.glow) < 0.004) return;
        l.glow += (want - l.glow) * fade; dirty = true;
        for (let k = 0; k < SEG * 2; k++) info.array[(i * SEG * 2 + k) * 4 + 2] = l.glow;
      });
      if (dirty) {
        info.needsUpdate = true;
        if (meshes.beads) {
          const b = meshes.beads.geometry.attributes.aBead;
          meshes.beads.userData.real.forEach((l, n) => { for (let k = 0; k < BEADS; k++) b.array[(n * BEADS + k) * 3 + 2] = l.glow; });
          b.needsUpdate = true;
        }
      }
    }
    for (const g of bursts) {
      const n = nodes.get(`hub:${g.userData.cat}`);
      g.rotation.set(time * 0.03 + g.userData.k, time * 0.05, 0);
      g.scale.setScalar(Math.max(n.shown, 1e-4));
      g.userData.lines.material.opacity = 0.2 * n.glow; g.userData.dots.material.opacity = Math.min(1, 0.95 * n.glow);
    }
  }

  return { group, nodes, setData, update, setFocus(f) { focus = { id: null, near: new Set(), match: null, hover: null, ...f }; focus.soft = soften(focus.match?.size || 1); }, get links() { return links; } };
}
