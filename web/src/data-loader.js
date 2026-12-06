// 瀏覽器端組 bundle：格式與 tools/lib/bundle.mjs 相同（manifest＋files 列出的檔案＋戰鬥資料四個固定檔）。
// 讀檔層級的問題（缺檔、JSON 壞、檔名與 id 不符）收進 errors，內容規則交給 core/validate.js。
// 正式版另有合併檔 data/pack.json（見 data-pack.js）：讀得到而且版本相符時從它組 bundle，組法與逐檔完全相同（同一份 collectBundle）。
import { validateBundle, portraitErrors } from './core/validate.js';
import { assetUrl } from './asset-url.js';
import { ASSET_VERSION } from './version.js';
import { PACK_FORMAT, packUrl, requestPack, takeEarlyPack } from './data-pack.js';

/** 戰鬥資料的固定檔名（manifest.files 不列，與 tools/lib/bundle.mjs 的 BATTLE_FILES 相同）；不存在時視為空陣列。 */
export const BATTLE_FILES = ['characters', 'skills', 'enemies', 'encounters'];

async function fetchJson(base, rel, errors, { optional = false } = {}) {
  let res;
  try {
    // no-cache：每次都向伺服器確認（資料 JSON 本來就不會直接用過期快取）；?v=<ASSET_VERSION>（見 asset-url.js）另外讓每一版的網址不同
    res = await fetch(assetUrl(new URL(rel, base)), { cache: 'no-cache' });
  } catch (e) {
    errors.push(`${rel}：讀不到檔案（網路錯誤：${e?.message ?? e}）`);
    return undefined;
  }
  if (optional && res.status === 404) return [];
  if (!res.ok) {
    errors.push(`${rel}：讀不到檔案（HTTP ${res.status}）`);
    return undefined;
  }
  try {
    return JSON.parse(await res.text());
  } catch (e) {
    errors.push(`${rel}：JSON 解析失敗：${e.message}`);
    return undefined;
  }
}

/**
 * 依 manifest 讀齊所有檔案（還沒驗證）。read(rel, errors, { optional }) 回傳內容；讀不到時回 undefined 並把原因放進 errors，
 * optional 的檔案不存在回 []。逐檔讀取、pack、發布時產生 pack（tools/lib/pack.mjs）都用這一份，保證三者讀的檔案與組法相同。
 * 回傳 { bundle, portraits, errors }；manifest 讀不到時 bundle 是 null。
 */
export async function collectBundle(read) {
  const errors = [];
  const manifest = await read('manifest.json', errors);
  if (manifest === undefined) return { bundle: null, portraits: undefined, errors };
  const files = manifest?.files ?? {};
  const listOf = (kind) => (Array.isArray(files[kind]) ? files[kind] : []);
  const loadKind = async (kind) => {
    const objs = await Promise.all(listOf(kind).map(async (id) => {
      const rel = `${kind}/${id}.json`;
      const obj = await read(rel, errors);
      if (obj === undefined) return null;
      if (obj?.id !== id) errors.push(`${rel}：檔名是「${id}」但內容的 id 是「${obj?.id}」`);
      return obj;
    }));
    return objs.filter((o) => o !== null);
  };
  const [tiles, items, lineages, maps, story, ...battle] = await Promise.all([
    read('tiles.json', errors),
    read('items.json', errors),
    loadKind('lineages'),
    loadKind('maps'),
    loadKind('story'),
    ...BATTLE_FILES.map((kind) => read(`${kind}.json`, errors, { optional: true })),
    read('portraits.json', [], { optional: true }), // M7 對話頭像：出錯只是沒有頭像，不擋遊戲（錯誤不計入 errors）
  ]);
  const bundle = { manifest, tiles, items, lineages, maps, story };
  BATTLE_FILES.forEach((kind, i) => { bundle[kind] = battle[i] ?? []; });
  return { bundle, portraits: battle[BATTLE_FILES.length], errors };
}

/** collectBundle 的結果 → 驗證（讀檔沒有錯誤時）＋掛上頭像。回傳 { bundle, errors }。 */
export function finishBundle({ bundle, portraits, errors }, { partyFlow = true } = {}) {
  if (!bundle) return { bundle: null, errors };
  if (errors.length === 0) errors.push(...validateBundle(bundle, { partyFlow }));
  // 頭像在驗證之後才掛上：形狀不對時（validate 會報錯）改成空陣列，不讓整個遊戲載入失敗
  bundle.portraits = Array.isArray(portraits) && portraitErrors(portraits).length === 0 ? portraits : [];
  return { bundle, errors };
}

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** pack 的外層格式對不對、是不是這一版（version 不同＝部署後新舊混用，不能用）。 */
export function isPack(pack, version = ASSET_VERSION) {
  return isObject(pack) && pack.format === PACK_FORMAT && typeof pack.version === 'string' && pack.version === version
    && isObject(pack.manifest) && isObject(pack.files);
}

/**
 * 從 pack 組 bundle（組法與逐檔完全相同，含讀檔層級的檢查與驗證）。
 * pack 不能用時回 null（外層格式不對、版本不同、缺了逐檔讀取時一定要有的檔案），呼叫端改用逐檔讀取。
 */
export async function bundleFromPack(pack, { partyFlow = true, version = ASSET_VERSION } = {}) {
  if (!isPack(pack, version)) return null;
  let incomplete = false;
  const read = async (rel, _errors, { optional = false } = {}) => {
    if (rel === 'manifest.json') return pack.manifest;
    if (Object.hasOwn(pack.files, rel)) return pack.files[rel];
    if (optional) return []; // 和逐檔讀取的 404 相同
    incomplete = true;
    return undefined;
  };
  const collected = await collectBundle(read);
  if (incomplete) return null;
  return finishBundle(collected, { partyFlow });
}

/** 讀 pack：提早的請求（early.js）能接手就接手，失敗就重抓一次；404、HTTP 錯誤、JSON 壞掉都回 null。 */
async function fetchPack(base) {
  const url = packUrl(base);
  let res = null;
  const early = takeEarlyPack(url);
  if (early) {
    try { res = await early; } catch { res = null; } // 提早的請求網路錯誤：下面重抓
  }
  if (!res) {
    try { res = await requestPack(url); } catch { return null; }
  }
  try {
    if (!res?.ok) return null;
    return JSON.parse(await res.text());
  } catch {
    return null;
  }
}

/** baseUrl 是不是預設的資料目錄 data/（沒有 ?test=1&data=）。 */
function isDefaultDataBase(baseUrl) {
  try {
    const doc = globalThis.document?.baseURI;
    return !!doc && new URL('data/', doc).href === new URL(baseUrl).href;
  } catch {
    return false;
  }
}

/**
 * 回傳 { bundle, errors }；errors 含讀檔錯誤與 validateBundle 的內容錯誤。
 * partyFlow：要不要跑隊伍上限檢查。預設只在本機開發與本機 E2E（ASSET_VERSION 'dev'）跑；正式版（tools/stamp-urls.mjs 改寫過 ASSET_VERSION，
 * 含對正式網站跑的 E2E 與 stamped-build 測試）開機時略過——CI 已用同一份完整檢查驗過發布資料，它又佔玩家端驗證約 3/4 的時間；
 * 新舊混用時的取捨見 validateBundle 的說明。
 * pack：要不要先試合併檔 data/pack.json。預設只在正式版而且讀預設 data/ 時試；不能用就退回逐檔讀取（結果與錯誤訊息和以前相同）。
 */
export async function loadBundle(baseUrl = new URL('data/', document.baseURI), {
  partyFlow = ASSET_VERSION === 'dev',
  pack = ASSET_VERSION !== 'dev' && isDefaultDataBase(baseUrl),
} = {}) {
  if (pack) {
    const fromPack = await bundleFromPack(await fetchPack(baseUrl), { partyFlow });
    if (fromPack) return fromPack;
  }
  return finishBundle(await collectBundle((rel, errors, opts) => fetchJson(baseUrl, rel, errors, opts)), { partyFlow });
}
