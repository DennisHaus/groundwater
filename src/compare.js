// Differences between two states of the model: versions of the land, or points in time.

/** What can be compared. scale: value drawn at full colour; wet: 1 when more means wetter. */
export const MEASURES = {
  table: { label: 'WATER TABLE', unit: 'm', scale: 3, wet: 1, digits: 2, of: (f, c) => -f.depth[c] / 100 },
  soil: { label: 'SOIL MOISTURE', unit: '%', scale: 20, wet: 1, digits: 1, of: (f, c) => f.soil[c] / 2.55 },
  stress: { label: 'DROUGHT STRESS', unit: '%', scale: 20, wet: -1, digits: 1, of: (f, c) => f.stress[c] / 2.55 },
  recharge: { label: 'WATER REACHING THE WATER TABLE', unit: 'mm/a', scale: 200, wet: 1, digits: 0, of: (f, c) => f.recharge[c] * 3.6525 },
  run: { label: 'WATER ON THE SURFACE', unit: 'l/s', scale: 5, wet: 1, digits: 2, of: (f, c) => f.run[c] },
  terrain: { label: 'TERRAIN HEIGHT', unit: 'm', scale: 3, wet: 0, digits: 2, of: null }
};

/** Mean of a measure per cell over all states between two days. */
export function meanMap(frames, measure, a, b, cells, n) {
  const out = new Float32Array(n), of = MEASURES[measure].of;
  let l = frames.filter((f) => f.day >= a && f.day <= b);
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
