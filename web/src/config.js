// 畫面層共用常數：邏輯解析度、版面、色盤、字型、雲端 API 位址。
import { API_BASE_DEFAULT, resolveApiBase } from './cloud/endpoint.js';

export const WIDTH = 360;
export const HEIGHT = 640;

/**
 * 畫布倍率（M7）：畫布實際用 WIDTH×HEIGHT 的 RENDER_SCALE 倍繪製，各場景鏡頭再放大同樣倍數，
 * 所以遊戲邏輯（座標、版面、點擊）照舊用 360×640，文字、光影卻能用高解析度畫。
 * 必須是整數，而且 MAP_ZOOM × RENDER_SCALE 也要是整數（像素圖才會用整數倍放大）。
 */
export const RENDER_SCALE = 2;
export const CANVAS_W = WIDTH * RENDER_SCALE;
export const CANVAS_H = HEIGHT * RENDER_SCALE;

/** 地圖格子大小（像素）與地圖鏡頭縮放。 */
export const TILE = 24;
export const MAP_ZOOM = 1.5;

/** 版面：上方 HUD、中段地圖、下方操作區（對話框出現時蓋住操作區）。 */
export const HUD_H = 62;
export const PANEL_Y = 470;
export const MAP_VIEW = { x: 0, y: HUD_H, w: WIDTH, h: PANEL_Y - HUD_H };

/** 意見回饋：GitHub 討論區（全專案只在這裡寫網址；畫面文字由 ui/feedback.js 產生）。 */
export const FEEDBACK_URL = 'https://github.com/teds-lin/steel-labyrinth/discussions';

/** 遊戲版本號：實際值在 version.js（發布時由 tools/stamp-version.mjs 寫入；本機與測試是 'dev'）。 */
export { GAME_VERSION } from './version.js';

export const FONT = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';

/** 色盤：霧藍灰＋煤氣燈橘。 */
export const COLORS = {
  bg: 0x101319,
  panel: 0x1a1f28,
  panelHi: 0x252c38,
  line: 0x3a4454,
  fog: 0x8c98a6,
  fogLight: 0xb4bec8,
  gas: 0xf0a848,
  gasDeep: 0xb8692a,
  text: '#e8e2d4',
  textDim: '#9aa6b4',
  textGas: '#f0a848',
  textDisabled: '#808a98', // 對比 ≥ 4.5:1（面板上 4.7）；停用狀態另外靠框線與底色區分
  danger: 0xc0563a,
};

/** ?test=1：逐字顯示改瞬間、關閉霧氣動畫、暴露 window.__SL。 */
export const TEST_MODE = (() => {
  try {
    return new URLSearchParams(window.location.search).get('test') === '1';
  } catch {
    return false;
  }
})();

/** ?test=1&renderer=canvas：強制用 Canvas 渲染器（測 WebGL 不能用的裝置；只在測試模式有效）。 */
export const TEST_CANVAS = TEST_MODE && (() => {
  try {
    return new URLSearchParams(window.location.search).get('renderer') === 'canvas';
  } catch {
    return false;
  }
})();

/**
 * ?test=1&audio=1：測試模式下改用真實的 WebAudio 後端（只給真實音訊 smoke 測試用，見 tests/e2e/audio-real.spec.js）。
 * 其餘測試模式行為（逐字顯示、__SL 等）照舊。沒有 test=1 時這個參數無效。
 */
export const TEST_REAL_AUDIO = TEST_MODE && (() => {
  try {
    return new URLSearchParams(window.location.search).get('audio') === '1';
  } catch {
    return false;
  }
})();

/** 文字貼圖解析度：剛好等於畫布倍率，文字貼圖的每個像素對上畫布的一個像素（再高就會被縮小一次而變糊）。 */
export const TEXT_RESOLUTION = RENDER_SCALE;

/**
 * 戰鬥亂數種子：?test=1&seed=N 時固定為 N（E2E 重現用）；否則每場戰鬥由時間＋亂數產生。
 */
export function battleSeed() {
  if (TEST_MODE) {
    try {
      const raw = new URLSearchParams(window.location.search).get('seed');
      if (raw !== null && /^\d{1,10}$/.test(raw)) return Number(raw) >>> 0;
    } catch { /* 沒有 seed 參數就照一般方式產生 */ }
  }
  return ((Date.now() & 0xffffffff) ^ Math.floor(Math.random() * 0x100000000)) >>> 0;
}

/**
 * 雲端 API 的基底網址：預設正式網址（cloud/endpoint.js 的 API_BASE_DEFAULT）；
 * ?api=<url> 可覆寫（只在本機開發頁面、或目標是本機 Worker 時生效）。
 */
export function apiBase() {
  try {
    return resolveApiBase(window.location.search, window.location.hostname);
  } catch {
    return API_BASE_DEFAULT;
  }
}

/**
 * 內容資料的位置：預設 data/。測試模式（?test=1）可用 ?data=<相對路徑>/ 改讀另一份資料（E2E 用 page.route 提供，
 * 例如測試用的夢境地圖或尚未公開的章節）。只接受同網站的相對路徑（英數、底線、連字號、斜線，結尾必須是 /）。
 */
export function dataBase() {
  const fallback = new URL('data/', document.baseURI);
  if (!TEST_MODE) return fallback;
  try {
    const raw = new URLSearchParams(window.location.search).get('data');
    if (raw && /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*\/$/.test(raw)) return new URL(raw, document.baseURI);
  } catch { /* 參數壞掉就用預設 */ }
  return fallback;
}
