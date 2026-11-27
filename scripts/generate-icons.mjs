// Generates the Crisply app icons with no dependencies (pure Node PNG encoder).
// Run: node scripts/generate-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'images');
mkdirSync(OUT, { recursive: true });

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
const png = (size, rgba) => {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
};

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** Droplet: a circle with a tapered tip. Coordinates are 0..1, centred at 0.5. */
function inDrop(x, y, scale) {
  const cx = 0.5;
  const cy = 0.5 + 0.09 * scale;
  const r = 0.2 * scale;
  const tipY = 0.5 - 0.31 * scale;
  if (Math.hypot(x - cx, y - cy) <= r) return true;
  if (y < tipY || y > cy) return false;
  // tangent cone from the tip to the circle
  const d = cy - tipY;
  const half = (r * Math.sqrt(d * d - r * r)) / d; // half width at tangent height
  const tangentY = cy - (r * r) / d;
  if (y > tangentY) return false;
  const w = (half * (y - tipY)) / (tangentY - tipY);
  // slight curve so the tip reads as a drop rather than a pin
  const curve = Math.pow((y - tipY) / (tangentY - tipY), 1.25);
  return Math.abs(x - cx) <= Math.max(w * 0.2, half * curve);
}
function inShine(x, y, scale) {
  const cx = 0.5 - 0.075 * scale;
  const cy = 0.5 + 0.13 * scale;
  const dx = (x - cx) / (0.032 * scale);
  const dy = (y - cy) / (0.062 * scale);
  return dx * dx + dy * dy <= 1;
}

function render(size, { bg, drop, shine, scale = 1, rounded = false }) {
  const out = Buffer.alloc(size * size * 4);
  const SS = 3;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (px + (sx + 0.5) / SS) / size;
          const y = (py + (sy + 0.5) / SS) / size;
          let col = null;
          if (bg) {
            let inside = true;
            if (rounded) {
              const rad = 0.22;
              const qx = Math.max(Math.abs(x - 0.5) - (0.5 - rad), 0);
              const qy = Math.max(Math.abs(y - 0.5) - (0.5 - rad), 0);
              inside = Math.hypot(qx, qy) <= rad;
            }
            if (inside) {
              col = mix(bg[0], bg[1], Math.min(1, Math.max(0, (x + y) / 2)));
              // soft bubble rings for depth
              for (const [bx, by, br] of [[0.84, 0.16, 0.2], [0.12, 0.86, 0.13]]) {
                const dd = Math.hypot(x - bx, y - by);
                if (dd < br) col = mix(col, [255, 255, 255], 0.06);
              }
            }
          }
          if (drop && inDrop(x, y, scale)) col = shine && inShine(x, y, scale) ? shine : drop;
          if (col) {
            r += col[0]; g += col[1]; b += col[2]; a += 255;
          }
        }
      }
      const n = SS * SS;
      const i = (py * size + px) * 4;
      const cov = a / 255;
      out[i] = cov ? Math.round(r / cov) : 0;
      out[i + 1] = cov ? Math.round(g / cov) : 0;
      out[i + 2] = cov ? Math.round(b / cov) : 0;
      out[i + 3] = Math.round(a / n);
    }
  }
  return png(size, out);
}

// Brand palette: near-black tile with a sky-blue droplet (matches the in-app logo).
const GREEN = [hex('#23292D'), hex('#0E1215')];
const LIME = hex('#86CBEE');
const LIME_HI = hex('#E3F4FD');
const INK = hex('#111416');
const WHITE = [255, 255, 255];

const files = {
  'icon.png': render(1024, { bg: GREEN, drop: LIME, shine: LIME_HI, scale: 1.05 }),
  'android-icon-background.png': render(512, { bg: GREEN }),
  'android-icon-foreground.png': render(1024, { drop: LIME, shine: LIME_HI, scale: 0.68 }),
  'android-icon-monochrome.png': render(1024, { drop: WHITE, scale: 0.68 }),
  'splash-icon.png': render(512, { drop: INK, shine: hex('#5B6770'), scale: 1.25 }),
  'splash-icon-dark.png': render(512, { drop: LIME, shine: LIME_HI, scale: 1.25 }),
  'favicon.png': render(96, { bg: GREEN, drop: LIME, scale: 1.1, rounded: true }),
};
for (const [name, buf] of Object.entries(files)) {
  writeFileSync(join(OUT, name), buf);
  console.log(`wrote ${name} (${(buf.length / 1024).toFixed(1)} KB)`);
}
