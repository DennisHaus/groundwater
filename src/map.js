// Window with the national map: search a place, draw an outline around a hillside.
import { search, areaOf, boxOf, goodCell, MAX_SIDE, MAX_CELLS } from './geo.js';

const MIN_CELL = 5;

// Tile matrix of the Swiss WMTS (EPSG:2056): metres per pixel for the levels 14 to 28.
const RES = [650, 500, 250, 100, 50, 20, 10, 5, 2.5, 2, 1.5, 1, 0.5, 0.25, 0.1], FIRST = 14;
const EAST = 2420000, NORTH = 1350000, TILE = 256;
const BASE = {
  grey: { label: 'GREY MAP', layer: 'ch.swisstopo.pixelkarte-grau', max: 13 },
  colour: { label: 'NATIONAL MAP', layer: 'ch.swisstopo.pixelkarte-farbe', max: 13 },
  image: { label: 'AERIAL IMAGE', layer: 'ch.swisstopo.swissimage', max: 14 }
};
const OVER = {
  points: ['SPRINGS (GEOLOGICAL MAP)', 'ch.swisstopo.geologie-swissgeocover2d_points'],
  water: ['GROUNDWATER MAP', 'ch.swisstopo.geologie-hydrogeologische_karte-grundwasservorkommen'],
  ground: ['LOOSE DEPOSITS', 'ch.swisstopo.geologie-swissgeocover2d_unconsolidated'],
  basins: ['CATCHMENTS', 'ch.bafu.wasser-teileinzugsgebiete_2']
};
const box = (e0, n0, e1, n1) => [[e0, n0], [e1, n0], [e1, n1], [e0, n1]];
export const EXAMPLES = {
  'FELDIS / VEULDEN': { cell: 50, polygon: box(2751400, 1183000, 2756600, 1186700) },
  'DOMLESCHG AND HEINZENBERG · WHOLE VALLEY': { cell: 120, polygon: box(2746500, 1172500, 2759500, 1188000) },
  'TSCHLIN · LOWER ENGADINE': { cell: 50, polygon: box(2825500, 1194200, 2829500, 1198600) },
  'BRIENZ / BRINZAULS': { cell: 40, polygon: box(2762400, 1169600, 2766200, 1173000) },
  'KANDERSTEG': { cell: 50, polygon: box(2616000, 1147200, 2620400, 1151400) }
};

const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
const fmt = (v) => Math.round(v).toLocaleString('en-US').replaceAll(',', ' ');

export class SiteMap {
  constructor(dialog, onBuild) {
    this.dialog = dialog; this.onBuild = onBuild;
    this.e = 2660000; this.n = 1200000; this.level = 1;
    this.base = 'grey'; this.over = new Set(['points']);
    this.poly = []; this.closed = false;
    this.tiles = new Map(); this.cell = 40; this.ticket = 0;
    this.build();
  }

  build() {
    this.canvas = el('canvas', { tabIndex: 0, ariaLabel: 'Map of Switzerland' });
    this.query = el('input', { type: 'search', placeholder: 'SEARCH PLACE OR SPRING', ariaLabel: 'Search place or spring' });
    this.hits = el('div', { className: 'map-hits' });
    this.info = el('div', { className: 'map-info' });
    this.size = el('input', { type: 'number', min: MIN_CELL, max: 300, step: 1, value: this.cell, className: 'numeric-input', ariaLabel: 'Cell size in metres' });
    this.go = el('button', { type: 'button', textContent: 'BUILD MODEL', className: 'map-go', disabled: true });
    const base = el('select', { ariaLabel: 'Map' }, ...Object.entries(BASE).map(([k, v]) => el('option', { value: k, textContent: v.label })));
    const example = el('select', { ariaLabel: 'Example' }, el('option', { value: '', textContent: 'EXAMPLES' }), ...Object.keys(EXAMPLES).map((k) => el('option', { value: k, textContent: k })));
    const undo = el('button', { type: 'button', textContent: 'UNDO POINT' }), clear = el('button', { type: 'button', textContent: 'NEW OUTLINE' });
    const close = el('button', { type: 'button', textContent: 'CLOSE' }), plus = el('button', { type: 'button', textContent: '+', ariaLabel: 'Zoom in' }), minus = el('button', { type: 'button', textContent: '−', ariaLabel: 'Zoom out' });
    const boxes = Object.entries(OVER).map(([k, [label]]) => {
      const b = el('input', { type: 'checkbox', checked: this.over.has(k) });
      b.addEventListener('change', () => { if (b.checked) this.over.add(k); else this.over.delete(k); this.overlay = null; this.draw(); });
      return el('label', {}, b, label);
    });
    this.dialog.replaceChildren(
      el('div', { className: 'map-head' }, el('b', { textContent: 'CHOOSE A PLACE' }), this.query, base, example, close),
      el('div', { className: 'map-body' }, this.canvas, this.hits, el('div', { className: 'map-zoom' }, plus, minus), el('div', { className: 'map-credit', textContent: '© swisstopo, FOEN' })),
      el('div', { className: 'map-layers' }, ...boxes),
      el('div', { className: 'map-foot' }, this.info,
        el('div', { className: 'map-row' }, el('label', { textContent: 'CELL SIZE m ' }, this.size), undo, clear, this.go))
    );
    close.addEventListener('click', () => this.dialog.close());
    base.addEventListener('change', () => { this.base = base.value; this.draw(); });
    example.addEventListener('change', () => { if (example.value) { const x = EXAMPLES[example.value]; this.cell = this.size.value = x.cell; this.sized = true; this.show(x.polygon); }; example.value = ''; });
    undo.addEventListener('click', () => { this.closed = false; this.poly.pop(); this.changed(); });
    clear.addEventListener('click', () => { this.closed = false; this.poly = []; this.changed(); });
    plus.addEventListener('click', () => this.zoom(1)); minus.addEventListener('click', () => this.zoom(-1));
    this.size.addEventListener('input', () => { this.cell = Math.max(MIN_CELL, +this.size.value || 40); this.describe(); });
    this.go.addEventListener('click', () => { this.dialog.close(); this.onBuild({ polygon: this.poly.map((p) => [...p]), cell: this.cell }); });
    let wait;
    this.query.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(() => this.find(), 300); });
    this.query.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.hits.querySelector('button')?.click(); } });
    this.pointer();
    new ResizeObserver(() => this.draw()).observe(this.canvas);
  }

  open() { this.dialog.showModal(); this.changed(); }

  async find() {
    const q = this.query.value.trim();
    if (q.length < 3) { this.hits.replaceChildren(); return; }
    try {
      const list = await search(q);
      this.hits.replaceChildren(...list.map((x) => {
        const b = el('button', { type: 'button', textContent: x.label });
        b.addEventListener('click', () => { this.e = x.e; this.n = x.n; this.level = 9; this.hits.replaceChildren(); this.draw(); });
        return b;
      }));
    } catch (e) { this.info.textContent = e.message; }
  }

  show(poly) {
    this.poly = poly.map((p) => [...p]); this.closed = true;
    const x = poly.map((p) => p[0]), y = poly.map((p) => p[1]);
    this.e = (Math.min(...x) + Math.max(...x)) / 2; this.n = (Math.min(...y) + Math.max(...y)) / 2;
    const need = Math.max((Math.max(...x) - Math.min(...x)) / this.canvas.clientWidth, (Math.max(...y) - Math.min(...y)) / this.canvas.clientHeight) * 1.25;
    this.level = Math.max(0, RES.findLastIndex((r) => r >= need));
    this.changed();
  }

  // Screen ↔ map
  toMap(x, y) { const r = RES[this.level]; return [this.e + (x - this.canvas.clientWidth / 2) * r, this.n - (y - this.canvas.clientHeight / 2) * r]; }
  toScreen([e, n]) { const r = RES[this.level]; return [(e - this.e) / r + this.canvas.clientWidth / 2, (this.n - n) / r + this.canvas.clientHeight / 2]; }

  zoom(d, x = this.canvas.clientWidth / 2, y = this.canvas.clientHeight / 2) {
    const l = Math.max(0, Math.min(RES.length - 1, this.level + d));
    if (l === this.level) return;
    const [e, n] = this.toMap(x, y);
    this.level = l;
    const [e2, n2] = this.toMap(x, y);
    this.e += e - e2; this.n += n - n2;
    this.draw();
  }

  pointer() {
    const c = this.canvas;
    let down = null, moved = false, wheel = 0;
    c.addEventListener('pointerdown', (e) => {
      const near = this.poly.findIndex((p) => { const s = this.toScreen(p); return Math.hypot(s[0] - e.offsetX, s[1] - e.offsetY) < 9; });
      down = { x: e.offsetX, y: e.offsetY, e: this.e, n: this.n, corner: this.closed ? near : -1 }; moved = false;
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      this.cursor = [e.offsetX, e.offsetY];
      if (down) {
        if (Math.hypot(e.offsetX - down.x, e.offsetY - down.y) > 4) moved = true;
        if (moved && down.corner >= 0) this.poly[down.corner] = this.toMap(e.offsetX, e.offsetY);
        else if (moved) { const r = RES[this.level]; this.e = down.e - (e.offsetX - down.x) * r; this.n = down.n + (e.offsetY - down.y) * r; }
      }
      if (moved || (!this.closed && this.poly.length)) this.draw();
    });
    c.addEventListener('pointerup', (e) => {
      const was = down; down = null;
      if (!was) return;
      if (moved) { if (was.corner >= 0) this.changed(); return; }
      if (this.closed) return;
      const p = this.toMap(e.offsetX, e.offsetY);
      if (this.poly.length > 2) { const s = this.toScreen(this.poly[0]); if (Math.hypot(s[0] - e.offsetX, s[1] - e.offsetY) < 10) { this.closed = true; this.changed(); return; } }
      const last = this.poly.length && this.toScreen(this.poly[this.poly.length - 1]);
      if (last && Math.hypot(last[0] - e.offsetX, last[1] - e.offsetY) < 4) return;
      this.poly.push(p); this.changed();
    });
    c.addEventListener('dblclick', () => { if (!this.closed && this.poly.length > 2) { this.closed = true; this.changed(); } });
    c.addEventListener('wheel', (e) => { e.preventDefault(); wheel += e.deltaY; if (Math.abs(wheel) > 60) { this.zoom(wheel < 0 ? 1 : -1, e.offsetX, e.offsetY); wheel = 0; } }, { passive: false });
  }

  changed() {
    if (this.closed && !this.sized) { this.sized = true; this.cell = this.size.value = goodCell(areaOf(this.poly)); }
    if (!this.closed) this.sized = false;
    this.describe(); this.draw(); }

  describe() {
    const P = this.poly;
    if (!this.closed || P.length < 3) {
      this.go.disabled = true;
      this.info.textContent = P.length ? 'CLICK FURTHER CORNERS · DOUBLE-CLICK OR CLICK THE FIRST CORNER TO CLOSE' : 'CLICK THE CORNERS OF AN OUTLINE. INCLUDE THE SLOPE ABOVE THE SPRINGS UP TO THE RIDGE. A SLOPE WORKS WITH FINE CELLS, A WHOLE VALLEY UP TO 30 × 30 km WITH COARSE ONES.';
      return;
    }
    const [x0, y0, x1, y1] = boxOf(P), w = x1 - x0, h = y1 - y0, finest = Math.ceil(Math.sqrt((w * h) / MAX_CELLS)), wide = Math.max(w, h) > MAX_SIDE * 1.02;
    const cell = Math.max(this.cell, finest), cells = (w * h) / cell ** 2;
    this.info.textContent = wide ? `THE OUTLINE IS ${(Math.max(w, h) / 1000).toFixed(1)} km WIDE. THE LIMIT IS 30 km.` : `${fmt(w)} × ${fmt(h)} m · ${(areaOf(P) / 1e6).toFixed(1)} km² · ` + (this.cell < finest ? `FINEST POSSIBLE CELL ${finest} m` : `${fmt(cells)} CELLS OF ${cell} m`) + (cells > 20000 ? ' · SLOW' : '');
    this.go.disabled = wide || w < 200 || h < 200;
  }

  tile(level, x, y) {
    const { layer } = BASE[this.base], key = `${layer}/${level}/${x}/${y}`;
    let t = this.tiles.get(key);
    if (!t) {
      t = new Image(); t.crossOrigin = 'anonymous';
      t.onload = () => { t.ready = true; this.draw(); };
      t.src = `https://wmts.geo.admin.ch/1.0.0/${layer}/default/current/2056/${FIRST + level}/${x}/${y}.jpeg`;
      this.tiles.set(key, t);
      if (this.tiles.size > 500) this.tiles.delete(this.tiles.keys().next().value);
    }
    return t;
  }

  draw() { if (!this.queued) { this.queued = true; requestAnimationFrame(() => { this.queued = false; this.paint(); }); } }

  paint() {
    const c = this.canvas, w = c.clientWidth, h = c.clientHeight, d = Math.min(devicePixelRatio, 2);
    if (!w || !h) return;
    if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
    const g = c.getContext('2d');
    g.setTransform(d, 0, 0, d, 0, 0);
    g.fillStyle = '#ddd'; g.fillRect(0, 0, w, h);
    const res = RES[this.level], [e0, n0] = this.toMap(0, 0), [e1, n1] = this.toMap(w, h);
    const top = Math.min(this.level, BASE[this.base].max);
    // Coarser tiles first, so that zooming never shows gaps.
    for (const level of [Math.max(0, top - 2), top]) {
      const span = TILE * RES[level];
      for (let x = Math.max(0, Math.floor((e0 - EAST) / span)); x <= (e1 - EAST) / span; x++) for (let y = Math.max(0, Math.floor((NORTH - n0) / span)); y <= (NORTH - n1) / span; y++) {
        const t = this.tile(level, x, y);
        if (t.ready) g.drawImage(t, (EAST + x * span - e0) / res, (n0 - (NORTH - y * span)) / res, span / res + 0.5, span / res + 0.5);
      }
    }
    if (this.over.size) {
      const box = [e0, n1, e1, n0].map((v) => v.toFixed(1)).join(), key = box + [...this.over];
      if (this.overlay?.image.ready) { const o = this.overlay; g.globalAlpha = 0.75; g.drawImage(o.image, (o.e - e0) / res, (n0 - o.n) / res, o.w / res, o.h / res); g.globalAlpha = 1; }
      if (this.wanted !== key && this.level >= 3) {
        this.wanted = key; clearTimeout(this.later);
        this.later = setTimeout(() => {
          const image = new Image();
          image.onload = () => { if (this.wanted === key) { image.ready = true; this.overlay = { image, e: e0, n: n0, w: e1 - e0, h: n0 - n1 }; this.draw(); } };
          image.src = `https://wms.geo.admin.ch/?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&STYLES=&CRS=EPSG:2056&FORMAT=image/png&TRANSPARENT=true&LAYERS=${[...this.over].map((k) => OVER[k][1]).reverse().join()}&BBOX=${box}&WIDTH=${Math.round(w)}&HEIGHT=${Math.round(h)}`;
        }, 250);
      }
    }
    if (this.poly.length) {
      const S = this.poly.map((p) => this.toScreen(p));
      g.beginPath(); S.forEach((s, i) => (i ? g.lineTo(...s) : g.moveTo(...s)));
      if (this.closed) g.closePath(); else if (this.cursor) g.lineTo(...this.cursor);
      if (this.closed) { g.fillStyle = 'rgba(255,107,41,.13)'; g.fill(); }
      g.strokeStyle = '#ff5a1f'; g.lineWidth = 2; g.stroke();
      for (const s of S) { g.fillStyle = '#fff'; g.fillRect(s[0] - 3.5, s[1] - 3.5, 7, 7); g.strokeRect(s[0] - 3.5, s[1] - 3.5, 7, 7); }
    }
    const bar = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000].find((m) => m / res > 60) ?? 50000;
    g.fillStyle = '#111'; g.fillRect(12, h - 14, bar / res, 3); g.font = '600 10px Inter, system-ui, sans-serif'; g.fillText(bar >= 1000 ? bar / 1000 + ' km' : bar + ' m', 12, h - 19);
  }
}
