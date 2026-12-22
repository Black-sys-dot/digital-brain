// Renderer, frame pacing, picking and labels: ties the scene pieces together.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createDay } from './day.js';
import { createRig } from './rig.js';
import { createBrain, createStars, paintNebula } from './sky.js';
import { createGalaxy } from './galaxy.js';
import { createIsland, SCALE } from './island.js';
import { CATS } from '../graph.js';

// Frames per second: while you interact, while it drifts by itself, after a minute untouched,
// and while another app has focus. Minimised, nothing is drawn at all.
const FPS = { active: 60, idle: 24, resting: 15, background: 8 };

export function createWorld(canvas, labelLayer, on) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  scene.background = paintNebula(renderer);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.08, 2600);
  const rig = createRig(camera, canvas, { calm });
  const brain = createBrain(), stars = createStars(), galaxy = createGalaxy(), island = createIsland({ calm }), me = island.me;
  const day = createDay(renderer);
  scene.add(day.dome, brain, stars, galaxy.group, island.root);

  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2 });
  const composer = new EffectComposer(renderer, target);
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.55, 0.82);
  composer.addPass(new RenderPass(scene, camera)); composer.addPass(bloom); composer.addPass(new OutputPass());

  island.useBakedLight().catch((err) => console.warn('Using live lighting:', err.message));

  let quality = 1, W = 0, H = 0;
  const maxPixels = 2560 * 1440;
  function resize() {
    W = canvas.clientWidth; H = canvas.clientHeight;
    const ratio = Math.min(devicePixelRatio, 1.5, Math.sqrt(maxPixels / (W * H))) * quality;
    renderer.setPixelRatio(ratio); renderer.setSize(W, H, false);
    composer.setPixelRatio(ratio); composer.setSize(W, H);
    bloom.setSize((W * ratio) / 2, (H * ratio) / 2); // glow is blurry anyway: half size looks the same
  }
  new ResizeObserver(resize).observe(canvas);

  // ---- Labels --------------------------------------------------------------
  const labels = new Map();
  const v = new THREE.Vector3();
  function makeLabel(n) {
    const el = document.createElement('div');
    el.className = n.hub ? 'tag hub' : 'tag';
    el.style.setProperty('--c', CATS[n.cat].color);
    // "Parent: Page" is long and the same on every page inside it, so the map shows only the page's own name.
const parent = n.title.length > 34 && [...galaxy.nodes.values()].filter((o) => !o.hub && n.title.startsWith(`${o.title}: `)).sort((a, b) => b.title.length - a.title.length)[0];
    const name = parent ? n.title.slice(parent.title.length + 2) : n.title;
    el.textContent = name.length > 46 ? `${name.slice(0, 44).trimEnd()}…` : name;
    labelLayer.append(el);
    return { el, text: n.title, cat: n.cat, on: false, w: el.offsetWidth, h: el.offsetHeight };
  }
  function syncLabels() {
    for (const [id, l] of labels) { const n = galaxy.nodes.get(id); if (!n || n.title !== l.text || n.cat !== l.cat) { l.el.remove(); labels.delete(id); } }
    for (const n of galaxy.nodes.values()) if (!labels.has(n.id)) labels.set(n.id, makeLabel(n));
  }
  const REACH = 2.5; // metres an arm can stretch
  const indoors = () => state.view === 'room' || state.view === 'player';
  let busy = false;
  let state = { focus: null, near: new Set(), match: null, hover: null, view: 'map' }, cullAt = 0;
  const screen = new Map();
  function project() {
    const inRoom = indoors();
    for (const n of galaxy.nodes.values()) {
      v.copy(n.pos);
      if (inRoom && !n.hub) { if (!island.bookPosition(n.id, v)) { screen.delete(n.id); continue; } }
      const d = v.distanceTo(camera.position);
      v.project(camera);
      const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
      const r = inRoom ? 0 : (n.size * n.shown * H) / (2 * Math.tan((camera.fov * Math.PI) / 360) * d);
      screen.set(n.id, { x, y, r, d, ok: v.z < 1 && v.z > -1 && x > -40 && x < W + 40 && y > -40 && y < H + 40 && !(inRoom && n.hub) && n.shown > 0.4 });
    }
  }
  function drawLabels(now) {
    if (now > cullAt) {
      cullAt = now + 140;
      const taken = [], order = [];
      for (const n of galaxy.nodes.values()) {
        const s = screen.get(n.id), l = labels.get(n.id); if (!l) continue;
        l.on = false; if (!s?.ok) continue;
        let p = -s.d * 0.01;
        if (n.id === state.focus) p += 100; else if (n.id === state.hover) p += 90; else if (state.match?.has(n.id)) p += 50; else if (state.near.has(n.id)) p += 40; else if (n.hub) p += 20;
        else if (state.focus || state.match || indoors()) continue;
        else if (state.view === 'island' || s.d > 125) continue;
        if (n.hub && (state.focus || state.match) && s.d < 60) continue;
        order.push([p, n, s, l]);
      }
      order.sort((a, b) => b[0] - a[0]);
      for (const [, , s, l] of order) {
        if (taken.length > 26) break;
        const b = [s.x - l.w / 2 - 5, s.y - s.r - l.h - 14, s.x + l.w / 2 + 5, s.y - s.r - 4];
        if (taken.some((t) => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1])) continue;
        taken.push(b); l.on = true;
      }
      for (const [id, l] of labels) { l.el.classList.toggle('on', l.on); l.el.classList.toggle('hot', id === state.focus || id === state.hover); }
    }
    for (const [id, l] of labels) if (l.on) { const s = screen.get(id); if (s) l.el.style.transform = `translate(${(s.x - l.w / 2).toFixed(1)}px,${(s.y - s.r - l.h - 9).toFixed(1)}px)`; }
  }

  // ---- Picking -------------------------------------------------------------
  const ray = new THREE.Raycaster(), pointer = new THREE.Vector2();
  function pick(x, y) {
    ray.setFromCamera(pointer.set((x / W) * 2 - 1, 1 - (y / H) * 2), camera);
    if (indoors()) {
      const walking = state.view === 'player', reach = walking ? REACH : Infinity;
      if (island.books) island.books.boundingSphere = null;
      const book = island.books && ray.intersectObject(island.books)[0], thing = island.thingAt(ray.ray, reach, !walking), far = book ? book.distance / SCALE : Infinity;
      const who = !walking && meAt(ray.ray);
      if (who && who < Math.min(far, thing?.d ?? Infinity)) return 'me';
      if (book && far < reach && far <= (thing?.d ?? Infinity)) return island.bookAt(book.instanceId);
      return thing ? `thing:${thing.id}` : null;
    }
    if (meAt(ray.ray) && camera.position.length() < 90) return 'me';
    let best = null, score = 1;
    for (const n of galaxy.nodes.values()) {
      const s = screen.get(n.id); if (!s?.ok) continue;
      const near = Math.hypot(s.x - x, s.y - y) / Math.max(s.r * 1.25, 13);
      if (near < 1) { const k = near * 0.5 + s.d * 0.002; if (k < score) { score = k; best = n.id; } }
    }
    return best;
  }
  const who = new THREE.Box3(), whoAt = new THREE.Vector3();
  function meAt(r) {
    if (!me.body.root.visible) return 0;
    who.min.set(me.p.x - 0.35, me.p.y, me.p.z - 0.35).multiplyScalar(SCALE); who.max.set(me.p.x + 0.35, me.p.y + 1.75, me.p.z + 0.35).multiplyScalar(SCALE);
    return r.intersectBox(who, whoAt) ? Math.max(0.01, whoAt.distanceTo(r.origin) / SCALE) : 0;
  }
  let mouse = null, aimAt = 0;
  canvas.addEventListener('pointermove', (e) => { mouse = [e.offsetX, e.offsetY]; lastMove = performance.now(); });
  canvas.addEventListener('pointerleave', () => { mouse = null; setHover(null); });
  rig.onTap = (e) => { if (state.view !== 'player') on.pick(pick(e.offsetX, e.offsetY)); else if (!rig.locked) on.grab?.(); else if (state.hover) on.pick(state.hover); };
  rig.onUserMove = () => on.move?.();
  function setHover(id) {
    if (id === state.hover) return;
    state.hover = id; canvas.style.cursor = id ? 'pointer' : ''; cullAt = 0; push(); on.aim?.(id);
  }
  const push = () => { galaxy.setFocus({ id: state.focus, near: state.near, match: state.match, hover: galaxy.nodes.has(state.hover) ? state.hover : null }); island.setHot(indoors() ? state.hover : null, state.focus); };

  // ---- Frame loop ----------------------------------------------------------
  let last = performance.now(), due = 0, t = 0, lastMove = 0, focused = document.hasFocus(), raf = 0, bakeShadow = 3, wakeUntil = performance.now() + 9000;
  const stats = { fps: 0, frames: 0, at: last, slow: 0 };
  addEventListener('focus', () => { focused = true; }); addEventListener('blur', () => { focused = false; rig.keys.clear(); });
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const active = now < wakeUntil || rig.busy || rig.keys.size || now - rig.lastTouch < 1800 || now - lastMove < 700;
    const fps = !focused ? FPS.background : active ? FPS.active : now - Math.max(rig.lastTouch, lastMove) > 60000 ? FPS.resting : FPS.idle;
    if (now < due - 2) return;
    due = Math.max(now, due + 1000 / fps);
    const raw = (now - last) / 1000, dt = Math.min(raw, 0.1); last = now; t += dt;

    rig.update(dt);
    const px = renderer.getPixelRatio() * (H / 900) * 2.2;
    const dist = camera.position.length();
    brain.material.uniforms.time.value = stars.material.uniforms.time.value = t;
    brain.material.uniforms.px.value = px; stars.material.uniforms.px.value = renderer.getPixelRatio();
    day.update(dt, now, camera, state.view === 'map'); island.setSun(day.u.sun.value, day.u.gold.value); island.setEvening(day.aimSun < 0.5);
    stars.material.uniforms.dim.value = 1 - day.u.show.value * day.u.sun.value * 0.97;
    const form = brain.material.uniforms.form;
    form.value += (1 - form.value) * (1 - Math.exp(-dt * 1.5));
    const wantLevel = (state.view === 'map' ? THREE.MathUtils.clamp((dist - 60) / 150, 0.22, 1) : 0.16 * (1 - day.u.sun.value * 0.7)) * (state.focus || state.match ? 0.55 : 1);
    brain.material.uniforms.level.value += (wantLevel - brain.material.uniforms.level.value) * (1 - Math.exp(-dt * 3));
    galaxy.update(dt, px, camera.position, state.view === 'island' ? 40 : 0, indoors()); island.update(dt, t, px, camera);
    if (bakeShadow > 0) { bakeShadow--; renderer.shadowMap.needsUpdate = true; }
    composer.render(dt);
    project();
    if (state.view === 'player') { if (now > aimAt) { aimAt = now + 70; setHover(busy || rig.busy || me.seated ? null : pick(W / 2, H / 2)); } }
    else if (mouse && !rig.busy && now - lastMove < 400) setHover(pick(...mouse));
    drawLabels(now);

    stats.frames++;
    if (now - stats.at > 1000) {
      stats.fps = Math.round((stats.frames * 1000) / (now - stats.at)); stats.frames = 0; stats.at = now;
      // If this machine cannot keep up, trade sharpness for smoothness.
      if (focused && active && now > 6000) { stats.slow = stats.fps < 42 ? stats.slow + 1 : 0; if (stats.slow >= 3 && quality > 0.6) { quality -= 0.15; stats.slow = 0; resize(); } }
    }
  }
  let awake = true;
  const pace = () => { cancelAnimationFrame(raf); if (awake && !document.hidden) { last = due = performance.now(); raf = requestAnimationFrame(frame); } };
  document.addEventListener('visibilitychange', pace);
  raf = requestAnimationFrame(frame);

  // ---- Views ---------------------------------------------------------------
  const vec = (...a) => new THREE.Vector3(...a);
  const views = {
    map: () => ({ t: vec(0, 6, 0), r: 196, th: rig.now.th, ph: 1.4 }),
    island: () => ({ t: vec(0, 0.5, 0), r: 52, th: 0.72, ph: 1.1, fov: 42 }),
    room: () => ({ t: vec(3.1, 1.62, 2.7).multiplyScalar(SCALE), r: 0.12, th: 0.93, ph: 1.6, fov: 66, room: island.room }),
    player: () => { me.takeOver(); return { t: me.eye.clone(), r: 0.12, th: me.yaw + Math.PI, ph: 1.6, fov: 68, player: me }; },
  };
  function enter(view) {
    state.view = labelLayer.dataset.view = view; busy = false;
    if (view !== 'player') me.letGo();
    me.stayHome = view === 'room'; island.marks = view === 'player';
  }
  return {
    rig, stats, renderer, scene,
    setAwake(v) { if (v !== awake) { awake = v; pace(); } },
    get view() { return state.view; },
    setNotes(notes, links) { galaxy.setData(notes, links); island.setNotes(notes); syncLabels(); bakeShadow = 2; cullAt = 0; wakeUntil = performance.now() + 3000; },
    show(view, seconds = 2.4) { enter(view); rig.autoSpin = !indoors(); rig.flyTo(views[view](), seconds); setHover(null); push(); cullAt = 0; },
    flyToNode(id, seconds) {
      const n = galaxy.nodes.get(id); if (!n) return;
      enter('map'); rig.autoSpin = true;
      rig.flyTo({ t: n.to.clone(), r: n.hub ? 46 : 27, th: Math.atan2(n.to.x, n.to.z) + 0.35, ph: 1.28 }, seconds ?? 2.1);
      push();
    },
    focus(id, near, match) { state.focus = id; state.near = near || new Set(); state.match = match || null; cullAt = 0; push(); rig.touch(); },
    me, island, galaxy, day,
    /** How the person looks, and whether the light follows the clock. */
    setLooks({ skin, hair, hoodie, light }) { me.body.setLooks({ skin, hair, hoodie }); day.mode = light; rig.touch(); wakeUntil = performance.now() + 2500; },
    /** Hands are full: reading a note or using the computer. */
    set busy(v) { busy = v; if (v) setHover(null); },
    get aim() { return state.hover; },
    get lampsOn() { return island.lampsOn; }, set lampsOn(v) { island.lampsOn = v; rig.touch(); },
    splash() { island.splash(); rig.touch(); },
    hop(v) { me.hop(v); rig.touch(); },
    /** Asks the wandering person to go and do something. */
    send(pose) { me.visit(pose); rig.touch(); },
    sit(where) {
      const s = where === 'computer' ? island.chair : island.armchair; me.sit(s, where === 'computer' ? 'type' : 'read');
      if (where === 'computer') rig.aim(0, 1.6, 50); else rig.aim(s.yaw + Math.PI, 1.7, 68);
    },
    stand() { me.stand(); rig.zoom(68); },
    intro() { brain.material.uniforms.form.value = calm ? 1 : 0; Object.assign(rig.now, { r: 420, th: -1.1, ph: 1.15 }); rig.flyTo({ ...views.map(), th: 0.98 }, 5.2); },
  };
}
