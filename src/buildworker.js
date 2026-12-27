/* Buildings of swisstopo (swissBUILDINGS3D, 3D Tiles) as triangles in LV95. Classic worker,
   because the Draco decoder is a classic script. */
importScripts('../vendor/draco_wasm_wrapper.js');
const ROOT = 'https://3d.geo.admin.ch/ch.swisstopo.swissbuildings3d.3d/v1/tileset.json';
const draco = DracoDecoderModule({ locateFile: () => '../vendor/draco_decoder.wasm' });

/** Earth-centred metres → LV95 and height above the ellipsoid. */
function toLV95(x, y, z) {
  const a = 6378137, e2 = 0.00669437999014, lon = Math.atan2(y, x), p = Math.hypot(x, y); let lat = Math.atan2(z, p * (1 - e2)), N = a;
  for (let k = 0; k < 4; k++) { N = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2); lat = Math.atan2(z + e2 * N * Math.sin(lat), p); }
  const h = p / Math.cos(lat) - N, f = ((lat * 180) / Math.PI * 3600 - 169028.66) / 10000, l = ((lon * 180) / Math.PI * 3600 - 26782.5) / 10000;
  return [2600072.37 + 211455.93 * l - 10938.51 * l * f - 0.36 * l * f * f - 44.54 * l ** 3, 1200147.07 + 308807.95 * f + 3745.25 * l * l + 76.63 * f * f - 194.56 * l * l * f + 119.79 * f ** 3, h];
}
const quaternion = ([x, y, z, w]) => [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];

async function tiles(box, get) {
  const out = [], hit = (r) => r[0] < box[2] && r[2] > box[0] && r[1] < box[3] && r[3] > box[1];
  const read = async (url) => {
    const j = await (await get(url)).json(), more = [];
    const walk = (t) => { const v = t.boundingVolume; if (v.region && !hit(v.region)) return; const c = t.content?.uri ?? t.content?.url; if (c) { const u = new URL(c, url).href; if (/\.json/.test(u)) more.push(u); else out.push(u); } for (const q of t.children ?? []) walk(q); };
    walk(j.root); for (const u of more) await read(u);
  };
  await read(ROOT); return out;
}

/** Triangles of one tile: positions in LV95 minus E, N and the building each corner belongs to. */
function decode(D, buffer, E, N) {
  const v = new DataView(buffer), text = (o, l) => new TextDecoder().decode(new Uint8Array(buffer, o, l)); if (text(0, 4) !== 'b3dm') return null;
  const [a, b, c, d] = [12, 16, 20, 24].map((o) => v.getUint32(o, true)), centre = JSON.parse(text(28, a)).RTC_CENTER ?? [0, 0, 0], o = 28 + a + b + c + d;
  const jl = v.getUint32(o + 12, true), g = JSON.parse(text(o + 20, jl)), bin = o + 20 + jl + 8, xyz = [], id = [];
  let part = 0;
  const draw = (n, up) => {
    const node = g.nodes[n], R = quaternion(node.rotation ?? [0, 0, 0, 1]), T = node.translation ?? [0, 0, 0], S = node.scale ?? [1, 1, 1], M = node.matrix;
    const here = (p) => { const q = M ? [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]] : [0, 1, 2].map((k) => R[3 * k] * p[0] * S[0] + R[3 * k + 1] * p[1] * S[1] + R[3 * k + 2] * p[2] * S[2] + T[k]); return up(q); };
    // Every mesh counts its buildings from nought.
    const first = part; if (node.mesh !== undefined) part += 4096;
    if (node.mesh !== undefined) for (const p of g.meshes[node.mesh].primitives) {
      const x = p.extensions?.KHR_draco_mesh_compression; if (!x || (p.mode ?? 4) !== 4) continue;
      const w = g.bufferViews[x.bufferView], bytes = new Int8Array(buffer, bin + (w.byteOffset ?? 0), w.byteLength), dec = new D.Decoder(), db = new D.DecoderBuffer(); db.Init(bytes, bytes.length);
      const mesh = new D.Mesh(), ok = dec.DecodeBufferToMesh(db, mesh);
      if (ok.ok()) {
        const pos = new D.DracoFloat32Array(), bat = new D.DracoFloat32Array(), pa = dec.GetAttributeByUniqueId(mesh, x.attributes.POSITION); dec.GetAttributeFloatForAllPoints(mesh, pa, pos);
        const has = x.attributes._BATCHID !== undefined; if (has) dec.GetAttributeFloatForAllPoints(mesh, dec.GetAttributeByUniqueId(mesh, x.attributes._BATCHID), bat);
        const n = mesh.num_points(), at = new Float64Array(3 * n), tri = new D.DracoInt32Array();
        for (let i = 0; i < n; i++) { const q = here([pos.GetValue(3 * i), pos.GetValue(3 * i + 1), pos.GetValue(3 * i + 2)]), e = toLV95(q[0] + centre[0], -q[2] + centre[1], q[1] + centre[2]); at[3 * i] = e[0] - E; at[3 * i + 1] = e[1] - N; at[3 * i + 2] = e[2]; } // y up → z up
        for (let f = 0; f < mesh.num_faces(); f++) { dec.GetFaceFromMesh(mesh, f, tri); for (let k = 0; k < 3; k++) { const i = tri.GetValue(k); xyz.push(at[3 * i], at[3 * i + 1], at[3 * i + 2]); id.push(first + (has ? bat.GetValue(i) : 0)); } }
        for (const m of [pos, bat, tri]) D.destroy(m);
      }
      for (const m of [mesh, db, dec]) D.destroy(m);
    }
    for (const q of node.children ?? []) draw(q, here);
  };
  for (const n of g.scenes[g.scene ?? 0].nodes) draw(n, (q) => q);
  return { xyz, id };
}

onmessage = async ({ data: { region, E, N } }) => {
  try {
    const D = await draco, get = async (u) => { for (let k = 0; ; k++) { try { const r = await fetch(u); if (r.ok) return r; throw new Error('3d.geo.admin.ch answered ' + r.status); } catch (e) { if (k > 1) throw e; await new Promise((r) => setTimeout(r, 700)); } } };
    const list = await tiles(region, get); let i = 0, done = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (i < list.length) {
        let t = null; try { t = decode(D, await (await get(list[i++])).arrayBuffer(), E, N); } catch (e) { console.warn(e); }
        done++; if (!t) continue;
        const xyz = Float32Array.from(t.xyz), id = Uint32Array.from(t.id); postMessage({ xyz, id, done, of: list.length }, [xyz.buffer, id.buffer]);
      }
    }));
    postMessage({ end: true, of: list.length });
  } catch (e) { postMessage({ error: e.message }); }
};
