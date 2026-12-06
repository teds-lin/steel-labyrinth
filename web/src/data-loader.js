// 瀏覽器端組 bundle：格式與 tools/lib/bundle.mjs 相同（manifest＋files 列出的檔案＋戰鬥資料四個固定檔）。
// 讀檔層級的問題（缺檔、JSON 壞、檔名與 id 不符）收進 errors，內容規則交給 core/validate.js。
import { validateBundle, portraitErrors } from './core/validate.js';
import { assetUrl } from './asset-url.js';
import { ASSET_VERSION } from './version.js';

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
 * 回傳 { bundle, errors }；errors 含讀檔錯誤與 validateBundle 的內容錯誤。
 * partyFlow：要不要跑隊伍上限檢查。預設只在本機開發與本機 E2E（ASSET_VERSION 'dev'）跑；正式版（tools/stamp-urls.mjs 改寫過 ASSET_VERSION，
 * 含對正式網站跑的 E2E 與 stamped-build 測試）開機時略過——CI 已用同一份完整檢查驗過發布資料，它又佔玩家端驗證約 3/4 的時間；
 * 新舊混用時的取捨見 validateBundle 的說明。
 */
export async function loadBundle(baseUrl = new URL('data/', document.baseURI), { partyFlow = ASSET_VERSION === 'dev' } = {}) {
  const errors = [];
  const manifest = await fetchJson(baseUrl, 'manifest.json', errors);
  if (manifest === undefined) return { bundle: null, errors };
  const files = manifest?.files ?? {};
  const listOf = (kind) => (Array.isArray(files[kind]) ? files[kind] : []);
  const loadKind = async (kind) => {
    const objs = await Promise.all(listOf(kind).map(async (id) => {
      const rel = `${kind}/${id}.json`;
      const obj = await fetchJson(baseUrl, rel, errors);
      if (obj === undefined) return null;
      if (obj?.id !== id) errors.push(`${rel}：檔名是「${id}」但內容的 id 是「${obj?.id}」`);
      return obj;
    }));
    return objs.filter((o) => o !== null);
  };
  const [tiles, items, lineages, maps, story, ...battle] = await Promise.all([
    fetchJson(baseUrl, 'tiles.json', errors),
    fetchJson(baseUrl, 'items.json', errors),
    loadKind('lineages'),
    loadKind('maps'),
    loadKind('story'),
    ...BATTLE_FILES.map((kind) => fetchJson(baseUrl, `${kind}.json`, errors, { optional: true })),
    fetchJson(baseUrl, 'portraits.json', [], { optional: true }), // M7 對話頭像：出錯只是沒有頭像，不擋遊戲（錯誤不計入 errors）
  ]);
  const bundle = { manifest, tiles, items, lineages, maps, story };
  BATTLE_FILES.forEach((kind, i) => { bundle[kind] = battle[i] ?? []; });
  const portraits = battle[BATTLE_FILES.length];
  if (errors.length === 0) errors.push(...validateBundle(bundle, { partyFlow }));
  // 頭像在驗證之後才掛上：形狀不對時（validate 會報錯）改成空陣列，不讓整個遊戲載入失敗
  bundle.portraits = Array.isArray(portraits) && portraitErrors(portraits).length === 0 ? portraits : [];
  return { bundle, errors };
}
