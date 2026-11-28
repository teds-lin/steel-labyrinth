// 廣告攔截器的過濾清單會依網址路徑擋檔案（回應是 net::ERR_BLOCKED_BY_CLIENT）。被擋的若是模組圖裡的 .js，整個遊戲就開不了。
// 事故（2026-11-28）：EasyPrivacy 的 /\/stat\.js\?/ 擋到發布版的 src/core/battle/stat.js?v=…，裝了攔截器的玩家只看到「載入失敗」。
// 這裡只放常見清單裡、會打到一般檔名的路徑規則；完整比對（EasyList、EasyPrivacy、uBlock、AdGuard）用私有 repo 的 tools/blocker-check/。
import { describe, it, expect } from 'vitest';
import { readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const WEB = resolve(import.meta.dirname, '../../web');
const BASE = '/steel-labyrinth/';
const V = '2026.11.28.10-abc1234'; // 發布版每個同源網址都帶 ?v=<版本>

const BLOCKER_PATTERNS = [
  /\/stat\.js\?/, // EasyPrivacy
  /\/(ads?|adv|advert|adverts|advertising|adserver|banners?|track|tracking|tracker|beacon|telemetry|pixel)\.(js|json|png|gif)\?/i,
  /\/(ads|adserver|banners|tracking)\//i,
];

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe('檔名不會被廣告攔截器擋掉', () => {
  it('web/ 底下每個檔案的發布網址都不符合常見的攔截規則', () => {
    const hits = walk(WEB)
      .map((p) => `${BASE}${relative(WEB, p).split('\\').join('/')}?v=${V}`)
      .filter((url) => BLOCKER_PATTERNS.some((re) => re.test(url)));
    expect(hits).toEqual([]);
  });
  it('規則本身有效：舊檔名 stat.js 會被擋', () => {
    expect(BLOCKER_PATTERNS.some((re) => re.test(`${BASE}src/core/battle/stat.js?v=${V}`))).toBe(true);
  });
});
