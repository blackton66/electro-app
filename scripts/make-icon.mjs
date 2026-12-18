/* Генерирует build/icon.png (256×256, медный градиент + белая молния) без сети и зависимостей. */
import zlib from 'node:zlib';
import fs from 'node:fs';

const S = 256;
const px = Buffer.alloc(S * S * 4);
const lerp = (a, b, t) => Math.round(a + (b - a) * t);
const c0 = [0xe0, 0x8a, 0x3c], c1 = [0xc2, 0x62, 0x2c], c2 = [0xb3, 0x54, 0x1e];
const grad = (t) => {
  if (t < 0.55) { const u = t / 0.55; return [lerp(c0[0], c1[0], u), lerp(c0[1], c1[1], u), lerp(c0[2], c1[2], u)]; }
  const u = (t - 0.55) / 0.45; return [lerp(c1[0], c2[0], u), lerp(c1[1], c2[1], u), lerp(c1[2], c2[2], u)];
};
const R = 56;
const inRound = (x, y) => {
  const cx = Math.max(R, Math.min(S - 1 - R, x));
  const cy = Math.max(R, Math.min(S - 1 - R, y));
  const dx = x - cx, dy = y - cy;
  return dx * dx + dy * dy <= R * R;
};
const bolt = [[7, 2], [7, 13], [10, 13], [10, 22], [17, 10], [13, 10], [17, 2]];
const inPoly = (x, y, poly) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
};
const scale = (S / 24) * 0.62;
const off = (S - 24 * scale) / 2;
for (let y = 0; y < S; y++) {
  for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    if (!inRound(x, y)) { px[i + 3] = 0; continue; }
    const bx = (x - off) / scale, by = (y - off) / scale;
    if (inPoly(bx, by, bolt)) { px[i] = 0xff; px[i + 1] = 0xfd; px[i + 2] = 0xf8; px[i + 3] = 255; }
    else { const [r, g, b] = grad((x + y) / (2 * (S - 1))); px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255; }
  }
}
const CRC_TABLE = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc32 = (buf) => { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
};
const raw = Buffer.alloc((S * 4 + 1) * S);
for (let y = 0; y < S; y++) { raw[y * (S * 4 + 1)] = 0; px.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4); }
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0)),
]);
fs.mkdirSync('build', { recursive: true });
fs.writeFileSync('build/icon.png', png);
console.log('build/icon.png written 256x256');