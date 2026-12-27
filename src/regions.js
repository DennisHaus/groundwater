// Areas made of model cells, drawn as smooth surfaces with an outline.

/** Isolines of a small field: pairs of points in cell units. */
export function isolines(f, w, h, level, x0 = 0, y0 = 0, out = []) {
  for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
    const c = i + j * w, a = f[c], b = f[c + 1], d = f[c + w + 1], e = f[c + w];
    if (a + b + d + e !== a + b + d + e) continue; // beside the model
    const k = (a > level) + (b > level) + (d > level) + (e > level); if (!k || k === 4) continue;
    const X = [], cross = (p, q, px, py, qx, qy) => { if ((p > level) !== (q > level)) { const t = (level - p) / (q - p); X.push(x0 + i + 0.5 + px + t * (qx - px), y0 + j + 0.5 + py + t * (qy - py)); } };
    cross(a, b, 0, 0, 1, 0); cross(b, d, 1, 0, 1, 1); cross(d, e, 1, 1, 0, 1); cross(e, a, 0, 1, 0, 0);
    for (let q = 0; q + 3 < X.length; q += 4) out.push(X[q], X[q + 1], X[q + 2], X[q + 3]);
  }
  return out;
}

/**
 * label: area number per model cell, below 0 for none. Every fine cell gets the
 * area with the largest smoothed share, so that borders are not stairs.
 * Returns { fine, lines } with lines as x, y pairs in model cells.
 */
export function regions(label, nx, ny, fold) {
  const box = new Map();
  for (let c = 0; c < label.length; c++) {
    const l = label[c]; if (l < 0) continue;
    const i = c % nx, j = (c / nx) | 0, b = box.get(l);
    if (!b) box.set(l, [i, j, i, j]); else { if (i < b[0]) b[0] = i; if (j < b[1]) b[1] = j; if (i > b[2]) b[2] = i; if (j > b[3]) b[3] = j; }
  }
  const fx = nx * fold, fine = new Int32Array(fx * ny * fold).fill(-1), best = new Float32Array(fine.length).fill(0.5), lines = [];
  for (const [l, [i0, j0, i1, j1]] of box) {
    const P = 3, x0 = i0 - P, y0 = j0 - P, w = i1 - i0 + 1 + 2 * P, h = j1 - j0 + 1 + 2 * P; let f = new Float32Array(w * h);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (label[i + j * nx] === l) f[i - x0 + (j - y0) * w] = 1;
    for (let r = 0; r < 2; r++) {
      const g = new Float32Array(w * h);
      for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) { const c = i + j * w; g[c] = 0.25 * f[c] + 0.125 * (f[c - 1] + f[c + 1] + f[c - w] + f[c + w]) + 0.0625 * (f[c - w - 1] + f[c - w + 1] + f[c + w - 1] + f[c + w + 1]); }
      f = g;
    }
    // Narrow areas lose height when smoothed: bring them back.
    let top = 0; for (const v of f) if (v > top) top = v; if (top < 0.95) for (let c = 0; c < f.length; c++) f[c] /= top;
    isolines(f, w, h, 0.5, x0, y0, lines);
    for (let b = Math.max(0, (y0 + 1) * fold); b < Math.min(ny * fold, (y0 + h - 1) * fold); b++) for (let a = Math.max(0, (x0 + 1) * fold); a < Math.min(fx, (x0 + w - 1) * fold); a++) {
      const u = (a + 0.5) / fold - 0.5 - x0, v = (b + 0.5) / fold - 0.5 - y0, i = Math.floor(u), j = Math.floor(v), p = u - i, q = v - j, c = i + j * w;
      const s = (f[c] * (1 - p) + f[c + 1] * p) * (1 - q) + (f[c + w] * (1 - p) + f[c + w + 1] * p) * q, k = a + b * fx;
      if (s > best[k]) { best[k] = s; fine[k] = l; }
    }
  }
  return { fine, lines };
}

/** The spring every cell feeds: the first one on the way of the water. */
export function feeders(to, downstreamLast, sources) {
  const label = new Int32Array(to.length).fill(-1); sources.forEach(({ cell, id }) => { if (label[cell] < 0) label[cell] = id; });
  for (let k = downstreamLast.length - 1; k >= 0; k--) { const c = downstreamLast[k]; if (label[c] < 0 && to[c] >= 0) label[c] = label[to[c]]; }
  return label;
}
