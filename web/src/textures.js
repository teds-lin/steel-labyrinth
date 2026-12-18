// 程式產生所有像素貼圖（不下載外部素材）。
// 地形：依 tiles.json 的 color 畫 24×24 格子＋紋理；物件：12×12 點陣放大 2 倍；地圖上的人物：24×32 的走路圖（doll.js）。
import { TILE } from './config.js';
import { PAL } from './palette.js';
import { dollPixels, walkFrameName, DOLL_W, DOLL_H, DOLL_DIRS, DOLL_FRAMES } from './doll.js';
import { DOLL_CAST } from './doll-cast.js';

// ---------- 顏色工具 ----------
function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? ''));
  const n = m ? parseInt(m[1], 16) : 0x555b66;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
/** amt > 0 變亮、< 0 變暗（-1～1）。 */
function shade(hex, amt) {
  const [r, g, b] = hexToRgb(hex);
  const f = (c) => (amt >= 0 ? c + (255 - c) * amt : c * (1 + amt));
  return `rgb(${clamp(f(r))},${clamp(f(g))},${clamp(f(b))})`;
}
function rgba(hex, a) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

/** 固定種子的亂數，讓每次產生的紋理一樣。 */
function rng(seedStr) {
  let h = 2166136261;
  for (const ch of String(seedStr)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

function makeCanvas(scene, key, w, h) {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  const tex = scene.textures.createCanvas(key, w, h);
  return { tex, ctx: tex.getContext() };
}

// ---------- 地形紋理 ----------
const S = TILE;

function px(ctx, color, x, y, w = 1, h = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function noise(ctx, base, rand, count, amt) {
  for (let i = 0; i < count; i++) {
    const x = Math.floor(rand() * S);
    const y = Math.floor(rand() * S);
    px(ctx, shade(base, (rand() - 0.5) * amt), x, y, 1, 1);
  }
}

function bricks(ctx, base, rand) {
  px(ctx, shade(base, -0.35), 0, 0, S, S); // 灰縫
  const bh = 6;
  for (let row = 0; row < S / bh; row++) {
    const off = row % 2 ? 6 : 0;
    for (let x = -off; x < S; x += 12) {
      const c = shade(base, (rand() - 0.5) * 0.18);
      px(ctx, c, x + 1, row * bh + 1, 10, bh - 1);
      px(ctx, shade(base, 0.12), x + 1, row * bh + 1, 10, 1); // 上緣反光
    }
  }
}

function planks(ctx, base, rand, dark = 0) {
  const b = dark ? shade(base, -0.15) : base;
  px(ctx, b, 0, 0, S, S);
  for (let row = 0; row < 4; row++) {
    const y = row * 6;
    px(ctx, shade(base, -0.35), 0, y + 5, S, 1);
    const seam = Math.floor(rand() * 18) + 3;
    px(ctx, shade(base, -0.3), seam, y, 1, 5);
    for (let i = 0; i < 4; i++) px(ctx, shade(base, (rand() - 0.5) * 0.25), Math.floor(rand() * S), y + 1 + Math.floor(rand() * 4), 3, 1);
  }
}

function slabs(ctx, base, rand, size = 8) {
  px(ctx, shade(base, -0.38), 0, 0, S, S);
  for (let y = 0; y < S; y += size) {
    const off = (y / size) % 2 ? size / 2 : 0;
    for (let x = -off; x < S; x += size) {
      px(ctx, shade(base, (rand() - 0.5) * 0.22), x + 1, y + 1, size - 1, size - 1);
      px(ctx, shade(base, 0.14), x + 1, y + 1, size - 1, 1);
    }
  }
}

function fogWisps(ctx, rand, color, alpha, n) {
  for (let i = 0; i < n; i++) {
    const w = 6 + Math.floor(rand() * 12);
    px(ctx, rgba(color, alpha * (0.5 + rand() * 0.5)), Math.floor(rand() * S) - 3, Math.floor(rand() * S), w, 2);
  }
}

function furniture(ctx, base) {
  px(ctx, shade(base, -0.45), 0, 0, S, S);
  px(ctx, base, 1, 2, S - 2, S - 4);
  px(ctx, shade(base, 0.18), 1, 2, S - 2, 2);
  px(ctx, shade(base, -0.25), 1, S - 4, S - 2, 2);
}

const TILE_PAINTERS = {
  wall: (ctx, c, r) => bricks(ctx, c, r),
  facade: (ctx, c, r) => bricks(ctx, c, r),
  floor: (ctx, c, r) => planks(ctx, c, r),
  threshold: (ctx, c, r) => planks(ctx, c, r, 1),
  rug: (ctx, c, r) => {
    px(ctx, c, 0, 0, S, S);
    noise(ctx, c, r, 40, 0.2);
    px(ctx, shade(c, 0.25), 2, 2, S - 4, 1); px(ctx, shade(c, 0.25), 2, S - 3, S - 4, 1);
    px(ctx, shade(c, 0.25), 2, 2, 1, S - 4); px(ctx, shade(c, 0.25), S - 3, 2, 1, S - 4);
    px(ctx, '#c08a3e', 11, 11, 2, 2);
  },
  window: (ctx, c) => {
    px(ctx, '#3b2c24', 0, 0, S, S);
    px(ctx, shade(c, -0.1), 3, 3, S - 6, S - 8);
    px(ctx, '#3b2c24', 11, 3, 2, S - 8); px(ctx, '#3b2c24', 3, 10, S - 6, 2);
    px(ctx, 'rgba(240,168,72,0.85)', 6, 6, 2, 2); px(ctx, 'rgba(240,168,72,0.6)', 16, 14, 2, 2);
    px(ctx, shade(c, 0.35), 4, 4, 5, 1);
    px(ctx, '#5b4636', 1, S - 5, S - 2, 3);
  },
  bed: (ctx, c) => { furniture(ctx, c); px(ctx, '#e8e2d4', 3, 4, S - 6, 6); px(ctx, shade(c, 0.2), 3, 11, S - 6, 1); },
  desk: (ctx, c) => { furniture(ctx, c); px(ctx, shade(c, -0.3), 4, 12, 6, 1); px(ctx, '#c08a3e', 6, 14, 2, 1); },
  wardrobe: (ctx, c) => { furniture(ctx, c); px(ctx, shade(c, -0.4), 11, 2, 1, S - 4); px(ctx, '#c08a3e', 9, 12, 1, 2); px(ctx, '#c08a3e', 13, 12, 1, 2); },
  stove: (ctx, c) => {
    furniture(ctx, '#3a3d44');
    px(ctx, shade(c, -0.3), 5, 9, 14, 9);
    px(ctx, '#f0a848', 7, 12, 10, 4); px(ctx, '#ffd08a', 9, 13, 5, 2);
    px(ctx, '#2a2e38', 10, 0, 4, 3);
  },
  mirror: (ctx, c) => {
    px(ctx, '#4f3824', 0, 0, S, S);
    px(ctx, c, 3, 2, S - 6, S - 4);
    for (let i = 0; i < 8; i++) px(ctx, shade(c, 0.4), 5 + i, 4 + i, 2, 1);
  },
  wall_lamp: (ctx, c, r) => {
    bricks(ctx, '#2b2f3a', r);
    px(ctx, rgba(c, 0.25), 4, 4, 16, 16);
    px(ctx, '#2a2e38', 11, 4, 2, 6);
    px(ctx, c, 8, 10, 8, 7); px(ctx, '#ffe2b0', 10, 12, 4, 3);
  },
  gas_lamp: (ctx, c, r) => {
    slabs(ctx, '#565c66', r);
    px(ctx, rgba(c, 0.22), 2, 0, 20, 14);
    px(ctx, '#20242c', 11, 8, 3, 16);
    px(ctx, '#20242c', 8, 1, 9, 2);
    px(ctx, c, 9, 3, 7, 6); px(ctx, '#fff0cc', 11, 4, 3, 3);
  },
  stairs_up: (ctx, c) => {
    for (let i = 0; i < 6; i++) { px(ctx, shade(c, 0.15 - i * 0.07), 0, i * 4, S, 4); px(ctx, shade(c, -0.4), 0, i * 4 + 3, S, 1); }
  },
  stairs_down: (ctx, c) => {
    for (let i = 0; i < 6; i++) { px(ctx, shade(c, -0.25 + i * 0.07), 0, i * 4, S, 4); px(ctx, shade(c, 0.2), 0, i * 4, S, 1); }
  },
  railing: (ctx, c) => {
    px(ctx, '#3a3530', 0, 0, S, S);
    px(ctx, shade(c, 0.2), 0, 3, S, 3);
    for (let x = 2; x < S; x += 5) px(ctx, c, x, 6, 2, S - 7);
  },
  iron_rail: (ctx, c) => {
    px(ctx, '#3b414c', 0, 0, S, S);
    px(ctx, shade(c, 0.25), 0, 4, S, 2); px(ctx, shade(c, 0.25), 0, 16, S, 2);
    for (let x = 1; x < S; x += 6) px(ctx, c, x, 2, 2, S - 2);
  },
  front_door: (ctx, c, r) => {
    planks(ctx, c, r);
    px(ctx, shade(c, -0.45), 0, 0, 2, S); px(ctx, shade(c, -0.45), S - 2, 0, 2, S);
    px(ctx, '#f0a848', 17, 12, 2, 2);
  },
  stoop: (ctx, c, r) => slabs(ctx, c, r, 12),
  cobblestone: (ctx, c, r) => slabs(ctx, c, r, 8),
  mist: (ctx, c, r) => { slabs(ctx, '#565c66', r); fogWisps(ctx, r, c, 0.55, 9); },
  fog: (ctx, c, r) => { px(ctx, c, 0, 0, S, S); noise(ctx, c, r, 60, 0.12); fogWisps(ctx, r, '#dfe5ea', 0.5, 7); },
  // ---- 第一章：辦公室、練習室 ----
  bookshelf: (ctx, c, r) => {
    furniture(ctx, c);
    const spines = ['#7a3b2e', '#3e4c63', '#c8b88a', '#4f6a44', '#6a4f7a', '#8a6a3a'];
    for (const y0 of [3, 12]) {
      let x = 2;
      while (x < S - 3) {
        const w = 2 + Math.floor(r() * 2);
        const h = 6 + Math.floor(r() * 2);
        px(ctx, spines[Math.floor(r() * spines.length)], x, y0 + (8 - h), w, h);
        px(ctx, '#e8e2d4', x, y0 + 8 - h + 2, w, 1);
        x += w + 1;
      }
      px(ctx, shade(c, -0.4), 1, y0 + 8, S - 2, 1);
    }
  },
  medicine_cabinet: (ctx, c) => {
    furniture(ctx, c);
    px(ctx, '#c8dde6', 3, 3, 8, 15); px(ctx, '#c8dde6', 13, 3, 8, 15);
    px(ctx, shade(c, -0.3), 3, 10, 18, 1);
    for (const [x, y, col] of [[4, 5, '#5f7f4a'], [7, 6, '#8a3b2e'], [14, 5, '#b4bec8'], [17, 6, '#5f7f4a'], [5, 12, '#d9c99a'], [15, 12, '#8a3b2e'], [18, 13, '#3e4c63']]) {
      px(ctx, col, x, y, 2, 4);
    }
    px(ctx, '#f0a848', 11, 19, 2, 1);
  },
  sofa: (ctx, c) => {
    px(ctx, shade(c, -0.5), 0, 0, S, S);
    px(ctx, shade(c, -0.15), 1, 2, S - 2, 8);   // 椅背
    px(ctx, c, 1, 10, S - 2, 9);                 // 坐墊
    px(ctx, shade(c, 0.18), 2, 10, S - 4, 1);
    px(ctx, shade(c, -0.35), 12, 10, 1, 9);
    px(ctx, shade(c, -0.25), 0, 6, 3, 14); px(ctx, shade(c, -0.25), S - 3, 6, 3, 14); // 扶手
    px(ctx, '#2a1a14', 2, 20, 2, 3); px(ctx, '#2a1a14', S - 4, 20, 2, 3);
  },
  tea_table: (ctx, c) => {
    px(ctx, '#3a2c22', 0, 0, S, S);
    px(ctx, c, 2, 5, S - 4, 12);
    px(ctx, shade(c, 0.2), 2, 5, S - 4, 1);
    px(ctx, shade(c, -0.35), 2, 16, S - 4, 2);
    px(ctx, '#e8e2d4', 6, 8, 5, 4); px(ctx, '#e8e2d4', 11, 9, 2, 1); px(ctx, '#9aa6b4', 7, 7, 3, 1); // 茶壺
    px(ctx, '#e8e2d4', 15, 10, 3, 2); px(ctx, '#8a4a24', 16, 10, 1, 1);                             // 茶杯
    px(ctx, shade(c, -0.4), 4, 18, 2, 5); px(ctx, shade(c, -0.4), S - 6, 18, 2, 5);
  },
  counter: (ctx, c, r) => {
    planks(ctx, c, r, 1);
    px(ctx, shade(c, 0.25), 0, 2, S, 3);
    px(ctx, shade(c, -0.45), 0, 5, S, 1);
    px(ctx, '#d9c99a', 4, 0, 6, 2); px(ctx, '#3b2c24', 5, 0, 4, 1); // 帳本
  },
  training_mat: (ctx, c, r) => {
    px(ctx, c, 0, 0, S, S);
    noise(ctx, c, r, 70, 0.16);
    px(ctx, shade(c, -0.3), 0, 0, S, 1); px(ctx, shade(c, -0.3), 0, 0, 1, S);
    for (let i = 0; i < 3; i++) px(ctx, shade(c, -0.18), Math.floor(r() * 18) + 2, Math.floor(r() * 18) + 2, 4, 1);
  },
  weapon_rack: (ctx, c, r) => {
    bricks(ctx, '#2b2f3a', r);
    px(ctx, c, 2, 6, S - 4, 2); px(ctx, c, 2, 18, S - 4, 2);
    for (const [x, col] of [[5, '#9a7350'], [9, '#a9b6c2'], [13, '#9a7350'], [17, '#6f7e8c']]) px(ctx, col, x, 3, 2, 18);
    px(ctx, '#d0d4d8', 9, 2, 2, 2);
  },
  // ---- 第二章：碼頭、倉庫 ----
  harbor_water: (ctx, c, r) => {
    px(ctx, c, 0, 0, S, S);
    noise(ctx, c, r, 40, 0.15);
    for (let i = 0; i < 6; i++) {
      const x = Math.floor(r() * 18);
      const y = Math.floor(r() * 22);
      px(ctx, shade(c, 0.28), x, y, 4 + Math.floor(r() * 4), 1);
      px(ctx, shade(c, -0.2), x + 1, y + 1, 3, 1);
    }
  },
  pier: (ctx, c, r) => {
    px(ctx, shade(c, -0.45), 0, 0, S, S);
    for (let x = 0; x < S; x += 6) {
      px(ctx, shade(c, (r() - 0.5) * 0.2), x, 0, 5, S);
      px(ctx, shade(c, 0.15), x, 0, 1, S);
      px(ctx, '#2a2420', x + 2, 4, 1, 1); px(ctx, '#2a2420', x + 2, 19, 1, 1);
    }
  },
  bollard: (ctx, c, r) => {
    TILE_PAINTERS.pier(ctx, '#6b5840', r);
    px(ctx, 'rgba(0,0,0,0.35)', 6, 15, 13, 5);
    px(ctx, c, 7, 6, 10, 12);
    px(ctx, shade(c, 0.3), 7, 6, 10, 2);
    px(ctx, shade(c, -0.3), 5, 8, 14, 3);
    px(ctx, '#d9c99a', 4, 11, 16, 1); // 纜繩
  },
  crane: (ctx, c) => {
    px(ctx, '#2f3440', 0, 0, S, S);
    px(ctx, c, 3, 0, 3, S); px(ctx, c, S - 6, 0, 3, S);
    for (let y = 0; y < S; y += 8) {
      for (let i = 0; i < 8; i++) { px(ctx, shade(c, -0.15), 6 + i * 1.5, y + i, 2, 1); }
      px(ctx, shade(c, 0.2), 3, y, S - 6, 1);
    }
    px(ctx, '#3b2c24', 4, 10, 1, 2); px(ctx, '#3b2c24', S - 5, 17, 1, 2); // 鏽斑
  },
  rail_track: (ctx, c, r) => {
    slabs(ctx, '#565c66', r, 8);
    for (let x = 1; x < S; x += 6) px(ctx, '#4a3a2c', x, 4, 3, 16);   // 枕木
    px(ctx, '#9aa6b4', 0, 7, S, 2); px(ctx, '#9aa6b4', 0, 15, S, 2); // 鐵軌
    px(ctx, '#d0d4d8', 0, 7, S, 1); px(ctx, '#d0d4d8', 0, 15, S, 1);
    px(ctx, rgba(c, 0.25), 0, 0, S, S);
  },
  crate: (ctx, c) => {
    px(ctx, shade(c, -0.5), 0, 0, S, S);
    px(ctx, c, 1, 1, S - 2, S - 2);
    px(ctx, shade(c, -0.3), 1, 8, S - 2, 1); px(ctx, shade(c, -0.3), 1, 15, S - 2, 1);
    for (let i = 0; i < S - 4; i++) px(ctx, shade(c, 0.12), 2 + i, 2 + i, 2, 1);
    px(ctx, shade(c, 0.2), 1, 1, S - 2, 1);
    px(ctx, '#2a2e38', 3, 3, 1, 1); px(ctx, '#2a2e38', S - 4, 3, 1, 1); px(ctx, '#2a2e38', 3, S - 4, 1, 1); px(ctx, '#2a2e38', S - 4, S - 4, 1, 1);
  },
  warehouse_wall: (ctx, c, r) => {
    px(ctx, c, 0, 0, S, S);
    for (let x = 0; x < S; x += 4) { px(ctx, shade(c, 0.16), x, 0, 1, S); px(ctx, shade(c, -0.25), x + 2, 0, 1, S); }
    px(ctx, shade(c, -0.4), 0, 11, S, 1);
    for (let i = 0; i < 4; i++) px(ctx, 'rgba(122,82,48,0.55)', Math.floor(r() * 20), 12 + Math.floor(r() * 10), 2, 3); // 鏽痕
  },
  // ---- M4：鐘塔之夢 ----
  tower_wall: (ctx, c, r) => { bricks(ctx, c, r); fogWisps(ctx, r, '#8c98a6', 0.25, 4); },
  clock_face: (ctx, c, r) => {
    px(ctx, shade(c, -0.25), 0, 0, S, S);
    px(ctx, c, 1, 1, S - 2, S - 2);
    noise(ctx, c, r, 30, 0.12);
    px(ctx, shade(c, -0.55), S / 2 - 1, 3, 2, 5); // 刻度
    px(ctx, shade(c, -0.45), 3, S / 2 - 1, 4, 2);
    px(ctx, shade(c, -0.45), S - 7, S / 2 - 1, 4, 2);
    px(ctx, shade(c, 0.3), 2, 2, S - 4, 1);
  },
  dream_floor: (ctx, c, r) => { slabs(ctx, c, r, 12); fogWisps(ctx, r, '#b4bec8', 0.3, 5); },
  high_chair: (ctx, c) => {
    px(ctx, '#3a4256', 0, 0, S, S); // 夢境地板色的底
    px(ctx, shade(c, -0.4), 5, 1, S - 10, S - 4);
    px(ctx, c, 6, 2, S - 12, 12);
    px(ctx, shade(c, 0.2), 6, 2, S - 12, 2);
    px(ctx, shade(c, -0.2), 4, 14, S - 8, 5);
    px(ctx, shade(c, -0.5), 5, 19, 2, 4); px(ctx, shade(c, -0.5), S - 7, 19, 2, 4);
  },
  tower_gate: (ctx, c, r) => {
    px(ctx, c, 0, 0, S, S);
    noise(ctx, c, r, 40, 0.1);
    px(ctx, 'rgba(255,255,255,0.45)', 4, 0, S - 8, S);
    fogWisps(ctx, r, '#ffffff', 0.5, 6);
  },
  concrete_floor: (ctx, c, r) => {
    px(ctx, c, 0, 0, S, S);
    noise(ctx, c, r, 80, 0.14);
    px(ctx, shade(c, -0.3), 0, 0, S, 1); px(ctx, shade(c, -0.3), 0, 0, 1, S);
    let x = Math.floor(r() * 12) + 4;
    for (let y = 3; y < 18; y++) { px(ctx, shade(c, -0.35), x, y, 1, 1); if (r() < 0.4) x += r() < 0.5 ? -1 : 1; }
    px(ctx, 'rgba(30,34,40,0.35)', 14, 15, 6, 4); // 油漬
  },
  // ---- M5 第四章：灰鴿街禮拜堂 ----
  chapel_floor: (ctx, c, r) => {
    px(ctx, shade(c, -0.4), 0, 0, S, S);
    for (let y = 0; y < S; y += 12) for (let x = 0; x < S; x += 12) {
      const light = ((x + y) / 12) % 2 === 0;
      px(ctx, shade(c, light ? 0.1 : -0.12), x + 1, y + 1, 11, 11);
    }
    noise(ctx, c, r, 24, 0.12);
    px(ctx, 'rgba(122,106,160,0.18)', 3, 3, 8, 6); // 彩繪玻璃投下的淡紫光斑
  },
  carriage_seat: (ctx, c) => { // 車廂的雙人座：絨布椅背與坐墊
    px(ctx, '#3a3230', 0, 0, S, S);
    px(ctx, shade(c, -0.4), 1, 2, S - 2, 19);
    px(ctx, c, 2, 3, S - 4, 8);                // 椅背
    px(ctx, shade(c, 0.25), 2, 3, S - 4, 1);
    px(ctx, shade(c, -0.15), 11, 4, 2, 7);     // 兩個座位之間的縫
    px(ctx, shade(c, 0.1), 2, 12, S - 4, 7);   // 坐墊
    px(ctx, shade(c, -0.5), 1, 20, S - 2, 2);
  },
  pew: (ctx, c) => {
    px(ctx, '#4e4a52', 0, 0, S, S);
    px(ctx, shade(c, -0.45), 0, 3, S, 17);
    px(ctx, shade(c, 0.12), 1, 4, S - 2, 5);  // 椅背
    px(ctx, shade(c, 0.3), 1, 4, S - 2, 1);
    px(ctx, c, 1, 10, S - 2, 8);              // 坐板
    px(ctx, shade(c, -0.3), 1, 17, S - 2, 1);
    px(ctx, shade(c, -0.55), 0, 3, 2, 18); px(ctx, shade(c, -0.55), S - 2, 3, 2, 18); // 扶手
    px(ctx, '#d9c99a', 15, 11, 4, 2);         // 擱著的聖歌本
  },
  stained_glass: (ctx, c) => {
    px(ctx, '#2b2832', 0, 0, S, S);
    px(ctx, '#1a1820', 3, 1, 18, 22);
    px(ctx, '#1a1820', 5, 0, 14, 1);
    const panes = ['#7a6aa0', '#3e4c8a', '#d0a050', '#8a3b4e', '#4f7a6a', '#b4a6d8'];
    for (let y = 0; y < 5; y++) for (let x = 0; x < 4; x++) {
      px(ctx, panes[(x * 3 + y * 2) % panes.length], 4 + x * 4, 2 + y * 4, 3, 3);
    }
    px(ctx, shade(c, 0.5), 10, 6, 4, 4); px(ctx, '#f4f1e8', 11, 7, 2, 2); // 中央的白光
    px(ctx, 'rgba(215,207,224,0.25)', 4, 2, 2, 20);
  },
  altar: (ctx, c) => {
    px(ctx, '#4e4a52', 0, 0, S, S);
    px(ctx, '#6a6660', 1, 6, S - 2, 16);
    px(ctx, c, 1, 4, S - 2, 9);               // 白布
    px(ctx, shade(c, 0.3), 1, 4, S - 2, 1);
    px(ctx, shade(c, -0.2), 1, 12, S - 2, 1);
    px(ctx, '#7a2e2a', 10, 4, 4, 14);         // 垂下的紅色布條
    px(ctx, '#a9b6c2', 11, 7, 2, 2); px(ctx, '#a9b6c2', 10, 9, 4, 2); // 銀鐘
    for (const x of [3, 19]) { px(ctx, '#f4f1e8', x, 0, 2, 4); px(ctx, '#ffd08a', x, 0, 2, 1); }
  },
  candle_stand: (ctx, c) => {
    px(ctx, '#4e4a52', 0, 0, S, S);
    px(ctx, rgba(c, 0.18), 2, 0, 20, 14);
    px(ctx, '#2a2e38', 11, 10, 2, 12); px(ctx, '#2a2e38', 7, 21, 10, 2);
    px(ctx, '#2a2e38', 4, 10, 16, 2);
    for (const [x, h] of [[5, 5], [11, 7], [17, 5]]) {
      px(ctx, '#f4f1e8', x, 10 - h, 2, h);
      px(ctx, c, x, 10 - h - 3, 2, 3); px(ctx, '#fff0cc', x, 10 - h - 2, 1, 1);
    }
  },
  stone_floor: (ctx, c, r) => { slabs(ctx, c, r, 8); noise(ctx, c, r, 30, 0.12); },
  cloister_garden: (ctx, c, r) => {
    px(ctx, '#3a3530', 0, 0, S, S);
    px(ctx, c, 1, 1, S - 2, S - 2);
    noise(ctx, c, r, 90, 0.3);
    for (let i = 0; i < 5; i++) px(ctx, '#e8e2d4', 3 + Math.floor(r() * 17), 3 + Math.floor(r() * 17), 1, 1); // 小白花
    px(ctx, shade(c, -0.4), 1, S - 3, S - 2, 2);
    fogWisps(ctx, r, '#b4bec8', 0.25, 3);
  },
  organ: (ctx, c) => {
    px(ctx, '#2a2420', 0, 0, S, S);
    for (let i = 0; i < 7; i++) {
      const h = 4 + (i % 2 ? 3 : 0) + (i === 3 ? 4 : 0);
      px(ctx, '#a08040', 2 + i * 3, 12 - h, 2, h + 1);
      px(ctx, '#d0b070', 2 + i * 3, 12 - h, 1, h + 1);
      px(ctx, '#2a2420', 2 + i * 3, 12 - h + 1, 2, 1);
    }
    px(ctx, c, 0, 12, S, 12);
    px(ctx, shade(c, 0.2), 0, 12, S, 1);
    px(ctx, '#e8e2d4', 2, 15, 20, 3);
    for (let x = 3; x < 22; x += 3) px(ctx, '#15171c', x, 15, 1, 2);
    px(ctx, shade(c, -0.4), 2, 20, 20, 2);
  },
  church_bell: (ctx, c) => {
    px(ctx, '#3a3530', 0, 0, S, S);
    px(ctx, '#5a4030', 0, 1, S, 3);           // 橫樑
    px(ctx, '#2a2e38', 11, 4, 2, 2);
    px(ctx, shade(c, -0.25), 8, 6, 8, 4);
    px(ctx, c, 6, 10, 12, 6);
    px(ctx, shade(c, -0.3), 4, 16, 16, 4);
    px(ctx, shade(c, 0.35), 9, 7, 2, 8);      // 反光
    px(ctx, '#15171c', 6, 19, 12, 1);
    px(ctx, '#2a2e38', 11, 20, 2, 2);         // 鐘舌
  },
  // ---- M5 第五章：舊城水道 ----
  sewer_wall: (ctx, c, r) => {
    bricks(ctx, c, r);
    for (let i = 0; i < 4; i++) px(ctx, 'rgba(95,127,74,0.45)', Math.floor(r() * 20), 18 + Math.floor(r() * 5), 3 + Math.floor(r() * 4), 2); // 青苔
    for (let i = 0; i < 3; i++) { const x = 2 + Math.floor(r() * 20); px(ctx, 'rgba(160,190,180,0.35)', x, 6 + Math.floor(r() * 6), 1, 5); } // 水痕
  },
  sewer_walk: (ctx, c, r) => {
    slabs(ctx, shade(c, -0.22), r, 8);
    px(ctx, 'rgba(15,25,24,0.25)', 0, 0, S, S);
    px(ctx, 'rgba(140,170,170,0.12)', 0, 0, S, 1);
    for (let i = 0; i < 3; i++) px(ctx, 'rgba(20,30,30,0.45)', Math.floor(r() * 18), Math.floor(r() * 20), 4, 2); // 積水
  },
  sewer_water: (ctx, c, r) => {
    px(ctx, c, 0, 0, S, S);
    noise(ctx, c, r, 50, 0.2);
    for (let i = 0; i < 5; i++) {
      const x = Math.floor(r() * 18);
      const y = Math.floor(r() * 22);
      px(ctx, shade(c, 0.3), x, y, 4 + Math.floor(r() * 3), 1);
    }
    for (let i = 0; i < 3; i++) px(ctx, 'rgba(120,130,80,0.5)', Math.floor(r() * 20), Math.floor(r() * 20), 2, 1); // 浮渣
  },
  sewer_grate: (ctx, c, r) => {
    slabs(ctx, '#4f544c', r, 8);
    px(ctx, '#0d0f13', 4, 4, 16, 16);
    px(ctx, c, 3, 3, 18, 2); px(ctx, c, 3, 19, 18, 2); px(ctx, c, 3, 3, 2, 18); px(ctx, c, 19, 3, 2, 18);
    for (let x = 7; x < 19; x += 4) px(ctx, shade(c, 0.25), x, 5, 2, 14);
    px(ctx, 'rgba(160,200,210,0.2)', 8, 12, 6, 1);
  },
  cistern_water: (ctx, c, r) => {
    px(ctx, c, 0, 0, S, S);
    noise(ctx, c, r, 30, 0.15);
    ctx.strokeStyle = shade(c, 0.25);
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(12, 12, 8, 4, 0, 0, Math.PI * 2); ctx.stroke(); // 一圈一圈的漣漪
    px(ctx, 'rgba(180,200,215,0.35)', 15, 6, 3, 1); // 淡淡的銀光
  },
  // ---- M5 第六、七章：鐘匠巷、港口、沉堤、燈塔 ----
  seawall: (ctx, c, r) => {
    slabs(ctx, c, r, 12);
    for (let i = 0; i < 4; i++) px(ctx, 'rgba(233,239,233,0.35)', Math.floor(r() * 20), Math.floor(r() * 20), 3, 1); // 鹽漬
    px(ctx, 'rgba(34,52,58,0.45)', 0, S - 4, S, 4); // 下緣被浪打濕
  },
  stopped_clock: (ctx, c, r) => {
    px(ctx, '#3a3d44', 0, 0, S, S);
    px(ctx, c, 1, 1, S - 2, S - 2);
    px(ctx, '#e8e2d4', 3, 3, S - 6, S - 6);
    px(ctx, shade(c, 0.3), 1, 1, S - 2, 1);
    for (const [x, y] of [[11, 4], [11, 18], [4, 11], [18, 11]]) px(ctx, '#2a2e38', x, y, 2, 2);
    px(ctx, '#15171c', 11, 7, 2, 6); px(ctx, '#15171c', 12, 11, 5, 2); // 指針
    for (let i = 0; i < 6; i++) px(ctx, '#8a8f96', 6 + i * 2, 15 - i, 1, 1); // 裂痕
    fogWisps(ctx, r, '#c8d0d8', 0.45, 4); // 霧遮住一半的刻度
  },
  breakwater_stone: (ctx, c, r) => {
    px(ctx, '#22343a', 0, 0, S, S);
    for (const [x, y, w, h] of [[0, 0, 13, 11], [12, 2, 12, 10], [1, 11, 10, 12], [11, 12, 13, 11]]) {
      px(ctx, shade(c, (r() - 0.5) * 0.25), x + 1, y + 1, w - 1, h - 1);
      px(ctx, shade(c, 0.18), x + 1, y + 1, w - 1, 1);
    }
    for (let i = 0; i < 5; i++) px(ctx, '#e9efe9', Math.floor(r() * 22), Math.floor(r() * 22), 2, 1); // 縫裡的浪花
  },
  lighthouse_wall: (ctx, c, r) => {
    px(ctx, shade(c, -0.4), 0, 0, S, S);
    for (let y = 0; y < S; y += 6) {
      const off = (y / 6) % 2 ? 4 : 0;
      for (let x = -off; x < S; x += 8) px(ctx, shade(c, (r() - 0.5) * 0.2 + (x > 8 && x < 16 ? 0.08 : -0.05)), x + 1, y + 1, 7, 5);
    }
    px(ctx, '#0d0f13', 11, 6, 2, 9); px(ctx, 'rgba(191,224,232,0.3)', 11, 7, 1, 6); // 細長的窗縫
  },
  lighthouse_floor: (ctx, c, r) => {
    planks(ctx, c, r, 1);
    for (const [x, y] of [[2, 2], [21, 2], [2, 21], [21, 21]]) px(ctx, '#8a8f96', x, y, 1, 1);
    px(ctx, 'rgba(34,52,58,0.25)', 0, 0, S, S);
  },
  spiral_stair: (ctx, c) => {
    px(ctx, shade(c, -0.5), 0, 0, S, S);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = shade(c, 0.2 - i * 0.08);
      ctx.beginPath();
      ctx.moveTo(4, 20);
      const a0 = -Math.PI / 2 + (i * Math.PI) / 12;
      const a1 = a0 + Math.PI / 12;
      ctx.lineTo(4 + Math.cos(a0) * 26, 20 + Math.sin(a0) * 26);
      ctx.lineTo(4 + Math.cos(a1) * 26, 20 + Math.sin(a1) * 26);
      ctx.closePath();
      ctx.fill();
    }
    px(ctx, '#2a2e38', 2, 18, 4, 4); // 中柱
  },
  lamp_lens: (ctx, c) => {
    px(ctx, '#2a2e38', 0, 0, S, S);
    for (let i = 0; i < 5; i++) {
      const inset = 1 + i * 2;
      px(ctx, shade(c, -0.25 + i * 0.12), inset, inset, S - inset * 2, S - inset * 2);
      px(ctx, shade(c, 0.4), inset, inset, S - inset * 2, 1);
    }
    px(ctx, '#bfe0e8', 10, 10, 4, 4); px(ctx, '#f4f1e8', 11, 11, 2, 2); // 冷冷的燈心
  },
  // ---- 第四部 ----
  // ---- 序章（p4_prologue） ----
  tidal_mud: (ctx, c, r) => { // 退潮後露出來的港底泥：濕亮的拖痕、積水的小窪、碎貝殼
    px(ctx, c, 0, 0, S, S);
    noise(ctx, c, r, 70, 0.2);
    for (let i = 0; i < 4; i++) { // 水退時拖出來的淺紋
      const y = 2 + Math.floor(r() * 20);
      px(ctx, shade(c, -0.25), Math.floor(r() * 10), y, 8 + Math.floor(r() * 8), 1);
      px(ctx, shade(c, 0.18), Math.floor(r() * 12), y + 1, 5 + Math.floor(r() * 6), 1);
    }
    for (let i = 0; i < 2; i++) { // 積水的小窪，映著霧的冷光
      const x = 2 + Math.floor(r() * 15);
      const y = 3 + Math.floor(r() * 16);
      px(ctx, shade(c, -0.35), x, y, 6, 3);
      px(ctx, rgba('#8aa4b0', 0.45), x + 1, y + 1, 4, 1);
    }
    for (let i = 0; i < 3; i++) px(ctx, '#d9c99a', 1 + Math.floor(r() * 22), 1 + Math.floor(r() * 22), 1, 1); // 碎貝殼
  },
  // ---- 第二章（p4_chapter2） ----
  lamp_stand: (ctx, c, r) => { // 門口空著的燈台：石板地上一根鐵柱，頂上一個空的燈籠框，泡過水、長著鏽
    TILE_PAINTERS.cobblestone(ctx, '#565c66', r);
    px(ctx, rgba('#22343a', 0.35), 0, 18, 24, 6); // 水退後留下的濕痕
    px(ctx, shade(c, -0.3), 7, 19, 10, 4); // 石座
    px(ctx, shade(c, 0.12), 7, 19, 10, 1);
    px(ctx, shade(c, -0.15), 11, 7, 3, 12); // 鐵柱
    px(ctx, shade(c, 0.2), 11, 7, 1, 12);
    px(ctx, shade(c, -0.35), 8, 1, 9, 1); // 燈籠框（空的）
    px(ctx, shade(c, -0.35), 8, 1, 1, 6);
    px(ctx, shade(c, -0.35), 16, 1, 1, 6);
    px(ctx, shade(c, -0.35), 8, 6, 9, 1);
    px(ctx, rgba('#8aa4b0', 0.18), 9, 2, 7, 4); // 框裡什麼都沒有，只映著一點霧光
    for (let i = 0; i < 4; i++) px(ctx, '#7a5636', 11 + Math.floor(r() * 3), 8 + Math.floor(r() * 10), 1, 1); // 鏽
  },
  black_lamp: (ctx, c, r) => { // 泥地上的黑燈：鐵框的燈插在泥裡，沒有火，燈罩裡是黑水（底色同泥地）
    px(ctx, c, 0, 0, 24, 24);
    noise(ctx, c, r, 60, 0.2);
    px(ctx, shade(c, -0.3), 4, 20, 16, 3); // 插進泥裡的地方積著水
    px(ctx, rgba('#8aa4b0', 0.3), 6, 21, 6, 1);
    px(ctx, '#2a2e38', 11, 13, 2, 8); // 燈柱
    px(ctx, '#2a2e38', 7, 3, 10, 10); // 燈罩的鐵框
    px(ctx, '#0c1418', 8, 4, 8, 8); // 黑水
    px(ctx, rgba('#3f6066', 0.6), 9, 5, 2, 3); // 黑水上的一點反光（沒有火）
    px(ctx, '#15171c', 9, 1, 6, 2); // 燈蓋
  },
  sea_steps: (ctx, c, r) => { // 沉堤堤腳露出來的舊石階：一階一階往下，邊緣磨圓了，濕的、長著海草
    px(ctx, shade(c, -0.4), 0, 0, 24, 24);
    for (let i = 0; i < 4; i++) {
      const y = i * 6;
      px(ctx, shade(c, (r() - 0.5) * 0.15 - i * 0.06), 1, y + 1, 22, 5); // 每一階越往下越暗
      px(ctx, shade(c, 0.18 - i * 0.05), 1, y + 1, 22, 1); // 階緣
      px(ctx, rgba('#22343a', 0.4), 1, y + 5, 22, 1); // 階下的陰影
    }
    for (let i = 0; i < 5; i++) px(ctx, '#3f6066', 1 + Math.floor(r() * 20), 2 + Math.floor(r() * 20), 2, 1); // 海草
    px(ctx, rgba('#8aa4b0', 0.35), 2, 19, 20, 4); // 最下面一階還泡在水裡
  },
  // ---- 第四章（p4_chapter4） ----
  tide_stone: (ctx, c, r) => { // 泥地上一塊很舊的低方石：邊角磨圓，石面結著一圈一圈白白的鹽，石腳積著水（底色同泥地）
    px(ctx, '#4b4236', 0, 0, 24, 24); // 泥地
    noise(ctx, '#4b4236', r, 50, 0.2);
    px(ctx, rgba('#22343a', 0.45), 2, 19, 20, 3); // 石腳的積水
    px(ctx, rgba('#8aa4b0', 0.3), 4, 20, 7, 1);
    px(ctx, shade(c, -0.35), 3, 6, 18, 14); // 石塊的陰影面
    px(ctx, c, 4, 5, 16, 13); // 石面
    px(ctx, shade(c, 0.15), 4, 5, 16, 1); // 上緣
    px(ctx, shade(c, -0.2), 4, 17, 16, 1);
    for (let i = 0; i < 3; i++) { // 一圈一圈的鹽線
      const y = 8 + i * 3 + Math.floor(r() * 2);
      px(ctx, '#e8e2d4', 5 + Math.floor(r() * 2), y, 13 - Math.floor(r() * 3), 1);
    }
    for (let i = 0; i < 4; i++) px(ctx, '#3f6066', 4 + Math.floor(r() * 16), 15 + Math.floor(r() * 3), 2, 1); // 石腳的海草
  },
  // ---- 第五章（p4_chapter5） ----
  lamp_hook: (ctx, c, r) => { // 碼頭邊泡過水的木樁，樁頭往外伸出一支空的鐵燈鉤，鉤口朝上（底下是碼頭的木板）
    TILE_PAINTERS.pier(ctx, '#6b5840', r);
    px(ctx, rgba('#22343a', 0.3), 0, 0, 24, 24); // 泡過水，整片發暗
    px(ctx, 'rgba(0,0,0,0.35)', 8, 19, 9, 3); // 木樁的影子
    px(ctx, shade(c, -0.2), 9, 4, 6, 17); // 木樁
    px(ctx, shade(c, 0.15), 9, 4, 1, 17); // 受光的邊
    px(ctx, shade(c, -0.4), 9, 4, 6, 1); // 樁頭
    px(ctx, '#2a2e38', 15, 6, 5, 1); // 燈鉤：從樁頭往外伸
    px(ctx, '#2a2e38', 19, 3, 1, 4); // 往上彎
    px(ctx, '#2a2e38', 18, 3, 1, 1); // 燈鉤的尖端
    for (let i = 0; i < 3; i++) px(ctx, '#7a5636', 15 + Math.floor(r() * 5), 6, 1, 1); // 鏽
    for (let i = 0; i < 3; i++) px(ctx, '#3f6066', 9 + Math.floor(r() * 5), 15 + Math.floor(r() * 5), 2, 1); // 樁腳的海草
  },
  ship_deck: (ctx, c, r) => { // 斜躺的船的甲板：泡過水、發黑的木板，板縫積著水，往低的那一邊（右）更暗
    planks(ctx, shade(c, -0.1), r, 1);
    px(ctx, rgba('#22343a', 0.25), 0, 0, 24, 24); // 泡過水發黑
    for (let i = 0; i < 4; i++) px(ctx, rgba('#8aa4b0', 0.35), 10 + Math.floor(r() * 6), i * 6 + 5, 8 + Math.floor(r() * 6), 1); // 板縫裡往低處流的積水
    px(ctx, 'rgba(0,0,0,0.18)', 16, 0, 8, 24); // 往低處那一邊比較暗
    for (let i = 0; i < 3; i++) px(ctx, '#3f6066', Math.floor(r() * 22), Math.floor(r() * 22), 2, 1); // 海草
  },
  // ---- 第六章（p4_chapter6） ----
  beacon_stone: (ctx, c, r) => { // 老燈台的石牆：很大、很舊的方石大小不一地疊著，縫裡結著白白的鹽，牆腳長著海草
    px(ctx, shade(c, -0.42), 0, 0, 24, 24); // 石縫
    for (const [x, y, w, h] of [[0, 0, 11, 8], [11, 0, 13, 8], [0, 8, 7, 8], [7, 8, 10, 8], [17, 8, 7, 8], [0, 16, 13, 8], [13, 16, 11, 8]]) {
      px(ctx, shade(c, (r() - 0.5) * 0.2), x + 1, y + 1, w - 1, h - 1);
      px(ctx, shade(c, 0.14), x + 1, y + 1, w - 1, 1); // 上緣
    }
    for (let i = 0; i < 4; i++) px(ctx, '#e8e2d4', Math.floor(r() * 22), r() < 0.5 ? 8 : 16, 2, 1); // 縫裡結的鹽
    for (let i = 0; i < 3; i++) px(ctx, '#3f6066', Math.floor(r() * 22), 19 + Math.floor(r() * 4), 2, 1); // 牆腳的海草
  },
  // ---- 第七章（p4_chapter7） ----
  mouth_shoal: (ctx, c, r) => { // 水邊的嘴：泥和深水之間的淺灘，水面浮著一張一張半開半閉的嘴（只有嘴唇，沒有臉、沒有牙齒）
    TILE_PAINTERS.harbor_water(ctx, '#2f4250', r); // 深水
    px(ctx, rgba('#4b4236', 0.55), 0, 0, 24, 6); // 靠泥的那一邊，水很淺
    for (let i = 0; i < 3; i++) px(ctx, rgba('#8aa4b0', 0.3), Math.floor(r() * 16), 7 + i * 6 + Math.floor(r() * 2), 6 + Math.floor(r() * 5), 1); // 水紋
    const mouths = [[2 + Math.floor(r() * 5), 3 + Math.floor(r() * 3), r() < 0.5], [11 + Math.floor(r() * 5), 12 + Math.floor(r() * 4), r() < 0.5]];
    for (const [x, y, open] of mouths) {
      if (open) { // 半開的嘴：上唇、嘴裡的暗、下唇
        px(ctx, '#8a3b2e', x + 1, y, 5, 1);
        px(ctx, '#c86a7a', x, y + 1, 7, 1);
        px(ctx, '#0c1418', x + 1, y + 2, 5, 2);
        px(ctx, '#c86a7a', x, y + 4, 7, 1);
        px(ctx, '#8a3b2e', x + 1, y + 5, 5, 1);
      } else { // 閉著的嘴：兩片唇抿成一條線
        px(ctx, '#c86a7a', x + 1, y + 1, 5, 1);
        px(ctx, '#15171c', x, y + 2, 7, 1);
        px(ctx, '#c86a7a', x + 1, y + 3, 5, 1);
      }
      px(ctx, rgba('#8aa4b0', 0.4), x - 1, y + 6, 9, 1); // 嘴底下的一圈水紋
    }
  },
  ship_light: (ctx, c, r) => { // 船燈：深水裡斜著的船頭，短桅上掛著一盞點著的小燈，燈罩裡一團暖黃的火（底色同深水）
    TILE_PAINTERS.harbor_water(ctx, c, r);
    px(ctx, '#141a20', 2, 15, 20, 5); // 斜著沒進水裡的船頭
    px(ctx, '#141a20', 6, 11, 14, 4);
    px(ctx, '#1d242c', 12, 7, 8, 4);
    px(ctx, '#1d242c', 18, 1, 2, 10); // 短桅
    px(ctx, rgba('#ffd870', 0.12), 10, 0, 12, 11); // 燈光（地形本身另有 glow）
    px(ctx, '#2a2e38', 12, 2, 6, 7); // 燈罩的鐵框
    px(ctx, '#ffd870', 13, 3, 4, 5); // 火
    px(ctx, '#fff0cc', 14, 4, 2, 2);
    px(ctx, rgba('#ffd870', 0.35), 4, 20, 14, 1); // 水面上的倒影
    px(ctx, rgba('#ffd870', 0.2), 7, 22, 8, 1);
  },
};

function paintTile(ctx, tile) {
  const rand = rng(tile.id);
  const color = /^#[0-9a-f]{6}$/i.test(tile.color ?? '') ? tile.color : '#555b66';
  const painter = TILE_PAINTERS[tile.id];
  if (painter) {
    painter(ctx, color, rand);
  } else if (tile.solid) {
    furniture(ctx, color);
  } else {
    px(ctx, color, 0, 0, S, S);
    noise(ctx, color, rand, 50, 0.18);
  }
}

// ---------- 點陣圖示（12×12，放大 2 倍） ----------

const ICONS = {
  hero_down: [
    '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...', '...pppppp...', '..cccwwccc..',
    '.ccccwwcccc.', '.pcccoccccp.', '..cccocccc..', '..cccccccc..', '...MM..MM...', '...kk..kk...'],
  hero_up: [
    '....hhhh....', '...hhhhhh...', '...hhhhhh...', '...hhhhhh...', '....pppp....', '..cccccccc..',
    '.cccccccccc.', '.pccccccccp.', '..cccccccc..', '..cccccccc..', '...MM..MM...', '...kk..kk...'],
  hero_left: [
    '....hhhh....', '...hhhhhh...', '...pphhhh...', '...kpphhh...', '...ppppph...', '....cccc....',
    '...cccccc...', '...pccccc...', '...cccccc...', '...cccccc...', '...MM.MM....', '...kk.kk....'],
  nightstand_vial: [
    '............', '.....kk.....', '.....SS.....', '....kvvk....', '....svvs....', '....svvs....',
    '.kkkkkkkkkk.', '.mmmmmmmmmm.', '.mMMMMMMMMm.', '.mMMMooMMMm.', '.mMMMMMMMMm.', '.mm......mm.'],
  window_sill: [
    'kkkkkkkkkkkk', 'kbbbbkkbbbbk', 'kbvbbkkbbobk', 'kbbbbkkbbbbk', 'kbbobkkbvbbk', 'kkkkkkkkkkkk',
    'kbbbbkkbbbbk', 'kbbvbkkbbbbk', 'kbbbbkkbobbk', 'kkkkkkkkkkkk', 'mmmmmmmmmmmm', 'MMMMMMMMMMMM'],
  desk_diary: [
    '............', '............', '............', '..kkkkkkkk..', '.kyyyykyyyyk', '.kyKKykyKKyk',
    '.kyyyykyyyyk', '.kkkkkkkkkkk', 'mmmmmmmmmmmm', 'MMMMMMMMMMMM', '.M........M.', '.M........M.'],
  desk_watch: [
    '............', '.....ss.....', '....s..s....', '...kssssk...', '..ksvwwvsk..', '..kswkwwsk..',
    '..kswkkwsk..', '...kssssk...', 'mmmmmmmmmmmm', 'MMMMMMMMMMMM', '.M........M.', '.M........M.'],
  bed_foot: [
    'MMMMMMMMMMMM', 'MmmmmmmmmmmM', 'kbbbbbbbbbbk', 'kbCbbbbbbCbk', 'kbbbbbbbbbbk', 'kbbCbbbbCbbk',
    'kbbbbbbbbbbk', 'kCCCCCCCCCCk', 'kkkkkkkkkkkk', 'MmmmmmmmmmmM', 'M..........M', 'M..........M'],
  standing_mirror: [
    '...MMMMMM...', '..MvvvvvvM..', '..MvsvvvvM..', '..MvvsvvvM..', '..MvvvsvvM..', '..MvvvvsvM..',
    '..MvvvvvvM..', '..MvvvvvvM..', '...MMMMMM...', '.....MM.....', '....MMMM....', '...M....M...'],
  dresser: [
    '............', '.MMMMMMMMMM.', '.MmmmmmmmmM.', '.MmmmoommmM.', '.MMMMMMMMMM.', '.MmmmmmmmmM.',
    '.MmmmoommmM.', '.MMMMMMMMMM.', '.MmmmmmmmmM.', '.MmmmoommmM.', '.MMMMMMMMMM.', '.M........M.'],
  attic_door: [
    'KMMMMMMMMMMK', 'KMmmmmmmmmMK', 'KMmMMMMMMmMK', 'KMmMmmmmMmMK', 'KMmMmmmmMmMK', 'KMmMMMMMMmMK',
    'KMmmmmmmmoMK', 'KMmMMMMMMmMK', 'KMmMmmmmMmMK', 'KMmMmmmmMmMK', 'KMmMMMMMMmMK', 'KMMMMMMMMMMK'],
  attic_door__open: [
    'KMMMMMMMMMMK', 'KmMkkkkkkkkK', 'KmMkkkkkkkkK', 'KmMkKKKKKKkK', 'KmMkkkkkkkkK', 'KmMoKKKKKKkK',
    'KmMkkkkkkkkK', 'KmMkKKKKKKkK', 'KmMkkkkkkkkK', 'KmMkKKKKKKkK', 'KmMkkkkkkkkK', 'KMMMMMMMMMMK'],
  room_door: [
    'KMMMMMMMMMMK', 'KMmmmmmmmmMK', 'KMmmmyymmmMK', 'KMmmmmmmmmMK', 'KMmMMMMMMmMK', 'KMmMmmmmMmMK',
    'KMmmmmmmmoMK', 'KMmMmmmmMmMK', 'KMmMMMMMMmMK', 'KMmmmmmmmmMK', 'KMmmmmmmmmMK', 'KooooooooooK'],
  hall_table: [
    '...SSSSSS...', '...SbbbbS...', '...SbsbbS...', '...SbbbbS...', '...SSSSSS...', '............',
    '.kkkkkkkkkk.', '.mmmmmmmmmm.', '..M......M..', '..M......M..', '..M......M..', '..M......M..'],
  landlady: [
    '....ssss....', '...ssssss...', '...spppps...', '...pkppkp...', '...pppppp...', '..rrrwwrrr..',
    '.rrrwwwwrrr.', '.prrwwwwrrpo', '..rrwwwwrrOo', '..rrwwwwrr..', '..rrrrrrrr..', '...kk..kk...'],
  white_lamp_man: [
    '....kkkk....', '..kkkkkkkk..', '....pppp....', '....kppk....', '....pppp....', '..KKKKKKKK..',
    '.KKwKKKKKKK.', '.KKKKKKKKKK.', '.pKKKKKKKKp.', '..KKKKKKKK..', '..KKK..KKK..', '..kk....kk..'],
  // ---- M2：角色 ----
  ada: [
    '...rrrrrr...', '..rrrrrrrr..', '..rrpppprr..', '..rpkppkpr..', '..rppppppr..', '..raawwaar..',
    '.raaaaaaaar.', '.paaaaaaaap.', '..aaaaaaaa..', '..AaaaaaaA..', '..AAAAAAAA..', '...kk..kk...'],
  marlo: [
    '...KKKKKK...', '..KKKKKKKK..', '...hpppph...', '...pkppkp...', '...pppppp...', '..KKKwwKKK..',
    '.KKKKKKxKKK.', '.pKKKKKKKKp.', '..KKKKKKKK..', '..KKKKKKKK..', '...KK..KK...', '...kk..kk...'],
  herb: [
    '....ssss....', '...ssssss...', '...spppps...', '...kkppkk...', '...pssssp...', '..mmmwwmmm..',
    '.mmmmwwmmmm.', '.pmmmwwmmmp.', '..mmmmmmmm..', '..MMMMMMMM..', '...MM..MM...', '...kk..kk...'],
  lina: [
    '....uuuu....', '...uuuuuu...', '...uppppu...', '...pkppkp...', '...pppppp...', '..ddwwwwdd..',
    '.dddwwwwddd.', '.pddwwwwddp.', '..ddwwwwdd..', '..dddddddd..', '..dddddddd..', '...kk..kk...'],
  foreman: [
    '...SSSSSS...', '..SSSSSSSS..', '...hpppph...', '...pkppkp...', '...phhhhp...', '.qqqqwwqqqq.',
    'qqqqqwwqqqqq', 'pqqqqwwqqqqp', '.qqqqqqqqqq.', '.CCCCCCCCCC.', '..CCC..CCC..', '..kkk..kkk..'],
  // ---- M2：敵人 ----
  fogwalker: [
    '....gggg....', '...gllllg...', '...gllllg...', '...gllllg...', '....gggg....', '..gggggggg..',
    '.ggglgglggg.', 'gg.gggggg.gg', 'g..gggggg..g', '...gggggg...', '..lg.gg.gl..', '.l..l..l..l.'],
  silent_hauler: [
    'mmmm........', 'mMMm.GGGG...', 'mmmmGffffG..', '.GGGfkffkfG.', '..GGfkkkkfG.', '.GGGGffffGG.',
    'GGbbbbbbbbGG', 'GGbbbbbbbbGG', 'fGbbbbbbbbGf', 'f.bbbbbbbb.f', '..GGG..GGG..', '..kkk..kkk..'],
  // ---- M2：辦公室與練習室的物件 ----
  file_shelf: [
    'MMMMMMMMMMMM', 'MyywyywyywyM', 'MyywyywyywyM', 'MMMMMMMMMMMM', 'MbbwbbwrrwbM', 'MbbwbbwrrwbM',
    'MMMMMMMMMMMM', 'MyywuuwyywyM', 'MyywuuwyywyM', 'MMMMMMMMMMMM', 'M..........M', 'MM........MM'],
  notice_board: [
    'MMMMMMMMMMMM', 'MqqqqqqqqqqM', 'MqwwqqyyyqqM', 'MqwwqqyyyqqM', 'MqqqwwwqqqqM', 'MqyqwwwqrrqM',
    'MqyqqqqqrrqM', 'MqqqwwwwqqqM', 'MMMMMMMMMMMM', '..M......M..', '..M......M..', '..M......M..'],
  potion_cabinet: [
    'MMMMMMMMMMMM', 'MvvvvMMvvvvM', 'MvevvMMvsvvM', 'MvevrMMvsrvM', 'MvvvvMMvvvvM', 'MMMMMoMMMMMM',
    'MvvvvMMvvvvM', 'MvrvvMMvveeM', 'MvrevMMvveeM', 'MvvvvMMvvvvM', 'MMMMMMMMMMMM', 'M..........M'],
  office_door: [
    'KKKKxxxxKKKK', 'KMMMMMMMMMMK', 'KMmmmmmmmmMK', 'KMmvvmmvvmMK', 'KMmvvmmvvmMK', 'KMmmmmmmmmMK',
    'KMmmmmmmmoMK', 'KMmMMMMMMmMK', 'KMmMmmmmMmMK', 'KMmMMMMMMmMK', 'KMmmmmmmmmMK', 'KMMMMMMMMMMK'],
  practice_dummy: [
    '....mmmm....', '....mMMm....', '....mmmm....', '.mmmmmmmmmm.', '.MMMmssmMMM.', '....mmmm....',
    '....mkMm....', '....mmkm....', '....ssss....', '....mmmm....', '...MMMMMM...', '..MMMMMMMM..'],
  // ---- M2：碼頭與倉庫的物件 ----
  wet_glove: [
    '............', '............', '.....b......', '...M.M.M....', '...M.M.M.M..', '...MMMMMMM..',
    '..MMMMMMMM..', '..MMMMMMM...', '...MMMMM.b..', '...hhhhh....', '.b........b.', '............'],
  shed_stove: [
    '.....KK.....', '.....KK.....', '..KKKKKKKK..', '..KkkkkkkK..', '..KkoooOkK..', '..KkozoOkK..',
    '..KkkkkkkK..', '..KKKKKKKK..', '..K......K..', '..K......K..', '.KK......KK.', '............'],
  supply_box: [
    '............', '.mmmmmmmmmm.', '.mMMMMMMMMm.', '.mMmmmmmmMm.', '.mMmmrrmmMm.', '.mMmrrrrmMm.',
    '.mMmrrrrmMm.', '.mMmmrrmmMm.', '.mMmmmmmmMm.', '.mMMMMMMMMm.', '.mmmmmmmmmm.', '............'],
  drag_marks: [
    '............', '.k..........', '..k......k..', '..kk.....k..', '...kk...kk..', '....kk..k...',
    '....kk.kk...', '.....kkk....', '.....kk.....', '......k.....', '......K.....', '............'],
  crane_pillar_mark: [
    '...SSSSSS...', '...SKKKKS...', '...SKSSKS...', '...SKKKKS...', '...SSSSSS...', '...SrrrrS...',
    '...SkkkkS...', '...SrrrrS...', '...SSSSSS...', '...SKKKKS...', '..SSSSSSSS..', '..KKKKKKKK..'],
  warehouse_door: [
    'KKKKKKKKKKKK', 'KSSSSKKSSSSK', 'KSssSKKSssSK', 'KSSSSKKSSSSK', 'KSssSKKSssSK', 'KSSSSooSSSSK',
    'KSSSSooSSSSK', 'KSssSKKSssSK', 'KSSSSKKSSSSK', 'KSssSKKSssSK', 'KSSSSKKSSSSK', 'KKKKKKKKKKKK'],
  warehouse_door__open: [
    'KKKKKKKKKKKK', 'KSSkkkkkkkkK', 'KSskkkkkkkkK', 'KSSkkkkkkkkK', 'KSskkkkkkkkK', 'KSSkkkkkkkkK',
    'KSSkkkkkkkkK', 'KSskkkkkkkkK', 'KSSkkkkkkkkK', 'KSskkkkkkkkK', 'KSSkkkkkkkkK', 'KKKKKKKKKKKK'],
  rest_crate: [
    '.......o....', '......kOk...', '......kok...', '.bbbbbbbbbb.', 'bbubbbbubbbb', 'mmmmmmmmmmmm',
    'mMMMMmmMMMMm', 'mMmmMmmMmmMm', 'mMMMMmmMMMMm', 'mmmmmmmmmmmm', 'm..........m', 'mm........mm'],
  // ---- M4：鐘塔之夢 ----
  guest_three: [
    '....kkkk....', '...kkkkkk...', '..kkkkkkkk..', '....llfl....', '....flll....', '..CCCCCCCC..',
    '.CCCcCCcCCC.', '.CCCcCCcCCC.', '.lCCcCCcCCl.', '..CCCCCCCC..', '..CCC..CCC..', '..kk....kk..'],
  guest_nine: [
    '...aaaaaa...', '..aaaaaaaa..', '..aalfllaa..', '..aallflaa..', '...aollla...', '..oooooooo..',
    '.AAoAAAAAAA.', '.AAAAAAAAAA.', '.lAAAAAAAAl.', '..AAAAAAAA..', '...AAAAAA...', '...kk..kk...'],
  dream_chair_twelve: [
    '..MMMMMMMM..', '..MzzzzzzM..', '..MmmmmmmM..', '..MmmmmmmM..', '..MmmmmmmM..', '..MmmmmmmM..',
    '.MMMMMMMMMM.', '.MqqqqqqqqM.', '.MMMMMMMMMM.', '..M......M..', '..M......M..', '..k......k..'],
  dream_chair: [
    '..MMMMMMMM..', '..MyyyyyyM..', '..MmmmmmmM..', '..MmmmmmmM..', '..MmmmmmmM..', '..MmmmmmmM..',
    '.MMMMMMMMMM.', '.MqqqqqqqqM.', '.MMMMMMMMMM.', '..M......M..', '..M......M..', '..k......k..'],
  dream_door: [
    'KKKKKKKKKKKK', 'KuuuuuuuuuuK', 'KuxxxxxxxxuK', 'KuxvvvvvvxuK', 'KuxvvvvvvxuK', 'KuxvvvvvvxuK',
    'KuxvvvvvvxuK', 'KuxvvvvvvxuK', 'KuxvvvvvvxuK', 'KuxxxxxxxxuK', 'KuuuuuuuuuuK', 'KKKKKKKKKKKK'],
  sofa_bed: [
    '............', '.mmmmmmmmmm.', '.mMMMMMMMMm.', '.mMMMMMMMMm.', 'mmwwwwwwwwmm', 'mMwbbbbbbwMm',
    'mMwbbbbbbwMm', 'mMwwwwwwwwMm', 'mMMMMMMMMMMm', 'mmmmmmmmmmmm', '.k........k.', '............'],
  thermos: [
    '............', '.....kk.....', '....kSSk....', '....ssss....', '....slls....', '....srrs....',
    '....srrs....', '....slls....', '....ssss....', '.mmmmmmmmmm.', '.mMMMMMMMMm.', '.m........m.'],
  stairs_dark: [
    'kkkkkkkkkkkk', 'kKKKKKKKKKKk', 'kkkkkkkkkkkk', 'kKKKKKKKKKKk', 'kkkkkkkkkkkk', 'kGGGGGGGGGGk',
    'kkkkkkkkkkkk', 'kGGGGGGGGGGk', 'kkkkkkkkkkkk', 'kggggggggggk', 'kkkkkkkkkkkk', 'kggggggggggk'],
  // ---- M5 第四章：上城、灰鴿街禮拜堂 ----
  florist: [ // 花販黛西：圍裙沾花粉，脖子掛小黑板
    '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...', '...pppppp...', '..eeKKKKee..',
    '.eeeKwwKeee.', '.peeKKKKeep.', '..wwwYwRww..', '..wYwwwwRw..', '..wwwwwwww..', '...kk..kk...'],
  newsboy: [ // 報童彼得：鴨舌帽、一疊比他還高的報紙
    '.........ww.', '...GGGG..wk.', '..GGGGGGGww.', '...pkppkpwk.', '...ppppppww.', '..qqqqqqqwk.',
    '.pqqqqqqqww.', '..qqqqqqpwk.', '..qqqqqqqww.', '..CCCCCC.wk.', '..CC..CC.ww.', '..kk..kk....'],
  patrolman: [ // 巡警霍布斯：歪掉的帽子、快撐不住的扣子
    '.....CCCC...', '...CCCCCCCC.', '...pppppp...', '..ppkppkpp..', '..pppppppp..', '.CCCCCCCCCC.',
    'CCCCCoCCCCCC', 'pCCCCCCCCCCp', 'CCCCCoCCCCCC', '.CCCCCCCCCC.', '..CCC..CCC..', '..kkk..kkk..'],
  old_well: [ // 鐵柵蓋住的老井：柵上架著轆轤（兩端是黃銅墊圈），井繩垂進井裡，井壁長滿回聲苔
    '.M........M.', 'BMmmyqyqmmMB', 'BMMMyqyqMMMB', '.M...y....MS', '.MKkKyKkKkMS', '.KKKKyKKKKKh',
    '.KkKkKkKkKK.', 'SSSSSSSSSSSS', 'SgGgegGgegGS', 'SGgeggGegggS', 'SggGgegGggeS', 'SSSSSSSSSSSS'],
  hymnal: [ // 封面有銀鐘的聖歌本，擱在長椅椅背上
    '............', '............', '..rrrrrrrr..', '..rwrrssrr..', '..rwrssssr..', '..rwrssssr..',
    '..rwrrssrr..', '..rrrrrrrr..', '..yyyyyyyy..', 'MMMMMMMMMMMM', 'mmmmmmmmmmmm', '.M........M.'],
  cloak_hooks: [ // 衣帽間：一排白袍，旁邊吊著詩班通行牌
    'MMMMMMMMMMMM', '.s...s...s..', 'www.www..k..', 'www.www..q..', 'www.www.qqq.', 'wlw.wlw.qsq.',
    'www.www.qqq.', 'www.www.....', 'wlw.wlw.....', 'www.www.....', 'ww..ww......', '............'],
  usher: [ // 招待員：深色禮服、拉緊的白手套
    '....kkkk....', '...kkkkkk...', '...hpppph...', '...pkppkp...', '...pppppp...', '..KKKwwKKK..',
    '.KKKKwwKKKK.', '.xKKKKKKKKx.', '..KKKKKKKK..', '..KKKKKKKK..', '...KK..KK...', '...kk..kk...'],
  side_door: [
    'SSSSMMMMSSSS', 'SSMMmmmmMMSS', 'SMmmmmmmmmMS', 'SMmMmmmmMmMS', 'SMmMmmmmMmMS', 'SMmMmmmmMmMS',
    'SMmmmmmmmoMS', 'SMmMmmmmMmMS', 'SMmMmmmmMmMS', 'SMmMmmmmMmMS', 'SMmmmmmmmmMS', 'SMMMMMMMMMMS'],
  side_door__open: [
    'SSSSMMMMSSSS', 'SSMMkkkkMMSS', 'SmMkkkkkkkkS', 'SmMkkkkkkkkS', 'SmMkkkkkkkkS', 'SmMkKKKKKKkS',
    'SmMkkkkkkkkS', 'SmMkkkkkkkkS', 'SmMkKKKKKKkS', 'SmMkkkkkkkkS', 'SmMkKKKKKKkS', 'SMMMMMMMMMMS'],
  stone_bench: [
    '............', '............', '............', '............', 'llllllllllll', 'gggggggggggg',
    'GGGGGGGGGGGG', '.GG......GG.', '.gG......gG.', '.GG......GG.', '.GG......GG.', '.kk......kk.'],
  organ_pedal: [ // 小管風琴：銅管、琴鍵、踏板
    '.B..B..B..B.', '.B.BB.BB.BB.', '.BBBBBBBBBB.', 'MMMMMMMMMMMM', 'MwkwkwwkwkwM', 'MwwwwwwwwwwM',
    'MMMMMMMMMMMM', 'MmmmmmmmmmmM', 'MmmmmmmmmmmM', 'MmMMMMMMMMmM', 'MmyMyMyMyMmM', 'MMMMMMMMMMMM'],
  loft_door: [ // 鐘樓小門：包鐵條的厚木門
    'KKKKKKKKKKKK', 'KMMMMMMMMMMK', 'KMmmmmmmmmMK', 'KSSSSSSSSSSK', 'KMmmmmmmmmMK', 'KMmmmmmmkoMK',
    'KMmmmmmmmmMK', 'KSSSSSSSSSSK', 'KMmmmmmmmmMK', 'KMmmmmmmmmMK', 'KSSSSSSSSSSK', 'KMMMMMMMMMMK'],
  loft_door__open: [
    'KMMMMMMMMMMK', 'KmMkkkkkkkkK', 'KmMkkkkkkkkK', 'KSMkkkkkkkkK', 'KmMkkkkkkkkK', 'KmMkKKKKKKkK',
    'KmMkkkkkkkkK', 'KSMkkkkkkkkK', 'KmMkkkkkkkkK', 'KmMkKKKKKKkK', 'KSMkkkkkkkkK', 'KMMMMMMMMMMK'],
  roster_lectern: [ // 小講台上的皮面詩班名冊
    '............', '..hhhhhhhh..', '.hyyyyhyyyyh', '.hyKKyhyKKyh', '.hyyyyhyyyyh', '.hhhhhhhhhhh',
    '..MMMMMMMM..', '....MmmM....', '....MmmM....', '..x.MmmM....', '..MMMMMMMM..', '.MMMMMMMMMM.'],
  matilda: [ // 詩班長瑪蒂達：白詩班袍、蕾絲高領、封蠟的嘴、白手套
    '...ssssss...', '..ssssssss..', '..spppppps..', '..spkppkps..', '..sppxxpps..', '..wwwwwwww..',
    '.xxdxxxxdxx.', 'xxxdxxxxdxxx', 'wxxdxxxxdxxw', '.xxdxxxxdxx.', '.xxxxxxxxxx.', 'xxxxxxxxxxxx'],
  hush_acolyte: [ // 閉口信徒：灰袍、黑線繡著閉口記號的口罩
    '...gggggg...', '..gGGGGGGg..', '..gGppppGg..', '..gpkppkpg..', '..gllKKllg..', '.gggllllggg.',
    'gggggggggggg', 'ggGggggggGgg', 'pgGggggggGgp', '.gGggggggGg.', '.gggggggggg.', '..kk....kk..'],
  choir_chanter: [ // 吟唱者：白詩班袍，嘴張著卻沒有聲音
    '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...', '...ppkkpp...', '..xxxwwxxx..',
    '.xxxxwwxxxx.', '.pxxxxxxxxp.', '..xxxxxxxx..', '..xlxxxxlx..', '..xxxxxxxx..', '...kk..kk...'],
  // ---- M5 第五章：舊城水道 ----
  ladder: [
    '..S......S..', '..SSSSSSSS..', '..S......S..', '..S......S..', '..SSSSSSSS..', '..S......S..',
    '..S......S..', '..SSSSSSSS..', '..S......S..', '..S......S..', '..SSSSSSSS..', '..S......S..'],
  tally_marks: [ // 磚牆上的刻痕：深的與指甲刮出的白線
    '............', '.k.k.k.k....', '.kkk.k.k....', '.k.kkk.k....', '.k.k.kkk....', '.k.k.k.kk...',
    '............', '.l.l.l.l.l..', '.l.l.l.l.l..', '.l.l.l.l.l..', '.l.l.l.l....', '............'],
  tool_rack: [
    'MMMMMMMMMMMM', '.s..q..S..s.', '.s.qq..S.ss.', 'sss.q..S..s.', '.s..q..S....', '.s..q.SSS...',
    '....q.S.S...', 'MMMMMMMMMMMM', '.m........m.', '.m........m.', '.m........m.', '.m........m.'],
  sluice_valve: [ // 閘門：少了把手，只剩方形的軸頭
    '............', '............', '.....rr.....', '....rKKr....', '.....KK.....', '.....KK.....',
    '....SKKS....', '...SSKKSS...', 'GGGGSSSSGGGG', 'GKKKKKKKKKKG', 'GKKKKKKKKKKG', 'GGGGGGGGGGGG'],
  sluice_valve__open: [ // 裝上把手、閘門打開，水流出來
    '....SSSS....', '...S.ss.S...', '..S..ss..S..', '..SssKKssS..', '..S..KK..S..', '...S.KK.S...',
    '....SKKS....', '...SSKKSS...', 'GGGGSSSSGGGG', 'GKKKKKKKKKKG', 'GuvuuvuuvuuG', 'uuvuuuvuuuvu'],
  shaft_ladder: [
    'kKKKKKKKKKKk', 'kkSkkkkkkSkk', 'kkSSSSSSSSkk', 'kkSkkkkkkSkk', 'kkSkkkkkkSkk', 'kkSSSSSSSSkk',
    'kkSkkkkkkSkk', 'kkSkkkkkkSkk', 'kkSSSSSSSSkk', 'kkSkkkkkkSkk', 'kkSkkkkkkSkk', 'kkSSSSSSSSkk'],
  rest_stone: [ // 回復點：石台，老賀伯的菸斗冒著煙
    '............', '......l.....', '.....l......', '......l.....', '.....o......', '....kOk.....',
    'llllllllllll', 'gggggggggggg', 'gGgggGggggGg', 'GGGGGGGGGGGG', '.GGGGGGGGGG.', '............'],
  boatman: [ // 船夫寇比：瘦、駝背、撐著長篙
    '....GGGG..m.', '...GGGGGG.m.', '...Gpppp..m.', '...pkppk..m.', '....pppp..m.', '..qqqqqq.pm.',
    '.qqqqqqqqqm.', '.qqqqqqq..m.', '..qqqqqq..m.', '..CCCCCC..m.', '..CC..CC..m.', '..kk..kk..m.'],
  sunken_bell: [ // 沉在淺水底、鐘口朝上的報時鐘（鐘舌不見了）
    '............', '.BBBBBBBBBB.', '.BkkkkkkkkB.', '.BBkkkkkkBB.', '..BeBBBBeB..', '..BBeBBeBB..',
    '...BBBBBB...', '...BeBBBB...', '....BBBB....', '.....BB.....', '.v...v...v..', 'v.v.....v.v.'],
  checkpoint_grille: [ // 哨口鐵柵
    'KKKKKKKKKKKK', 'KS.S.S.S.S.K', 'KS.S.S.S.S.K', 'KS.S.S.S.S.K', 'KSSSSSSSSSSK', 'KS.S.SoS.S.K',
    'KS.S.SOS.S.K', 'KSSSSSSSSSSK', 'KS.S.S.S.S.K', 'KS.S.S.S.S.K', 'KS.S.S.S.S.K', 'KKKKKKKKKKKK'],
  checkpoint_grille__open: [
    'KKKKKKKKKKKK', 'KSS........K', 'KSs........K', 'KSS........K', 'KSs........K', 'KSS........K',
    'KSs........K', 'KSS........K', 'KSs........K', 'KSS........K', 'KSs........K', 'KKKKKKKKKKKK'],
  ink_cache: [ // 推開的鬆磚後面，藏著一瓶影墨
    '............', '............', '..GGGGGGGG..', '..GkkkSkkG..', '..GkkjSjkG..', '..GkjjjjkG..',
    '..GkjajjkG..', '..GkjjjjkG..', '..GGGGGGGG..', '............', '.....GGGG...', '.....gggg...'],
  rest_lamp: [ // 回復點：昏黃的油燈
    '............', '.....kk.....', '....kSSk....', '....SooS....', '...SozzoS...', '...SozzoS...',
    '....SooS....', '...SSSSSS...', '....KKKK....', '..GGGGGGGG..', '..GggggggG..', '............'],
  wax_drips: [ // 一路滴向沉閘的白蠟
    '............', '.x..........', '..x.........', '..xw........', '....x.......', '.....x......',
    '.....xw.....', '.......x....', '........x...', '........xw..', '..........x.', '...........x'],
  sluice_gears: [ // 沉閘的機關：兩組齒輪與鐵鍊
    '.S.S.S......', 'SSSSSSS.q.q.', '.SsKsS.qqqqq', 'SSKKKSSqqKqq', '.SsKsS.qqqqq', 'SSSSSSS.q.q.',
    '.S.S.S...K..', '...K.....K..', '...K.....K..', '...K.....K..', '...K.....K..', 'KKKKKKKKKKKK'],
  oswald: [ // 修士歐斯華：深灰兜袍、鑄成閉著的嘴的鐵口罩、腰間拔掉鐘舌的小鈴
    '...KKKKKK...', '..KGGGGGGK..', '..KGppppGK..', '..KpkppkpK..', '..KSSSSSSK..', '..GSkkkkSG..',
    '.GGGSSSSGGG.', 'GGGGGGGGGGGG', 'GGByByBGGGGG', 'SGGGGGGGGGGS', '.GGGGGGGGGG.', '.KKK....KKK.'],
  sewer_gate: [ // 沉閘：鉚釘鐵板
    'KKKKKKKKKKKK', 'KSSSSSSSSSSK', 'KSlSSSSSSlSK', 'KSSSSSSSSSSK', 'KKKKKKKKKKKK', 'KSSSSSSSSSSK',
    'KSlSSKKSSlSK', 'KSSSSKKSSSSK', 'KKKKKKKKKKKK', 'KSSSSSSSSSSK', 'KSlSSSSSSlSK', 'KnnnnnnnnnnK'],
  hushed_one: [ // 閉口者：灰白皮膚、嘴唇黏住、伸手抓撲
    '....gggg....', '...gPPPPg...', '...PPPPPP...', '...PkPPkP...', '...PPggPP...', '..GGGPPGGG..',
    '.GGGGGGGGGG.', 'PGGGGGGGGGGP', 'P.GGGGGGGG.P', '..GGGGGGGG..', '..GG....GG..', '..PP....PP..'],
  fog_eel: [ // 霧鰻：在污水裡游的半透明長魚
    '............', '........UUU.', '.......UlUkU', '..UU...UUUUU', '.UllU..UlU..', 'UlUUlUUlUU..',
    'U...UlUUU...', '.....UU.....', '..l....l..l.', '.l..l.....l.', '............', '............'],
  // ---- M5 第六章：辦公室、鐘匠巷 ----
  inspector: [ // 監察官歐德莉：灰色立領長外套、銀框眼鏡、黑公文包、倒過來的白燈徽章
    '...hhhhhh...', '..hhhhhhhh..', '..hpppppph..', '..hskssksh..', '..hpppppph..', '..gggggggg..',
    '.ggggxggggg.', '.gggggggggg.', '.pggggggggpk', '..gggggggkkk', '..gggggggkkk', '...kk..kk...'],
  owen: [ // 搬運工歐文：平頂帽、工作背心
    '............', '...MMMMMM...', '..MMMMMMMM..', '...pkppkp...', '...pppppp...', '..bbbwwbbb..',
    '.bbbbwwbbbb.', '.pbbbbbbbbp.', '..bbbbbbbb..', '..CCCCCCCC..', '..CCC..CCC..', '..kkk..kkk..'],
  ashtray: [ // 堆得高高的紙灰，壓著一角沒燒完的紙
    '............', '............', '............', '............', '............', '.....g.l....',
    '...glgGgyo..', '..gGgllgGg..', '.SSSSSSSSSS.', 'SsggGgGgggsS', '.SSSSSSSSSS.', '............'],
  desk_drawer: [
    'mmmmmmmmmmmm', 'MMMMMMMMMMMM', 'MmmmmmmmmmmM', 'MmMMMMMMMMmM', 'MmMmmoommMmM', 'MmMmmmkmmMmM',
    'MmMMMMMMMMmM', 'MmmmmmmmmmmM', 'MMMMMMMMMMMM', 'M..........M', 'M..........M', 'M..........M'],
  desk_drawer__open: [ // 拉開的抽屜，裡面一封封好的信
    'mmmmmmmmmmmm', 'MMMMMMMMMMMM', 'MmmmmmmmmmmM', 'MkkkkkkkkkkM', 'mMMMMMMMMMMm', 'mMwwwrwMyyMm',
    'mMwwwwwMyyMm', 'mMMMMMMMMMMm', 'MMMMMMMMMMMM', 'M..........M', 'M..........M', 'M..........M'],
  clock_plinth: [ // 停了的大鐘：玻璃裂開，鐘座上兩道淺痕
    '...SSSSSS...', '..SyyyyyyS..', '.SyykyyfyyS.', '.SyykyfyyyS.', '.SyykkkyfyS.', '.SyyyyyfyyS.',
    '..SyyyyyyS..', '...SSSSSS...', '....GGGG....', '...GlgglG...', '..GGGGGGGG..', '.GGGGGGGGGG.'],
  hush_monk: [ // 啞詠者：灰兜袍、較簡陋的鐵口罩
    '...GGGGGG...', '..GGGGGGGG..', '..GGppppGG..', '..GpkppkpG..', '..GSSSSSSG..', '..GGSkkSGG..',
    '.GGGGGGGGGG.', 'GGGGGGGGGGGG', 'pGGGGGGGGGGp', '.GGGGGGGGGG.', '..GGG..GGG..', '..kkk..kkk..'],
  // ---- M5 第七章：港口、沉堤、舊燈塔 ----
  night_gate: [ // 碼頭夜閘
    's.s.s.s.s.s.', 'SSSSSSSSSSSS', 'S.S.S.S.S.S.', 'S.S.S.S.S.S.', 'S.S.SoS.S.S.', 'SSSSSSSSSSSS',
    'S.S.S.S.S.S.', 'S.S.S.S.S.S.', 'S.S.S.S.S.S.', 'S.S.S.S.S.S.', 'SSSSSSSSSSSS', 'K.K.K.K.K.K.'],
  night_gate__open: [
    's.s........s', 'SSS........S', 'SSS........S', 'SSS........S', 'SSS........S', 'SSS........S',
    'SSS........S', 'SSS........S', 'SSS........S', 'SSS........S', 'SSS........S', 'KKK........K'],
  iron_grille: [ // 燈塔的鐵柵：生鏽、掛著大鎖，欄杆的縫隙很窄
    'KKKKKKKKKKKK', 'KSqSSSqSSSqK', 'KS.S.S.S.S.K', 'KS.S.S.S.S.K', 'KS.S.S.S.S.K', 'KSSSSkkSSSSK',
    'KS.SokkoS.SK', 'KS.S.oo.S.SK', 'KS.S.S.S.S.K', 'KSqS.S.SqS.K', 'KS.S.S.S.S.K', 'KKKKKKKKKKKK'],
  iron_grille__open: [
    'KKKKKKKKKKKK', 'KSSq.......K', 'KSs........K', 'KSS........K', 'KSs........K', 'KSS........K',
    'KSs........K', 'KSS........K', 'KSs........K', 'KSq........K', 'KSs........K', 'KKKKKKKKKKKK'],
  deserter: [ // 逃走的詩班員：半件詩班袍、半件工作服，嘴角有黑線的舊勒痕
    '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...', '...kppppk...', '..xxxwwbbb..',
    '.xxxxwwbbbb.', '.pxxxxbbbbp.', '..xxxxbbbb..', '..xxxxCCCC..', '..xxx..CCC..', '...kk..kk...'],
  keeper_log: [ // 窗台上被海水泡皺的看守日誌
    'kkkkkkkkkkkk', 'kbbbbkkbbbbk', 'kbvbbkkbbbbk', 'kbbbbkkbbvbk', 'kkkkkkkkkkkk', 'mmmmmmmmmmmm',
    '.kkkkkkkkkk.', 'kyfyyykyyfyk', 'kyyfyykyfyyk', 'kkkkkkkkkkkk', 'MMMMMMMMMMMM', '.M........M.'],
  keeper_coat: [ // 掛在牆上的看守大衣，口袋縫得死緊
    '.....SS.....', '.....S......', '...CCCCCC...', '..CCCCCCCC..', '.CCCcCCcCCC.', '.CCCcCCcCCC.',
    '.CCCCCCCCCC.', '.CwkwCCwkwC.', '.CCCCCCCCCC.', '.CCCCCCCCCC.', '..CCC..CCC..', '............'],
  landing_bench: [ // 樓梯平台的長椅與小爐子
    '............', '............', '.........KK.', '........KKKK', '........KooK', '.mmmmmm.KOoK',
    '.MMMMMM.KKKK', '.M....M.K..K', '.M....M.K..K', '............', '............', '............'],
  badge_on_desk: [ // 擦得很亮的白燈徽章
    '............', '............', '.....xx.....', '....xzzx....', '....xzzx....', '.....xx.....',
    '....xxxx....', '...lxxxxl...', 'mmmmmmmmmmmm', 'MMMMMMMMMMMM', '.M........M.', '.M........M.'],
  tide_priest: [ // 潮汐祭司伊格納：濕透的黑袍、袍角藤壺、裝著黑水的提燈；唯一沒有封嘴的人
    '...KKKKKK...', '..KKKKKKKK..', '..KKppppKK..', '..KpkppkpK..', '..KpprrppK..', '.KKKKKKKKKK.',
    'KKnKKKKKKKS.', 'KKKKKKKnKSjS', 'pKKKnKKKKSjS', '.KKKKKKKKKS.', 'KgKKKgKKgKK.', 'gKgKgKKgKgK.'],
  tide_spawn: [ // 潮沫：白沫聚成人形又散開
    '....FFFF....', '...FFFFFF...', '...FnFFnF...', '...FFFFFF...', '....FFFF....', '..FFFFFFFF..',
    '.FF.FFFF.FF.', 'F.FFFFFFFF.F', '..FFlFFlFF..', '.F.FFFFFF.F.', '.l.F.FF.F.l.', '.n.l..n..l.n'],
  tide_omen: [ // 潮兆：從港底升起的灰白巨物，表面浮著許多閉著的嘴
    '...llllll...', '.llfllllfll.', '.lkklflkklf.', 'llfllllllfll', 'lflkkllflkkl', 'llllfllllfll',
    'fkklllkklflf', 'lllflllllfll', 'nlfllkklllfn', 'nnllflllflnn', 'NnnnllllnnnN', 'NNnnnnnnnnNN'],
  // ---- M8 ----
  sleeper: [ // 坐著睡著的乘客
    '............', '....hhhh....', '...hhhhhh...', '...pppppp...', '...phhhhp...', '...pwwwwp...',
    '..bbbbbbbb..', '.bbbbbbbbbb.', '.pbbbbbbbbp.', '.MMMMMMMMMM.', '.M........M.', '.M........M.'],
  mira: [ // 綁辮子、大了一號的灰毛衣、捏著手帕的小女孩
    '............', '....hhhh....', '...hhhhhh...', '..hhpppphh..', '...pkppkp...', '....pppp....',
    '...gggggg...', '..gggggggg..', '..pgggggxp..', '...gggggg...', '....k..k....', '....k..k....'],
  stationmaster: [ // 戴大盤帽、留小鬍子的站長
    '....CCCC....', '..CCCCCCCC..', '...hpppph...', '...pkppkp...', '...phhhhp...', '..CCCBBCCC..',
    '.CCCCBBCCCC.', '.pCCCCCCCCp.', '..CCCCCCCC..', '..CCCCCCCC..', '...CC..CC...', '...kk..kk...'],
  bart: [ // 亂髮、灰工作衫、吊帶
    '...mmmmmm...', '..mmmmmmmm..', '..mmppppmm..', '...pkppkp...', '...pppppp...', '..gqggggqg..',
    '.ggqggggqgg.', '.pgqggggqgp.', '..gqggggqg..', '..CCCCCCCC..', '...CC..CC...', '...kk..kk...'],
  recruiter: [ // 灰工作服、手上一疊傳單
    '...GGGGGG...', '..GGGGGGGG..', '...hpppph...', '...pkppkp...', '...pppppp...', '..GGGwwGGG..',
    '.GGGGwwGGGG.', '.pGGGGGGGxx.', '..GGGGGGGxx.', '..GGGGGGGG..', '...GG..GG...', '...kk..kk...'],
  worker: [ // 鴨舌帽、藍工作衫
    '...gggggg...', '..gggggggg..', '...hpppph...', '...pkppkp...', '...pppppp...', '..bbbwwbbb..',
    '.bbbbbbbbbb.', '.pbbbbbbbbp.', '..bbbbbbbb..', '..CCCCCCCC..', '...CC..CC...', '...kk..kk...'],
  nara: [ // 工作帽上推著護目鏡、吊帶工作褲、扳手
    '...qqqqqq...', '..qiiqqiiq..', '..kkppppkk..', '...pkppkp...', '...pppppp...', '..uwwwwwwu..',
    '.puuuuuuuup.', '.puuuuuuuuS.', '..uuuuuuuuS.', '..uuuuuuuu..', '...uu..uu...', '...kk..kk...'],
  duran: [ // 眼鏡、背心、白襯衫
    '....ssss....', '...ssssss...', '...spppps...', '...ckppkc...', '...pppppp...', '..mmmwwmmm..',
    '.mmmmwwmmmm.', '.pmmmwwmmmp.', '..mmmmmmmm..', '..MMMMMMMM..', '...MM..MM...', '...kk..kk...'],
  clerk: [ // 藍制服的站務員
    '...uuuuuu...', '..uuuuuuuu..', '...hpppph...', '...pkppkp...', '...pppppp...', '..uuuwwuuu..',
    '.uuuuwwuuuu.', '.puuuuuuuup.', '..uuuuuuuu..', '..CCCCCCCC..', '...CC..CC...', '...kk..kk...'],
  viola: [ // 黑長髮、灰工作服，肩上披著白色的長披肩
    '...kkkkkk...', '..kkkkkkkk..', '..kkppppkk..', '..kpkppkpk..', '..kppppppk..', '..xxxxxxxx..',
    '.xxxggggxxx.', '.pxxggggxxp.', '..xgggggx...', '..gggggggg..', '..GGGGGGGG..', '...kk..kk...'],
  aide: [ // 油頭、灰背心
    '....kkkk....', '...kkkkkk...', '...kpppkk...', '...pkppkp...', '...pppppp...', '..GGGwwGGG..',
    '.GGGGwwGGGG.', '.pGGGwwGGGp.', '..GGGGGGGG..', '..KKKKKKKK..', '...KK..KK...', '...kk..kk...'],
  letter_box: [ // 寫著粉筆字的小鐵盒
    '............', '............', '............', '............', '.GGGGGGGGGG.', '.GllllllllG.',
    '.GGGGGGGGGG.', '.GgwwwwwwgG.', '.GgwwwwwwgG.', '.GggggggggG.', '.GGGGGGGGGG.', '............'],
  lina_letter: [ // 字跡歪扭的信
    '............', '............', '............', '............', '..wwwwwwww..', '..wkwkkwkw..',
    '..wwwwwwww..', '..wkkwkkww..', '..wwwwwwww..', '..wkwkkkww..', '..wwwwwwww..', '............'],
  ticket: [ // 踩過的車票
    '............', '............', '............', '............', '............', '...yyyyyy...',
    '...ykkyyy...', '...yyyyky...', '...yykkyy...', '...yyyyyy...', '............', '............'],
  carriage_door: [ // 車廂門
    '.GGGGGGGGGG.', '.GggggggggG.', '.GgvvvvvvgG.', '.GgvvvvvvgG.', '.GgvvvvvvgG.', '.GggggggggG.',
    '.GgggggggoG.', '.GggggggggG.', '.GggggggggG.', '.GggggggggG.', '.GggggggggG.', '.GGGGGGGGGG.'],
  tea_cup: [ // 紙杯
    '............', '............', '............', '............', '............', '............',
    '...wwwwww...', '...wmmmmw...', '...wwwwwww..', '...wwwwwww..', '....wwww....', '............'],
  tea_urn: [ // 鐵皮茶桶
    '....GGGG....', '...GggggG...', '..GggggggG..', '..GgggggggG.', '..GggggggG..', '..GggggggG..',
    '..GggggggG..', '..GggggggGSS', '..GggggggG.S', '..GggggggG..', '..GGGGGGGG..', '...G....G...'],
  flyer: [ // 立著的傳單看板
    '............', '..xxxxxxxx..', '..xkkkkkkx..', '..xxxxxxxx..', '..xkkxkkxx..', '..xxxxxxxx..',
    '..xkxkkkxx..', '..xxxxxxxx..', '..xxxxxxxx..', '.....mm.....', '.....mm.....', '....mmmm....'],
  work_glove: [ // 工作手套
    '............', '............', '............', '....q.q.q...', '....q.q.q...', '...qqqqqqq..',
    '...qqqqqqq..', '..qqqqqqqq..', '...qqqqqq...', '...qqqqqq...', '...xxxxxx...', '............'],
  roster_board: [ // 值班表黑板
    '............', '.mmmmmmmmmm.', '.mKKKKKKKKm.', '.mKwwKwKwKm.', '.mKKKKKKKKm.', '.mKwKwwKKKm.',
    '.mKKKKKKKKm.', '.mKwwKwKwKm.', '.mmmmmmmmmm.', '..m......m..', '..m......m..', '.mm......mm.'],
  quench_tank: [ // 淬火槽
    '............', '............', '.GGGGGGGGGG.', '.GkkkkkkkkG.', '.GkKkkkKkkG.', '.GkkkkkkkkG.',
    '.GGGGGGGGGG.', '.GggggggggG.', '.GggggggggG.', '.GggggggggG.', '.GGGGGGGGGG.', '............'],
  timesheet: [ // 出勤表
    '............', '.wwwwwwwwww.', '.wkwkwkwkww.', '.wwwwwwwwww.', '.wkwkwkwkww.', '.wwwwwwwwww.',
    '.wkwkwkwkww.', '.wwwwwwwwww.', '.wkwkwkwkww.', '.wwwwwwwwww.', '............', '............'],
  toolbox: [ // 紅色工具箱
    '............', '............', '............', '....rrrr....', '....r..r....', '.rrrrrrrrrr.',
    '.rddddddddr.', '.rrrrBrrrrr.', '.rddddddddr.', '.rddddddddr.', '.rrrrrrrrrr.', '............'],
  broken_urn: [ // 摔破的茶桶
    '............', '............', '............', '............', '............', '.....GG.....',
    '..GgG..Gg...', '.GggG..GgG..', '.GggGGGgggG.', '.GggggggggG.', '..GGGGGGGG..', '............'],
  roster_book: [ // 名冊
    '............', '............', '............', '............', '..MMMMMMMM..', '..MwwwwwwM..',
    '..MwkwkkwM..', '..MwwwwwwM..', '..MwkkwkwM..', '..MMMMMMMM..', '............', '............'],
  tea_crate: [ // 茶葉箱
    '............', '............', '.qqqqqqqqqq.', '.qmmmmmmmmq.', '.qmxxxxxmmq.', '.qmxkkkxmmq.',
    '.qmxxxxxmmq.', '.qmmmmmmmmq.', '.qmmmmrrmmq.', '.qmmmmrrmmq.', '.qqqqqqqqqq.', '............'],
  shift_card: [ // 入場牌
    '............', '............', '............', '............', '...wwwwww...', '...wkkkkw...',
    '...wwwwww...', '...wkkwkw...', '...wwwwww...', '............', '............', '............'],
  soot_wisp: [ // 煤灰團：黑煙、兩點火光
    '............', '....KKKK....', '...KkkkkK...', '..KkkkkkkK..', '.KkkokkokkK.', '.KkkkkkkkkK.',
    '.KkkkkkkkkK.', '..KkkkkkkK..', '.K.KkkkkK.K.', 'K...KkkK...K', '.....KK.....', '............'],
  shift_acolyte: [ // 灰工作服、抿著嘴
    '...GGGGGG...', '..GGGGGGGG..', '...hpppph...', '...pkppkp...', '...pkkkkp...', '..GGGwwGGG..',
    '.GGGGGGGGGG.', '.pGGGGGGGGp.', '..GGGGGGGG..', '..CCCCCCCC..', '...CC..CC...', '...kk..kk...'],
  winding_key: [ // 黃銅發條鑰匙
    '............', '............', '............', '............', '.....BB.....', '....B..B....',
    '.....BB.....', '......B.....', '......B.....', '......BB....', '......B.....', '............'],
  signalman: [ // 信號員制服、鴨舌帽
    '...CCCCCC...', '..CCCCCCCC..', '...hpppph...', '...pkppkp...', '...pppppp...', '..CCCwwCCC..',
    '.CCCCwwCCCC.', '.pCCCCCCCCp.', '..CCCCCCCC..', '..CCCCCCCC..', '...CC..CC...', '...kk..kk...'],
  silas: [ // 瘦長、帽子壓得很低、手上纏著黑線
    '...CCCCCC...', '..CCCCCCCC..', '...CCCCCC...', '...pkppkp...', '...pppppp...', '...KKwwKK...',
    '..KKKwwKKK..', '.kKKKKKKKKk.', '.kKKKKKKKKk.', '...KKKKKK...', '...KK..KK...', '...kk..kk...'],
  parker: [ // 坐著睡著、花白大鬍子的老信號員
    '............', '...CCCCCC...', '..CCCCCCCC..', '...pppppp...', '...phhhhp...', '...llllll...',
    '..CllllllC..', '.CCCllllCCC.', '.pCCCCCCCCp.', '.MMMMMMMMMM.', '.M........M.', '.M........M.'],
  signal_log: [ // 攤開的調度日誌
    '............', '............', '............', '............', '.wwwwwwwwww.', '.wkwkkMkwkw.',
    '.wwwwwMwwww.', '.wkkwwMwkkw.', '.wwwwwMwwww.', '.MMMMMMMMMM.', '............', '............'],
  glass_shard: [ // 紅色的碎玻璃
    '............', '............', '............', '............', '............', '.....r......',
    '....rrd.....', '....rdrr....', '...rrrdr....', '....rrr.....', '............', '............'],
  phone: [ // 掛壁電話
    '....GGGG....', '...GkkkkG...', '...GkGGkG...', '...GGGGGG...', '...GggggG...', '...GgkkgG...',
    '...GggggG...', '...GGGGGG...', '.....k......', '....kkk.....', '............', '............'],
  tower_door: [ // 包鐵的鐵門、紅色小燈
    '.GGGGGGGGGG.', '.GggggggggG.', '.GgGGGGGGgG.', '.GgGkkkkGgG.', '.GgGkkkkGgG.', '.GgGGGGGGgG.',
    '.GggggggrrG.', '.GggggggrrG.', '.GgGGGGGGgG.', '.GgGkkkkGgG.', '.GggggggggG.', '.GGGGGGGGGG.'],
  evelyn: [ // 髮髻插著藥匙、圍裙口袋塞滿紙包
    '...mmmmmm...', '..mmmmmmmmy.', '..mmppppmm..', '...pkppkp...', '...pppppp...', '..eeewweee..',
    '.eewwwwwwee.', '.pewxwwxwep.', '..ewwwwwwe..', '..eeeeeeee..', '...ee..ee...', '...kk..kk...'],
  courier: [ // 戴著太大的藥材行帽子
    '..eeeeeeee..', '.eeeeeeeeee.', '...hpppph...', '...pkppkp...', '...pppppp...', '..qqqwwqqq..',
    '.qqqqwwqqqq.', '.pqqqqqqqqp.', '..qqqqqqqq..', '..CCCCCCCC..', '...CC..CC...', '...kk..kk...'],
  cart: [ // 堆著茶葉箱的小推車
    '............', '............', '..qqqqqqq...', '..qmmmmmq...', '..qmxxxmq...', '..qqqqqqq...',
    '..qmmmmmq...', '..qqqqqqq...', '.MMMMMMMMMM.', '.M........M.', '..kk....kk..', '..kk....kk..'],
  ledger: [ // 厚厚的進貨帳本
    '............', '............', '............', '...MMMMMM...', '...MyyyyM...', '...MyMMyM...',
    '...MyyyyM...', '...MyyyyM...', '...MMMMMM...', '...wwwwww...', '............', '............'],
  neighbor: [ // 圍裙、拿著小掃把的鄰居
    '....ssss....', '...ssssss...', '...spppps...', '...pkppkp...', '...pppppp...', '..bbbwwbbb..',
    '.bbbwwwwbbbm', '.pbbwwwwbbpm', '..bbwwwwbbm.', '..bbbbbbbb..', '...bb..bb...', '...kk..kk...'],
  washed_door: [ // 刷洗過一塊的木門
    '.MMMMMMMMMM.', '.MmmmmmmmmM.', '.MmyyyymmmM.', '.MmyyyyymmM.', '.MmmyyyymmM.', '.MmmmmmmmmM.',
    '.MmmmmmmBmM.', '.MmmmmmmmmM.', '.MmmmmmmmmM.', '.MmmmmmmmmM.', '.MmmmmmmmmM.', '.MMMMMMMMMM.'],
  stitcher: [ // 矮胖、皮圍裙、腰上一排彎針
    '............', '....hhhh....', '...hpppph...', '...pkppkp...', '...pkkkkp...', '.mmmmmmmmmm.',
    'mmmmmmmmmmmm', 'pmmmmmmmmmmp', 'mmSsSsSsSsmm', '.mmmmmmmmmm.', '..MM....MM..', '..kk....kk..'],
  phone__open: [ // 話筒拿起來、垂在線上的掛壁電話
    '....GGGG....', '...GkkkkG...', '...GkGGkG...', '...GGGGGG...', '...GggggG...', '...GgkkgG...',
    '...GggggG...', '...GGGGGG...', '..k.........', '..k.........', '.kkk........', '............'],
  potion_cabinet__open: [ // 門板打開、裡面放著帳本的櫃子
    '.mmmmmmmmmm.', 'mMmmmmmmmmMm', 'mM.yyyyyy.Mm', 'mM.yMMMy..Mm', 'mM.yyyyyy.Mm', 'mM........Mm',
    'mM.qqqqqq.Mm', 'mM........Mm', 'mM........Mm', 'mmmmmmmmmmmm', '.m........m.', '.m........m.'],
  guest_six: [ // 戴鴨舌帽、臉蒙著霧的夢客：棕色外套、紅色領巾
    '............', '...mmmmmm...', '..mmmmmmmm..', '..ffffffff..', '..ffllllff..', '..ffffffff..',
    '..MMMrrMMM..', '.MMMMMMMMMM.', '.fMMMMMMMMf.', '..MMMMMMMM..', '...qq..qq...', '...kk..kk...'],
  iron_mule: [ // 黑色的小調車機車、煙囪噴黑霧、鍋爐纏著黑線
    '..KK........', '.KkkK.......', '..kk..KKKK..', '..kk.KkkkkK.', 'KKKKKKkKkKkK', 'KkkkkkkkkkkK',
    'KkKkKkKkKkkK', 'KkkkkkkkkkkK', 'KKKKKKKKKKKK', '.GG.GG.GG.G.', '.GG.GG.GG.G.', '............'],
  switch_lever: [ // 轉轍器的拉桿
    '............', '.......r....', '......r.....', '.....G......', '....G.......', '...G........',
    '..GGGG......', '.GggggG.....', '.GGGGGG.....', '...GG.......', '..GGGG......', '............'],
  chalk_marks: [ // 枕木上的粉筆小圈
    '............', '............', '............', '............', '.mmmmmmmmmm.', '.mxxmmmmmmm.',
    '.mxmxmmxxmm.', '.mxxmmmxmxm.', '.mmmmmmxxmm.', '.mmmmmmmmmm.', '............', '............'],
  dovecote: [ // 木頭鴿舍、睡著的鴿子
    '.....mm.....', '....mmmm....', '...mmmmmm...', '..mmmmmmmm..', '..MkkMMkkM..', '..MllMMllM..',
    '..MMMMMMMM..', '..MkkMMkkM..', '..MllMMllM..', '..MMMMMMMM..', '....m..m....', '....m..m....'],
  rail_sign: [ // 鐵路路牌
    '............', '.wwwwwwwwww.', '.wbbbbbbbbw.', '.wbwwbbwwbw.', '.wbbbbbbbbw.', '.wwwwwwwwww.',
    '.....GG.....', '.....GG.....', '.....GG.....', '.....GG.....', '....GGGG....', '............'],
  handcar: [ // 手搖車
    '............', '............', '.....GG.....', '....G..G....', '...GGGGGG...', '.....GG.....',
    '.mmmmmmmmmm.', '.mMMMMMMMMm.', '.mmmmmmmmmm.', '.kk......kk.', '.kk......kk.', '............'],
  horn: [ // 禿頭紅臉、背心別著徽章的調度長
    '............', '....pppp....', '...pppppp...', '...pkppkp...', '...rrrrrr...', '..mmmwwmmm..',
    '.mmmBwwmmmm.', '.pmmmwwmmmp.', '..mmmmmmmm..', '..CCCCCCCC..', '...CC..CC...', '...kk..kk...'],
  brass_tally: [ // 刻滿刻痕的黃銅小棒
    '............', '............', '............', '............', '............', '..BBBBBBBB..',
    '..BkBkBkBB..', '..BBBBBBBB..', '............', '............', '............', '............'],
  bellringer: [ // 裹著毯子睡著的老敲鐘人
    '............', '....llll....', '...llllll...', '...pppppp...', '...phhhhp...', '..qqqqqqqq..',
    '.qqqqqqqqqq.', '.qqqqqqqqqq.', '.qqqqqqqqqq.', '..qqqqqqqq..', '............', '............'],
  bell_breaker: [ // 高大的光頭、鐵口罩、扛著大鎚
    'GG..pppp....', 'GG.pppppp...', '.G.pkppkp...', '.G.GGGGGG...', '.G.GGGGGG...', '.GKKKKKKKK..',
    'KGKKKKKKKKK.', 'pGKKKKKKKKp.', '.GKKKKKKKK..', '..KKKKKKKK..', '...KK..KK...', '...kk..kk...'],
  theo: [ // 深藍長大衣、疲憊的臉
    '...CCCCCC...', '..CCCCCCCC..', '..CCppppCC..', '..CpkppkpC..', '..CphhhhpC..', '..CCCwwCCC..',
    '.CCCCwwCCCC.', '.pCCCCCCCCp.', '..CCCCCCCC..', '..CCCCCCCC..', '..CCCCCCCC..', '...kk..kk...'],
  freight_guard: [ // 拿著撬棍的打手
    '....kkkk....', '...kkkkkk...', '...hpppph...', '...pkppkp...', '...pppppp...', '..qqqwwqqq.S',
    '.qqqqqqqqqS.', '.pqqqqqqqSp.', '..qqqqqqSq..', '..CCCCCCCC..', '...CC..CC...', '...kk..kk...'],
  lamp_warden: [ // 灰色立領制服、倒過來的白燈徽章
    '...gggggg...', '..gggggggg..', '...hpppph...', '...pkppkp...', '...pppppp...', '..gggxxggg..',
    '.ggggxxgggg.', '.pggggggggp.', '..gggggggg..', '..GGGGGGGG..', '...GG..GG...', '...kk..kk...'],
  kaspar: [ // 瘦削、深色頭髮的年輕人，靠著牆
    '............', '....kkkk....', '...kkkkkk...', '...kppppk...', '...pkppkp...', '...pppppp...',
    '..uuwwwwuu..', '.puuuuuuuup.', '..uuuuuuuu..', '.MMMMMMMMMM.', '.M........M.', '.M........M.'],
  ben: [ // 圍裙太長的學徒
    '............', '....mmmm....', '...mmmmmm...', '...pppppp...', '...pkppkp...', '...pppppp...',
    '..wwwwwwww..', '.pwwwwwwwwp.', '..wwwwwwww..', '..wwwwwwww..', '..wwwwwwww..', '...kk..kk...'],
  heating_pipe: [ // 冒著蒸氣的暖氣管
    '....l..l....', '...l..l.....', '....l..l....', '............', 'GGGGGGGGGGGG', 'GggggggggggG',
    'GGGGGGGGGGGG', '.....GG.....', '.....GG.....', '.....GG.....', '....GGGG....', '............'],
  conductor: [ // 穿列車長制服、帽子歪掉的人
    '....CCCC....', '..CCCCCCCC..', '...hpppph...', '...pkppkp...', '...pppppp...', '..CCCBBCCC..',
    '.CCCCBBCCCC.', '.pCCCCCCCCp.', '..CCCCCCCC..', '..CCCCCCCC..', '...CC..CC...', '...kk..kk...'],
  stoker: [ // 滿臉煤灰、被繩子綁著的司爐
    '............', '....kkkk....', '...kkkkkk...', '...KKKKKK...', '...KkKKkK...', '...KKKKKK...',
    '..qqqqqqqq..', '.qyyyyyyyyq.', '.qqqqqqqqqq.', '..qyyyyyyq..', '..qqqqqqqq..', '...kk..kk...'],
  diff_engine: [ // 一整面牆的差分機齒輪
    'GGGGGGGGGGGG', 'GBBGGBBGGBBG', 'GBkBGBkBGBkG', 'GBBGGBBGGBBG', 'GGGGGGGGGGGG', 'GGBBGGGBBGGG',
    'GBkkBGBkkBGG', 'GGBBGGGBBGGG', 'GGGGGGGGGGGG', 'GoGGoGGoGGoG', 'GGGGGGGGGGGG', '............'],
  egmont: [ // 瘦高、列車長外套、脖子上掛一排銅哨
    '...KKKKKK...', '..KKKKKKKK..', '...hpppph...', '...pkppkp...', '...pppppp...', '..KBKBKBKK..',
    '.KKKKKKKKKK.', '.pKKKKKKKKp.', '..KKKKKKKK..', '..KKKKKKKK..', '...KK..KK...', '...kk..kk...'],
  unknown: [
    '............', '.kkkkkkkkkk.', '.kmmmmmmmmk.', '.kmmyyyymmk.', '.kmmmmmymmk.', '.kmmmmymmmk.',
    '.kmmmymmmmk.', '.kmmmmmmmmk.', '.kmmmymmmmk.', '.kmmmmmmmmk.', '.kkkkkkkkkk.', '............'],
  // ---- 第三部 ----
  // ---- 序章（p3_prologue） ----
  old_patient: [ // 老病人：長白髮、洗得發白的舊外套、病人服
    '...wwwwww...', '..wwwwwwww..', '..wwppppww..', '..wpkppkpw..', '..wppppppw..', '.wwvvvvvvww.',
    '.wyyyvvyyyw.', '.pyyyyvyyyp.', '.pyyyvvyyyp.', '..yyvvvvyy..', '..vvvvvvvv..', '...kk..kk...'],
  nurse: [ // 護士：白色頭巾、灰色長裙、白圍裙
    '....wwww....', '...wwwwww...', '...hpppph...', '...pkppkp...', '...pppppp...', '..SSSwwSSS..',
    '.SSSwwwwSSS.', '.pSSwwwwSSp.', '..SSwwwwSS..', '..SSSSSSSS..', '..SSSSSSSS..', '...kk..kk...'],
  sanatorium_head: [ // 院長：白頭巾、灰色修女服、腰間一大串鑰匙、很深的黑眼圈
    '...wwwwww...', '..wwwwwwww..', '..wwppppww..', '..wpkppkpw..', '..wpKppKpw..', '..wwppppww..',
    '.GGGGwwGGGG.', '.pGGGGGGGGp.', '..GGGBBGGG..', '..GGGBBBGG..', '..GGGGGGGG..', '...kk..kk...'],
  patient: [ // 病人：淺色病人服
    '............', '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...', '...pppppp...',
    '..vvvvvvvv..', '.vvvvvvvvvv.', '.pvvvvvvvvp.', '..vvvvvvvv..', '..vvvvvvvv..', '...pp..pp...'],
  ferryman: [ // 擺渡的老人：斗笠、蓑衣、駝背
    '....yyyy....', '..yyyyyyyy..', '.yyqqqqqqyy.', '...pkppk....', '...pppppp...', '..qmqmqmqm..',
    '.qmqmqmqmqm.', '.pqmqmqmqmp.', '..qmqmqmqm..', '..mqmqmqmq..', '...CC..CC...', '...kk..kk...'],
  marsh_wisp: [ // 鹽沼霧魂：濕霧聚成的人形、掛著海草
    '....iiii....', '...iUUUUi...', '...iUkUkU...', '...iUUUUi...', '....iUUi....', '..eiUUUUie..',
    '.iUeUUUUeUi.', 'iU.UUeUUU.Ui', 'i..UUUeUU..i', '...eUUUUe...', '..iU.ee.Ui..', '.i..i..i..i.'],
  clock_drawing: [ // 牆上用炭筆畫的十三格鐘面（第十三格塗黑）
    '............', '....kkkk....', '..kk.k..kk..', '.k..k.k...k.', '.kk......kk.', 'k.....k....k',
    'kk...kk...kk', 'k..........k', '.kk..k...kk.', '.k...k.kkkk.', '..kk.k.kkk..', '....kkkk....'],
  // ---- 第一章（p3_chapter1） ----
  carver: [ // 年輕的神職人員：灰白的短法衣、袖口沾著石粉、抱著一個裝底稿的木箱
    '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...', '...pppppp...', '..llllllll..',
    '.llllllllll.', '.plmmmmmmlp.', '..lmMMMMml..', '..lmmmmmml..', '...SS..SS...', '...kk..kk...'],
  robed_elder: [ // 白袍的老人：白髮梳得很整齊、白鬍子、白色長袍、金線的領口、黑木手杖
    '....wwww....', '...wwwwww...', '...wppppw...', '...pkppkp...', '...pwwwwp...', '..wwBwwBww..',
    '.wwwwBBwwwwk', '.wwwwwwwwwpk', '.pwwwwwwww.k', '..wwwwwwww.k', '..wwwwwwww.k', '...kk..kk..k'],
  rumpled_man: [ // 燈下的男人：體面卻皺掉的西裝、手一直摸著胸口
    '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...', '...pppppp...', '..ccwwwwcc..',
    '.cccwppwccc.', '.cCccppcCcc.', '.pcccccCccp.', '..cCcccccc..', '..CCCCCCCC..', '...kk..kk...'],
  paper_wisp: [ // 紙屑魂：一團紙屑，一張一張寫著被劃掉的名字
    '.....x......', '...xxwx.x...', '..xkkkxxw...', '.wxxxxkxx.x.', '.xkkxkkkxw..', '..xxwxxxkx..',
    '.x.xkkkxx.w.', '..wxxxxkkx..', '...xkkxxw.x.', '..x.xxwx....', '....w..x.w..', '.x.....w....'],
  switch_box: [ // 路燈的開關箱：鐵皮箱、一排一排的開關
    '............', '..GGGGGGGG..', '..GggggggG..', '..GgkgkgkG..', '..GgKgKgKG..', '..GggggggG..',
    '..GgkgkgkG..', '..GgKgKgKG..', '..GggggggG..', '..GGGGGGGG..', '.....kk.....', '.....kk.....'],
  street_child: [ // 坐在台階上不肯睡的孩子
    '............', '............', '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...',
    '....pppp....', '...mmmmmm...', '..mmmmmmmm..', '..pmmmmmmp..', '...CCCCCC...', '...kk..kk...'],
  grey_worker: [ // 接人的人：灰色工作服、工作帽
    '...GGGGGG...', '..GGGGGGGG..', '...hpppph...', '...pkppkp...', '...pppppp...', '..gggggggg..',
    '.gggggggggg.', '.pgggKKgggp.', '..gggggggg..', '..GGGGGGGG..', '...GG..GG...', '...kk..kk...'],
  loose_drafts: [ // 撒在地上的名冊底稿
    '............', '............', '............', '.xxxx.......', '.xkkx..xxxx.', '.xxxx..xkkx.',
    '.xkkx..xxxx.', '.xxxx..xkkx.', '....xxxx....', '....xkkx....', '....xxxx....', '............'],
  // ---- 第二章（p3_chapter2） ----
  scrivener: [ // 代書：戴圓眼鏡的中年男人、背心口袋插著好幾支筆
    '....hhhh....', '...hhhhhh...', '...hpppph...', '..kwkppkwk..', '...pppppp...', '..MMwwwwMM..',
    '.MMrouwwMMM.', '.pMMMwwMMMp.', '..MMMwwMMM..', '..CCCCCCCC..', '..CCC..CCC..', '...kk..kk...'],
  ledger_clerk: [ // 黑袖套、手指沾滿墨、捧著一本帳本的人
    '....KKKK....', '...KKKKKK...', '...KppppK...', '...pkppkp...', '...pppppp...', '..kwSSSSwk..',
    '.kkSSSSSSkk.', '.kkSSSSmmmk.', '.jjSSSSmMmj.', '..SSSSSSSS..', '..KKK..KKK..', '...kk..kk...'],
  ink_acolyte: [ // 黑袖套、黑圍裙、手上沾著墨
    '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...', '...pppppp...', '..ggkkkkgg..',
    '.kkgkkkkgkk.', '.kkgkkkkgkk.', '.jj.kkkk.jj.', '..ggkkkkgg..', '..GGG..GGG..', '...kk..kk...'],
  queue_person: [ // 排隊的人：樸素的衣服、手上捏著一張小紙片
    '............', '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...', '...pppppp...',
    '..bbbbbbbb..', '.bbbbbbbbbb.', '.pbbbbbbbbx.', '..bbbbbbbb..', '..SSSSSSSS..', '...kk..kk...'],
  young_mother: [ // 年輕媽媽：頭巾、背上揹著睡著的嬰兒
    '....yyyy....', '...yyyyyy...', '...yppppy.hh', '...pkppkp.pp', '...pppppp.ww', '..RRRRRRRwww',
    '.RRRRRRRRww.', '.pRRRRRRRR..', '..RRRRRRRR..', '..RRRRRRRR..', '..RRRRRRRR..', '...kk..kk...'],
  ink_worker: [ // 工人：工作帽、吊帶褲、手掌黑得發亮
    '...GGGGGG...', '..GGGGGGGG..', '...hpppph...', '...pkppkp...', '...pppppp...', '..qqqqqqqq..',
    '.qquuuuuuqq.', '.jjuuuuuujj.', '..uuuuuuuu..', '..uuuuuuuu..', '..uuu..uuu..', '...kk..kk...'],
  old_man: [ // 老人：稀疏的灰髮、舊外套、手上捏著一張紙
    '............', '....llll....', '...lppppl...', '...pkppkp...', '...pppppp...', '..mmmmmmmm..',
    '.mmmmmmmmmm.', '.pmmmmmmmxp.', '..mmmmmmmm..', '..mmmmmmmm..', '..MMMMMMMM..', '...kk..kk...'],
  dorm_keeper: [ // 宿舍管事：盤起來的頭髮、深色長裙、白圍裙
    '.....hh.....', '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...', '...pppppp...',
    '..MMwwwwMM..', '.MMMwwwwMMM.', '.pMMwwwwMMp.', '..MMwwwwMM..', '..MMMMMMMM..', '...kk..kk...'],
  ink_vat: [ // 墨缸：木桶箍著鐵圈，裝滿黑色的墨，墨面上有字的影子
    '............', '..mmmmmmmm..', '.mjjjjjjjjm.', '.mjjKjjjKjm.', '.MmmmmmmmmM.', '.GGGGGGGGGG.',
    '.MmmmmmmmmM.', '.MmmmmmmmmM.', '.GGGGGGGGGG.', '.MmmmmmmmmM.', '..MMMMMMMM..', '............'],
  // ---- 第三章（p3_chapter3） ----
  ink_deacon: [ // 墨衣執事：黑色法衣、袖口全是墨（一直黑到手肘）、手邊提著一桶墨
    '....kkkk....', '...kkkkkk...', '...kppppk...', '...pkppkp...', '...pppppp...', '..KKKwwKKK..',
    '.KKKKwwKKKK.', '.jjKKKKKKjj.', '.jjKKKKKKjjG', '..KKKKKKKKGj', '..KKKKKKKKGG', '..KKKKKKKK..'],
  vagrant: [ // 流浪漢：亂髮、鬍渣、打了補丁的舊外套
    '....hhhh....', '..hhhhhhh...', '..hhppppp...', '...pkppkp...', '...phhhhp...', '..qmqmmqmq..',
    '.qmmmqmmmqm.', '.pmqmmmqmmp.', '..mmqmmmqm..', '..CCCCCCCC..', '..CC....CC..', '...kk..kk...'],
  post_warden: [ // 岔路口的燈律院執行官：灰色立領制服、倒過來的白燈徽章，腳邊放著一盞提燈
    '...gggggg...', '..gggggggg..', '...hpppph...', '...pkppkp...', '...pppppp...', '..gggxxggg..',
    '.ggggxxggggk', '.pggggggggpk', '..gggggggSSS', '..GGGGGGGSzS', '...GG..GGSSS', '...kk..kk...'],
  theo_bound: [ // 深藍長大衣、疲憊的臉，雙手扣著一副鐵鐐銬（同 theo，手併在身前）
    '...CCCCCC...', '..CCCCCCCC..', '..CCppppCC..', '..CpkppkpC..', '..CphhhhpC..', '..CCCwwCCC..',
    '.CCCCwwCCCC.', '.CCCSppSCCC.', '..CCCsSCCC..', '..CCCSsCCC..', '..CCCCCCCC..', '...kk..kk...'],
  blurry_mirror: [ // 牆上一面比別的模糊、像蒙著一層霧的鏡子
    '.MMMMMMMMMM.', '.MllvlllvlM.', '.MlvllfllvM.', '.MlllvllllM.', '.MflllllfvM.', '.MlllfllllM.',
    '.MlvllllvlM.', '.MllflvlllM.', '.MlllllflvM.', '.MvlllllllM.', '.MMMMMMMMMM.', '............'],
  wick_lamp: [ // 鏡廊盡頭的燈座：燈芯燒得很穩
    '.....zz.....', '....zooz....', '....ozzo....', '.....oo.....', '....SSSS....', '...SKKKKS...',
    '.....KK.....', '.....KK.....', '.....KK.....', '.....KK.....', '....KKKK....', '...GGGGGG...'],
  wick_lamp_out: [ // 燈芯取下之後的空燈座
    '............', '............', '............', '.....kk.....', '....SSSS....', '...SKKKKS...',
    '.....KK.....', '.....KK.....', '.....KK.....', '.....KK.....', '....KKKK....', '...GGGGGG...'],
  ink_cart: [ // 墨車：木板推車，綁著兩個滲墨的木桶
    '............', '............', '..mm....mm..', '.mMMm..mMMm.', '.mjjm..mjjm.', '.mMMm..mMMm.',
    'qqqqqqqqqqqq', 'qMMMMMMMMMMq', '.jj......jj.', '.KK......KK.', 'KSSK....KSSK', '.KK......KK.'],
  ink_cart_empty: [ // 卸空了的墨車：木板推車，車板上全是墨漬
    '............', '............', '............', '............', '............', '..j....jj...',
    'qqqqqqqqqqqq', 'qMjMMMMjMMMq', '.jj......jj.', '.KK......KK.', 'KSSK....KSSK', '.KK......KK.'],
  side_passage: [ // 石室角落的暗道口：石框、往下的黑洞
    '............', '..GGGGGGGG..', '.GgggggggggG', '.GgkkkkkkkgG', '.GkkjjjjjkkG', '.GkjjjjjjjkG',
    '.GkjjjjjjjkG', '.GkkjjjjjkkG', '.GgkkkkkkkgG', '.GgggggggggG', '..GGGGGGGG..', '............'],
  side_passage_fallen: [ // 塌掉的暗道口：碎石堵住
    '............', '..GGGGGGGG..', '.GgggggggggG', '.GgSgGgSggGG', '.GSgGSgGSgSG', '.GgGSgSgGSgG',
    '.GSgSGgSgGSG', '.GgSgGSgSggG', '.GggSgGgSggG', '.GgggggggggG', '..GGGGGGGG..', '............'],
  // ---- 第四章（p3_chapter4） ----
  registry_clerk: [ // 值夜的書記：瘦、袖子套著袖套、捧著一本翻開的冊子
    '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...', '....pppp....', '..CCwwwwCC..',
    '.SSCCwwCCSS.', '.SSCCCCCCSS.', '.pxxxkxxxxp.', '..xxxkxxxx..', '..CCCCCCCC..', '...kk..kk...'],
  intern_clerk: [ // 實習書記：抱著膝蓋縮在角落、外套太大、手上沾著墨
    '............', '............', '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...',
    '..bbbppbbb..', '.bbbbbbbbbb.', '.jbbbbbbbbj.', '.bbbbbbbbbb.', '..bbbbbbbb..', '..kkk..kkk..'],
  name_eraser: [ // 戴黑袖套的人：灰黑長袍、手上握著一枚很大的銅印，印面沾著墨
    '....KKKK....', '...KKKKKK...', '...KppppK...', '...pkppkp...', '...pppppp...', '..kGGwwGGk..',
    '.kkGGwwGGkk.', '.kkGGGGGGkk.', '.BBGGGGGGkk.', '.BjBGGGGGjj.', '.BBGGGGGGG..', '..KK....KK..'],
  guest_one: [ // 夢客：鏽紅色的軟帽底下只有一團霧、黑髮在腦後綁起來、瘦瘦的身形、苔綠色的背心、米色的襯衫、卡其色的褲子
    '......r.....', '....rrrrr...', '...rrrrrrr..', '...rrrrrr...', '..kffllffk..', '...fllllf...',
    '...ffffff...', '..yeeyyeey..', '.yyeeyyeeyy.', '.pyeeeeeeyp.', '...qq..qq...', '...kk..kk...'],
  floor_mirror: [ // 斜斜朝下的鏡子：頭頂有通風口，透下一點燈光，在地上照出一小塊白
    '.GGGGGGGGGG.', '.GkGkGkGkGG.', '.GGGGGGGGGG.', '....zzzz....', '.MMMMMMMMMM.', '.MvvvlvvvvM.',
    '..MvvvvlvM..', '..MvlvvvvM..', '...MvvvvM...', '...MMMMMM...', '....zzzz....', '...zzzzzz...'],
  night_desk: [ // 值夜室的桌子：一個枕頭、一塊銅牌、一片鏡片
    '............', '............', '.ww.........', 'wwww..BB....', 'wwwww.BB.ii.', 'mmmmmmmmmmmm',
    'mMMMMMMMMMMm', '.m........m.', '.m........m.', '.m........m.', '.M........M.', '............'],
  cabinet_gap: [ // 兩排名冊櫃之間的一道窄縫，裡面黑漆漆的
    'MMMMM.jMMMMM', 'MmmmM.jMmmmM', 'MxxxM.jMxxxM', 'MmmmM.jMmmmM', 'MxxxM.jMxxxM', 'MmmmM.jMmmmM',
    'MxxxM.jMxxxM', 'MmmmM.jMmmmM', 'MxxxM.jMxxxM', 'MmmmM.jMmmmM', 'MMMMM.jMMMMM', '.....jj.....'],
  // ---- 第五章（p3_chapter5） ----
  church_elder: [ // 長老：白髮、白色長袍、灰白的領口
    '....wwww....', '...wwwwww...', '...wppppw...', '...pkppkp...', '....pppp....', '..llwwwwll..',
    '.lwwwwwwwwl.', '.pwwwwwwwwp.', '..wwwlwwww..', '..wwwlwwww..', '..wwwwwwww..', '...ff..ff...'],
  young_inscribee: [ // 年輕的銘名者：褐色短髮、一件新的淺藍長袍、白色領片
    '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...', '....pppp....', '..uuxxxxuu..',
    '.uuuxxxxuuu.', '.puuuuuuuup.', '..uuuuuuuu..', '..uuuuuuuu..', '..uuuuuuuu..', '...kk..kk...'],
  old_sexton: [ // 老司事：稀疏的灰髮、深色長袍、駝背
    '............', '....ssss....', '...ssssss...', '..sppppps...', '..pkppkpp...', '...ppppp....',
    '..CCCCCCCC..', '.CCCCCCCCCC.', '.pCCCCCCCC..', '..CCCCCCCC..', '..CCCCCCCC..', '...kk..kk...'],
  vestry_acolyte: [ // 輔祭：年輕、深色長袍外面套著白色短衣
    '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...', '....pppp....', '..KxxxxxxK..',
    '.KxxxxxxxxK.', '.pxxxxxxxxp.', '..KKKKKKKK..', '..KKKKKKKK..', '..KKKKKKKK..', '...kk..kk...'],
  wall_panel: [ // 一面木板牆：木紋拼得很整齊
    'mmmmmmmmmmmm', 'mMqqMqqMqqMm', 'mMqqMqqMqqMm', 'mMqqMqqMqqMm', 'mMMMMMMMMMMm', 'mMqqMqqMqqMm',
    'mMqqMqqMqqMm', 'mMqqMqqMqqMm', 'mMMMMMMMMMMm', 'mMqqMqqMqqMm', 'mMqqMqqMqqMm', 'mmmmmmmmmmmm'],
  name_wall: [ // 刻滿名字的石牆：一行一行細細的刻痕
    'gggggggggggg', 'gGkGGkkGkGGg', 'gggggggggggg', 'gkGkkGGkGkkg', 'gggggggggggg', 'gGkkGkGGkkGg',
    'gggggggggggg', 'gkGGkkGkGGkg', 'gggggggggggg', 'gGkGkkGGkGlg', 'gggggggggggg', 'GGGGGGGGGGGG'],
  name_stone: [ // 名碑：灰白的石碑，碑面上一個淡得快看不見的名字
    '...GGGGGG...', '..GllllllG..', '..GlfllflG..', '..GllllllG..', '..GlflfllG..', '..GllllllG..',
    '..GllllllG..', '..GllllllG..', '..GllllllG..', '.GGGGGGGGGG.', 'GggggggggggG', 'GGGGGGGGGGGG'],
  // ---- 第六章（p3_chapter6） ----
  grey_captain: [ // 灰衣隊長：四十多歲、短而整齊的頭髮、灰色制服、胸前一枚很大的銀徽章
    '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...', '....pppp....', '..GGGggGGG..',
    '.GGGGggGGGG.', '.GGlxlGGGGG.', '.pGlllGGGGp.', '..GGgGGGGG..', '..GGgGGGGG..', '...kk..kk...'],
  old_clerk: [ // 老書記：很瘦的老人、稀疏的白髮、單片眼鏡、袖套
    '....w..w....', '...wwwwww...', '...wppppw...', '...pkpzzp...', '....pppp....', '...CCwwCC...',
    '..SCCwwCCS..', '..SCCCCCCS..', '..pCCCCCCp..', '...CCCCCC...', '...CCCCCC...', '...kk..kk...'],
  sealed_cabinet: [ // 封存櫃：一座鐵櫃，櫃門上壓著一塊紅色的封條
    '.GGGGGGGGGG.', '.GggggggggG.', '.GgSSSSSSgG.', '.GgSggggSgG.', '.GgSgrrgSgG.', '.GgrrrrrrgG.',
    '.GgSgrrgSgG.', '.GgSggggSgG.', '.GgSSSSSSgG.', '.GggggzgggG.', '.GGGGGGGGGG.', '.kk......kk.'],
  sealed_cabinet__open: [ // 打開的封存櫃：封條撕開、櫃門半開
    '.GGGGGGGGGG.', '.GkkkkkGggG.', '.GkwkkkGSgG.', '.GkwwkkGSgG.', '.GkkkkkGr.G.', '.GkkkkkGrrG.',
    '.GkxxkkGSgG.', '.GkxxkkGSgG.', '.GkkkkkGSgG.', '.GkkkkkGggG.', '.GGGGGGGGGG.', '.kk......kk.'],
  bell_rope: [ // 舊鐘繩：從天花板垂下來的一條粗麻繩，尾端磨得起毛
    '.....qq.....', '.....qm.....', '.....mq.....', '.....qm.....', '.....mq.....', '.....qm.....',
    '.....mq.....', '.....qm.....', '....qmqq....', '...qmqqmq...', '...q.qm.q...', '..q..m..q...'],
  // ---- 第七章（p3_chapter7） ----
  sold_one: [ // 賣掉名字的人：一般市民（舊的褐外套、淺色襯衫），眼神空空的（眼睛是沒有焦點的灰色，不是別人的黑點），兩隻手垂著、一直黑到手腕，襯衫上蹭到一塊墨
    '............', '....hhhh....', '...hhhhhh...', '...hpppph...', '...pSppSp...', '...pppppp...',
    '..mmyyyymm..', '.mmmyyyjmmm.', '.mmmyyjymmm.', '.jmmyyyymmj.', '.jCCCCCCCCj.', '...kk..kk...'],
  // ---- 第四部 ----
  // ---- 序章（p4_prologue） ----
  stranded_eel: [ // 擱淺霧鰻：半透明的長魚趴在泥上，身上一塊一塊乾掉的泥殼（以 fog_eel 為底）
    '............', '............', '............', '........UUU.', '.......UqUkU', '..UU...UqqUU',
    '.UqqU..UqU..', 'UqmUqUUmUq..', 'U...UqUUU...', '.qmm.UUmqq..', 'mqqmmqmmqmqm', '.mMmmqmMmmm.'],
  fisherman: [ // 漁夫：藍色毛線帽、灰白的鬍子、深青綠色的油布雨衣
    '............', '....uuuu....', '...uuuuuu...', '...pkppkp...', '...pssssp...', '..nnnssnnn..',
    '.nnnnnnnnnn.', '.pnnnnnnnnp.', '..nnnnnnnn..', '..CCCCCCCC..', '..CCC..CCC..', '..kkk..kkk..'],
  clockmaker: [ // 老鐘匠：稀疏的白髮、右眼夾著黃銅放大鏡、灰背心、皮圍裙
    '............', '....wwww....', '...wppppw...', '...pkppkB...', '...pppppp...', '..ggwqqwgg..',
    '.gggqqqqggg.', '.pggqqqqggp.', '..ggqqqqgg..', '..KKqqqqKK..', '..KKK..KKK..', '...kk..kk...'],
  // ---- 第一、二章（p4_chapter1、p4_chapter2） ----
  lamp_setter: [ // 立燈的人：瘦，深褐色的頭髮往後梳，下半張臉罩著鑄成閉著的嘴的鐵口罩，黑袍，手指被染黑
    '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...', '...SSSSSS...', '...SSkkSS...',
    '..KKSSSSKK..', '.KKKKKKKKKK.', 'kKKKKkKKKKKk', '.KKKKkKKKKK.', '.KKKKKKKKKK.', '..kkk..kkk..'],
  remnant_chanter: [ // 殘部吟唱者：亂翹的深褐色頭髮、黑袍、不戴口罩，嘴微微張著
    '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...', '...ppkkpp...', '..KKGppGKK..',
    '.KKKKGGKKKK.', '.pKKKKKKKKp.', '..KKKKKKKK..', '..KKKKKKKK..', '..KKKKKKKK..', '...kk..kk...'],
  lamplighter: [ // 點燈員：灰色制服與大盤帽（沒有徽章），手上一根比人還高的點燈長竿，竿頭一截黃銅的引火嘴
    '...gggggg..B', '..gggggggg.m', '...hpppph..m', '...pkppkp..m', '...pppppp..m', '..gggwwggg.m',
    '.ggggggggggm', '.pggggggggpm', '..gggggggg.m', '..GGGGGGGG.m', '...GG..GG..m', '...kk..kk..m'],
  dike_warden: [ // 港務局的老巡堤員：深藍的工作帽、灰白的頭髮、灰外套，手上一根有刻度的量水竿
    'y..CCCCCC...', 'y.CCCCCCCC..', 'k..lppppl...', 'y..pkppkp...', 'y..pppppp...', 'k.SSSwwSSS..',
    'ySSSSSSSSSS.', 'ypSSSSSSSSp.', 'k.SSSSSSSS..', 'y.CCCCCCCC..', 'y..CC..CC...', 'k..kk..kk...'],
  young_chanter: [ // 年輕的吟唱者：十幾歲，個子小，黑袍太大，袖子捲了好幾圈，袍擺拖在地上
    '............', '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...', '...pppppp...',
    '.KKKKGGKKKK.', 'KKKKKKKKKKKK', 'GpKKKKKKKKpG', '.KKKKKKKKKK.', 'KKKKKKKKKKKK', 'KKKKKKKKKKKK'],
  black_lamp: [ // 黑燈：鐵框的燈，沒有火，燈罩裡裝滿黑水
    '.....kk.....', '....kKKk....', '...KKKKKK...', '...KjjjjK...', '...KjNNjK...', '...KjjjjK...',
    '...KjjjjK...', '...KKKKKK...', '.....KK.....', '.....KK.....', '....KKKK....', '...kkkkkk...'],
  black_lamp_spilt: [ // 打翻的黑燈：倒在地上，黑水流了一地
    '............', '............', '............', '............', '..KKKKKK....', '.KKjjjjKKk..',
    '.KKjjNjKKKKk', '..KKKKKKjj..', '...jjjjjjjj.', '..jjjjjjjjjj', '...jjjjjjj..', '............'],
  old_lamp: [ // 舊燈：比燈塔還老的黃銅燈，很久沒點過，玻璃蒙著灰
    '.....BB.....', '....BqqB....', '...BBBBBB...', '...BllllB...', '...BfllfB...', '...BffffB...',
    '...BllllB...', '...BBBBBB...', '....qBBq....', '.....BB.....', '...qBBBBq...', '..qqqqqqqq..'],
  door_plate: [ // 泡過水的門牌：釘在木板上的琺瑯牌，字泡糊了，底下掛著海草
    '............', '............', '.MMMMMMMMMM.', '.MUUUUUUUUM.', '.MUkUkkUkUM.', '.MUUUUUUUUM.',
    '.MUkkUkUUUM.', '.MUUUUUUUUM.', '.MMMMMMMMMM.', '..n..n...n..', '..n.....n...', '............'],
  tide_post: [ // 潮位樁：刻著水位的木樁，腰上綁著一圈繩子，底下長著海草
    '....mmmm....', '....mwmm....', '....mmmm....', '....mwwm....', '...yyyyyy...', '....mmmm....',
    '....mwmm....', '....mmmm....', '....nmmn....', '....nnmn....', '...NNNNNN...', '..NNNNNNNN..'],
  // ---- 第三、四章（p4_chapter3、p4_chapter4） ----
  blacklamp_keeper: [ // 看守黑燈的人：六十多歲、駝背、稀疏的灰髮；黑袍底下露出深藍的舊外套；手上一根很長的木竿，竿頭一支鐵爪，竿上釘著一塊磨平的銅名牌；手指被染黑
    '.........S.S', '.........SSS', '...llll...m.', '..lppppl..m.', '..pkppkp..m.', '..CppppC..B.',
    '.KKKCCKKK.B.', 'KKKKCCKKKKk.', 'kKKKKKKKKKm.', '.KKKKKKKKKm.', '.KKKKKKKKKm.', '..kk..kk..m.'],
  lured_one: [ // 黑燈旁的人：一般的鎮民，肩上披著一條濕透的深色毯子（往下滴水），眼睛半閉
    '............', '....hhhh....', '...hhhhhh...', '...hpppph...', '...pKppKp...', '...pppppp...',
    '..nnnnnnnn..', '.nnUnnnnUnn.', '.pnnnnnnnnp.', '..mmnnnnmm..', '..MMMMMMMM..', '...kk.Ukk...'],
  young_docker: [ // 年輕的碼頭工：二十出頭、亂翹的深褐色頭髮、藍色的碼頭工作衫，小腿陷在泥裡
    '............', '....hhhh....', '...hhhhhh...', '...hpppph...', '...pkppkp...', '...pppppp...',
    '..bbbwwbbb..', '.bbbbbbbbbb.', '.pbbbbbbbbp.', '..CCCCCCCC..', 'mmCCmmmmCCmm', 'MmmmMmmmmMmm'],
  wrecked_boat: [ // 翻倒的舊船：倒扣在泥上的木船殼，船底破了一個洞，邊上掛著海草
    '............', '............', '............', '.....mm.....', '...mmMMmm...', '.mmMmkkmMmm.',
    'mMmmmMmmmmMm', 'MMMMMMMMMMMM', 'kkMkkkkkkMkk', '.nk......kn.', '..n......n..', '............'],
  salt_stone: [ // 最外面那塊大石頭：比一般的石頭大的灰石，石面結著一圈一圈白白的鹽，底下泡著水
    '............', '............', '...GGGGGG...', '..GgggggggG.', '.GxxxxxxxxxG', '.GgggggggggG',
    'GxxxxxxxxxxG', 'GgggggggggGG', 'GxxxxxxxxxxG', 'GGGGGGGGGGGG', 'NnNNnNNNnNNn', '............'],
  // ---- 第五、六章（p4_chapter5、p4_chapter6） ----
  empty_hook: [ // 空燈鉤：泡過水的木樁，樁頭往外伸出一支空的鐵燈鉤，鉤口朝上，樁腳長著海草
    '............', '.........K..', '.........K..', '...MMMKKKK..', '...mMm......', '...mMm......',
    '...mMm......', '...mMm......', '...mMm......', '...mMm......', '..nmMmn.....', '..MMMMMM....'],
  hung_lamp: [ // 掛上燈的燈鉤：同一根木樁與燈鉤，鉤上掛著一盞點著的鐵框小提燈，燈罩裡一團暖黃的火
    '............', '.........K..', '.........K..', '...MMMKKKK..', '...mMm...K..', '...mMm..KKK.',
    '...mMm.KYYYK', '...mMm.KzozK', '...mMm.KoOoK', '...mMm.KYYYK', '..nmMmn.KKK.', '..MMMMMM....'],
  beacon_seat: [ // 空著的舊燈座：灰石墩上一圈黃銅的舊燈架，架上什麼都沒有
    '............', '..B......B..', '..B......B..', '..BB....BB..', '...BBBBBB...', '....qBBq....',
    '...GGGGGG...', '..GllllllG..', '..GggggggG..', '.GGGGGGGGGG.', '.GggggggggG.', 'GGGGGGGGGGGG'],
  soup_woman: [ // 賣熱湯的婦人：五十多歲，深紅的頭巾、褐色的衣服、白圍裙
    '............', '....rrrr....', '...rrrrrr...', '..rpkppkpr..', '..rppppppr..', '...mmwwmm...',
    '..mmmwwmmm..', '.pmmwwwwmmp.', '..mmwwwwmm..', '..mmwwwwmm..', '..mmmmmmmm..', '...kk..kk...'],
  old_chanter: [ // 老吟唱者：七十多歲的老婦人，稀疏的白髮挽成小髻，舊黑袍
    '.....ll.....', '....llll....', '...llllll...', '..lpkppkpl..', '...pppppp...', '..KKKppKKK..',
    '.KKKKKKKKKK.', '.pKKKKKKKKp.', '..KKKKKKKK..', '..KKKKKKKK..', '.KKKKKKKKKK.', '..kkk..kkk..'],
  tide_priest_p4: [ // 終部的伊格納：比第一部更瘦，黑色長髮、黑袍（沒有藤壺），手背一道疤，腰間一截舊提把，手上提著一盞新的黑燈（鐵框、黑水）
    '...KKKKKK...', '..KKKKKKKK..', '..KKppppKK..', '..KpkppkpK..', '..KpprrppK..', '..KKKppKKK..',
    '..KKKKKKKS..', '.KKKKKKKKSjS', 'pdKKmmKKKSjS', '..KKKmKKKKS.', '..KgKKKgKK..', '..gKgKKgKg..'],
  // ---- 第七章（p4_chapter7） ----
  nossen_coat: [ // 穿療養院外套的白髮老人：白髮梳得整齊、白鬍子，洗得發白的米色舊外套，底下是淺色的病人服（以 robed_elder 的頭、old_patient 的外套為底）
    '....wwww....', '...wwwwww...', '...wppppw...', '...pkppkp...', '...pwwwwp...', '..yyyvvyyy..',
    '.yyyyvvyyyy.', '.pyyyvvyyyp.', '..yyyvvyyy..', '..yyyyyyyy..', '..vvvvvvvv..', '...kk..kk...'],
  chorus_misplaced: [ // 水邊浮起來的很多張嘴：一張疊一張、大小不一；張開的嘴裡一片暗，閉著的兩片唇抿成一條暗線，有的抿得只剩唇色；只有嘴唇，沒有眼睛、鼻子、牙齒，也沒有身體，嘴和嘴之間是空的；底下一排水紋
    '.......rRr..', '......rrrrr.', '.rrrrr.rRr..', 'rRRRRRr.....', 'rkjjjkr.....', 'rRRRRRr.....',
    '.rrrrr.rRRr.', '..rRr.rkkkkr', '.rrrrr.rRRr.', '..rRr.......', '.nnNn..nnNn.', 'NnnnnnnnnnnN'],
};
ICONS.hero_right = ICONS.hero_left.map((row) => [...row].reverse().join(''));
/** 主角在戰鬥與選單中的立繪（characters.json 的 sprite「hero」）。 */
ICONS.hero = ICONS.hero_down;

/** 把點陣換色（例如「回應之後」較淡的潮兆）。 */
const remap = (rows, table) => rows.map((row) => [...row].map((ch) => table[ch] ?? ch).join(''));
/** 在點陣上疊一排直立的欄杆（cols 為欄位索引），上下兩列畫成橫桿。 */
function caged(rows, cols, ch) {
  return rows.map((row, y) => {
    if (y === 0 || y === rows.length - 1) return ch.repeat(row.length);
    return [...row].map((c, x) => (cols.includes(x) ? ch : c)).join('');
  });
}
// 蘿絲：關在生鏽鐵籠裡、詩班袍太大的少女
ICONS.rose_cage = caged([
  '............', '....hhhh....', '...hpppph...', '...pkppkp...', '...ppxxpp...', '..xxxxxxxx..',
  '.xxxxxxxxxx.', '.pxxxxxxxxp.', '..xxxxxxxx..', '..xxxxxxxx..', '...kk..kk...', '............'], [0, 3, 8, 11], 'q');
/** 潮兆（回應之後）：同一個外觀，顏色較淡。 */
const OMEN_WANED = { l: 'x', f: 'l', k: 'f', n: 'U', N: 'u', g: 'l' };
ICONS.tide_omen_waned = remap(ICONS.tide_omen, OMEN_WANED);

// ---------- Boss 戰鬥立繪（24×24，比一般敵人的 12×12 細緻） ----------
/** 潮兆：程式產生的灰白巨物——手指般的突起、表面浮著許多閉著的嘴、下半身沒在海水裡。 */
function omenRows() {
  const N = 24;
  const rand = rng('tide_omen');
  const g = Array.from({ length: N }, () => Array(N).fill('.'));
  const inside = (x, y) => {
    const dx = (x + 0.5 - 12) / 11.6;
    const dy = (y + 0.5 - 17) / 12;
    if (dx * dx + dy * dy <= 1) return true;
    // 像手指又像舌頭的突起
    return [[3, 4], [8, 1], [15, 2], [20, 5]].some(([fx, top]) => y >= top && x >= fx && x <= fx + 1 + (y > top + 2 ? 1 : 0));
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (inside(x, y)) g[y][x] = rand() < 0.22 ? 'f' : 'l';
  // 邊緣加深，讓剪影清楚
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (g[y][x] === '.') continue;
    const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => !inside(x + a, y + b));
    if (edge) g[y][x] = 'g';
  }
  // 閉著的嘴：一道黑線，上下是淡色的唇
  for (const [mx, my, w] of [[5, 9, 3], [15, 8, 4], [10, 12, 3], [18, 13, 3], [3, 15, 3], [12, 16, 4], [7, 19, 3], [17, 18, 3]]) {
    for (let x = mx; x < mx + w; x++) {
      if (g[my][x] === '.') continue;
      g[my][x] = 'k';
      if (g[my - 1][x] !== '.') g[my - 1][x] = 'f';
      if (g[my + 1]?.[x] && g[my + 1][x] !== '.') g[my + 1][x] = 'f';
    }
  }
  // 海面：最下面幾列被潮水蓋住
  for (let y = 20; y < N; y++) for (let x = 0; x < N; x++) {
    const sea = y >= 22 || rand() < (y - 19) * 0.22;
    if (sea) g[y][x] = y === N - 1 || rand() < 0.3 ? 'N' : 'n';
  }
  for (let x = 0; x < N; x += 3) g[21][x] = g[21][x] === '.' ? 'F' : g[21][x]; // 浪花
  return g.map((r) => r.join(''));
}

const BATTLE_ICONS = {
  matilda: [
    '.........ssssss.........', '.......ssssssssss.......', '......ssssssssssss......', '......ssppppppppss......',
    '......spppppppppps......', '......spkkppppkkps......', '......spppppppppps......', '......spppxkkkxpps......',
    '.......ppppppxppp.......', '........dddddddd........', '.......wlwlwlwlwl.......', '....xxxxxxwwwwxxxxxx....',
    '...xxxxxxxxwwxxxxxxxx...', '...xxxdxxxxxxxxxxdxxx...', '..xxxxdxxxxxxxxxxdxxxx..', '..xxxxdxxxlxxlxxxdxxxx..',
    '.wwxxxdxxxxxxxxxxdxxxww.', 'w.w.xxdxxxxxxxxxxdxx.w.w', '....xxdxxxxxxxxxxdxx....', '...xxxdxxxxlxxxxxdxxx...',
    '...xxxxxxxxxxxxxxxxxx...', '..xxxxxxlxxxxxxlxxxxxx..', '..xxxxxxxxxxxxxxxxxxxx..', '.llllllllllllllllllllll.'],
  oswald: [
    '........KKKKKKKK........', '......KKGGGGGGGGKK......', '.....KGGGGGGGGGGGGK.....', '.....KGGGGGGGGGGGGK.....',
    '....KGGGppppppppGGGK....', '....KGGpkkppppkkpGGK....', '....KGGppppppppppGGK....', '....KGKssssssssssKGK....',
    '....KGKslsGGGGslsKGK....', '....KGKssGkkkkGssKGK....', '....KGKsssGGGGsssKGK....', '...KGGGKssssssssKGGGK...',
    '..KGGGGGGGGGGGGGGGGGGK..', '.KGGGGGGGGGGGGGGGGGGGGK.', '.KGGGGGGGGKGGGGGGGGGGGK.', 'KGGGGGGGGGKGGGGGGGGGGGGK',
    'KGGGqqqqqqqqqqqqqqqqGGGK', 'SSGGBBBGBBBGBBBGBBBGGGSS', 'SSSGBBBGBBBGBBBGBBBGGSSS', 'SSSGBkBGBkBGBkBGBkBGGSSS',
    '.SGGGGGGGGGGGGGGGGGGGGS.', '..GGGGGGGGGGGGGGGGGGGG..', '..KKKKKKKKKKKKKKKKKKKK..', '...kkkkk........kkkkk...'],
  tide_priest: [
    '.........KKKKKK.........', '.......KKKKKKKKKK.......', '......KKKKKKKKKKKK......', '......KKKppppppKKK......',
    '......KKppppppppKK......', '......KKpkkppkkpKK......', '......KKppppppppKK......', '......KKpppddpppKK......',
    '.......KKppppppKK.......', '.....KKKKKKKKKKKKKK.....', '....KKKnKKKKKKKKnKKK....', '...KKKKnKKKKKKKKnKKKK...',
    '...KKKKKKKKKKKKKKKKKKp..', '..KKKnKKKKKKKKKKKKnKK.B.', '..KKKKKKKKKKKKKKKKKKKBBB', '.pKKKKnKKKKKKKKKKnKKKBjB',
    '..KKKKKKKKKKKKKKKKKKKBjB', '..KKKnKKKKKKKKKKKnKKKBBB', '..KKKKKKKKKKKKKKKKKKK.n.', '.KKKKnKKKKKKKKKKKKnKKK..',
    '.KgKKKKKgKKKKKKgKKKKgK..', 'KglKKgKKKlgKKKgKKlgKKK..', 'gnglgnKglgnKgnglKgnlgn..', '.n.nn.n..n.nn..n.n.nn...'],
  // ---- 第四部 ----
  // ---- 第六章（p4_chapter6） ----
  tide_priest_p4: [ // 終部的伊格納（以第一部 tide_priest 的立繪為底）：身形收窄、黑袍上的藤壺拿掉，手背一道紅疤，腰間一截舊提把，提著鐵框的黑燈（黑水往下滴）
    '.........KKKKKK.........', '.......KKKKKKKKKK.......', '......KKKKKKKKKKKK......', '......KKKppppppKKK......',
    '......KKppppppppKK......', '......KKpkkppkkpKK......', '......KKppppppppKK......', '......KKpppddpppKK......',
    '.......KKppppppKK.......', '.....KKKKKKKKKKKKKK.....', '.....KKKKKKKKKKKKKKK....', '....KKKKKKKKKKKKKKKKK...',
    '....KKKKKKKKKKKKKKKKKp..', '...KKKKKKKKKKKKKKKKKK.S.', '...KKKKKKKKKKKKKKKKKKSSS', 'pdKKKKKKKmmKKKKKKKKKKSjS',
    '...KKKKKKKmKKKKKKKKKKSjS', '...KKKKKKKKKKKKKKKKKKSSS', '...KKKKKKKKKKKKKKKKKK.j.', '..KKKKKKKKKKKKKKKKKKKK..',
    '..gKKKKKgKKKKKKgKKKKgK..', '.glKKgKKKlgKKKgKKlgKKK..', '.KglgKKglgKKgKglKgKlgK..', '.K.KK.K..K.KK..K.K.KK...'],
  // ---- 第七章（p4_chapter7） ----
  chorus_misplaced: [ // 水邊浮起來的很多張嘴：大大小小一張疊一張往上浮；張開的嘴裡一片暗，閉著的抿成一條暗線，有的抿得只剩唇色；只有嘴唇，沒有眼睛、鼻子、牙齒，也沒有身體或連成一塊的皮肉（不是一個大東西身上長著嘴），嘴和嘴之間是空的；最下面是水面與水紋
    '........................', '..............rRRr......', '.............rrrrrr.....', '...rrrrrrrr...rRRr......',
    '..rRRRRRRRRr............', '..rkjjjjjjkr.rRRRRr.....', '..rkjjjjjjkrrkkkkkkr....', '..rRRRRRRRRr.rRRRRr.....',
    '...rrrrrrrrrrrrr........', '..rRRRr..rRRRRRRr.......', '.rkkkkkr.rkjjjjkr.rRRr..', '..rRRRr..rRRRRRRrrkkkkr.',
    '..........rrrrrr..rRRr..', '...rRRRr................', '..rkkkkkr.rrrrr...rRr...', '...rRRRr.rRRRRRr.rrrrr..',
    '.........rkjjjkr..rRr...', '....rRRr.rRRRRRr........', '...rrrrrr.rrrrr.........', '....rRRr................',
    '..U......U.....U....U...', '.nnn..nnnUnn..nnUnn.nnn.', 'nnNnnnnNnnnnnNnnnnNnnnNn', 'NNNNNNNNNNNNNNNNNNNNNNNN'],
};
BATTLE_ICONS.tide_omen = omenRows();
BATTLE_ICONS.tide_omen_waned = remap(BATTLE_ICONS.tide_omen, OMEN_WANED);

/** Boss 立繪的背景特效（畫在點陣之前）：潮兆身後的冷霧。 */
function omenHalo(ctx, size, alpha) {
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c * 1.1, size * 0.1, c, c * 1.1, size * 0.5);
  g.addColorStop(0, `rgba(200,215,225,${alpha})`);
  g.addColorStop(1, 'rgba(200,215,225,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
}
const BATTLE_FX = {
  tide_omen: (ctx, size) => omenHalo(ctx, size, 0.35),
  tide_omen_waned: (ctx, size) => omenHalo(ctx, size, 0.18),
};

function paintIcon(ctx, rows, scale = 2) {
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      const c = PAL[ch];
      if (c) px(ctx, c, x * scale, y * scale, scale, scale);
    });
  });
}

/** 一般「打開的門」：沒有專屬圖時，畫成暗色門洞＋靠邊的門板。 */
function paintGenericOpen(ctx) {
  px(ctx, '#2a2e38', 0, 0, S, S);
  px(ctx, '#0d0f13', 4, 2, S - 6, S - 2);
  px(ctx, '#7a5636', 0, 2, 4, S - 2);
}

export const tileKey = (id) => `tile:${id}`;
export const spriteKey = (name, open = false) => `spr:${name}${open ? ':open' : ''}`;
export const heroKey = (dir) => `hero:${dir}`;
/** M7 走路角色：每個角色一張 72×128 的圖（3 格 × 4 方向），格名見 doll.js 的 walkFrameName。 */
export const walkKey = (name) => `walk:${name}`;
/** 有走路圖的角色（地圖上改畫 24×32、腳底對齊格子底部）。 */
export const hasWalker = (name) => typeof name === 'string' && Object.hasOwn(DOLL_CAST, name);
/** 戰鬥畫面用的放大立繪（同一張 12×12 點陣，放大到 60 像素以上）。 */
export const battleSpriteKey = (name) => `bspr:${name}`;
/** 戰鬥背景。 */
export const bgKey = (id) => `bg:${id}`;
export const BG_W = 360;
export const BG_H = 250;
/** 戰鬥立繪的放大倍率：Boss 畫得比較大。 */
const BATTLE_SCALE = { silent_hauler: 7, matilda: 8, oswald: 8, tide_priest: 8, tide_omen: 10, tide_omen_waned: 10, tide_priest_p4: 8, chorus_misplaced: 10 };
const DEFAULT_BATTLE_SCALE = 5;
export const battleSpriteSize = (name) => 12 * (BATTLE_SCALE[name] ?? DEFAULT_BATTLE_SCALE);

// ---------- 戰鬥背景（360×250） ----------
function bgGradient(ctx, top, bottom, h = BG_H) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, BG_W, h);
}
function bgFog(ctx, rand, y0, y1, n, alpha = 0.18) {
  for (let i = 0; i < n; i++) {
    const x = rand() * BG_W;
    const y = y0 + rand() * (y1 - y0);
    const r = 30 + rand() * 50;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(190,200,210,${alpha})`);
    g.addColorStop(1, 'rgba(190,200,210,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}
function bgLamp(ctx, x, y) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, 46);
  g.addColorStop(0, 'rgba(240,168,72,0.45)');
  g.addColorStop(1, 'rgba(240,168,72,0)');
  ctx.fillStyle = g;
  ctx.fillRect(x - 46, y - 46, 92, 92);
  px(ctx, '#2a2e38', x - 1, y - 14, 2, 10);
  px(ctx, '#f0a848', x - 4, y - 4, 8, 7);
  px(ctx, '#fff0cc', x - 2, y - 2, 4, 3);
}

const BG_PAINTERS = {
  north_freight: (ctx, rand) => { // 夜裡的貨運倉庫區：一排排倉庫、冷藏車、探照燈
    bgGradient(ctx, '#181c22', '#2c3036', 150);
    for (let x = 0; x < BG_W; x += 90) { px(ctx, '#2a2c30', x + 5, 60, 80, 90); px(ctx, '#3a3c40', x + 5, 56, 80, 6); px(ctx, '#15171c', x + 30, 110, 30, 40); }
    px(ctx, '#3a3836', 0, 150, BG_W, 100);
    for (let x = 0; x < BG_W; x += 70) { px(ctx, '#c8d0d8', x + 4, 165, 60, 34); px(ctx, '#a4aeb8', x + 4, 165, 60, 4); px(ctx, 'rgba(216,236,246,0.35)', x + 8, 172, 52, 2); }
    bgLamp(ctx, 120, 50);
    bgFog(ctx, rand, 120, 220, 8, 0.14);
  },
  salt_marsh: (ctx, rand) => { // 鐵軌盡頭的鹽沼：斷掉的高架、白霧、遠處的燈
    bgGradient(ctx, '#2a3038', '#5a6068', 140);
    for (let i = 0; i < 6; i++) px(ctx, '#f0a848', 220 + rand() * 120, 100 + rand() * 20, 2, 2);
    px(ctx, '#3a3c40', 0, 120, 200, 10); for (let x = 20; x < 200; x += 40) px(ctx, '#2a2e38', x, 130, 8, 40);
    px(ctx, '#3f6066', 0, 160, BG_W, 90);
    for (let i = 0; i < 40; i++) px(ctx, 'rgba(233,239,233,0.25)', rand() * BG_W, 165 + rand() * 80, 10 + rand() * 20, 2);
    bgFog(ctx, rand, 90, 200, 18, 0.24);
  },
  signal_house: (ctx, rand) => { // 舊信號室頂樓：巨大的差分機、窗外的霧
    bgGradient(ctx, '#1a1c20', '#2a2c30');
    px(ctx, '#15171c', 260, 20, 80, 70); px(ctx, '#2c3646', 264, 24, 72, 62);
    for (let y = 30; y < 150; y += 26) for (let x = 20; x < 230; x += 26) { ctx.fillStyle = shade('#a08040', (rand() - 0.5) * 0.3); ctx.beginPath(); ctx.arc(x + 11, y + 11, 10, 0, Math.PI * 2); ctx.fill(); px(ctx, '#15171c', x + 9, y + 9, 4, 4); }
    px(ctx, '#2e2a26', 0, 160, BG_W, 90);
    for (let y = 160; y < BG_H; y += 9) px(ctx, '#28241f', 0, y, BG_W, 1);
    bgLamp(ctx, 300, 120);
  },
  switch_yard: (ctx, rand) => { // 夜裡的調車場：交錯的鐵軌、轉轍器、霧
    bgGradient(ctx, '#1a1e24', '#30343a', 150);
    bgFog(ctx, rand, 60, 160, 16, 0.18);
    px(ctx, '#3a3836', 0, 150, BG_W, 100);
    for (let i = 0; i < 6; i++) { const y = 160 + i * 15; px(ctx, '#2a2826', 0, y, BG_W, 6); for (let x = (i % 2) * 12; x < BG_W; x += 24) px(ctx, '#4a4440', x, y - 2, 10, 10); px(ctx, '#9aa4ae', 0, y, BG_W, 1); px(ctx, '#9aa4ae', 0, y + 5, BG_W, 1); }
    for (const x of [80, 200, 300]) { px(ctx, '#2a2e38', x, 120, 3, 34); px(ctx, '#8a3b2e', x - 2, 116, 7, 6); }
    bgLamp(ctx, 140, 90);
  },
  loco_shed: (ctx, rand) => { // 機車庫：高高的木樑、轉盤、工具櫃
    bgGradient(ctx, '#1e1a18', '#2e2824');
    for (let x = 0; x < BG_W; x += 60) px(ctx, '#3a2c22', x, 0, 10, 150);
    px(ctx, '#3a2c22', 0, 30, BG_W, 8);
    for (const [x, y] of [[30, 70], [300, 60]]) { px(ctx, '#15171c', x, y, 30, 40); px(ctx, '#2c3646', x + 2, y + 2, 26, 36); }
    px(ctx, '#4f3824', 270, 100, 70, 50); for (let y = 105; y < 150; y += 12) px(ctx, '#3a2a1c', 272, y, 66, 2);
    px(ctx, '#3a3632', 0, 150, BG_W, 100);
    for (let r = 90; r > 20; r -= 14) { ctx.strokeStyle = 'rgba(154,164,174,0.25)'; ctx.beginPath(); ctx.ellipse(180, 200, r, r * 0.3, 0, 0, Math.PI * 2); ctx.stroke(); }
    bgLamp(ctx, 180, 60);
  },
  belfry: (ctx, rand) => { // 舊城鐘樓：石牆、大鐘、木樑
    bgGradient(ctx, '#1c1a1e', '#2c2a2e');
    for (let y = 0; y < 170; y += 12) { const off = (y / 12) % 2 ? 16 : 0; for (let x = -off; x < BG_W; x += 32) px(ctx, shade('#3e3a40', (rand() - 0.5) * 0.25), x + 1, y + 1, 30, 10); }
    px(ctx, '#3a2c22', 0, 20, BG_W, 10);
    px(ctx, '#8a6a30', 150, 30, 60, 6);
    ctx.fillStyle = '#a08040'; ctx.beginPath(); ctx.moveTo(150, 36); ctx.lineTo(210, 36); ctx.lineTo(225, 110); ctx.lineTo(135, 110); ctx.closePath(); ctx.fill();
    px(ctx, '#c8a050', 155, 40, 4, 60); px(ctx, '#6a5020', 132, 108, 96, 6);
    px(ctx, '#34302c', 0, 170, BG_W, 80);
    for (let y = 170; y < BG_H; y += 10) px(ctx, '#2e2a26', 0, y, BG_W, 1);
    bgFog(ctx, rand, 120, 200, 4, 0.1);
  },
  elevated_line: (ctx, rand) => { // 高架的維修步道：欄杆、霧、遠處的煙囪
    bgGradient(ctx, '#1e2228', '#3a3e44', 150);
    for (const [x, h] of [[30, 90], [90, 120], [200, 100], [300, 130]]) { px(ctx, '#2a2c30', x, 150 - h, 14, h); for (let i = 0; i < 3; i++) px(ctx, 'rgba(70,70,74,0.4)', x - 4 + rand() * 8, 150 - h - 12 - i * 10, 20, 8); }
    bgFog(ctx, rand, 90, 170, 14, 0.2);
    px(ctx, '#3a3c40', 0, 150, BG_W, 100);
    for (let x = 0; x < BG_W; x += 16) px(ctx, '#2a2e38', x, 130, 3, 26);
    px(ctx, '#2a2e38', 0, 128, BG_W, 3); px(ctx, '#2a2e38', 0, 142, BG_W, 2);
    for (let y = 160; y < BG_H; y += 12) px(ctx, '#34363a', 0, y, BG_W, 2);
    bgLamp(ctx, 260, 100);
  },
  signal_top: (ctx, rand) => { // 信號塔頂：一排操縱桿、窗外的城市燈火
    bgGradient(ctx, '#161a22', '#262a30');
    px(ctx, '#15171c', 20, 20, 320, 90); px(ctx, '#1e2a3a', 24, 24, 312, 82);
    for (let i = 0; i < 40; i++) px(ctx, rand() < 0.7 ? '#f0a848' : '#d8ecf6', 28 + rand() * 300, 60 + rand() * 40, 2, 2);
    px(ctx, '#3a3c40', 0, 110, BG_W, 6);
    for (let x = 40; x < 330; x += 22) { px(ctx, '#7a5636', x, 120, 4, 40); px(ctx, x % 44 ? '#8a3b2e' : '#a9b6c2', x - 2, 116, 8, 6); }
    px(ctx, '#4f3824', 20, 158, 320, 14);
    px(ctx, '#2e2a26', 0, 172, BG_W, 78);
    for (let y = 172; y < BG_H; y += 9) px(ctx, '#28241f', 0, y, BG_W, 1);
    px(ctx, '#f4f1e8', 120, 180, 3, 2); px(ctx, '#f4f1e8', 128, 184, 2, 2); px(ctx, '#f4f1e8', 136, 179, 3, 2); // 地上的白蠟滴
  },
  cellar: (ctx, rand) => { // 藥材行的地窖：石牆、一箱箱藥材、一盞油燈
    bgGradient(ctx, '#1a1614', '#2a2420');
    for (let y = 0; y < 160; y += 12) { const off = (y / 12) % 2 ? 16 : 0; for (let x = -off; x < BG_W; x += 32) px(ctx, shade('#3a322c', (rand() - 0.5) * 0.25), x + 1, y + 1, 30, 10); }
    for (const [x, y, w, h] of [[20, 110, 60, 50], [80, 125, 40, 35], [260, 105, 70, 55], [300, 80, 40, 25]]) { px(ctx, '#5a4030', x, y, w, h); px(ctx, '#6a4e3a', x, y, w, 3); px(ctx, '#4a3426', x + w / 2 - 1, y, 2, h); }
    bgLamp(ctx, 180, 70);
    px(ctx, '#3a3632', 0, 160, BG_W, 90);
    for (let y = 160; y < BG_H; y += 11) for (let x = (y / 11) % 2 ? 0 : 15; x < BG_W; x += 30) px(ctx, '#423e38', x, y, 28, 9);
  },
  night_carriage: (ctx, rand) => { // 夜車車廂：一排車窗、行李架、兩側座椅
    bgGradient(ctx, '#2a2422', '#3a302c');
    px(ctx, '#4a3c34', 0, 20, BG_W, 6);
    for (let x = 14; x < BG_W; x += 68) {
      px(ctx, '#15171c', x, 40, 50, 60); px(ctx, '#2c3646', x + 2, 42, 46, 56);
      px(ctx, 'rgba(216,236,246,0.12)', x + 6, 46, 10, 48);
      if (rand() < 0.6) px(ctx, '#f0a848', x + 30 + Math.floor(rand() * 10), 70 + Math.floor(rand() * 20), 2, 2); // 遠處的燈
    }
    px(ctx, '#5a4a40', 0, 108, BG_W, 4);
    for (let x = 0; x < BG_W; x += 60) { px(ctx, '#6a2e2a', x + 4, 118, 50, 34); px(ctx, '#7f3a34', x + 6, 120, 46, 6); }
    px(ctx, '#3a3230', 0, 152, BG_W, 98);
    for (let y = 152; y < BG_H; y += 10) px(ctx, '#332c2a', 0, y, BG_W, 1);
    bgFog(ctx, rand, 150, 240, 6, 0.12);
  },
  cinder_alley: (ctx, rand) => { // 工業區的巷子：磚牆、煙囪、一盞路燈
    bgGradient(ctx, '#1a1c22', '#2c2a2a', 150);
    for (const [x, w, h] of [[20, 24, 120], [110, 18, 140], [250, 26, 110], [320, 20, 130]]) {
      px(ctx, '#2a2420', x, 150 - h, w, h); px(ctx, '#3a302a', x, 150 - h, w, 4);
      for (let i = 0; i < 4; i++) px(ctx, 'rgba(60,60,64,0.35)', x - 6 + rand() * 10, 150 - h - 14 - i * 12, 18 + i * 6, 10);
    }
    for (let y = 60; y < 150; y += 10) {
      const off = (y / 10) % 2 ? 14 : 0;
      for (let x = -off; x < BG_W; x += 28) if (rand() < 0.5) px(ctx, shade('#3e302a', (rand() - 0.5) * 0.2), x + 1, y + 1, 26, 8);
    }
    bgLamp(ctx, 190, 80);
    px(ctx, '#3a3836', 0, 150, BG_W, 100);
    for (let y = 150; y < BG_H; y += 9) for (let x = (y / 9) % 2 ? 0 : 12; x < BG_W; x += 24) px(ctx, '#45423e', x, y, 22, 7);
    bgFog(ctx, rand, 120, 230, 10, 0.16);
  },
  cinder_station: (ctx, rand) => { // 高架月台：鐵欄杆、鐵軌往遠處延伸、灰色的天
    bgGradient(ctx, '#4a5058', '#6a6e72', 150);
    for (let i = 0; i < 8; i++) px(ctx, 'rgba(90,90,96,0.35)', rand() * BG_W, 20 + rand() * 60, 60 + rand() * 60, 8);
    px(ctx, '#3a3c40', 0, 110, BG_W, 10);
    for (let x = 0; x < BG_W; x += 18) px(ctx, '#2a2e38', x, 96, 3, 24);
    px(ctx, '#2a2e38', 0, 96, BG_W, 3);
    px(ctx, '#5c5f63', 0, 150, BG_W, 100);
    for (let y = 150; y < BG_H; y += 12) px(ctx, '#53565a', 0, y, BG_W, 1);
    px(ctx, '#4c4a48', 0, 120, BG_W, 30);
    for (let x = 0; x < BG_W; x += 14) px(ctx, '#3a3836', x, 122, 8, 26);
    px(ctx, '#9aa4ae', 0, 126, BG_W, 2); px(ctx, '#9aa4ae', 0, 142, BG_W, 2);
    bgLamp(ctx, 60, 70); bgLamp(ctx, 300, 70);
  },
  shift_hall: (ctx, rand) => { // 工廠改建的會堂：高窗、一排排長椅、講台
    bgGradient(ctx, '#22201e', '#2e2a26');
    for (let x = 30; x < BG_W; x += 80) { px(ctx, '#15171c', x, 20, 30, 50); px(ctx, '#3e4c63', x + 2, 22, 26, 46); px(ctx, 'rgba(216,236,246,0.1)', x + 4, 24, 6, 42); }
    px(ctx, '#4a3e34', 120, 80, 120, 30); px(ctx, '#5a4a3e', 120, 80, 120, 4); // 講台
    for (let y = 130; y < 200; y += 22) for (let x = 10; x < BG_W; x += 90) { px(ctx, '#5a4030', x, y, 70, 6); px(ctx, '#4a3426', x, y + 6, 70, 10); }
    px(ctx, '#3a3028', 0, 200, BG_W, 50);
    for (let y = 200; y < BG_H; y += 8) px(ctx, '#332a24', 0, y, BG_W, 1);
    bgLamp(ctx, 180, 50);
    bgFog(ctx, rand, 100, 200, 5, 0.1);
  },
  training_room: (ctx, rand) => {
    bgGradient(ctx, '#1d1a1a', '#2a2420');
    // 磚牆
    for (let y = 0; y < 150; y += 10) {
      const off = (y / 10) % 2 ? 14 : 0;
      for (let x = -off; x < BG_W; x += 28) px(ctx, shade('#4a3a34', (rand() - 0.5) * 0.2), x + 1, y + 1, 26, 8);
    }
    px(ctx, 'rgba(0,0,0,0.35)', 0, 0, BG_W, 150);
    bgLamp(ctx, 70, 60); bgLamp(ctx, 290, 60);
    // 木人樁與武器架
    px(ctx, '#5a4030', 30, 92, 12, 58); px(ctx, '#5a4030', 18, 104, 36, 6); px(ctx, '#a9b6c2', 30, 120, 12, 3);
    px(ctx, '#3b302a', 300, 96, 44, 4); px(ctx, '#3b302a', 300, 132, 44, 4);
    for (const x of [306, 316, 326, 336]) px(ctx, x % 20 ? '#9a7350' : '#a9b6c2', x, 86, 3, 60);
    // 地板與軟墊
    px(ctx, '#4a3e32', 0, 150, BG_W, 100);
    for (let y = 150; y < BG_H; y += 8) px(ctx, '#3a3028', 0, y, BG_W, 1);
    px(ctx, '#6a5f4a', 40, 170, 280, 70); px(ctx, '#7a6e57', 40, 170, 280, 2); px(ctx, '#544a3a', 180, 170, 2, 70);
  },
  dock: (ctx, rand) => {
    bgGradient(ctx, '#2a3340', '#55606c', 150);
    // 遠方的起重機剪影
    ctx.fillStyle = '#1f2630';
    ctx.fillRect(40, 30, 8, 120); ctx.fillRect(40, 30, 120, 6); ctx.fillRect(150, 36, 2, 50);
    ctx.fillRect(250, 50, 6, 100); ctx.fillRect(220, 50, 110, 5);
    for (let i = 0; i < 8; i++) ctx.fillRect(48 + i * 14, 36 + (i % 2) * 2, 2, 8);
    // 河面
    px(ctx, '#2f4250', 0, 110, BG_W, 40);
    for (let i = 0; i < 40; i++) px(ctx, 'rgba(160,190,210,0.35)', Math.floor(rand() * BG_W), 112 + Math.floor(rand() * 36), 6 + Math.floor(rand() * 10), 1);
    // 碼頭木板
    px(ctx, '#4a3c2c', 0, 150, BG_W, 100);
    for (let x = 0; x < BG_W; x += 20) { px(ctx, shade('#6b5840', (rand() - 0.5) * 0.2), x, 150, 19, 100); px(ctx, '#2a2420', x + 9, 160, 2, 2); }
    px(ctx, '#3a3d44', 20, 140, 18, 22); px(ctx, '#55595f', 20, 140, 18, 4);
    bgLamp(ctx, 320, 96);
    bgFog(ctx, rand, 60, 200, 22, 0.22);
  },
  warehouse: (ctx, rand) => {
    bgGradient(ctx, '#15181d', '#262a30');
    for (let x = 0; x < BG_W; x += 8) { px(ctx, '#33363d', x, 0, 4, 150); px(ctx, '#2a2c32', x + 4, 0, 4, 150); }
    px(ctx, 'rgba(0,0,0,0.3)', 0, 0, BG_W, 150);
    bgLamp(ctx, 180, 40);
    // 木箱堆
    const crate = (x, y, w, h) => {
      px(ctx, '#4a3a28', x, y, w, h); px(ctx, '#7b6040', x + 2, y + 2, w - 4, h - 4);
      px(ctx, '#5a4630', x + 2, y + h / 2, w - 4, 2); px(ctx, '#8a7050', x + 2, y + 2, w - 4, 2);
    };
    crate(10, 100, 50, 50); crate(20, 60, 40, 40); crate(300, 96, 54, 54); crate(310, 56, 36, 40); crate(250, 118, 34, 32);
    px(ctx, '#4c4f54', 0, 150, BG_W, 100);
    for (let i = 0; i < 90; i++) px(ctx, shade('#5c5f63', (rand() - 0.5) * 0.3), Math.floor(rand() * BG_W), 150 + Math.floor(rand() * 100), 3, 2);
    bgFog(ctx, rand, 140, 240, 14, 0.18);
  },
  // ---- M5 ----
  uptown_night: (ctx, rand) => {
    bgGradient(ctx, '#151a26', '#3a4250', 150);
    // 白石街的屋頂與禮拜堂尖塔剪影
    ctx.fillStyle = '#232a36';
    for (const [x, w, h] of [[0, 70, 80], [66, 60, 100], [190, 70, 90], [256, 104, 74]]) ctx.fillRect(x, 150 - h, w, h);
    ctx.fillRect(140, 40, 34, 110); ctx.beginPath(); ctx.moveTo(136, 40); ctx.lineTo(157, 4); ctx.lineTo(178, 40); ctx.fill();
    px(ctx, '#3a3f4c', 152, 56, 10, 14); // 鐘樓的窗
    for (let i = 0; i < 14; i++) {
      const x = [10, 30, 80, 100, 200, 225, 270, 300, 330][i % 9] + (i > 8 ? 8 : 0);
      const y = 84 + (i % 3) * 18;
      px(ctx, rand() < 0.35 ? 'rgba(240,168,72,0.8)' : '#1a1f28', x, y, 7, 9);
    }
    // 石板路
    px(ctx, '#4a4f58', 0, 150, BG_W, 100);
    for (let y = 152; y < BG_H; y += 10) {
      const off = ((y - 152) / 10) % 2 ? 12 : 0;
      for (let x = -off; x < BG_W; x += 24) px(ctx, shade('#5a6070', (rand() - 0.5) * 0.25), x + 1, y, 22, 8);
    }
    bgLamp(ctx, 46, 112); bgLamp(ctx, 314, 112);
    px(ctx, '#20242c', 45, 112, 3, 40); px(ctx, '#20242c', 313, 112, 3, 40);
    bgFog(ctx, rand, 110, 230, 18, 0.2);
  },
  chapel: (ctx, rand) => {
    bgGradient(ctx, '#1c1a22', '#2c2834', 150);
    // 尖拱彩繪玻璃窗：投下彩色的光
    const panes = ['#7a6aa0', '#3e4c8a', '#d0a050', '#8a3b4e', '#4f7a6a'];
    for (const wx of [30, 140, 250]) {
      px(ctx, '#121018', wx, 22, 80, 100);
      ctx.fillStyle = '#121018'; ctx.beginPath(); ctx.moveTo(wx, 22); ctx.lineTo(wx + 40, 0); ctx.lineTo(wx + 80, 22); ctx.fill();
      for (let y = 0; y < 8; y++) for (let x = 0; x < 6; x++) px(ctx, panes[(x * 3 + y + wx) % panes.length], wx + 5 + x * 12, 26 + y * 12, 10, 10);
      px(ctx, 'rgba(244,241,232,0.55)', wx + 33, 40, 14, 14);
      const g = ctx.createLinearGradient(0, 120, 0, 250);
      g.addColorStop(0, 'rgba(122,106,160,0.28)'); g.addColorStop(1, 'rgba(122,106,160,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(wx, 122); ctx.lineTo(wx + 80, 122); ctx.lineTo(wx + 100, 250); ctx.lineTo(wx - 20, 250); ctx.fill();
    }
    // 地板與長椅
    px(ctx, '#3a3640', 0, 150, BG_W, 100);
    for (let y = 150; y < BG_H; y += 16) for (let x = ((y / 16) % 2) * 16; x < BG_W; x += 32) px(ctx, '#46424e', x, y, 16, 16);
    for (const y of [176, 214]) for (const x of [10, 220]) {
      px(ctx, '#3a2a20', x, y, 130, 14); px(ctx, '#6a4c38', x, y, 130, 4); px(ctx, '#2a1c14', x, y + 14, 6, 8); px(ctx, '#2a1c14', x + 124, y + 14, 6, 8);
    }
    // 燭台
    for (const x of [16, 344]) { px(ctx, '#2a2e38', x - 1, 120, 3, 30); px(ctx, '#f4f1e8', x - 2, 112, 5, 8); bgLamp(ctx, x, 108); }
    bgFog(ctx, rand, 140, 240, 8, 0.12);
  },
  sewer: (ctx, rand) => {
    bgGradient(ctx, '#0f1412', '#1e2624');
    // 磚造拱頂
    for (let y = 0; y < 150; y += 10) {
      const off = (y / 10) % 2 ? 14 : 0;
      for (let x = -off; x < BG_W; x += 28) px(ctx, shade('#2e3330', (rand() - 0.5) * 0.25), x + 1, y + 1, 26, 8);
    }
    ctx.fillStyle = '#0a0d0c';
    ctx.beginPath(); ctx.ellipse(180, 150, 110, 120, 0, Math.PI, 0); ctx.fill(); // 隧道深處
    for (let i = 0; i < 10; i++) px(ctx, 'rgba(95,127,74,0.4)', Math.floor(rand() * BG_W), 100 + Math.floor(rand() * 40), 10, 3);
    // 兩側走道與中間的污水渠
    px(ctx, '#3f443c', 0, 150, BG_W, 100);
    px(ctx, '#1f2e2c', 70, 150, 220, 100);
    for (let i = 0; i < 40; i++) px(ctx, 'rgba(140,170,160,0.3)', 70 + Math.floor(rand() * 210), 152 + Math.floor(rand() * 96), 6 + Math.floor(rand() * 10), 1);
    px(ctx, '#5a6058', 66, 150, 4, 100); px(ctx, '#5a6058', 290, 150, 4, 100);
    for (let i = 0; i < 12; i++) px(ctx, 'rgba(160,190,180,0.45)', 20 + Math.floor(rand() * 320), Math.floor(rand() * 140), 1, 4); // 滴水
    bgLamp(ctx, 30, 100);
    bgFog(ctx, rand, 140, 240, 12, 0.12);
  },
  clockmaker_lane: (ctx, rand) => {
    bgGradient(ctx, '#1d2028', '#4a505a', 150);
    // 窄巷兩側的鐘錶行
    ctx.fillStyle = '#262a32';
    ctx.fillRect(0, 10, 90, 140); ctx.fillRect(270, 10, 90, 140);
    for (const [x, y] of [[66, 50], [294, 60]]) { // 掛在店門口的小鐘招牌
      px(ctx, '#20242c', x, y - 10, 2, 10);
      ctx.fillStyle = '#a08040'; ctx.beginPath(); ctx.arc(x + 1, y + 8, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e8e2d4'; ctx.beginPath(); ctx.arc(x + 1, y + 8, 7, 0, Math.PI * 2); ctx.fill();
      px(ctx, '#15171c', x, y + 3, 2, 6);
    }
    px(ctx, 'rgba(240,168,72,0.6)', 20, 90, 30, 24); px(ctx, '#15171c', 34, 90, 2, 24);
    // 巷底停了的大鐘
    px(ctx, '#3a3d44', 166, 70, 28, 80);
    ctx.fillStyle = '#8a7c5c'; ctx.beginPath(); ctx.arc(180, 60, 30, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d8d2c2'; ctx.beginPath(); ctx.arc(180, 60, 25, 0, Math.PI * 2); ctx.fill();
    px(ctx, '#15171c', 179, 42, 2, 18); px(ctx, '#15171c', 180, 59, 14, 2);
    ctx.strokeStyle = '#8a8f96'; ctx.beginPath(); ctx.moveTo(164, 48); ctx.lineTo(186, 70); ctx.lineTo(196, 52); ctx.stroke(); // 裂開的玻璃
    px(ctx, '#4a4f58', 0, 150, BG_W, 100);
    for (let i = 0; i < 80; i++) px(ctx, shade('#5a6070', (rand() - 0.5) * 0.3), Math.floor(rand() * BG_W), 150 + Math.floor(rand() * 100), 4, 2);
    bgFog(ctx, rand, 30, 240, 30, 0.26); // 這條巷子的霧最濃
  },
  harbor_night: (ctx, rand) => {
    bgGradient(ctx, '#0e131c', '#25303c', 130);
    // 停泊的船與桅杆剪影
    ctx.fillStyle = '#141a22';
    ctx.fillRect(20, 96, 120, 20); ctx.fillRect(60, 30, 3, 66); ctx.fillRect(100, 44, 3, 52);
    ctx.fillRect(220, 104, 100, 14); ctx.fillRect(260, 50, 3, 54);
    // 遠方不亮的燈塔
    ctx.fillRect(330, 60, 10, 50); ctx.fillRect(327, 54, 16, 8);
    px(ctx, '#22343a', 0, 110, BG_W, 40);
    for (let i = 0; i < 40; i++) px(ctx, 'rgba(150,180,200,0.3)', Math.floor(rand() * BG_W), 112 + Math.floor(rand() * 36), 6 + Math.floor(rand() * 10), 1);
    // 碼頭石岸
    px(ctx, '#4a4f58', 0, 150, BG_W, 100);
    for (let x = 0; x < BG_W; x += 30) px(ctx, shade('#5c6064', (rand() - 0.5) * 0.2), x + 1, 151, 28, 14);
    px(ctx, '#3a3d44', 300, 140, 16, 20); px(ctx, '#55595f', 300, 140, 16, 4);
    bgLamp(ctx, 40, 120);
    bgFog(ctx, rand, 70, 220, 26, 0.24);
  },
  breakwater: (ctx, rand) => {
    bgGradient(ctx, '#10161e', '#2a3542', 140);
    // 海面與打上來的浪
    px(ctx, '#1c2a32', 0, 90, BG_W, 160);
    for (let i = 0; i < 60; i++) px(ctx, 'rgba(160,190,200,0.28)', Math.floor(rand() * BG_W), 92 + Math.floor(rand() * 150), 8 + Math.floor(rand() * 12), 1);
    // 往遠方延伸的沉堤，盡頭是燈塔
    ctx.fillStyle = '#5b6168'; ctx.beginPath(); ctx.moveTo(60, 250); ctx.lineTo(300, 250); ctx.lineTo(196, 110); ctx.lineTo(176, 110); ctx.fill();
    for (let y = 120; y < 250; y += 14) { const w = (y - 110) * 0.85; px(ctx, '#3f454c', 186 - w, y, w * 2, 2); }
    ctx.fillStyle = '#20262e'; ctx.fillRect(180, 40, 12, 70); ctx.fillRect(176, 32, 20, 10);
    for (let i = 0; i < 18; i++) { // 打上堤岸的浪花
      const side = rand() < 0.5 ? -1 : 1;
      const y = 120 + rand() * 120;
      const x = 186 + side * ((y - 110) * 0.85 + 2);
      px(ctx, 'rgba(233,239,233,0.75)', x - 4, y, 8, 2);
    }
    bgFog(ctx, rand, 40, 200, 22, 0.24);
  },
  lighthouse: (ctx, rand) => {
    bgGradient(ctx, '#15181e', '#2a2e36');
    // 彎曲的石牆
    for (let y = 0; y < 160; y += 12) {
      const off = (y / 12) % 2 ? 18 : 0;
      for (let x = -off; x < BG_W; x += 36) {
        const center = 1 - Math.abs(x + 18 - 180) / 220;
        px(ctx, shade('#3a3f47', (rand() - 0.5) * 0.15 + center * 0.15 - 0.1), x + 1, y + 1, 34, 10);
      }
    }
    px(ctx, '#0d0f13', 172, 36, 16, 56); px(ctx, 'rgba(191,224,232,0.25)', 174, 40, 4, 48); // 窗縫
    // 螺旋樓梯
    for (let i = 0; i < 8; i++) px(ctx, shade('#6a6156', -i * 0.06), 250 + i * 10, 150 - i * 18, 60, 6);
    px(ctx, '#2a2e38', 300, 0, 6, 160);
    px(ctx, '#4c4944', 0, 150, BG_W, 100);
    for (let x = 0; x < BG_W; x += 18) px(ctx, '#3a3834', x, 150, 1, 100);
    bgLamp(ctx, 60, 90);
    bgFog(ctx, rand, 150, 240, 10, 0.14);
  },
  lighthouse_top: (ctx, rand) => {
    // 燈室：玻璃外是霧夜與翻湧的海
    bgGradient(ctx, '#0b0f16', '#22303a', 170);
    for (let i = 0; i < 30; i++) px(ctx, 'rgba(160,190,200,0.22)', Math.floor(rand() * BG_W), 120 + Math.floor(rand() * 50), 10 + Math.floor(rand() * 16), 1);
    for (let x = 0; x <= BG_W; x += 60) px(ctx, '#1a1e26', x - 2, 0, 5, 170); // 窗框
    px(ctx, '#1a1e26', 0, 18, BG_W, 4);
    // 巨大的燈鏡：冷光
    const g = ctx.createRadialGradient(180, 30, 4, 180, 30, 80);
    g.addColorStop(0, 'rgba(191,224,232,0.55)'); g.addColorStop(1, 'rgba(191,224,232,0)');
    ctx.fillStyle = g; ctx.fillRect(90, 0, 180, 170);
    for (let i = 0; i < 4; i++) px(ctx, shade('#9fb3bd', -0.3 + i * 0.12), 160 + i * 4, 4 + i * 4, 40 - i * 8, 48 - i * 8);
    px(ctx, '#e8f4f8', 177, 24, 6, 10);
    // 鐵欄杆與鐵板地
    px(ctx, '#3a3f47', 0, 166, BG_W, 4);
    for (let x = 4; x < BG_W; x += 16) px(ctx, '#3a3f47', x, 150, 3, 20);
    px(ctx, '#3a3f47', 0, 150, BG_W, 3);
    px(ctx, '#33363d', 0, 170, BG_W, 80);
    for (let x = 0; x < BG_W; x += 40) for (let y = 172; y < BG_H; y += 26) { px(ctx, '#2a2c32', x, y, 40, 1); px(ctx, '#6f7e8c', x + 3, y + 3, 1, 1); }
    bgFog(ctx, rand, 20, 240, 26, 0.22);
  },
  // ---- 第三部 ----
  name_hall: (ctx, rand) => { // 銘名廳（銘名之夜）：灰白的石牆、點滿的壁燈、一排窄鏡子、正中央的名碑
    bgGradient(ctx, '#1a1816', '#3a3430', 150);
    // 石牆：大塊方石，越往上越暗
    for (let y = 0; y < 150; y += 18) {
      const off = (y / 18) % 2 ? 24 : 0;
      for (let x = -off; x < BG_W; x += 48) px(ctx, shade('#55504a', (rand() - 0.5) * 0.16 - (150 - y) / 600), x + 1, y + 1, 46, 16);
    }
    // 一排窄鏡子：都朝著正中央（名碑的位置不放）
    for (const x of [22, 70, 118, 234, 282, 330]) {
      px(ctx, '#2a2e38', x - 5, 50, 10, 38);
      px(ctx, '#4f6470', x - 3, 52, 6, 34);
      px(ctx, 'rgba(191,224,232,0.45)', x - 2, 54, 1, 30);
      px(ctx, '#ffd870', x + 1, 66, 1, 2); // 照出來的燈火
    }
    // 點滿的壁燈：上下兩排
    const lamp = (x, y) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, 18);
      g.addColorStop(0, 'rgba(240,168,72,0.42)'); g.addColorStop(1, 'rgba(240,168,72,0)');
      ctx.fillStyle = g; ctx.fillRect(x - 18, y - 18, 36, 36);
      px(ctx, '#2a2e38', x - 3, y + 6, 6, 2); px(ctx, '#2a2e38', x - 1, y + 8, 2, 3); // 鐵托架
      px(ctx, '#f4f1e8', x - 1, y + 1, 2, 5);
      px(ctx, '#f0a848', x - 1, y - 3, 2, 4); px(ctx, '#fff0cc', x, y - 2, 1, 2);
    };
    for (let x = 10; x < BG_W; x += 24) { lamp(x, 30); lamp(x + 12, 112); }
    // 整個廳被燈照得暖
    const warm = ctx.createRadialGradient(180, 90, 10, 180, 90, 220);
    warm.addColorStop(0, 'rgba(240,168,72,0.16)'); warm.addColorStop(1, 'rgba(240,168,72,0)');
    ctx.fillStyle = warm; ctx.fillRect(0, 0, BG_W, 150);
    // 地板：大塊石板
    px(ctx, '#3e3a36', 0, 150, BG_W, 100);
    for (let y = 150; y < BG_H; y += 14) {
      const off = ((y - 150) / 14) % 2 ? 20 : 0;
      for (let x = -off; x < BG_W; x += 40) px(ctx, shade('#4c4842', (rand() - 0.5) * 0.14), x + 1, y + 1, 38, 12);
    }
    const pool = ctx.createRadialGradient(180, 158, 4, 180, 158, 120);
    pool.addColorStop(0, 'rgba(240,168,72,0.22)'); pool.addColorStop(1, 'rgba(240,168,72,0)');
    ctx.fillStyle = pool; ctx.fillRect(60, 120, 240, 130);
    // 名碑：灰白的石碑、圓頂，底下兩層石座
    px(ctx, '#2c2a28', 136, 146, 88, 10); px(ctx, '#5a5650', 138, 144, 84, 4);
    px(ctx, '#3a3734', 146, 138, 68, 8); px(ctx, '#6a665e', 146, 138, 68, 2);
    ctx.fillStyle = '#a9a7a0'; ctx.beginPath(); ctx.moveTo(154, 138); ctx.lineTo(154, 36); ctx.arc(180, 36, 26, Math.PI, 0); ctx.lineTo(206, 138); ctx.fill();
    px(ctx, '#c8c6be', 156, 36, 4, 102); // 受光的左緣
    px(ctx, '#7d7b76', 201, 36, 5, 102); // 背光的右緣
    // 刻痕：一個名字被刻刀劃開，墨一層一層抹進去（抹過的地方一片灰）
    for (const [x, y, w, h] of [[164, 56, 30, 22], [160, 60, 8, 12], [192, 58, 8, 14], [170, 52, 14, 4], [168, 78, 20, 4]]) px(ctx, 'rgba(21,23,28,0.2)', x, y, w, h);
    for (const [x, w] of [[166, 6], [174, 4], [180, 9], [191, 4]]) px(ctx, '#15171c', x, 64, w, 3);
    px(ctx, '#15171c', 168, 58, 2, 9); px(ctx, '#15171c', 183, 59, 2, 8); px(ctx, '#15171c', 192, 60, 2, 7);
    px(ctx, '#15171c', 175, 67, 1, 4); px(ctx, '#15171c', 186, 67, 1, 3); // 墨滲出刻痕一點點
    // 碑腳下的墨漬
    for (let i = 0; i < 5; i++) px(ctx, 'rgba(12,20,24,0.55)', 150 + Math.floor(rand() * 60), 158 + Math.floor(rand() * 16), 3 + Math.floor(rand() * 4), 2);
    bgFog(ctx, rand, 120, 240, 6, 0.08);
  },
  // ---- 第四部 ----
  // ---- 第七章（p4_chapter7） ----
  seabed_deep: (ctx, rand) => { // 港底最深處的夜：退到最遠的泥地，一排沒有火的黑燈從左前方往右後方排到深水邊，深水裡斜著一艘船的船頭，船頭一盞暖黃的小燈
    bgGradient(ctx, '#0a0e15', '#1e2832', 150); // 夜空，靠水的地方透一點灰
    px(ctx, '#16222a', 0, 112, BG_W, 28); // 遠處的深水
    for (let i = 0; i < 30; i++) px(ctx, 'rgba(138,164,176,0.22)', Math.floor(rand() * BG_W), 114 + Math.floor(rand() * 24), 6 + Math.floor(rand() * 10), 1); // 深水上的微光
    ctx.fillStyle = '#141a20'; // 船頭：斜斜沒進右邊的深水裡
    ctx.beginPath(); ctx.moveTo(266, 134); ctx.lineTo(352, 134); ctx.lineTo(342, 98); ctx.lineTo(300, 112); ctx.fill();
    px(ctx, '#1d242c', 337, 58, 3, 42); // 船頭的短桅
    const g = ctx.createRadialGradient(339, 90, 0, 339, 90, 34); // 船燈的光
    g.addColorStop(0, 'rgba(255,216,112,0.55)');
    g.addColorStop(1, 'rgba(255,216,112,0)');
    ctx.fillStyle = g;
    ctx.fillRect(305, 56, 68, 68);
    px(ctx, '#2a2e38', 335, 84, 9, 11); // 燈罩的鐵框
    px(ctx, '#ffd870', 337, 86, 5, 7); // 火
    px(ctx, '#fff0cc', 338, 88, 3, 3);
    for (let i = 0; i < 6; i++) px(ctx, 'rgba(255,216,112,0.25)', 326 + Math.floor(rand() * 20), 136 + i * 3, 10 + Math.floor(rand() * 10), 1); // 水面上的倒影
    px(ctx, '#3d352b', 0, 138, BG_W, 112); // 退到最遠的泥地
    for (let i = 0; i < 70; i++) px(ctx, shade('#4b4236', (rand() - 0.5) * 0.4), Math.floor(rand() * BG_W), 140 + Math.floor(rand() * 110), 10 + Math.floor(rand() * 26), 2); // 水退時拖出來的淺紋
    for (let i = 0; i < 10; i++) px(ctx, 'rgba(138,164,176,0.3)', Math.floor(rand() * BG_W), 150 + Math.floor(rand() * 90), 12 + Math.floor(rand() * 18), 2); // 積水的小窪
    for (let i = 0; i < 9; i++) { // 一排黑燈：從左前方往右後方，越遠越小，一直排到深水邊（沒有火，燈罩裡是黑水）
      const t = i / 8; const x = Math.round(30 + t * 250); const base = Math.round(236 - t * 96); const s = 1 - t * 0.7;
      px(ctx, '#15171c', x, Math.round(base - 40 * s), Math.max(1, Math.round(3 * s)), Math.round(40 * s)); // 燈柱
      px(ctx, '#2a2e38', Math.round(x - 8 * s), Math.round(base - 62 * s), Math.round(18 * s), Math.round(22 * s)); // 燈罩的鐵框
      px(ctx, '#0c1418', Math.round(x - 6 * s), Math.round(base - 60 * s), Math.round(14 * s), Math.round(18 * s)); // 黑水
    }
    bgFog(ctx, rand, 100, 230, 24, 0.2);
  },
};

function paintBg(ctx, id) {
  const rand = rng(`bg:${id}`);
  const painter = BG_PAINTERS[id];
  if (painter) { painter(ctx, rand); return; }
  bgGradient(ctx, '#1a1f28', '#2a303a');
  bgFog(ctx, rand, 40, 220, 16);
}

/** 資料裡出現的所有 sprite／tile／戰鬥背景名稱。 */
export function artNames(data) {
  const sprites = new Set();
  const locked = new Set();
  for (const map of data?.maps ?? []) {
    for (const o of map.objects ?? []) {
      if (typeof o.sprite !== 'string') continue;
      sprites.add(o.sprite);
      if (o.lock) locked.add(o.sprite);
    }
  }
  const battleSprites = new Set();
  for (const c of [...(data?.characters ?? []), ...(data?.enemies ?? [])]) {
    const name = typeof c?.sprite === 'string' ? c.sprite : c?.id;
    if (typeof name === 'string') { sprites.add(name); battleSprites.add(name); }
  }
  // 夢客的頭像（自由交談畫面）
  for (const ch of data?.story ?? []) {
    for (const g of Array.isArray(ch?.guests) ? ch.guests : []) if (typeof g?.sprite === 'string') sprites.add(g.sprite);
  }
  const bgs = new Set((data?.encounters ?? []).map((e) => e?.bg).filter((b) => typeof b === 'string'));
  const tiles = new Set((data?.tiles ?? []).map((t) => t?.id).filter((t) => typeof t === 'string'));
  return { sprites, locked, battleSprites, bgs, tiles };
}

/**
 * 美術覆蓋檢查：資料裡出現、但沒有專屬畫法（會退回通用圖）的名稱。E2E 斷言全部為空。
 * 打開的門沒有專屬圖時用通用門洞，不算缺。
 */
export function artReport(data) {
  const n = artNames(data);
  return {
    sprites: [...n.sprites].filter((x) => !Object.hasOwn(ICONS, x)).sort(),
    tiles: [...n.tiles].filter((x) => !Object.hasOwn(TILE_PAINTERS, x)).sort(),
    bgs: [...n.bgs].filter((x) => !Object.hasOwn(BG_PAINTERS, x)).sort(),
    counts: { sprites: n.sprites.size, tiles: n.tiles.size, bgs: n.bgs.size },
  };
}

/**
 * 點陣格式檢查（測試用）：地圖點陣必須是 12×12、Boss 戰鬥點陣 24×24，字元只能是「.」或色盤裡有的代號。
 * 回傳問題清單，空陣列＝全部正常。
 */
export function artLint() {
  const problems = [];
  const check = (set, label, n) => {
    for (const [name, rows] of Object.entries(set)) {
      if (!Array.isArray(rows) || rows.length !== n) { problems.push(`${label} ${name}：列數 ${rows?.length}，應為 ${n}`); continue; }
      rows.forEach((row, y) => {
        if (row.length !== n) problems.push(`${label} ${name} 第 ${y} 列長度 ${row.length}，應為 ${n}`);
        for (const ch of row) if (ch !== '.' && !Object.hasOwn(PAL, ch)) problems.push(`${label} ${name} 第 ${y} 列有未定義的顏色代號「${ch}」`);
      });
    }
  };
  check(ICONS, '點陣', 12);
  check(BATTLE_ICONS, 'Boss 立繪', 24);
  for (const name of Object.keys(BATTLE_ICONS)) if (!Object.hasOwn(ICONS, name)) problems.push(`Boss 立繪 ${name} 沒有對應的 12×12 點陣`);
  for (const name of Object.keys(BATTLE_ICONS)) if (battleSpriteSize(name) % 24 !== 0) problems.push(`Boss 立繪 ${name} 的尺寸 ${battleSpriteSize(name)} 不是 24 的倍數（像素會糊）`);
  return problems;
}

/** 畫一張走路圖（72×128：3 格 × 4 方向）。 */
function paintWalker(scene, name) {
  const w = DOLL_W * DOLL_FRAMES;
  const { tex, ctx } = makeCanvas(scene, walkKey(name), w, DOLL_H * DOLL_DIRS.length);
  const img = ctx.createImageData(w, DOLL_H * DOLL_DIRS.length); // 一次寫入整張（逐點 fillRect 太慢）
  DOLL_DIRS.forEach((dir, row) => {
    for (let f = 0; f < DOLL_FRAMES; f++) {
      const ox = f * DOLL_W;
      const oy = row * DOLL_H;
      dollPixels(DOLL_CAST[name], dir, f).forEach((line, y) => line.forEach((c, x) => {
        if (!c) return;
        const n = parseInt(c.slice(1), 16);
        const i = ((oy + y) * w + ox + x) * 4;
        img.data[i] = n >> 16; img.data[i + 1] = (n >> 8) & 255; img.data[i + 2] = n & 255; img.data[i + 3] = 255;
      }));
      tex.add(walkFrameName(dir, f), 0, ox, oy, DOLL_W, DOLL_H);
    }
  });
  ctx.putImageData(img, 0, 0);
  tex.refresh();
}

const failedWalkers = new Set(); // 產生失敗過的不再重試（每次進地圖都重畫、重印錯誤沒有意義）
/** 走路圖還沒產生就產生；回傳這個名稱能不能用走路圖（沒有設定、或產生失敗過的回傳 false）。 */
export function ensureWalker(scene, name) {
  if (!hasWalker(name) || failedWalkers.has(name)) return false;
  if (scene.textures.exists(walkKey(name))) return true;
  try {
    paintWalker(scene, name);
    return true;
  } catch (err) {
    // 進地圖時才產生，出錯不能讓整張地圖建到一半：這個 NPC 退回舊的物件圖
    failedWalkers.add(name);
    console.error(`走路圖「${name}」產生失敗，改用物件圖`, err);
    if (scene.textures.exists(walkKey(name))) scene.textures.remove(walkKey(name));
    return false;
  }
}

/** 產生全部貼圖。 */
export function generateTextures(scene, data) {
  for (const tile of data.tiles ?? []) {
    const { tex, ctx } = makeCanvas(scene, tileKey(tile.id), S, S);
    paintTile(ctx, tile);
    tex.refresh();
  }
  const { sprites, locked: lockedSprites, battleSprites, bgs } = artNames(data);
  sprites.add('unknown');
  for (const name of sprites) {
    const { tex, ctx } = makeCanvas(scene, spriteKey(name), S, S);
    paintIcon(ctx, ICONS[name] ?? ICONS.unknown);
    tex.refresh();
  }
  for (const name of lockedSprites) {
    const { tex, ctx } = makeCanvas(scene, spriteKey(name, true), S, S);
    const open = ICONS[`${name}__open`];
    if (open) paintIcon(ctx, open); else paintGenericOpen(ctx);
    tex.refresh();
  }
  for (const name of battleSprites) {
    const size = battleSpriteSize(name);
    const { tex, ctx } = makeCanvas(scene, battleSpriteKey(name), size, size);
    if (Object.hasOwn(BATTLE_FX, name)) BATTLE_FX[name](ctx, size);
    const rows = (Object.hasOwn(BATTLE_ICONS, name) && BATTLE_ICONS[name]) || ICONS[name] || ICONS.unknown;
    paintIcon(ctx, rows, size / rows.length);
    tex.refresh();
  }
  for (const id of bgs) {
    const { tex, ctx } = makeCanvas(scene, bgKey(id), BG_W, BG_H);
    paintBg(ctx, id);
    tex.refresh();
  }
  {
    const { tex, ctx } = makeCanvas(scene, bgKey('__default'), BG_W, BG_H);
    paintBg(ctx, '__default');
    tex.refresh();
  }
  // 走路角色：開機只產生主角；NPC 在進入地圖時才產生（ensureWalker，省下低階手機的開機時間）
  paintWalker(scene, 'hero');
  for (const dir of ['up', 'down', 'left', 'right']) {
    const { tex, ctx } = makeCanvas(scene, heroKey(dir), S, S);
    paintIcon(ctx, ICONS[`hero_${dir}`]);
    tex.refresh();
  }
  // 崩解增加時的暗角（戰鬥畫面）
  {
    const { tex, ctx } = makeCanvas(scene, 'fx:vignette', 180, 320);
    const g = ctx.createRadialGradient(90, 160, 60, 90, 160, 190);
    g.addColorStop(0, 'rgba(60,0,20,0)');
    g.addColorStop(1, 'rgba(90,10,30,0.85)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 180, 320);
    tex.refresh();
    tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
  }
  // 霧氣（標題畫面用）：柔邊的灰藍色雲團
  {
    const { tex, ctx } = makeCanvas(scene, 'fx:fog', 128, 64);
    const rand = rng('fog');
    for (let i = 0; i < 14; i++) {
      const x = 20 + rand() * 88;
      const y = 18 + rand() * 28;
      const r = 12 + rand() * 18;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(180,190,200,0.35)');
      g.addColorStop(1, 'rgba(180,190,200,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 64);
    }
    tex.refresh();
    tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
  }
  // 煤氣燈光暈
  {
    const { tex, ctx } = makeCanvas(scene, 'fx:glow', 64, 64);
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(240,168,72,0.55)');
    g.addColorStop(1, 'rgba(240,168,72,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    tex.refresh();
    tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
  }
}
