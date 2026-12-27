// Works in the landscape as real shapes: terraces, trenches, basins, ditches. The
// terrain mesh is replaced below them by a finer one.
import { WORKS } from './design.js';
import { insidePolygon, boxOf } from './geo.js';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (v) => { const t = clamp(v); return t * t * (3 - 2 * t); };
function toLine(x, y, p, closed) {
  let d = Infinity;
  for (let i = closed ? 0 : 1; i < p.length; i++) { const [ax, ay] = p[(i + p.length - 1) % p.length], [bx, by] = p[i], l = (bx - ax) ** 2 + (by - ay) ** 2 || 1, t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l); d = Math.min(d, Math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y)); }
  return d;
}
/** What a surface is made of, for its colour. */
export const KIND = { land: 0, tread: 1, wall: 2, trench: 3, bank: 4, water: 5, floor: 6, ditch: 7, soil: 8, cover: 9, fill: 10, dam: 11 };

/**
 * Shapes of all works. base(x, y): height of the ground without them. grain: size of the
 * finest mesh cell; narrower forms are drawn as wide as the mesh can show.
 * wet: ponds are shown full of water.
 */
export function shapes(ops, base, grain = 0.5, wet = false) {
  const list = [];
  for (const o of ops) {
    if (!o.points || !WORKS[o.type] || o.type === 'intake') continue;
    const area = WORKS[o.type].kind === 'area', b = boxOf(o.points), s = { ...o, area, box: b };
    if (o.type === 'terraces' || o.type === 'swales') {
      // Mean slope and lowest point give the steps between the lines.
      let g = 0, n = 0, lo = Infinity; const q = Math.max(b[2] - b[0], b[3] - b[1]) / 24;
      for (let x = b[0]; x <= b[2]; x += q) for (let y = b[1]; y <= b[3]; y += q) if (insidePolygon(x, y, o.points)) { const z = base(x, y), e = 6; g += Math.hypot(base(x + e, y) - z, base(x, y + e) - z) / e; n++; lo = Math.min(lo, z); }
      s.slope = n ? Math.max(0.02, g / n) : 0.1; s.rise = s.slope * o.spacing; s.low = Number.isFinite(lo) ? lo : 0;
    }
    if (o.type === 'basin' || o.type === 'pond') {
      // A hollow on a slope needs a level rim: the earth dug above becomes a bank on the lower side.
      let lo = Infinity, hi = -Infinity; o.points.forEach((a, i) => { const c = o.points[(i + 1) % o.points.length]; for (let t = 0; t < 1; t += 0.1) { const z = base(a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t); lo = Math.min(lo, z); hi = Math.max(hi, z); } });
      s.low = Number.isFinite(lo) ? lo : 0; s.cascade = hi - lo > 1.6 * o.depth ? 1.5 * o.depth : 0;
      s.crest = Number.isFinite(lo) ? lo + Math.min(0.6 * o.depth, 0.5 * (hi - lo)) : 0;
    }
    s.reach = o.type === 'ditch' ? Math.max(1.5 * o.depth, 1.6 * grain) : o.type === 'dam' ? Math.max(0.6, grain) : 0;
    list.push(s);
  }
  /** Change of height and kind of surface at a point: [dz, kind]. */
  const at = (x, y) => {
    let dz = 0, kind = KIND.land;
    for (const s of list) {
      const b = s.box, m = s.reach; if (x < b[0] - m || y < b[1] - m || x > b[2] + m || y > b[3] + m) continue;
      if (s.area) {
        if (!insidePolygon(x, y, s.points)) continue;
        const d = toLine(x, y, s.points, true);
        if (s.type === 'terraces') {
          const z = base(x, y), u = (z - s.low) / s.rise, f = u - Math.floor(u), w = clamp((1.2 * grain) / s.spacing, 0.07, 0.3);
          // Level strip, then a wall up to the next one.
          const step = f < 1 - w ? 0.5 : 0.5 + (f - 1 + w) / w, edge = smooth(d / Math.min(3, 0.3 * s.spacing));
          dz += (step - f) * s.rise * edge; kind = f >= 1 - w && edge > 0.3 ? KIND.wall : KIND.tread;
        } else if (s.type === 'swales') {
          const z = base(x, y), u = (z - s.low) / s.rise, f = u - Math.floor(u), away = (f - 0.5) * s.spacing, half = Math.max(2 * s.depth, 1.5 * grain), edge = smooth(d / 2);
          if (Math.abs(away) < half) { dz -= s.depth * smooth((half - Math.abs(away)) / (0.55 * half)) * edge; kind = KIND.trench; }
          else if (away < 0 && away > -2 * half) { dz += 0.55 * s.depth * smooth(1 - Math.abs(away + 1.5 * half) / (0.5 * half)) * edge; kind = KIND.bank; } // the dug earth lies on the lower side
        } else if (s.type === 'basin' || s.type === 'pond') {
          const z = base(x, y), wide = Math.max(1.5 * s.depth, 1.5 * grain), k = smooth((d - 0.4 * wide) / (0.6 * wide)); let rim = Math.max(z, s.crest), bed = Math.max(z - s.depth, Math.min(z, s.crest - s.depth)), top = s.crest;
          if (s.cascade) { // on a slope: a stair of level basins with a bank below each
            const u = (z - s.low) / s.cascade, n = Math.floor(u), f = u - n, floor = s.low + n * s.cascade + 0.25 * s.depth; top = floor + s.depth; rim = Math.max(z, top);
            bed = f < 0.32 ? floor + s.depth * (1 - smooth((f - 0.2) / 0.12)) : floor + 2.5 * s.depth * smooth((f - 0.9) / 0.1);
          }
          const h = rim * (1 - k) + bed * k; dz += h - z; kind = k < 0.6 || h > top - 0.2 * s.depth ? KIND.bank : KIND.floor;
          if (s.type === 'pond' && h < top - 0.25) { kind = KIND.water; if (wet) dz += top - 0.25 - h; }
        }
        else if (s.type === 'level') { dz += s.height * smooth(d / Math.max(1.5 * Math.abs(s.height), 1.5 * grain)); kind = KIND.fill; }
        else if (s.type === 'soil') kind = KIND.soil;
        else if (s.type === 'cover') kind = KIND.cover + s.cover * 16;
      } else {
        const d = toLine(x, y, s.points, false); if (d > s.reach) continue;
        if (s.type === 'ditch') { dz -= s.depth * smooth((s.reach - d) / (0.75 * s.reach)); kind = KIND.ditch; }
        if (s.type === 'dam') { dz += 0.25; kind = KIND.dam; }
      }
    }
    return [dz, kind];
  };
  /** Does any work touch a square? */
  const touches = (x0, y0, x1, y1) => list.some((s) => {
    const b = s.box, m = s.reach; if (x1 < b[0] - m || y1 < b[1] - m || x0 > b[2] + m || y0 > b[3] + m) return false;
    const r = 0.71 * (x1 - x0), cx = 0.5 * (x0 + x1), cy = 0.5 * (y0 + y1); return s.area ? insidePolygon(cx, cy, s.points) || toLine(cx, cy, s.points, true) < r : toLine(cx, cy, s.points, false) < r + m;
  });
  return { list, at, touches };
}
