// Runs one version of the site through its weather and sends the states back.
import { GroundSim, LAYERS } from './sim.js';
import { yearDay } from './weather.js';

export const COLUMNS = ['p', 't', 'melt', 'et', 'runoff', 'recharge', 'groundwater', 'snow', 'soil', 'springs', 'percolating', 'deficit', 'irrigation'];

onmessage = ({ data }) => {
  try { run(data); } catch (e) { postMessage({ type: 'error', message: e.message }); }
};

function run({ site, params, w, from, spin, every, frames = true }) {
  const s = new GroundSim(site, params);
  s.start();
  const n = s.n, ns = site.springs.length;
  const first = from - Math.round(spin * 365.25), total = w.to - first + 1;
  const before = [];
  let days = [], flows = [], runSum = new Float32Array(n), rechargeSum = new Float32Array(n), count = 0, told = performance.now();
  for (let d = first; d <= w.to; d++) {
    // Before the record begins, its first years are used again.
    let i = d; while (i < w.from) i += 1461 * 4;
    const k = i - w.from;
    const r = s.step({ p: w.p[k], t: w.t[k], zp: w.zp, zt: w.zt, day: yearDay(d) }, w.gradient);
    if (d < from) { if (performance.now() - told > 200) { told = performance.now(); postMessage({ type: 'progress', done: (d - first) / total }); } continue; }
    r.t = w.t[k] + w.gradient.temp * (s.meanZ ??= site.z.reduce((a, z, c) => a + (site.inside[c] ? z : 0), 0) / s.order.length) - w.gradient.temp * w.zt;
    r.recharge -= r.seep;
    for (const key of COLUMNS) days.push(key === 't' ? r.t : r[key] * 1000);
    // Wet ground beside a spring takes up and gives back water in turns from one day to the next.
    // The mean of two days takes this jitter of the calculation out and keeps the amount.
    for (let q = 0; q < ns; q++) { flows.push(0.5 * (s.spring[q] + (before[q] ?? s.spring[q]))); before[q] = s.spring[q]; }
    for (let c = 0; c < n; c++) { runSum[c] += s.run[c]; rechargeSum[c] += s.recharge[c]; }
    count++;
    if (count === every || d === w.to) {
      const f = { day: d, days: Float32Array.from(days), flows: Float32Array.from(flows) };
      const send = [f.days.buffer, f.flows.buffer];
      if (frames) {
        f.depth = new Uint16Array(n); f.sat = new Uint8Array(n * LAYERS); f.soil = new Uint8Array(n); f.snow = new Uint16Array(n); f.run = new Float32Array(n); f.stress = new Uint8Array(n); f.recharge = new Uint16Array(n);
        for (const c of s.order) {
          f.depth[c] = Math.max(0, Math.round((s.z[c] - s.head[c]) * 100));
          for (let l = 0; l < LAYERS; l++) f.sat[c * LAYERS + l] = Math.round(255 * s.saturation(c, l));
          f.soil[c] = Math.round(255 * Math.min(1, s.soil[c] / s.full[c])); f.snow[c] = Math.min(65535, Math.round(s.snow[c] * 1000));
          f.stress[c] = s.need[c] > 1e-4 ? Math.round(255 * Math.min(1, s.lack[c] / s.need[c])) : 0;
          f.run[c] = (runSum[c] / count) * s.dx * s.dx / 86.4; // l/s
          f.recharge[c] = Math.min(65535, Math.round((rechargeSum[c] / count) * 1e5)); // 0.01 mm/day
        }
        send.push(f.depth.buffer, f.sat.buffer, f.soil.buffer, f.snow.buffer, f.run.buffer, f.recharge.buffer, f.stress.buffer);
        s.need.fill(0); s.lack.fill(0);
      }
      postMessage({ type: 'frame', frame: f, done: (d - first) / total }, send);
      days = []; flows = []; runSum.fill(0); rechargeSum.fill(0); count = 0;
    }
  }
  postMessage({ type: 'end' });
}
