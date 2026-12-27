// Daily weather from the open data of MeteoSwiss, 1900 until yesterday.
const HOST = 'https://data.geo.admin.ch/ch.meteoschweiz.';
const SETS = ['ogd-smn', 'ogd-smn-precip', 'ogd-nime'];
const DAY = 86400e3;
export const dayNumber = (iso) => Math.round(Date.parse(iso + 'T00:00:00Z') / DAY);
export const isoOf = (d) => new Date(d * DAY).toISOString().slice(0, 10);
export const yearDay = (d) => { const t = new Date(d * DAY); return Math.round((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / DAY) + 1; };
/** Hydrological year: October to September, named after the year it ends in. */
export const hydroYear = (d) => { const t = new Date(d * DAY); return t.getUTCFullYear() + (t.getUTCMonth() >= 9 ? 1 : 0); };

const text = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`MeteoSwiss answered ${r.status}`); return new TextDecoder('latin1').decode(await r.arrayBuffer()); };
const rows = (t) => t.trim().split(/\r?\n/).map((l) => l.split(';'));

let stations;
async function allStations() {
  stations ??= Promise.all(SETS.map(async (set) => {
    const [head, ...body] = rows(await text(`${HOST}${set}/${set}_meta_stations.csv`));
    const at = (re) => head.findIndex((h) => re.test(h)), [id, name, z, e, n] = [0, at(/station_name/) < 0 ? 1 : at(/station_name/), at(/height_masl/), at(/lv95_east/), at(/lv95_north/)];
    return body.map((r) => ({ set, id: r[id], name: r[name], z: +r[z], e: +r[e], n: +r[n] })).filter((s) => s.e > 0);
  })).then((l) => l.flat());
  return stations;
}

const files = new Map();
/** One station: Map-free arrays, value per day number. */
async function series({ set, id }) {
  const key = set + id;
  if (!files.has(key)) files.set(key, (async () => {
    const a = id.toLowerCase(), out = { p: new Map(), t: new Map() };
    for (const f of ['historical', 'recent']) {
      let t;
      try { t = await text(`${HOST}${set}/${a}/${set}_${a}_d_${f}.csv`); } catch { continue; }
      const [head, ...body] = rows(t), P = head.indexOf('rre150d0'), T = head.indexOf('tre200d0');
      for (const r of body) {
        const s = r[1], d = Math.round(Date.UTC(+s.slice(6, 10), +s.slice(3, 5) - 1, +s.slice(0, 2)) / DAY);
        if (P > 0 && r[P] !== '' && r[P] !== undefined) out.p.set(d, +r[P]);
        if (T > 0 && r[T] !== '' && r[T] !== undefined) out.t.set(d, +r[T]);
      }
    }
    return out;
  })());
  return files.get(key);
}

const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

/**
 * Weather for a place: precipitation and temperature from near stations, gaps
 * filled from the next ones after scaling to the first.
 */
export async function loadWeather(e, n, z, status = () => {}) {
  status('WEATHER STATIONS');
  const list = (await allStations()).map((s) => ({ ...s, d: Math.hypot(s.e - e, s.n - n) })).sort((a, b) => a.d - b.d);
  const take = async (kind, count, since, reach) => {
    const got = [], names = new Set();
    for (const s of list) {
      if (s.d > reach || got.length >= count) break;
      if (names.has(s.id) || (kind === 't' && s.set !== 'ogd-smn')) continue;
      const v = (await series(s))[kind];
      if (v.size < 3000) continue;
      let last = -Infinity, first = Infinity;
      for (const d of v.keys()) { if (d > last) last = d; if (d < first) first = d; }
      if (last < Date.now() / DAY - 40 || first > since) continue;
      names.add(s.id); got.push({ ...s, v, first, last });
      status(`WEATHER ${s.name.toUpperCase()}`);
    }
    return got;
  };
  const since = dayNumber('1972-01-01');
  const P = await take('p', 4, since, 40000), T = await take('t', 3, dayNumber('1985-01-01'), 80000);
  if (!P.length || !T.length) throw new Error('No long weather series near this place');
  const from = Math.max(P[0].first, Math.min(...T.map((s) => s.first))), to = Math.min(Math.max(...P.map((s) => s.last)), Math.max(...T.map((s) => s.last)));
  const N = to - from + 1;

  // Precipitation: the two nearest stations averaged by distance, the others fill gaps.
  const main = P[0], ratio = P.map((s) => { let a = 0, b = 0; for (const [d, v] of s.v) { const m = main.v.get(d); if (m !== undefined) { a += m; b += v; } } return b > 0 ? a / b : 1; });
  // Change with height, from the long-term means of the stations.
  const sums = P.map((s, i) => ({ z: s.z, f: 1 / ratio[i] }));
  const mz = mean(sums.map((q) => q.z)), mf = mean(sums.map((q) => q.f));
  const spread = sums.reduce((s, q) => s + (q.z - mz) ** 2, 0);
  const found = spread > 40000 ? sums.reduce((s, q) => s + (q.z - mz) * (q.f - mf), 0) / spread : 0.0003;
  const rain = Math.max(0.0001, Math.min(0.0006, found));
  const weight = P.map((s) => 1 / Math.max(1000, s.d) ** 2);
  const p = new Float32Array(N), t = new Float32Array(N).fill(NaN);
  let filled = 0;
  for (let i = 0; i < N; i++) {
    let a = 0, b = 0;
    for (let q = 0; q < P.length; q++) { const v = P[q].v.get(from + i); if (v !== undefined) { a += weight[q] * v * ratio[q]; b += weight[q]; if (b > 0 && q >= 1) break; } }
    if (b > 0) p[i] = a / b / 1000; else filled++;
  }
  // Temperature reduced to the height of the first station with 0.55 °C per 100 m.
  const zt = T[0].z;
  const shift = T.map((s) => { if (s === T[0]) return 0; const x = []; for (const [d, v] of s.v) { const m = T[0].v.get(d); if (m !== undefined && d % 7 === 0) x.push(m - v); } return x.length ? mean(x) : (s.z - zt) * 0.0055; });
  for (let i = 0; i < N; i++) for (let q = 0; q < T.length; q++) { const v = T[q].v.get(from + i); if (v !== undefined) { t[i] = v + shift[q]; break; } }
  for (let i = 0; i < N; i++) if (!(t[i] === t[i])) t[i] = i ? t[i - 1] : 5;
  return {
    from, to, p, t, zp: main.z, zt, gradient: { rain, temp: -0.0055 }, filled,
    stations: { p: P.slice(0, 2).map((s) => ({ name: s.name, z: s.z, km: s.d / 1000, from: s.first })), t: T.slice(0, 1).map((s) => ({ name: s.name, z: s.z, km: s.d / 1000 })) }
  };
}

/** Totals per hydrological year at the place's height, with ranks. */
export function yearTable(w, z = w.zp) {
  const m = new Map();
  for (let i = 0; i < w.p.length; i++) {
    const y = hydroYear(w.from + i), k = m.get(y) ?? m.set(y, { year: y, days: 0, p: 0, t: 0, winter: 0 }).get(y);
    const v = w.p[i] * 1000 * (1 + w.gradient.rain * (z - w.zp)), mo = new Date((w.from + i) * DAY).getUTCMonth();
    k.days++; k.p += v; k.t += w.t[i] + w.gradient.temp * (z - w.zt); if (mo >= 9 || mo < 4) k.winter += v;
  }
  const list = [...m.values()].filter((k) => k.days > 360).map((k) => ({ ...k, t: k.t / k.days }));
  const rank = (key, up) => { const s = [...list].sort((a, b) => (up ? a[key] - b[key] : b[key] - a[key])); s.forEach((k, i) => { k['rank_' + key] = i + 1; }); };
  rank('p', true); rank('winter', true); rank('t', false);
  return list;
}

/**
 * Weather for the days after the record: a real hydrological year, repeated.
 * kind: 'dry', 'average', 'wet', 'last' or a year. climate: { warming, summerWarming in °C
 * against 1991–2020, summer, winter: rain in per cent of that year }.
 */
export function future(w, kind, years, climate = null) {
  const all = yearTable(w), sorted = [...all].sort((a, b) => a.p - b.p);
  const pick = { dry: sorted[Math.floor(0.05 * sorted.length)], average: sorted[sorted.length >> 1], wet: sorted[Math.floor(0.95 * sorted.length)], last: all.at(-1) }[kind] ?? all.find((y) => y.year === +kind) ?? all.at(-1);
  const start = dayNumber(`${pick.year - 1}-10-01`), N = Math.round(years * 365), p = new Float32Array(w.p.length + N), t = new Float32Array(w.p.length + N);
  p.set(w.p); t.set(w.t);
  // Recent years already carry part of the warming: Switzerland +2.0 °C in 1991–2020, +2.9 °C in 2024.
  const done = 0.9 * Math.max(0, Math.min(1, (pick.year - 2005) / 19));
  for (let i = 0; i < N; i++) {
    const day = yearDay(w.to + 1 + i), shift = (day - 274 + 365) % 365, k = Math.min(w.p.length - 1, start - w.from + shift), at = w.p.length + i;
    p[at] = w.p[k]; t[at] = w.t[k];
    if (!climate) continue;
    const summer = day > 151 && day < 244, winter = day < 60 || day > 334;
    p[at] *= (summer ? climate.summer : winter ? climate.winter : 100) / 100;
    t[at] += Math.max(0, (summer ? climate.summerWarming : climate.warming) - done);
  }
  return { ...w, to: w.to + N, measured: w.to, p, t, like: pick.year };
}

/**
 * Climate CH2025 (MeteoSwiss, ETH Zurich): warming of the yearly and the summer mean
 * against 1991–2020 for a world 2 and 3 °C warmer. The scenarios say drier summers and
 * wetter winters; the percentages of rain here are assumptions that can be changed.
 */
export const CLIMATES = {
  now: null,
  two: { warming: 1.6, summerWarming: 2.1, summer: 95, winter: 105 },
  three: { warming: 2.9, summerWarming: 3.6, summer: 85, winter: 110 }
};

/**
 * The same record with an average stretch between two days: every month gets the
 * rain of the year closest to the 1991–2020 mean, scaled to it, and the mean temperature.
 */
export function averaged(w, a, b, { rain = true, warmth = true } = {}) {
  const month = new Map();
  for (let i = 0; i < w.p.length && w.from + i <= (w.measured ?? w.to); i++) {
    const key = isoOf(w.from + i).slice(0, 7), m = month.get(key) ?? month.set(key, { p: 0, t: 0, n: 0, at: i }).get(key);
    m.p += w.p[i]; m.t += w.t[i]; m.n++;
  }
  const normal = Array.from({ length: 12 }, (_, k) => {
    const l = [...month].filter(([key, m]) => +key.slice(5) === k + 1 && +key.slice(0, 4) >= 1991 && +key.slice(0, 4) <= 2020 && m.n > 27).map(([, m]) => m);
    const p = l.reduce((s, m) => s + m.p, 0) / l.length, t = l.reduce((s, m) => s + m.t / m.n, 0) / l.length;
    return { p, t, like: l.reduce((x, y) => (Math.abs(y.p - p) < Math.abs(x.p - p) ? y : x)) };
  });
  const p = w.p.slice(), t = w.t.slice();
  for (let d = Math.max(a, w.from); d <= Math.min(b, w.to); d++) {
    const iso = isoOf(d), i = d - w.from, N = normal[+iso.slice(5, 7) - 1], m = month.get(iso.slice(0, 7));
    if (rain) p[i] = w.p[N.like.at + Math.min(N.like.n - 1, +iso.slice(8) - 1)] * (N.p / N.like.p);
    if (warmth && m) t[i] += N.t - m.t / m.n;
  }
  return { ...w, p, t };
}

// ------------------------------------------------------------- projections

/** 0 winter (Dec–Feb), 1 spring, 2 summer, 3 autumn. */
const seasonOf = (d) => Math.floor(((new Date(d * DAY).getUTCMonth() + 1) % 12) / 3);

/** Straight line through values per year: slope, and how far it stands out from chance (t value). */
function line(points) {
  const n = points.length, mx = mean(points.map((q) => q[0])), my = mean(points.map((q) => q[1]));
  const sxx = points.reduce((s, [x]) => s + (x - mx) ** 2, 0), b = points.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / sxx;
  const rest = points.reduce((s, [x, y]) => s + (y - my - b * (x - mx)) ** 2, 0);
  return { slope: b, mean: my, t: b / Math.sqrt(rest / (n - 2) / sxx) };
}

/** Trends of the seasons in the measured record since 1981: °C and share of the rain per year. */
export function trends(w, since = 1981) {
  const end = w.measured ?? w.to, m = new Map();
  for (let i = 0; w.from + i <= end && i < w.p.length; i++) {
    const d = w.from + i, y = hydroYear(d);
    if (y < since) continue;
    const s = seasonOf(d), k = y * 4 + s, q = m.get(k) ?? m.set(k, { y, s, p: 0, t: 0, n: 0 }).get(k);
    q.p += w.p[i]; q.t += w.t[i]; q.n++;
  }
  return [0, 1, 2, 3].map((s) => {
    const l = [...m.values()].filter((q) => q.s === s && q.n > 85), T = line(l.map((q) => [q.y, q.t / q.n])), P = line(l.map((q) => [q.y, q.p]));
    return { warming: T.slope, sureT: Math.abs(T.t) > 2, rain: P.slope / P.mean, sureP: Math.abs(P.t) > 2 };
  });
}

/**
 * Weather up to a year in the future. Real hydrological years since 1991 follow each
 * other in a drawn order, moved to the climate of the year they stand for.
 * path: 'today'  climate of 2026 without further change
 *       'trend'  the measured trends continue in a straight line; rain only where its trend stands out from chance
 *       'two'    Climate CH2025, 2 °C world from 2050 on
 *       'three'  Climate CH2025, 3 °C world in 2100, unchanged afterwards
 * The same seed gives the same weather, so versions of the land can be compared.
 */
export function projected(w, year, path = 'trend', seed = 1) {
  const end = w.to, now = 2026, T = trends(w), to = dayNumber(`${year}-12-31`), N = to - end;
  const p = new Float32Array(w.p.length + N), t = new Float32Array(w.p.length + N); p.set(w.p); t.set(w.t);
  const pool = yearTable(w).map((q) => q.year).filter((y) => y >= 1991 && dayNumber(`${y - 1}-10-01`) >= w.from);
  let s = (seed * 2654435761) >>> 0; const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const world = { two: { year: 2050, t: [1.43, 1.43, 2.1, 1.43], p: [1.05, 1, 0.95, 1] }, three: { year: 2100, t: [2.67, 2.67, 3.6, 2.67], p: [1.1, 1, 0.85, 1] } }[path];
  // Temperature against the present, and rain as a factor, for a season of a year to come.
  const change = (Y, q) => {
    if (path === 'trend') return [T[q].warming * (Y - now), T[q].sureP ? Math.max(0.5, Math.min(1.5, 1 + T[q].rain * (Y - now))) : 1];
    if (!world) return [0, 1];
    const f = Math.max(0, Math.min(1, (Y - now) / (world.year - now))), had = Math.max(0, T[q].warming * (now - 2005.5));
    return [f * Math.max(0, world.t[q] - had), 1 + f * (world.p[q] - 1)];
  };
  const years = [];
  let source = 0, current = 0;
  for (let i = 0; i < N; i++) {
    const d = end + 1 + i, Y = hydroYear(d);
    if (Y !== current) { current = Y; source = pool[Math.floor(rnd() * pool.length)]; years.push([Y, source]); }
    const k = Math.min(w.p.length - 1, dayNumber(`${source - 1}-10-01`) - w.from + ((yearDay(d) - 274 + 365) % 365)), q = seasonOf(d), [dt, fp] = change(Y, q), at = w.p.length + i;
    // The source year is first brought to the climate of the present.
    p[at] = w.p[k] * fp * (path === 'trend' && T[q].sureP ? Math.max(0.6, Math.min(1.6, 1 + T[q].rain * (now - source))) : 1);
    t[at] = w.t[k] + T[q].warming * (now - source) + dt;
  }
  return { ...w, to, measured: end, p, t, years, trends: T, path };
}
