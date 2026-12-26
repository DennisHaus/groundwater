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

/** Weather for the days after the record: an average, a dry or a wet year, repeated. */
export function future(w, kind, years) {
  const all = yearTable(w), sorted = [...all].sort((a, b) => a.p - b.p);
  const pick = { dry: sorted[Math.floor(0.05 * sorted.length)], average: sorted[sorted.length >> 1], wet: sorted[Math.floor(0.95 * sorted.length)], last: all.at(-1) }[kind];
  const start = dayNumber(`${pick.year - 1}-10-01`), N = Math.round(years * 365), p = new Float32Array(w.p.length + N), t = new Float32Array(w.p.length + N);
  p.set(w.p); t.set(w.t);
  for (let i = 0; i < N; i++) {
    const day = yearDay(w.to + 1 + i), shift = (day - 274 + 365) % 365, k = Math.min(w.p.length - 1, start - w.from + shift);
    p[w.p.length + i] = w.p[k]; t[w.p.length + i] = w.t[k];
  }
  return { ...w, to: w.to + N, measured: w.to, p, t, like: pick.year };
}
