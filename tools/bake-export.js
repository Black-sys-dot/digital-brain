// Builds the island without a screen and writes its geometry for Blender to light.
import fs from 'node:fs';

const noop = new Proxy(() => noop, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : noop), set: () => true });
globalThis.document = { createElement: () => ({ getContext: () => noop }) };
const { createIsland } = await import('../src/scene/island.js');
const { root } = createIsland();

const result = (() => {
  const b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
  const get = (n) => root.getObjectByName(n), meshes = {};
  for (const n of ['solid', 'glow']) { const g = get(n).geometry; meshes[n] = { p: b64(g.attributes.position.array), c: b64(g.attributes.color.array) }; }
  for (const [n, flat] of [['floor', [0.42, 0.17, 0.06]], ['rug', [0.3, 0.04, 0.06]]]) {
    const m = get(n), g = m.geometry.toNonIndexed(); m.updateMatrix(); g.applyMatrix4(m.matrix);
    meshes[n] = { p: b64(g.attributes.position.array), uv: b64(new Float32Array(g.attributes.uv.array)), flat };
  }
  return { meshes, sky: [0.075, 0.09, 0.21], lights: [
    { kind: 'sun', at: [16, 24, 15], color: [0.62, 0.72, 1], energy: 1.75 }, { kind: 'sun', at: [-14, 6, -16], color: [0.55, 0.32, 1], energy: 0.8 },
    ...[[-1.4, 0.4], [1.4, -0.6], [1.4, 1.9]].map(([x, z]) => ({ kind: 'point', at: [x, 2.44, z], color: [1, 0.56, 0.22], energy: 84, size: 0.09 })),
    { kind: 'point', at: [-1.05, 1.76, 2.5], color: [1, 0.6, 0.28], energy: 44, size: 0.08 }, { kind: 'point', at: [0.8, 1.27, 0.17], color: [1, 0.72, 0.42], energy: 9, size: 0.05 },
  ] };
})();
fs.writeFileSync(process.argv[2], JSON.stringify(result));
