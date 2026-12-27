// Ways of the water on the fine terrain: where every point drains to, exact
// watersheds, stream lines, and the paths of the groundwater. Runs in a worker.
import { drainage } from './sim.js';

/** Directions, order from the top down and catchment area in m² for a height grid. */
export function surfaceFlow({ nx, ny, dx, z, inside }) {
  const d = drainage(z, nx, ny, inside), area = new Float32Array(nx * ny).fill(dx * dx);
  for (const c of d.order) if (d.to[c] >= 0) area[d.to[c]] += area[c];
  return { nx, ny, dx, to: d.to, order: d.order, area };
}

/** Cell with the largest catchment near a point: a spring or a click beside the channel. */
export function snap({ nx, ny, dx, area }, x, y, reach) {
  const i = Math.floor(x / dx), j = Math.floor(y / dx), r = Math.ceil(reach / dx); let best = i + j * nx;
  for (let b = Math.max(0, j - r); b <= Math.min(ny - 1, j + r); b++) for (let a = Math.max(0, i - r); a <= Math.min(nx - 1, i + r); a++) if (Math.hypot(a - i, b - j) * dx <= reach && area[a + b * nx] > area[best]) best = a + b * nx;
  return best;
}

/** Number of the first source on the way down from every cell, -1 for none. */
export function catchments({ to, order }, sources) {
  const label = new Int32Array(to.length).fill(-1);
  for (const { cell, id } of sources) if (cell >= 0 && label[cell] < 0) label[cell] = id;
  for (let k = order.length - 1; k >= 0; k--) { const c = order[k]; if (label[c] < 0 && to[c] >= 0) label[c] = label[to[c]]; }
  return label;
}

/** All watersheds above a size: a new one begins where a branch is large enough. */
export function allSheds({ to, order, area }, least) {
  const label = new Int32Array(to.length).fill(-1), main = new Int32Array(to.length).fill(-1); let next = 0;
  for (const c of order) if (to[c] >= 0 && (main[to[c]] < 0 || area[c] > area[main[to[c]]])) main[to[c]] = c;
  for (let k = order.length - 1; k >= 0; k--) { const c = order[k], t = to[c]; label[c] = t < 0 ? (area[c] > least ? next++ : -1) : main[t] !== c && area[c] > least ? next++ : label[t]; }
  return label;
}

/** Borders between areas, as pairs of points in cells. */
export function borders(label, nx, ny) {
  const out = [];
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const c = i + j * nx, a = label[c], b = label[c + 1], d = label[c + nx + 1], e = label[c + nx];
    if (a === b && b === d && d === e) continue;
    const X = i + 1, Y = j + 1, P = []; // the corner between the four cells
    if (a !== b) P.push(X, Y - 0.5); if (b !== d) P.push(X + 0.5, Y); if (d !== e) P.push(X, Y + 0.5); if (e !== a) P.push(X - 0.5, Y);
    if (P.length === 4) out.push(P[0], P[1], P[2], P[3]); else for (let q = 0; q < P.length; q += 2) out.push(X, Y, P[q], P[q + 1]);
  }
  return Float32Array.from(out);
}

/**
 * Channels as chains of points. least: smallest catchment in m². Each point has its
 * place, catchment area and the number of the next point downstream.
 */
export function channels({ nx, dx, to, order, area }, least, every = 2) {
  const seen = new Int32Array(to.length).fill(-1), has = new Uint8Array(to.length), X = [], Y = [], A = [], next = [];
  for (const c of order) if (area[c] >= least && to[c] >= 0) has[to[c]] = 1;
  for (const c of order) {
    if (area[c] < least || has[c] || seen[c] >= 0) continue;
    // From a head down to the next known channel or the edge.
    const way = []; let q = c; while (q >= 0 && seen[q] < 0) { way.push(q); seen[q] = -2; q = to[q]; }
    const join = q >= 0 ? q : -1, x = way.map((v) => (v % nx) + 0.5), y = way.map((v) => Math.floor(v / nx) + 0.5);
    if (join >= 0) { x.push((join % nx) + 0.5); y.push(Math.floor(join / nx) + 0.5); }
    for (let r = 0; r < 3; r++) for (const v of [x, y]) { let last = v[0]; for (let k = 1; k < v.length - 1; k++) { const now = v[k]; v[k] = 0.25 * last + 0.5 * now + 0.25 * v[k + 1]; last = now; } }
    let before = -1;
    for (let k = 0; k < way.length; k++) {
      if (k % every && k !== way.length - 1) { seen[way[k]] = X.length; continue; }
      const n = X.length; X.push(x[k] * dx); Y.push(y[k] * dx); A.push(area[way[k]]); next.push(-1); if (before >= 0) next[before] = n; before = n; seen[way[k]] = n;
    }
    if (join >= 0) next[before] = Math.min(seen[join], X.length - 1);
  }
  return { x: Float32Array.from(X), y: Float32Array.from(Y), area: Float32Array.from(A), next: Int32Array.from(next) };
}

/** Lines that run down the slope from points spread evenly, until they meet another line. */
export function slopeLines({ nx, ny, dx, to, area }, inside, gap, most = 5e4) {
  const step = Math.max(2, Math.round(gap / dx)), seen = new Uint8Array(to.length), out = [];
  for (let j = step >> 1; j < ny; j += step) for (let i = step >> 1; i < nx; i += step) {
    let c = i + j * nx; if (!inside[c] || seen[c]) continue;
    const x = [], y = []; let meet = false;
    while (c >= 0 && !meet) { x.push((c % nx) + 0.5); y.push(Math.floor(c / nx) + 0.5); meet = !!seen[c] || area[c] > most; seen[c] = 1; c = to[c]; }
    if (x.length < 5) continue;
    for (let r = 0; r < 5; r++) for (const v of [x, y]) { let last = v[0]; for (let k = 1; k < v.length - 1; k++) { const now = v[k]; v[k] = 0.25 * last + 0.5 * now + 0.25 * v[k + 1]; last = now; } }
    let a = 0; for (let k = 2; k < x.length + 1; k += 2) { const b = Math.min(k, x.length - 1); if (b === a) break; out.push(x[a] * dx, y[a] * dx, x[b] * dx, y[b] * dx); a = b; }
  }
  return Float32Array.from(out);
}

/** Way down from a cell to the edge, as x, y in metres. */
export function wayDown({ nx, dx, to }, cell) {
  const p = []; for (let c = cell, k = 0; c >= 0 && k < 2e5; c = to[c], k++) p.push([((c % nx) + 0.5) * dx, (Math.floor(c / nx) + 0.5) * dx]);
  return p.filter((_, k) => k % 2 === 0 || k === p.length - 1);
}

/** Smooth height of the water table between the cell centres, and its fall. */
export function slopeOf(head, nx, ny, dx) {
  return (x, y, out) => {
    const u = Math.min(nx - 1.001, Math.max(0, x / dx - 0.5)), v = Math.min(ny - 1.001, Math.max(0, y / dx - 0.5)), i = u | 0, j = v | 0, p = u - i, q = v - j, c = i + j * nx;
    const a = head[c], b = head[c + 1], d = head[c + nx], e = head[c + nx + 1];
    out[0] = -((b - a) * (1 - q) + (e - d) * q) / dx; out[1] = -((d - a) * (1 - p) + (e - b) * p) / dx;
  };
}

/** Path of the groundwater from a point, down the water table. */
export function groundPath(head, inside, nx, ny, dx, x, y, sinks = []) {
  const fall = slopeOf(head, nx, ny, dx), g = [0, 0], out = [[x, y]], h = 0.25 * dx;
  for (let k = 0; k < 4000; k++) {
    fall(x, y, g); const l = Math.hypot(g[0], g[1]); if (l < 1e-7) break;
    x += (g[0] / l) * h; y += (g[1] / l) * h;
    const c = Math.floor(x / dx) + Math.floor(y / dx) * nx; if (x < 0 || y < 0 || x >= nx * dx || y >= ny * dx || !inside[c]) break;
    const b = out.at(-5); if (b && Math.hypot(b[0] - x, b[1] - y) < 1.2 * h) break; // turns around in a hollow
    out.push([x, y]); if (sinks.some((s) => Math.hypot(s[0] - x, s[1] - y) < 0.55 * dx)) break;
  }
  return out;
}

/**
 * Ground whose water flows to a source: every fine cell follows the fall of the water
 * table. sources: [{ x, y, id }]. fold: fine cells per model cell.
 */
export function underground(head, inside, nx, ny, dx, sources, fold) {
  const fx = nx * fold, fy = ny * fold, d = dx / fold, label = new Int32Array(fx * fy).fill(-2), fall = slopeOf(head, nx, ny, dx), g = [0, 0], reach = 0.55 * dx, near = new Int32Array(nx * ny).fill(-1);
  sources.forEach((s, k) => { const i = Math.floor(s.x / dx), j = Math.floor(s.y / dx); for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const c = i + a + (j + b) * nx; if (i + a >= 0 && j + b >= 0 && i + a < nx && j + b < ny && near[c] < 0) near[c] = k; } });
  const way = new Int32Array(4000);
  for (let c = 0; c < label.length; c++) {
    if (label[c] !== -2) continue;
    let x = ((c % fx) + 0.5) * d, y = (Math.floor(c / fx) + 0.5) * d, n = 0, found = -2, px = 1e9, py = 1e9;
    if (!inside[Math.floor(x / dx) + Math.floor(y / dx) * nx]) { label[c] = -1; continue; }
    for (let k = 0; k < 4000; k++) {
      const m = Math.floor(x / dx) + Math.floor(y / dx) * nx; if (x < 0 || y < 0 || x >= nx * dx || y >= ny * dx || !inside[m]) { found = -1; break; }
      if (near[m] >= 0) { const s = sources[near[m]]; if (Math.hypot(s.x - x, s.y - y) < reach) { found = s.id; break; } }
      const f = Math.floor(x / d) + Math.floor(y / d) * fx, off = Math.hypot(x / d - Math.floor(x / d) - 0.5, y / d - Math.floor(y / d) - 0.5);
      if (k > 2 && label[f] !== -2) { found = label[f]; break; }
      // The path speaks for the cells whose middle it crosses.
      if (off < 0.36 && label[f] === -2) way[n++] = f;
      fall(x, y, g); const l = Math.hypot(g[0], g[1]); if (l < 1e-7) { found = -1; break; }
      if (k % 8 === 7) { if (Math.hypot(px - x, py - y) < d) { found = -1; break; } px = x; py = y; }
      x += (g[0] / l) * 0.7 * d; y += (g[1] / l) * 0.7 * d;
    }
    if (found === -2) found = -1;
    label[c] = found; for (let k = 0; k < n; k++) label[way[k]] = found;
  }
  return { nx: fx, ny: fy, dx: d, label };
}

/** Lines along the way of the groundwater, spread evenly. Same units as slopeLines. */
export function groundLines(head, inside, nx, ny, dx, sources, gap) {
  const fall = slopeOf(head, nx, ny, dx), g = [0, 0], out = [], d = gap / 3, w = Math.ceil((nx * dx) / d), seen = new Int32Array(w * Math.ceil((ny * dx) / d)).fill(-1), h = 0.25 * dx;
  let id = 0;
  for (let b = gap / 2; b < ny * dx; b += gap) for (let a = gap / 2; a < nx * dx; a += gap, id++) {
    let x = a, y = b, n = 0; const p = [];
    for (let k = 0; k < 3000; k++) {
      const c = Math.floor(x / dx) + Math.floor(y / dx) * nx; if (x < 0 || y < 0 || x >= nx * dx || y >= ny * dx || !inside[c]) break;
      p.push(x, y); const q = Math.floor(x / d) + Math.floor(y / d) * w; if (seen[q] >= 0 && seen[q] !== id) break; if (seen[q] === id) { if (++n > 14) break; } else { seen[q] = id; n = 0; }
      if (sources.some((s) => Math.abs(s.x - x) < 0.5 * dx && Math.abs(s.y - y) < 0.5 * dx)) break;
      fall(x, y, g); const l = Math.hypot(g[0], g[1]); if (l < 1e-7) break; x += (g[0] / l) * h; y += (g[1] / l) * h;
    }
    if (p.length >= 8) for (let k = 0; k + 3 < p.length; k += 2) out.push(p[k], p[k + 1], p[k + 2], p[k + 3]);
  }
  return Float32Array.from(out);
}
