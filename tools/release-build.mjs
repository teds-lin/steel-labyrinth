#!/usr/bin/env node
// 用法：node tools/release-build.mjs [web 目錄，預設 web]
// 發布建置：GitHub Actions（.github/workflows/pages.yml）與 stamped-build E2E（tests/e2e/stamped-build.spec.js）共用這一支，
// 步驟與順序相同。差別只有一處：CI 在原地改寫 web/，所以第 3 步的工具（tools/lib/pack.mjs 匯入 web/src/data-loader.js 等）
// 載入的是已加上 ?v= 的模組；stamped-build E2E 改寫的是複本，工具載入的仍是 repo 裡沒改寫的模組。
// 原地執行的情況由 tests/core/build-pack.test.js 在暫存複本裡模擬（「CI 原地執行」）。依序執行，任何一步失敗就停（exit 1）：
//   1. tools/stamp-version.mjs：寫入玩家看得到的版本號（GAME_VERSION）；
//   2. tools/stamp-urls.mjs：同源資源網址加上 ?v=<ASSET_VERSION>，並驗證沒有漏網之魚；
//   3. tools/build-pack.mjs：產生合併資料檔 data/pack.json（version＝ASSET_VERSION），並用完整檢查驗過。
// 只改工作區（Actions 的 checkout 或測試的複本），不 commit。需要 git 歷史（Actions 的 checkout 要 fetch-depth: 0）。
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = resolve(process.argv[2] ?? join(root, 'web'));

const steps = [
  ['stamp-version.mjs', join(dir, 'src', 'version.js')],
  ['stamp-urls.mjs', dir],
  ['build-pack.mjs', dir],
];
for (const [tool, arg] of steps) {
  const r = spawnSync(process.execPath, [join(root, 'tools', tool), arg], { stdio: 'inherit', env: process.env });
  if (r.status !== 0) {
    console.error(`發布建置失敗：tools/${tool} 結束碼 ${r.status ?? r.signal ?? r.error?.message}`);
    process.exit(1);
  }
}
console.log(`發布建置完成（${dir}）`);
