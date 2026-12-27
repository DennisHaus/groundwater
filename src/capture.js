// Film and image export.
import { Muxer, ArrayBufferTarget } from '../vendor/mp4-muxer.js';

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** ZIP without compression (PNG is compressed already). files: [{ name, data: Uint8Array }] */
export function zip(files) {
  const parts = [], central = [];
  let offset = 0, size = 0;
  for (const { name, data } of files) {
    const id = new TextEncoder().encode(name), crc = crc32(data);
    const head = (signature, length, shift) => {
      const v = new DataView(new ArrayBuffer(length));
      v.setUint32(0, signature, true);
      if (shift) v.setUint16(4, 20, true);
      v.setUint16(4 + shift, 20, true); v.setUint16(6 + shift, 0x0800, true); v.setUint16(12 + shift, 0x21, true);
      v.setUint32(14 + shift, crc, true); v.setUint32(18 + shift, data.length, true); v.setUint32(22 + shift, data.length, true); v.setUint16(26 + shift, id.length, true);
      return v;
    };
    parts.push(head(0x04034b50, 30, 0).buffer, id, data);
    const c = head(0x02014b50, 46, 2);
    c.setUint32(42, offset, true);
    central.push(c.buffer, id);
    offset += 30 + id.length + data.length; size += 46 + id.length;
  }
  if (offset > 0xffffffff) throw new Error('The image sequence is larger than 4 GB');
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

export const png = (canvas) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The image is too large'))), 'image/png'));

/** WebM with alpha channel. Chrome and Edge keep the transparency in VP9 and VP8. */
export function webm(canvas, fps, megabits) {
  const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8'].find((t) => globalThis.MediaRecorder?.isTypeSupported(t));
  if (!type) throw new Error('This browser cannot record WebM. Use Chrome or Edge, or the PNG sequence.');
  const recorder = new MediaRecorder(canvas.captureStream(fps), { mimeType: type, videoBitsPerSecond: megabits * 1e6 });
  const chunks = [];
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  recorder.start(1000);
  return () => new Promise((resolve) => { recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' })); recorder.stop(); });
}

/** MP4 in H.265, or in H.264 where the browser cannot write it. add(canvas, number of the picture). */
export async function mp4(width, height, fps) {
  if (!globalThis.VideoEncoder) throw new Error('This browser cannot write MP4. Use a current Chrome, Edge or Safari, or the PNG sequence.');
  const bitrate = Math.round(Math.min(80e6, Math.max(4e6, width * height * fps * 0.16))), all = [['hvc1.1.6.L153.B0', 'hevc', 'H.265'], ['hvc1.1.6.L183.B0', 'hevc', 'H.265'], ['avc1.640033', 'avc', 'H.264'], ['avc1.640034', 'avc', 'H.264'], ['avc1.42003e', 'avc', 'H.264']];
  let found = null; for (const [codec, box, name] of all) { const o = { codec, width, height, bitrate, framerate: fps, ...(box === 'hevc' ? { hevc: { format: 'hevc' } } : { avc: { format: 'avc' } }) }; if ((await VideoEncoder.isConfigSupported(o).catch(() => null))?.supported) { found = [o, box, name]; break; } }
  if (!found) throw new Error(`This browser cannot write MP4 with ${width} × ${height} pixels`);
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: found[1], width, height, frameRate: fps }, fastStart: 'in-memory' }); let wrong = null;
  const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { wrong = e; } }); encoder.configure(found[0]);
  return {
    codec: found[2],
    async add(canvas, i) {
      if (wrong) throw wrong; while (encoder.encodeQueueSize > 6) { await new Promise((r) => setTimeout(r, 4)); if (wrong) throw wrong; }
      const f = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps), alpha: 'discard' }); encoder.encode(f, { keyFrame: i % (2 * fps) === 0 }); f.close();
    },
    async finish() { await encoder.flush(); if (wrong) throw wrong; encoder.close(); muxer.finalize(); return new Blob([muxer.target.buffer], { type: 'video/mp4' }); }
  };
}
