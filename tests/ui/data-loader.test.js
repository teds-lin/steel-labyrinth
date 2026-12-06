// 瀏覽器端 data-loader 的 loadBundle：隊伍上限檢查（partyOverflow）只在本機開發／E2E（ASSET_VERSION 'dev'）跑，
// 正式版（tools/stamp-urls.mjs 改寫過 ASSET_VERSION）開機時略過；呼叫端可以用 { partyFlow } 明確指定。
// fetch 用假的（讀 tests/fixtures/m5，經 tests/lib/bad-data.js 改成會超員）；ASSET_VERSION 用 vi.doMock 換掉 version.js。
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { M5_FIXTURE_DIR } from './load-fixture.js';
import { overflowPatch, brokenRefPatch, readPatched, MISSING_DIALOGUE } from '../lib/bad-data.js';

const BASE = new URL('http://localhost/data/');
const PARTY = /隊伍上限/;

/** 假 fetch：資料目錄底下的檔案由 M5 測試資料（經 patch）提供，不存在回 404；網址的 ?v= 不影響內容。 */
function fakeFetch(patch) {
  const seen = [];
  const fn = async (url) => {
    const u = new URL(url);
    seen.push(u);
    const rel = decodeURIComponent(u.pathname.slice(BASE.pathname.length));
    const data = readPatched(M5_FIXTURE_DIR, rel, patch);
    if (data === undefined) return { ok: false, status: 404, text: async () => 'not found' };
    return { ok: true, status: 200, text: async () => JSON.stringify(data) };
  };
  return { fn, seen };
}

/** 以指定的 ASSET_VERSION 重新載入 data-loader（version.js 換成假的）。 */
async function loaderWith(version) {
  vi.resetModules();
  vi.doMock('../../web/src/version.js', () => ({ GAME_VERSION: version === 'dev' ? 'dev' : '2026.12.06', ASSET_VERSION: version }));
  return import('../../web/src/data-loader.js');
}

let fetchMock;
beforeEach(() => {
  fetchMock = fakeFetch(overflowPatch);
  vi.stubGlobal('fetch', fetchMock.fn);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock('../../web/src/version.js');
  vi.resetModules();
});

describe('loadBundle：隊伍上限檢查的預設值依 ASSET_VERSION', () => {
  it("dev（本機開發、E2E）：預設跑完整檢查，會超員的資料報隊伍上限", async () => {
    const { loadBundle } = await loaderWith('dev');
    const { bundle, errors } = await loadBundle(BASE);
    expect(bundle).not.toBeNull();
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(PARTY);
    expect(fetchMock.seen.every((u) => !u.searchParams.has('v'))).toBe(true); // 確認真的是 dev 版
  });

  it('正式版（ASSET_VERSION 已改寫）：預設略過隊伍上限，同一份資料載入成功', async () => {
    const { loadBundle } = await loaderWith('2026.12.06-abc1234');
    const { bundle, errors } = await loadBundle(BASE);
    expect(errors).toEqual([]);
    expect(bundle.characters.map((c) => c.id)).toContain('test_ally_a');
    expect(fetchMock.seen.every((u) => u.searchParams.get('v') === '2026.12.06-abc1234')).toBe(true); // 確認真的是正式版
  });

  it('明確指定 partyFlow 時以指定為準（兩種版本都一樣）', async () => {
    for (const v of ['dev', '2026.12.06-abc1234']) {
      const { loadBundle } = await loaderWith(v);
      expect((await loadBundle(BASE, { partyFlow: true })).errors.some((e) => PARTY.test(e)), v).toBe(true);
      expect((await loadBundle(BASE, { partyFlow: false })).errors, v).toEqual([]);
    }
  });

  it('正式版仍擋交叉引用壞掉的資料（部署後新舊混用的保護還在）', async () => {
    vi.stubGlobal('fetch', fakeFetch(brokenRefPatch).fn);
    const { loadBundle } = await loaderWith('2026.12.06-abc1234');
    const { errors } = await loadBundle(BASE);
    expect(errors.some((e) => e.includes(MISSING_DIALOGUE)), errors.join('\n')).toBe(true);
    expect(errors.some((e) => PARTY.test(e))).toBe(false);
  });
});
