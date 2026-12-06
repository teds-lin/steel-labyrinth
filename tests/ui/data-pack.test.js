// 開機加速第二階段：正式版從單一合併檔 data/pack.json 組 bundle（tools/build-pack.mjs 在 CI 產生，不進 repo），
// 並由 web/src/early.js 在 <head> 提早發出同一個請求、交給 data-loader 接手。
// - pack 組出的 bundle 必須和逐檔組出的一模一樣（真實 web/data），讀檔層級的檢查（檔名與 id 不符）也照樣成立；
// - pack 404、版本不一致、格式錯誤、不完整、網路錯誤：一律退回逐檔讀取（＝原本的行為），不新增錯誤畫面；
// - 只有正式版（ASSET_VERSION 不是 'dev'）而且讀預設 data/（沒有 ?test=1&data=）才讀 pack；
// - 提早的請求只被接手一次、網址不同就不接手、提早的請求失敗就重抓；early 絕不丟出錯誤。
// fetch 用假的（vi.stubGlobal），ASSET_VERSION 用 vi.doMock 換掉 version.js（同 tests/ui/data-loader.test.js）。
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { M5_FIXTURE_DIR, WEB_DATA_DIR } from './load-fixture.js';
import { brokenRefPatch, readPatched, patchPack, MISSING_DIALOGUE } from '../lib/bad-data.js';
import { buildPack, packFromReader } from '../../tools/lib/pack.mjs';

const ORIGIN = 'http://localhost/';
const BASE = new URL('data/', ORIGIN);
const V = '2026.12.06.1-abc1234';
const EARLY_KEY = '__slEarlyPack';
const same = (rel, data) => data;

const notFound = () => ({ ok: false, status: 404, text: async () => 'not found' });
const okText = (text) => ({ ok: true, status: 200, text: async () => text });

/**
 * 假 fetch：BASE 底下的檔案由 dir（經 patch）提供，不存在回 404；網址的 ?v= 不影響內容。
 * pack：undefined＝404；物件＝JSON；字串＝原始文字；Error＝網路錯誤（reject）。
 */
function fakeFetch({ dir = M5_FIXTURE_DIR, patch = same, pack } = {}) {
  const seen = [];
  const calls = [];
  const fn = async (url, init) => {
    const u = new URL(url);
    seen.push(u);
    calls.push([String(url), init]);
    const rel = decodeURIComponent(u.pathname.slice(BASE.pathname.length));
    if (rel === 'pack.json') {
      if (pack instanceof Error) throw pack;
      if (pack === undefined) return notFound();
      return okText(typeof pack === 'string' ? pack : JSON.stringify(pack));
    }
    const data = readPatched(dir, rel, patch);
    return data === undefined ? notFound() : okText(JSON.stringify(data));
  };
  const rels = () => seen.map((u) => u.pathname.slice(BASE.pathname.length));
  return { fn, seen, calls, rels, packRequests: () => rels().filter((r) => r === 'pack.json').length };
}

function use(f) {
  vi.stubGlobal('fetch', f.fn);
  return f;
}

/** 以指定的 ASSET_VERSION 重新載入模組（version.js 換成假的）。 */
async function modulesWith(version) {
  vi.resetModules();
  vi.doMock('../../web/src/version.js', () => ({ GAME_VERSION: version === 'dev' ? 'dev' : '2026.12.06.1', ASSET_VERSION: version }));
  const loader = await import('../../web/src/data-loader.js');
  const pack = await import('../../web/src/data-pack.js');
  return { ...loader, ...pack };
}

/** M5 測試資料（經 patch）組成的 pack。 */
async function m5Pack({ patch = same, version = V } = {}) {
  const { pack, errors } = await packFromReader((rel) => readPatched(M5_FIXTURE_DIR, rel, patch), version);
  return { pack, errors };
}

beforeEach(() => {
  delete globalThis[EARLY_KEY];
});
afterEach(() => {
  delete globalThis[EARLY_KEY];
  vi.unstubAllGlobals();
  vi.doUnmock('../../web/src/version.js');
  vi.resetModules();
});

describe('pack 組出的 bundle 與逐檔組出的完全相同', () => {
  it('真實 web/data：bundle（含頭像）與錯誤都相同；pack 模式只發 1 個請求', async () => {
    const { pack, errors: buildErrors } = await buildPack(WEB_DATA_DIR, V);
    expect(buildErrors).toEqual([]);
    const { loadBundle } = await modulesWith(V);

    const viaPack = use(fakeFetch({ dir: WEB_DATA_DIR, pack: JSON.parse(JSON.stringify(pack)) }));
    const a = await loadBundle(BASE, { pack: true });
    expect(viaPack.rels()).toEqual(['pack.json']);

    const perFile = use(fakeFetch({ dir: WEB_DATA_DIR }));
    const b = await loadBundle(BASE, { pack: false });
    expect(perFile.packRequests()).toBe(0);
    expect(perFile.rels().length).toBeGreaterThan(100);

    expect(a.errors).toEqual([]);
    expect(b.errors).toEqual([]);
    expect(a.bundle.portraits.length).toBeGreaterThan(0);
    expect(a.bundle).toEqual(b.bundle);
  });

  it('讀檔層級的檢查照樣成立：檔名與內容 id 不符時，pack 與逐檔回報相同的錯誤', async () => {
    const manifest = readPatched(M5_FIXTURE_DIR, 'manifest.json', same);
    const victim = manifest.files.story[0];
    const renamed = (rel, data) => (rel === `story/${victim}.json` ? { ...data, id: 'test_wrong_id' } : data);
    const { pack } = await m5Pack({ patch: renamed });
    const { loadBundle } = await modulesWith(V);

    const viaPack = use(fakeFetch({ patch: renamed, pack }));
    const a = await loadBundle(BASE, { pack: true });
    expect(viaPack.rels()).toEqual(['pack.json']);
    use(fakeFetch({ patch: renamed }));
    const b = await loadBundle(BASE, { pack: false });

    expect(a.errors.some((e) => e.includes(`檔名是「${victim}」但內容的 id 是「test_wrong_id」`)), a.errors.join('\n')).toBe(true);
    expect(a.errors).toEqual(b.errors);
    expect(a.bundle).toEqual(b.bundle);
  });

  it('內容規則照樣檢查：pack 裡交叉引用壞掉 → 回報錯誤，不退回逐檔', async () => {
    const { pack } = await m5Pack({ patch: brokenRefPatch });
    // E2E 用 patchPack 改壞發布版的 pack.json：結果要和「從改壞的檔案產生 pack」相同
    expect(patchPack((await m5Pack()).pack, brokenRefPatch)).toEqual(pack);
    const { loadBundle } = await modulesWith(V);
    const f = use(fakeFetch({ pack }));
    const { errors } = await loadBundle(BASE, { pack: true });
    expect(errors.some((e) => e.includes(MISSING_DIALOGUE)), errors.join('\n')).toBe(true);
    expect(f.rels()).toEqual(['pack.json']);
  });
});

describe('pack 不能用時退回逐檔讀取（結果與原本相同）', () => {
  const cases = {
    '404': () => undefined,
    '版本不一致（部署後新舊混用）': (p) => ({ ...p, version: '2026.12.05.1-0000000' }),
    'JSON 壞掉': (p) => JSON.stringify(p).slice(0, 500),
    'format 不對': (p) => ({ ...p, format: 999 }),
    '沒有 files': ({ files: _f, ...rest }) => rest,
    'files 是陣列': (p) => ({ ...p, files: [] }),
    '沒有 manifest': ({ manifest: _m, ...rest }) => rest,
    '不是物件': () => 'null',
    '缺了 manifest 列出的檔案（不完整）': (p) => {
      const files = { ...p.files };
      delete files[`story/${p.manifest.files.story[0]}.json`];
      return { ...p, files };
    },
    '缺了 tiles.json': (p) => {
      const files = { ...p.files };
      delete files['tiles.json'];
      return { ...p, files };
    },
    '網路錯誤': () => new TypeError('Failed to fetch'),
  };
  for (const [name, mutate] of Object.entries(cases)) {
    it(name, async () => {
      const { pack } = await m5Pack();
      const { loadBundle } = await modulesWith(V);
      use(fakeFetch());
      const expected = await loadBundle(BASE, { pack: false });

      const f = use(fakeFetch({ pack: mutate(structuredClone(pack)) }));
      const got = await loadBundle(BASE, { pack: true });
      expect(f.packRequests()).toBe(1);
      expect(f.rels()).toContain('manifest.json'); // 真的退回逐檔
      expect(f.rels().length).toBeGreaterThan(5);
      expect(got.errors).toEqual([]);
      expect(got).toEqual(expected);
    });
  }

  it('退回逐檔時，壞資料的錯誤訊息與原本相同（例如交叉引用壞掉）', async () => {
    const { loadBundle } = await modulesWith(V);
    use(fakeFetch({ patch: brokenRefPatch }));
    const expected = await loadBundle(BASE, { pack: false });
    expect(expected.errors.some((e) => e.includes(MISSING_DIALOGUE))).toBe(true);
    use(fakeFetch({ patch: brokenRefPatch, pack: undefined }));
    expect(await loadBundle(BASE, { pack: true })).toEqual(expected);
  });
});

describe('什麼時候讀 pack', () => {
  const docAt = (href) => vi.stubGlobal('document', { baseURI: href });

  it('正式版、預設 data/：讀 pack（網址帶 ?v=、cache: no-cache）', async () => {
    docAt(`${ORIGIN}?test=1`);
    const { pack } = await m5Pack();
    const { loadBundle } = await modulesWith(V);
    const f = use(fakeFetch({ pack }));
    const { errors } = await loadBundle(new URL('data/', `${ORIGIN}?test=1`));
    expect(errors).toEqual([]);
    expect(f.calls).toEqual([[`${ORIGIN}data/pack.json?v=${V}`, { cache: 'no-cache' }]]);
  });

  it('正式版、?test=1&data= 指到別的資料夾：照舊逐檔，不讀 pack', async () => {
    docAt(`${ORIGIN}?test=1&data=__fixture/x/`);
    const { pack } = await m5Pack();
    const { loadBundle } = await modulesWith(V);
    const f = use(fakeFetch({ pack }));
    const other = new URL('__fixture/x/', ORIGIN);
    await loadBundle(other);
    expect(f.seen.some((u) => u.pathname.endsWith('/pack.json'))).toBe(false);
  });

  it("本機開發（ASSET_VERSION 'dev'）：照舊逐檔，不讀 pack", async () => {
    docAt(ORIGIN);
    const { pack } = await m5Pack({ version: 'dev' });
    const { loadBundle } = await modulesWith('dev');
    const f = use(fakeFetch({ pack }));
    const { errors } = await loadBundle(BASE);
    expect(errors).toEqual([]);
    expect(f.packRequests()).toBe(0);
  });
});

describe('提早抓（web/src/early.js → data-pack.js 的 startEarlyPack）', () => {
  const loc = (search = '') => ({ search, href: `${ORIGIN}${search}` });

  it('正式版：發出和 loader 完全相同的請求（同網址、同 cache 設定）', async () => {
    const { pack } = await m5Pack();
    const { startEarlyPack, loadBundle } = await modulesWith(V);
    const early = use(fakeFetch({ pack }));
    startEarlyPack({ location: loc(), baseURI: ORIGIN });
    expect(early.calls).toHaveLength(1);

    delete globalThis[EARLY_KEY];
    const direct = use(fakeFetch({ pack }));
    await loadBundle(BASE, { pack: true });
    expect(direct.calls[0]).toEqual(early.calls[0]);
  });

  it("本機開發（'dev'）、?test=1&data=：不提早抓", async () => {
    let m = await modulesWith('dev');
    let f = use(fakeFetch());
    m.startEarlyPack({ location: loc(), baseURI: ORIGIN });
    expect(f.calls).toHaveLength(0);
    expect(globalThis[EARLY_KEY]).toBeUndefined();

    m = await modulesWith(V);
    f = use(fakeFetch());
    m.startEarlyPack({ location: loc('?test=1&data=__fixture/x/'), baseURI: `${ORIGIN}?test=1&data=__fixture/x/` });
    expect(f.calls).toHaveLength(0);
  });

  it('loader 接手提早的請求：整個開機只有 1 個 pack 請求', async () => {
    const { pack } = await m5Pack();
    const { startEarlyPack, loadBundle } = await modulesWith(V);
    const f = use(fakeFetch({ pack }));
    startEarlyPack({ location: loc(), baseURI: ORIGIN });
    const { errors } = await loadBundle(BASE, { pack: true });
    expect(errors).toEqual([]);
    expect(f.rels()).toEqual(['pack.json']);
  });

  it('只接手一次：第二次載入自己抓；loader 開始之後 early 才執行也不會再發請求', async () => {
    const { pack } = await m5Pack();
    const { startEarlyPack, loadBundle } = await modulesWith(V);
    const f = use(fakeFetch({ pack }));
    startEarlyPack({ location: loc(), baseURI: ORIGIN });
    await loadBundle(BASE, { pack: true });
    await loadBundle(BASE, { pack: true });
    expect(f.packRequests()).toBe(2);
    startEarlyPack({ location: loc(), baseURI: ORIGIN }); // 比 loader 晚執行（極少見）：不再發請求
    expect(f.packRequests()).toBe(2);
  });

  it('網址不同（例如別的 base）就不接手，自己抓', async () => {
    const { pack } = await m5Pack();
    const { startEarlyPack, loadBundle } = await modulesWith(V);
    const f = use(fakeFetch({ pack }));
    startEarlyPack({ location: loc(), baseURI: 'http://localhost/other/' }); // → /other/data/pack.json
    await loadBundle(BASE, { pack: true });
    expect(f.seen.map((u) => u.pathname)).toEqual(['/other/data/pack.json', '/data/pack.json']);
  });

  it('提早的請求失敗（網路錯誤）：loader 重抓，照樣用 pack', async () => {
    const { pack } = await m5Pack();
    const { startEarlyPack, loadBundle } = await modulesWith(V);
    use(fakeFetch({ pack: new TypeError('Failed to fetch') }));
    startEarlyPack({ location: loc(), baseURI: ORIGIN });
    const f = use(fakeFetch({ pack }));
    const { errors } = await loadBundle(BASE, { pack: true });
    expect(errors).toEqual([]);
    expect(f.rels()).toEqual(['pack.json']);
  });

  it('絕不丟出錯誤：fetch 同步丟錯、reject、沒有 fetch、location 壞掉都安靜略過（沒有未處理的 rejection）', async () => {
    const { startEarlyPack } = await modulesWith(V);
    const unhandled = [];
    const onUnhandled = (e) => unhandled.push(e);
    process.on('unhandledRejection', onUnhandled);
    try {
      vi.stubGlobal('fetch', () => { throw new Error('sync boom'); });
      expect(() => startEarlyPack({ location: loc(), baseURI: ORIGIN })).not.toThrow();
      delete globalThis[EARLY_KEY];
      vi.stubGlobal('fetch', () => Promise.reject(new Error('async boom')));
      expect(() => startEarlyPack({ location: loc(), baseURI: ORIGIN })).not.toThrow();
      delete globalThis[EARLY_KEY];
      vi.stubGlobal('fetch', undefined);
      expect(() => startEarlyPack({ location: loc(), baseURI: ORIGIN })).not.toThrow();
      delete globalThis[EARLY_KEY];
      expect(() => startEarlyPack({ location: null, baseURI: 'not a url' })).not.toThrow();
      await new Promise((r) => setTimeout(r, 20));
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
    expect(unhandled).toEqual([]);
  });

  it('early.js 本身：只 import 小模組（不拉進驗證程式），呼叫包在 try 裡', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../../web/src/early.js', import.meta.url), 'utf8');
    const imports = [...src.matchAll(/^import\s+(?:[^'"]*from\s+)?['"]([^'"]+)['"]/gm)].map((m) => m[1]).sort();
    expect(imports).toEqual(['./asset-url.js', './data-pack.js', './version.js']);
    expect(src).toMatch(/try\s*\{\s*startEarlyPack\(\);?\s*\}\s*catch/);
    const dp = readFileSync(new URL('../../web/src/data-pack.js', import.meta.url), 'utf8');
    const dpImports = [...dp.matchAll(/^import\s+(?:[^'"]*from\s+)?['"]([^'"]+)['"]/gm)].map((m) => m[1]).sort();
    expect(dpImports).toEqual(['./asset-url.js', './version.js']);
  });
});
