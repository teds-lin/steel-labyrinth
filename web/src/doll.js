// M7 第 5 階段：走路角色的紙娃娃（純函式，不依賴 Phaser）。
// 一份設定 × 4 方向 × 3 格（0 站立、1 左腳、2 右腳）→ 24×32 的顏色陣列（每點 1px，和地磚一樣細）。
// 組合順序：身體 → 下身樣式 → 臉部特徵 → 頭髮 → 帽子／兜帽 → 配件 → 自動陰影 → 1px 深色外框。
// 設定裡的顏色只能填 palette.js 的鍵；陰影、外框由程式推算（dollShade），所以整張圖只會有色盤色與它們的推算色。
// 右向＝左向水平翻轉（身體置中在第 11、12 欄之間，翻轉後位置不變）。
import { PAL } from './palette.js';

export const DOLL_W = 24;
export const DOLL_H = 32;
export const DOLL_DIRS = ['down', 'left', 'right', 'up'];
export const DOLL_FRAMES = 3;
/** 外框色（偏暖的近黑，在暗色地磚上也看得出輪廓）。 */
export const DOLL_OUTLINE = '#1a1612';
/** 走路圖的格名：方向加格數，例如 down0（站立）、left1（左腳）。 */
export const walkFrameName = (dir, frame) => `${dir}${frame}`;

export const BODY_STYLES = ['coat', 'vest', 'long', 'robe', 'dress'];
export const HAIR_STYLES = ['none', 'short', 'messy', 'slick', 'long', 'bun', 'tied'];
export const HAT_STYLES = ['none', 'wide', 'cap', 'newsboy', 'peaked', 'knit', 'hood', 'scarf'];
export const FACE_STYLES = ['glasses', 'moustache', 'fog', 'mask', 'wax', 'pipe'];
export const ACC_STYLES = ['pin', 'chain', 'apron', 'board', 'papers', 'pole', 'lantern', 'case', 'bells', 'stole', 'shawl', 'scarf', 'barnacles', 'highcollar', 'shackles'];
const SHACKLES_OK = ['pin', 'chain', 'scarf', 'highcollar', 'bells'];
/** colors 的欄位；沒填的用預設（皮膚 p、眼睛 k、鞋子 k）。 */
export const COLOR_SLOTS = ['skin', 'eye', 'hair', 'hat', 'top', 'under', 'bottom', 'shoes', 'acc', 'glove', 'metal', 'wood', 'paper', 'dark', 'glass', 'fog'];
const COLOR_DEFAULTS = { skin: 'p', eye: 'k', shoes: 'k', metal: 'l', wood: 'm', paper: 'x', dark: 'K', glass: 'v', fog: 'l' };

// 區塊代號 → 顏色欄位。小寫的 b 是「遠側的腿」（下身顏色再暗一點，側面走路時分得出前後腳）。
const REGION_SLOT = {
  S: 'skin', E: 'eye', H: 'hair', X: 'hat', T: 'top', R: 'top', U: 'under', V: 'under', B: 'bottom', b: 'bottom', F: 'shoes',
  A: 'acc', N: 'glove', M: 'metal', W: 'wood', P: 'paper', K: 'dark', L: 'glass', Z: 'fog', z: 'fog',
};
// 區塊固定的明暗調整（R：手臂比軀幹暗一點；b：遠側的腿；z：霧臉上較亮的漩渦）
const REGION_TINT = { R: -0.14, V: -0.08, b: -0.22, z: 0.35 };
// 不加自動陰影的區塊（眼睛、小配件、霧）
const NO_SHADE = new Set(['E', 'M', 'Z', 'z', 'L', 'A']);
const SHADE_AMT = -0.28;
// 陰影判斷時視為同一塊的區塊（手臂和軀幹、遠近兩條腿）：只在整塊的外緣加陰影，不在中間畫出直紋
const SHADE_GROUP = { R: 'T', V: 'T', b: 'B' };
const groupOf = (r) => SHADE_GROUP[r] ?? r;

/** amt > 0 變亮、< 0 變暗（-1～1）；回傳 #rrggbb（小寫）。 */
export function dollShade(hex, amt) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`不是 #rrggbb：${hex}`);
  const n = parseInt(m[1], 16);
  const f = (c) => Math.max(0, Math.min(255, Math.round(amt >= 0 ? c + (255 - c) * amt : c * (1 + amt))));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => f(c).toString(16).padStart(2, '0')).join('')}`;
}

/** 紙娃娃可能用到的所有顏色：色盤色、套用區塊明暗與自動陰影後的推算色、外框色（測試用）。 */
export function dollPalette() {
  const out = new Set([DOLL_OUTLINE]);
  for (const base of Object.values(PAL)) {
    for (const t of [0, ...Object.values(REGION_TINT)]) {
      const c = t ? dollShade(base, t) : base.toLowerCase();
      out.add(c);
      out.add(dollShade(c, SHADE_AMT));
    }
  }
  return out;
}
// ---------- 區塊格 ----------
function grid() {
  const g = Array.from({ length: DOLL_H }, () => new Array(DOLL_W).fill('.'));
  const set = (x, y, r) => { if (x >= 0 && x < DOLL_W && y >= 0 && y < DOLL_H) g[y][x] = r; };
  return {
    g,
    set,
    get: (x, y) => (x >= 0 && x < DOLL_W && y >= 0 && y < DOLL_H ? g[y][x] : '.'),
    /** 含頭尾的矩形 */
    rect(x0, y0, x1, y1, r) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, r); },
    row(y, x0, x1, r) { for (let x = x0; x <= x1; x++) set(x, y, r); },
    /** 只改已經有東西的點（例如把臉換成霧） */
    recolor(x0, y0, x1, y1, from, to) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (from.includes(g[y][x])) g[y][x] = to; },
  };
}

// 臉的範圍（正面與側面同形）：第 4～11 列，第 8～15 欄，四角內縮
function head(d) {
  d.row(4, 9, 14, 'S');
  d.rect(8, 5, 15, 10, 'S');
  d.row(11, 9, 14, 'S');
  d.row(12, 11, 12, 'S'); // 脖子
}

// ---------- 身體（分方向、格數） ----------
function bodyFront(d, frame, { back, vest }) {
  head(d);
  if (!back) { d.set(10, 8, 'E'); d.set(13, 8, 'E'); }
  const arm = vest ? 'V' : 'R'; // 背心：手臂是襯衫袖子（V）
  d.rect(8, 12, 15, 22, 'T');
  d.row(12, 8, 8, '.'); d.row(12, 15, 15, '.'); // 肩線內縮
  if (!back) { d.row(12, 10, 13, 'U'); d.row(13, 11, 12, 'U'); } // 領口
  // 手臂：踏步時前擺的那隻手短一格（看起來往前抬）
  const lh = frame === 1 ? 20 : 21;
  const rh = frame === 2 ? 20 : 21;
  d.rect(6, 13, 7, lh - 1, arm); d.row(lh, 6, 7, 'N');
  d.rect(16, 13, 17, rh - 1, arm); d.row(rh, 16, 17, 'N');
  // 腿與鞋：踏步時另一隻腳抬起一格
  d.row(23, 8, 15, 'B');
  const leg = (x0, lifted) => {
    const end = lifted ? 27 : 28;
    d.rect(x0, 24, x0 + 2, end, 'B');
    d.rect(x0, end + 1, x0 + 2, end + 2, 'F');
  };
  leg(8, frame === 2);
  leg(13, frame === 1);
}

function bodySide(d, frame, { vest }) {
  head(d);
  d.set(9, 8, 'E');
  d.set(7, 8, 'S'); // 鼻子
  d.rect(9, 12, 14, 22, 'T');
  // 腿：站立時併攏；踏步時前後分開，遠側的腿畫暗一點（1 和 2 才分得出是哪隻腳在前）
  if (frame === 0) {
    d.rect(10, 23, 13, 28, 'B');
    d.rect(9, 29, 13, 30, 'F');
  } else {
    const front = frame === 1 ? 'B' : 'b';
    const backLeg = frame === 1 ? 'b' : 'B';
    // 後腳先畫，前腳蓋在上面
    d.rect(12, 23, 13, 24, backLeg); d.rect(13, 25, 14, 26, backLeg); d.rect(14, 27, 15, 28, backLeg);
    d.rect(14, 29, 16, 30, 'F');
    d.rect(10, 23, 12, 24, front); d.rect(9, 25, 11, 26, front); d.rect(8, 27, 10, 28, front);
    d.rect(7, 29, 10, 30, 'F');
  }
  // 近側的手臂：站立垂直；踏步時前後擺
  const arm = vest ? 'V' : 'R'; // 背心：手臂是襯衫袖子（V）
  d.rect(11, 13, 12, 19, arm);
  if (frame === 0) { d.rect(11, 20, 12, 20, arm); d.row(21, 11, 12, 'N'); }
  else if (frame === 1) { d.set(13, 20, arm); d.rect(13, 21, 14, 21, 'N'); }
  else { d.set(10, 20, arm); d.rect(9, 21, 10, 21, 'N'); }
}

// ---------- 下身樣式（長外套、長袍、裙）：蓋過腿 ----------
function lowerGarment(d, view, frame, style) {
  if (style === 'coat' || style === 'vest') return;
  const r = style === 'dress' ? 'B' : 'T';
  const side = view === 'side';
  if (style === 'long') {
    // 長外套到膝：腿只露出小腿
    if (side) {
      const sh = frame === 0 ? 0 : 1;
      d.rect(9 - sh, 23, 14 + sh, 26, r);
    } else {
      d.rect(8, 23, 15, 26, r);
      if (!d.back) d.rect(11, 25, 12, 26, 'B'); // 前襟開衩
    }
    return;
  }
  // 長袍、裙：到腳踝，只露出鞋尖；裙襬往下展開
  const top = style === 'dress' ? 20 : 23;
  for (let y = 23; y <= 30; y++) for (let x = 0; x < DOLL_W; x++) if ('BbF'.includes(d.get(x, y))) d.set(x, y, '.');
  if (side) {
    d.rect(9, top, 14, 24, r); d.rect(8, 25, 15, 27, r); d.rect(7, 28, 15, 29, r);
    if (frame === 0) d.rect(7, 30, 10, 30, 'F');
    else if (frame === 1) { d.rect(5, 29, 7, 30, 'F'); d.set(6, 28, r); d.rect(15, 30, 16, 30, 'F'); }
    else { d.rect(6, 30, 9, 30, 'F'); d.rect(15, 30, 16, 30, 'F'); }
  } else {
    d.rect(8, top, 15, 24, r); d.rect(7, 25, 16, 27, r); d.rect(6, 28, 17, 29, r);
    // 踏步時下襬跟著擺：一側多露出一點鞋
    if (frame !== 2) d.rect(8, 30, 10, 30, 'F');
    if (frame !== 1) d.rect(13, 30, 15, 30, 'F');
    if (frame === 1) { d.set(6, 29, '.'); d.set(17, 28, r); }
    if (frame === 2) { d.set(17, 29, '.'); d.set(6, 28, r); }
  }
}

// ---------- 臉部特徵 ----------
function face(d, view, f) {
  if (view === 'back') {
    if (f === 'mask') { d.rect(8, 9, 8, 11, 'M'); d.rect(15, 9, 15, 11, 'M'); }
    return;
  }
  const side = view === 'side';
  if (f === 'glasses') {
    if (side) { d.set(8, 8, 'M'); d.set(10, 8, 'M'); d.row(8, 11, 12, 'M'); }
    else { d.set(9, 8, 'M'); d.row(8, 11, 12, 'M'); d.set(14, 8, 'M'); }
  } else if (f === 'moustache') {
    if (side) d.row(10, 7, 9, 'H'); else d.row(10, 10, 13, 'H');
  } else if (f === 'fog') {
    d.recolor(7, 4, 16, 12, 'SE', 'Z');
    const swirl = side ? [[8, 6], [9, 7], [10, 7], [8, 9], [9, 10]] : [[9, 6], [10, 7], [12, 7], [13, 6], [11, 9], [12, 10], [10, 10]];
    for (const [x, y] of swirl) if (d.get(x, y) === 'Z') d.set(x, y, 'z');
  } else if (f === 'mask') {
    if (side) { d.rect(7, 9, 11, 11, 'M'); d.row(10, 7, 9, 'K'); d.rect(12, 9, 12, 10, 'M'); }
    else { d.rect(9, 9, 14, 11, 'M'); d.row(10, 10, 13, 'K'); }
  } else if (f === 'wax') {
    if (side) d.row(10, 7, 8, 'P'); else d.row(10, 11, 12, 'P');
  } else if (f === 'pipe') {
    if (side) { d.row(10, 5, 7, 'W'); d.set(5, 9, 'W'); } else { d.row(11, 13, 14, 'W'); d.set(15, 10, 'W'); }
  }
}

// ---------- 頭髮 ----------
function hair(d, view, style) {
  if (style === 'none') return;
  const H = 'H';
  const side = view === 'side';
  const back = view === 'back';
  // 頭頂（共用）
  d.row(2, 9, 14, H);
  d.row(3, 8, 15, H);
  if (style !== 'slick' && style !== 'tied') d.row(1, 10, 13, H);
  if (back) {
    d.rect(8, 4, 15, 9, H);
    d.row(10, 9, 14, H);
  } else if (side) {
    d.row(4, 8, 15, H);
    d.rect(12, 5, 15, 10, H);
    d.rect(11, 5, 11, 7, H);
    if (style === 'slick' || style === 'tied') d.set(8, 4, 'S');
  } else {
    d.row(4, 8, 15, H);
    d.set(8, 5, H); d.set(15, 5, H);
    d.rect(8, 6, 8, 7, H); d.rect(15, 6, 15, 7, H);
    if (style === 'short' || style === 'messy') { d.set(9, 5, H); d.set(14, 5, H); d.set(11, 5, H); }
    if (style === 'slick' || style === 'tied') { d.row(4, 10, 13, 'S'); }
  }
  if (style === 'messy') {
    d.set(9, 0, H); d.set(13, 0, H); d.set(8, 1, H); d.set(15, 1, H); d.set(16, 2, H); d.set(7, 3, H);
    if (!back && !side) d.set(12, 5, H);
  }
  if (style === 'long') {
    if (back) d.rect(8, 4, 15, 16, H);
    else if (side) { d.rect(12, 5, 16, 15, H); d.rect(13, 16, 15, 16, H); }
    else { d.rect(7, 5, 8, 16, H); d.rect(15, 5, 16, 16, H); }
  }
  if (style === 'bun') {
    if (side) { d.rect(14, 1, 16, 3, H); }
    else { d.row(0, 10, 13, H); d.rect(10, 1, 13, 1, H); if (back) d.rect(10, 0, 13, 2, H); }
  }
  if (style === 'tied') {
    if (back) d.rect(11, 10, 12, 14, H);
    else if (side) { d.rect(16, 7, 16, 12, H); d.set(15, 6, H); }
    else { d.set(7, 7, H); d.set(16, 8, H); } // 鬆掉的幾綹頭髮
  }
}

// ---------- 帽子、兜帽 ----------
function hat(d, view, style) {
  if (style === 'none') return;
  const X = 'X';
  const side = view === 'side';
  const back = view === 'back';
  if (style === 'wide') {
    d.row(0, 10, 13, X); d.rect(9, 1, 14, 3, X);
    d.row(4, 8, 15, 'A'); // 帽帶
    d.row(5, 5, 18, X); // 帽簷
    if (!back) d.row(6, 8, 15, 'H'); // 帽簷下的陰影（頭髮色）
    return;
  }
  if (style === 'cap' || style === 'newsboy') {
    if (style === 'newsboy') d.row(1, 9, 14, X);
    d.row(2, 9, 14, X); d.rect(8, 3, 15, 4, X);
    if (back) d.row(5, 8, 15, X);
    else if (side) d.row(5, 5, 10, 'K');
    else d.row(5, 8, 15, 'K');
    return;
  }
  if (style === 'peaked') {
    // 歪掉的警帽：帽頂往右偏一格
    d.row(1, 10, 15, X); d.rect(9, 2, 16, 3, X); d.row(4, 8, 15, 'A');
    if (!back) d.set(12, 2, 'A'); // 帽徽
    if (side) d.row(5, 5, 9, 'K'); else if (!back) d.row(5, 8, 14, 'K');
    return;
  }
  if (style === 'knit') {
    d.row(1, 10, 13, X); d.row(2, 9, 14, X); d.rect(8, 3, 15, 5, X);
    return;
  }
  if (style === 'hood' || style === 'scarf') {
    const hood = style === 'hood';
    const bottom = hood ? 12 : 10;
    if (back) {
      d.row(1, 9, 14, X); d.rect(8, 2, 15, bottom, X);
      if (hood) d.rect(7, 4, 16, 12, X);
    } else if (side) {
      d.row(1, 9, 14, X); d.rect(8, 2, 15, 4, X);
      d.rect(11, 5, hood ? 16 : 15, bottom, X);
      if (hood) d.set(7, 3, X);
    } else {
      d.row(1, 9, 14, X); d.rect(8, 2, 15, 4, X);
      if (hood) { d.rect(7, 4, 7, 12, X); d.rect(16, 4, 16, 12, X); }
      d.rect(8, 5, 8, bottom, X); d.rect(15, 5, 15, bottom, X);
      if (hood) d.row(12, 7, 16, X);
    }
  }
}

// ---------- 配件 ----------
function accessory(d, view, frame, a) {
  const side = view === 'side';
  const back = view === 'back';
  switch (a) {
    case 'pin': if (!back) d.set(side ? 10 : 9, 15, 'M'); break;
    case 'chain': if (!back) { if (side) d.row(17, 10, 11, 'A'); else { d.set(9, 17, 'A'); d.set(10, 18, 'A'); d.set(11, 17, 'A'); } } break;
    case 'apron':
      if (back) d.row(18, 8, 15, 'P');
      else if (side) d.rect(8, 15, 9, 27, 'P');
      else { d.set(9, 13, 'P'); d.set(14, 13, 'P'); d.rect(9, 14, 14, 26, 'P'); }
      break;
    case 'board':
      if (back) break;
      if (side) d.rect(7, 15, 8, 19, 'K');
      else { d.set(9, 13, 'A'); d.set(14, 13, 'A'); d.rect(9, 15, 14, 19, 'K'); d.row(17, 10, 12, 'P'); }
      break;
    case 'papers': {
      // 抱著比人還高的報紙堆
      const x0 = side ? 3 : back ? 3 : 16;
      d.rect(x0, 3, x0 + 5, 22, 'P');
      for (let y = 5; y <= 21; y += 3) d.row(y, x0 + 1, x0 + 4, 'K');
      break;
    }
    case 'pole': {
      const x = side ? 5 : back ? 4 : 19;
      d.rect(x, 1, x, 30, 'W');
      break;
    }
    case 'lantern': {
      const [x0, y0] = side ? [7, 20] : [16, 21];
      if (back) break;
      d.row(y0, x0 + 1, x0 + 1, 'M'); d.rect(x0, y0 + 1, x0 + 2, y0 + 4, 'L'); d.row(y0 + 4, x0, x0 + 2, 'M');
      break;
    }
    case 'case': {
      const [x0, y0] = side ? [12, 21] : back ? [3, 21] : [16, 21];
      d.row(y0, x0 + 1, x0 + 3, 'K'); d.rect(x0, y0 + 1, x0 + 4, y0 + 4, 'K');
      break;
    }
    case 'bells': if (!back) { if (side) { d.set(9, 16, 'A'); d.set(10, 17, 'A'); } else for (const x of [9, 11, 13]) d.set(x + 1, x === 11 ? 17 : 16, 'A'); } break;
    case 'stole':
      if (back) { d.rect(9, 12, 9, 14, 'A'); d.rect(14, 12, 14, 14, 'A'); }
      else if (side) d.rect(9, 12, 10, 26, 'A');
      else { d.rect(9, 12, 9, 27, 'A'); d.rect(14, 12, 14, 27, 'A'); }
      break;
    case 'shawl':
      if (back) d.rect(7, 12, 16, 19, 'A');
      else if (side) d.rect(8, 12, 15, 17, 'A');
      else { d.rect(6, 12, 17, 16, 'A'); d.row(17, 9, 14, 'A'); d.row(18, 10, 13, 'A'); }
      break;
    case 'scarf':
      if (side) { d.row(12, 9, 13, 'A'); d.rect(13, 13, 14, 16, 'A'); }
      else { d.row(12, 9, 14, 'A'); if (!back) d.rect(13, 13, 14, 16, 'A'); }
      break;
    case 'barnacles':
      for (const [x, y] of side ? [[9, 13], [8, 27], [12, 28], [15, 29]] : [[8, 13], [15, 13], [7, 27], [11, 28], [16, 28], [13, 26]]) {
        if (d.get(x, y) !== '.') d.set(x, y, 'P');
      }
      break;
    case 'highcollar':
      if (back) d.rect(8, 9, 15, 12, 'T');
      else if (side) d.rect(13, 8, 15, 12, 'T');
      else { d.rect(7, 8, 8, 12, 'T'); d.rect(15, 8, 16, 12, 'T'); }
      break;
    case 'shackles': {
      // 雙手在身前扣著鐵鐐銬：前臂往身前收，兩個鐐環扣在手腕、中間一小段鍊子（金屬色）。三格的手都不擺動。
      // 手臂的區塊照身體決定（外套 R、背心的袖子 V），從還沒改過的上臂讀。
      if (side) {
        const arm = d.get(11, 14);
        // 原本垂下的前臂與手：還原成那一列的軀幹（長外套 T、裙 B……取同一列沒被手臂蓋到的點）
        for (let y = 18; y <= 21; y++) {
          let fill = null;
          for (let x = 9; x <= 14 && !fill; x++) if (![arm, 'N', '.'].includes(d.get(x, y))) fill = d.get(x, y);
          for (let x = 9; x <= 14; x++) if ([arm, 'N'].includes(d.get(x, y))) d.set(x, y, fill ?? 'T');
        }
        d.row(18, 10, 11, arm); d.row(19, 9, 10, arm);
        d.set(8, 19, 'M'); // 鐐環（遠側那隻手的鐐環被擋住）
        d.row(20, 7, 8, 'N'); // 併在身前的手
        d.set(8, 21, 'M'); // 垂下的一節鍊子
      } else {
        const arm = d.get(6, 14);
        for (const x of [6, 7, 16, 17]) for (let y = 18; y <= 21; y++) d.set(x, y, '.');
        d.set(7, 18, arm); d.set(16, 18, arm);
        if (back) break; // 背面：只看到手肘往前彎，手和鐵都被身體擋住
        d.set(8, 18, arm); d.set(15, 18, arm);
        d.row(19, 8, 9, arm); d.row(19, 14, 15, arm);
        d.row(20, 9, 10, 'M'); d.row(20, 13, 14, 'M'); // 兩個鐐環
        d.row(21, 9, 10, 'N'); d.row(21, 13, 14, 'N'); // 手
        d.row(21, 11, 12, 'M'); // 中間的短鍊
      }
      break;
    }
    default: break;
  }
}

/** 設定錯誤（未知的樣式、顏色鍵）就丟錯：開發時就會被測試抓到，不會畫出半套的人。 */
export function dollProblems(cfg) {
  const out = [];
  if (!cfg || typeof cfg !== 'object') return ['設定必須是物件'];
  const check = (val, list, label) => { if (val !== undefined && !list.includes(val)) out.push(`${label}「${val}」不存在`); };
  check(cfg.body ?? 'coat', BODY_STYLES, 'body');
  check(cfg.hair ?? 'none', HAIR_STYLES, 'hair');
  check(cfg.hat ?? 'none', HAT_STYLES, 'hat');
  for (const f of cfg.face ?? []) check(f, FACE_STYLES, 'face');
  for (const a of cfg.acc ?? []) check(a, ACC_STYLES, 'acc');
  // 鐐銬會把兩隻手收到身前：拿在手上或蓋住手臂、身前的配件（圍裙、披肩、提燈、箱子……）會畫壞，只允許頸部與胸前的小配件
  if ((cfg.acc ?? []).includes('shackles')) {
    for (const a of cfg.acc) if (a !== 'shackles' && ACC_STYLES.includes(a) && !SHACKLES_OK.includes(a)) out.push(`acc「${a}」不能和「shackles」一起用`);
  }
  for (const [slot, key] of Object.entries(cfg.colors ?? {})) {
    if (!COLOR_SLOTS.includes(slot)) out.push(`colors 的「${slot}」不存在`);
    else if (!Object.hasOwn(PAL, key)) out.push(`colors 的「${slot}: ${key}」不在 PAL 裡`);
  }
  return out;
}

/** 區塊格（測試與除錯用）：view 是 front／side／back。 */
export function dollRegions(cfg, dir, frame) {
  const problems = dollProblems(cfg);
  if (problems.length) throw new Error(problems.join('；'));
  if (!DOLL_DIRS.includes(dir)) throw new Error(`方向「${dir}」不存在`);
  if (!(frame >= 0 && frame < DOLL_FRAMES)) throw new Error(`格數「${frame}」不存在`);
  const d = grid();
  const view = dir === 'up' ? 'back' : dir === 'down' ? 'front' : 'side';
  d.back = view === 'back';
  const body = cfg.body ?? 'coat';
  const vest = body === 'vest';
  if (view === 'side') bodySide(d, frame, { vest }); else bodyFront(d, frame, { back: d.back, vest });
  lowerGarment(d, view === 'side' ? 'side' : 'front', frame, body);
  for (const f of cfg.face ?? []) face(d, view, f);
  hair(d, view, cfg.hair ?? 'none');
  hat(d, view, cfg.hat ?? 'none');
  for (const a of cfg.acc ?? []) accessory(d, view, frame, a);
  const rows = d.g;
  if (dir === 'right') for (const row of rows) row.reverse();
  return rows;
}

/** 一格的顏色：DOLL_H 列 × DOLL_W 欄，透明是 null。 */
export function dollPixels(cfg, dir, frame) {
  const regions = dollRegions(cfg, dir, frame);
  const colors = { ...COLOR_DEFAULTS, ...(cfg.colors ?? {}) };
  if (!colors.glove) colors.glove = colors.skin;
  if (!colors.under) colors.under = colors.top; // 沒填領口色：領口和上衣同色（長袍、兜袍）
  const colorOf = (r) => {
    const key = colors[REGION_SLOT[r]];
    if (key === undefined) throw new Error(`「${r}」需要 colors.${REGION_SLOT[r]}`);
    const base = PAL[key];
    return REGION_TINT[r] ? dollShade(base, REGION_TINT[r]) : base;
  };
  const at = (x, y) => (x >= 0 && x < DOLL_W && y >= 0 && y < DOLL_H ? regions[y][x] : '.');
  const out = regions.map((row, y) => row.map((r, x) => {
    if (r === '.') return null;
    let c = colorOf(r);
    // 自動陰影：區塊的右緣（翻轉後是左緣，光一樣從角色的同一側來）與最下緣變暗
    const sx = dir === 'right' ? x - 1 : x + 1;
    if (!NO_SHADE.has(r) && (groupOf(at(sx, y)) !== groupOf(r) || at(x, y + 1) === '.')) c = dollShade(c, SHADE_AMT);
    return c;
  }));
  // 1px 外框：透明且上下左右有東西的點
  return out.map((row, y) => row.map((c, x) => {
    if (c) return c;
    const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
      const nx = x + dx;
      const ny = y + dy;
      return nx >= 0 && nx < DOLL_W && ny >= 0 && ny < DOLL_H && out[ny][nx];
    });
    return near ? DOLL_OUTLINE : null;
  }));
}
