// Buildings and names for finding one's way.
import { degreesOf, identify } from './geo.js';

/**
 * swissBUILDINGS3D inside a model. ground(x, y): terrain height or NaN outside.
 * Each building stands on the terrain of the model. Returns { xyz } with x, y in model metres.
 */
export function loadBuildings({ E, N, nx, ny, dx }, ground) {
  const W = nx * dx, H = ny * dx, c = [[E, N], [E + W, N], [E, N + H], [E + W, N + H]].map(degreesOf).map((p) => p.map((v) => (v * Math.PI) / 180));
  const region = [Math.min(...c.map((p) => p[0])), Math.min(...c.map((p) => p[1])), Math.max(...c.map((p) => p[0])), Math.max(...c.map((p) => p[1]))];
  const worker = new Worker(new URL('./buildworker.js', import.meta.url)), houses = [];
  const ready = new Promise((resolve, reject) => {
    worker.onerror = (e) => reject(new Error(e.message));
    worker.onmessage = ({ data: d }) => {
      if (d.error) { worker.terminate(); reject(new Error(d.error)); return; }
      if (!d.end) { houses.push(...split(d, ground)); return; }
      worker.terminate(); resolve(settle(houses));
    };
    worker.postMessage({ region, E, N });
  });
  return { ready, stop: () => worker.terminate() };
}

/** Single buildings of a tile that stand inside the model. */
export function split({ xyz, id }, ground) {
  const by = new Map(); for (let k = 0; k < id.length; k += 3) { const l = by.get(id[k]) ?? by.set(id[k], []).get(id[k]); l.push(k); }
  const out = [];
  for (const l of by.values()) {
    const t = new Float32Array(9 * l.length); let x = 0, y = 0, low = Infinity, base = Infinity;
    l.forEach((k, i) => { for (let a = 0; a < 9; a++) t[9 * i + a] = xyz[3 * k + a]; });
    for (let k = 0; k < t.length; k += 3) { x += t[k]; y += t[k + 1]; if (t[k + 2] < low) low = t[k + 2]; }
    const g = ground((3 * x) / t.length, (3 * y) / t.length); if (!(g === g)) continue;
    for (let k = 0; k < t.length; k += 3) { const v = ground(t[k], t[k + 1]); if (v < base) base = v; }
    out.push({ t, low, base });
  }
  return out;
}

/** One vertical shift for all houses: their heights use another zero than the terrain. */
export function settle(houses) {
  const d = houses.map((h) => h.base - h.low).sort((a, b) => a - b), shift = d.length ? d[d.length >> 1] : 0;
  const xyz = new Float32Array(houses.reduce((s, h) => s + h.t.length, 0)); let o = 0;
  // Houses whose own offset differs much from the others stand on the terrain by themselves.
  for (const h of houses) { const s = Math.abs(h.base - h.low - shift) > 6 ? h.base - h.low : shift; for (let k = 0; k < h.t.length; k++) xyz[o + k] = h.t[k] + (k % 3 === 2 ? s : 0); o += h.t.length; }
  return { xyz, count: houses.length, shift };
}

/** Names of places and summits: [{ name, x, y, rank }], the most important first. */
export async function loadNames({ E, N, nx, ny, dx }) {
  const box = [E, N, E + nx * dx, N + ny * dx], out = new Map(), big = dx >= 75;
  const add = (list, rank) => { for (const f of list) { const g = f.geometry, p = g?.type === 'Point' ? g.coordinates : g?.type === 'MultiPoint' ? g.coordinates[0] : null, r = p && rank(f.properties), name = (f.properties.name ?? f.properties.objname1 ?? f.properties.label ?? '').trim(); if (r && name && !out.has(name)) out.set(name, { name, x: p[0] - E, y: p[1] - N, rank: r }); } };
  add(await identify('ch.swisstopo.vec200-names-namedlocation', box), () => 1);
  if (!big) add(await identify('ch.swisstopo.swissnames3d', box), (p) => ({ Ort: 2, Gipfel: 3, See: 3 }[p.objektart] ?? 0));
  return [...out.values()].sort((a, b) => a.rank - b.rank);
}
