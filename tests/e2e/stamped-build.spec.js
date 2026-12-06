// 發布流程整合測試：對 web/ 的複本實際跑 tools/release-build.mjs（stamp-version＋stamp-urls＋build-pack，和 GitHub Actions 是同一支），
// 再用本機靜態伺服器（tools/serve.mjs，SERVE_ROOT 指向複本）載入，確認：
// - 遊戲正常啟動到標題畫面；
// - 沒有任何不帶版本的同源 .js／.json 請求；
// - 每個模組只載入一次（同一路徑若以不同網址載入，瀏覽器會建立兩個模組實例，例如 session 單例被複製）；
// - 遊戲資料只有 1 個合併檔 data/pack.json 的請求（src/early.js 提早發出、data-loader 接手），沒有逐檔的 JSON 請求；
//   pack 內容壞掉（交叉引用）照樣顯示錯誤畫面；pack 版本不一致（新舊混用）時退回逐檔讀取、正常進標題；
// - Google 字型很慢時，資料驗證完成後約 0.3 秒就開始畫（不等滿 2.5 秒）；
// - 正式版開機略過隊伍上限檢查（會超員的測試資料照樣進標題），但交叉引用壞掉的資料（新舊混用）仍顯示錯誤畫面（?data= 的逐檔路徑）。
// 只跑 desktop（mobile 重跑一次沒有額外意義）。複本放在 Playwright 的輸出目錄（每次執行開始時由 Playwright 清空）。
import { test, expect } from '@playwright/test';
import { cpSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { overflowPatch, brokenRefPatch, routePatched, patchPack, MISSING_DIALOGUE } from '../lib/bad-data.js';

const ROOT = resolve(import.meta.dirname, '../..');
let dir; // 改寫後的 web/ 複本
let version; // 玩家看得到的 GAME_VERSION（stamp-version 寫入，stamp-urls 不改）
let token; // 網址參數 v＝<GAME_VERSION>-<HEAD 短 SHA 7 碼>
let server;
let baseUrl;

function hashTree(d) {
  const out = {};
  const walk = (p) => {
    for (const n of readdirSync(p)) {
      const f = join(p, n);
      if (statSync(f).isDirectory()) walk(f);
      else out[relative(d, f)] = createHash('sha256').update(readFileSync(f)).digest('hex');
    }
  };
  walk(d);
  return out;
}

// 複本可能不在 repo 裡（例如 playwright --output 指到別處）：stamp-version／stamp-urls 的 git 指令一律指向本 repo
const GIT_DIR = spawnSync('git', ['rev-parse', '--absolute-git-dir'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
const node = (args) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', env: { ...process.env, GIT_DIR } });

test.describe('發布版（release-build：stamp-version＋stamp-urls＋build-pack）', () => {
  test.beforeAll(async ({}, testInfo) => {
    if (testInfo.project.name !== 'desktop') return;
    dir = testInfo.outputPath('stamped-web');
    cpSync(join(ROOT, 'web'), dir, { recursive: true });

    const rb = node([join(ROOT, 'tools', 'release-build.mjs'), dir]);
    expect(rb.status, `${rb.stdout}\n${rb.stderr}`).toBe(0);
    version = /GAME_VERSION = '([^']+)'/.exec(readFileSync(join(dir, 'src', 'version.js'), 'utf8'))[1];
    expect(version).not.toBe('dev');
    const sha = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
    token = `${version}-${sha.slice(0, 7)}`;
    const vsrc = readFileSync(join(dir, 'src', 'version.js'), 'utf8');
    expect(vsrc).toContain(`export const GAME_VERSION = '${version}';`); // 玩家看得到的版本號不變
    expect(vsrc).toContain(`export const ASSET_VERSION = '${token}';`);

    // 合併資料檔：單行、version＝網址參數
    const packText = readFileSync(join(dir, 'data', 'pack.json'), 'utf8');
    expect(packText.includes('\n')).toBe(false);
    expect(JSON.parse(packText).version).toBe(token);

    // 冪等：stamp-urls、build-pack 再跑一次，所有檔案逐位元組相同
    const before = hashTree(dir);
    for (const tool of ['stamp-urls.mjs', 'build-pack.mjs']) {
      const again = node([join(ROOT, 'tools', tool), dir]);
      expect(again.status, `${tool}\n${again.stderr}`).toBe(0);
    }
    expect(hashTree(dir)).toEqual(before);

    server = spawn(process.execPath, [join(ROOT, 'tools', 'serve.mjs')], {
      env: { ...process.env, PORT: '0', SERVE_ROOT: dir },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    baseUrl = await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('靜態伺服器 10 秒內沒有啟動')), 10_000);
      let buf = '';
      server.stdout.on('data', (d) => {
        buf += d;
        const m = /http:\/\/localhost:(\d+)\//.exec(buf);
        if (m && m[1] !== '0') { clearTimeout(t); res(m[0]); }
      });
      server.on('exit', (code) => rej(new Error(`靜態伺服器結束（${code}）`)));
    });
  });

  test.afterAll(() => {
    server?.kill();
  });

  test('遊戲正常啟動；同源 .js／.json 全部帶版本；每個模組只載入一次；遊戲資料只有 1 個 pack 請求', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', '只跑 desktop');
    const origin = new URL(baseUrl).origin;
    const reqs = [];
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (u.origin === origin) reqs.push(u);
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(`${baseUrl}?test=1`);
    await expect.poll(() => page.evaluate(() => window.__SL?.currentScene?.() ?? null), { timeout: 20_000 }).toBe('Title');
    await page.waitForTimeout(1000); // 讓啟動後的延遲請求（音訊目錄等）也送出
    expect(errors).toEqual([]);
    expect(await page.evaluate(() => window.__slBootWatch?.state)).toBe('ok');
    await expect(page.locator('#load-status')).toBeHidden();

    const assets = reqs.filter((u) => /\.(js|json)$/.test(u.pathname));
    const js = assets.filter((u) => u.pathname.endsWith('.js'));
    const json = assets.filter((u) => u.pathname.endsWith('.json'));
    expect(js.length, '應該載入了整個模組圖').toBeGreaterThan(50);
    expect(json.map((u) => u.pathname)).toEqual(expect.arrayContaining(['/audio/catalog.json']));
    const data = json.filter((u) => u.pathname.startsWith('/data/')).map((u) => u.pathname);
    expect(data, '遊戲資料只有 1 個合併檔請求（early.js 提早發出、data-loader 接手；沒有逐檔的 JSON 請求）').toEqual(['/data/pack.json']);
    expect(js.map((u) => u.pathname)).toEqual(expect.arrayContaining(['/vendor/phaser.min.js', '/src/main.js', '/src/version.js', '/src/early.js']));

    const unversioned = assets.filter((u) => u.searchParams.get('v') !== token || u.searchParams.getAll('v').length !== 1).map((u) => u.href);
    expect(unversioned, '不得有不帶（或帶錯）版本的同源 .js／.json 請求').toEqual([]);

    const byPath = {};
    for (const u of js) (byPath[u.pathname] ??= []).push(u.href);
    const dup = Object.entries(byPath).filter(([, list]) => list.length !== 1);
    expect(dup, '每個模組只能載入一次（同路徑不同網址＝兩個模組實例）').toEqual([]);
  });

  /** 攔截 data/pack.json：取得發布版的內容、經 mutate 修改後回傳。回傳攔到的請求網址清單。 */
  async function routePack(page, mutate) {
    const hits = [];
    await page.route((u) => u.pathname === '/data/pack.json', async (route) => {
      hits.push(route.request().url());
      const res = await route.fetch();
      await route.fulfill({ response: res, body: JSON.stringify(mutate(await res.json())) });
    });
    return hits;
  }
  /** 同源的遊戲資料 JSON 請求（路徑）。 */
  function watchData(page) {
    const origin = new URL(baseUrl).origin;
    const paths = [];
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (u.origin === origin && u.pathname.startsWith('/data/') && u.pathname.endsWith('.json')) paths.push(u.pathname);
    });
    return paths;
  }

  test('pack 內容壞掉（交叉引用，新舊混用）：照樣顯示「遊戲資料載入失敗」，不退回逐檔', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', '只跑 desktop');
    const hits = await routePack(page, (pack) => patchPack(pack, brokenRefPatch));
    const data = watchData(page);
    await page.goto(`${baseUrl}?test=1`);
    const box = page.locator('#boot-error');
    await expect(box).toBeVisible({ timeout: 20_000 });
    await expect(box).toContainText('遊戲資料載入失敗');
    await expect(box).toContainText(MISSING_DIALOGUE);
    expect(hits).toHaveLength(1);
    expect(data).toEqual(['/data/pack.json']);
    expect(await page.evaluate(() => window.__SL?.currentScene?.() ?? null)).not.toBe('Title');
  });

  test('pack 版本不一致（部署後新舊混用）：退回逐檔讀取，正常進標題', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', '只跑 desktop');
    const hits = await routePack(page, (pack) => ({ ...pack, version: '2026.01.01-0000000' }));
    const data = watchData(page);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${baseUrl}?test=1`);
    await expect.poll(() => page.evaluate(() => window.__SL?.currentScene?.() ?? null), { timeout: 20_000 }).toBe('Title');
    expect(errors).toEqual([]);
    await expect(page.locator('#boot-error')).toBeHidden();
    expect(hits).toHaveLength(1);
    expect(data).toContain('/data/manifest.json');
    expect(data.length, '退回逐檔：manifest 列出的檔案都讀了').toBeGreaterThan(100);
  });

  test('Google 字型很慢（延遲 5 秒）：資料驗證完成後約 0.3 秒就開始畫標題，不等滿 2.5 秒', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', '只跑 desktop');
    // 樣式表立即回應（它擋住後面的一般 script，不能延遲），字型檔本身延遲 5 秒後失敗：不需要連外網路，結果固定
    const slowFont = 'https://fonts.gstatic.com/s/test-slow/slow.woff2';
    await page.route('https://fonts.googleapis.com/**', (route) => route.fulfill({
      status: 200,
      contentType: 'text/css; charset=utf-8',
      body: [400, 700].map((w) => `@font-face { font-family: 'Noto Sans TC'; font-style: normal; font-weight: ${w}; font-display: swap; src: url(${slowFont}?w=${w}) format('woff2'); }`).join('\n'),
    }));
    const fontHits = [];
    await page.route('https://fonts.gstatic.com/**', async (route) => {
      fontHits.push(route.request().url());
      await new Promise((r) => setTimeout(r, 5000));
      await route.abort().catch(() => {}); // 測試可能已經結束
    });
    try {
      await page.goto(`${baseUrl}?test=1`);
      await expect.poll(() => page.evaluate(() => window.__SL?.currentScene?.() ?? null), { timeout: 20_000 }).toBe('Title');
      const t = await page.evaluate(() => Object.fromEntries(['sl-boot-start', 'sl-data-ready', 'sl-fonts-done']
        .map((n) => [n, performance.getEntriesByName(n)[0]?.startTime ?? null])));
      expect(fontHits.length, '應該有請求慢的字型檔').toBeGreaterThan(0);
      expect(await page.evaluate(() => document.fonts.check('16px "Noto Sans TC"', '鋼')), '進標題時字型應該還沒到').toBe(false);
      expect(Object.values(t).every((v) => typeof v === 'number'), JSON.stringify(t)).toBe(true);
      const dataMs = t['sl-data-ready'] - t['sl-boot-start'];
      const afterData = t['sl-fonts-done'] - t['sl-data-ready'];
      // 新行為：afterData 約 300 ms（不受機器快慢影響；下限 250 表示字型沒到、真的等到了上限）。
      // 舊行為（固定等 2.5 秒）：afterData＝2500 − dataMs。上限取 1000：資料在 1.5 秒內就緒的機器上一定分得出新舊；
      // 更慢的機器分不出來但也不會誤判失敗（記在 annotation 裡）。
      testInfo.annotations.push({ type: '開機時間', description: `資料就緒 ${Math.round(dataMs)} ms、之後等字型 ${Math.round(afterData)} ms` });
      if (dataMs >= 1500) testInfo.annotations.push({ type: '注意', description: '資料就緒太慢，這次分不出舊的 2.5 秒上限' });
      expect(afterData, JSON.stringify(t)).toBeGreaterThanOrEqual(250);
      expect(afterData, JSON.stringify(t)).toBeLessThan(1000);
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });

  // early.js 只是提早抓（index.html 標了 data-optional）：它失敗時只會變慢，載入監看不可以顯示「載入失敗」
  for (const [name, respond] of [
    ['回 404', (route) => route.fulfill({ status: 404, body: 'not found' })],
    ['模組連結失敗（import 不存在的 export）', (route) => route.fulfill({
      status: 200, contentType: 'text/javascript; charset=utf-8', body: "import { test_no_such_export } from './data-pack.js';\nexport { test_no_such_export };\n",
    })],
  ]) {
    test(`src/early.js ${name}：照常進標題、載入監看從頭到尾沒有 failed、資料由 data-loader 自己抓 pack`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', '只跑 desktop');
      await page.addInitScript(() => {
        window.__slStates = [];
        const tick = () => {
          const s = window.__slBootWatch?.state;
          if (s && window.__slStates[window.__slStates.length - 1] !== s) window.__slStates.push(s);
        };
        setInterval(tick, 5);
        // 自我檢查：early.js 失敗的那一刻，載入監看必須已經裝好（否則這個測試只是靠時序碰巧通過）
        window.__slEarlyErrorAt = [];
        window.addEventListener('error', (ev) => {
          const t = ev.target;
          const src = t && t.tagName === 'SCRIPT' ? t.src : ev.filename;
          if (typeof src === 'string' && src.includes('/src/early.js')) window.__slEarlyErrorAt.push(window.__slBootWatch?.state ?? 'not-installed');
        }, true);
      });
      // Google 字型樣式表擋在載入監看前面：導到立即回應的空 CSS，讓監看的安裝時間不受外部網路影響
      await page.route(/fonts\.googleapis\.com/, (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
      await page.route(/fonts\.gstatic\.com/, (route) => route.abort());
      const earlyHits = [];
      await page.route((u) => u.pathname === '/src/early.js', async (route) => {
        earlyHits.push(route.request().url());
        // 等載入監看裝好再失敗（太早失敗時監看根本看不到）；最多等 10 秒
        for (let i = 0; i < 200; i++) {
          if (await page.evaluate(() => !!window.__slBootWatch).catch(() => false)) break;
          await new Promise((r) => setTimeout(r, 50));
        }
        await respond(route);
      });
      const data = watchData(page);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`${baseUrl}?test=1`);
      await expect.poll(() => page.evaluate(() => window.__SL?.currentScene?.() ?? null), { timeout: 20_000 }).toBe('Title');
      expect(earlyHits).toHaveLength(1);
      const errAt = await page.evaluate(() => window.__slEarlyErrorAt);
      expect(errAt.length, 'early.js 的失敗要真的發生').toBeGreaterThan(0);
      expect(errAt, '失敗發生時載入監看必須已經裝好、還在 loading').toEqual(errAt.map(() => 'loading'));
      const states = await page.evaluate(() => window.__slStates);
      expect(states, JSON.stringify(states)).not.toContain('failed');
      expect(await page.evaluate(() => window.__slBootWatch?.state)).toBe('ok');
      // 顯示過失敗畫面的話 className 會留在 failed（ok() 只把它藏起來）
      expect(await page.locator('#load-status').getAttribute('class')).not.toBe('failed');
      await expect(page.locator('#load-status')).toBeHidden();
      expect(data, 'early.js 沒執行：data-loader 自己抓 pack（仍只有 1 個請求，沒有逐檔）').toEqual(['/data/pack.json']);
      expect(errors.filter((m) => !/test_no_such_export/.test(m))).toEqual([]);
    });
  }

  // 以下用 ?data= 測試掛勾載入改過的正式資料（tests/lib/bad-data.js；網址帶 ?v= 也照樣攔得到）。
  test('正式版開機略過隊伍上限檢查：會超員的資料照樣進標題', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', '只跑 desktop');
    const prefix = '__fixture/overflow/';
    await routePatched(page, prefix, overflowPatch);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const patched = []; // 確認真的讀到改過的資料（掛勾失效、讀到原本的資料時這個測試會照樣進標題）
    page.on('request', (r) => { if (r.url().includes(`${prefix}characters.json`)) patched.push(r.url()); });
    await page.goto(`${baseUrl}?test=1&data=${prefix}`);
    await expect.poll(() => page.evaluate(() => window.__SL?.currentScene?.() ?? null), { timeout: 20_000 }).toBe('Title');
    expect(patched.length).toBeGreaterThan(0);
    expect(errors).toEqual([]);
    await expect(page.locator('#boot-error')).toBeHidden();
  });

  test('正式版仍擋交叉引用壞掉的資料（部署後新舊混用）：顯示「遊戲資料載入失敗」', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', '只跑 desktop');
    const prefix = '__fixture/brokenref/';
    await routePatched(page, prefix, brokenRefPatch);
    const data = watchData(page);
    await page.goto(`${baseUrl}?test=1&data=${prefix}`);
    const box = page.locator('#boot-error');
    await expect(box).toBeVisible({ timeout: 20_000 });
    await expect(box).toContainText('遊戲資料載入失敗');
    await expect(box).toContainText(MISSING_DIALOGUE);
    expect(await page.evaluate(() => window.__SL?.currentScene?.() ?? null)).not.toBe('Title');
    expect(data, '?data= 改讀別的資料夾：early.js 與 data-loader 都不讀預設的 pack').not.toContain('/data/pack.json');
  });
});
