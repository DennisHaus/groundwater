// Groundwater – model core. Daily water balance of a hillside.
//
// Each grid cell has a snow cover, a root zone, a stack of layers down to 90 m
// through which water percolates, and a water table. Surface water runs downhill
// from cell to cell, groundwater flows sideways along the water table, springs
// drain it. No DOM in here: the same file runs in the worker and in the tests.
//
// Lengths in m, time in days, water as depth in m over the cell. See README.md.

export const EDGES = [0, 0.5, 1, 2, 3.5, 6, 10, 16, 25, 40, 60, 90]; // layer limits below ground, m
export const LAYERS = EDGES.length - 1;
export const DEPTH = EDGES[LAYERS];
const DAY = 86400;

export const COVER = { GRASS: 0, FOREST: 1, SHRUB: 2, BARE: 3, SEALED: 4, WATER: 5 };
/** Root depth m, crop factor, interception per day m, infiltration capacity mm/h, surface storage m. */
export const COVERS = [
  { name: 'Meadow', root: 0.5, kc: 1.0, hold: 0.0008, infiltration: 18, pond: 0.003 },
  { name: 'Forest', root: 0.9, kc: 1.05, hold: 0.0025, infiltration: 60, pond: 0.006 },
  { name: 'Shrub', root: 0.6, kc: 0.95, hold: 0.0015, infiltration: 35, pond: 0.005 },
  { name: 'Rock, scree', root: 0.15, kc: 0.5, hold: 0.0002, infiltration: 30, pond: 0.002 },
  { name: 'Sealed', root: 0.1, kc: 0.3, hold: 0.0004, infiltration: 1, pond: 0.001 },
  { name: 'Water', root: 0.1, kc: 1.1, hold: 0, infiltration: 1, pond: 0.5 }
];

export const DEFAULTS = {
  loose: 1,            // × conductivity of the loose deposits
  rock: 1,             // × conductivity of the rock
  poresLoose: 0.20,    // drainable porosity
  poresRock: 0.05, 
  decay: 25,           // m, depth over which rock conductivity falls to 1/e
  fieldWater: 0.17,    // water plants can use, m per m of soil
  bypass: 0.1,         // share of infiltration that runs through cracks past the roots
  degreeDay: 0.0038,   // snow melt, m per °C and day
  infiltration: 1      // × infiltration capacity
};

/** Potential evaporation after Oudin et al. (2005), m/day. */
export function potentialEvaporation(t, day, lat = 46.8) {
  if (t <= -5) return 0;
  const f = (lat * Math.PI) / 180, g = (2 * Math.PI * day) / 365;
  const d = 0.409 * Math.sin(g - 1.39), dr = 1 + 0.033 * Math.cos(g);
  const w = Math.acos(Math.max(-1, Math.min(1, -Math.tan(f) * Math.tan(d))));
  const ra = (37.6 * dr) * (w * Math.sin(f) * Math.sin(d) + Math.cos(f) * Math.cos(d) * Math.sin(w)); // MJ/m²/day
  return (ra * (t + 5)) / (2.45 * 100) / 1000;
}

/**
 * Water runs to the lowest neighbour. Hollows are filled first (priority flood),
 * so that every cell has an outlet; what a hollow can hold is returned as well.
 */
export function drainage(z, nx, ny, inside) {
  const n = nx * ny, to = new Int32Array(n).fill(-1), order = new Int32Array(n), fill = new Float32Array(n);
  const level = new Float64Array(n).fill(Infinity), done = new Uint8Array(n);
  const heap = [], key = [];
  const push = (c, k) => { let i = heap.length; heap.push(c); key.push(k); while (i) { const p = (i - 1) >> 1; if (key[p] <= k) break; heap[i] = heap[p]; key[i] = key[p]; i = p; } heap[i] = c; key[i] = k; };
  const pop = () => {
    const c = heap[0], e = heap.pop(), k = key.pop(), m = heap.length;
    if (m) { let i = 0; for (;;) { let q = 2 * i + 1; if (q >= m) break; if (q + 1 < m && key[q + 1] < key[q]) q++; if (key[q] >= k) break; heap[i] = heap[q]; key[i] = key[q]; i = q; } heap[i] = e; key[i] = k; }
    return c;
  };
  for (let c = 0; c < n; c++) {
    if (!inside[c]) continue;
    const i = c % nx, j = (c / nx) | 0;
    let edge = i === 0 || j === 0 || i === nx - 1 || j === ny - 1;
    for (let v = -1; v <= 1 && !edge; v++) for (let u = -1; u <= 1; u++) if (!inside[c + u + v * nx]) { edge = true; break; }
    if (edge) { level[c] = z[c]; push(c, z[c]); done[c] = 1; }
  }
  let count = 0;
  while (heap.length) {
    const c = pop(), i = c % nx, j = (c / nx) | 0;
    order[count++] = c;
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
      const a = i + u, b = j + v;
      if ((!u && !v) || a < 0 || b < 0 || a >= nx || b >= ny) continue;
      const q = a + b * nx;
      if (!inside[q] || done[q]) continue;
      done[q] = 1; to[q] = c;
      level[q] = Math.max(z[q], level[c] + 1e-4);
      fill[q] = level[q] - z[q];
      push(q, level[q]);
    }
  }
  // On open slopes the steepest neighbour is better than the one that was reached first.
  const rank = new Int32Array(n).fill(-1);
  for (let k = 0; k < count; k++) rank[order[k]] = k;
  for (let k = 0; k < count; k++) {
    const c = order[k], i = c % nx, j = (c / nx) | 0;
    if (to[c] < 0) continue;
    let best = 0, at = to[c];
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
      const a = i + u, b = j + v;
      if ((!u && !v) || a < 0 || b < 0 || a >= nx || b >= ny) continue;
      const q = a + b * nx;
      if (!inside[q] || rank[q] >= k) continue;
      const s = (level[c] - level[q]) / Math.hypot(u, v);
      if (s > best) { best = s; at = q; }
    }
    to[c] = at;
  }
  // From the top down.
  return { to, order: order.slice(0, count).reverse(), fill, level };
}

/** All cells that drain through `target` (Uint8Array mask). */
export function upstream(to, order, target) {
  const m = new Uint8Array(to.length);
  for (const t of [].concat(target)) m[t] = 1;
  for (let k = order.length - 1; k >= 0; k--) { const c = order[k]; if (!m[c] && to[c] >= 0 && m[to[c]]) m[c] = 1; }
  return m;
}

export class GroundSim {
  /**
   * site: { nx, ny, dx, z, inside, cover, thickness (loose deposits, m),
   *         kLoose, kRock (m/s), sun (radiation factor), springs: [{ cell, depth, captured }],
   *         design: { store, infiltrate, seal, barrier, … } optional per-cell arrays }
   */
  constructor(site, params = {}) {
    this.p = { ...DEFAULTS, ...params };
    const { nx, ny } = site, n = nx * ny;
    Object.assign(this, { site, nx, ny, n, dx: site.dx });
    const d = drainage(site.z, nx, ny, site.inside);
    this.to = d.to; this.order = d.order; this.fill = d.fill;
    this.z = Float64Array.from(site.z);
    this.snow = new Float32Array(n);
    this.soil = new Float32Array(n);
    this.pond = new Float32Array(n);
    this.wet = new Float32Array(n * LAYERS);  // percolating water, m
    this.V = new Float64Array(n);             // groundwater, m
    this.run = new Float32Array(n);           // surface water passing through, m
    this.seep = new Float32Array(n);          // groundwater reaching the surface, m
    this.recharge = new Float32Array(n);      // water arriving at the water table, m
    this.need = new Float32Array(n); this.lack = new Float32Array(n); // summed plant demand and what is missing, m
    this.head = new Float64Array(n);
    this.T = new Float64Array(n);
    this.sy = new Float32Array(n);
    this.springs = site.springs ?? [];
    this.spring = new Float64Array(this.springs.length); // m³ per day
    this.setup();
  }

  setup() {
    const { n, p, site } = this, L = LAYERS;
    this.field = new Float32Array(n); this.full = new Float32Array(n);
    this.inf = new Float32Array(n); this.hold = new Float32Array(n); this.store = new Float32Array(n); this.kc = new Float32Array(n);
    this.k = new Float32Array(n * L); this.phi = new Float32Array(n * L);
    this.cumV = new Float64Array(n * (L + 1)); this.cumT = new Float64Array(n * (L + 1)); // from the base upwards
    const D = site.design ?? {};
    for (const c of this.order) {
      const v = COVERS[site.cover[c]];
      const root = Math.max(0.05, v.root * (D.root?.[c] || 1));
      this.field[c] = root * p.fieldWater * (site.cover[c] === COVER.BARE ? 0.5 : 1);
      this.full[c] = this.field[c] + root * 0.18;
      this.inf[c] = (v.infiltration * p.infiltration * (D.infiltrate?.[c] || 1) * 24) / 1000; // m/day at full rate
      this.hold[c] = v.hold * (D.kc?.[c] || 1); this.kc[c] = v.kc * (D.kc?.[c] || 1);
      this.store[c] = v.pond + Math.max(D.store?.[c] || 0, this.fill[c] > 0.15 ? Math.min(this.fill[c], 5) : 0);
      const b = site.thickness[c];
      for (let q = 0; q < L; q++) {
        const top = EDGES[q], low = EDGES[q + 1], h = low - top;
        const loose = Math.max(0, Math.min(1, (b - top) / h));
        const mid = Math.max(0, (Math.max(top, b) + low) / 2 - b);
        const kr = site.kRock[c] * p.rock * Math.exp(-mid / p.decay), kl = site.kLoose[c] * p.loose;
        const cut = D.barrier?.[c] > low ? 0.02 : D.barrier?.[c] > top ? 0.02 + 0.98 * (low - D.barrier[c]) / h : 1;
        this.k[c * L + q] = (loose * kl + (1 - loose) * kr) * DAY * cut;
        this.phi[c * L + q] = loose * p.poresLoose + (1 - loose) * p.poresRock;
      }
      const o = c * (L + 1);
      for (let q = L - 1, s = 0, t = 0, u = 1; q >= 0; q--, u++) {
        const h = EDGES[q + 1] - EDGES[q];
        s += this.phi[c * L + q] * h; t += this.k[c * L + q] * h;
        this.cumV[o + u] = s; this.cumT[o + u] = t;
      }
    }
    // Ways out at the edge of the model, where the ground falls outwards.
    this.out = new Float32Array(n);
    const { nx, ny, dx, z } = this;
    for (const c of this.order) {
      const i = c % nx, j = (c / nx) | 0;
      for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + u, b = j + v, edge = a < 0 || b < 0 || a >= nx || b >= ny;
        if (!edge && site.inside[a + b * nx]) continue;
        const a2 = i - u, b2 = j - v;
        const inner = a2 >= 0 && b2 >= 0 && a2 < nx && b2 < ny && site.inside[a2 + b2 * nx] ? a2 + b2 * nx : c;
        this.out[c] += Math.max(0, Math.min(0.6, (z[inner] - z[c]) / dx));
      }
    }
    this.level = Float64Array.from(this.springs, (s) => this.volumeAt(s.cell, s.depth));
    this.base = Float64Array.from(this.z, (v) => v - DEPTH);
    this.volumeStart = 0;
  }

  /** Groundwater volume when the table stands `depth` below ground. */
  volumeAt(c, depth) {
    const L = LAYERS, o = c * (L + 1);
    let q = 0;
    while (q < L - 1 && EDGES[q + 1] <= depth) q++;
    const f = Math.max(0, Math.min(1, (EDGES[q + 1] - depth) / (EDGES[q + 1] - EDGES[q])));
    const u = L - q; // cumulative index of the top of layer q
    return this.cumV[o + u - 1] + f * (this.cumV[o + u] - this.cumV[o + u - 1]);
  }

  /** Head, transmissivity and yield from the stored volume. */
  table() {
    const L = LAYERS, { order, V, cumV, cumT, head, T, sy, base } = this;
    for (let k = 0; k < order.length; k++) {
      const c = order[k], o = c * (L + 1), v = V[c];
      let u = 1;
      while (u < L && cumV[o + u] < v) u++;
      const lo = cumV[o + u - 1], dv = cumV[o + u] - lo;
      let f = (v - lo) / dv; if (f > 1) f = 1; else if (f < 0) f = 0;
      const q = L - u, h = EDGES[q + 1] - EDGES[q];
      head[c] = base[c] + (DEPTH - EDGES[q + 1]) + f * h;
      T[c] = cumT[o + u - 1] + f * (cumT[o + u] - cumT[o + u - 1]);
      sy[c] = dv / h;
    }
  }

  start(depth = 15) {
    for (const c of this.order) { this.V[c] = this.volumeAt(c, depth); this.soil[c] = 0.7 * this.field[c]; }
    this.table();
  }

  /**
   * One day. w: { p: precipitation m, t: temperature °C, zp, zt: heights of the
   * stations, day: day of the year }; g: { rain: change per m, temp: °C per m }.
   */
  step(w, g) {
    const { p, n, dx, order, to, site, z, snow, soil, pond, wet, V, run, seep, recharge, field, full, inf, hold, store, kc, k, phi, head } = this;
    const L = LAYERS, sun = site.sun;
    const month = w.day / 30.4;
    // Hours over which the day's rain falls: showers in summer, long rain in winter.
    const hours = month > 4.5 && month < 9 ? 4 : 10;
    const sum = { p: 0, melt: 0, et: 0, runoff: 0, recharge: 0, seep: 0, springs: 0, edge: 0, deficit: 0, irrigation: 0 };
    const water4 = site.design?.irrigate;
    run.fill(0); recharge.fill(0);

    // --- surface and root zone, from the ridge to the valley
    for (let q = 0; q < order.length; q++) {
      const c = order[q];
      const t = w.t + g.temp * (z[c] - w.zt);
      const P = w.p * Math.max(0.3, 1 + g.rain * (z[c] - w.zp));
      const cold = t <= 0 ? 1 : t >= 2 ? 0 : 1 - t / 2;
      let water = P * (1 - cold);
      snow[c] += P * cold;
      if (t > 0 && snow[c] > 0) { const m = Math.min(snow[c], p.degreeDay * t * (sun ? 0.6 + 0.4 * sun[c] : 1)); snow[c] -= m; water += m; sum.melt += m; }
      sum.p += P;
      let pet = potentialEvaporation(t, w.day) * kc[c] * (sun ? sun[c] : 1);
      if (snow[c] > 0.005) pet *= 0.15;
      const caught = Math.min(hold[c], water, pet);
      water -= caught; pet -= caught; let et = caught;

      // Irrigation starts when half of the plant water is used, with 4 mm a day at most.
      if (water4?.[c] > 0 && t > 6 && soil[c] < 0.5 * field[c]) { const x = Math.min(0.004, 0.8 * field[c] - soil[c]) * water4[c]; soil[c] += x; sum.irrigation += x; }

      const want = pet;
      const W = water + run[c] + seep[c] + pond[c];
      const frozen = t < -3 && snow[c] < 0.02 ? 0.3 : 1;
      const rate = inf[c] * frozen;
      let room = full[c] - soil[c]; if (room < 0) room = 0;
      // What percolates today makes room as well.
      const top = c * L, kTop = k[top];
      // Ground that is full to the surface takes up nothing.
      const gap = z[c] - head[c];
      const able = Math.min(rate, room + 0.5 * kTop) * (gap < 1 ? Math.max(0, gap) : 1);
      let into = Math.min(W, able * (hours / 24));
      let rest = W - into;
      const held = Math.min(rest, store[c]);
      rest -= held;
      const later = Math.min(held, able - into);
      into += later;
      let left = held - later;
      const dry = Math.min(left, pet); left -= dry; pet -= dry; et += dry;
      pond[c] = left;

      const past = into * p.bypass;
      soil[c] += into - past;
      let down = past;
      if (soil[c] > field[c]) { const d = Math.min((soil[c] - field[c]) * 0.35, kTop); soil[c] -= d; down += d; }
      if (soil[c] > full[c]) { rest += soil[c] - full[c]; soil[c] = full[c]; }
      const s = soil[c] / field[c], a = pet * (s > 0.5 ? 1 : 2 * s), e = Math.min(a, soil[c]);
      soil[c] -= e; et += e;
      // Roots reach shallow groundwater.
      const depth = gap;
      if (depth < 2 && e < pet) { const x = Math.min((pet - e) * (1 - depth / 2), 0.5 * V[c]); V[c] -= x; et += x; pet -= x; }
      sum.et += et;
      const short = Math.max(0, pet - e); this.need[c] += want; this.lack[c] += short; sum.deficit += short;
      run[c] = rest;
      if (to[c] >= 0) run[to[c]] += rest; else sum.runoff += rest;

      // --- percolation through the layers to the water table
      const o = c * L;
      let flux = down;
      for (let i = 0; i < L; i++) {
        const low = EDGES[i + 1];
        if (low >= depth) { // this layer touches the water table
          recharge[c] += flux + wet[o + i]; wet[o + i] = 0;
          for (let j = i + 1; j < L; j++) if (wet[o + j] > 0) { recharge[c] += wet[o + j]; wet[o + j] = 0; }
          flux = 0;
          break;
        }
        const cap = phi[o + i] * (low - EDGES[i]);
        const m = wet[o + i] + flux, f = m > cap ? 1 : m / cap;
        let out = k[o + i] * f * f * f;
        if (out > 0.9 * m) out = 0.9 * m;
        if (m - out > cap) out = m - cap;
        wet[o + i] = m - out;
        flux = out;
      }
      if (flux > 0) recharge[c] += flux;
      V[c] += recharge[c];
      sum.recharge += recharge[c];
    }

    // --- groundwater
    this.lateral(sum);
    for (const key in sum) sum[key] /= order.length;
    sum.springs = this.springTotal / (order.length * dx * dx);
    let gw = 0, sn = 0, so = 0, un = 0;
    for (let q = 0; q < order.length; q++) {
      const c = order[q];
      gw += V[c]; sn += snow[c]; so += soil[c] + pond[c] + seep[c];
      for (let i = 0; i < L; i++) un += wet[c * L + i];
    }
    sum.groundwater = gw / order.length; sum.snow = sn / order.length; sum.soil = so / order.length; sum.percolating = un / order.length;
    void n;
    return sum;
  }

  lateral(sum) {
    const { order, nx, ny, dx, V, head, T, sy, site, seep, out, cumV, springs, spring, level } = this;
    const L = LAYERS, { inside } = site;
    seep.fill(0); spring.fill(0);
    this.springTotal = 0;
    const steps = Math.max(2, Math.min(8, Math.ceil(1600 / (dx * dx) * 4)));
    const dt = 1 / steps, f = dt / (dx * dx);
    for (let r = 0; r < steps; r++) {
      this.table();
      for (let q = 0; q < order.length; q++) {
        const c = order[q], i = c % nx;
        for (let e = 0; e < 2; e++) {
          const b = e ? c + nx : c + 1;
          if ((e ? b >= nx * ny : i === nx - 1) || !inside[b]) continue;
          const dh = head[c] - head[b];
          if (dh === 0) continue;
          const up = dh > 0 ? c : b;
          let x = T[up] * dh * f;
          // Never more than would level the two cells.
          const lim = 0.2 * dh * Math.min(sy[c], sy[b]);
          if (Math.abs(x) > Math.abs(lim)) x = lim;
          V[c] -= x; V[b] += x;
        }
        if (out[c] > 0) { const x = Math.min((T[c] * out[c] * dt) / dx, 0.3 * V[c]); V[c] -= x; sum.edge += x; }
      }
      for (let q = 0; q < springs.length; q++) {
        const c = springs[q].cell, over = V[c] - level[q];
        if (over <= 0) continue;
        const x = over * Math.min(1, 2 * dt);
        V[c] -= x;
        const m3 = x * dx * dx;
        spring[q] += m3;
        // Captured water leaves through a pipe, a ditch leads to its lower end, a free spring runs on.
        if (springs[q].captured) this.springTotal += m3; else seep[springs[q].exit ?? c] += x;
      }
      for (let q = 0; q < order.length; q++) {
        const c = order[q], top = cumV[c * (L + 1) + L];
        if (V[c] > top) { seep[c] += V[c] - top; sum.seep += V[c] - top; V[c] = top; }
      }
    }
    this.table();
  }

  /** Share of a layer's pores that is filled, 0 to 1. */
  saturation(c, layer) {
    const depth = this.z[c] - this.head[c];
    if (EDGES[layer] >= depth) return 1;
    const o = c * LAYERS + layer, h = EDGES[layer + 1] - EDGES[layer];
    return Math.min(1, this.wet[o] / (this.phi[o] * h));
  }

  /** Lowest neighbour of the water table, for groundwater catchments. */
  headDrainage() { return headDrainage(this.head, this.order, this.nx, this.ny, this.site.inside); }
}

/** Where groundwater goes next: the neighbour with the steepest fall of the water table. */
export function headDrainage(head, order, nx, ny, inside) {
  const to = new Int32Array(nx * ny).fill(-1);
  for (const c of order) {
    const i = c % nx, j = (c / nx) | 0;
    let best = 0;
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
      const a = i + u, b = j + v;
      if ((!u && !v) || a < 0 || b < 0 || a >= nx || b >= ny) continue;
      const q = a + b * nx;
      if (!inside[q]) continue;
      const s = (head[c] - head[q]) / Math.hypot(u, v);
      if (s > best) { best = s; to[c] = q; }
    }
  }
  return { to, order: Int32Array.from(order).sort((a, b) => head[b] - head[a]) };
}
