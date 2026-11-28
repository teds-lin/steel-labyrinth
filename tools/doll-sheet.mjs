// 把 doll-cast.js 每個角色的 12 格（4 方向 × 3 格）排成一張放大的 PNG，方便檢查走路角色的美術。
// 用法：node tools/doll-sheet.mjs <輸出.png> [放大倍數，預設 4] [名稱,名稱…]
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { DOLL_CAST } from '../web/src/doll-cast.js';
import { dollPixels, DOLL_W, DOLL_H, DOLL_DIRS, DOLL_FRAMES } from '../web/src/doll.js';

const [out, scaleArg, only] = process.argv.slice(2);
if (!out) { console.error('用法：node tools/doll-sheet.mjs <輸出.png> [放大倍數] [名稱,名稱…]'); process.exit(1); }
const scale = Number(scaleArg) || 4;
const names = only ? only.split(',') : Object.keys(DOLL_CAST);
const cols = DOLL_DIRS.length * DOLL_FRAMES;
const gap = 2;
const cellW = DOLL_W + gap;
const cellH = DOLL_H + gap;
const W = cols * cellW * scale;
const H = names.length * cellH * scale;
const buf = Buffer.alloc(W * H * 4);
// 背景：地磚般的暗灰棋盤，看得出外框
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const dark = ((Math.floor(x / (12 * scale)) + Math.floor(y / (12 * scale))) & 1) === 0;
  const i = (y * W + x) * 4;
  buf[i] = dark ? 0x3a : 0x46; buf[i + 1] = dark ? 0x3e : 0x4a; buf[i + 2] = dark ? 0x48 : 0x54; buf[i + 3] = 255;
}
names.forEach((name, row) => {
  DOLL_DIRS.forEach((dir, di) => {
    for (let f = 0; f < DOLL_FRAMES; f++) {
      const px = dollPixels(DOLL_CAST[name], dir, f);
      const ox = (di * DOLL_FRAMES + f) * cellW * scale;
      const oy = row * cellH * scale;
      px.forEach((line, y) => line.forEach((c, x) => {
        if (!c) return;
        const n = parseInt(c.slice(1), 16);
        for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
          const i = ((oy + y * scale + dy) * W + ox + x * scale + dx) * 4;
          buf[i] = n >> 16; buf[i + 1] = (n >> 8) & 255; buf[i + 2] = n & 255; buf[i + 3] = 255;
        }
      }));
    }
  });
});

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
const raw = Buffer.alloc((W * 4 + 1) * H);
for (let y = 0; y < H; y++) buf.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4);
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log(`✓ ${names.length} 個角色 → ${out}（${W}×${H}）`);
