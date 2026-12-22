// Where feet can go, in metres on the island. Pure functions, so it can be tested without 3D.
const CELL = 0.2, HALF = 48, N = HALF * 2 + 1; // a grid 19 m across

/** solids: { x, z, r } round, or { x, z, w, d } a box given by its half sizes. rim(angle): how far out the land goes. */
export function createWalk({ rim, height, solids, body = 0.24 }) {
  // How far (x, z) is inside something, and which way is out.
  function hit(s, x, z) {
    if (s.r !== undefined) {
      const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz) || 1e-6, deep = s.r + body - d;
      return deep > 0 ? [deep, dx / d, dz / d] : null;
    }
    const dx = x - s.x, dz = z - s.z, ox = Math.abs(dx) - s.w, oz = Math.abs(dz) - s.d;
    if (ox >= body || oz >= body) return null;
    if (ox > 0 && oz > 0) { const d = Math.hypot(ox, oz); return d < body ? [body - d, (Math.sign(dx) * ox) / d, (Math.sign(dz) * oz) / d] : null; }
    return ox > oz ? [body - ox, Math.sign(dx) || 1, 0] : [body - oz, 0, Math.sign(dz) || 1];
  }
  const onLand = (x, z) => Math.hypot(x, z) < rim(Math.atan2(z, x));
  const free = (x, z) => onLand(x, z) && !solids.some((s) => hit(s, x, z));

  /** Moves a body, sliding along whatever is in the way. */
  function move(p, dx, dz) {
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.08));
    for (let i = 0; i < steps; i++) {
      let x = p.x + dx / steps, z = p.z + dz / steps;
      for (let k = 0; k < 4; k++) for (const s of solids) { const h = hit(s, x, z); if (h) { x += h[1] * (h[0] + 1e-4); z += h[2] * (h[0] + 1e-4); } }
      const a = Math.atan2(z, x), most = rim(a) - 1e-3, r = Math.hypot(x, z);
      if (r > most) { x = Math.cos(a) * most; z = Math.sin(a) * most; }
      if (!free(x, z)) return p;
      p.x = x; p.z = z;
    }
    return p;
  }

  const open = new Uint8Array(N * N);
  const at = (i) => (i - HALF) * CELL, cell = (v) => Math.max(0, Math.min(N - 1, Math.round(v / CELL) + HALF));
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) open[j * N + i] = free(at(i), at(j)) ? 1 : 0;

  // Only ground you can really get to counts, so nobody is ever sent to a closed-off pocket.
  const start = cell(1.9) * N + cell(2.4), reach = new Uint8Array(N * N), todo = [start]; reach[start] = open[start];
  while (todo.length) { const c = todo.pop(); for (const n of [c - 1, c + 1, c - N, c + N]) if (open[n] && !reach[n]) { reach[n] = 1; todo.push(n); } }

  function nearest(x, z) {
    let best = null, d = 1e9;
    for (let c = 0; c < reach.length; c++) if (reach[c]) { const q = { x: at(c % N), z: at((c / N) | 0) }, e = Math.hypot(q.x - x, q.z - z); if (e < d) { d = e; best = q; } }
    return best;
  }
  function clear(a, b) {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.1);
    for (let i = 1; i < n; i++) if (!free(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false;
    return true;
  }
  /** Shortest walk from a to b (A*), then straightened. Returns the corners to walk to. */
  function path(from, to) {
    const a = nearest(from.x, from.z), b = nearest(to.x, to.z), s = cell(a.z) * N + cell(a.x), g = cell(b.z) * N + cell(b.x);
    const cost = new Float32Array(N * N).fill(Infinity), came = new Int32Array(N * N).fill(-1), heap = [[0, s]];
    const far = (c) => Math.hypot((c % N) - (g % N), ((c / N) | 0) - ((g / N) | 0));
    const push = (e) => { let i = heap.push(e) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; for (let i = 0; ;) { let k = i * 2 + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++; if (heap[i][0] <= heap[k][0]) break; [heap[i], heap[k]] = [heap[k], heap[i]]; i = k; } } return top; };
    cost[s] = 0;
    while (heap.length) {
      const c = pop()[1]; if (c === g) break;
      for (const [di, dj, w] of [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]]) {
        const n = c + di + dj * N; if (!reach[n] || !reach[c + di] || !reach[c + dj * N]) continue;
        if (cost[c] + w < cost[n]) { cost[n] = cost[c] + w; came[n] = c; push([cost[n] + far(n), n]); }
      }
    }
    if (cost[g] === Infinity) return [];
    const cells = []; for (let c = g; c !== -1; c = came[c]) cells.unshift({ x: at(c % N), z: at((c / N) | 0) });
    const out = []; let here = { x: from.x, z: from.z }, i = 0;
    while (i < cells.length - 1) { let k = cells.length - 1; while (k > i + 1 && !clear(here, cells[k])) k--; here = cells[k]; out.push(here); i = k; }
    return out.length ? out : [b];
  }
  return { free, move, path, nearest, height, get size() { return reach.reduce((n, v) => n + v, 0) * CELL * CELL; } };
}
