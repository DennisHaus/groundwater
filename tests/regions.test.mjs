import test from 'node:test';
import assert from 'node:assert/strict';
import { regions, feeders, isolines } from '../src/regions.js';
import { toDWG } from '../src/dwg.js';

test('areas keep their size and their neighbours do not overlap', () => {
  const nx = 30, ny = 20, label = new Int32Array(nx * ny).fill(-1);
  for (let j = 4; j < 16; j++) for (let i = 4; i < 26; i++) label[i + j * nx] = i < 15 ? 0 : 7;
  const { fine, lines } = regions(label, nx, ny, 4), n = (l) => fine.reduce((a, v) => a + (v === l), 0) / 16;
  assert.ok(Math.abs(n(0) / 132 - 1) < 0.06 && Math.abs(n(7) / 132 - 1) < 0.06 && lines.length > 100);
});
test('single cells stay visible', () => { const l = new Int32Array(100).fill(-1); l[45] = 3; assert.ok(regions(l, 10, 10, 4).fine.some((v) => v === 3)); });
test('every cell belongs to the first spring on its way', () => {
  // 0 → 1 → 2 → 3 → out, springs in 1 and 3
  const l = feeders(Int32Array.of(1, 2, 3, -1), Int32Array.of(0, 1, 2, 3), [{ cell: 1, id: 5 }, { cell: 3, id: 9 }]);
  assert.deepEqual([...l], [5, 5, 9, 9]);
});
test('isolines lie at the level', () => { const f = Float32Array.from({ length: 25 }, (_, c) => c % 5); for (const [i, v] of isolines(f, 5, 5, 1.25).entries()) if (i % 2 === 0) assert.ok(Math.abs(v - 1.75) < 1e-6); });
test('DWG: a file of the 2004 format', async () => {
  const b = await toDWG({ layers: { Terrain: [1, 2, 3] }, lines: [{ layer: 'Terrain', points: [[0, 0], [10, 5]] }], fills: [{ layer: 'Terrain', points: [[0, 0], [10, 0], [10, 5]] }], texts: [{ layer: 'Terrain', x: 0, y: 0, h: 2, text: 'A' }] });
  assert.equal(String.fromCharCode(...b.slice(0, 6)), 'AC1018');
});
