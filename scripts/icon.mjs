// Draws each extension's 64x64 icon (rounded square, or a circle with r: 32, + play triangle) and writes it into its manifest.json as "icon".
// Sources of bilibili and bilibili-tv get their own icon (SOURCE_ICONS, same shape, keyed "<extension>/<source id>").
// Re-run `node scripts/icon.mjs` when an icon changes.
import { readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const S = 64, SS = 4;
const ICONS = {
  youtube: { bg: [0xff, 0x00, 0x33], fg: [0xff, 0xff, 0xff] },
  peertube: { bg: [0xf1, 0x68, 0x0d], fg: [0x21, 0x1f, 0x20] },
  "youtube-music": { bg: [0xff, 0x00, 0x33], fg: [0xff, 0xff, 0xff], r: 32 },
  odysee: { bg: [0xef, 0x1c, 0x70], fg: [0xff, 0xff, 0xff] },
  twitch: { bg: [0x91, 0x46, 0xff], fg: [0xff, 0xff, 0xff] },
  kick: { bg: [0x53, 0xfc, 0x18], fg: [0x00, 0x00, 0x00] },
  kotoplay: { bg: [0x22, 0xc3, 0xe6], fg: [0xff, 0xc4, 0x0a] },
  mangadex: { bg: [0xff, 0x67, 0x40], fg: [0xff, 0xff, 0xff] },
  bilibili: { bg: [0x00, 0xae, 0xec], fg: [0xff, 0xff, 0xff] },
  "bilibili-tv": { bg: [0x00, 0xae, 0xec], fg: [0xff, 0xff, 0xff], r: 32 },
};
const B = [0x00, 0xae, 0xec], W = [0xff, 0xff, 0xff];
const SOURCE_ICONS = {
  "bilibili/videos": { bg: B, fg: W },
  "bilibili/live": { bg: [0xfb, 0x72, 0x99], fg: W },
  "bilibili/anime": { bg: [0xff, 0x8c, 0x00], fg: W },
  "bilibili/movies": { bg: [0x6c, 0x4c, 0xd8], fg: W },
  "bilibili/music": { bg: [0x1d, 0xb9, 0x54], fg: W },
  "bilibili-tv/videos": { bg: B, fg: W, r: 32 },
  "bilibili-tv/anime": { bg: [0xff, 0x8c, 0x00], fg: W, r: 32 },
  "bilibili-tv/shows": { bg: [0x6c, 0x4c, 0xd8], fg: W, r: 32 },
  "bilibili-tv/dramas": { bg: [0xe6, 0x3e, 0x5c], fg: W, r: 32 },
};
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
