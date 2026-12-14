// Renders the EyesOnRoad mark (an eye above a road) to PNG files without external dependencies.
import { deflateSync } from 'node:zlib';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public', 'icons');

const BG = [0xff, 0xff, 0xff];
const GREEN = [0x1d, 0x4e, 0xd8];
const ROAD = [0x1d, 0x4e, 0xd8];

const EYE = { cx: 0.5, cy: 0.4, halfWidth: 0.31, outer: 0.19, thickness: 0.035 };
const PUPIL = { cx: 0.5, cy: 0.4, r: 0.085 };
const ROAD_SHAPE = { topY: 0.64, bottomY: 0.84, topHalf: 0.035, bottomHalf: 0.21 };

function insideAlmond(x, y, halfWidth, height) {
  const u = (x - EYE.cx) / halfWidth;
  if (Math.abs(u) >= 1) return false;
  return Math.abs(y - EYE.cy) <= height * (1 - u * u);
}

function colorAt(x, y) {
  const dx = x - PUPIL.cx;
  const dy = y - PUPIL.cy;
  if (dx * dx + dy * dy <= PUPIL.r * PUPIL.r) return GREEN;
  const outer = insideAlmond(x, y, EYE.halfWidth, EYE.outer);
  const inner = insideAlmond(x, y, EYE.halfWidth - EYE.thickness, EYE.outer - EYE.thickness);
  if (outer && !inner) return GREEN;
  if (y >= ROAD_SHAPE.topY && y <= ROAD_SHAPE.bottomY) {
    const t = (y - ROAD_SHAPE.topY) / (ROAD_SHAPE.bottomY - ROAD_SHAPE.topY);
    const half = ROAD_SHAPE.topHalf + (ROAD_SHAPE.bottomHalf - ROAD_SHAPE.topHalf) * t;
    if (Math.abs(x - 0.5) <= half) {
      const dash = Math.abs(x - 0.5) <= 0.012 + 0.012 * t && Math.floor(t * 4) % 2 === 0;
      return dash ? BG : ROAD;
    }
  }
  return BG;
}

function render(size) {
  const samples = 4;
  const pixels = Buffer.alloc(size * size * 3);
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const c = colorAt((px + (sx + 0.5) / samples) / size, (py + (sy + 0.5) / samples) / size);
          r += c[0];
          g += c[1];
          b += c[2];
        }
      }
      const n = samples * samples;
      const o = (py * size + px) * 3;
      pixels[o] = Math.round(r / n);
      pixels[o + 1] = Math.round(g / n);
      pixels[o + 2] = Math.round(b / n);
    }
  }
  return pixels;
}

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng(size, rgb) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 2;
  const stride = size * 3;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgb.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

await mkdir(outDir, { recursive: true });
for (const [name, size] of [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['icon-maskable-512.png', 512],
  ['apple-touch-icon.png', 180],
]) {
  await writeFile(join(outDir, name), encodePng(size, render(size)));
}
