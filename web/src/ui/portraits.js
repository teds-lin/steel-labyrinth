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
 * 開機時載入全部頭像（Phaser loader；base＝遊戲資料的目錄，和 portraits.json 同一層）。載入失敗的略過（對話照常、只是沒有頭像），不會讓遊戲卡住。
 * 回傳 Promise，resolve 成功載入的 id 陣列。
 */
export function loadPortraits(scene, list, { base, timeoutMs = 4000 } = {}) {
  const ids = [...new Set((Array.isArray(list) ? list : []).map((p) => p?.id).filter((id) => typeof id === 'string' && /^[a-z0-9_]+$/.test(id)))]
    .filter((id) => !scene.textures.exists(portraitKey(id)));
  if (ids.length === 0) return Promise.resolve([]);
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      const ok = ids.filter((id) => scene.textures.exists(portraitKey(id)));
      for (const id of ok) scene.textures.get(portraitKey(id)).setFilter(Phaser.Textures.FilterMode.NEAREST);
      resolve(ok);
    };
    for (const id of ids) scene.load.image(portraitKey(id), assetUrl(new URL(`portraits/${id}.png`, base ?? new URL('data/', document.baseURI))));
    scene.load.once('complete', finish);
    scene.time.delayedCall(timeoutMs, finish);
    scene.load.start();
  });
}
