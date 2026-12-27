// Groundwater – model core. Daily water balance of a hillside.
//
// Each grid cell has a snow cover, a root zone and a stack of layers down to 200 m
// through which water percolates. Groundwater has two storeys: water that hangs in
// the loose ground above the rock and feeds most springs, and the water table in the
// rock, often far below a steep slope. Below drawn works the cells are divided, and
// surface water follows a terrain of half a metre (site.nest, see nest.js).
// No DOM in here: the same file runs in the worker and in the tests.
//
// Lengths in m, time in days, water as depth in m over the cell. See README.md.

export const EDGES = [0, 0.5, 1, 2, 3.5, 6, 10, 16, 25, 40, 70, 120, 200]; // layer limits below ground, m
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
  poresRock: 0.03,
  decay: 50,           // m, depth over which rock conductivity falls to 1/e
  loosen: 2,           // × conductivity of the rock below steep slopes, where it has opened
  leak: 0.012,         // conductivity of the rock downwards, as a share of that along the slope
  weathered: 8,        // m, jointed and weathered top of the rock, part of the upper storey
  joints: 1,           // × conductivity of the rock in it, at least that of the opened rock
  poresJoints: 0.05,   // drainable porosity of it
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

/** How much the rock has opened, 0 to 1: steep valley sides are full of joints. */
export function openness(z, nx, ny, dx, inside) {
  const out = new Float32Array(nx * ny), at = (c, o) => (inside[c] ? z[c] : z[o]);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const c = i + j * nx; if (!inside[c]) continue; const w = at(i ? c - 1 : c, c), e = at(i < nx - 1 ? c + 1 : c, c), s = at(j ? c - nx : c, c), t = at(j < ny - 1 ? c + nx : c, c); out[c] = Math.min(1, Math.hypot(e - w, t - s) / (2 * dx) / 0.5); }
  return out;
}

export class GroundSim {
  /**
   * site: { nx, ny, dx, z, inside, cover, thickness (loose deposits, m),
   *         kLoose, kRock (m/s), sun (radiation factor), springs: [{ cell, depth, captured }],
   *         design: { store, infiltrate, root, barrier, kc, irrigate } optional per-cell arrays,
   *         nest: finer cells below works, numbered after the nx × ny cells, see nest.js }
   */
  constructor(site, params = {}) {
    this.p = { ...DEFAULTS, ...params };
    const { nx, ny } = site, coarse = nx * ny, N = site.nest, m = N?.z.length ?? 0, n = coarse + m;
    Object.assign(this, { nx, ny, n, coarse, dx: site.dx, nest: N });
    const d = drainage(site.z, nx, ny, site.inside);
    this.to = d.to; this.down = d.order; this.fill = d.fill;
    const both = (a, b, T = Float32Array, other = 0) => { const o = new T(n).fill(other); if (a) o.set(a); if (m) { if (b) o.set(b, coarse); else o.fill(other, coarse); } return o; };
    this.site = site; this.z = both(site.z, N?.z, Float64Array); this.cover = both(site.cover, N?.cover, Uint8Array); this.b = both(site.thickness, N?.thickness); this.kl = both(site.kLoose, N?.kLoose); this.kr = both(site.kRock, N?.kRock); this.sun = both(site.sun, N?.sun, Float32Array, 1);
    if (!site.sun) this.sun.fill(1);
    this.open = both(site.open ?? openness(site.z, nx, ny, site.dx, site.inside), N?.open);
    this.D = {}; for (const [k, v] of [['store', 0], ['infiltrate', 1], ['root', 1], ['barrier', 0], ['kc', 1], ['irrigate', 0]]) this.D[k] = both(site.design?.[k] ?? new Float32Array(coarse).fill(v), N?.design?.[k], Float32Array, v);
    this.refined = new Uint8Array(coarse); if (N) for (const c of N.cells) this.refined[c] = 1;
    this.area = new Float64Array(n).fill(site.dx ** 2); if (m) this.area.fill(N.g ** 2, coarse);
    this.order = Int32Array.from([...d.order.filter((c) => !this.refined[c]), ...Array.from({ length: m }, (_, q) => coarse + q)]);
    let total = 0; for (const c of this.order) total += this.area[c]; this.total = total;
    this.w = Float64Array.from(this.area, (a) => a / total);
    const F = (k = 1) => new Float32Array(n * k);
    this.snow = F(); this.soil = F(); this.pond = F();
    this.wet = F(LAYERS);                     // percolating water, m
    this.U = new Float64Array(n);             // water hanging in the loose ground, m
    this.V = new Float64Array(n);             // groundwater in the rock, m
    this.run = F();                           // surface water passing through, m
    this.seep = F();                          // groundwater reaching the surface, m
    this.recharge = F(); this.into = F();     // water arriving at the groundwater, water taken up by the soil, m
    this.fresh = F();                         // part of it that is rain and melt, not water that came out of the ground before
    this.share = F().fill(1);                 // share of rain and melt in the water of the soil
    this.leak = F();                          // from the loose ground into the rock, m a day
    this.need = F(); this.lack = F();         // summed plant demand and what is missing, m
    this.head = new Float64Array(n); this.hang = new Float64Array(n); this.T = new Float64Array(n); this.sy = F();
    this.springs = site.springs ?? [];
    this.spring = new Float64Array(this.springs.length); // m³ per day
    this.setup(); if (m) this.setupNest();
  }

  setup() {
    const { n, p, order, D, coarse } = this, L = LAYERS;
    this.field = new Float32Array(n); this.full = new Float32Array(n);
    this.inf = new Float32Array(n); this.hold = new Float32Array(n); this.store = new Float32Array(n); this.kc = new Float32Array(n);
    this.k = new Float32Array(n * L); this.phi = new Float32Array(n * L); this.part = new Float32Array(n * L);
    this.cumV = new Float64Array(n * (L + 1)); this.cumT = new Float64Array(n * (L + 1)); // rock, from the base upwards
    this.H = new Float32Array(n); this.pu = new Float32Array(n); this.cap = new Float32Array(n); this.ku = new Float32Array(n); this.kv = new Float32Array(n); this.last = new Uint8Array(n);
    for (const c of order) {
      const v = COVERS[this.cover[c]], root = Math.max(0.05, v.root * (D.root[c] || 1)), loose = this.b[c], b = this.H[c] = loose + p.weathered, pores = this.pu[c] = (loose * p.poresLoose + p.weathered * p.poresJoints) / b;
      this.field[c] = root * p.fieldWater * (this.cover[c] === COVER.BARE ? 0.5 : 1);
      this.full[c] = this.field[c] + root * 0.18;
      this.inf[c] = (v.infiltration * p.infiltration * (D.infiltrate[c] || 1) * 24) / 1000; // m/day at full rate
      this.hold[c] = v.hold * (D.kc[c] || 1); this.kc[c] = v.kc * (D.kc[c] || 1);
      this.store[c] = v.pond + (c < coarse ? Math.max(D.store[c], this.fill[c] > 0.15 ? Math.min(this.fill[c], 5) : 0) : 0);
      const wall = D.barrier[c], rock = this.kr[c] * p.rock * (1 + (p.loosen - 1) * this.open[c]) * DAY, kl = this.kl[c] * p.loose * DAY, kj = Math.max(rock, this.kr[c] * p.rock * p.joints * DAY), ku = (loose * kl + p.weathered * Math.min(kj, kl)) / b;
      this.cap[c] = pores * b; this.kv[c] = rock * p.leak;
      this.ku[c] = ku * (wall >= b ? 0.02 : 1 - (0.98 * wall) / Math.max(b, 0.01)); // a wall closes the loose ground from the top down
      let last = 0;
      for (let q = 0; q < L; q++) {
        const top = EDGES[q], low = EDGES[q + 1], h = low - top, share = Math.max(0, Math.min(1, (b - top) / h)), mid = Math.max(0, (Math.max(top, b) + low) / 2 - b), kr = rock * Math.exp(-mid / p.decay);
        const cut = wall > low ? 0.02 : wall > top ? 0.02 + (0.98 * (low - wall)) / h : 1;
        if (share > 0) last = q;
        this.part[c * L + q] = share;
        this.k[c * L + q] = share * (low <= loose ? kl : Math.min(kl, kj)) + (1 - share) * kr * p.leak; // downwards
        this.phi[c * L + q] = share * (low <= loose ? p.poresLoose : pores) + (1 - share) * p.poresRock;
        this.cumT[c * (L + 1) + q] = (1 - share) * kr * cut * h; // moved into place below
      }
      this.last[c] = last;
      const o = c * (L + 1), along = Array.from({ length: L }, (_, q) => this.cumT[o + q]); this.cumT[o] = this.cumV[o] = 0;
      for (let q = L - 1, s = 0, t = 0, u = 1; q >= 0; q--, u++) { s += (1 - this.part[c * L + q]) * p.poresRock * (EDGES[q + 1] - EDGES[q]); t += along[q]; this.cumV[o + u] = s; this.cumT[o + u] = t; }
    }
    // Neighbours, with width of the border over distance of the centres.
    const { nx, ny, dx, z, refined, nest: N } = this, inside = this.site.inside, A = [], B = [], W = [], add = (a, b, w) => { A.push(a); B.push(b); W.push(w); };
    const sub = new Map(); if (N) for (let q = 0; q < N.z.length; q++) sub.set(N.sx[q] + N.sy[q] * nx * N.q, coarse + q);
    for (const c of this.down) for (const e of [1, nx]) { const i = c % nx, b = c + e; if ((e === 1 && i === nx - 1) || b >= nx * ny || !inside[b] || refined[c] || refined[b]) continue; add(c, b, 1); }
    if (N) for (const [key, a] of sub) {
      const X = nx * N.q, i = key % X, j = Math.floor(key / X), mix = (2 * N.g) / (N.g + dx);
      for (const [u, v] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) { const x = i + u, y = j + v; if (x < 0 || y < 0 || x >= X || y >= ny * N.q) continue; const b = sub.get(x + y * X); if (b !== undefined) { if (u + v > 0) add(a, b, 1); } else { const c = Math.floor(x / N.q) + Math.floor(y / N.q) * nx; if (inside[c]) add(a, c, mix); } }
    }
    this.ea = Int32Array.from(A); this.eb = Int32Array.from(B); this.ew = Float32Array.from(W);
    // Ways out at the edge of the model, where the ground falls outwards.
    this.out = new Float32Array(n);
    for (const c of this.down) {
      if (refined[c]) continue;
      const i = c % nx, j = (c / nx) | 0;
      for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + u, b = j + v, edge = a < 0 || b < 0 || a >= nx || b >= ny;
        if (!edge && inside[a + b * nx]) continue;
        const a2 = i - u, b2 = j - v, inner = a2 >= 0 && b2 >= 0 && a2 < nx && b2 < ny && inside[a2 + b2 * nx] ? a2 + b2 * nx : c;
        this.out[c] += Math.max(0, Math.min(0.6, (z[inner] - z[c]) / dx));
      }
    }
    this.level = Float64Array.from(this.springs, (s) => this.volumeAt(s.cell, s.depth));
    // A mapped spring marks a place where the upper storey comes to light. A drawn ditch or intake only reaches its depth.
    this.levelU = Float64Array.from(this.springs, (s) => (s.kind ? this.pu[s.cell] * Math.max(0, this.H[s.cell] - s.depth) : 0));
    this.base = Float64Array.from(this.z, (v) => v - DEPTH);
  }

  /** Ways of the surface water on the fine terrain below the works. */
  setupNest() {
    const { nest: N, nx, ny, coarse, to, refined } = this, F = N.fine, mask = Uint8Array.from(F.sub, (v) => (v >= 0 ? 1 : 0)), d = drainage(F.z, F.nx, F.ny, mask), n = F.z.length, h = F.h, per = N.q * N.r;
    const pit = new Int32Array(n).fill(-1), exit = [], vol = [], wide = [], lists = [];
    // Hollows: water gathers over all of a hollow and leaves at its rim.
    for (let k = d.order.length - 1; k >= 0; k--) { const f = d.order[k]; if (d.fill[f] < 0.01) continue; const t = d.to[f]; let q = t >= 0 && pit[t] >= 0 && Math.abs(d.level[t] - d.level[f]) < 1e-3 ? pit[t] : -1; if (q < 0) { q = exit.length; exit.push(f); vol.push(0); wide.push(0); lists.push(new Map()); } pit[f] = q; vol[q] += d.fill[f] * h * h; wide[q] += h * h; const s = F.sub[f]; lists[q].set(s, (lists[q].get(s) ?? 0) + h * h); }
    const micro = new Float32Array(n), outTo = new Int32Array(n).fill(-1), near = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    for (const f of d.order) {
      const i = f % F.nx, j = (f / F.nx) | 0, t = d.to[f];
      // Rough ground holds little water where it is steep.
      const fall = t >= 0 ? Math.max(0, F.z[f] - F.z[t]) / (h * (Math.abs(t - f) === 1 || Math.abs(t - f) === F.nx ? 1 : Math.SQRT2)) : 0.3; micro[f] = COVERS[this.cover[coarse + F.sub[f]]].pond * Math.max(0.2, 3 * Math.exp(-6 * fall)) * h * h;
      if (t < 0) { let best = Infinity; for (const [u, v] of near) { const a = Math.floor((F.x0 + i + u) / per), b = Math.floor((F.y0 + j + v) / per), c = a + b * nx; if (a < 0 || b < 0 || a >= nx || b >= ny || !this.site.inside[c] || refined[c]) continue; const key = this.z[c] + (u && v ? 1e-3 : 0); if (key < best) { best = key; outTo[f] = c; } } }
    }
    // Where water of the large cells enters: the lowest point of the side it comes from.
    const entry = new Map();
    for (const c of this.down) {
      const t = to[c]; if (refined[c] || t < 0 || !refined[t]) continue;
      const u = Math.sign((t % nx) - (c % nx)), v = Math.sign(Math.floor(t / nx) - Math.floor(c / nx)), X = (t % nx) * per - F.x0, Y = Math.floor(t / nx) * per - F.y0; let best = -1;
      for (let k = 0; k < per; k++) for (const [a, b] of [...(u ? [[u > 0 ? 0 : per - 1, k]] : []), ...(v ? [[k, v > 0 ? 0 : per - 1]] : [])]) { const f = X + a + (Y + b) * F.nx; if (best < 0 || F.z[f] < F.z[best]) best = f; }
      entry.set(c, best);
    }
    const after = new Uint8Array(coarse); for (const f of d.order) if (outTo[f] >= 0) after[outTo[f]] = 1; for (const c of this.down) if (after[c] && !refined[c] && to[c] >= 0) after[to[c]] = 1;
    this.fine = { n, h, order: d.order, to: d.to, sub: F.sub, pit, exit: Int32Array.from(exit), vol: Float64Array.from(vol), wide: Float64Array.from(wide), lists: lists.map((l) => [...l]), held: new Float64Array(exit.length), gather: new Float64Array(exit.length), drunk: new Float64Array(exit.length), micro, outTo, entry, after, run: new Float64Array(n), next: new Float64Array(n), into: new Float32Array(n), pool: new Float64Array(N.z.length), rain: new Float64Array(N.z.length), kept: new Float64Array(N.z.length), sky: new Float64Array(N.z.length), wet: false };
  }

  /** Groundwater in the rock when its table stands `depth` below ground. */
  volumeAt(c, depth) {
    const L = LAYERS, o = c * (L + 1);
    let q = 0;
    while (q < L - 1 && EDGES[q + 1] <= depth) q++;
    const f = Math.max(0, Math.min(1, (EDGES[q + 1] - depth) / (EDGES[q + 1] - EDGES[q])));
    const u = L - q; // cumulative index of the top of layer q
    return this.cumV[o + u - 1] + f * (this.cumV[o + u] - this.cumV[o + u - 1]);
  }

  /** Heads, transmissivity and yield from the stored volumes. */
  table(rock = true) {
    const L = LAYERS, { order, V, U, cumV, cumT, head, hang, T, sy, base, H, pu, z } = this;
    for (let k = 0; k < order.length; k++) { const c = order[k]; hang[c] = z[c] - H[c] + U[c] / pu[c]; }
    if (rock) for (let k = 0; k < order.length; k++) {
      const c = order[k], o = c * (L + 1), v = V[c];
      let u = 1;
      while (u < L && cumV[o + u] < v) u++;
      const lo = cumV[o + u - 1], dv = cumV[o + u] - lo;
      let f = dv > 1e-9 ? (v - lo) / dv : 1; if (f > 1) f = 1; else if (f < 0) f = 0;
      const q = L - u, h = EDGES[q + 1] - EDGES[q];
      head[c] = Math.min(z[c] - H[c], base[c] + (DEPTH - EDGES[q + 1]) + f * h);
      T[c] = cumT[o + u - 1] + f * (cumT[o + u] - cumT[o + u - 1]);
      sy[c] = Math.max(0.003, dv / h);
    }
  }

  start(depth = 40) {
    for (const c of this.order) { this.V[c] = this.volumeAt(c, Math.max(depth, this.H[c])); this.U[c] = 0.1 * this.cap[c]; this.soil[c] = 0.7 * this.field[c]; }
    this.table();
  }

  /** State of the large cells, to start a design from the land as it is. */
  save() { const o = { L: this.coarse }; for (const k of ['snow', 'soil', 'pond', 'U', 'V']) o[k] = this[k].slice(0, this.coarse); o.wet = this.wet.slice(0, this.coarse * LAYERS); return o; }
  load(o) {
    const L = LAYERS, from = (c) => (c < this.coarse ? c : this.nest.parent[c - this.coarse]);
    for (const c of this.order) { const q = from(c); this.snow[c] = o.snow[q]; this.soil[c] = Math.min(o.soil[q], this.full[c]); this.pond[c] = c < this.coarse ? o.pond[q] : 0; this.U[c] = Math.min(o.U[q], this.cap[c]); this.V[c] = Math.min(o.V[q], this.cumV[c * (L + 1) + L]); for (let l = 0; l < L; l++) this.wet[c * L + l] = o.wet[q * L + l]; }
    this.table();
  }

  /** Depth of the first groundwater below a place, m. */
  first(c) { return this.U[c] > 0.005 ? Math.max(0, this.z[c] - this.hang[c]) : this.z[c] - this.head[c]; }

  /** Rain, snow and demand of one cell. Leaves the water on the ground in `on`, the demand in `pet`. */
  sky(c, w, g, sum) {
    const { p, z, snow, hold, kc, sun, w: W } = this, t = w.t + g.temp * (z[c] - w.zt), P = w.p * Math.max(0.3, 1 + g.rain * (z[c] - w.zp)), cold = t <= 0 ? 1 : t >= 2 ? 0 : 1 - t / 2, a = W[c];
    let water = P * (1 - cold); snow[c] += P * cold;
    if (t > 0 && snow[c] > 0) { const m = Math.min(snow[c], p.degreeDay * t * (0.6 + 0.4 * sun[c])); snow[c] -= m; water += m; sum.melt += m * a; }
    sum.p += P * a;
    let pet = potentialEvaporation(t, w.day) * kc[c] * sun[c]; if (snow[c] > 0.005) pet *= 0.15;
    const caught = Math.min(hold[c], water, pet), want = pet - caught;
    // Irrigation starts when half of the plant water is used, with 4 mm a day at most.
    const D = this.D.irrigate[c]; if (D > 0 && t > 6 && this.soil[c] < 0.5 * this.field[c]) { const x = Math.min(0.004, 0.8 * this.field[c] - this.soil[c]) * D; this.soil[c] += x; sum.irrigation += x * a; }
    sum.et += caught * a; this.need[c] += want;
    this.on = water - caught; this.pet = want; this.frost = t < -3 && snow[c] < 0.02 ? 0.3 : 1;
  }

  /** Room the ground offers a day, m: rate and pores. */
  able(c) { const room = Math.max(0, this.full[c] - this.soil[c]), gap = this.first(c); return Math.min(this.inf[c] * this.frost, room + 0.5 * this.k[c * LAYERS]) * (gap < 1 ? Math.max(0, gap) : 1); }

  /** The water `into` on its way through soil, loose ground and rock. Returns what the soil cannot hold. */
  column(c, into, pet, sum, rain) {
    const { p, soil, field, full, k, phi, wet, U, V, recharge, w } = this, L = LAYERS, o = c * L, a = w[c]; let back = 0;
    this.into[c] += into; if (into > 0) this.share[c] += (Math.min(1, rain) - this.share[c]) * (into / (into + soil[c] + 0.05));
    const past = into * p.bypass, kTop = k[o]; soil[c] += into - past;
    let flux = past;
    if (soil[c] > field[c]) { const d = Math.min((soil[c] - field[c]) * 0.35, kTop); soil[c] -= d; flux += d; }
    if (soil[c] > full[c]) { back = soil[c] - full[c]; soil[c] = full[c]; }
    const s = soil[c] / field[c], e = Math.min(pet * (s > 0.5 ? 1 : 2 * s), soil[c]); soil[c] -= e; let et = e;
    // Roots reach shallow groundwater.
    const gap = this.first(c), short0 = pet - e;
    let short = Math.max(0, short0);
    if (gap < 2 && short > 0) { const from = U[c] > 0.005 ? U : V, x = Math.min(short * (1 - Math.max(0, gap) / 2), 0.5 * from[c]); from[c] -= x; et += x; short -= x; }
    sum.et += et * a; this.lack[c] += short; sum.deficit += short * a;
    // Through the loose ground to the water that hangs in it.
    const last = this.last[c], hang = this.H[c] - U[c] / this.pu[c];
    const through = (i, low) => { // one layer: what leaves it below
      const cap = phi[o + i] * (EDGES[i + 1] - EDGES[i]), m = wet[o + i] + flux, f = m > cap ? 1 : m / cap; let out = k[o + i] * f * f * f; if (out > 0.9 * m) out = 0.9 * m; if (m - out > cap) out = m - cap; wet[o + i] = m - out; flux = out; void low;
    };
    let i = 0;
    for (; i <= last; i++) {
      if (EDGES[i + 1] >= hang || i === last) { for (let j = i; j <= last; j++) { flux += wet[o + j]; wet[o + j] = 0; } recharge[c] += flux; break; }
      through(i);
    }
    U[c] += recharge[c]; sum.recharge += recharge[c] * a; this.fresh[c] = recharge[c] * this.share[c]; sum.fresh += this.fresh[c] * a;
    // From there into the rock, and down to its water table.
    const deep = this.z[c] - this.head[c]; let x = Math.min(U[c], this.kv[c]); if (this.V[c] >= this.cumV[c * (L + 1) + L] - 1e-9) x = 0;
    U[c] -= x; this.leak[c] = x; sum.deep += x * a; flux = x;
    for (i = last; i < L; i++) {
      if (EDGES[i + 1] >= deep) { V[c] += flux + wet[o + i]; wet[o + i] = 0; flux = 0; for (let j = i + 1; j < L; j++) if (wet[o + j] > 0) { V[c] += wet[o + j]; wet[o + j] = 0; } break; }
      if (i > last) through(i);
    }
    if (flux > 0) V[c] += flux;
    return back;
  }

  /**
   * One day. w: { p: precipitation m, t: temperature °C, zp, zt: heights of the
   * stations, day: day of the year }; g: { rain: change per m, temp: °C per m }.
   */
  step(w, g) {
    const { order, to, down, dx, pond, run, seep, store, refined, fine: F, coarse } = this, A = dx * dx, month = w.day / 30.4;
    // Hours over which the day's rain falls: showers in summer, long rain in winter.
    const hours = month > 4.5 && month < 9 ? 4 : 10;
    const sum = { p: 0, melt: 0, et: 0, runoff: 0, recharge: 0, fresh: 0, deep: 0, seep: 0, springs: 0, edge: 0, deficit: 0, irrigation: 0 };
    run.fill(0); this.recharge.fill(0); this.fresh.fill(0); this.into.fill(0);
    const large = (c) => {
      this.sky(c, w, g, sum); let pet = this.pet; this.on0 = this.on; const W = this.on + run[c] + seep[c] + pond[c], able = this.able(c); let into = Math.min(W, able * (hours / 24)), rest = W - into;
      const held = Math.min(rest, store[c]); rest -= held; const later = Math.min(held, able - into); into += later;
      let left = held - later; const dry = Math.min(left, pet); left -= dry; pet -= dry; sum.et += dry * this.w[c]; pond[c] = left;
      rest += this.column(c, into, pet, sum, W > 0 ? this.on0 / W : 1); run[c] = rest;
      const t = to[c]; if (t < 0) sum.runoff += rest * this.w[c]; else if (F && refined[t]) { const e = F.entry.get(c); if (F.after[c]) F.next[e] += rest * A; else F.run[e] += rest * A; } else run[t] += rest;
    };
    // From the ridge to the valley. Works lie between what flows to them and what they flow to.
    if (!F) for (let q = 0; q < down.length; q++) large(down[q]);
    else { for (const c of down) if (!refined[c] && !F.after[c]) large(c); this.small(w, g, hours, sum); for (const c of down) if (!refined[c] && F.after[c]) large(c); }

    this.lateral(sum);
    sum.springs = this.springTotal / this.total;
    let gw = 0, sn = 0, so = 0, un = 0;
    for (let q = 0; q < order.length; q++) { const c = order[q], a = this.w[c]; gw += (this.V[c] + this.U[c]) * a; sn += this.snow[c] * a; so += (this.soil[c] + pond[c] + seep[c]) * a; let x = 0; for (let i = 0; i < LAYERS; i++) x += this.wet[c * LAYERS + i]; un += x * a; }
    if (F) { let x = 0; for (const v of F.held) x += v; for (const v of F.next) x += v; for (const v of F.kept) x += v; so += x / this.total; }
    sum.groundwater = gw; sum.snow = sn; sum.soil = so; sum.percolating = un;
    void coarse; return sum;
  }

  /** The surface water of a day on the fine terrain, then the ground below it. Volumes in m³. */
  small(w, g, hours, sum) {
    const F = this.fine, { coarse, nest: N, seep, w: W } = this, m = N.z.length, a = N.g ** 2, h2 = F.h * F.h, share = h2 / a, rate = this.rate_ ??= new Float64Array(m), pets = this.pets_ ??= new Float64Array(m), got = this.got_ ??= new Float64Array(m);
    let any = false;
    for (let q = 0; q < m; q++) { const c = coarse + q; this.sky(c, w, g, sum); pets[q] = this.pet; F.sky[q] = this.on; const x = this.on + seep[c] + F.kept[q] / a; F.kept[q] = 0; F.rain[q] = x * a; if (x > 1e-7) any = true; rate[q] = this.inf[c] * this.frost; F.pool[q] = this.able(c) * a; got[q] = 0; }
    const { run, next, order, to, sub, pit, exit, gather, held, vol, wide, drunk, lists, micro, outTo, into } = F, fast = hours / 24;
    for (let f = 0; f < next.length; f++) if (next[f] > 0) { run[f] += next[f]; next[f] = 0; any = true; }
    if (!any) for (const f of F.entry.values()) if (run[f] > 0) { any = true; break; }
    if (!any) for (const v of held) if (v > 0) { any = true; break; }
    if (any) for (let k = 0; k < order.length; k++) {
      const f = order[k], q = sub[f], d = pit[f]; let v = F.rain[q] * share + run[f]; run[f] = 0;
      if (d >= 0) {
        gather[d] += v; if (exit[d] !== f) { continue; }
        let all = held[d] + gather[d]; gather[d] = 0; const part = all >= vol[d] ? 1 : Math.max(Math.min(1, h2 / wide[d]), Math.pow(all / vol[d], 0.6));
        for (const [s, area] of lists[d]) { if (all <= 0) break; const x = Math.min(all, rate[s] * area * part, F.pool[s]); F.pool[s] -= x; got[s] += x; all -= x; drunk[d] += x; const e = Math.min(all, Math.max(0, pets[s]) * area * part); all -= e; sum.et += e / this.total; }
        held[d] = Math.min(all, vol[d]); v = all - held[d];
      } else if (v > 0) {
        let x = Math.min(v, rate[q] * fast * h2, F.pool[q]); v -= x; F.pool[q] -= x; let y = Math.min(v, micro[f]); v -= y;
        const late = Math.min(y, Math.max(0, rate[q] * h2 - x), F.pool[q]); F.pool[q] -= late; y -= late; x += late; F.kept[q] += y; got[q] += x; into[f] += x / h2;
      }
      if (v > 0) { const t = to[f]; if (t >= 0) run[t] += v; else if (outTo[f] >= 0) this.run[outTo[f]] += v / this.area[outTo[f]]; else sum.runoff += v / this.total; }
    }
    // Water that left through a cell of the works shows as flow there.
    for (let q = 0; q < m; q++) {
      const c = coarse + q; let pet = pets[q]; const dry = Math.min(F.kept[q], pet * a); F.kept[q] -= dry; pet -= dry / a; sum.et += dry / this.total;
      const back = this.column(c, got[q] / a, pet, sum, got[q] > 0 ? (F.sky[q] * a) / got[q] : 1); if (back > 0) F.kept[q] += back * a; void W;
    }
  }

  lateral(sum) {
    const { order, dx, V, U, head, hang, T, sy, out, cumV, springs, spring, level, levelU, seep, ea, eb, ew, area, w, cap, ku, pu, H } = this, L = LAYERS;
    seep.fill(0); spring.fill(0); this.springTotal = 0;
    const steps = this.nest ? 8 : Math.max(4, Math.min(8, Math.ceil((1600 / (dx * dx)) * 4))), dt = 1 / steps, deepEvery = this.nest ? 4 : 2; // the rock answers slowly
    for (let r = 0; r < steps; r++) {
      const deep = r % deepEvery === 0; this.table(deep);
      const dt2 = dt * deepEvery;
      for (let q = 0; q < ea.length; q++) {
        const a = ea[q], c = eb[q], A = area[a] < area[c] ? area[a] : area[c];
        // Water in the loose ground runs along the top of the rock.
        const du = hang[a] - hang[c], up = du > 0 ? a : c;
        if (U[up] > 1e-6 && du !== 0) {
          let x = ku[up] * (U[up] / pu[up]) * Math.abs(du) * ew[q] * dt; const lim = Math.min(0.2 * Math.abs(du) * Math.min(pu[a], pu[c]) * A, 0.3 * U[up] * A); if (x > lim) x = lim;
          U[up] -= x / area[up]; const lo = up === a ? c : a; U[lo] += x / area[lo];
        }
        if (!deep) continue;
        const dh = head[a] - head[c]; if (dh === 0) continue;
        const u2 = dh > 0 ? a : c, l2 = dh > 0 ? c : a; let y = T[u2] * Math.abs(dh) * ew[q] * dt2; const lim = 0.2 * Math.abs(dh) * Math.min(sy[a], sy[c]) * A; if (y > lim) y = lim; if (y > 0.5 * V[u2] * area[u2]) y = 0.5 * V[u2] * area[u2];
        V[u2] -= y / area[u2]; V[l2] += y / area[l2];
      }
      for (let q = 0; q < order.length; q++) {
        const c = order[q]; if (!(out[c] > 0)) continue;
        const x = Math.min((T[c] * out[c] * dt) / dx, 0.3 * V[c]), y = Math.min((ku[c] * (U[c] / pu[c]) * out[c] * dt) / dx, 0.3 * U[c]); V[c] -= x; U[c] -= y; sum.edge += (x + y) * w[c];
      }
      for (let q = 0; q < springs.length; q++) {
        const c = springs[q].cell, u = Math.max(0, U[c] - levelU[q]) * Math.min(1, 2 * dt), v = springs[q].depth > H[c] ? Math.max(0, V[c] - level[q]) * Math.min(1, 2 * dt) : 0, x = u + v;
        if (x <= 0) continue;
        U[c] -= u; V[c] -= v; const m3 = x * area[c]; spring[q] += m3;
        // Captured water leaves through a pipe, a ditch leads to its lower end, a free spring runs on.
        if (springs[q].captured) this.springTotal += m3; else { const e = springs[q].exit ?? c; seep[e] += m3 / area[e]; sum.seep += m3 / this.total; }
      }
      for (let q = 0; q < order.length; q++) {
        const c = order[q], top = cumV[c * (L + 1) + L];
        if (V[c] > top) { U[c] += V[c] - top; V[c] = top; }
        if (U[c] > cap[c]) { const x = U[c] - cap[c]; seep[c] += x; sum.seep += x * w[c]; U[c] = cap[c]; }
      }
    }
    this.table();
  }

  /** Water in a layer, share of its volume. Loose ground holds about 0.2 when full, rock 0.03. */
  water(c, layer) {
    const top = EDGES[layer], low = EDGES[layer + 1], b = this.H[c], s = this.U[c] / this.pu[c], over = (a, d) => Math.max(0, Math.min(low, d) - Math.max(top, a));
    return (this.wet[c * LAYERS + layer] + over(b - s, b) * this.pu[c] + over(Math.max(b, this.z[c] - this.head[c]), DEPTH) * this.p.poresRock) / (low - top);
  }

  /** Water taken up by every fine cell since the last call, m. */
  uptake() {
    const F = this.fine; if (!F) return null; const out = F.into.slice(), h2 = 1; void h2;
    for (let f = 0; f < F.n; f++) if (F.pit[f] >= 0) out[f] += F.drunk[F.pit[f]] / F.wide[F.pit[f]];
    F.into.fill(0); F.drunk.fill(0); return out;
  }

  /** Lowest neighbour of the water table, for groundwater catchments. */
  headDrainage() { return headDrainage(this.hang, this.down, this.nx, this.ny, this.site.inside); }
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
