// 像素字型 SL Pixel（Cubic 11 抽字改名，見 web/fonts/README.md）：標題、地名、章節名這類大字用。
// 1 em＝12 個像素格；字級用 pixelSize(n)，n＝每個字型像素格佔幾個畫布像素，才會剛好對齊。
// 畫好的文字再用 crispen() 二值化並加上方正的像素外框（Phaser 的描邊轉角是圓的，不適合像素字）。
import { FONT, RENDER_SCALE } from '../config.js';
import { assetUrl } from '../asset-url.js';
import { PIXEL_CHARS } from './pixel-charset.js';

export const PIXEL_FAMILY = 'SL Pixel';
/** 像素字型優先，缺字時退回系統字型。 */
export const PIXEL_FONT = `"${PIXEL_FAMILY}", ${FONT}`;
/** 字型的 1 em 有幾個像素格。 */
export const PIXEL_CELLS = 12;

const COVERED = new Set(PIXEL_CHARS);
/** 字串的每個字都在像素字型裡（換行、空白不算）。有缺字時整段改用一般字型，不要混兩種字型。 */
export function pixelCovers(str) {
  for (const ch of String(str ?? '')) if (ch !== '\n' && ch !== ' ' && !COVERED.has(ch)) return false;
  return true;
}

/** 字級：每個字型像素格佔 n 個畫布像素（n 必須是 ≥ 2 的整數；邏輯字級＝12n ÷ RENDER_SCALE）。 */
export function pixelSize(n) {
  if (!Number.isInteger(n) || n < 2) throw new Error(`pixelSize：n 必須是 ≥ 2 的整數（收到 ${n}）`);
  return `${(PIXEL_CELLS * n) / RENDER_SCALE}px`;
}

/**
 * 直接修改 RGBA 陣列：
 * 1. 二值化：透明度 ≥ 128 變成完全不透明，其餘完全透明（去掉反鋸齒的半透明邊緣）。
 * 2. 有 outline（[r, g, b]）時：字周圍 radius 格內（八方向，方形）的透明像素塗成外框色。
 */
export function crispen(data, w, h, { radius = 0, outline = null } = {}) {
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = data[i * 4 + 3];
    if (a >= 128) {
      data[i * 4 + 3] = 255;
      solid[i] = 1;
    } else {
      data[i * 4 + 3] = 0;
    }
  }
  if (!outline || radius < 1) return data;
  // 方形擴張：先橫向、再直向（各 radius 格），等同 (2r+1)×(2r+1) 的方塊
  const horiz = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!solid[y * w + x]) continue;
      for (let dx = -radius; dx <= radius; dx++) {
        const nx = x + dx;
        if (nx >= 0 && nx < w) horiz[y * w + nx] = 1;
      }
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!horiz[y * w + x]) continue;
      for (let dy = -radius; dy <= radius; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        const j = ny * w + x;
        if (solid[j] || data[j * 4 + 3] === 255) continue;
        data[j * 4] = outline[0];
        data[j * 4 + 1] = outline[1];
        data[j * 4 + 2] = outline[2];
        data[j * 4 + 3] = 255;
      }
    }
  }
  return data;
}

/** '#rrggbb' → [r, g, b]。 */
export function hexRgb(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * 註冊並載入像素字型（最多等 timeoutMs）；失敗或逾時就用系統字型繼續，不擋住遊戲。
 * 用 FontFace 而不是 index.html 的 @font-face：網址要經過 assetUrl()，正式版才會和其他資源一樣帶版本號
 * （發布工具不改寫 <style> 裡的網址；重新抽字後也不會讀到快取裡的舊字型）。
 */
let pixelFontPromise = null;
let pixelFontLoaded = false;
/** 像素字型是否已經載入完成（還沒好或載入失敗時，像素文字改用一般字型，不要把系統字二值化成斷筆）。 */
export const pixelFontReady = () => pixelFontLoaded;
/** 字型載入完成時要通知的對象（addPixelText 建立的文字；字型晚到時讓它們換回像素字型）。 */
const readyListeners = new Set();
export function onPixelFontReady(fn) {
  readyListeners.add(fn);
  return () => readyListeners.delete(fn);
}
export function loadPixelFont(timeoutMs = 2500) {
  if (!pixelFontPromise) {
    pixelFontPromise = (async () => {
      try {
        if (typeof FontFace !== 'function' || !document.fonts) return false;
        const face = new FontFace(PIXEL_FAMILY, `url(${JSON.stringify(assetUrl('fonts/sl-pixel.woff2'))}) format("woff2")`, { display: 'block' });
        document.fonts.add(face);
        await face.load();
        pixelFontLoaded = true;
        for (const fn of [...readyListeners]) { try { fn(); } catch { /* 個別文字失敗不影響其他 */ } }
        readyListeners.clear();
        return true;
      } catch {
        return false;
      }
    })();
  }
  const timeout = new Promise((res) => setTimeout(() => res(false), timeoutMs));
  return Promise.race([pixelFontPromise, timeout]);
}
