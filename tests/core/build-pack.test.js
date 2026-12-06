// 發布用的合併資料檔 data/pack.json（tools/build-pack.mjs、tools/lib/pack.mjs）與發布建置腳本（tools/release-build.mjs）。
// pack.json 只在 CI（以及 stamped-build E2E 的發布版複本）產生、不進 repo：
// 單行 JSON { format, version: ASSET_VERSION, manifest, files: { 相對路徑: 內容 } }，內容＝瀏覽器 data-loader 會讀的每一個檔案。
// 產生後用完整的 validateBundle 驗 pack 組出的 bundle，有任何問題就不寫出、exit 1。
import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, cpSync, readdirSync, statSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildPack, checkPack, PACK_FILE } from '../../tools/lib/pack.mjs';
import { brokenRefPatch, overflowPatch, readPatched } from '../lib/bad-data.js';

const ROOT = resolve(import.meta.dirname, '../..');
const WEB_DATA = join(ROOT, 'web', 'data');
const M5 = join(ROOT, 'tests', 'fixtures', 'm5');
const V = '2026.12.06.1-abc1234';

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
/** 依 manifest 列出瀏覽器會讀的檔案（manifest 本身除外）。 */
function expectedRels(dir) {
  const m = readJson(join(dir, 'manifest.json'));
  const listed = ['lineages', 'maps', 'story'].flatMap((k) => (m.files?.[k] ?? []).map((id) => `${k}/${id}.json`));
  const optional = ['characters', 'skills', 'enemies', 'encounters', 'portraits'].map((k) => `${k}.json`).filter((r) => existsSync(join(dir, r)));
  return ['tiles.json', 'items.json', ...listed, ...optional].sort();
}

/** 暫存的迷你 web/：src/version.js（ASSET_VERSION 可指定）＋ data/ 複製自 dir（可逐檔 patch）。 */
function makeWeb({ asset = V, dir = M5, patch = null } = {}) {
  const web = mkdtempSync(join(tmpdir(), 'build-pack-'));
  const put = (rel, text) => { mkdirSync(dirname(join(web, rel)), { recursive: true }); writeFileSync(join(web, rel), text); };
  put('src/version.js', `export const GAME_VERSION = '2026.12.06.1';\nexport const ASSET_VERSION = '${asset}';\n`);
  cpSync(dir, join(web, 'data'), { recursive: true });
  if (patch) {
    const walk = (rel) => {
      for (const n of readdirSync(join(dir, rel))) {
        const r = rel ? `${rel}/${n}` : n;
        if (statSync(join(dir, r)).isDirectory()) { walk(r); continue; }
        if (!n.endsWith('.json')) continue;
        if (r === 'manifest.json') continue;
        writeFileSync(join(web, 'data', r), JSON.stringify(readPatched(dir, r, patch), null, 2));
      }
    };
    walk('');
  }
  return web;
}
// 暫存 repo 的 git 指令不可沿用外層的 GIT_DIR 等變數（例如從 git hook 執行測試時），否則會動到本 repo
const CLEAN_ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
const runPack = (web) => spawnSync(process.execPath, [join(ROOT, 'tools', 'build-pack.mjs'), web], { encoding: 'utf8' });

describe('buildPack（真實 web/data）', () => {
  it('格式：{ format: 1, version, manifest, files }；files 恰好是瀏覽器會讀的檔案，內容與原檔相同', async () => {
    const { pack, errors } = await buildPack(WEB_DATA, V);
    expect(errors).toEqual([]);
    expect(Object.keys(pack).sort()).toEqual(['files', 'format', 'manifest', 'version']);
    expect(pack.format).toBe(1);
    expect(pack.version).toBe(V);
    expect(pack.manifest).toEqual(readJson(join(WEB_DATA, 'manifest.json')));
    expect(Object.keys(pack.files).sort()).toEqual(expectedRels(WEB_DATA));
    expect(pack.files['manifest.json']).toBeUndefined();
    for (const rel of ['tiles.json', 'characters.json', 'portraits.json', `story/${pack.manifest.files.story[0]}.json`]) {
      expect(pack.files[rel], rel).toEqual(readJson(join(WEB_DATA, rel)));
    }
  });
  it('PACK_FILE 是 pack.json（放在資料目錄底下）', () => {
    expect(PACK_FILE).toBe('pack.json');
  });
});

describe('build-pack.mjs（命令列）', () => {
  it('成功：寫出單行的 data/pack.json，version＝src/version.js 的 ASSET_VERSION；跑第二次結果相同', () => {
    const web = makeWeb();
    const r = runPack(web);
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
    const text = readFileSync(join(web, 'data', 'pack.json'), 'utf8');
    expect(text.includes('\n')).toBe(false);
    const pack = JSON.parse(text);
    expect(pack.format).toBe(1);
    expect(pack.version).toBe(V);
    expect(Object.keys(pack.files).sort()).toEqual(expectedRels(M5));
    expect(runPack(web).status).toBe(0);
    expect(readFileSync(join(web, 'data', 'pack.json'), 'utf8')).toBe(text);
  });
  it("ASSET_VERSION 仍是 'dev'（還沒跑 stamp-urls）→ exit 1，不寫出", () => {
    const web = makeWeb({ asset: 'dev' });
    const r = runPack(web);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('dev');
    expect(existsSync(join(web, 'data', 'pack.json'))).toBe(false);
  });
  it('資料沒通過完整檢查（交叉引用壞掉）→ exit 1，不寫出', () => {
    const web = makeWeb({ patch: brokenRefPatch });
    const r = runPack(web);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('dlg_test_missing');
    expect(existsSync(join(web, 'data', 'pack.json'))).toBe(false);
  });
  it('會超員但結構合法的資料 → exit 1（隊伍上限），不寫出', () => {
    const web = makeWeb({ patch: overflowPatch });
    const r = runPack(web);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/隊伍上限/);
    expect(existsSync(join(web, 'data', 'pack.json'))).toBe(false);
  });
  it('JSON 來回一次會變的內容（數字 1e400 → Infinity → null）：pack 與逐檔不同 → exit 1，不寫出', () => {
    const web = makeWeb();
    const p = join(web, 'data', 'items.json');
    const text = readFileSync(p, 'utf8').replace(/^\s*\[\s*\{/, '[{"test_extra_big": 1e400, ');
    expect(text).toContain('1e400');
    writeFileSync(p, text);
    const r = runPack(web);
    expect(r.status, r.stderr).toBe(1);
    expect(r.stderr).toContain('不同');
    expect(existsSync(join(web, 'data', 'pack.json'))).toBe(false);
  });
  it('manifest 列出的檔案不存在 → exit 1，不寫出', () => {
    const web = makeWeb();
    const m = readJson(join(web, 'data', 'manifest.json'));
    m.files.story.push('test_no_such_story');
    writeFileSync(join(web, 'data', 'manifest.json'), JSON.stringify(m));
    const r = runPack(web);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('test_no_such_story');
    expect(existsSync(join(web, 'data', 'pack.json'))).toBe(false);
  });
});

describe('checkPack：寫出前的三道防線', () => {
  /** M5 測試資料產生的 pack（JSON 來回一次＝瀏覽器實際拿到的內容）。 */
  async function m5Pack(version = V) {
    const { pack, errors } = await buildPack(M5, version);
    expect(errors).toEqual([]);
    return JSON.parse(JSON.stringify(pack));
  }
  it('正常的 pack：沒有問題', async () => {
    expect(await checkPack(await m5Pack(), M5, V)).toEqual([]);
  });
  it('pack 內容與資料目錄不同（手改 pack 裡的文字，結構仍合法）→ 回報不同', async () => {
    const pack = await m5Pack();
    const rel = `story/${pack.manifest.files.story[0]}.json`;
    pack.files[rel] = { ...pack.files[rel], test_extra_note: 'test_changed' };
    const problems = await checkPack(pack, M5, V);
    expect(problems.join('\n')).toContain('不同');
  });
  it('pack 的 version 與預期（樹上的 ASSET_VERSION）不同 → 回報，不是拿 pack 自己的 version 比自己', async () => {
    const pack = await m5Pack('2026.01.01.1-0000000');
    const problems = await checkPack(pack, M5, V);
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.join('\n')).toContain(V);
  });
  it('會超員但結構合法的資料 → 用完整檢查（含隊伍上限）擋下', async () => {
    const web = makeWeb({ patch: overflowPatch });
    const { pack } = await buildPack(join(web, 'data'), V);
    const problems = await checkPack(JSON.parse(JSON.stringify(pack)), join(web, 'data'), V);
    expect(problems.join('\n')).toMatch(/隊伍上限/);
  });
});

describe('pack.json 不進 repo', () => {
  it('.gitignore 忽略 web/data/pack.json', () => {
    const r = spawnSync('git', ['check-ignore', '-q', 'web/data/pack.json'], { cwd: ROOT });
    expect(r.status).toBe(0);
  });
});

describe('release-build.mjs：發布建置（CI 與 stamped-build E2E 共用）', () => {
  it('依序 stamp-version → stamp-urls → build-pack：版本號、網址參數、pack 的 version 一致', () => {
    const web = makeWeb({ asset: 'dev' });
    writeFileSync(join(web, 'src', 'version.js'), "export const GAME_VERSION = 'dev';\nexport const ASSET_VERSION = 'dev';\n");
    writeFileSync(join(web, 'index.html'), '<!doctype html><script type="module" async src="src/early.js"></script>\n<script type="module" src="src/main.js"></script>\n');
    writeFileSync(join(web, 'src', 'early.js'), "import { ASSET_VERSION } from './version.js';\nexport const e = ASSET_VERSION;\n");
    writeFileSync(join(web, 'src', 'main.js'), "import { GAME_VERSION } from './version.js';\nexport const m = GAME_VERSION;\n");
    const sh = (...a) => { const r = spawnSync('git', a, { cwd: web, encoding: 'utf8', env: CLEAN_ENV }); expect(r.status, r.stderr).toBe(0); return r.stdout.trim(); };
    sh('init', '-q'); sh('config', 'user.email', 'a@b.c'); sh('config', 'user.name', 'x'); sh('add', '-A'); sh('commit', '-q', '-m', 'c');
    const sha = sh('rev-parse', 'HEAD');

    const r = spawnSync(process.execPath, [join(ROOT, 'tools', 'release-build.mjs'), web], { encoding: 'utf8', env: CLEAN_ENV });
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
    const vsrc = readFileSync(join(web, 'src', 'version.js'), 'utf8');
    const game = /GAME_VERSION = '([^']+)'/.exec(vsrc)[1];
    expect(game).not.toBe('dev');
    const token = `${game}-${sha.slice(0, 7)}`;
    expect(vsrc).toContain(`ASSET_VERSION = '${token}'`);
    expect(readFileSync(join(web, 'index.html'), 'utf8')).toContain(`src/early.js?v=${token}`);
    expect(readJson(join(web, 'data', 'pack.json')).version).toBe(token);
  });
  it('CI 原地執行（不帶參數、改寫的就是工具旁邊的 web/）：build-pack 匯入的是已加上 ?v= 的模組，照樣成功', () => {
    // 暫存複本：tools/、web/src/（完整）、迷你 index.html、M5 測試資料、package.json；node_modules 用符號連結
    const repo = mkdtempSync(join(tmpdir(), 'release-inplace-'));
    cpSync(join(ROOT, 'tools'), join(repo, 'tools'), { recursive: true });
    cpSync(join(ROOT, 'web', 'src'), join(repo, 'web', 'src'), { recursive: true });
    cpSync(M5, join(repo, 'web', 'data'), { recursive: true });
    cpSync(join(ROOT, 'package.json'), join(repo, 'package.json'));
    symlinkSync(join(ROOT, 'node_modules'), join(repo, 'node_modules'), 'dir');
    writeFileSync(join(repo, 'web', 'index.html'), '<!doctype html><script type="module" async data-optional src="src/early.js"></script>\n');
    writeFileSync(join(repo, '.gitignore'), 'node_modules\n');
    const sh = (...a) => { const r = spawnSync('git', a, { cwd: repo, encoding: 'utf8', env: CLEAN_ENV }); expect(r.status, r.stderr).toBe(0); return r.stdout.trim(); };
    sh('init', '-q'); sh('config', 'user.email', 'a@b.c'); sh('config', 'user.name', 'x'); sh('add', '-A'); sh('commit', '-q', '-m', 'c');
    const sha = sh('rev-parse', 'HEAD');

    const r = spawnSync(process.execPath, [join(repo, 'tools', 'release-build.mjs')], { cwd: repo, encoding: 'utf8', env: CLEAN_ENV });
    expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0);
    const vsrc = readFileSync(join(repo, 'web', 'src', 'version.js'), 'utf8');
    const token = `${/GAME_VERSION = '([^']+)'/.exec(vsrc)[1]}-${sha.slice(0, 7)}`;
    // 確認真的是原地改寫：工具匯入的 data-loader.js 已帶 ?v=
    expect(readFileSync(join(repo, 'web', 'src', 'data-loader.js'), 'utf8')).toContain(`./core/validate.js?v=${token}`);
    expect(readJson(join(repo, 'web', 'data', 'pack.json')).version).toBe(token);
  });
  it('任何一步失敗就停（exit 非 0），不會產生 pack', () => {
    const web = makeWeb({ asset: 'dev' }); // 不是 git repo：stamp-version 失敗
    writeFileSync(join(web, 'src', 'version.js'), "export const GAME_VERSION = 'dev';\nexport const ASSET_VERSION = 'dev';\n");
    const r = spawnSync(process.execPath, [join(ROOT, 'tools', 'release-build.mjs'), web], { encoding: 'utf8', env: { ...CLEAN_ENV, GIT_DIR: join(web, 'no-such-git') } });
    expect(r.status).not.toBe(0);
    expect(existsSync(join(web, 'data', 'pack.json'))).toBe(false);
  });
});
