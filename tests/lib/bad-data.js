// 測試用的「壞資料」：在一份合法資料夾（正式 web/data 或 tests/fixtures/m5）上逐檔修改，不寫回磁碟。
// 單元測試（tests/core/validate-party-skip.test.js、tests/ui/data-loader.test.js）與 E2E（page.route）共用同一套修改，
// 單元測試同時確認：每種修改只會產生預期的那一類錯誤（E2E 看到錯誤畫面時，原因就是它）。
// patch(rel, data, manifest)：rel 是資料目錄底下的相對路徑（例如 'characters.json'、'story/x.json'），回傳修改後的內容（不改到 data）。
import { readFileSync, existsSync } from 'node:fs';
import { join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const WEB_DATA = fileURLToPath(new URL('../../web/data/', import.meta.url));
export const TEST_ALLIES = ['test_ally_a', 'test_ally_b', 'test_ally_c'];
export const MISSING_DIALOGUE = 'dlg_test_missing';

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

/**
 * 會超員：characters.json 多三名測試隊友（複製第一名角色、換 id），開場對話的起點一次加入三人
 * → 至少主角＋3 人，超過隊伍上限 3（套在正式資料上還會加上開場已在隊上的人；只有隊伍上限檢查 partyOverflow 抓得到，其他規則都合法）。
 */
export function overflowPatch(rel, data, manifest) {
  if (rel === 'characters.json') {
    return [...data, ...TEST_ALLIES.map((id) => ({ ...structuredClone(data[0]), id, name: id }))];
  }
  const start = manifest?.start?.dialogue;
  if (/^story\/[^/]+\.json$/.test(rel) && Array.isArray(data?.dialogues) && data.dialogues.some((d) => d?.id === start)) {
    const out = structuredClone(data);
    const dlg = out.dialogues.find((d) => d.id === start);
    const node = dlg.nodes.find((n) => n.id === dlg.start);
    node.effects = [...(node.effects ?? []), ...TEST_ALLIES.map((id) => ({ join_party: id }))];
    return out;
  }
  return data;
}

/**
 * 交叉引用壞掉（模擬部署後新舊版本混用：新的地圖配上舊的劇情）：開場地圖第一個有 look 的物件，改成看一段不存在的對話。
 */
export function brokenRefPatch(rel, data, manifest) {
  if (rel !== `maps/${manifest?.start?.map}.json`) return data;
  const out = structuredClone(data);
  const obj = out.objects.find((o) => typeof o.look === 'string');
  obj.look = MISSING_DIALOGUE;
  return out;
}

/** 讀 dir/rel 並套用 patch；檔案不存在回 undefined。manifest 本身不修改。 */
export function readPatched(dir, rel, patch) {
  const p = join(dir, rel);
  if (!existsSync(p)) return undefined;
  const manifest = readJson(join(dir, 'manifest.json'));
  return rel === 'manifest.json' ? manifest : patch(rel, readJson(p), manifest);
}

/** 依 manifest 把整份資料夾讀成 bundle（格式同瀏覽器的 data-loader），每個檔案先經過 patch。 */
export function loadPatched(dir, patch) {
  const manifest = readJson(join(dir, 'manifest.json'));
  const get = (rel) => patch(rel, readJson(join(dir, rel)), manifest);
  const list = (k) => (manifest.files?.[k] ?? []).map((id) => get(`${k}/${id}.json`));
  const opt = (k) => (existsSync(join(dir, `${k}.json`)) ? get(`${k}.json`) : []);
  return {
    manifest, tiles: get('tiles.json'), items: get('items.json'),
    lineages: list('lineages'), maps: list('maps'), story: list('story'),
    characters: opt('characters'), skills: opt('skills'), enemies: opt('enemies'), encounters: opt('encounters'),
  };
}

/** 合併資料檔（data/pack.json，見 web/src/data-pack.js）的每個檔案都經過 patch；回傳新的 pack（不改到傳進來的）。 */
export function patchPack(pack, patch) {
  const files = Object.fromEntries(Object.entries(pack.files).map(([rel, data]) => [rel, patch(rel, data, pack.manifest)]));
  return { ...pack, files };
}

/** 只允許 base 底下的相對路徑。 */
function safeJoin(base, rel) {
  const p = normalize(join(base, rel));
  return p.startsWith(base.endsWith(sep) ? base : base + sep) ? p : null;
}

/**
 * E2E：?data=<prefix> 的請求改由 dir（預設正式 web/data）提供，JSON 先經過 patch。
 * 網址可能帶 ?v=<版本>（發布版），只看路徑。
 */
export async function routePatched(page, prefix, patch, dir = WEB_DATA) {
  await page.route(`**/${prefix}**`, async (route) => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname.split(`/${prefix}`)[1] ?? '');
    const p = safeJoin(dir, rel);
    if (!p || !existsSync(p)) { await route.fulfill({ status: 404, body: 'not found' }); return; }
    if (!rel.endsWith('.json')) { await route.fulfill({ path: p }); return; } // 頭像 PNG 等非 JSON：原樣回傳
    await route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(readPatched(dir, rel, patch)) });
  });
}
