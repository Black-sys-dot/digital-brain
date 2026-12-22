import assert from 'node:assert/strict';
import test from 'node:test';
import { createWalk } from '../src/scene/walk.js';

// A small house on a round island: walls all round, one gap in the front wall.
const solids = [{ x: 0, z: -3, w: 4, d: 0.05 }, { x: -4, z: 0, w: 0.05, d: 3 }, { x: 4, z: 0, w: 0.05, d: 3 }, { x: -1.5, z: 3, w: 2.5, d: 0.05 }, { x: 3.6, z: 3, w: 0.4, d: 0.05 }, { x: 0, z: 0, w: 1, d: 0.5 }, { x: 2, z: -1.5, r: 0.5 }];
const walk = createWalk({ rim: () => 8, height: () => 0, solids });

test('you slide along furniture and never end up inside it', () => {
  const p = { x: 0.2, z: 1.5 };
  for (let i = 0; i < 200; i++) walk.move(p, 0.03, -0.05);
  assert.ok(walk.free(p.x, p.z)); assert.ok(p.x > 1.2, 'moved sideways past the table');
});

test('nothing gets you through a wall or off the island', () => {
  let seed = 7; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const inside = { x: -2, z: -2 };
  for (let i = 0; i < 4000; i++) { walk.move(inside, -0.4 * rand(), (rand() - 0.6) * 0.5); assert.ok(inside.x > -4 && inside.z > -3); }
  const out = { x: 6, z: 0 };
  for (let i = 0; i < 4000; i++) { const a = rand() * 6.283; walk.move(out, Math.cos(a) * 0.5 + 0.1, Math.sin(a) * 0.5); assert.ok(Math.hypot(out.x, out.z) <= 8); assert.ok(walk.free(out.x, out.z)); }
});

test('a walk from the room to the garden goes through the door', () => {
  const from = { x: -3, z: -2 }, steps = walk.path(from, { x: 0, z: 6 });
  let here = { ...from }, crossed = null;
  for (const s of steps) {
    for (let i = 1; i <= 50; i++) { const x = here.x + ((s.x - here.x) * i) / 50, z = here.z + ((s.z - here.z) * i) / 50; assert.ok(walk.free(x, z), `blocked at ${x.toFixed(2)}, ${z.toFixed(2)}`); if (crossed === null && z >= 3) crossed = x; }
    here = s;
  }
  assert.ok(crossed > 1 && crossed < 3.2); assert.ok(Math.hypot(here.x, here.z - 6) < 0.3);
});
