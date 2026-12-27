// Swiss open data for a hillside: terrain, geology, land cover, mapped springs.
// Coordinates are LV95 (EPSG:2056), heights LN02. All services are read live.
import { COVER } from './sim.js';

const API = 'https://api3.geo.admin.ch/rest/services/api';
const STAC = 'https://data.geo.admin.ch/api/stac/v1/collections/ch.swisstopo.swissalti3d/items';
const GEOTIFF = 'https://cdn.jsdelivr.net/npm/geotiff@3.0.5/+esm';
const LAYER = {
  loose: 'ch.swisstopo.geologie-swissgeocover2d_unconsolidated',
  rock: 'ch.swisstopo.geologie-swissgeocover2d_bedrock',
  areas: 'ch.swisstopo.geologie-swissgeocover2d_surfaces',
  points: 'ch.swisstopo.geologie-swissgeocover2d_points',
  thickness: 'ch.swisstopo.geologie-lockergestein_maechtigkeitsmodell',
  cover: 'ch.bfs.arealstatistik-bodenbedeckung',
  tracers: 'ch.bafu.hydrogeologie-markierversuche'
};
export const MAX_SIDE = 30000, MAX_CELLS = 60000;
/** Cell size that keeps a model quick: about 12 000 cells. */
export const goodCell = (area) => { const c = Math.sqrt(area / 12000); return [5, 8, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120, 150, 200, 250].find((v) => v >= c * 0.93) ?? 300; };

async function json(url, options) {
  let last;
  for (let k = 0; k < 4; k++) {
    try {
      const r = await fetch(url, options);
      if (r.ok) return await r.json();
      last = new Error(`${new URL(url).host} answered ${r.status}`);
      if (r.status < 500 && r.status !== 429) break;
    } catch (e) { last = new Error(`${new URL(url).host} cannot be reached`); }
    await new Promise((r) => setTimeout(r, 600 * (k + 1)));
  }
  throw last;
}

export async function search(text) {
  const j = await json(`${API}/SearchServer?type=locations&sr=2056&limit=8&searchText=${encodeURIComponent(text)}`);
  return (j.results || []).map((x) => ({ label: x.attrs.label.replace(/<[^>]+>/g, ''), e: x.attrs.y, n: x.attrs.x }));
}

export async function identify(layer, box, more = '') {
  const b = box.map((v) => v.toFixed(1)).join(','), out = [];
  for (let off = 0; off < 4000; off += 200) {
    const j = await json(`${API}/MapServer/identify?geometryType=esriGeometryEnvelope&geometry=${b}&imageDisplay=800,800,96&mapExtent=${b}&tolerance=0&sr=2056&lang=de&geometryFormat=geojson&offset=${off}&layers=all:${layer}${more}`);
    out.push(...(j.results || []));
    if ((j.results || []).length < 200) break;
  }
  return out;
}
/** Everything of a layer inside a box, in parallel tiles. */
async function collect(layer, [e0, n0, e1, n1], step, more) {
  const tiles = [], found = new Map();
  for (let e = e0; e < e1; e += step) for (let n = n0; n < n1; n += step) tiles.push([e, n, Math.min(e1, e + step), Math.min(n1, n + step)]);
  let i = 0;
  await Promise.all(Array.from({ length: 8 }, async () => { while (i < tiles.length) for (const x of await identify(layer, tiles[i++], more)) found.set(x.id ?? x.featureId ?? found.size, x); }));
  return [...found.values()];
}

export function boxOf(p, d = 0) {
  const x = p.map((q) => q[0]), y = p.map((q) => q[1]);
  return [Math.min(...x) - d, Math.min(...y) - d, Math.max(...x) + d, Math.max(...y) + d];
}
export function areaOf(p) { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] - p[i][0]) * (p[j][1] + p[i][1]); return Math.abs(a / 2); }
export function insidePolygon(x, y, p) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}

export function degreesOf([e, n]) {
  const y = (e - 2600000) / 1e6, x = (n - 1200000) / 1e6;
  return [(2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y ** 3) * 100 / 36,
    (16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.014 * x ** 3) * 100 / 36];
}

/** swissALTI3D as one height grid (2 m tiles, thinned while reading for large areas). */
async function heights(box, R, status) {
  const a = degreesOf([box[0] - 200, box[1] - 200]), b = degreesOf([box[2] + 200, box[3] + 200]), files = new Map();
  let url = `${STAC}?limit=100&bbox=${[...a, ...b].map((v) => v.toFixed(5)).join(',')}`;
  for (let k = 0; k < 8 && url; k++) {
    const j = await json(url);
    for (const f of j.features) {
      const m = /_(\d{4})_(\d{4})-(\d{4})$/.exec(f.id), href = m && Object.values(f.assets).map((v) => v.href).find((h) => /_2_2056_5728\.tif$/.test(h));
      const key = m && m[2] + '-' + m[3];
      if (href && (!files.has(key) || files.get(key).year < +m[1])) files.set(key, { year: +m[1], url: href, e: m[2] * 1000, n: m[3] * 1000 });
    }
    url = j.links.find((l) => l.rel === 'next')?.href;
  }
  const todo = [...files.values()].filter((t) => t.e < box[2] && t.e + 1000 > box[0] && t.n < box[3] && t.n + 1000 > box[1]);
  if (!todo.length) throw new Error('swisstopo has no terrain here');
  const e0 = Math.floor(box[0] / 1000) * 1000, n0 = Math.floor(box[1] / 1000) * 1000;
  const cols = (Math.ceil(box[2] / 1000) * 1000 - e0) / R, rows = (Math.ceil(box[3] / 1000) * 1000 - n0) / R, N = 1000 / R;
  const z = new Float32Array(cols * rows).fill(NaN);
  const { fromUrl } = await import(GEOTIFF);
  let i = 0, done = 0;
  await Promise.all(Array.from({ length: 10 }, async () => {
    while (i < todo.length) {
      const t = todo[i++], file = await fromUrl(t.url, { blockSize: 524288, cacheSize: 40 });
      const image = await file.getImage();
      const [d] = await image.readRasters({ width: N, height: N, samples: [0], resampleMethod: 'bilinear' });
      const c0 = (t.e - e0) / R, r0 = (t.n - n0) / R;
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { const v = d[(N - 1 - r) * N + c]; if (v > 0 && v < 5000) z[c0 + c + (r0 + r) * cols] = v; }
      status('TERRAIN', ++done / todo.length);
    }
  }));
  const years = todo.map((t) => t.year);
  return {
    years: [Math.min(...years), Math.max(...years)],
    at(e, n) {
      const x = Math.min(cols - 1.001, Math.max(0, (e - e0) / R - 0.5)), y = Math.min(rows - 1.001, Math.max(0, (n - n0) / R - 0.5));
      const c = x | 0, r = y | 0, u = x - c, v = y - r, k = c + r * cols;
      return (z[k] * (1 - u) + z[k + 1] * u) * (1 - v) + (z[k + cols] * (1 - u) + z[k + cols + 1] * u) * v;
    }
  };
}

/** The same terrain as single points from the height service: light enough for whole valleys. */
async function sampled(box, R, status) {
  const cols = Math.ceil((box[2] - box[0]) / R) + 1, rows = Math.ceil((box[3] - box[1]) / R) + 1, z = new Float32Array(cols * rows).fill(NaN);
  const per = Math.max(1, Math.floor(2400 / cols)), jobs = []; for (let r = 0; r < rows; r += per) jobs.push(r);
  let i = 0, done = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (i < jobs.length) {
      const r0 = jobs[i++], line = [], cell = [];
      // One line that runs to and fro over the points of a few rows.
      for (let r = r0; r < Math.min(rows, r0 + per); r++) for (let k = 0; k < cols; k++) { const c = (r - r0) % 2 ? cols - 1 - k : k; line.push([+(box[0] + c * R).toFixed(1), +(box[1] + r * R).toFixed(1)]); cell.push(c + r * cols); }
      const a = await json(`${API.slice(0, -4)}/profile.json?sr=2056&nb_points=2&distinct_points=true`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'LineString', coordinates: line }) });
      for (const q of a) { const c = Math.round((q.easting - box[0]) / R), r = Math.round((q.northing - box[1]) / R), h = q.alts.DTM2 ?? q.alts.COMB; if (c >= 0 && c < cols && r >= 0 && r < rows && h > 0) z[c + r * cols] = h; }
      status('TERRAIN', ++done / jobs.length);
    }
  }));
  if (!z.some((v) => v > 0)) throw new Error('swisstopo has no terrain here');
  return {
    years: null,
    at(e, n) {
      const x = Math.min(cols - 1.001, Math.max(0, (e - box[0]) / R)), y = Math.min(rows - 1.001, Math.max(0, (n - box[1]) / R)), c = x | 0, r = y | 0, u = x - c, v = y - r, k = c + r * cols;
      return (z[k] * (1 - u) + z[k + 1] * u) * (1 - v) + (z[k + cols] * (1 - u) + z[k + cols + 1] * u) * v;
    }
  };
}

/** Terrain files for a slope; for valleys, or when the files come too slowly, the height service. */
async function terrain(box, dx, status) {
  const light = () => sampled(box, dx / 2, status);
  if (dx >= 75) return light();
  let late = false;
  const files = heights(box, dx < 20 ? 4 : 5, (...t) => { if (!late) status(...t); });
  const first = await Promise.race([files.catch((e) => { console.warn(e); return null; }), new Promise((r) => setTimeout(r, 30000, null))]);
  late = true;
  return first ?? light();
}

// ----------------------------------------------------------------- geology

// Hydraulic conductivity in m/s. Orders of magnitude from textbooks, not measured here.
const LOOSE = [
  [/blockschutt|bergsturz/i, 5e-4, 'Block debris'], [/bachschutt|kegel|fächer|gemischter schutt/i, 1e-4, 'Stream debris'],
  [/hangschutt|gehängeschutt/i, 4e-5, 'Slope debris'], [/schotter|kies|alluv|fluv/i, 5e-4, 'Gravel'],
  [/sackung|zerrüttet/i, 3e-5, 'Broken slide mass'], [/rutsch/i, 5e-6, 'Landslide'],
  [/sumpf|torf|moor|see(ablagerung|ton)|lehm|ton/i, 3e-7, 'Marsh, clay'], [/hanglehm|verwitterung/i, 2e-6, 'Slope loam'],
  [/morän|till|glazi/i, 4e-6, 'Moraine']
];
const ROCK = [
  [/rauwacke|gips/i, 1e-6, 'Cellular dolomite, gypsum'], [/kalkstein|dolomit|malm|marmor/i, 5e-7, 'Limestone, dolomite'],
  [/schiefer: kalkig|kalkschiefer|sandig-kalkig/i, 1.2e-7, 'Calcareous schist'], [/sandstein|konglomerat|nagelfluh/i, 1.5e-7, 'Sandstone, conglomerate'],
  [/tonschiefer|schiefer: tonig|mergel|ton/i, 4e-8, 'Clay schist, marl'], [/schiefer/i, 8e-8, 'Schist'],
  [/gneis|granit|kristallin|amphibolit|prasinit|ophiolit|serpentin/i, 5e-8, 'Crystalline rock']
];
const find = (list, text, other) => list.find(([re]) => re.test(text)) ?? other;
/** Colours of the geological classes, shared by view and legend. */
export const GEO_COLOUR = {
  'Block debris': '#e1d0ae', 'Stream debris': '#d8c69e', 'Slope debris': '#d2bd93', Gravel: '#dfd7b1', 'Broken slide mass': '#cfae8b', Landslide: '#c49f82',
  'Marsh, clay': '#a3a893', 'Slope loam': '#c1b294', Moraine: '#b6bc9c', 'Loose ground': '#c5b89f',
  'Cellular dolomite, gypsum': '#e1c092', 'Limestone, dolomite': '#abbdc1', 'Calcareous schist': '#a1afae', 'Sandstone, conglomerate': '#cbb88e',
  'Clay schist, marl': '#979594', Schist: '#a5a6a4', 'Crystalline rock': '#c5a8a3', Rock: '#aaa69d'
};

/** Fill `paint(cell, properties)` for every cell whose centre lies in a polygon. */
function rasterise(features, grid, paint) {
  const { nx, ny, dx, E, N } = grid;
  for (const f of features) {
    const g = f.geometry;
    if (!g) continue;
    for (const rings of g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []) {
      const [, y0, , y1] = boxOf(rings[0]);
      for (let j = Math.max(0, Math.floor((y0 - N) / dx)); j <= Math.min(ny - 1, Math.floor((y1 - N) / dx)); j++) {
        const y = N + (j + 0.5) * dx, X = [];
        for (const r of rings) for (let i = 1; i < r.length; i++) if ((r[i][1] > y) !== (r[i - 1][1] > y)) X.push(r[i][0] + ((y - r[i][1]) * (r[i - 1][0] - r[i][0])) / (r[i - 1][1] - r[i][1]));
        X.sort((a, b) => a - b);
        for (let q = 0; q + 1 < X.length; q += 2) for (let i = Math.max(0, Math.ceil((X[q] - E) / dx - 0.5)); i <= Math.min(nx - 1, Math.floor((X[q + 1] - E) / dx - 0.5)); i++) paint(i + j * nx, f.properties);
      }
    }
  }
}

function coverOf(p) {
  const t = Object.entries(p).filter(([k, v]) => typeof v === 'string' && !/_fr|_it|_en|_rm/.test(k)).map(([, v]) => v).join(' ').toLowerCase();
  if (/wald|baum|gehölz/.test(t)) return /gebüsch|strauch|buschwald/.test(t) ? COVER.SHRUB : COVER.FOREST;
  if (/gebüsch|busch|strauch/.test(t)) return COVER.SHRUB;
  if (/fels|geröll|vegetationslos|schutt|sand/.test(t)) return COVER.BARE;
  if (/befestigt|gebäude|künstlich|treibhaus/.test(t)) return COVER.SEALED;
  if (/wasser|gletscher|firn/.test(t)) return COVER.WATER;
  return COVER.GRASS;
}

/** Grid for the ways of the water, much finer than the model: fold cells per model cell. */
function flowGrid(dem, { nx, ny, dx, E, N, z, inside }, fold) {
  while (fold > 1 && nx * ny * fold * fold > 1.2e6) fold--;
  const fx = nx * fold, fy = ny * fold, d = dx / fold, h = new Float32Array(fx * fy), ok = new Uint8Array(fx * fy);
  for (let j = 0; j < fy; j++) for (let i = 0; i < fx; i++) { const c = i + j * fx, m = ((i / fold) | 0) + ((j / fold) | 0) * nx, v = dem.at(E + (i + 0.5) * d, N + (j + 0.5) * d); h[c] = Number.isFinite(v) ? v : z[m]; ok[c] = inside[m]; }
  return { nx: fx, ny: fy, dx: d, z: h, inside: ok, fold };
}

function preview(dem, { nx, ny, dx, E, N }, polygon) {
  const fold = Math.max(1, Math.min(3, Math.floor(Math.sqrt(120000 / (nx * ny))))), fx = nx * fold, fy = ny * fold, d = dx / fold, z = new Float32Array(fx * fy), valid = new Uint8Array(fx * fy);
  for (let j = 0; j < fy; j++) for (let i = 0; i < fx; i++) { const c = i + j * fx, v = dem.at(E + (i + 0.5) * d, N + (j + 0.5) * d); z[c] = Number.isFinite(v) ? v : 0; valid[c] = Number.isFinite(v) && insidePolygon(E + (Math.floor(i / fold) + 0.5) * dx, N + (Math.floor(j / fold) + 0.5) * dx, polygon) ? 1 : 0; }
  return { nx: fx, ny: fy, dx: d, z, valid, fold };
}

/** Closer heights for a valley: read afterwards, because they take a minute. */
export async function refineSite(site, status = () => {}) {
  const { nx, ny, dx, E, N, z, inside } = site; let fold = Math.ceil(dx / 24); while (nx * ny * fold * fold > 6e5) fold--;
  if (fold <= site.flow.fold) return null;
  const d = dx / fold, dem = await sampled([E + d / 2, N + d / 2, E + nx * dx - d / 2, N + ny * dx - d / 2], d, (t, f) => status(f));
  const F = site.fine, fine = new Float32Array(F.z.length); for (let j = 0; j < F.ny; j++) for (let i = 0; i < F.nx; i++) { const c = i + j * F.nx, v = dem.at(E + (i + 0.5) * F.dx, N + (j + 0.5) * F.dx); fine[c] = Number.isFinite(v) ? v : F.z[c]; }
  return { flow: flowGrid(dem, { nx, ny, dx, E, N, z, inside }, fold), fine };
}

/**
 * Terrain at half a metre for some cells of a model. Returns close(x, y) in model metres, NaN elsewhere.
 * known: Map that keeps what was read.
 */
export async function closeUp(site, cells, known = new Map(), status = () => {}) {
  const { nx, dx, E, N } = site, R = 0.5, want = cells.filter((c) => !known.has(c)), k = Math.round(dx / R), tiles = new Map();
  if (want.length) {
    const { fromUrl } = await import(GEOTIFF);
    for (const c of want) { const e = E + (c % nx) * dx, n = N + Math.floor(c / nx) * dx; for (let a = Math.floor(e / 1000); a <= Math.floor((e + dx - 0.01) / 1000); a++) for (let b = Math.floor(n / 1000); b <= Math.floor((n + dx - 0.01) / 1000); b++) { const t = tiles.get(a + '-' + b) ?? tiles.set(a + '-' + b, []).get(a + '-' + b); t.push(c); } known.set(c, null); }
    let done = 0;
    for (const [key, list] of tiles) {
      const [a, b] = key.split('-').map((v) => v * 1000), p = degreesOf([a + 400, b + 400]), q = degreesOf([a + 600, b + 600]), j = await json(`${STAC}?limit=20&bbox=${[...p, ...q].map((v) => v.toFixed(5)).join(',')}`);
      const f = j.features.filter((x) => x.id.endsWith(`_${a / 1000}-${b / 1000}`)).sort((x, y) => (x.id < y.id ? 1 : -1))[0], url = f && Object.values(f.assets).map((v) => v.href).find((h) => /_0\.5_2056_5728\.tif$/.test(h)); if (!url) continue;
      const image = await (await fromUrl(url, { blockSize: 262144, cacheSize: 60 })).getImage(), W = image.getWidth();
      for (const c of list) {
        const e = E + (c % nx) * dx, n = N + Math.floor(c / nx) * dx, x0 = Math.max(0, Math.round((e - a) / R)), x1 = Math.min(W, Math.round((e + dx - a) / R)), y0 = Math.max(0, Math.round((b + 1000 - n - dx) / R)), y1 = Math.min(W, Math.round((b + 1000 - n) / R)); if (x1 <= x0 || y1 <= y0) continue;
        const [d] = await image.readRasters({ window: [x0, y0, x1, y1], samples: [0] }), g = known.get(c) ?? known.set(c, new Float32Array(k * k).fill(NaN)).get(c), ox = Math.round((a - e) / R) + x0, oy = Math.round((b + 1000 - n) / R) - 1 - y0;
        for (let r = 0; r < y1 - y0; r++) for (let i = 0; i < x1 - x0; i++) { const v = d[r * (x1 - x0) + i], X = ox + i, Y = oy - r; if (v > 0 && v < 5000 && X >= 0 && Y >= 0 && X < k && Y < k) g[X + Y * k] = v; }
        status(++done / want.length);
      }
    }
  }
  return (x, y) => { const i = Math.floor(x / dx), j = Math.floor(y / dx), g = known.get(i + j * nx); if (!g) return NaN; return g[Math.min(k - 1, Math.floor((x - i * dx) / R)) + Math.min(k - 1, Math.floor((y - j * dx) / R)) * k]; };
}

/**
 * polygon: outline in LV95, cell: size in m.
 * Returns the site for the model and all the pieces the interface shows.
 */
export async function loadSite({ polygon, cell }, status = () => {}, early = () => {}) {
  const [w, s, e, nn] = boxOf(polygon);
  if (e - w > MAX_SIDE * 1.02 || nn - s > MAX_SIDE * 1.02) throw new Error('The area is wider than 30 km');
  const dx = Math.max(cell, Math.ceil(Math.sqrt(((e - w) * (nn - s)) / MAX_CELLS)));
  const E = w - dx, N = s - dx, nx = Math.ceil((e - w) / dx) + 2, ny = Math.ceil((nn - s) / dx) + 2, n = nx * ny;
  const grid = { nx, ny, dx, E, N }, box = [E, N, E + nx * dx, N + ny * dx];
  status('TERRAIN', 0);
  const names = ['loose', 'rock', 'areas', 'points', 'thickness', 'cover', 'tracers'];
  const steps = { loose: 2500, rock: 5000, areas: 5000, points: 2000, thickness: 2000, cover: 1390, // larger boxes come back empty
     tracers: 5000 };
  const missing = [];
  let got_ = 0;
  const [dem, ...parts] = await Promise.all([
    // The bare terrain is shown as soon as it is there.
    terrain(box, dx, status).then((d) => { early(preview(d, grid, polygon)); return d; }),
    ...names.map((k) => collect(LAYER[k], box, steps[k], k === 'cover' ? '&timeInstant=2023' : '').catch((err) => { console.warn(k, err); missing.push(k); return []; }).then((r) => { status('GEOLOGY', ++got_ / names.length); return r; }))
  ]);
  const got = Object.fromEntries(names.map((k, i) => [k, parts[i]]));
  if (!got.cover.length && !missing.includes('cover')) missing.push('cover');

  const z = new Float64Array(n), inside = new Uint8Array(n);
  const m = dem.years ? Math.max(1, Math.min(5, Math.round(dx / 10))) : 2;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let sum = 0;
    for (let b = 0; b < m; b++) for (let a = 0; a < m; a++) sum += dem.at(E + (i + (a + 0.5) / m) * dx, N + (j + (b + 0.5) / m) * dx);
    z[i + j * nx] = sum / (m * m);
    inside[i + j * nx] = insidePolygon(E + (i + 0.5) * dx, N + (j + 0.5) * dx, polygon) && Number.isFinite(sum) ? 1 : 0;
  }
  // Cells beside the outline, or where a tile is missing, take the height of a neighbour.
  for (let k = 0, open = 1; k < 50 && open; k++) { open = 0; const o = z.slice(); for (let c = 0; c < n; c++) if (!Number.isFinite(o[c])) { const v = [c - 1, c + 1, c - nx, c + nx].map((q) => o[q]).find(Number.isFinite); if (v !== undefined) z[c] = v; else open++; } }
  // Finer surface for the drawing.
  const fold = Math.max(1, Math.min(4, Math.floor(Math.sqrt(260000 / n)), dem.years ? Math.round(dx / 10) : 3));
  const fx = nx * fold, fy = ny * fold, fine = new Float32Array(fx * fy);
  for (let j = 0; j < fy; j++) for (let i = 0; i < fx; i++) { const v = dem.at(E + ((i + 0.5) * dx) / fold, N + ((j + 0.5) * dx) / fold); fine[i + j * fx] = Number.isFinite(v) ? v : z[((i / fold) | 0) + ((j / fold) | 0) * nx]; }

  const flow = flowGrid(dem, { ...grid, z, inside }, dem.years ? Math.max(1, Math.min(10, Math.round(dx / 5))) : 2);

  // Thickness of the loose deposits: 250 m squares, smoothed between their centres.
  const thickness = new Float32Array(n).fill(got.thickness.length ? 0 : 4);
  if (got.thickness.length) {
    const T = got.thickness.map((f) => { const b = boxOf(f.geometry.coordinates[0]); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2, Math.max(0, f.properties.height || 0)]; });
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = E + (i + 0.5) * dx, y = N + (j + 0.5) * dx;
      let a = 0, b = 0;
      for (const [u, v, h] of T) { if (Math.abs(u - x) > 400) continue; const d = (u - x) ** 2 + (v - y) ** 2; if (d < 160000) { const k = Math.exp(-d / 20000); a += k * h; b += k; } }
      thickness[i + j * nx] = b > 0 ? a / b : 0;
    }
  }
  const kLoose = new Float32Array(n).fill(5e-6), kRock = new Float32Array(n).fill(8e-8), looseName = new Array(n).fill(null), rockName = new Array(n).fill('Rock');
  rasterise(got.rock, grid, (c, p) => { const [, k, name] = find(ROCK, `${p.litho_combined_de} ${p.gmu_de}`, [0, 8e-8, 'Rock']); kRock[c] = k; rockName[c] = name; });
  rasterise(got.loose, grid, (c, p) => {
    const [, k, name] = find(LOOSE, `${p.runc_litho_de} ${p.runc_morpholo_de ?? ''}`, [0, 5e-6, 'Loose ground']);
    // Marsh patches are drawn on top of other deposits.
    if (looseName[c] === 'Marsh, clay') return;
    kLoose[c] = k; looseName[c] = name;
    if (thickness[c] < 1.5) thickness[c] = 1.5;
  });
  const slide = new Uint8Array(n);
  rasterise(got.areas, grid, (c, p) => { if (/sackung|rutsch/i.test(p.kind_de || '')) slide[c] = 1; });
  // Rock that has moved as a whole is broken and lets more water through.
  for (let c = 0; c < n; c++) { if (slide[c]) kRock[c] *= 5; if (!looseName[c]) thickness[c] = Math.min(thickness[c], 1.5); if (thickness[c] < 0.4) thickness[c] = 0.4; }

  const cover = new Uint8Array(n);
  if (got.cover.length) {
    const map = new Map();
    for (const f of got.cover) { const g = f.geometry, q = g.type === 'Point' ? g.coordinates : (() => { const b = boxOf(g.type === 'Polygon' ? g.coordinates[0] : g.coordinates[0][0] ?? [g.coordinates[0]]); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; })(); map.set(Math.floor(q[0] / 100) + ',' + Math.floor(q[1] / 100), coverOf(f.properties)); }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const v = map.get(Math.floor((E + (i + 0.5) * dx) / 100) + ',' + Math.floor((N + (j + 0.5) * dx) / 100)); cover[i + j * nx] = v ?? COVER.GRASS; }
  } else for (let c = 0; c < n; c++) cover[c] = z[c] > 2300 ? COVER.BARE : COVER.GRASS;

  // Slope and aspect: south faces evaporate more and melt earlier.
  const sun = new Float32Array(n).fill(1);
  for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const c = i + j * nx, gx = (z[c + 1] - z[c - 1]) / (2 * dx), gy = (z[c + nx] - z[c - nx]) / (2 * dx);
    const l = Math.sqrt(1 + gx * gx + gy * gy), alt = (50 * Math.PI) / 180;
    sun[c] = Math.max(0.55, Math.min(1.35, (gy * Math.cos(alt) + Math.sin(alt)) / l / Math.sin(alt)));
  }

  // Springs of the geological map.
  const springs = [], used = new Map();
  for (const f of got.points) {
    if (!/quelle/i.test(f.properties.kind_de || '')) continue;
    const g = f.geometry, q = g.type === 'Point' ? g.coordinates : g.coordinates[0];
    const i = Math.floor((q[0] - E) / dx), j = Math.floor((q[1] - N) / dx), c = i + j * nx;
    if (i < 1 || j < 1 || i >= nx - 1 || j >= ny - 1 || !inside[c]) continue;
    const captured = /^gefasst/i.test(f.properties.spec_de || '');
    if (used.has(c)) { const s0 = used.get(c); s0.count++; if (captured) { s0.captured = true; s0.depth = 3; } continue; }
    const sp = { cell: c, e: q[0], n: q[1], z: z[c], captured, depth: captured ? 3 : 1, count: 1 };
    used.set(c, sp); springs.push(sp);
  }
  springs.sort((a, b) => b.captured - a.captured || b.z - a.z);
  springs.forEach((q, i) => { q.id = i + 1; });
  const tracers = got.tracers.map((f) => ({ e: f.geometry.coordinates[0], n: f.geometry.coordinates[1], date: f.properties.datum, dye: f.properties.markierstoff })).filter((t) => insidePolygon(t.e, t.n, polygon));
  return {
    nx, ny, dx, E, N, z, inside, cover, thickness, kLoose, kRock, sun, springs, looseName, rockName, slide, polygon,
    fine: { nx: fx, ny: fy, dx: dx / fold, z: fine, fold }, flow, tracers, flight: dem.years, missing,
    counts: { springs: got.points.filter((f) => /quelle/i.test(f.properties.kind_de || '')).length, cover: got.cover.length }
  };
}
