// Three.js view of the hillside: ground block with its water content on the cut
// faces, water table, springs, moving drops above and below ground.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { EDGES, LAYERS, DEPTH } from './sim.js';

const SIZE = 100; // the longer side of the model in view units
export const css = (c) => `rgb(${c.map((v) => Math.round(v * 255)).join(' ')})`;
export const RAMPS = {
  water: [[0.42, 0.33, 0.24], [0.45, 0.42, 0.36], [0.30, 0.50, 0.58], [0.16, 0.46, 0.72], [0.10, 0.28, 0.62]],
  depth: [[0.12, 0.36, 0.74], [0.28, 0.62, 0.78], [0.62, 0.74, 0.62], [0.72, 0.60, 0.42], [0.46, 0.34, 0.26]],
  recharge: [[0.26, 0.24, 0.22], [0.34, 0.42, 0.42], [0.36, 0.66, 0.74], [0.75, 0.93, 0.98]],
  snow: [[0.22, 0.22, 0.22], [0.55, 0.62, 0.68], [0.98, 0.99, 1]]
};
export function ramp(name, t, out = []) {
  const r = RAMPS[name], x = Math.min(0.9999, Math.max(0, t)) * (r.length - 1), i = x | 0, f = x - i;
  for (let a = 0; a < 3; a++) out[a] = r[i][a] * (1 - f) + r[i + 1][a] * f;
  return out;
}
export const rampCss = (name) => `linear-gradient(90deg, ${RAMPS[name].map(css).join(', ')})`;
export const COLOURS = { run: [0.36, 0.80, 0.98], ground: [0.70, 0.52, 1.0], spring: [0.25, 0.85, 1.0], dry: [1.0, 0.36, 0.28], captured: [1, 1, 1], surface: [0.36, 0.80, 0.98], under: [0.74, 0.52, 1.0], up: [0.294, 0.557, 0.910], down: [0.882, 0.365, 0.365] };

export class View {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // colours above are display values
    THREE.ColorManagement.enabled = false;
    container.prepend(this.renderer.domElement);
    this.canvas = this.renderer.domElement;
    this.scene = new THREE.Scene();
    this.perspective = new THREE.PerspectiveCamera(36, 1, 0.1, 2000);
    this.flat = new THREE.OrthographicCamera(-50, 50, 50, -50, 0.1, 2000);
    this.orbit = new OrbitControls(this.perspective, this.canvas);
    this.orbit.maxPolarAngle = Math.PI * 0.495;
    // Straight down, without perspective: the left button pans.
    this.plan = new OrbitControls(this.flat, this.canvas);
    this.plan.enableRotate = false;
    this.plan.minPolarAngle = this.plan.maxPolarAngle = 0;
    this.plan.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    this.plan.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
    for (const c of [this.orbit, this.plan]) {
      c.enableDamping = true; c.dampingFactor = 0.12;
      c.addEventListener('change', () => { this.dirty = true; });
    }
    this.camera = this.perspective; this.controls = this.orbit; this.plan.enabled = false;
    this.showGround = true;
    this.inset = 0; // height of the panels over the lower edge, pixels
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, 1.7));
    const sun = new THREE.DirectionalLight(0xffffff, 2.3);
    sun.position.set(-60, 55, -45);
    this.scene.add(sun);
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.exaggeration = 1;
    this.dirty = true;
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.perspective.aspect = w / h;
    if (this.perspective.view) this.perspective.setViewOffset(w, h, 0, 0.5 * (this.inset ?? 0), w, h);
    this.perspective.updateProjectionMatrix();
    const half = this.flat.top;
    this.flat.left = (-half * w) / h; this.flat.right = (half * w) / h;
    this.flat.updateProjectionMatrix();
    this.dirty = true;
  }

  /** Render with more pixels than the screen shows, for film and images. */
  setWidth(pixels) {
    const w = this.container.clientWidth;
    this.renderer.setPixelRatio(pixels ? pixels / w : Math.min(devicePixelRatio, 2));
    this.resize();
  }

  /** Metres per screen pixel in the top view. */
  get metresPerPixel() {
    return (this.flat.right - this.flat.left) / this.flat.zoom / this.container.clientWidth / this.k;
  }

  render() {
    this.controls.update();
    if (!this.dirty) return;
    this.dirty = false;
    this.renderer.render(this.scene, this.camera);
  }

  /** grid: fine surface { nx, ny, dx, z }, fold: fine cells per model cell. */
  build({ nx, ny, dx, z, valid, fold, springs, drops }) {
    this.group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
    this.group.clear(); this.streams = null;
    Object.assign(this, { nx, ny, dx, fold, springs, drops, angle: 0 });
    const n = nx * ny;
    this.k = SIZE / Math.max(nx * dx, ny * dx);
    let lo = Infinity, hi = -Infinity;
    for (let c = 0; c < n; c++) if (valid[c]) { if (z[c] < lo) lo = z[c]; if (z[c] > hi) hi = z[c]; }
    this.zRef = lo; this.relief = hi - lo; this.zb = z;

    const attr = (g, name, array, size) => { const a = new THREE.BufferAttribute(array, size); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); };
    const plane = () => {
      const p = new Float32Array(3 * n);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const c = 3 * (i + j * nx); p[c] = this.X((i + 0.5) * dx); p[c + 2] = this.Z((j + 0.5) * dx); }
      return p;
    };
    const ground = new THREE.BufferGeometry();
    attr(ground, 'position', plane(), 3); attr(ground, 'normal', new Float32Array(3 * n), 3); attr(ground, 'color', new Float32Array(3 * n), 3);
    this.ground = new THREE.Mesh(ground, new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true }));
    const table = new THREE.BufferGeometry();
    attr(table, 'position', plane(), 3); attr(table, 'normal', new Float32Array(3 * n), 3);
    this.table = new THREE.Mesh(table, new THREE.MeshPhongMaterial({ color: 0x3b8fd6, transparent: true, opacity: 0.55, shininess: 60, specular: 0x334455, side: THREE.DoubleSide, depthWrite: false }));
    this.table.renderOrder = 1;
    this.skirt = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));

    const cloud = (colour, size, depthTest) => {
      const g = new THREE.BufferGeometry(); attr(g, 'position', new Float32Array(3 * drops), 3); g.setDrawRange(0, 0);
      const m = new THREE.Points(g, new THREE.PointsMaterial({ size, color: new THREE.Color(...colour), sizeAttenuation: true, transparent: true, opacity: 0.95, depthTest }));
      m.frustumCulled = false; return m;
    };
    this.above = cloud([0.86, 0.97, 1], 0.30, true); this.above.renderOrder = 4;
    this.below = cloud(COLOURS.ground, 0.32, false); this.below.renderOrder = 5;

    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshBasicMaterial({ color: 0xffffff }), Math.max(1, springs.length));
    this.dots.setColorAt(0, new THREE.Color(1, 1, 1)); this.dots.frustumCulled = false; this.dots.renderOrder = 3; this.dots.count = springs.length;
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.16, 8, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
    this.ring.rotation.x = Math.PI / 2; this.ring.renderOrder = 8; this.ring.visible = false;
    const line = (colour, o = 1) => { const l = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: colour, depthTest: false, transparent: true, opacity: o })); l.frustumCulled = false; return l; };
    this.sectionLine = line(0xffffff, 0.85); this.sectionLine.renderOrder = 6;
    this.draft = line(0xffe45c); this.draft.renderOrder = 7;
    this.works = new THREE.Group();
    this.group.add(this.ground, this.skirt, this.table, this.above, this.below, this.dots, this.ring, this.sectionLine, this.draft, this.works);
    for (const m of [this.ground, this.table, this.skirt]) m.frustumCulled = false;
    this.setCut(valid);
  }

  /** Cells to draw: a changed mask cuts the block open. */
  setCut(valid) {
    const { nx, ny, dx } = this;
    this.valid = valid;
    const quad = (i, j) => { if (i < 0 || j < 0 || i >= nx - 1 || j >= ny - 1) return false; const a = i + j * nx; return valid[a] && valid[a + 1] && valid[a + nx] && valid[a + nx + 1]; };
    let index = new Uint32Array(6 * (nx - 1) * (ny - 1)), o = 0; const rim = [];
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      if (!quad(i, j)) continue;
      const a = i + j * nx, b = a + 1, c = a + nx, d = c + 1;
      index[o] = a; index[o + 1] = b; index[o + 2] = d; index[o + 3] = a; index[o + 4] = d; index[o + 5] = c; o += 6;
      if (!quad(i, j - 1)) rim.push(a, b);
      if (!quad(i + 1, j)) rim.push(b, d);
      if (!quad(i, j + 1)) rim.push(d, c);
      if (!quad(i - 1, j)) rim.push(c, a);
    }
    index = index.slice(0, o);
    this.ground.geometry.setIndex(new THREE.BufferAttribute(index, 1));
    this.table.geometry.setIndex(new THREE.BufferAttribute(index.slice(), 1));
    // Cut faces: one band per layer, so that each shows its own water content.
    this.rim = Uint32Array.from(rim);
    const q = rim.length, p = new Float32Array(q * LAYERS * 6), si = new Uint32Array((q / 2) * LAYERS * 6);
    let s = 0;
    for (let e = 0; e < q; e++) {
      const x = this.X(((rim[e] % nx) + 0.5) * dx), y = this.Z((Math.floor(rim[e] / nx) + 0.5) * dx);
      for (let l = 0; l < LAYERS; l++) { const v = 2 * (e * LAYERS + l); p[3 * v] = p[3 * v + 3] = x; p[3 * v + 2] = p[3 * v + 5] = y; if (e % 2) { const w = v - 2 * LAYERS; si.set([w, w + 1, v, v, w + 1, v + 1], s); s += 6; } }
    }
    const g = this.skirt.geometry; g.dispose();
    const ng = this.skirt.geometry = new THREE.BufferGeometry();
    ng.setAttribute('position', new THREE.BufferAttribute(p, 3)); ng.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.length), 3));
    ng.setIndex(new THREE.BufferAttribute(si, 1));
    this.dirty = true;
  }

  X(x) { return (x - 0.5 * this.nx * this.dx) * this.k; }
  Z(y) { return -(y - 0.5 * this.ny * this.dx) * this.k; }
  Y(z) { return (z - this.zRef) * this.k * this.exaggeration; }

  /** mode: 'perspective' or 'top' (orthographic). northUp turns the map to the north. */
  fit(mode = 'perspective', northUp = true) {
    this.mode = mode;
    const w = this.nx * this.dx * this.k, d = this.ny * this.dx * this.k;
    const high = Math.max(1, this.container.clientHeight), aspect = this.container.clientWidth / high;
    const top = mode === 'top';
    this.camera = top ? this.flat : this.perspective;
    this.controls = top ? this.plan : this.orbit;
    this.plan.enabled = top; this.orbit.enabled = !top;
    if (top) {
      const a = northUp ? this.angle : 0, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
      const W = w * c + d * s, H = w * s + d * c, turn = northUp ? 0 : this.angle;
      // Keep clear of the panels at the lower edge.
      const free = Math.max(0.4, 1 - this.inset / high);
      this.flat.top = 0.5 * 1.06 * Math.max(H / free, W / aspect); this.flat.bottom = -this.flat.top;
      const shift = (1 - free) * this.flat.top;
      this.flat.zoom = 1;
      const sx = shift * Math.sin(turn), sz = shift * Math.cos(turn);
      this.plan.target.set(sx, 0, sz);
      // A tiny offset tells the controls which way is up.
      this.flat.position.set(sx + 1e-3 * Math.sin(turn), 600, sz + 1e-3 * Math.cos(turn));
      this.resize();
    } else {
      // The whole block with its relief stays clear of the panels at the lower edge.
      const t = Math.tan((this.perspective.fov * Math.PI) / 360), up = this.relief * this.k * this.exaggeration;
      const free = Math.max(0.35, 1 - this.inset / high), y = 0.45 * up;
      const r = Math.max((w * 1.12) / (2 * t * aspect), (d * 0.8 + up * 0.75) / (2 * t * free)) + 0.35 * d;
      const az = -0.24, el = 0.72, c = Math.cos(this.angle), s = Math.sin(this.angle);
      const turned = (x, z) => [x * c + z * s, -x * s + z * c];
      const [tx, tz] = turned(0, 0), [px, pz] = turned(r * Math.cos(el) * Math.sin(az), r * Math.cos(el) * Math.cos(az));
      this.orbit.target.set(tx, y, tz);
      this.perspective.position.set(px, y + r * Math.sin(el), pz);
    }
    // Shift the picture upwards by half of the covered height.
    if (!top) this.perspective.setViewOffset(this.container.clientWidth, high, 0, 0.5 * this.inset, this.container.clientWidth, high);
    this.controls.update();
    this.dirty = true;
  }

  heightAt(x, y, a = this.zb) {
    const { nx, ny, dx } = this;
    const u = Math.min(nx - 1.001, Math.max(0, x / dx - 0.5)), v = Math.min(ny - 1.001, Math.max(0, y / dx - 0.5));
    const i = u | 0, j = v | 0, p = u - i, q = v - j, c = i + j * nx;
    return (a[c] * (1 - p) + a[c + 1] * p) * (1 - q) + (a[c + nx] * (1 - p) + a[c + nx + 1] * p) * q;
  }

  /** Terrain point below the pointer, by marching along the view ray. */
  pick(event) {
    const r = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((event.clientX - r.left) / r.width) * 2 - 1, 1 - ((event.clientY - r.top) / r.height) * 2), this.camera);
    const axis = new THREE.Vector3(0, 1, 0);
    const origin = ray.ray.origin.applyAxisAngle(axis, -this.angle), direction = ray.ray.direction.applyAxisAngle(axis, -this.angle);
    const top = this.Y(this.zRef + this.relief) + 1;
    let t = direction.y < 0 ? Math.max(0, (top - origin.y) / direction.y) : 0;
    const L = this.nx * this.dx, W = this.ny * this.dx;
    const dt = Math.max(0.05, 0.5 * this.dx * this.k);
    const at = (s) => {
      const x = (origin.x + s * direction.x) / this.k + 0.5 * L, y = -(origin.z + s * direction.z) / this.k + 0.5 * W;
      return [x, y, origin.y + s * direction.y, x >= 0 && y >= 0 && x <= L && y <= W];
    };
    for (let q = 0; q < 6000; q++, t += dt) {
      const [x, y, h, inside] = at(t);
      if (h < -20) return null;
      if (inside && h <= this.Y(this.heightAt(x, y))) {
        let a = t - dt, b = t;
        for (let s = 0; s < 12; s++) { const m = 0.5 * (a + b), p = at(m); if (p[2] <= this.Y(this.heightAt(p[0], p[1]))) b = m; else a = m; }
        const p = at(b);
        return [p[0], p[1]];
      }
    }
    return null;
  }

  /** Placed geometry, drawn as it is. list: [{ triangles, mode }] in model metres. */
  drape(line, points, step = this.dx) {
    const v = [];
    for (let q = 0; q < points.length; q++) {
      const [ax, ay] = points[Math.max(0, q - 1)], [bx, by] = points[q];
      const m = q ? Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step)) : 1;
      for (let s = q ? 1 : 1; s <= m; s++) {
        const x = ax + ((bx - ax) * s) / m, y = ay + ((by - ay) * s) / m;
        v.push(new THREE.Vector3(this.X(x), this.Y(this.heightAt(x, y)) + 0.15, this.Z(y)));
      }
    }
    line.geometry.dispose();
    line.geometry = new THREE.BufferGeometry().setFromPoints(v);
    this.dirty = true;
  }

  normals(attribute, y) {
    const { nx, ny, dx, k } = this;
    const a = attribute.array, d = dx * k;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = i + j * nx;
      const w = i > 0 ? c - 1 : c, e = i < nx - 1 ? c + 1 : c, s = j > 0 ? c - nx : c, t = j < ny - 1 ? c + nx : c;
      const gx = (y[3 * e + 1] - y[3 * w + 1]) / (d * (e - w || 1)), gy = (y[3 * t + 1] - y[3 * s + 1]) / (d * ((t - s) / nx || 1));
      const l = 1 / Math.sqrt(1 + gx * gx + gy * gy);
      a[3 * c] = -gx * l; a[3 * c + 1] = l; a[3 * c + 2] = gy * l;
    }
    attribute.needsUpdate = true;
  }


  /** Bilinear value of a model-cell array at a fine cell. */
  static weights(nx, ny, fold, cx, inside) {
    const n = nx * ny, at = new Int32Array(4 * n), w = new Float32Array(4 * n), cy = inside.length / cx;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const u = (i + 0.5) / fold - 0.5, v = (j + 0.5) / fold - 0.5, a = Math.floor(u), b = Math.floor(v), p = u - a, q = v - b, o = 4 * (i + j * nx);
      const near = Math.min(cx - 1, (i / fold) | 0) + Math.min(cy - 1, (j / fold) | 0) * cx;
      let s = 0;
      [[a, b, (1 - p) * (1 - q)], [a + 1, b, p * (1 - q)], [a, b + 1, (1 - p) * q], [a + 1, b + 1, p * q]].forEach(([x, y, k], e) => {
        const c = x + y * cx, ok = x >= 0 && y >= 0 && x < cx && y < cy && inside[c];
        at[o + e] = ok ? c : near; w[o + e] = ok ? k : 0; s += w[o + e];
      });
      if (s > 0) for (let e = 0; e < 4; e++) w[o + e] /= s; else { w[o] = 1; }
    }
    return { at, w };
  }

  /**
   * colour(c, out): base colour of a fine cell. depth: distance to the water
   * table per fine cell. sat(cell, layer): water content of a model cell.
   */
  update({ colour, depth, sat, cellOf, opacity, table, springs }) {
    const { nx, ny } = this, n = nx * ny, zb = this.zb;
    const gp = this.ground.geometry.attributes.position, gc = this.ground.geometry.attributes.color, p = gp.array, col = gc.array, out = [0, 0, 0];
    for (let c = 0; c < n; c++) { p[3 * c + 1] = this.Y(zb[c]); if (!this.valid[c]) continue; colour(c, out); col[3 * c] = out[0]; col[3 * c + 1] = out[1]; col[3 * c + 2] = out[2]; }
    gp.needsUpdate = gc.needsUpdate = true;
    this.normals(this.ground.geometry.attributes.normal, p);
    const see = opacity < 0.995;
    this.ground.visible = opacity > 0.01;
    this.ground.material.opacity = opacity; this.ground.material.depthWrite = !see; this.ground.material.transparent = see;
    this.ground.renderOrder = see ? 2 : 0;
    this.table.visible = table;
    if (table) {
      const tp = this.table.geometry.attributes.position, y = tp.array;
      for (let c = 0; c < n; c++) y[3 * c + 1] = this.Y(zb[c] - depth[c]) - 0.02;
      tp.needsUpdate = true; this.normals(this.table.geometry.attributes.normal, y);
    }
    // Cut faces
    const sp = this.skirt.geometry.attributes.position, sc = this.skirt.geometry.attributes.color, rgb = [];
    this.rim.forEach((c, e) => {
      const cell = cellOf(c);
      for (let l = 0; l < LAYERS; l++) {
        const v = 2 * (e * LAYERS + l), t = sat(cell, l);
        sp.array[3 * v + 1] = this.Y(zb[c] - EDGES[l]); sp.array[3 * v + 4] = this.Y(zb[c] - EDGES[l + 1]);
        ramp('water', t, rgb);
        for (let a = 0; a < 3; a++) sc.array[3 * v + a] = sc.array[3 * v + 3 + a] = rgb[a] * 0.9;
      }
    });
    sp.needsUpdate = sc.needsUpdate = true;
    this.skirt.visible = opacity > 0.01;
    // Springs
    const m = new THREE.Matrix4(), cc = new THREE.Color();
    springs.forEach((s, i) => {
      const r = s.show ? s.size : 0;
      m.makeScale(r, r, r); m.setPosition(this.X(s.x), this.Y(this.heightAt(s.x, s.y)) + 0.3, this.Z(s.y));
      this.dots.setMatrixAt(i, m); this.dots.setColorAt(i, cc.setRGB(...s.colour));
    });
    this.dots.instanceMatrix.needsUpdate = true; if (this.dots.instanceColor) this.dots.instanceColor.needsUpdate = true;
    this.dirty = true;
  }

  /** Ways of the surface water, one polyline per cell. to: next cell, sizes in model cells. */
  buildStreams(to, cx, inside) {
    if (this.streams) { this.group.remove(this.streams); this.streams.geometry.dispose(); this.streams.material.dispose(); }
    const cells = []; for (let c = 0; c < to.length; c++) if (inside[c] && to[c] >= 0) cells.push(c);
    const S = 4, d = this.dx * this.fold, p = new Float32Array(cells.length * S * 6), a = new Float32Array(cells.length * S * 8);
    let o = 0;
    for (const c of cells) {
      const x0 = ((c % cx) + 0.5) * d, y0 = (Math.floor(c / cx) + 0.5) * d, x1 = ((to[c] % cx) + 0.5) * d, y1 = (Math.floor(to[c] / cx) + 0.5) * d;
      for (let s = 0; s < S; s++) for (const t of [s / S, (s + 1) / S]) { const x = x0 + t * (x1 - x0), y = y0 + t * (y1 - y0); p[o++] = this.X(x); p[o++] = this.Y(this.heightAt(x, y)) + 0.1; p[o++] = this.Z(y); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(a, 4));
    this.streams = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
    this.streams.renderOrder = 3; this.streams.frustumCulled = false; this.streamCells = cells; this.group.add(this.streams);
  }

  /** flow: l/s per model cell; full: flow drawn at full strength. */
  setStreams(flow, full, shown) {
    if (!this.streams) return;
    this.streams.visible = shown;
    if (!shown) return;
    const a = this.streams.geometry.attributes.color, S = 4;
    this.streamCells.forEach((c, i) => {
      const t = flow[c] > full * 1e-3 && this.valid[this.fineOf(c)] ? Math.min(1, 1 + Math.log10(flow[c] / full) / 3) : 0;
      for (let q = 0; q < 2 * S; q++) { const o = 4 * (i * 2 * S + q); a.array[o] = 0.45 + 0.35 * t; a.array[o + 1] = 0.82 + 0.14 * t; a.array[o + 2] = 1; a.array[o + 3] = t * t; }
    });
    a.needsUpdate = true;
  }

  fineOf(c) { const cx = this.nx / this.fold; return ((c % cx) + 0.5) * this.fold + Math.floor((Math.floor(c / cx) + 0.5) * this.fold) * this.nx | 0; }

  setRing(s) { this.ring.visible = !!s; if (s) this.ring.position.set(this.X(s.x), this.Y(this.heightAt(s.x, s.y)) + 0.4, this.Z(s.y)); this.dirty = true; }

  /** Points of moving water. list: x, y, z triples in metres; count of points. */
  setDrops(which, list, count) {
    const a = this[which].geometry.attributes.position;
    for (let q = 0; q < count; q++) { a.array[3 * q] = this.X(list[3 * q]); a.array[3 * q + 1] = this.Y(list[3 * q + 2]) + (which === 'above' ? 0.14 : 0); a.array[3 * q + 2] = this.Z(list[3 * q + 1]); }
    a.needsUpdate = true; this[which].geometry.setDrawRange(0, count); this.dirty = true;
  }

  /** Outlines of the design: [{ lines: [[ [x, y], … ]], colour }] */
  setWorks(list) {
    for (const o of this.works.children) { o.geometry.dispose(); o.material.dispose(); }
    this.works.clear();
    for (const { lines, colour } of list) for (const pts of lines) {
      if (pts.length < 2) continue;
      const l = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: new THREE.Color(...colour), depthTest: false, transparent: true, opacity: 0.95 }));
      l.frustumCulled = false; l.renderOrder = 6; this.drape(l, pts); this.works.add(l);
    }
    this.dirty = true;
  }
}
void DEPTH;
