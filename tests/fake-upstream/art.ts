/** Deterministic test sleeves as real PNG files. Drawn from a number, always stamped TEST. */
import { crc32, deflateSync } from 'node:zlib';

type RGB = [number, number, number];
const hex = (s: string): RGB => [0, 2, 4].map((i) => Number.parseInt(s.slice(i, i + 2), 16)) as RGB;
const PALETTES = ['f2e8cf d1495b 00798c edae49 30323d', 'f4f1de e07a5f 3d405b 81b29a f2cc8f', '101418 e4572e f3a712 a8c686 669bbc', 'efe9dd 1b3a4b c8553d f28f3b 588b8b', 'e8dcc4 5b2a86 e5446d f7b32b 1c1c1c',
  '0d1b2a e0e1dd c1121f fdf0d5 669bbc', 'faf3dd 5e6472 b8f2e6 ffa69e aed9e0', '2b2d42 ef233c edf2f4 8d99ae ffd166', 'f6bd60 2d1e2f 84a59d f28482 f7ede2', '1a1a1a c9a227 8b1e3f 3c153b dbd5b5',
  'dad7cd 344e41 a3b18a bc4749 f2e8cf', 'ffe8d6 7f5539 b08968 283618 dda15e'].map((p) => p.split(' ').map(hex));
const GLYPHS: Record<string, string[]> = {
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'], E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'], S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'], 1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'], 2: ['01110', '10001', '00001', '00110', '01000', '10000', '11111'], 3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'], 5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'], 6: ['01110', '10000', '10000', '11110', '10001', '10001', '01110'], 7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'], 9: ['01110', '10001', '10001', '01111', '00001', '00001', '01110'], ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};
const rnd = (seed: number) => { let a = (seed ^ 0x9e3779b9) >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
function inText(text: string, x: number, y: number, px: number): boolean {
  const col = Math.floor(x / px), row = Math.floor(y / px);
  return row >= 0 && row < 7 && col >= 0 && col < text.length * 6 && GLYPHS[text[Math.floor(col / 6)]]?.[row][col % 6] === '1';
}

export function sleeve(seed: number, size: number): Buffer {
  const r = rnd(seed), pal = PALETTES[Math.floor(r() * PALETTES.length)], kind = Math.floor(r() * 9), k = Array.from({ length: 24 }, r), dark = r() < 0.4;
  const c = dark ? [pal[4], ...pal.slice(0, 4)] : pal, mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as RGB;
  const n = 3 + Math.floor(k[0] * 5), stamp = `TEST ${String(seed % 10000).padStart(4, '0')}`, top = k[1] < 0.5;
  const at = (x: number, y: number): RGB => {
    const sx = x - 0.06, sy = y - (top ? 0.06 : 0.9);
    // A small plate, so the word TEST is readable on every sleeve.
    if (sx > -0.015 && sx < 0.31 && sy > -0.015 && sy < 0.054) return inText(stamp, sx, sy, 0.0055) ? [24, 24, 24] : [240, 236, 226];
    const cx = 0.3 + k[2] * 0.4, cy = 0.35 + k[3] * 0.35, d = Math.hypot(x - cx, y - cy);
    switch (kind) {
      case 0: { const ring = Math.floor(d / (0.34 / n)); return d < 0.4 ? c[1 + (ring % 4)] : c[0]; }
      case 1: { const a = Math.atan2(y - cy, x - cx) + Math.PI, s = Math.floor((a / (2 * Math.PI)) * n * 4); return d < 0.11 ? c[3] : s % 2 ? c[1] : c[0]; }
      case 2: { const g = 4, gx = Math.floor(x * g), gy = Math.floor(y * g), i = (gx * 7 + gy * 13 + Math.floor(k[4] * 97)) % 24, fx = x * g - gx, fy = y * g - gy, q = Math.floor(k[i] * 4), ux = q & 1 ? fx : 1 - fx, uy = q & 2 ? fy : 1 - fy, base = 1 + ((gx + gy * 2 + i) % 4); return Math.hypot(ux, uy) < 1 ? c[base] : c[k[(i + 5) % 24] < 0.6 ? 0 : 1 + (base % 4)]; }
      case 3: { for (let i = 0; i < n; i++) { const h = 0.3 + (i / n) * 0.6 + 0.07 * Math.sin(x * (5 + k[i] * 9) + k[i + 1] * 9) + 0.03 * Math.sin(x * 23 + k[i + 2] * 9); if (y < h) return i === 0 ? (Math.hypot(x - 0.2 - k[5] * 0.6, y - 0.2) < 0.1 ? c[3] : c[0]) : mix(c[1], c[4], i / n); } return c[4]; }
      case 4: { const t = x * Math.cos(k[4] * 3) + y * Math.sin(k[4] * 3) + 1, s = Math.floor(t * n * 2.2); return d < 0.26 ? c[2] : s % 3 === 0 ? c[1] : s % 3 === 1 ? c[0] : c[3]; }
      case 5: { const g = 26, fx = (x * g) % 1 - 0.5, fy = (y * g) % 1 - 0.5, tone = Math.max(0, Math.sin(x * 3.1 + k[6]) * Math.cos((y - 0.5) * 3.4 + k[7]) + 0.25 - d * 0.6); return Math.hypot(fx, fy) < Math.sqrt(tone) * 0.62 ? c[1] : c[0]; }
      case 6: { const band = Math.floor(y * n * 1.6), off = (band % 2 ? 1 : -1) * 0.12 * k[band % 24]; return x + off > 0.5 ? c[1 + (band % 4)] : c[1 + ((band + 2) % 4)]; }
      case 7: { const u = Math.abs(x - 0.5), arch = y > 0.34 ? u : Math.hypot(u, y - 0.34 - 0.0001), i = Math.floor(arch / (0.4 / n)); return i < n ? c[1 + (i % 4)] : c[0]; }
      default: { const w = 0.08 + k[8] * 0.05, s = Math.floor((y + 0.06 * Math.sin(x * 9 + k[9] * 6) * (1 + k[10])) / w); return s % 2 ? c[0] : c[1 + ((s >> 1) % 4)]; }
    }
  };
  const raw = Buffer.alloc((size * 3 + 1) * size), grain = rnd(seed + 1);
  for (let y = 0, o = 0; y < size; y++) {
    raw[o++] = 0;
    for (let x = 0; x < size; x++) {
      let R = 0, G = 0, B = 0;
      for (const [dx, dy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) { const p = at((x + dx) / size, (y + dy) / size); R += p[0]; G += p[1]; B += p[2]; }
      const edge = Math.min(x, y, size - 1 - x, size - 1 - y) / size, wear = edge < 0.012 ? 14 : 0, g = (grain() - 0.5) * 9 + wear;
      for (const v of [R, G, B]) raw[o++] = Math.max(0, Math.min(255, v / 4 + g));
    }
  }
  const chunk = (type: string, data: Buffer) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 3 })), chunk('IEND', Buffer.alloc(0))]);
}
