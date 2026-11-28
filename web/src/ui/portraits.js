// M7 對話頭像（AI 生成、轉成像素圖，見私有 repo plans/M7-phase5-plan.md）。
// 資料：web/data/portraits.json [{ id, speakers }] ＋ web/data/portraits/<id>.png（96×96、透明背景），
// 由 build-data 依開放章節輸出。講者用代入名字前的原始字串對應（「{name}」＝主角）。
import { RENDER_SCALE } from '../config.js';
import { assetUrl } from '../asset-url.js';

export { RENDER_SCALE };
export const PORTRAIT_SIZE = 96;
/** 以邏輯 1 倍顯示：UI 鏡頭 2 倍 → 每個像素格是 2×2 實體像素（整數倍）。 */
export const PORTRAIT_SCALE = 1;
export const portraitKey = (id) => `portrait:${id}`;

/** [{ id, speakers }] → Map(講者 → id)。資料缺漏時是空的。 */
export function indexPortraits(list) {
  const idx = new Map();
  for (const p of Array.isArray(list) ? list : []) {
    if (typeof p?.id !== 'string' || !Array.isArray(p.speakers)) continue;
    for (const sp of p.speakers) if (typeof sp === 'string' && !idx.has(sp)) idx.set(sp, p.id);
  }
  return idx;
}

export function portraitIdFor(speakerKey, idx) {
  if (typeof speakerKey !== 'string') return null;
  return idx?.get(speakerKey) ?? null;
}

/** 頭像左上角（邏輯座標）：靠對話框右側，底部藏在框的上緣後面 6px，看起來像站在框後面。 */
export function portraitPosition(box) {
  const size = PORTRAIT_SIZE * PORTRAIT_SCALE;
  return { x: box.x + box.w - 12 - size, y: box.y + 6 - size };
}

/**
 * 開機時在背景載入全部頭像（base＝遊戲資料的目錄，和 portraits.json 同一層）。
 * 不用場景的 Phaser loader：BootScene 一結束，loader 會清掉還沒送出的佇列（同時最多 32 個請求），
 * 頭像一多就會有載不到的。這裡直接用 Image 載入、加進全域貼圖，和場景的生命週期無關。
 * 載入失敗只是沒有頭像；對話框每一句都會重新檢查貼圖在不在。回傳 Promise，resolve 成功載入的 id 陣列。
 */
export function loadPortraits(scene, list, { base } = {}) {
  const textures = scene.sys.game.textures;
  const ids = [...new Set((Array.isArray(list) ? list : []).map((p) => p?.id).filter((id) => typeof id === 'string' && /^[a-z0-9_]+$/.test(id)))]
    .filter((id) => !textures.exists(portraitKey(id)));
  const root = base ?? new URL('data/', document.baseURI);
  return Promise.all(ids.map((id) => new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (!textures.exists(portraitKey(id))) textures.addImage(portraitKey(id), img);
      resolve(id);
    };
    img.onerror = () => resolve(null);
    img.src = assetUrl(new URL(`portraits/${id}.png`, root));
  }))).then((r) => r.filter(Boolean));
}
