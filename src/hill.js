// A made-up hillside with made-up weather: works without a connection and shows
// the principle. Three hollows, a moraine terrace, five springs.
import { COVER } from './sim.js';
import { dayNumber, yearDay } from './weather.js';

const noise = (x, y) => Math.sin(x * 1.7 + 2.1 * Math.sin(y * 0.9)) * Math.cos(y * 1.3 - 1.4 * Math.sin(x * 0.7));

export function makeHill() {
  const nx = 76, ny = 54, dx = 40, n = nx * ny, fold = 4;
  const height = (x, y) => {
    const u = x / (nx * dx), v = y / (ny * dx);
    const slope = 780 * Math.pow(u, 1.15) + 70 * Math.sin(u * 7.2) * (1 - u);            // steps in the slope
    const hollow = -60 * Math.sin(Math.PI * Math.min(1, u * 1.15)) * Math.pow(Math.cos(3 * Math.PI * v + 0.7 * u), 2);
    return 900 + slope + hollow + 7 * noise(x / 170, y / 170) + 3 * noise(x / 70 + 5, y / 70);
  };
  const z = new Float64Array(n), inside = new Uint8Array(n).fill(1), cover = new Uint8Array(n), thickness = new Float32Array(n), kLoose = new Float32Array(n), kRock = new Float32Array(n).fill(1e-7), sun = new Float32Array(n).fill(1);
  const looseName = new Array(n), rockName = new Array(n).fill('Calcareous schist');
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = i + j * nx, x = (i + 0.5) * dx, y = (j + 0.5) * dx, u = i / nx;
    z[c] = height(x, y);
    const terrace = u > 0.25 && u < 0.6;
    thickness[c] = terrace ? 9 + 5 * noise(x / 400, y / 400) : 1.5 + Math.max(0, 1.5 * noise(x / 300, y / 200));
    kLoose[c] = terrace ? 4e-6 : 3e-5; looseName[c] = terrace ? 'Moraine' : 'Slope debris';
    cover[c] = u > 0.9 ? COVER.BARE : noise(x / 330 + 3, y / 290) + 1.2 * (0.5 - Math.abs(u - 0.62) * 2.4) > 0.25 ? COVER.FOREST : COVER.GRASS;
    if (u > 0.3 && u < 0.38 && j > 22 && j < 29) cover[c] = COVER.SEALED;
  }
  const springs = [[0.58, 0.18, 1], [0.56, 0.5, 1], [0.6, 0.82, 1], [0.3, 0.33, 0], [0.22, 0.68, 0], [0.45, 0.16, 0]].map(([u, v, captured], q) => {
    // The lowest cell nearby lies in the hollow.
    const i0 = Math.round(u * nx), j0 = Math.round(v * ny); let c = i0 + j0 * nx;
    for (let j = j0 - 5; j <= j0 + 5; j++) if (j > 0 && j < ny - 1 && z[i0 + j * nx] < z[c]) c = i0 + j * nx;
    return { cell: c, e: ((c % nx) + 0.5) * dx, n: (Math.floor(c / nx) + 0.5) * dx, z: z[c], captured: !!captured, depth: captured ? 3 : 1, count: 1, id: q + 1 };
  });
  const fx = nx * fold, fy = ny * fold, fine = new Float32Array(fx * fy);
  for (let j = 0; j < fy; j++) for (let i = 0; i < fx; i++) fine[i + j * fx] = height(((i + 0.5) * dx) / fold, ((j + 0.5) * dx) / fold);
  const m = Math.round(dx / 5), gx = nx * m, gy = ny * m, flow = { nx: gx, ny: gy, dx: dx / m, z: new Float32Array(gx * gy), inside: new Uint8Array(gx * gy).fill(1), fold: m };
  for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) flow.z[i + j * gx] = height(((i + 0.5) * dx) / m, ((j + 0.5) * dx) / m);
  return { nx, ny, dx, E: 0, N: 0, z, inside, cover, thickness, kLoose, kRock, sun, springs, looseName, rockName, tracers: [], polygon: [[0, 0], [nx * dx, 0], [nx * dx, ny * dx], [0, ny * dx]], flow, fine: { nx: fx, ny: fy, dx: dx / fold, z: fine, fold }, flight: null, missing: [], counts: {}, invented: true };
}

/** Weather with wet and dry years, always the same. The last year is very dry. */
export function makeWeather() {
  const from = dayNumber('1975-01-01'), to = dayNumber('2026-12-20'), N = to - from + 1, p = new Float32Array(N), t = new Float32Array(N);
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let wet = false, drift = 0, year = 1;
  for (let i = 0; i < N; i++) {
    const day = yearDay(from + i), date = from + i;
    if (day === 274) year = 0.75 + 0.5 * rnd();
    const f = date > dayNumber('2025-10-01') ? 0.55 : year;
    wet = rnd() < (wet ? 0.62 : 0.26) * (0.6 + 0.4 * f);
    const season = 1 + 0.5 * Math.cos((2 * Math.PI * (day - 205)) / 365);
    p[i] = wet ? (-Math.log(1 - rnd() * 0.999) * 0.0062 * season * f) : 0;
    drift = 0.85 * drift + 1.9 * (rnd() - 0.5) * 2;
    t[i] = 7.2 - 9.3 * Math.cos((2 * Math.PI * (day - 18)) / 365) + drift + (date - dayNumber('2000-01-01')) * 0.00011 + (date > dayNumber('2025-10-01') ? 1 : 0);
  }
  return { from, to, p, t, zp: 1200, zt: 1200, gradient: { rain: 0.0003, temp: -0.0055 }, filled: 0, stations: null };
}
