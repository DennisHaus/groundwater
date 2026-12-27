import { surfaceFlow, channels, slopeLines, underground, groundLines, borders } from './flow.js';
onmessage = ({ data: q }) => {
  try {
    if (q.type === 'surface') {
      const f = surfaceFlow(q.grid), c = channels(f, q.least), lines = slopeLines(f, q.grid.inside, q.gap, q.least);
      postMessage({ id: q.id, flow: f, channels: c, lines }, [f.to.buffer, f.order.buffer, f.area.buffer, c.x.buffer, c.y.buffer, c.area.buffer, c.next.buffer, lines.buffer]);
    } else {
      const u = underground(q.head, q.inside, q.nx, q.ny, q.dx, q.sources, q.fold), b = borders(u.label, u.nx, u.ny), lines = groundLines(q.head, q.inside, q.nx, q.ny, q.dx, q.sources, q.gap);
      postMessage({ id: q.id, under: u, borders: b, lines }, [u.label.buffer, b.buffer, lines.buffer]);
    }
  } catch (e) { postMessage({ id: q.id, error: e.message }); }
};
