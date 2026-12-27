import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHill, makeWeather } from '../src/hill.js';
import { projected, trends, dayNumber, isoOf, yearTable, yearDay } from '../src/weather.js';
import { meanMap, summary, ascGrid } from '../src/compare.js';
import { MAPS, HOW } from '../src/maps.js';
import { GroundSim, LAYERS } from '../src/sim.js';

const w = makeWeather(), warm = (x, a, b) => { let s = 0, n = 0; for (let d = dayNumber(`${a}-01-01`); d < dayNumber(`${b}-01-01`); d++) { s += x.t[d - x.from]; n++; } return s / n; };
const rain = (x, a, b) => { let s = 0; for (let d = dayNumber(`${a}-01-01`); d < dayNumber(`${b}-01-01`); d++) s += x.p[d - x.from]; return (s * 1000) / (b - a); };

test('the record stays as it is and the projection reaches the year', () => {
  const x = projected(w, 2126, 'trend');
  assert.equal(isoOf(x.to), '2126-12-31'); assert.equal(x.p.length, x.to - x.from + 1);
  for (let i = 0; i < w.p.length; i += 97) assert.ok(x.p[i] === w.p[i] && x.t[i] === w.t[i]);
  assert.ok(x.p.every(Number.isFinite) && x.t.every(Number.isFinite) && x.p.every((v) => v >= 0));
});
test('paths: trend goes on in a line, CH2025 reaches its level, today stays', () => {
  const T = trends(w), rate = T.reduce((s, q) => s + q.warming, 0) / 4, at = (path) => { const x = projected(w, 2126, path, 3); return [warm(x, 2030, 2050), warm(x, 2106, 2126)]; };
  const today = at('today'), trend = at('trend'), three = at('three'), ref = warm(w, 1991, 2021);
  console.log(`  warming per decade ${(rate * 10).toFixed(2)} °C; 2106–2125 against 1991–2020: today ${(today[1] - ref).toFixed(1)}, trend ${(trend[1] - ref).toFixed(1)}, 3 °C world ${(three[1] - ref).toFixed(1)}`);
  assert.ok(Math.abs(today[1] - today[0]) < 0.5);
  assert.ok(Math.abs((trend[1] - trend[0]) / 76 - rate) < 0.008);
  assert.ok(Math.abs(three[1] - ref - 2.9) < 0.45);
});
test('same seed, same weather; other seed, other order; same climate', () => {
  const a = projected(w, 2126, 'today', 1), b = projected(w, 2126, 'today', 1), c = projected(w, 2126, 'today', 2);
  assert.deepEqual(a.p, b.p); assert.notDeepEqual(a.years, c.years);
  console.log(`  rain ${rain(w, 1991, 2026).toFixed(0)} mm measured, ${rain(a, 2027, 2127).toFixed(0)} and ${rain(c, 2027, 2127).toFixed(0)} projected`);
  assert.ok(Math.abs(rain(a, 2027, 2127) / rain(w, 1991, 2026) - 1) < 0.1);
  assert.ok(yearTable(a).length >= 150);
});
test('difference maps: a copy shows nothing, a lower table shows as lower', () => {
  const cells = [0, 1, 2, 3], f = (day, k) => ({ day, depth: Uint16Array.of(100 + k, 200 + k, 300 + k, 400 + k), soil: Uint8Array.of(9, 9, 9, 9), stress: new Uint8Array(4), recharge: new Uint16Array(4), run: new Float32Array(4) });
  const A = [f(10, 0), f(20, 100), f(30, 900)], m = meanMap(A, (q, c) => -q.depth[c] / 100, 5, 25, cells, 4), z = meanMap(A, (q, c) => -q.depth[c] / 100, 28, 35, cells, 4);
  assert.ok(Math.abs(m[0] + 1.5) < 1e-6 && Math.abs(z[0] + 10) < 1e-6);
  const d = z.map((v, i) => v - m[i]), s = summary(d, cells, 0.1); assert.ok(s.down === 1 && s.up === 0 && Math.abs(s.mean + 8.5) < 1e-5);
  const g = ascGrid(d, { nx: 2, ny: 2, dx: 40, E: 2750000, N: 1180000, inside: [1, 1, 1, 0] }).split('\n'); assert.equal(g[6], '-8.5 -9999'); assert.equal(g.length, 9);
  assert.ok(Object.values(MAPS).every((q) => q.how.length > 60 && (q.kinds || q.scale > 0)) && HOW.ground.feed);
});
test('a century on the trend: water is conserved and the springs lose', () => {
  const site = makeHill(), x = projected(w, 2126, 'trend', 1), y = projected(w, 2126, 'today', 1), go = (v) => { const g = new GroundSim(site); g.start(); let s = 0, n = 0, in_ = 0; const S = () => { let a = 0; for (const c of g.order) { a += g.V[c] + g.U[c] + g.snow[c] + g.soil[c] + g.pond[c] + g.seep[c]; for (let l = 0; l < LAYERS; l++) a += g.wet[c * LAYERS + l]; } return a / g.order.length; }, s0 = S(); for (let d = dayNumber('2010-01-01'); d <= v.to; d++) { const k = d - v.from, r = g.step({ p: v.p[k], t: v.t[k], zp: v.zp, zt: v.zt, day: yearDay(d) }, v.gradient); in_ += r.p - r.et - r.runoff - r.edge - r.springs; if (d > dayNumber('2106-01-01')) { s += g.spring[0] + g.spring[1] + g.spring[2]; n++; } } return [s / n, Math.abs(S() - s0 - in_)]; };
  const a = go(x), b = go(y); console.log(`  springs 2106–2126: ${b[0].toFixed(0)} m³/day in the climate of today, ${a[0].toFixed(0)} on the trend; error ${(a[1] * 1000).toExponential(1)} mm`);
  assert.ok(a[0] < b[0] && a[1] < 0.002);
});
