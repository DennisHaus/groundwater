// Below drawn works and loaded terrain the model is divided: surface water follows a terrain
// of half a metre, soil and groundwater are calculated in cells of about five metres.
import { shapes } from './detail.js';
import { openness } from './sim.js';

/** Upper surface of a triangle soup on a grid; NaN where there is none. */
export function meshHeights(t, { nx, ny, dx }) {
  const z = new Float32Array(nx * ny).fill(NaN);
  for (let k = 0; k < t.length; k += 9) {
    const ax = t[k] / dx - 0.5, ay = t[k + 1] / dx - 0.5, bx = t[k + 3] / dx - 0.5, by = t[k + 4] / dx - 0.5, cx = t[k + 6] / dx - 0.5, cy = t[k + 7] / dx - 0.5;
    const d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(d) < 1e-12) continue;
    for (let j = Math.max(0, Math.ceil(Math.min(ay, by, cy))); j <= Math.min(ny - 1, Math.floor(Math.max(ay, by, cy))); j++) for (let i = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); i <= Math.min(nx - 1, Math.floor(Math.max(ax, bx, cx))); i++) {
      const v = ((i - ax) * (cy - ay) - (cx - ax) * (j - ay)) / d, w = ((bx - ax) * (j - ay) - (i - ax) * (by - ay)) / d;
      if (v < -1e-6 || w < -1e-6 || v + w > 1 + 1e-6) continue;
      const h = t[k + 2] + v * (t[k + 5] - t[k + 2]) + w * (t[k + 8] - t[k + 2]), c = i + j * nx;
      if (!(z[c] >= h)) z[c] = h;
    }
  }
  return z;
}

/** Large cells a work or a loaded surface touches. */
export function touchedCells(site, ops) {
  const { nx, ny, dx, inside } = site, hit = new Set(), lines = ops.filter((o) => o.points && !['intake'].includes(o.type));
  const S = shapes(lines, () => 0, 0.5);
  for (const o of S.list) { const b = o.box, m = o.reach + 6; for (let j = Math.max(1, Math.floor((b[1] - m) / dx)); j <= Math.min(ny - 2, (b[3] + m) / dx); j++) for (let i = Math.max(1, Math.floor((b[0] - m) / dx)); i <= Math.min(nx - 2, (b[2] + m) / dx); i++) { const c = i + j * nx; if (inside[c] && !hit.has(c) && S.touches(i * dx - 6, j * dx - 6, (i + 1) * dx + 6, (j + 1) * dx + 6)) hit.add(c); } }
  for (const o of ops) if (o.type === 'mesh') for (let k = 0; k < o.triangles.length; k += 3) { const i = Math.floor(o.triangles[k] / dx), j = Math.floor(o.triangles[k + 1] / dx), c = i + j * nx; if (i > 0 && j > 0 && i < nx - 1 && j < ny - 1 && inside[c]) hit.add(c); }
  return [...hit].sort((a, b) => a - b);
}
/** Division of a cell: q small cells a side, r points of the surface in each of them. */
export function division(count, dx) {
  let q = Math.max(1, Math.round(dx / 5)); while (q > 2 && count * q * q > 14000) q--;
  const g = dx / q; let r = Math.max(1, Math.round(g / 0.5)); while (r > 1 && count * q * q * r * r > 420000) r--;
  return { q, r, g, h: g / r };
}

/**
 * close: heights of the surface at half a metre, close(x, y) → m or NaN.
 * bare: the same small cells without the works, to compare with.
 * Returns null when nothing is drawn, or more than a third of the model is.
 */
export function buildNest(site, ops, close, coverOf, bare = false) {
  const { nx, ny, dx, inside } = site, cells = touchedCells(site, ops); if (!cells.length || cells.length > 1500) return null;
  const { q, r, g, h } = division(cells.length, dx), m = cells.length * q * q, F = site.flow ?? site.fine;
  const base = (x, y) => { const v = close?.(x, y); if (v === v && v !== undefined) return v; const u = Math.min(F.nx - 1.001, Math.max(0, x / F.dx - 0.5)), w = Math.min(F.ny - 1.001, Math.max(0, y / F.dx - 0.5)), i = u | 0, j = w | 0, a = u - i, b = w - j, c = i + j * F.nx; return (F.z[c] * (1 - a) + F.z[c + 1] * a) * (1 - b) + (F.z[c + F.nx] * (1 - a) + F.z[c + F.nx + 1] * a) * b; };
  let i0 = nx, j0 = ny, i1 = 0, j1 = 0; for (const c of cells) { i0 = Math.min(i0, c % nx); i1 = Math.max(i1, c % nx); j0 = Math.min(j0, (c / nx) | 0); j1 = Math.max(j1, (c / nx) | 0); }
  const per = q * r, x0 = i0 * per, y0 = j0 * per, fx = (i1 - i0 + 1) * per, fy = (j1 - j0 + 1) * per; if (fx * fy > 6e6) return null; // works far apart: too much empty ground between them
  const f32 = (v = 0) => new Float32Array(m).fill(v), N = { cells: Int32Array.from(cells), q, r, g, h, parent: new Int32Array(m), sx: new Int32Array(m), sy: new Int32Array(m), z: new Float64Array(m), cover: new Uint8Array(m), thickness: f32(), kLoose: f32(), kRock: f32(), sun: f32(1), open: f32(), design: { infiltrate: f32(1), root: f32(1), barrier: f32(), kc: f32(1), irrigate: f32() }, fine: { nx: fx, ny: fy, x0, y0, h, z: new Float32Array(fx * fy), sub: new Int32Array(fx * fy).fill(-1) } };
  const S = shapes(bare ? [] : ops.filter((o) => o.points), base, h), open = site.open ?? openness(site.z, nx, ny, dx, inside), covers = coverOf(cells), Z = N.fine.z, near = (a, x, y) => { let s = 0, w = 0; const u = x / dx - 0.5, v = y / dx - 0.5, i = Math.floor(u), j = Math.floor(v); for (let e = 0; e < 2; e++) for (let d = 0; d < 2; d++) { const X = i + d, Y = j + e, c = X + Y * nx; if (X < 0 || Y < 0 || X >= nx || Y >= ny || !inside[c]) continue; const k = (d ? u - i : 1 - u + i) * (e ? v - j : 1 - v + j); s += k * a[c]; w += k; } return w ? s / w : 0; };
  // Loaded surfaces replace the ground they cover.
  const loaded = (bare ? [] : ops).filter((o) => o.type === 'mesh').map((o) => { const t = Float64Array.from(o.triangles, (v, k) => (k % 3 === 0 ? v - x0 * h : k % 3 === 1 ? v - y0 * h : v)); return meshHeights(t, { nx: fx, ny: fy, dx: h }); });
  let s = 0;
  cells.forEach((c, k) => {
    const ci = c % nx, cj = (c / nx) | 0;
    for (let b = 0; b < q; b++) for (let a = 0; a < q; a++, s++) {
      const X = ci * q + a, Y = cj * q + b, px = (X + 0.5) * g, py = (Y + 0.5) * g; let sum = 0, was = 0;
      for (let v = 0; v < r; v++) for (let u = 0; u < r; u++) {
        const fi = X * r + u, fj = Y * r + v, x = (fi + 0.5) * h, y = (fj + 0.5) * h, z0 = base(x, y), f = fi - x0 + (fj - y0) * fx; let z = z0; for (const l of loaded) if (l[f] === l[f]) z = l[f]; z += S.at(x, y)[0];
        Z[f] = z; N.fine.sub[f] = s; sum += z; was += z0;
      }
      N.parent[s] = c; N.sx[s] = X; N.sy[s] = Y; N.z[s] = sum / (r * r); N.cover[s] = covers[k]; N.thickness[s] = Math.max(0.1, near(site.thickness, px, py) + (sum - was) / (r * r)); N.kLoose[s] = site.kLoose[c]; N.kRock[s] = site.kRock[c]; N.sun[s] = near(site.sun ?? new Float32Array(nx * ny).fill(1), px, py); N.open[s] = open[c];
    }
  });
  return N;
}
