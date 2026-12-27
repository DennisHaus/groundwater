// Drawings as DWG (AutoCAD 2004 format). The writer is loaded when it is needed.
/**
 * drawing: { layers: { name: [r, g, b] }, lines: [{ layer, points, closed }],
 *            fills: [{ layer, points }], circles: [{ layer, x, y, r }], texts: [{ layer, x, y, h, text, align }] }
 * All in metres. Returns the bytes of the file.
 */
export async function toDWG(drawing) {
  const A = await import('../vendor/acad.min.js');
  const doc = new A.CadDocument(), layers = {};
  doc.header.version = A.ACadVersion.AC1018;
  doc.header.insUnits = A.UnitsType.Meters;
  for (const [name, [r, g, b]] of Object.entries(drawing.layers)) { const l = new A.Layer(name); l.name = name; l.color = new A.Color(r, g, b); doc.layers.add(l); layers[name] = l; }
  const put = (e, name) => { e.layer = layers[name]; doc.modelSpace.entities.add(e); };
  for (const { layer, points } of drawing.fills ?? []) {
    if (points.length < 3) continue;
    const h = new A.Hatch(), edge = new A.HatchBoundaryPathPolyline(), path = new A.HatchBoundaryPath();
    edge.isClosed = true; edge.vertices = points.map(([x, y]) => new A.XYZ(x, y, 0)); path.edges.push(edge);
    h.isSolid = true; h.pattern = A.HatchPattern.solid; h.paths.push(path); put(h, layer);
  }
  for (const { layer, points, closed } of drawing.lines ?? []) {
    if (points.length < 2) continue;
    const l = new A.LwPolyline(points.map(([x, y]) => new A.XY(x, y))); l.isClosed = !!closed; put(l, layer);
  }
  for (const { layer, x, y, r } of drawing.circles ?? []) { const c = new A.Circle(); c.center = new A.XYZ(x, y, 0); c.radius = r; put(c, layer); }
  for (const { layer, x, y, h, text, align } of drawing.texts ?? []) {
    const t = new A.TextEntity(); t.value = text; t.height = h; t.insertPoint = new A.XYZ(x, y, 0);
    if (align === 'right') { t.horizontalAlignment = A.TextHorizontalAlignment.Right; t.alignmentPoint = new A.XYZ(x, y, 0); }
    put(t, layer);
  }
  return A.DwgWriter.writeToBuffer(doc);
}
