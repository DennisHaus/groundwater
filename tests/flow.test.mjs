import test from 'node:test';
import assert from 'node:assert/strict';
import { surfaceFlow, catchments, allSheds, borders, channels, slopeLines, underground, groundPath, snap, wayDown } from '../src/flow.js';
import { shapes, KIND } from '../src/detail.js';

// Two valleys side by side, both falling to y = 0, with the divide at x = 500.
const nx = 200, ny = 160, dx = 5, z = new Float64Array(nx * ny), inside = new Uint8Array(nx * ny).fill(1);
for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = (i + 0.5) * dx, y = (j + 0.5) * dx; z[i + j * nx] = 0.2 * y + 0.15 * Math.abs(Math.abs(x - 502.5) - 250); }
const f = surfaceFlow({ nx, ny, dx, z, inside });

test('the divide between two valleys lies where it is in the terrain', () => {
  const s = [{ cell: snap(f, 250, 40, 20), id: 0 }, { cell: snap(f, 750, 40, 20), id: 1 }], l = catchments(f, s); let wrong = 0, n = 0;
  for (let j = 60; j < ny - 1; j++) for (let i = 4; i < nx - 4; i++) { const x = (i + 0.5) * dx; if (Math.abs(x - 502.5) < 2 * dx) continue; n++; if (l[i + j * nx] !== (x < 500 ? 0 : 1)) wrong++; }
  console.log(`  ${wrong} of ${n} cells on the wrong side`); assert.ok(wrong / n < 0.01);
  assert.ok(borders(l, nx, ny).length > 400);
});
test('area is conserved and channels lead to the edge', () => {
  let out = 0; for (const c of f.order) if (f.to[c] < 0) out += f.area[c]; assert.ok(Math.abs(out / (nx * ny * 25) - 1) < 1e-4);
  const c = channels(f, 2e4); assert.ok(c.x.length > 50);
  for (let i = 0; i < c.x.length; i++) { let k = i, n = 0; while (c.next[k] >= 0 && n < 5000) { k = c.next[k]; n++; } assert.ok(n < 5000 && c.y[k] < 40); }
  assert.ok(slopeLines(f, inside, 40).length > 400 && allSheds(f, 5e4).some((v) => v >= 1) && wayDown(f, 100 * nx + 50).length > 20);
});
test('groundwater follows the fall of the water table, not the eight directions of the grid', () => {
  // Plane falling at 25° to the grid: a straight way.
  const n = 40, d = 50, h = new Float64Array(n * n), a = (25 * Math.PI) / 180, all = new Uint8Array(n * n).fill(1); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[i + j * n] = -0.1 * ((i + 0.5) * d * Math.cos(a) + (j + 0.5) * d * Math.sin(a));
  const p = groundPath(h, all, n, n, d, 200, 500).at(-1); assert.ok(Math.abs(Math.atan2(p[1] - 500, p[0] - 200) - a) < 0.01);
  const src = { x: 1500, y: 1100, id: 4 }, u = underground(h, all, n, n, d, [src], 5); let wrong = 0, m = 0;
  for (let c = 0; c < u.label.length; c++) { const x = ((c % u.nx) + 0.5) * u.dx, y = (Math.floor(c / u.nx) + 0.5) * u.dx, along = (src.x - x) * Math.cos(a) + (src.y - y) * Math.sin(a), off = Math.abs(-(src.x - x) * Math.sin(a) + (src.y - y) * Math.cos(a)); if (along < 40 || Math.abs(off - 27.5) < 12) continue; m++; if ((u.label[c] === 4) !== off < 27.5) wrong++; }
  console.log(`  ${wrong} of ${m} cells wrong`); assert.ok(wrong / m < 0.01);
});
test('terraces become level strips with walls, a ditch has its depth, a basin its floor', () => {
  const base = (x, y) => 0.3 * x, sq = [[10, 10], [110, 10], [110, 110], [10, 110]];
  const t = shapes([{ type: 'terraces', points: sq, spacing: 15 }], base, 0.5); let flat = 0, n = 0; for (let x = 20; x < 100; x += 0.5) { const g = (base(x + 0.25, 60) + t.at(x + 0.25, 60)[0] - base(x, 60) - t.at(x, 60)[0]) / 0.25; n++; if (Math.abs(g) < 0.03) flat++; }
  assert.ok(flat / n > 0.8 && [...Array(200)].some((_, i) => t.at(20 + i * 0.4, 60)[1] === KIND.wall));
  const d = shapes([{ type: 'ditch', points: [[0, 50], [100, 50]], depth: 1.5 }], base); assert.ok(Math.abs(d.at(50, 50)[0] + 1.5) < 0.01 && d.at(50, 54)[0] === 0 && d.touches(40, 48, 52, 60) && !d.touches(40, 60, 50, 70));
  const plain = (x) => 100 + 0.002 * x, hole = shapes([{ type: 'basin', points: sq, depth: 2 }], plain); assert.ok(Math.abs(hole.at(60, 60)[0] + 2) < 0.2 && Math.abs(hole.at(10.01, 60)[0]) < 0.2);
  // On a slope it becomes a stair of level floors.
  const stair = shapes([{ type: 'basin', points: sq, depth: 2 }], base), z = (x) => base(x, 60) + stair.at(x, 60)[0]; let level = 0; for (let x = 20; x < 100; x += 0.25) if (Math.abs(z(x + 0.25) - z(x)) < 0.01) level++; assert.ok(level / 320 > 0.6);
});
