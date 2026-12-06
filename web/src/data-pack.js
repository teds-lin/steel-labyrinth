// 合併資料檔 data/pack.json（開機加速第二階段）：正式版把 163 個小 JSON 換成一個請求。
// - pack.json 只在發布時產生（tools/build-pack.mjs，CI 與 stamped-build E2E 的發布版複本），不進 repo；
//   格式＝單行 { format, version: ASSET_VERSION, manifest, files: { 相對路徑: 內容 } }，組 bundle 的方式見 data-loader.js。
// - 這個檔案刻意很小、只 import asset-url.js 與 version.js：web/src/early.js 在 <head> 載入它，提早發出請求，
//   不能把驗證程式等大模組拉進來。
// - 提早的請求放在全域交接點 globalThis[EARLY_KEY]，data-loader 只接手一次（takeEarlyPack）；
//   不用 <link rel=preload>：WebKit 會下載兩次、Chrome 會讓 no-cache 失效。
import { assetUrl } from './asset-url.js';
import { ASSET_VERSION } from './version.js';

export const PACK_FORMAT = 1;
export const PACK_FILE = 'pack.json';
export const EARLY_KEY = '__slEarlyPack';
/** 交接點被 loader 拿走（或 loader 已經開始）之後的標記：之後 early 不再發請求、loader 也不再接手。 */
const TAKEN = Object.freeze({ taken: true });

/** 資料目錄 base 底下的 pack.json 網址（發布版帶 ?v=<ASSET_VERSION>）。 */
export function packUrl(base, { version = ASSET_VERSION } = {}) {
  return assetUrl(new URL(PACK_FILE, base), { version });
}

/** 發出 pack 請求：early.js 與 data-loader 一律經過這裡，保證兩邊的請求完全相同（同網址、同 cache 設定）。 */
export function requestPack(url) {
  // no-cache：每次都向伺服器確認（和逐檔讀取相同）；?v= 另外讓每一版的網址不同
  return fetch(url, { cache: 'no-cache' });
}

/**
 * early.js 呼叫：正式版、而且沒有 ?test=1&data=（改讀別的資料夾）時，提早發出和 data-loader 相同的 pack 請求，
 * 把 { url, promise } 放在交接點。絕不丟錯（失敗就什麼都不做，交給 data-loader 自己抓）；回傳是否發出請求。
 */
export function startEarlyPack({ version = ASSET_VERSION, location = globalThis.location, baseURI = globalThis.document?.baseURI, store = globalThis } = {}) {
  try {
    if (version === 'dev') return false;
    if (store[EARLY_KEY]) return false; // 已經發過，或 loader 已經開始
    const params = new URLSearchParams(location?.search ?? '');
    if (params.get('test') === '1' && params.has('data')) return false; // 測試用的另一份資料：loader 照舊逐檔讀
    const url = packUrl(new URL('data/', baseURI), { version });
    const promise = requestPack(url);
    Promise.resolve(promise).catch(() => {}); // 標記為已處理：沒人接手或失敗時不出現未處理的 rejection（接手的人照樣拿得到錯誤）
    store[EARLY_KEY] = { url, promise };
    return true;
  } catch {
    return false;
  }
}

/**
 * data-loader 呼叫：網址相同時接手提早的請求（回傳它的 promise），否則回 null。只接手一次：
 * 不論接不接手，交接點都換成已取走的標記（之後才執行的 early.js 也不會再發請求）。
 */
export function takeEarlyPack(url, store = globalThis) {
  let early = null;
  try {
    early = store[EARLY_KEY];
    store[EARLY_KEY] = TAKEN;
  } catch { /* 交接點壞掉就當作沒有 */ }
  if (!early || early.taken || early.url !== url || typeof early.promise?.then !== 'function') return null;
  return early.promise;
}
