// The floating island and study. Built in metres, then scaled up. Static parts are merged per
// material, and the shadow map is drawn once, so the whole place costs about a dozen draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CATS, hash } from '../graph.js';
import { createGarden } from './garden.js';
import { createMe } from './me.js';
import { rng } from './sky.js';
import { createWalk } from './walk.js';

export const SCALE = 2.4;
const W = 4.2, D = 3.4, H = 3.3; // half width, half depth, height of the house

function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
const herringbone = () => canvasTexture(512, 512, (g, w) => {
  const rand = rng(3), tones = ['#b5713a', '#a8642f', '#c17f45', '#985827', '#b97a40'];
  const L = 128, B = 32; g.fillStyle = '#5d3417'; g.fillRect(0, 0, w, w);
  const plank = (x, y, a, b) => {
    for (const ox of [-w, 0, w]) for (const oy of [-w, 0, w]) {
      g.fillRect(x + ox + 1, y + oy + 1, a - 2, b - 2);
    }
  };
  for (let row = -4; row < 20; row++) for (let k = -2; k < 4; k++) {
    g.fillStyle = tones[(rand() * tones.length) | 0];
    plank(k * L * 2 + row * B, row * B, L, B);
    g.fillStyle = tones[(rand() * tones.length) | 0];
    plank(k * L * 2 + row * B + L, row * B - L + B, B, L);
  }
  g.globalAlpha = 0.07; g.fillStyle = '#2a1206';
  for (let i = 0; i < 900; i++) g.fillRect(rand() * w, rand() * w, 12 + rand() * 50, 1);
}, [2.6, 2.1]);
const rugArt = () => canvasTexture(512, 320, (g, w, h) => {
  g.fillStyle = '#1b1f3f'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#b3263c'; g.fillRect(16, 16, w - 32, h - 32);
  g.fillStyle = '#f1d9b0'; for (let x = 30; x < w - 20; x += 24) for (const y of [30, h - 30]) { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); }
  for (let y = 54; y < h - 40; y += 24) for (const x of [30, w - 30]) { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); }
  g.fillStyle = '#7d1430'; g.fillRect(48, 48, w - 96, h - 96);
  const dia = (x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r * 1.25, y); g.lineTo(x, y + r); g.lineTo(x - r * 1.25, y); g.fill(); };
  for (const x of [130, 256, 382]) { dia(x, 160, 84, '#1f2a5c'); dia(x, 160, 62, '#e0793a'); dia(x, 160, 40, '#f1d9b0'); dia(x, 160, 22, '#b3263c'); }
});
// The left screen lists your real notes, the right one draws a small brain.
function drawNotes(g, w, h, notes) {
  g.globalAlpha = 1; g.fillStyle = '#080c1c'; g.fillRect(0, 0, w, h); g.fillStyle = '#121931'; g.fillRect(0, 0, w, 40);
  g.fillStyle = '#e6eaff'; g.font = '600 21px "Oxanium Variable", sans-serif'; g.fillText('My notes', 18, 27); g.fillStyle = '#8f9ac4'; g.textAlign = 'right'; g.fillText(String(notes.length), w - 18, 27); g.textAlign = 'left';
  g.font = '500 17px "Figtree Variable", sans-serif';
  [...notes].sort((a, b) => b.created.localeCompare(a.created)).slice(0, 8).forEach((n, i) => {
    const y = 66 + i * 28; g.fillStyle = CATS[n.category].color; g.beginPath(); g.arc(25, y - 6, 5, 0, 7); g.fill();
    g.fillStyle = '#c9d2f5'; g.fillText(n.title.length > 46 ? `${n.title.slice(0, 44)}…` : n.title, 42, y);
  });
}
const screenArt = (kind) => canvasTexture(512, 288, (g, w, h) => {
  const rand = rng(kind + 20); g.fillStyle = '#060a18'; g.fillRect(0, 0, w, h);
  if (kind === 0) drawNotes(g, w, h, []);
  else {
    const p = Array.from({ length: 46 }, () => [w / 2 + (rand() - 0.5) * 420 * rand(), h / 2 + (rand() - 0.5) * 250 * rand()]);
    g.strokeStyle = '#4f7fd9'; g.globalAlpha = 0.45;
    p.forEach((a, i) => p.slice(i + 1).forEach((b) => { if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 64) { g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); } }));
    g.globalAlpha = 1; const cs = Object.values(CATS); p.forEach((a, i) => { g.fillStyle = cs[i % 6].color; g.beginPath(); g.arc(...a, 3 + (i % 5), 0, 7); g.fill(); });
  }
});

export function createIsland({ calm } = {}) {
  const group = new THREE.Group(); group.scale.setScalar(SCALE);
  const rand = rng(42);
  const matte = [], glow = [];
  const solids = [], block = (x, z, r) => solids.push({ x, z, r }), blockBox = (x, z, w, d) => solids.push({ x, z, w, d }); // what feet go around
  const tmp = new THREE.Object3D(), col = new THREE.Color();

  function put(bucket, g, color, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1], boost = 1) {
    g = g.index ? g.toNonIndexed() : g.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    tmp.position.set(...p); tmp.rotation.set(...r); tmp.scale.set(...(typeof s === 'number' ? [s, s, s] : s)); tmp.updateMatrix();
    g.applyMatrix4(tmp.matrix);
    if (!g.attributes.color) {
      const n = g.attributes.position.count, a = new Float32Array(n * 3);
      col.set(color).multiplyScalar(boost); for (let i = 0; i < n; i++) col.toArray(a, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    }
    bucket.push(g);
  }
  const boxG = new THREE.BoxGeometry(1, 1, 1);
  const box = (c, x, y, z, w, h, d, r = [0, 0, 0]) => put(matte, boxG, c, [x, y, z], r, [w, h, d]);
  const lit = (c, k, x, y, z, w, h, d, r = [0, 0, 0]) => put(glow, boxG, c, [x, y, z], r, [w, h, d], k);
  const cyl = (c, x, y, z, a, b, h, n = 16, r = [0, 0, 0]) => put(matte, new THREE.CylinderGeometry(a, b, h, n), c, [x, y, z], r);
  const ball = (c, x, y, z, s, n = 1) => put(matte, new THREE.IcosahedronGeometry(1, n), c, [x, y, z], [rand() * 3, rand() * 3, 0], s);

  // --- Land -----------------------------------------------------------------
  const edge = (a) => 8.2 + 0.7 * Math.sin(a * 3 + 1) + 0.45 * Math.sin(a * 5 + 2.2) + 0.25 * Math.sin(a * 9);
  const ground = (x, z) => {
    const r = Math.hypot(x, z), k = THREE.MathUtils.smoothstep(r, 5.6, 7.4);
    return -0.12 + k * (0.16 * Math.sin(x * 1.3) + 0.14 * Math.cos(z * 1.7 + x));
  };
  function surface(rings, segs, at, paint) {
    const p = [], c = [];
    const quad = (a, b, d, e) => { for (const q of [a, b, d, b, e, d]) { p.push(...q.v); c.push(q.c.r, q.c.g, q.c.b); } };
    const grid = Array.from({ length: rings + 1 }, (_, i) => Array.from({ length: segs + 1 }, (_, j) => { const v = at(i / rings, ((j % segs) / segs) * Math.PI * 2); return { v, c: paint(i / rings, v) }; }));
    for (let i = 0; i < rings; i++) for (let j = 0; j < segs; j++) quad(grid[i][j], grid[i][j + 1], grid[i + 1][j], grid[i + 1][j + 1]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((p.length / 3) * 2), 2));
    g.computeVertexNormals();
    matte.push(g);
  }
  const greens = ['#3f9d4f', '#4bb05a', '#358a4a', '#5bbd5f'].map((c) => new THREE.Color(c));
  surface(16, 84, (t, a) => { const r = Math.sqrt(t) * edge(a), x = Math.cos(a) * r, z = Math.sin(a) * r; return [x, ground(x, z) - (t > 0.97 ? 0.14 : 0), z]; },
    (_t, v) => greens[(hash(v.join()) * 4) | 0]);
  const rock = ['#7a5238', '#8d6243', '#69442f', '#9b7150'].map((c) => new THREE.Color(c)), moss = new THREE.Color('#2f7a43');
  surface(13, 84, (t, a) => {
    const lump = 1 + 0.2 * Math.sin(a * 4 + t * 7) * t + 0.13 * Math.sin(a * 11 - t * 13) * Math.min(1, t * 5);
    const r = edge(a) * (1 - t) ** 0.72 * (t ? lump : 1) * (1 + 0.05 * Math.sin(Math.min(t * 9, 3)));
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    return [x + t * t * 0.8, (t ? 0 : ground(x, z) - 0.14) - t ** 0.92 * 9.6 - (t ? 0.45 * hash(`${a.toFixed(3)}${t}`) : 0), z];
  }, (t, v) => (t < 0.07 + 0.09 * hash(`m${v[0]}`) ? moss : rock[(hash(v.join()) * 4) | 0]));

  // --- House ----------------------------------------------------------------
  const ink = '#14161d', wood = '#a7672f', dark = '#6c3f1d', navy = '#22304f';
  box(dark, 0, -0.1, 0, W * 2 + 0.5, 0.3, D * 2 + 0.5);
  for (const x of [-W, W]) for (const z of [-D, D]) box(ink, x, H / 2, z, 0.15, H, 0.15);
  box(ink, 0.6, H / 2, D, 0.09, H, 0.09); box(ink, W, H / 2, 0, 0.09, H, 0.09);
  for (const z of [-D, D]) box(ink, 0, H, z, W * 2 + 0.15, 0.15, 0.15);
  for (const x of [-W, -1.4, 1.4, W]) box(ink, x, H, 0, x === -W || x === W ? 0.15 : 0.09, 0.13, D * 2);
  const wall = '#1d4650';                                         // back wall, with a real window onto the brain
  box(wall, -1.275, H / 2, -D - 0.02, 5.85, H, 0.1); box(wall, 3.8, H / 2, -D - 0.02, 0.8, H, 0.1); box(wall, 2.525, 0.6, -D - 0.02, 1.75, 1.2, 0.1); box(wall, 2.525, 3.0, -D - 0.02, 1.75, 0.6, 0.1);
  box(dark, -W - 0.05, H / 2, 0, 0.1, H, D * 2);                  // shelf wall
  for (let i = 0; i < 4; i++) box(i % 2 ? wood : '#b87838', 1.7, -0.12 - i * 0.13, D + 0.45 + i * 0.36, 1.7, 0.1, 0.38); // steps

  // Window frame
  for (const y of [1.2, 1.95, 2.7]) box(ink, 2.525, y, -D + 0.02, 1.83, y === 1.95 ? 0.05 : 0.09, 0.14);
  for (const x of [1.65, 2.525, 3.4]) box(ink, x, 1.95, -D + 0.02, x === 2.525 ? 0.05 : 0.09, 1.5, 0.14);

  // Shelf: six columns, one for each category
  const colW = (D * 2 - 0.3) / 6, rowH = 0.72, depth = 0.42;
  const cats = Object.keys(CATS), colZ = (i) => -D + 0.15 + colW * (i + 0.5);
  for (let i = 0; i <= 6; i++) box(wood, -W + depth / 2, 1.55, -D + 0.15 + colW * i, depth, 3, 0.05);
  for (let r = 0; r <= 4; r++) box('#b87838', -W + depth / 2, 0.14 + r * rowH, 0, depth, 0.05, D * 2 - 0.25);
  cats.forEach((c, i) => lit(CATS[c].color, 1.3, -W + depth, 0.14 + 4 * rowH + 0.055, colZ(i), 0.03, 0.035, colW * 0.7));

  // Desk, screens and the pegboard above
  box(wood, -0.75, 0.86, -2.72, 4.3, 0.09, 1.05); box(navy, -2.45, 0.42, -2.75, 0.75, 0.8, 0.85); box(navy, 1.0, 0.42, -2.75, 0.75, 0.8, 0.85);
  for (const [x, r] of [[-1.55, 0.12], [-0.05, -0.12]]) { box(ink, x, 1.44, -2.95, 1.32, 0.78, 0.05, [0, r, 0]); box(ink, x, 1.0, -2.95, 0.07, 0.25, 0.05); box(ink, x, 0.92, -2.9, 0.42, 0.02, 0.24); }
  box('#dfe5f2', -0.95, 0.925, -2.42, 0.72, 0.03, 0.2); ball('#dfe5f2', -0.35, 0.93, -2.42, [0.06, 0.03, 0.09]); box('#1c2740', -0.8, 0.912, -2.42, 1.5, 0.012, 0.42);
  cyl('#2fae66', 0.62, 0.99, -2.45, 0.06, 0.045, 0.16); cyl('#f5f2ea', 0.62, 1.08, -2.45, 0.065, 0.065, 0.03);
  box('#133640', -0.75, 2.45, -D + 0.05, 4, 0.95, 0.04); box(wood, -0.75, 3.0, -D + 0.2, 4.1, 0.05, 0.32); lit('#ffd9a0', 1.35, -0.75, 2.965, -D + 0.3, 3.9, 0.02, 0.03);
  put(matte, new THREE.TorusGeometry(0.17, 0.028, 8, 20, Math.PI), '#e8ebf5', [0.65, 2.48, -D + 0.1]); for (const s of [-1, 1]) cyl('#e8ebf5', 0.65 + s * 0.17, 2.43, -D + 0.12, 0.06, 0.06, 0.07, 12, [0, 0, Math.PI / 2]);
  box('#d5a021', -2.3, 2.5, -D + 0.09, 0.2, 0.3, 0.05); lit('#6dffc0', 1.1, -2.3, 2.56, -D + 0.12, 0.13, 0.1, 0.01);
  box('#e6e2d6', -1.7, 2.55, -D + 0.09, 0.42, 0.26, 0.05); lit('#38c6ff', 1.1, -1.6, 2.56, -D + 0.12, 0.12, 0.13, 0.01); box('#c23b3b', -1.8, 2.56, -D + 0.12, 0.1, 0.1, 0.02);
  box('#1f8a60', -1.0, 2.52, -D + 0.09, 0.4, 0.26, 0.03); box(ink, -1.0, 2.52, -D + 0.11, 0.12, 0.12, 0.02); cyl('#d2d8e6', -0.35, 2.5, -D + 0.09, 0.02, 0.02, 0.42, 8, [0, 0, 0.5]); cyl('#e0793a', 0.02, 2.5, -D + 0.09, 0.03, 0.02, 0.36, 8, [0, 0, -0.35]);
  box('#efe3f2', 1.22, 2.38, -D + 0.07, 0.42, 0.62, 0.03); put(matte, new THREE.CircleGeometry(0.14, 24), '#ff4f6d', [1.22, 2.42, -D + 0.095]); put(matte, new THREE.CircleGeometry(0.07, 24), '#ffd23f', [1.22, 2.42, -D + 0.105]);

  // Office chair
  cyl(ink, -0.75, 0.28, -1.85, 0.03, 0.03, 0.4, 8); cyl(ink, -0.75, 0.09, -1.85, 0.28, 0.32, 0.05, 5); box('#2b2f3d', -0.75, 0.5, -1.85, 0.56, 0.1, 0.52); box('#2b2f3d', -0.75, 0.93, -1.6, 0.52, 0.7, 0.08, [0.12, 0, 0]);

  // Workbench with cutting mat and a small build in progress
  const bx = 0.55, bz = 0.35;
  box('#b87838', bx, 0.82, bz, 2.3, 0.1, 1.25); for (const x of [-1, 1]) for (const z of [-0.5, 0.5]) box(ink, bx + x, 0.4, bz + z, 0.08, 0.8, 0.08);
  box('#137a4b', bx, 0.88, bz, 1.25, 0.015, 0.8); for (let i = -4; i <= 4; i++) box('#4fc78a', bx + i * 0.13, 0.889, bz, 0.006, 0.003, 0.76); for (let i = -2; i <= 2; i++) box('#4fc78a', bx, 0.889, bz + i * 0.14, 1.2, 0.003, 0.006);
  box(ink, bx - 0.05, 0.93, bz, 0.34, 0.06, 0.24, [0, 0.4, 0]); box('#f0983a', bx - 0.05, 1.0, bz, 0.22, 0.1, 0.15, [0, 0.4, 0]); lit('#2ff0b0', 2, bx + 0.05, 1.06, bz, 0.03, 0.02, 0.03);
  cyl(ink, bx + 0.85, 0.89, bz - 0.35, 0.13, 0.13, 0.04); cyl(ink, bx + 0.75, 1.15, bz - 0.32, 0.016, 0.016, 0.55, 8, [0, 0, 0.35]); cyl(ink, bx + 0.48, 1.4, bz - 0.24, 0.016, 0.016, 0.42, 8, [0.2, 0, 1.3]); put(matte, new THREE.ConeGeometry(0.13, 0.17, 18, 1, true), ink, [bx + 0.28, 1.38, bz - 0.18], [0, 0, -0.35]); lit('#ffe2ad', 1.6, bx + 0.27, 1.33, bz - 0.18, 0.09, 0.03, 0.09);

  // Reading corner
  const ax = -2.3, az = 1.75;
  box('#d98a5b', ax, 0.36, az, 0.92, 0.26, 0.86, [0, 0.5, 0]); box('#cf7d4d', ax - 0.2, 0.75, az + 0.33, 0.95, 0.75, 0.2, [0.12, 0.5, 0]);
  for (const s of [-1, 1]) box('#c27144', ax + s * 0.44 * Math.cos(0.5), 0.55, az - s * 0.44 * Math.sin(0.5), 0.15, 0.3, 0.85, [0, 0.5, 0]);
  cyl(ink, ax + 1.25, 0.085, az + 0.75, 0.2, 0.22, 0.05); cyl(ink, ax + 1.25, 0.85, az + 0.75, 0.02, 0.02, 1.65, 8); put(glow, new THREE.CylinderGeometry(0.2, 0.32, 0.4, 24, 1, true), '#ffcf91', [ax + 1.25, 1.78, az + 0.75], [0, 0, 0], 1, 0.95);
  cyl('#f5f2ea', ax + 1.0, 0.42, az - 0.3, 0.3, 0.3, 0.04, 24); cyl(ink, ax + 1.0, 0.2, az - 0.3, 0.03, 0.12, 0.42); box('#8f7bff', ax + 0.98, 0.46, az - 0.3, 0.2, 0.04, 0.28, [0, 0.5, 0]); box('#ff5fc8', ax + 1.0, 0.495, az - 0.28, 0.19, 0.03, 0.26, [0, 0.8, 0]);

  // Terrarium cabinet
  box(navy, 3.55, 0.45, 1.6, 0.8, 0.85, 1.5); box(wood, 3.55, 0.9, 1.6, 0.88, 0.06, 1.6); box('#262b38', 3.55, 1.0, 1.75, 0.6, 0.14, 0.95); lit('#fff3b8', 1.3, 3.55, 1.62, 1.75, 0.12, 0.02, 0.8);
  for (let i = 0; i < 9; i++) ball(['#2fae66', '#1f8a50', '#5fd07c'][i % 3], 3.4 + rand() * 0.3, 1.12 + rand() * 0.16, 1.38 + rand() * 0.72, [0.12, 0.07 + rand() * 0.08, 0.12]);
  box(ink, 3.5, 1.06, 1.05, 0.12, 0.26, 0.3); lit('#5fd4ff', 1.4, 3.435, 1.06, 1.05, 0.01, 0.2, 0.24);

  // Pendant lamps
  for (const [x, z] of [[-1.4, 0.4], [1.4, -0.6], [1.4, 1.9]]) { cyl(ink, x, 2.95, z, 0.008, 0.008, 0.7, 6); put(matte, new THREE.CylinderGeometry(0.06, 0.4, 0.14, 28, 1, true), '#d8a13c', [x, 2.6, z]); put(glow, new THREE.SphereGeometry(0.085, 14, 10), '#ffe0a6', [x, 2.54, z], [0, 0, 0], 1, 1.7); }

  // --- Plants ---------------------------------------------------------------
  const leafG = new THREE.SphereGeometry(1, 7, 5);
  function pottedPlant(x, z, s, y = 0) {
    cyl('#e9e4da', x, y + 0.17 * s, z, 0.2 * s, 0.14 * s, 0.34 * s);
    for (let i = 0; i < 11; i++) { const a = i * 2.4, l = 0.22 + rand() * 0.25; put(matte, leafG, ['#2a9a58', '#37b56a', '#1d7d45'][i % 3], [x + Math.cos(a) * l * s, y + (0.55 + rand() * 0.5) * s, z + Math.sin(a) * l * s], [Math.sin(a) * 0.8, -a, -0.75], [0.26 * s, 0.035 * s, 0.1 * s]); }
  }
  pottedPlant(3.6, -2.75, 1.35); pottedPlant(-3.4, 2.85, 1.2); pottedPlant(1.12, -3.0, 0.42, 0.9); pottedPlant(-2.55, -2.9, 0.42, 0.9); pottedPlant(-2.2, -3.2, 0.5, 3.03); pottedPlant(0.6, -3.2, 0.45, 3.03);
  for (let i = 0; i < 26; i++) put(matte, leafG, i % 2 ? '#2fae66' : '#218a4e', [-W + 0.47, 3.05 - i * 0.075, D - 0.12 - 0.07 * Math.sin(i * 1.7)], [0.5, i, 0.4], [0.09, 0.02, 0.055]);

  // Walls, then furniture. The gap at the front right is the way in and out.
  blockBox(0, -D - 0.05, W + 0.1, 0.08); blockBox(-W + 0.1, 0, 0.32, D); blockBox(W, 0, 0.06, D); blockBox(-1.8, D, 2.42, 0.06); block(W, D, 0.1);
  blockBox(-0.75, -2.72, 2.15, 0.52); block(-0.75, -1.85, 0.3); blockBox(0.55, 0.35, 1.15, 0.62); block(-2.3, 1.78, 0.56); block(-1.05, 2.5, 0.2); block(-1.3, 1.45, 0.28);
  blockBox(3.55, 1.6, 0.42, 0.78); block(3.6, -2.75, 0.34); block(-3.4, 2.85, 0.3); block(1.95, -1.9, 0.24); block(6.0, 2.6, 1.15);
  const free = (x, z) => (Math.abs(x) > W + 0.4 || Math.abs(z) > D + 0.4) && !(Math.abs(x - 1.7) < 1.1 && z > 0 && z < D + 2.1) && Math.hypot(x - 6.0, z - 2.6) > 1.45 && Math.hypot(x, z) < edge(Math.atan2(z, x)) - 0.45;
  const spots = (n, f) => { for (let i = 0, t = 0; i < n && t < 4000; t++) { const a = rand() * 6.283, r = 4 + rand() * 5, x = Math.cos(a) * r, z = Math.sin(a) * r; if (free(x, z)) { f(x, ground(x, z), z, i); i++; } } };
  function mushroom(x, y, z, s, c) { if (s > 0.7) block(x, z, 0.26 * s); cyl('#f3ead9', x, y + 0.28 * s, z, 0.09 * s, 0.13 * s, 0.6 * s, 10); put(matte, new THREE.SphereGeometry(1, 18, 9, 0, 6.3, 0, 1.6), c, [x, y + 0.5 * s, z], [0, 0, 0], [0.45 * s, 0.34 * s, 0.45 * s]); for (let i = 0; i < 5; i++) { const a = i * 1.3 + x; ball('#fff6ea', x + Math.cos(a) * 0.27 * s, y + 0.76 * s, z + Math.sin(a) * 0.27 * s, [0.05 * s, 0.03 * s, 0.05 * s]); } }
  mushroom(3.6, ground(3.6, 5.6), 5.6, 1.9, '#9a5cf0'); mushroom(2.95, ground(2.95, 6.3), 6.3, 0.9, '#ff6fb5'); mushroom(-5.4, ground(-5.4, 3.4), 3.4, 1.3, '#ff5a5f'); mushroom(6, ground(6, -2.8), -2.8, 1.6, '#ff6fb5'); mushroom(6.6, ground(6.6, -2), -2, 0.8, '#9a5cf0');
  spots(9, (x, y, z, i) => mushroom(x, y, z, 0.3 + rand() * 0.35, ['#ff5a5f', '#ff6fb5', '#9a5cf0', '#ffb03b'][i % 4]));
  spots(46, (x, y, z) => { const s = 0.22 + rand() * 0.34; if (s > 0.32) block(x, z, s * 0.9); ball(['#2c8f4c', '#37a65a', '#237a40'][(rand() * 3) | 0], x, y + s * 0.5, z, [s * 1.15, s * 0.85, s]); ball('#45b968', x + s * 0.5, y + s * 0.55, z + s * 0.3, s * 0.55); });
  spots(150, (x, y, z) => { const c = ['#ff7fc4', '#fff3f8', '#ffd84d', '#ff6a55', '#b59bff'][(rand() * 5) | 0], h = 0.16 + rand() * 0.22; put(matte, boxG, '#3aa657', [x, y + h / 2, z], [0, rand() * 3, 0], [0.018, h, 0.018]); ball(c, x, y + h, z, [0.075, 0.05, 0.075], 0); });
  spots(11, (x, y, z) => { const s = 0.16 + rand() * 0.25; if (s > 0.28) block(x, z, s * 0.8); put(matte, new THREE.DodecahedronGeometry(1, 0), rand() < 0.5 ? '#8d93a3' : '#a5abb8', [x, y + s * 0.3, z], [rand() * 3, rand() * 3, 0], [s, s * 0.7, s]); });
  for (const [x, z, s] of [[-6.3, -1.6, 1.25], [-5.0, -4.5, 1.55], [0.4, -5.9, 1.2], [5.0, -4.9, 1.4]]) {
    block(x, z, 0.24 * s); const y = ground(x, z); cyl('#80502d', x, y + 0.8 * s, z, 0.1 * s, 0.17 * s, 1.6 * s, 7);
    [[0, 1.95, 0, 0.8], [0.42, 1.65, 0.2, 0.55], [-0.4, 1.7, -0.18, 0.56], [0.05, 2.45, 0.05, 0.52]].forEach(([a, b, c, r], i) => ball(['#2f9b52', '#38ad5d', '#278747', '#4cc070'][i], x + a * s, y + b * s, z + c * s, r * s));
  }

  // --- Assemble -------------------------------------------------------------
  const mk = (geos, mat) => { const m = new THREE.Mesh(mergeGeometries(geos), mat); geos.forEach((g) => g.dispose()); return m; };
  const solid = mk(matte, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, flatShading: false, side: THREE.DoubleSide }));
  solid.castShadow = solid.receiveShadow = true; solid.name = 'solid';
  const lights = mk(glow, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })); lights.name = 'glow';
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, D * 2), new THREE.MeshStandardMaterial({ map: herringbone(), roughness: 0.55 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0.055; floor.receiveShadow = true; floor.name = 'floor';
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(4, 2.5), new THREE.MeshStandardMaterial({ map: rugArt(), roughness: 1 }));
  rug.rotation.x = -Math.PI / 2; rug.position.set(0.4, 0.066, 0.75); rug.receiveShadow = true; rug.name = 'rug';
  group.add(solid, lights, floor, rug);
  const screens = [];
  [[-1.55, 0.12, 0], [-0.05, -0.12, 1]].forEach(([x, r, k]) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 0.7), new THREE.MeshBasicMaterial({ map: screenArt(k), color: new THREE.Color(1.15, 1.15, 1.15) })); m.position.set(x + Math.sin(r) * 0.03, 1.44, -2.95 + 0.03); m.rotation.y = r; group.add(m); screens.push(m); });
  const glass = new THREE.MeshBasicMaterial({ color: '#8fc7ff', transparent: true, opacity: 0.02, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
  const pane = (w, h, x, y, z, ry = 0, rx = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glass); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); group.add(m); };
  pane(W + 0.6, H, -1.8, H / 2, D); pane(D * 2, H, W, H / 2, 0, Math.PI / 2); pane(W * 2, D * 2, 0, H, 0, 0, Math.PI / 2); pane(0.66, 0.6, 3.55, 1.35, 2.24);

  // Pond, stream and waterfalls
  const sun = { value: 0 }, gold = { value: 0 }; // set by the clock, see day.js
  const time = { value: 0 }, splash = { value: -99 };
  const water = new THREE.ShaderMaterial({ uniforms: { time, splash }, vertexShader: 'varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform float time,splash; varying vec2 p; void main(){ float r=length(p); float age=time-splash; float ring=exp(-abs(r-age*.55)*9.)*exp(-age*.9)*step(0.,age); float w=ring*3.*sin((r-age*.55)*40.)+sin(r*13.-time*1.8)*.5+sin(p.x*7.+time)*.3+sin(p.y*9.-time*1.3)*.3; vec3 c=mix(vec3(.02,.17,.36),vec3(.08,.45,.7),smoothstep(-.4,1.1,w)); c+=vec3(.6,.9,1.)*smoothstep(.85,1.05,w)*.5; gl_FragColor=vec4(c,1.); }` });
  const pond = new THREE.Mesh(new THREE.CircleGeometry(1.2, 40), water); pond.rotation.x = -Math.PI / 2; pond.scale.set(1.1, 0.85, 1); pond.position.set(6.0, 0.14, 2.6); group.add(pond);
  const fallMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { time },
    vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform float time; varying vec2 u; float h(float n){return fract(sin(n*91.7)*4375.5);} void main(){ float s=0.; for(float i=0.;i<3.;i++){ float k=floor(u.x*(9.+i*7.)); s+=smoothstep(.45,1.,fract(u.y*(1.4+i*.5)+h(k+i*9.)-(-time)*(.55+.3*h(k+i))))*(.55-.12*i); }
      float e=smoothstep(0.,.12,u.x)*smoothstep(1.,.88,u.x); float a=e*(1.-smoothstep(.35,1.,1.-u.y))*(.55+.45*s); gl_FragColor=vec4(mix(vec3(.1,.5,.85),vec3(.75,.95,1.25),s),a); }` });
  for (const [a, w, len] of [[0.41, 1.25, 8.5], [2.35, 0.85, 7], [-2.0, 0.7, 6.5]]) {
    const g = new THREE.PlaneGeometry(1, 1, 6, 26), p = g.attributes.position, R = edge(a);
    for (let i = 0; i < p.count; i++) { const s = 0.5 - p.getY(i), across = p.getX(i) * w * (1 + s * 0.35); const out = R - 0.75 + Math.min(s * 6, 1) * 0.95 + s * 0.35, y = 0.1 - Math.max(0, s - 0.07) ** 1.15 * len; p.setXYZ(i, Math.cos(a) * out - Math.sin(a) * across, y, Math.sin(a) * out + Math.cos(a) * across); }
    group.add(new THREE.Mesh(g, fallMat));
  }

  // Fireflies
  const ff = 70, fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: ff }, () => { const a = rand() * 6.283, r = 3 + rand() * 6; return [Math.cos(a) * r, 0.3 + rand() * 3.4, Math.sin(a) * r]; }).flat(), 3));
  const px = { value: 1 };
  group.add(new THREE.Points(fg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { time, px, sun },
    vertexShader: 'uniform float time,px; varying float a; void main(){ vec3 p=position; float s=p.x*13.+p.z*7.; p+=vec3(sin(time*.4+s),sin(time*.6+s*2.)*.5,cos(time*.35+s))*.5; a=pow(.5+.5*sin(time*1.4+s*3.),3.); vec4 m=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*m; gl_PointSize=clamp(px*130./-m.z,1.,9.*px); }',
    fragmentShader: 'uniform float sun; varying float a; void main(){ float r=length(gl_PointCoord-.5); gl_FragColor=vec4(vec3(1.9,1.5,.55)*a*(1.-sun*.95)*smoothstep(.5,.05,r),1.); }' })));

  // A little helper robot who hovers by the desk
  const bot = new THREE.Group(); { const g = []; const m2 = []; const B = (b, c, x, y, z, w, h, d, k = 1) => put(b, boxG, c, [x, y, z], [0, 0, 0], [w, h, d], k);
    B(g, '#eef1f8', 0, 0.42, 0, 0.42, 0.32, 0.3); B(g, '#141a2c', 0, 0.42, 0.15, 0.34, 0.22, 0.02); B(g, '#eef1f8', 0, 0.12, 0, 0.3, 0.26, 0.24); for (const s of [-1, 1]) { B(g, '#d5dbea', s * 0.2, 0.12, 0, 0.07, 0.2, 0.1); B(m2, '#5fd4ff', s * 0.08, 0.43, 0.165, 0.07, 0.09, 0.01, 2.2); } B(m2, '#2ff0b0', 0, 0.13, 0.125, 0.08, 0.08, 0.01, 2);
    const s = mk(g, solid.material); s.castShadow = true; bot.add(s, mk(m2, lights.material)); } bot.position.set(1.95, 1.05, -1.9); bot.rotation.y = 0.75; group.add(bot);

  // Lighting: cool moonlight, warm lamps
  const moon = new THREE.DirectionalLight('#c6d4ff', 2.1); moon.position.set(16, 24, 15); moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048); moon.shadow.bias = -0.0006; moon.shadow.normalBias = 0.05;
  Object.assign(moon.shadow.camera, { left: -23, right: 23, top: 23, bottom: -23, near: 2, far: 75 }); moon.target.position.set(0, 0, 0);
  const lamps = [], lamp = { value: 1 }; let lampsOn = true;
  const warm = (x, y, z, k, reach, c = '#ffb566') => { const l = new THREE.PointLight(c, k, reach * SCALE, 1.7); l.position.set(x, y, z); group.add(l); lamps.push([l, k]); };
  warm(-1.4, 2.2, 0.4, 19, 7); warm(1.4, 2.2, 0.6, 22, 8); warm(-0.75, 2.2, -2.2, 9, 4.5, '#ffd2a0'); warm(-1.0, 1.7, 2.4, 6, 4);
  const back = new THREE.DirectionalLight('#b48cff', 0.9); back.position.set(-14, 6, -16);
  const sky = new THREE.HemisphereLight('#8ea2e6', '#5a3f66', 1.15);
  const root = new THREE.Group(); root.add(group, moon, moon.target, sky, back);

  // The light in the pictures is fixed, so switching the lamps off darkens everything inside the house
  // and leaves the screens and shelf strips glowing.
  function dimmable(mat, kind) {
    const code = kind === 'glow' ? 'outgoingLight*=mix(1.,mix(.05,1.,lamp),room*step(outgoingLight.b*1.2,outgoingLight.r)*step(-3.7,vHome.x));' : 
      // The baked moonlight already has the right shadows, so by day it is simply turned into sunlight.
      'outgoingLight*=mix(mix(vec3(1.),mix(vec3(1.85,1.66,1.38),vec3(2.1,1.15,.72),gold),max(sun,gold*.5)),max(mix(vec3(.13,.17,.32),vec3(1.),lamp),sun*mix(vec3(.72,.82,.96),vec3(.9,.6,.45),gold)),room);';
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { lamp, sun, gold });
      s.vertexShader = `varying vec3 vHome;\n${s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\nvHome=(modelMatrix*vec4(transformed,1.)).xyz/${SCALE.toFixed(2)};`)}`;
      s.fragmentShader = `uniform float lamp,sun,gold; varying vec3 vHome;\n${s.fragmentShader.replace('#include <opaque_fragment>', `float room=step(abs(vHome.x),4.22)*step(abs(vHome.z),3.42)*step(0.,vHome.y)*step(vHome.y,3.4); ${code}\n#include <opaque_fragment>`)}`;
    };
    mat.customProgramCacheKey = () => `dim-${kind}`;
    return mat;
  }
  dimmable(lights.material, 'glow');

  // --- Baked light ----------------------------------------------------------
  // Made once with tools/bake.sh. If the files are missing or belong to an older island, the
  // live lights above simply stay in charge.
  async function useBakedLight() {
    const at = (f) => new URL(`light/${f}`, document.baseURI).href;
    const uv = new Uint16Array(await (await fetch(at('solid-uv.bin'))).arrayBuffer());
    if (uv.length !== solid.geometry.attributes.position.count * 2) throw new Error('light map is out of date');
    const load = async (n) => { const t = await new THREE.TextureLoader().loadAsync(at(`${n}.webp`)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
    const [a, b, c] = await Promise.all(['solid', 'floor', 'rug'].map(load));
    solid.geometry.setAttribute('uv1', new THREE.BufferAttribute(uv, 2, true)); a.channel = 1;
    // Light maps are stored at a quarter strength so bright spots survive an 8-bit image.
    const lit3 = (mesh, map, light) => { mesh.material = dimmable(new THREE.MeshBasicMaterial({ map, vertexColors: !map, lightMap: light, lightMapIntensity: 4 * Math.PI, side: THREE.DoubleSide }), 'lit'); mesh.castShadow = mesh.receiveShadow = false; };
    const live = solid.material;
    lit3(solid, null, a); lit3(floor, floor.material.map, b); lit3(rug, rug.material.map, c);
    bot.children[0].material = live; moon.castShadow = false;
  }

  // --- The person, and things to use -----------------------------------------
  const inHouse = (x, z) => Math.abs(x) < W + 0.25 && Math.abs(z) < D + 0.25;
  const walk = createWalk({ rim: (a) => edge(a) - 0.55, height: (x, z) => (inHouse(x, z) ? 0.055 : ground(x, z)), solids });
  const chair = { x: -0.75, z: -1.88, yaw: Math.PI }, armchair = { x: -2.36, z: 1.68, yaw: Math.atan2(-0.479, -0.878) };
  const spot = (x, z, yaw, pose, time, often, inside = true, seat) => ({ ...walk.nearest(x, z), yaw, pose, time, often, inside, seat });
  const haunts = [
    spot(-1.45, -1.5, Math.PI, 'type', 22, 3, true, chair), spot(-2.8, 0.9, armchair.yaw, 'read', 24, 2.4, true, armchair),
    ...[-2.0, -0.5, 0.6].map((z) => spot(-3.3, z, -Math.PI / 2, 'browse', 9, 1)), spot(0.55, 1.3, Math.PI, 'tinker', 14, 2), spot(2.5, -2.8, Math.PI, 'look', 9, 1.2), spot(2.75, 1.75, Math.PI / 2, 'look', 7, 1, false), // not while the room is watched: that is where its camera stands
   
    spot(4.7, 3.9, 2.4, 'look', 11, 0.9, false), spot(0.2, 6.6, 0, 'look', 10, 0.7, false), spot(-6.6, 0.8, -Math.PI / 2, 'look', 10, 0.6, false), spot(6.2, -0.6, Math.PI / 2, 'look', 9, 0.6, false), spot(2.0, -5.6, Math.PI, 'look', 9, 0.4, false),
  ];
  const me = createMe({ walk, spots: haunts, door: { x: 1.7, z: D + 0.5 }, indoors: (q) => Math.abs(q.x) < W && Math.abs(q.z) < D, material: solid.material, scale: SCALE, calm });
  group.add(me.body.root);
  const garden = createGarden({ free: (x, z) => free(x, z) && Math.hypot(x, z) < edge(Math.atan2(z, x)) - 0.55, edge, ground, clear: (x, z, r) => solids.every((s) => (s.r ? Math.hypot(x - s.x, z - s.z) > s.r + r : Math.abs(x - s.x) > s.w + r || Math.abs(z - s.z) > s.d + r)) });
  group.add(garden.group);
  const area = (id, a, b, outside = false) => ({ id, box: new THREE.Box3(new THREE.Vector3(...a), new THREE.Vector3(...b)), outside });
  const things = [
    area('computer', [-2.25, 0.9, -3.2], [0.65, 1.88, -2.2]), area('armchair', [-2.95, 0.1, 1.15], [-1.7, 1.15, 2.45]), area('lamp', [-1.4, 0.1, 2.15], [-0.7, 2.05, 2.85]), area('music', [0.35, 2.2, -3.4], [0.95, 2.8, -3.1]),
    area('bench', [-0.65, 0.75, -0.3], [1.75, 1.5, 1.0]), area('robot', [1.62, 0.95, -2.2], [2.28, 1.75, -1.6]), area('pond', [4.8, -0.2, 1.6], [7.2, 0.35, 3.6], true), area('mushroom', [2.8, -0.1, 4.8], [4.4, 1.7, 6.4], true), area('mushroom', [5.3, -0.1, -3.5], [6.7, 1.45, -2.1], true),
  ];
  // A small light floats over each one while you walk around.
  const marks = new THREE.Points(new THREE.BufferGeometry().setFromPoints(things.map((a) => { const c = a.box.getCenter(new THREE.Vector3()); c.y = a.box.max.y + 0.14; if (a.id === 'computer') c.z = -2.5; return c; })), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { time, px },
    vertexShader: 'uniform float time,px; varying float a; void main(){ vec3 p=position; p.y+=sin(time*1.8+p.x)*.03; vec4 m=modelViewMatrix*vec4(p,1.); float d=-m.z/2.4; a=smoothstep(6.5,3.,d)*smoothstep(.5,1.1,d); gl_Position=projectionMatrix*m; gl_PointSize=clamp(px*26./d,4.,26.*px); }',
    fragmentShader: 'varying float a; void main(){ float r=length(gl_PointCoord-.5); gl_FragColor=vec4(vec3(.35,1.5,1.05)*a*(smoothstep(.5,.0,r)*.35+smoothstep(.16,.1,r)),1.); }' }));
  marks.visible = false; group.add(marks);
  const local = new THREE.Ray(), hitAt = new THREE.Vector3();
  /** The nearest thing a ray points at, and how far away it is in metres. */
  function thingAt(ray, reach = Infinity, inside = false) {
    local.origin.copy(ray.origin).divideScalar(SCALE); local.direction.copy(ray.direction);
    let best = null;
    for (const a of things) { if (inside && a.outside) continue; const h = a.box.containsPoint(local.origin) ? null : local.intersectBox(a.box, hitAt); if (!h) continue; const d = h.distanceTo(local.origin); if (d < reach && (!best || d < best.d)) best = { id: a.id, d }; }
    return best;
  }

  // --- Books: one per note --------------------------------------------------
  let books = null; const slots = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), eu = new THREE.Euler();
  let hot = null, chosen = null;
  function setNotes(notes) {
    garden.grow(notes);
    if (books) { group.remove(books); books.dispose(); }
    slots.length = 0;
    cats.forEach((cat, c) => notes.filter((n) => n.category === cat).slice(0, 28).forEach((n, i) => {
      const row = 3 - ((i / 7) | 0), h = 0.42 + hash(n.id) * 0.16, w = 0.075 + hash(`${n.id}w`) * 0.035;
      slots.push({ id: n.id, x: -W + 0.24, y: 0.165 + row * rowH + h / 2, z: colZ(c) + colW * 0.42 - 0.07 - (i % 7) * 0.128, h, w, tilt: hash(`${n.id}t`) < 0.2 ? 0.12 : 0, out: 0, cat });
    }));
    books = new THREE.InstancedMesh(boxG, new THREE.MeshStandardMaterial({ roughness: 0.6 }), Math.max(1, slots.length));
    books.count = slots.length; books.castShadow = true;
    slots.forEach((b, i) => { col.set(CATS[b.cat].color).offsetHSL((hash(`${b.id}h`) - 0.5) * 0.04, -0.12, -0.1 + (hash(`${b.id}l`) - 0.5) * 0.12); books.setColorAt(i, col); place(b, i); });
    group.add(books);
    const paint = () => { const t = screens[0].material.map; drawNotes(t.image.getContext('2d'), t.image.width, t.image.height, notes); t.needsUpdate = true; };
    paint(); if (!document.fonts.check('600 21px "Oxanium Variable"')) Promise.all([document.fonts.load('600 21px "Oxanium Variable"'), document.fonts.load('500 17px "Figtree Variable"')]).then(paint, () => {});
  }
  function place(b, i) { books.setMatrixAt(i, m.compose(P.set(b.x + b.out * 0.2, b.y, b.z), q.setFromEuler(eu.set(b.tilt, 0, 0)), S.set(0.3, b.h, b.w))); }

  const night = [new THREE.Color('#c6d4ff'), new THREE.Color('#8ea2e6')], noon = [new THREE.Color('#fff0d6'), new THREE.Color('#cfe4ff')], low = new THREE.Color('#ff9a52');
  let evening = null;
  /** The lamps go on at dusk and off in the morning; in between they stay as you leave them. */
  function setSun(s, g) {
    sun.value = s; gold.value = g;
    moon.color.lerpColors(night[0], noon[0], s).lerp(low, g * 0.6); moon.intensity = 2.1 + 0.5 * s; sky.color.lerpColors(night[1], noon[1], s); sky.intensity = 1.15 + 0.3 * s;
  }
  function setEvening(v) { if (v !== evening) { evening = v; lampsOn = v; } }
  return {
    root, garden, setSun, setEvening, setNotes, useBakedLight, me, walk, spots: haunts, thingAt, chair, armchair,
    get lampsOn() { return lampsOn; }, set lampsOn(v) { lampsOn = v; },
    set marks(v) { marks.visible = v; },
    splash() { splash.value = time.value; },
    get books() { return slots.length ? books : null; },
    bookAt: (i) => slots[i]?.id,
    bookPosition(id, out) { const b = slots.find((s) => s.id === id); return b && out.set(b.x + 0.2, b.y + b.h / 2 + 0.06, b.z).multiplyScalar(SCALE); },
    setHot(id, sel) { hot = id; chosen = sel; },
    update(dt, t, pixel, camera) {
      time.value = t; px.value = pixel; me.update(dt, t, camera); garden.update(dt);
      if (Math.abs(lamp.value - (lampsOn ? 1 : 0)) > 0.002) { lamp.value += ((lampsOn ? 1 : 0) - lamp.value) * (1 - Math.exp(-dt * 7)); for (const [l, k] of lamps) l.intensity = k * (0.05 + 0.95 * lamp.value); }
      bot.position.y = 1.05 + Math.sin(t * 1.4) * 0.07; bot.rotation.y = 0.75 + Math.sin(t * 0.5) * 0.35;
      let moved = false;
      slots.forEach((b, i) => { const w = b.id === hot || b.id === chosen ? 1 : 0; if (Math.abs(w - b.out) > 0.002) { b.out += (w - b.out) * (1 - Math.exp(-dt * 10)); place(b, i); moved = true; } });
      if (moved) books.instanceMatrix.needsUpdate = true;
    },
    room: { min: new THREE.Vector3(-3.2, 1.0, -1.9).multiplyScalar(SCALE), max: new THREE.Vector3(3.9, 2.6, 3.2).multiplyScalar(SCALE) },
  };
}
