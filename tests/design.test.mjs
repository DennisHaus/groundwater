import test from 'node:test';
import assert from 'node:assert/strict';
import { applyWorks, shares, along, contours, meshHeights, ruleCells, latency, suitability, supply, RULES } from '../src/design.js';
import { makeHill, makeWeather } from '../src/hill.js';
import { CLIMATES, averaged, yearTable, future, hydroYear, dayNumber, isoOf, yearDay } from '../src/weather.js';
import { GroundSim, COVER, headDrainage, upstream } from '../src/sim.js';

const site = makeHill(), w = makeWeather();
const run = (s, w, from, to, params = {}) => { const g = new GroundSim(s, params); g.start(); const r = []; for (let d = dayNumber(from); d <= dayNumber(to); d++) { const k = d - w.from; g.step({ p: w.p[k], t: w.t[k], zp: w.zp, zt: w.zt, day: yearDay(d) }, w.gradient); r.push([d, Float64Array.from(g.spring)]); } return { g, r }; };
const mean = (r, a, b, q) => { const l = r.filter(([d]) => d >= dayNumber(a) && d <= dayNumber(b)); return l.reduce((s, [, f]) => s + q.reduce((x, i) => x + f[i], 0), 0) / l.length; };

test('shares of cells add up to the area of a polygon', () => {
  const poly = [[210, 190], [980, 260], [840, 790], [300, 700]], a = 770 * 0 + [...shares(poly, site)].reduce((s, [, f]) => s + f * 1600, 0);
  let A = 0; poly.forEach((p, i) => { const q = poly[(i + 1) % 4]; A += (p[0] * q[1] - q[0] * p[1]) / 2; });
  assert.ok(Math.abs(a / A - 1) < 0.03);
});
test('lines are connected by cell sides', () => {
  const l = along([[100, 100], [900, 640], [1500, 300]], site);
  for (let k = 1; k < l.length; k++) assert.ok(l.slice(0, k).some((c) => [1, site.nx].includes(Math.abs(l[k] - c))));
});
test('works change a copy, not the original', () => {
  const sq = [[1200, 800], [1500, 800], [1500, 1100], [1200, 1100]], before = site.z.reduce((a, b) => a + b, 0);
  const s = applyWorks(site, [{ type: 'level', points: sq, height: -2 }, { type: 'cover', points: sq, cover: COVER.SEALED }, { type: 'ditch', points: [[1300, 300], [1000, 320]], depth: 1.5 }]);
  const dug = (before - s.z.reduce((a, b) => a + b, 0)) * 1600;
  assert.ok(Math.abs(dug / 180000 - 1) < 0.03 && site.z.reduce((a, b) => a + b, 0) === before);
  assert.ok(s.springs.length > site.springs.length && contours(sq, 20, site.fine).length > 10);
});
test('a mesh from Rhino replaces the terrain it covers', () => {
  const h = meshHeights([1000, 1000, 1500, 1400, 1000, 1500, 1400, 1400, 1520, 1000, 1000, 1500, 1400, 1400, 1520, 1000, 1400, 1520], site);
  const v = [...h].filter((x) => x === x);
  assert.equal(v.length, 100); assert.ok(Math.min(...v) >= 1500 && Math.max(...v) <= 1520);
});
test('weather: averaged stretch has the mean rain, future repeats a real year', () => {
  const a = dayNumber('2025-10-01'), avg = averaged(w, a, w.to), sum = (x) => x.p.slice(a - w.from).reduce((s, v) => s + v, 0) * 1000;
  const table = yearTable(w), f = future(w, 'average', 2);
  console.log(`  last stretch ${sum(w).toFixed(0)} mm, averaged ${sum(avg).toFixed(0)} mm; driest rank of 2026: ${table.find((y) => y.year === 2026).rank_p}`);
  assert.ok(sum(avg) > 1.3 * sum(w) && f.p.length === w.p.length + 730 && hydroYear(a) === 2026 && isoOf(a) === '2025-10-01');
});
test('the dry year lowers the springs of the hillside, average weather does not', () => {
  const q = [0, 1, 2], A = run(site, w, '2012-01-01', '2026-12-01'), B = run(site, averaged(w, dayNumber('2025-10-01'), w.to), '2012-01-01', '2026-12-01');
  const x = mean(A.r, '2026-09-01', '2026-09-30', q), y = mean(B.r, '2026-09-01', '2026-09-30', q), z = mean(A.r, '2024-09-01', '2024-09-30', q);
  console.log(`  captured springs, m³/day: September 2024 ${z.toFixed(0)}, 2026 ${x.toFixed(0)}, 2026 with average weather ${y.toFixed(0)}`);
  assert.ok(x < 0.8 * y);
  const h = headDrainage(A.g.hang, A.g.down, site.nx, site.ny, site.inside), m = upstream(h.to, h.order, site.springs[1].cell);
  assert.ok(m.reduce((a, b) => a + b, 0) > 3);
});
test('an underground dam raises the water table above it, a ditch lowers it', () => {
  const line = [[1400, 300], [1400, 1800]], A = run(site, w, '2018-01-01', '2022-06-01').g, B = run(applyWorks(site, [{ type: 'dam', points: line, depth: 20 }]), w, '2018-01-01', '2022-06-01').g, C = run(applyWorks(site, [{ type: 'ditch', points: line, depth: 3 }]), w, '2018-01-01', '2022-06-01').g;
  const at = (g, x) => { let s = 0, k = 0; for (const c of g.order) { const i = c < g.coarse ? c % g.nx : Math.floor(g.nest.sx[c - g.coarse] / g.nest.q), j = c < g.coarse ? Math.floor(c / g.nx) : Math.floor(g.nest.sy[c - g.coarse] / g.nest.q); if (i === Math.floor(x / 40) && j >= 12 && j < 40) { s += g.hang[c] * g.area[c]; k += g.area[c]; } } return s / k; };
  console.log(`  above the line: ${(at(B, 1460) - at(A, 1460)).toFixed(2)} m with the dam, ${(at(C, 1420) - at(A, 1420)).toFixed(2)} m with the ditch`);
  assert.ok(at(B, 1460) > at(A, 1460) && at(C, 1420) < at(A, 1420));
});

test('strategies for a whole area reach cells and change the balance', () => {
  for (const rule in RULES) assert.ok(ruleCells(site, { rule, low: 0, high: 9999 }).length > 0, rule);
  const f = (ops) => { const g = new GroundSim(applyWorks(site, ops)); g.start(); let i = 0, d2 = 0; for (let d = dayNumber('2024-01-01'); d <= dayNumber('2026-10-01'); d++) { const k = d - w.from, r = g.step({ p: w.p[k], t: w.t[k], zp: w.zp, zt: w.zt, day: yearDay(d) }, w.gradient); i += r.irrigation * 1000; d2 += r.deficit * 1000; } return [i, d2]; };
  const all = { type: 'rule', share: 100, low: 0, high: 9999 }, a = f([]), b = f([{ ...all, rule: 'irrigate' }]), c = f([{ ...all, rule: 'soil' }]);
  console.log(`  plants lack ${a[1].toFixed(0)} mm, with better soil ${c[1].toFixed(0)}, irrigated ${b[1].toFixed(0)} with ${b[0].toFixed(0)} mm of water`);
  assert.ok(a[0] === 0 && b[0] > 0 && b[1] < a[1] && c[1] < a[1]);
});
test('maps: water takes longer from further away, places score between 0 and 1', () => {
  const { g } = run(site, w, '2020-01-01', '2024-06-01'), depth = Uint16Array.from(site.z, (z, c) => (g.U[c] / g.pu[c]) * 100);
  const L = latency(site, {}, depth), far = [...L.order].filter((c) => L.to[c] >= 0 && L.years[c] > 0).every((c) => L.years[c] >= L.years[L.to[c]]);
  const s = suitability(site, depth, new Float32Array(site.z.length).fill(1)), y = [...L.years].filter((v) => v > 0).sort((a, b) => a - b);
  console.log(`  median ${y[y.length >> 1].toFixed(1)} years, longest ${y.at(-1).toFixed(0)}`);
  assert.ok(far && Math.min(...s) >= 0 && Math.max(...s) <= 1 && Math.max(...s) > 0.4);
});
test('storage: the size that is asked for is just enough', () => {
  const q = Float32Array.from({ length: 700 }, (_, i) => 100 + 60 * Math.cos(i / 58)), a = supply(q, 90, 50), b = supply(q, 90, a.need), c = supply(q, 90, a.need * 0.98);
  assert.ok(a.days > 0 && b.days === 0 && c.days > 0);
});
test('a warmer climate dries the springs further', () => {
  const m = (cl) => { const f = future(w, 'last', 2, CLIMATES[cl]); return mean(run(site, f, '2016-01-01', isoOf(f.to)).r, isoOf(f.to - 60), isoOf(f.to), [0, 1, 2]); };
  const a = m('now'), b = m('three'); console.log(`  last year repeated twice: ${a.toFixed(0)} m³/day, in a 3 °C world ${b.toFixed(0)}`); assert.ok(b < a);
});

test('water below works: a hollow fills, a ditch drains, and nothing is lost', () => {
  const sq = [[1700, 800], [1760, 800], [1760, 850], [1700, 850]], total = (g) => { let v = 0; for (const c of g.order) { let x = g.V[c] + g.U[c] + g.snow[c] + g.soil[c] + g.pond[c] + g.seep[c]; for (let i = 0; i < 12; i++) x += g.wet[c * 12 + i]; v += x * g.w[c]; } for (const k of ['held', 'next', 'kept']) for (const q of g.fine[k]) v += q / g.total; return v; };
  for (const o of [{ type: 'basin', points: sq, depth: 1.5 }, { type: 'terraces', points: sq, spacing: 12 }, { type: 'ditch', points: [[1700, 800], [1650, 900]], depth: 1.5 }]) {
    const g = new GroundSim(applyWorks(site, [o])); g.start(); const a = total(g); let gain = 0, most = 0;
    for (let d = dayNumber('2020-01-01'); d < dayNumber('2020-10-01'); d++) { const k = d - w.from, r = g.step({ p: w.p[k] * 2, t: w.t[k], zp: w.zp, zt: w.zt, day: yearDay(d) }, w.gradient); gain += r.p - r.et - r.runoff - r.edge - r.springs; most = Math.max(most, g.fine.held.reduce((x, y) => x + y, 0)); }
    console.log(`  ${o.type}: surface every ${g.nest.h} m, holds up to ${most.toFixed(0)} m³ of ${g.fine.vol.reduce((x, y) => x + y, 0).toFixed(0)}, error ${(1000 * Math.abs(total(g) - a - gain)).toExponential(1)} mm`);
    assert.ok(g.nest.h <= 0.5 && Math.abs(total(g) - a - gain) < 1e-5); if (o.type === 'basin') assert.ok(g.fine.vol.reduce((x, y) => x + y, 0) > 200);
  }
});
