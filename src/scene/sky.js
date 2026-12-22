// The brain itself (a particle cortex whose lobes take their category's colour), stars and nebula.
import * as THREE from 'three';
import { CATS } from '../graph.js';

export function rng(seed) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function createBrain(count = 34000) {
  const rand = rng(7), pos = [], col = [], seed = [], nor = [], v = new THREE.Vector3();
  const hubs = Object.values(CATS).map((c) => ({ p: new THREE.Vector3(...c.hub), c: new THREE.Color(c.color) }));
  const pale = new THREE.Color('#aab8ff'), c = new THREE.Color();
  // Winding folds, like the ridges on a cortex.
  const fold = (x, y, z) => {
    const wx = x + 0.35 * Math.sin(y * 5.1 + z * 2.3), wy = y + 0.35 * Math.sin(z * 4.7 + x * 3.1), wz = z + 0.35 * Math.sin(x * 5.3 + y * 2.9);
    return 1 - Math.abs(Math.sin(wx * 6.4) * 0.5 + Math.sin(wy * 7.2 + 1.3) * 0.5 + Math.sin(wz * 7.6 + 4.1) * 0.5);
  };
  while (pos.length < count * 3) {
    const u = rand() * 2 - 1, a = rand() * Math.PI * 2, s = Math.sqrt(1 - u * u), part = rand(), side = rand() < 0.5 ? -1 : 1;
    const dx = Math.cos(a) * s, dy = u, dz = Math.sin(a) * s;
    let ridge;
    if (part < 0.7) { // the two hemispheres, split down the middle
      const ax = Math.abs(dx);
      ridge = fold(ax * side, dy, dz);
      if (rand() > 0.03 + ridge ** 2 * 1.3) continue;
      const taper = 1 - 0.2 * Math.max(0, dz) ** 2, low = dy < 0 ? 0.52 : 1;
      v.set(side * (3.2 + ax ** 0.82 * 51 * taper), dy * 58 * low + 8 - 11 * Math.max(0, dz) ** 2 - 7 * Math.max(0, -dz) ** 2, dz * 88).multiplyScalar(1 + ridge * 0.05);
      nor.push(ax * side, dy, dz * 0.6);
    } else if (part < 0.83) { // temporal lobes, the "thumbs" at the sides
      if (dx < -0.35) continue;
      ridge = fold(dx * side * 0.6, dy * 0.6 + 2, dz * 0.9);
      if (rand() > 0.03 + ridge ** 2 * 1.3) continue;
      v.set(side * (35 + dx * 19), -24 + dy * 17 + dz * 3, 10 + dz * 44);
      nor.push(dx * side, dy, dz * 0.6);
    } else if (part < 0.96) { // cerebellum, finely striped
      ridge = Math.abs(Math.sin(u * 24 + dx));
      if (rand() > ridge ** 2) continue;
      v.set(dx * 36, u * 18 - 38, dz * 23 - 56);
      nor.push(dx, dy, dz);
    } else {
      ridge = 0.5;
      const hh = rand(), q = 9.5 - hh * 3.5;
      v.set(Math.cos(a) * q, -34 - hh * 48, Math.sin(a) * q - 26 - hh * 10);
      nor.push(Math.cos(a), 0, Math.sin(a));
    }
    let near = hubs[0], best = 1e9;
    for (const h of hubs) { const d = h.p.distanceToSquared(v) * (0.85 + rand() * 0.3); if (d < best) { best = d; near = h; } }
    c.copy(near.c).lerp(pale, 0.1).multiplyScalar(0.3 + ridge * 0.6);
    pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); seed.push(rand());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 1));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { time: { value: 0 }, px: { value: 1 }, level: { value: 1 }, form: { value: 1 } },
    vertexShader: `
      attribute vec3 color; attribute float seed; uniform float time, px, level, form; varying vec3 vC;
      void main() {
        vec3 p = position;
        p += normalize(p + .001) * (1. - form) * (40. + seed * 260.);
        p += .35 * vec3(sin(time*.5+seed*40.), cos(time*.4+seed*70.), sin(time*.45+seed*90.));
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        float d = -mv.z;
        // Thoughts: wavefronts that sweep across the folds.
        float w1 = distance(position, vec3(-30., 20., 60.)) - mod(time * 34., 330.);
        float w2 = distance(position, vec3(40., 10., -70.)) - mod(time * 27. + 150., 380.);
        float fire = exp(-w1*w1*.012) + exp(-w2*w2*.012);
        float spark = pow(.5 + .5*sin(time*1.7 + seed*600.), 40.);
        // Points facing you fade, so the folds read clearly and never hide the notes inside.
        float face = dot(normalize(normalMatrix * normal), normalize(-mv.xyz));
        float see = mix(1., .3, smoothstep(.1, .75, face));
        vC = color * (.5 + fire * 1.1 + spark * 1.6) * see * level * smoothstep(8., 60., d);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(px * (120. + 150.*seed + fire*60.) / d, 1., 5. * px);
      }`,
    fragmentShader: `
      varying vec3 vC;
      void main() { float r = length(gl_PointCoord - .5); if (r > .5) discard; gl_FragColor = vec4(vC * smoothstep(.5, .05, r), 1.); }`,
  });
  const points = new THREE.Points(g, m);
  points.frustumCulled = false;
  return points;
}

export function createStars(count = 3200) {
  const rand = rng(99), pos = [], seed = [];
  for (let i = 0; i < count; i++) {
    const u = rand() * 2 - 1, a = rand() * Math.PI * 2, s = Math.sqrt(1 - u * u), r = 620 + rand() * 500;
    pos.push(Math.cos(a) * s * r, u * r, Math.sin(a) * s * r); seed.push(rand());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { time: { value: 0 }, px: { value: 1 }, dim: { value: 1 } },
    vertexShader: `attribute float seed; uniform float time, px; varying float vA; varying float vS;
      void main() { vS = fract(seed*17.); vA = (.25 + .75*pow(seed, 5.)) * (.75 + .25*sin(time*(.5+seed) + seed*90.));
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_PointSize = px * (1. + 2.1*pow(seed, 9.)); }`,
    fragmentShader: `uniform float dim; varying float vA; varying float vS;
      void main() { float r = length(gl_PointCoord-.5); gl_FragColor = vec4(mix(vec3(.65,.78,1.), vec3(1.,.86,.72), vS) * vA * dim * smoothstep(.5,.1,r), 1.); }`,
  });
  return new THREE.Points(g, m);
}

/** The nebula never changes, so it is painted once into a small cube map instead of every frame. */
export function paintNebula(renderer) {
  const scene = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: `varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: `varying vec3 d;
      float h(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7)))*43758.5453); }
      float n(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
                   mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
      float fbm(vec3 p){ float a=.5,s=0.; for(int i=0;i<6;i++){ s+=a*n(p); p=p*2.03+7.1; a*=.5; } return s; }
      void main(){ vec3 p=normalize(d)*2.1; float w=fbm(p+3.*fbm(p*1.3)); float a=smoothstep(.5,.95,w); float b=smoothstep(.52,.9,fbm(p*1.4+11.));
        vec3 c=vec3(.0035,.0045,.011)+a*vec3(.012,.026,.06)+b*vec3(.034,.009,.042)+a*b*vec3(.05,.035,.03);
        gl_FragColor=vec4(c,1.); }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), mat));
  const target = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType });
  new THREE.CubeCamera(0.1, 50, target).update(renderer, scene);
  mat.dispose();
  return target.texture;
}
