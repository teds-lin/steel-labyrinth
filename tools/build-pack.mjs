#!/usr/bin/env node
// 用法：node tools/build-pack.mjs [web 目錄，預設 web]
// 發布前（tools/stamp-urls.mjs 寫入 ASSET_VERSION 之後；一般經由 tools/release-build.mjs 執行）
// 把 <web>/data 依 manifest 合併成單行的 <web>/data/pack.json：{ format, version: ASSET_VERSION, manifest, files }。
// 正式版開機時只要一個請求（web/src/data-pack.js、data-loader.js；版本不同或讀不到時退回逐檔讀取）。
// 寫出前用完整的 validateBundle 驗 pack 組出的 bundle，並確認與逐檔組出的完全相同；有任何問題就不寫出、exit 1。
// 只在 GitHub Actions 的工作區與 stamped-build E2E 的複本執行；pack.json 不進 repo（.gitignore），npm run build:data 會清掉它。
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
import { readTreeAssetVersion, ASSET_TOKEN_RE } from './lib/stamp-urls.mjs';
import { buildPack, checkPack, PACK_FILE } from './lib/pack.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = resolve(process.argv[2] ?? join(root, 'web'));
const dataDir = join(dir, 'data');

function fail(msg, list = []) {
  console.error(msg);
  for (const p of list) console.error(`  ✗ ${p}`);
  process.exit(1);
}

let version;
try {
  version = readTreeAssetVersion(dir);
} catch (e) {
  fail(`讀不到 ASSET_VERSION：${e.message}`);
}
if (version === 'dev') fail(`ASSET_VERSION 仍是 dev（${join(dir, 'src', 'version.js')}）：請先執行 node tools/stamp-version.mjs 與 node tools/stamp-urls.mjs`);
if (!ASSET_TOKEN_RE.test(version)) fail(`ASSET_VERSION 格式不合：${version}`);

let text;
try {
  const { pack, errors } = await buildPack(dataDir, version);
  if (errors.length) fail(`讀取資料失敗（${dataDir}），共 ${errors.length} 個問題：`, errors);
  text = JSON.stringify(pack);
  const problems = await checkPack(JSON.parse(text), dataDir, version); // 驗瀏覽器實際拿到的內容（JSON 來回一次）；版本要等於樹上的 ASSET_VERSION
  if (problems.length) fail(`pack 驗證失敗，共 ${problems.length} 個問題：`, problems);
} catch (e) {
  fail(`產生 pack 失敗：${e.message}`);
}
writeFileSync(join(dataDir, PACK_FILE), text);
console.log(`已寫出 ${join(dataDir, PACK_FILE)}（version ${version}、${Object.keys(JSON.parse(text).files).length} 個檔案、${(Buffer.byteLength(text) / 1024).toFixed(0)} KB）`);
