// Draws each extension's 64x64 icon (rounded square, or a circle with r: 32, + play triangle) and writes it into its manifest.json as "icon".
// A source of an extension gets its own icon through SOURCE_ICONS (same shape, keyed "<extension>/<source id>").
// Re-run `node scripts/icon.mjs` when an icon changes.
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const S = 64, SS = 4;
const ICONS = {
  nasa: { bg: [0x0b, 0x3d, 0x91], fg: [0xff, 0xff, 0xff] },
  gutenberg: { bg: [0x2b, 0x2b, 0x2b], fg: [0xff, 0xff, 0xff] },
  jellyfin: { bg: [0x00, 0xa4, 0xdc], fg: [0xff, 0xff, 0xff] },
  plex: { bg: [0xe5, 0xa0, 0x0d], fg: [0x1f, 0x1f, 0x1f] },
  "standard-ebooks": { bg: [0x1d, 0x3a, 0x4a], fg: [0xff, 0xff, 0xff] },
  wikisource: { bg: [0x33, 0x66, 0x99], fg: [0xff, 0xff, 0xff] },
  "internet-archive": { bg: [0x22, 0x22, 0x22], fg: [0xff, 0xd7, 0x00] },
  owncast: { bg: [0x2b, 0x1d, 0x6b], fg: [0xff, 0xff, 0xff] },
  "pepper-carrot": { bg: [0xf0, 0x7c, 0x1a], fg: [0xff, 0xff, 0xff] },
  peertube: { bg: [0xf1, 0x68, 0x0d], fg: [0xff, 0xff, 0xff] },
  rss: { bg: [0xf2, 0x6b, 0x00], fg: [0xff, 0xff, 0xff] },
  "open-library": { bg: [0x1f, 0x4e, 0x79], fg: [0xff, 0xff, 0xff] },
  opds: { bg: [0xee, 0x8c, 0x1b], fg: [0xff, 0xff, 0xff] },
  opensubsonic: { bg: [0x3b, 0x6e, 0xa5], fg: [0xff, 0xff, 0xff] },
  "wikimedia-commons": { bg: [0x00, 0x66, 0x99], fg: [0xff, 0xff, 0xff] },
  librivox: { bg: [0x6b, 0x2d, 0x1a], fg: [0xf4, 0xe4, 0xc4] },
  audiobookshelf: { bg: [0x2c, 0x3e, 0x50], fg: [0xf1, 0xc4, 0x0f] },
};
// why: no extension in this repo has per-source icons yet; the loop below still reads this table for the day one does
const SOURCE_ICONS = {};
const TRI = [[24, 18], [24, 46], [46, 32]];

function inRound(x, y, R) {
  const cx = Math.min(Math.max(x, R), S - R), cy = Math.min(Math.max(y, R), S - R);
  return (x - cx) ** 2 + (y - cy) ** 2 <= R * R;
}
function inTri(x, y) {
  const d = TRI.map(([ax, ay], i) => { const [bx, by] = TRI[(i + 1) % 3]; return (bx - ax) * (y - ay) - (by - ay) * (x - ax); });
  return d.every((v) => v >= 0) || d.every((v) => v <= 0);
}

function pixels({ bg, fg, r = 14 }) {
  const raw = Buffer.alloc((S * 4 + 1) * S);
  for (let y = 0; y < S; y++) {
    raw[y * (S * 4 + 1)] = 0;
    for (let x = 0; x < S; x++) {
      let a = 0, t = 0;
      for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
        const px = x + (i + 0.5) / SS, py = y + (j + 0.5) / SS;
        if (!inRound(px, py, r)) continue;
        a++;
        if (inTri(px, py)) t++;
      }
      const o = y * (S * 4 + 1) + 1 + x * 4;
      for (let k = 0; k < 3; k++) raw[o + k] = a ? Math.round((fg[k] * t + bg[k] * (a - t)) / a) : 0;
      raw[o + 3] = Math.round((255 * a) / (SS * SS));
    }
  }
  return raw;
}

const TABLE = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = TABLE[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc(body), body.length + 4);
  return out;
}
function png(spec) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(pixels(spec))), chunk("IEND", Buffer.alloc(0))]);
}

for (const [name, spec] of Object.entries(ICONS)) {
  const file = new URL(`../extensions/${name}/manifest.json`, import.meta.url);
  const m = JSON.parse(readFileSync(file, "utf8"));
  m.icon = `data:image/png;base64,${png(spec).toString("base64")}`;
  for (const [key, ispec] of Object.entries(SOURCE_ICONS)) {
    const [ext, id] = key.split("/");
    const src = ext === name && m.sources?.find((x) => x.id === id);
    if (src) src.icon = `data:image/png;base64,${png(ispec).toString("base64")}`;
  }
  writeFileSync(file, JSON.stringify(m, null, 2) + "\n");
}
