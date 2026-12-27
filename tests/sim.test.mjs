// node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { GroundSim, drainage, upstream, potentialEvaporation, COVER, LAYERS } from '../src/sim.js';

/** Slope falling to low x, with a hollow in the middle and a spring in it. */
export function slope({ nx = 50, ny = 30, dx = 40, fall = 0.3, cover = COVER.GRASS, springs = true, ...more } = {}) {
  const n = nx * ny, z = new Float64Array(n), inside = new Uint8Array(n).fill(1);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) z[i + j * nx] = 1200 + i * dx * fall + 0.0006 * ((j - ny / 2) * dx) ** 2 * 0.3;
  return {
    nx, ny, dx, z, inside, cover: new Uint8Array(n).fill(cover), thickness: new Float32Array(n).fill(8),
    kLoose: new Float32Array(n).fill(5e-6), kRock: new Float32Array(n).fill(1e-7),
    springs: springs ? [{ cell: 12 + 15 * nx, depth: 2, captured: true }] : [], ...more
  };
}
const G = { rain: 0.0003, temp: -0.006 };
export const climate = (d, wet = 1) => {
  const day = d % 365;
  // Rain on every third day, 900 mm a year, a warm season in the middle.
  return { p: d % 3 === 0 ? 0.0074 * wet : 0, t: 8 - 9.5 * Math.cos((2 * Math.PI * (day - 15)) / 365), zp: 600, zt: 1200, day: day + 1 };
};
const stored = (s) => { let v = 0; for (const c of s.order) { v += s.V[c] + s.U[c] + s.snow[c] + s.soil[c] + s.pond[c] + s.seep[c]; for (let i = 0; i < LAYERS; i++) v += s.wet[c * LAYERS + i]; } return v / s.order.length; };

test('water is conserved over ten years', () => {
  const s = new GroundSim(slope()); s.start();
  const before = stored(s);
  let gain = 0, p = 0;
  for (let d = 0; d < 3650; d++) { const r = s.step(climate(d), G); gain += r.p - r.et - r.runoff - r.edge - r.springs; p += r.p; }
  const err = Math.abs(stored(s) - before - gain) / p;
  console.log(`  ${(p * 100).toFixed(0)} mm a year, error ${(err * 100).toExponential(1)} %`);
  assert.ok(err < 1e-5);
});

test('yearly balance is plausible for a mountain slope', () => {
  const s = new GroundSim(slope()); s.start();
  for (let d = 0; d < 3650; d++) s.step(climate(d), G);
  const a = { p: 0, et: 0, runoff: 0, recharge: 0 };
  for (let d = 0; d < 365; d++) { const r = s.step(climate(d), G); for (const k in a) a[k] += (r[k] - (k === 'recharge' ? r.seep : 0)) * 1000; }
  console.log('  mm:', Object.entries(a).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', '), `spring ${(s.spring[0] / 1.44).toFixed(0)} l/min`);
  assert.ok(a.et > 300 && a.et < 650 && a.recharge > 150);
});

test('steady water table matches the analytical profile', () => {
  // Flat base layer cake replaced by constant transmissivity: q = R·x.
  const nx = 60, n = nx * 3, site = slope({ nx, ny: 3, dx: 40, springs: false });
  for (let j = 0; j < 3; j++) for (let i = 0; i < nx; i++) site.z[i + j * nx] = 1000 + i * 12;
  site.thickness.fill(0);
  const s = new GroundSim(site, { rock: 300, decay: 1e6, loosen: 1 });
  s.start(40);
  const R = 0.001;
  for (let d = 0; d < 20000; d++) { for (const c of s.order) s.V[c] += R; s.lateral({ edge: 0, seep: 0 }); }
  // Flow through a section equals the recharge above it.
  const i = 30, c = i + nx;
  const flow = (s.T[c] * (s.head[c] - s.head[c - 1])) / 40, expected = R * (nx - i) * 40;
  console.log(`  flow ${flow.toFixed(3)} m²/day, recharge above ${expected.toFixed(3)} m²/day`);
  assert.ok(Math.abs(flow / expected - 1) < 0.04);
  void n;
});

test('a dry year lowers the spring, and it recovers late', () => {
  const s = new GroundSim(slope()); s.start();
  for (let d = 0; d < 365 * 12; d++) s.step(climate(d), G);
  const year = (wet) => { let q = 0; for (let d = 0; d < 365; d++) { s.step(climate(d, wet), G); q += s.spring[0]; } return q / 365; };
  const normal = year(1), dry = year(0.5), after = year(1), later = year(1);
  console.log(`  spring m³/day: normal ${normal.toFixed(1)}, dry year ${dry.toFixed(1)}, first year after ${after.toFixed(1)}, second ${later.toFixed(1)}`);
  assert.ok(dry < 0.93 * normal && after < normal && later > after);
});

test('sealing raises storm runoff, contour swales lower it', () => {
  // Compacted ground, where rain runs off quickly.
  const run = (site) => { const s = new GroundSim(site, { infiltration: 0.1 }); s.start(); const a = { runoff: 0, recharge: 0 }; for (let d = 0; d < 2555; d++) { const w = climate(d); if (d % 30 === 0) w.p = 0.06; const r = s.step(w, G); if (d > 1500) { a.recharge += (r.recharge - r.seep) * 1000 / 2.9; if (d % 30 === 0) a.runoff += r.runoff * 1000 / 35; } } return a; };
  const open = { kLoose: new Float32Array(1500).fill(4e-5) }, now = run(slope(open)), sealed = run(slope({ ...open, cover: COVER.SEALED }));
  const store = new Float32Array(1500), infiltrate = new Float32Array(1500);
  for (let j = 0; j < 30; j++) for (const i of [15, 25, 35]) { store[i + j * 50] = 0.05; infiltrate[i + j * 50] = 3; }
  const swales = run(slope({ ...open, design: { store, infiltrate } }));
  console.log(`  runoff on a day with 60 mm: today ${now.runoff.toFixed(1)}, sealed ${sealed.runoff.toFixed(1)}, swales ${swales.runoff.toFixed(1)} mm; recharge a year: ${now.recharge.toFixed(0)}, ${sealed.recharge.toFixed(0)}, ${swales.recharge.toFixed(0)}`);
  assert.ok(sealed.runoff > now.runoff + 5 && swales.recharge > now.recharge && swales.runoff < now.runoff - 1);
});

test('watersheds: every cell drains, and the parts add up', () => {
  const s = slope(), d = drainage(s.z, s.nx, s.ny, s.inside);
  assert.equal(d.order.length, s.nx * s.ny);
  const outlets = [...d.order].filter((c) => d.to[c] < 0);
  const total = outlets.reduce((a, c) => a + upstream(d.to, d.order, c).reduce((x, y) => x + y, 0), 0);
  assert.equal(total, s.nx * s.ny);
});

test('evaporation: about 550 mm at 8 °C yearly mean', () => {
  let e = 0; for (let d = 0; d < 365; d++) e += potentialEvaporation(climate(d).t, d + 1) * 1000;
  console.log(`  ${e.toFixed(0)} mm a year`);
  assert.ok(e > 420 && e < 720);
});
