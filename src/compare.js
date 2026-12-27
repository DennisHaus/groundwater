// Differences between two states of the model: versions of the land, or points in time.

/** Mean of a value per cell over all states between two days. of(f, c). */
export function meanMap(frames, of, a, b, cells, n) {
  const out = new Float32Array(n); let l = frames.filter((f) => f.day >= a && f.day <= b);
  if (!l.length && frames.length) l = [frames.reduce((x, f) => (Math.abs(f.day - b) < Math.abs(x.day - b) ? f : x))];
  for (const f of l) for (let k = 0; k < cells.length; k++) out[cells[k]] += of(f, cells[k]);
  for (let k = 0; k < cells.length; k++) out[cells[k]] /= l.length || 1;
  return out;
}

/** Mean, and the shares of the area where a difference is clearly up or down. */
export function summary(d, cells, limit) {
  let s = 0, up = 0, down = 0;
  for (let k = 0; k < cells.length; k++) { const v = d[cells[k]]; s += v; if (v > limit) up++; else if (v < -limit) down++; }
  return { mean: s / cells.length, up: up / cells.length, down: down / cells.length };
}

/** ESRI ASCII grid, read by QGIS, ArcGIS and Rhino plug-ins. Rows run from north to south. */
export function ascGrid(d, { nx, ny, dx, E, N, inside }) {
  const rows = [`ncols ${nx}`, `nrows ${ny}`, `xllcorner ${E}`, `yllcorner ${N}`, `cellsize ${dx}`, 'NODATA_value -9999'];
  for (let j = ny - 1; j >= 0; j--) { const r = []; for (let i = 0; i < nx; i++) { const c = i + j * nx; r.push(inside[c] ? +d[c].toFixed(3) : -9999); } rows.push(r.join(' ')); }
  return rows.join('\n') + '\n';
}
