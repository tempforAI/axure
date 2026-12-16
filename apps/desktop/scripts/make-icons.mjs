// Renders the Prototyle app icon (same geometry as build/icon.svg) without any native dependency:
// a tiny rasteriser with 4x4 supersampling, a PNG encoder on node:zlib, and ICO / ICNS containers
// that embed the PNGs. Outputs build/icon.png (1024), build/icons/<size>x<size>.png (Linux),
// build/icon.ico (Windows) and build/icon.icns (macOS).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'build');

// ------------------------------------------------------------------ geometry (64x64 design space)
function inRoundRect(x, y, rx, ry, w, h, r) {
  if (x < rx || y < ry || x > rx + w || y > ry + h) return false;
  const cx = Math.min(Math.max(x, rx + r), rx + w - r);
  const cy = Math.min(Math.max(y, ry + r), ry + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}
function inD(x, y, x0, top, bottom, cx, r) {
  // A "D": rectangle [x0, cx] x [top, bottom] plus the right half of a circle at (cx, mid) radius r.
  const cy = (top + bottom) / 2;
  if (x >= x0 && x <= cx && y >= top && y <= bottom) return true;
  return x >= cx && (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}
const lerp = (a, b, t) => a + (b - a) * t;
const C1 = [0x4f, 0x7c, 0xff];
const C2 = [0x7a, 0x4d, 0xff];

/** Colour of one sample: [r, g, b, a] with a in 0..1. */
function sample(x, y) {
  if (!inRoundRect(x, y, 2, 2, 60, 60, 15)) return null;
  const t = Math.min(1, Math.max(0, (x + y - 4) / 120));
  const bg = [lerp(C1[0], C2[0], t), lerp(C1[1], C2[1], t), lerp(C1[2], C2[2], t)];
  const stem = inRoundRect(x, y, 19, 14, 8, 36, 3);
  const bowl = inD(x, y, 27, 14, 36, 36, 11) && !inD(x, y, 26.9, 21, 29, 35.5, 4);
  if (stem || bowl) return [255, 255, 255, 1];
  const frame = inRoundRect(x, y, 33.5, 38.5, 13, 13, 4) && !inRoundRect(x, y, 36.5, 41.5, 7, 7, 1);
  if (frame) return [lerp(bg[0], 255, 0.75), lerp(bg[1], 255, 0.75), lerp(bg[2], 255, 0.75), 1];
  return [bg[0], bg[1], bg[2], 1];
}

function render(size, ss = 4) {
  const px = Buffer.alloc(size * size * 4);
  const scale = 64 / size;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const c = sample((i + (sx + 0.5) / ss) * scale, (j + (sy + 0.5) / ss) * scale);
          if (!c) continue;
          r += c[0] * c[3];
          g += c[1] * c[3];
          b += c[2] * c[3];
          a += c[3];
        }
      }
      const o = (j * size + i) * 4;
      if (a > 0) {
        px[o] = Math.round(r / a);
        px[o + 1] = Math.round(g / a);
        px[o + 2] = Math.round(b / a);
      }
      px[o + 3] = Math.round((a / (ss * ss)) * 255);
    }
  }
  return px;
}

// ------------------------------------------------------------------ PNG encoder
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ------------------------------------------------------------------ ICO / ICNS containers
function encodeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // icon
  header.writeUInt16LE(entries.length, 4);
  const dir = Buffer.alloc(16 * entries.length);
  let offset = 6 + dir.length;
  entries.forEach(({ size, png }, i) => {
    const o = i * 16;
    dir[o] = size >= 256 ? 0 : size;
    dir[o + 1] = size >= 256 ? 0 : size;
    dir.writeUInt16LE(1, o + 4); // planes
    dir.writeUInt16LE(32, o + 6); // bpp
    dir.writeUInt32LE(png.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  return Buffer.concat([header, dir, ...entries.map((e) => e.png)]);
}
function encodeIcns(entries) {
  const TYPES = { 32: 'ic11', 64: 'ic12', 128: 'ic07', 256: 'ic08', 512: 'ic09', 1024: 'ic10' };
  const parts = entries
    .filter((e) => TYPES[e.size])
    .map(({ size, png }) => {
      const h = Buffer.alloc(8);
      h.write(TYPES[size], 0, 'ascii');
      h.writeUInt32BE(png.length + 8, 4);
      return Buffer.concat([h, png]);
    });
  const body = Buffer.concat(parts);
  const h = Buffer.alloc(8);
  h.write('icns', 0, 'ascii');
  h.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([h, body]);
}

// ------------------------------------------------------------------ main
const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024];
fs.mkdirSync(path.join(out, 'icons'), { recursive: true });
const pngs = new Map();
for (const size of sizes) {
  const png = encodePng(size, render(size, size <= 64 ? 8 : 4));
  pngs.set(size, png);
  if (size <= 512) fs.writeFileSync(path.join(out, 'icons', `${size}x${size}.png`), png);
}
fs.writeFileSync(path.join(out, 'icon.png'), pngs.get(1024));
fs.writeFileSync(path.join(out, 'icon.ico'), encodeIco([16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, png: pngs.get(size) }))));
fs.writeFileSync(path.join(out, 'icon.icns'), encodeIcns([32, 64, 128, 256, 512, 1024].map((size) => ({ size, png: pngs.get(size) }))));
// Icon for .prototyle documents. It must not be named "icon": electron-builder copies the app icon to
// Contents/Resources/icon.icns on macOS and fails with EEXIST if the file-type icon has the same name.
fs.copyFileSync(path.join(out, 'icon.ico'), path.join(out, 'document.ico'));
fs.copyFileSync(path.join(out, 'icon.icns'), path.join(out, 'document.icns'));
console.log(`icons written to ${path.relative(process.cwd(), out) || out}`);
