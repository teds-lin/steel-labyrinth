// 發布用的合併資料檔 data/pack.json（web/src/data-pack.js 讀它）。只在發布時產生（tools/build-pack.mjs），不進 repo。
// 內容＝瀏覽器 data-loader 逐檔讀取時會讀的每一個檔案：用同一份 collectBundle 走一遍、把讀到的內容記下來，
// 所以「pack 裡有哪些檔案」不會和瀏覽器的組法分岔。
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { collectBundle, finishBundle, bundleFromPack } from '../../web/src/data-loader.js';
import { PACK_FORMAT, PACK_FILE } from '../../web/src/data-pack.js';

export { PACK_FORMAT, PACK_FILE };

/** 讀資料目錄的檔案：不存在回 undefined；JSON 壞掉直接丟錯（發布時不該發生，CI 的 npm run check 已讀過）。 */
export function dirReader(dir) {
  return (rel) => {
    const p = join(dir, rel);
    if (!existsSync(p)) return undefined;
    try {
      return JSON.parse(readFileSync(p, 'utf8'));
    } catch (e) {
      throw new Error(`${rel}：JSON 解析失敗：${e.message}`);
    }
  };
}

/** collectBundle 用的讀檔函式（read(rel) 回傳內容或 undefined）；onRead(rel, obj) 記錄讀到的檔案。 */
function collectReader(read, onRead = () => {}) {
  return async (rel, errors, { optional = false } = {}) => {
    const obj = read(rel);
    if (obj === undefined) {
      if (optional) return [];
      errors.push(`${rel}：讀不到檔案（不存在）`);
      return undefined;
    }
    onRead(rel, obj);
    return obj;
  };
}

/**
 * read(rel)：回傳資料目錄裡 rel 的內容，不存在回 undefined。
 * 回傳 { pack, errors }：pack＝{ format, version, manifest, files }；errors＝讀檔層級的問題（缺檔、檔名與 id 不符）。
 */
export async function packFromReader(read, version) {
  let manifest;
  const files = {};
  const { errors } = await collectBundle(collectReader(read, (rel, obj) => {
    if (rel === 'manifest.json') manifest = obj;
    else files[rel] = obj;
  }));
  return { pack: { format: PACK_FORMAT, version, manifest, files }, errors };
}

/** 從資料目錄產生 pack。 */
export function buildPack(dataDir, version) {
  return packFromReader(dirReader(dataDir), version);
}

/**
 * 驗 pack（應傳入 JSON 來回一次之後的物件＝瀏覽器實際拿到的內容）；version＝預期的版本（樹上 src/version.js 的 ASSET_VERSION）：
 * 1. 瀏覽器會用它（外層格式、版本等於 version、完整）；2. 組出的 bundle 通過完整的 validateBundle（含隊伍上限）；
 * 3. 與直接從資料目錄逐檔組出的 bundle 完全相同（例如 1e400 這種 JSON 來回一次會變的內容）。回傳問題清單（空＝通過）。
 */
export async function checkPack(pack, dataDir, version) {
  if (pack?.version !== version) return [`pack 的 version「${pack?.version}」與預期的 ASSET_VERSION「${version}」不同`];
  const fromPack = await bundleFromPack(pack, { partyFlow: true, version });
  if (!fromPack) return ['pack 的格式不對或不完整，瀏覽器不會使用它'];
  if (fromPack.errors.length) return fromPack.errors;
  const fromDir = finishBundle(await collectBundle(collectReader(dirReader(dataDir))), { partyFlow: true });
  if (!isDeepStrictEqual(fromPack, fromDir)) return ['pack 組出的 bundle 與逐檔組出的不同'];
  return [];
}
