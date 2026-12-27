// Works in the landscape: they change the terrain, the soil and the ways of water.
import { COVER, COVERS, GroundSim, drainage, headDrainage, EDGES, LAYERS } from './sim.js';
import { insidePolygon, boxOf } from './geo.js';
import { shapes } from './detail.js';
import { buildNest, meshHeights } from './nest.js';
export { meshHeights };

/** area: drawn as polygon, line, or point. The fields name the settings a tool uses. */
export const WORKS = {
  basin: { label: 'INFILTRATION BASIN', kind: 'area', colour: [0.247, 0.494, 0.639], fields: ['depth'], hint: 'A dug hollow that holds water back and lets it seep away. On a slope it becomes a stair of level hollows with banks.' },
  swales: { label: 'CONTOUR SWALES', kind: 'area', colour: [0.31, 0.561, 0.525], fields: ['spacing', 'depth'], hint: 'Shallow trenches along the contour lines, four times as wide as deep.' },
  terraces: { label: 'TERRACES', kind: 'area', colour: [0.725, 0.541, 0.235], fields: ['spacing'], hint: 'Level strips behind dry-stone walls. Water stays longer, the soil becomes deeper.' },
  pond: { label: 'LINED POND', kind: 'area', colour: [0.184, 0.373, 0.549], fields: ['depth'], hint: 'Stores water on the surface. Little of it seeps away.' },
  soil: { label: 'BUILD UP SOIL', kind: 'area', colour: [0.545, 0.404, 0.282], fields: [], hint: 'Loosened soil with more humus: roots 40 % deeper, infiltration doubled.' },
  cover: { label: 'CHANGE LAND COVER', kind: 'area', colour: [0.435, 0.561, 0.333], fields: ['cover'], hint: 'Forest, meadow, shrub or sealed ground.' },
  level: { label: 'DIG / FILL', kind: 'area', colour: [0.71, 0.416, 0.271], fields: ['height'], hint: 'Lowers or raises the ground. Negative values dig.' },
  dam: { label: 'UNDERGROUND DAM', kind: 'line', colour: [0.227, 0.235, 0.259], fields: ['depth'], hint: 'A tight wall in the ground across the flow. It holds groundwater back.' },
  ditch: { label: 'DRAINAGE DITCH', kind: 'line', colour: [0.659, 0.282, 0.227], fields: ['depth'], hint: 'Lowers the water table and leads the water to the lower end.' },
  intake: { label: 'NEW SPRING INTAKE', kind: 'point', colour: [0.49, 0.392, 0.533], fields: ['depth'], hint: 'Shows how much water an intake would yield here.' }
};

/** Strategies for a whole area: rules choose the cells, a share of them is changed. */
export const RULES = {
  soil: { label: 'BUILD UP SOIL ON ALL FARMLAND', note: 'Meadows and pastures below 35 % slope: roots 40 % deeper, infiltration doubled.', test: (q) => q.grass && q.slope < 0.35 },
  swales: { label: 'SWALES ON MEADOWS', note: 'Meadows of 5 to 35 % slope: trenches 0.4 m deep, 15 m apart.', test: (q) => q.grass && q.slope > 0.05 && q.slope < 0.35 },
  terraces: { label: 'TERRACES ON STEEP MEADOWS', note: 'Meadows of 15 to 45 % slope.', test: (q) => q.grass && q.slope > 0.15 && q.slope < 0.45 },
  streams: { label: 'STEP POOLS IN SMALL STREAMS', note: 'Streams with 5 to 150 ha catchment: small barriers hold 0.3 m over a tenth of the cell.', test: (q) => q.area > 5e4 && q.area < 1.5e6 && q.slope < 0.6 },
  marsh: { label: 'RESTORE WET HOLLOWS', note: 'Gentle hollows with a catchment above 2 ha: drains closed, 0.15 m of water held.', test: (q) => q.open && q.slope < 0.15 && q.area > 2e4 },
  forest: { label: 'NEW FOREST ON OPEN SLOPES', note: 'Open land above 20 % slope. Forest takes up rain well and uses more water.', test: (q) => q.open && q.slope > 0.2 },
  thin: { label: 'OPEN UP DENSE FOREST', note: 'Fewer trees: 15 % less evaporation and interception.', test: (q) => q.forest },
  irrigate: { label: 'IRRIGATE MEADOWS', note: 'Meadows below 30 % slope get up to 4 mm a day when half of the plant water is used. The water has to come from a storage or a river.', test: (q) => q.grass && q.slope < 0.3 }
};

/** Slope, catchment and land cover per cell, for the rules and the maps. */
export function traits(site) {
  const { nx, ny, dx, z, inside, cover } = site, n = nx * ny, slope = new Float32Array(n), area = new Float32Array(n).fill(dx * dx), d = drainage(z, nx, ny, inside);
  for (const c of d.order) {
    const i = c % nx, j = (c / nx) | 0, w = i > 0 && inside[c - 1] ? c - 1 : c, e = i < nx - 1 && inside[c + 1] ? c + 1 : c, s = j > 0 && inside[c - nx] ? c - nx : c, t = j < ny - 1 && inside[c + nx] ? c + nx : c;
    slope[c] = Math.hypot((z[e] - z[w]) / ((e - w || 1) * dx), (z[t] - z[s]) / (((t - s) / nx || 1) * dx));
    if (d.to[c] >= 0) area[d.to[c]] += area[c];
  }
  return { slope, area, to: d.to, order: d.order, of: (c) => ({ slope: slope[c], area: area[c], z: z[c], grass: cover[c] === COVER.GRASS, forest: cover[c] === COVER.FOREST, open: cover[c] === COVER.GRASS || cover[c] === COVER.SHRUB }) };
}

/** Cells a strategy reaches. */
export function ruleCells(site, o, T = traits(site)) {
  const out = [];
  for (const c of T.order) if (site.z[c] >= o.low && site.z[c] <= o.high && !(o.spare && site.slide?.[c]) && RULES[o.rule].test(T.of(c))) out.push(c);
  return out;
}

const SUB = 5; // points per cell side for the covered share of a cell

/** Share of every model cell that lies in a polygon. */
export function shares(polygon, { nx, ny, dx }) {
  const out = new Map(), [x0, y0, x1, y1] = boxOf(polygon);
  for (let j = Math.max(0, Math.floor(y0 / dx)); j <= Math.min(ny - 1, Math.floor(y1 / dx)); j++) for (let i = Math.max(0, Math.floor(x0 / dx)); i <= Math.min(nx - 1, Math.floor(x1 / dx)); i++) {
    let k = 0;
    for (let b = 0; b < SUB; b++) for (let a = 0; a < SUB; a++) if (insidePolygon((i + (a + 0.5) / SUB) * dx, (j + (b + 0.5) / SUB) * dx, polygon)) k++;
    if (k) out.set(i + j * nx, k / (SUB * SUB));
  }
  if (!out.size) { const c = Math.floor(polygon[0][0] / dx) + Math.floor(polygon[0][1] / dx) * nx; let a = 0; polygon.forEach((p, i) => { const q = polygon[(i + 1) % polygon.length]; a += p[0] * q[1] - q[0] * p[1]; }); out.set(c, Math.min(1, Math.abs(a / 2) / dx ** 2)); }
  return out;
}

/** Cells along a line, connected by their sides. */
export function along(points, { nx, ny, dx }) {
  const out = [];
  for (let q = 1; q < points.length; q++) {
    const [ax, ay] = points[q - 1], [bx, by] = points[q], m = Math.max(1, Math.ceil((Math.hypot(bx - ax, by - ay) / dx) * 8));
    for (let s = 0; s <= m; s++) {
      const i = Math.floor((ax + ((bx - ax) * s) / m) / dx), j = Math.floor((ay + ((by - ay) * s) / m) / dx), c = i + j * nx;
      if (i < 0 || j < 0 || i >= nx || j >= ny || out.at(-1) === c) continue;
      const last = out.at(-1);
      if (last !== undefined && last % nx !== i && Math.floor(last / nx) !== j) out.push(i + Math.floor(last / nx) * nx);
      out.push(c);
    }
  }
  return [...new Set(out)];
}

/** The site with all works applied. The original stays as it is. */
export function applyWorks(site, ops, close = null) {
  if (!ops.length) return site;
  const n = site.nx * site.ny, F = site.fine;
  const s = { ...site, z: Float64Array.from(site.z), cover: site.cover.slice(), thickness: site.thickness.slice(), kLoose: site.kLoose.slice(), springs: site.springs.map((q) => ({ ...q })), fine: { ...F, z: F.z.slice(), raw: F.z.slice() } };
  const D = s.design = { store: new Float32Array(n), infiltrate: new Float32Array(n).fill(1), root: new Float32Array(n).fill(1), barrier: new Float32Array(n), kc: new Float32Array(n).fill(1), irrigate: new Float32Array(n) };
  let T = null;
  const move = (polygon, dz) => {
    for (const [c, f] of shares(polygon, s)) { s.z[c] += f * dz; s.thickness[c] = Math.max(0.1, s.thickness[c] + f * dz); }
    for (const [c, f] of shares(polygon, F)) s.fine.z[c] += f * dz;
  };
  ops.forEach((o, id) => {
    if (o.type === 'rule') {
      T ??= traits(site);
      const f = o.share / 100;
      for (const c of ruleCells(site, o, T)) {
        if (o.rule === 'soil') { D.infiltrate[c] *= 1 + f; D.root[c] *= 1 + 0.4 * f; }
        if (o.rule === 'swales') { D.store[c] += (f * 2.5 * 0.16) / 15; D.infiltrate[c] *= 1 + (f * 3.2) / 15; }
        if (o.rule === 'terraces') { D.store[c] += f * 0.03; D.infiltrate[c] *= 1 + 0.5 * f; D.root[c] *= 1 + 0.3 * f; }
        if (o.rule === 'streams') { D.store[c] += f * 0.03; D.infiltrate[c] *= 1 + 0.2 * f; }
        if (o.rule === 'marsh') D.store[c] += f * 0.15;
        // A cell is either forest or not: a fixed random number decides.
        if (o.rule === 'forest' && (((c * 2654435761) >>> 0) / 4294967296) < f) s.cover[c] = COVER.FOREST;
        if (o.rule === 'thin') D.kc[c] *= 1 - 0.15 * f;
        if (o.rule === 'irrigate') D.irrigate[c] = Math.max(D.irrigate[c], f);
      }
      return;
    }
    if (o.type === 'mesh') {
      const h = meshHeights(o.triangles, F), sum = new Float64Array(n), cnt = new Uint8Array(n);
      for (let c = 0; c < h.length; c++) if (h[c] === h[c]) { const q = (((c % F.nx) / F.fold) | 0) + ((Math.floor(c / F.nx) / F.fold) | 0) * s.nx; sum[q] += h[c] - s.fine.z[c]; cnt[q]++; s.fine.z[c] = s.fine.raw[c] = h[c]; }
      for (let c = 0; c < n; c++) if (cnt[c]) { const dz = sum[c] / (F.fold * F.fold); s.z[c] += dz; s.thickness[c] = Math.max(0.1, s.thickness[c] + dz); }
      return;
    }
    if (WORKS[o.type].kind === 'area') {
      const cells = shares(o.points, s);
      if (o.type === 'basin' || o.type === 'pond') move(o.points, -o.depth);
      if (o.type === 'level') move(o.points, o.height);
      for (const [c, f] of cells) {
        if (o.type === 'basin') { D.store[c] += f * o.depth; D.infiltrate[c] *= 1 + 2 * f; }
        if (o.type === 'pond') { D.store[c] += f * o.depth; if (f > 0.5) s.cover[c] = COVER.WATER; else D.infiltrate[c] *= 1 - f; }
        // Cross-section 2.5 depth² for a trench four times as wide as deep, per metre of slope.
        if (o.type === 'swales') { D.store[c] += (f * 2.5 * o.depth ** 2) / o.spacing; D.infiltrate[c] *= 1 + (f * 8 * o.depth) / o.spacing; }
        if (o.type === 'terraces') { D.store[c] += f * 0.03; D.infiltrate[c] *= 1 + 0.5 * f; D.root[c] *= 1 + 0.3 * f; }
        if (o.type === 'soil') { D.infiltrate[c] *= 1 + f; D.root[c] *= 1 + 0.4 * f; }
        if (o.type === 'cover' && f >= 0.5) s.cover[c] = o.cover;
      }
    } else if (o.type === 'dam') for (const c of along(o.points, s)) D.barrier[c] = Math.max(D.barrier[c], o.depth);
    else if (o.type === 'ditch') {
      const cells = along(o.points, s).filter((c) => s.inside[c]);
      if (!cells.length) return;
      const exit = s.z[cells[0]] < s.z[cells.at(-1)] ? cells[0] : cells.at(-1);
      for (const c of cells) s.springs.push({ cell: c, e: s.E + ((c % s.nx) + 0.5) * s.dx, n: s.N + (Math.floor(c / s.nx) + 0.5) * s.dx, z: s.z[c], captured: false, depth: o.depth, exit, work: id, kind: 'ditch', id: 0 });
    } else if (o.type === 'intake') {
      const [x, y] = o.points[0], c = Math.floor(x / s.dx) + Math.floor(y / s.dx) * s.nx;
      if (s.inside[c]) s.springs.push({ cell: c, e: s.E + x, n: s.N + y, z: s.z[c], captured: true, depth: o.depth, work: id, kind: 'intake', id: 0 });
    }
  });
  refine(s, site, ops, close);
  return s;
}

/** The land as it is, on the same small cells as a design. Only then their difference comes from the design alone. */
export function sameGrid(site, ops, close = null) {
  const s = { ...site, springs: site.springs.map((q) => ({ ...q })) }, N = s.nest = buildNest(site, ops, close, (cells) => cells.map((c) => site.cover[c]), true); if (!N) return null;
  const at = new Map(), X = s.nx * N.q; for (let q = 0; q < N.z.length; q++) at.set(N.sx[q] + N.sy[q] * X, q);
  for (const p of s.springs) { const q = at.get(Math.floor((p.e - s.E) / N.g) + Math.floor((p.n - s.N) / N.g) * X); if (q !== undefined) p.cell = s.nx * s.ny + q; }
  return s;
}

/** Below drawn works the cells are divided; soil, springs, ditches and walls move onto the small cells. */
function refine(s, site, ops, close) {
  const N = s.nest = buildNest(site, ops, close, (cells) => cells.map((c) => s.cover[c])); if (!N) return;
  const n = s.nx * s.ny, m = N.z.length, X = s.nx * N.q, grid = { nx: X, ny: s.ny * N.q, dx: N.g }, at = new Map(); for (let q = 0; q < m; q++) at.set(N.sx[q] + N.sy[q] * X, q);
  const D = N.design; let T = null;
  ops.forEach((o, id) => {
    if (o.type === 'rule') { T ??= s.design; return; }
    if (o.type === 'mesh') return;
    if (WORKS[o.type].kind === 'area') for (const [c, f] of shares(o.points, grid)) {
      const q = at.get(c); if (q === undefined) continue;
      if (o.type === 'pond') D.infiltrate[q] *= 1 - 0.97 * f;
      if (o.type === 'terraces') { D.infiltrate[q] *= 1 + 0.5 * f; D.root[q] *= 1 + 0.3 * f; }
      if (o.type === 'soil') { D.infiltrate[q] *= 1 + f; D.root[q] *= 1 + 0.4 * f; }
      if (o.type === 'cover' && f >= 0.5) N.cover[q] = o.cover;
    }
    if (o.type === 'dam') for (const c of along(o.points, grid)) { const q = at.get(c); if (q !== undefined) D.barrier[q] = Math.max(D.barrier[q], o.depth); }
    if (o.type === 'ditch') {
      s.springs = s.springs.filter((q) => q.work !== id); const cells = along(o.points, grid).map((c) => at.get(c)).filter((q) => q !== undefined); if (!cells.length) return;
      const exit = n + (N.z[cells[0]] < N.z[cells.at(-1)] ? cells[0] : cells.at(-1));
      // The floor of the ditch is the ground here: water stands no higher than it.
      for (const q of cells) s.springs.push({ cell: n + q, e: s.E + (N.sx[q] + 0.5) * N.g, n: s.N + (N.sy[q] + 0.5) * N.g, z: N.z[q], captured: false, depth: o.depth, exit, work: id, kind: 'ditch', id: 0 });
    }
  });
  if (T) for (let q = 0; q < m; q++) for (const k of ['infiltrate', 'root', 'kc', 'irrigate']) { const v = T[k][N.parent[q]]; if (ops.some((o) => o.type === 'rule') && (k === 'irrigate' || k === 'kc')) D[k][q] = v; }
  for (const p of s.springs) if (p.kind !== 'ditch') { const q = at.get(Math.floor((p.e - s.E) / N.g) + Math.floor((p.n - s.N) / N.g) * X); if (q !== undefined) p.cell = n + q; }
}

/** The fine terrain for the ways of the water, with all works that lead or hold water. */
export function designedFlow(site, ops) {
  const F = site.flow, list = ops.filter((o) => ['basin', 'pond', 'level', 'ditch', 'mesh'].includes(o.type)); if (!list.length) return F;
  const z = F.z.slice(), base = (x, y) => F.z[Math.min(F.nx - 1, Math.max(0, Math.floor(x / F.dx))) + Math.min(F.ny - 1, Math.max(0, Math.floor(y / F.dx))) * F.nx];
  for (const o of list) if (o.type === 'mesh') { const h = meshHeights(o.triangles, F); for (let c = 0; c < z.length; c++) if (h[c] === h[c]) z[c] = h[c]; }
  const S = shapes(list, base, F.dx);
  for (const s of S.list) for (let j = Math.max(0, Math.floor((s.box[1] - s.reach) / F.dx)); j <= Math.min(F.ny - 1, Math.floor((s.box[3] + s.reach) / F.dx)); j++) for (let i = Math.max(0, Math.floor((s.box[0] - s.reach) / F.dx)); i <= Math.min(F.nx - 1, Math.floor((s.box[2] + s.reach) / F.dx)); i++) { const c = i + j * F.nx; z[c] = Math.max(-1e4, base((i + 0.5) * F.dx, (j + 0.5) * F.dx) + S.at((i + 0.5) * F.dx, (j + 0.5) * F.dx)[0]); }
  return { ...F, z };
}

/** Contour lines inside a polygon, one line for every trench or terrace. */
export function contours(polygon, spacing, { nx, ny, dx, z }) {
  const [x0, y0, x1, y1] = boxOf(polygon), i0 = Math.max(0, Math.floor(x0 / dx) - 1), i1 = Math.min(nx - 2, Math.ceil(x1 / dx)), j0 = Math.max(0, Math.floor(y0 / dx) - 1), j1 = Math.min(ny - 2, Math.ceil(y1 / dx));
  let g = 0, m = 0, lo = Infinity, hi = -Infinity;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const c = i + j * nx; if (!insidePolygon((i + 0.5) * dx, (j + 0.5) * dx, polygon)) continue; g += Math.hypot(z[c + 1] - z[c], z[c + nx] - z[c]) / dx; m++; lo = Math.min(lo, z[c]); hi = Math.max(hi, z[c]); }
  if (!m) return [];
  const step = Math.max((hi - lo) / 60, (g / m) * spacing, 0.05), out = [];
  for (let h = lo + step / 2; h < hi; h += step) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const c = i + j * nx, P = [[i, j, z[c]], [i + 1, j, z[c + 1]], [i + 1, j + 1, z[c + nx + 1]], [i, j + 1, z[c + nx]]], X = [];
    for (let e = 0; e < 4; e++) { const a = P[e], b = P[(e + 1) % 4]; if ((a[2] > h) !== (b[2] > h)) { const t = (h - a[2]) / (b[2] - a[2]); X.push([(a[0] + t * (b[0] - a[0]) + 0.5) * dx, (a[1] + t * (b[1] - a[1]) + 0.5) * dx]); } }
    if (X.length >= 2 && insidePolygon(X[0][0], X[0][1], polygon)) out.push([X[0], X[1]]);
  }
  return out;
}
export const coverName = (c) => COVERS[c].name;

// ------------------------------------------------------------------- maps

/**
 * Rough time the water in the upper storey needs to a spring or wet ground, in years:
 * way divided by speed, and speed from textbook values of conductivity and pores.
 * hang: thickness of the water in the upper storey, cm.
 */
export function latency(site, params, hang) {
  const g = new GroundSim({ ...site, nest: null, springs: [] }, params), { nx, dx } = g;
  for (const c of g.order) g.U[c] = (hang[c] / 100) * g.pu[c];
  g.table();
  const h = headDrainage(g.hang, g.down, nx, g.ny, site.inside), years = new Float32Array(g.n), exit = new Uint8Array(g.n);
  for (const s of site.springs) if (s.cell < g.n) exit[s.cell] = 1;
  for (let k = h.order.length - 1; k >= 0; k--) {
    const c = h.order[k], t = h.to[c];
    if (exit[c] || t < 0 || g.U[c] > 0.97 * g.cap[c]) { years[c] = 0; continue; }
    const l = dx * (Math.abs(t - c) === 1 || Math.abs(t - c) === nx ? 1 : Math.SQRT2), v = (g.ku[c] * Math.max(0.01, (g.hang[c] - g.hang[t]) / l)) / g.pu[c];
    years[c] = years[t] + l / Math.max(v, 1e-5) / 365;
  }
  return { years, to: h.to, order: h.order };
}

/**
 * Where held-back water would do most good, 0 to 1: water passes by, the ground
 * takes it up, there is room above the water table and the slope is moderate.
 * Slides are left out, because more water in the ground can set them moving.
 */
export function suitability(site, depth, run, T = traits(site)) {
  const out = new Float32Array(site.nx * site.ny), clamp = (v) => Math.max(0, Math.min(1, v));
  for (const c of T.order) {
    if (site.slide?.[c] || site.cover[c] >= COVER.SEALED) continue;
    let k = 0; for (let l = 0; l < LAYERS && EDGES[l] < 6; l++) k += (Math.min(6, EDGES[l + 1]) - EDGES[l]) * Math.log10(EDGES[l] < site.thickness[c] ? site.kLoose[c] : site.kRock[c]);
    const ground = clamp((k / 6 + 7.2) / 2.6), room = clamp((depth[c] / 100 - 1) / 5), passing = clamp((Math.log10(Math.max(1e-3, run[c] / (site.dx / 50))) + 1.2) / 2.4), slope = clamp((0.65 - T.slope[c]) / 0.45);
    const soft = (v) => 0.1 + 0.9 * v; // no single property rules a place out, except the slope
    out[c] = slope > 0 ? Math.pow(soft(ground) * soft(room) * soft(passing) * slope, 0.25) : 0;
  }
  return out;
}

/** A storage tank between a source and a demand. All in m³ and m³ per day. */
export function supply(flows, demand, tank) {
  let level = tank, missing = 0, days = 0, lowest = tank, need = 0, gap = 0;
  const short = new Uint8Array(flows.length);
  for (let i = 0; i < flows.length; i++) {
    level += flows[i] - demand; gap = Math.max(0, gap + demand - flows[i]); need = Math.max(need, gap);
    if (level > tank) level = tank;
    if (level < -1e-9) { missing -= level; days++; short[i] = 1; level = 0; }
    lowest = Math.min(lowest, level);
  }
  return { days, missing, lowest, need, short };
}
