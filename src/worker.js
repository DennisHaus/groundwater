// Runs one version of the site through its weather and sends the states back.
import { GroundSim, LAYERS } from './sim.js';
import { yearDay } from './weather.js';

export const COLUMNS = ['p', 't', 'melt', 'et', 'runoff', 'recharge', 'groundwater', 'snow', 'soil', 'springs', 'percolating', 'deficit', 'irrigation'];

onmessage = ({ data }) => {
  try { run(data); } catch (e) { postMessage({ type: 'error', message: e.message }); }
};

function run({ site, params, w, from, spin, every, frames = true, state = null, share = false, since = null }) {
  const s = new GroundSim(site, params);
  if (state) { s.load(state); spin = 0; } else s.start();
  const n = s.n, ns = site.springs.length, coarse = s.coarse, N = site.nest;
  const first = since ?? from - Math.round(spin * 365.25), total = w.to - first + 1, before = [];
  let days = [], flows = [], runSum = new Float32Array(n), fresh = new Float32Array(n), taken = new Float32Array(n), lost = new Float32Array(n), count = 0, told = performance.now(), whole = null, meanZ = 0;
  for (const c of s.order) meanZ += s.z[c] * s.w[c];
  for (let d = first; d <= w.to; d++) {
    // Before the record begins, its first years are used again.
    let i = d; while (i < w.from) i += 1461 * 4;
    const k = i - w.from;
    if (d === from) { s.uptake(); if (share) postMessage({ type: 'state', state: s.save() }); } if (N && d === w.to - 364 && d > from) whole = s.uptake();
    const r = s.step({ p: w.p[k], t: w.t[k], zp: w.zp, zt: w.zt, day: yearDay(d) }, w.gradient);
    if (d < from) { if (performance.now() - told > 200) { told = performance.now(); postMessage({ type: 'progress', done: (d - first) / total }); } continue; }
    r.t = w.t[k] + w.gradient.temp * (meanZ - w.zt);
    r.recharge = r.fresh; // without water that only came out and seeped in again
    for (const key of COLUMNS) days.push(key === 't' ? r.t : r[key] * 1000);
    // Wet ground beside a spring takes up and gives back water in turns from one day to the next.
    // The mean of two days takes this jitter of the calculation out and keeps the amount.
    for (let q = 0; q < ns; q++) { flows.push(0.5 * (s.spring[q] + (before[q] ?? s.spring[q]))); before[q] = s.spring[q]; }
    for (let c = 0; c < n; c++) { runSum[c] += s.run[c]; fresh[c] += s.fresh[c]; taken[c] += s.into[c]; lost[c] += s.leak[c]; }
    count++;
    if (count === every || d === w.to) {
      const f = { day: d, days: Float32Array.from(days), flows: Float32Array.from(flows) };
      const send = [f.days.buffer, f.flows.buffer];
      if (frames) {
        const u16 = () => new Uint16Array(n), u8 = () => new Uint8Array(n), clip = (v) => Math.max(0, Math.min(65535, Math.round(v)));
        f.depth = u16(); f.hang = u16(); f.sat = new Uint8Array(n * LAYERS); f.soil = u8(); f.snow = u16(); f.run = new Float32Array(n); f.stress = u8(); f.recharge = new Int16Array(n); f.taken = u16(); f.lost = u16();
        const all = [f.depth, f.hang, f.soil, f.snow, f.run, f.stress, f.recharge, f.taken, f.lost];
        for (const c of s.order) {
          f.depth[c] = clip((s.z[c] - s.head[c]) * 100); f.hang[c] = clip((s.U[c] / s.pu[c]) * 100);
          for (let l = 0; l < LAYERS; l++) f.sat[c * LAYERS + l] = Math.min(255, Math.round(1020 * s.water(c, l))); // full scale: a quarter of the volume
          f.soil[c] = Math.round(255 * Math.min(1, s.soil[c] / s.full[c])); f.snow[c] = clip(s.snow[c] * 1000);
          f.stress[c] = s.need[c] > 1e-4 ? Math.round(255 * Math.min(1, s.lack[c] / s.need[c])) : 0;
          f.run[c] = ((runSum[c] / count) * s.area[c]) / 86.4; // l/s
          // 0.01 mm a day
          f.recharge[c] = Math.max(-32000, Math.min(32000, Math.round((fresh[c] / count) * 1e5))); f.taken[c] = clip((taken[c] / count) * 1e5); f.lost[c] = clip((lost[c] / count) * 1e5);
        }
        // A divided cell shows the mean of its parts to everything that looks at the large grid.
        if (N) { const q2 = N.q ** 2; N.cells.forEach((c, k) => { for (const a of all) { let v = 0; for (let q = 0; q < q2; q++) v += a[coarse + k * q2 + q]; a[c] = a === f.run ? 0 : v / q2; } for (let l = 0; l < LAYERS; l++) { let v = 0; for (let q = 0; q < q2; q++) v += f.sat[(coarse + k * q2 + q) * LAYERS + l]; f.sat[c * LAYERS + l] = v / q2; } }); }
        send.push(...all.map((a) => a.buffer), f.sat.buffer);
        s.need.fill(0); s.lack.fill(0);
      }
      postMessage({ type: 'frame', frame: f, done: (d - first) / total }, send);
      days = []; flows = []; for (const a of [runSum, fresh, taken, lost]) a.fill(0); count = 0;
    }
  }
  // Water every half metre has taken up, mm in the last year.
  let fine = null; if (N) { const last = s.uptake(), years = Math.min(1, (w.to - from + 1) / 365); fine = last.map((v) => (v * 1000) / years); void whole; }
  postMessage({ type: 'end', fine }, fine ? [fine.buffer] : []);
}
