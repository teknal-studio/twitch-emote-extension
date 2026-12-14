// Draws the extension icons: a stack of three chat messages in the brand colours.
// Run with `node scripts/make-icons.mjs`. Writes public/icons/icon-<size>.png.
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const INK = [0x0b, 0x0b, 0x12];
const VIOLET = [0x6d, 0x24, 0xee];
const BLUE = [0x48, 0x74, 0xe6];
const AQUA = [0x12, 0xee, 0xdb];

// Shapes are signed distances in a 128-unit square: negative inside, positive outside.
const roundRect = (x, y, w, h, r) => (px, py) => {
  const qx = Math.abs(px - (x + w / 2)) - (w / 2 - r);
  const qy = Math.abs(py - (y + h / 2)) - (h / 2 - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};

const segmentDistance = (px, py, [ax, ay], [bx, by]) => {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
};

const triangle = (a, b, c) => (px, py) => {
  const side = ([ax, ay], [bx, by]) => (bx - ax) * (py - ay) - (by - ay) * (px - ax);
  const s = [side(a, b), side(b, c), side(c, a)];
  const inside = s.every((v) => v >= 0) || s.every((v) => v <= 0);
  const edge = Math.min(segmentDistance(px, py, a, b), segmentDistance(px, py, b, c), segmentDistance(px, py, c, a));
  return inside ? -edge : edge;
};

const circle = (cx, cy, r) => (px, py) => Math.hypot(px - cx, py - cy) - r;

// A quadratic curve drawn as a round-ended stroke.
const curve = (p0, p1, p2, width) => {
  const points = [];
  for (let i = 0; i <= 16; i += 1) {
    const t = i / 16;
    points.push([
      (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t ** 2 * p2[0],
      (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t ** 2 * p2[1],
    ]);
  }
  return (px, py) => {
    let best = Infinity;
    for (let i = 0; i < 16; i += 1) best = Math.min(best, segmentDistance(px, py, points[i], points[i + 1]));
    return best - width / 2;
  };
};

const union = (...shapes) => (px, py) => Math.min(...shapes.map((shape) => shape(px, py)));
const intersect = (...shapes) => (px, py) => Math.max(...shapes.map((shape) => shape(px, py)));
const below = (y) => (_px, py) => y - py;
const grow = (shape, by) => (px, py) => shape(px, py) - by;

const BODY_W = 60;
const BODY_H = 44;

const message = (x, y, tail) => {
  const body = roundRect(x, y, BODY_W, BODY_H, 11);
  if (!tail) return body;
  const bottom = y + BODY_H;
  return union(body, triangle([x + 10, bottom - 4], [x + 10, bottom + 13], [x + 28, bottom - 4]));
};

// Layers from back to front. Small sizes drop the face and the tails that would only add noise.
const layers = (size) => {
  const small = size < 48;
  const gap = small ? 6 : 4;
  const back = message(14, 12, !small);
  const middle = message(34, 33, !small);
  const front = message(54, 54, true);
  const list = [
    [roundRect(0, 0, 128, 128, 24), INK],
    [back, VIOLET],
    [grow(middle, gap), INK],
    [middle, BLUE],
    [grow(front, gap), INK],
    [front, AQUA],
  ];
  if (!small) {
    list.push(
      // A laughing face: eyes squeezed shut, mouth wide open.
      [curve([67, 72], [73, 63], [79, 72], 4.5), INK],
      [curve([89, 72], [95, 63], [101, 72], 4.5), INK],
      [intersect(circle(84, 78, 12), below(78)), INK],
    );
  }
  return list;
};

const SAMPLES = 8;

// `inset` leaves a transparent margin, which the Chrome Web Store asks for on the 128 px icon.
const render = (size, inset) => {
  const shapes = layers(size);
  const scale = 128 / (size - inset * 2);
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let covered = 0;
      for (let sy = 0; sy < SAMPLES; sy += 1) {
        for (let sx = 0; sx < SAMPLES; sx += 1) {
          const px = (x + (sx + 0.5) / SAMPLES - inset) * scale;
          const py = (y + (sy + 0.5) / SAMPLES - inset) * scale;
          for (let i = shapes.length - 1; i >= 0; i -= 1) {
            if (shapes[i][0](px, py) <= 0) {
              r += shapes[i][1][0];
              g += shapes[i][1][1];
              b += shapes[i][1][2];
              covered += 1;
              break;
            }
          }
        }
      }
      const at = (y * size + x) * 4;
      if (covered > 0) {
        pixels[at] = Math.round(r / covered);
        pixels[at + 1] = Math.round(g / covered);
        pixels[at + 2] = Math.round(b / covered);
        pixels[at + 3] = Math.round((covered / (SAMPLES * SAMPLES)) * 255);
      }
    }
  }
  return pixels;
};

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

const crc32 = (data) => {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
};

const png = (size, pixels) => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y += 1) {
    pixels.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

const out = new URL('../public/icons/', import.meta.url);
mkdirSync(out, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const inset = size === 128 ? 16 : 0;
  writeFileSync(new URL(`icon-${size}.png`, out), png(size, render(size, inset)));
  console.log(`icon-${size}.png`);
}
