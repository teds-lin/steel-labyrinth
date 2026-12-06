// validateBundle 的 partyFlow 選項：正式版玩家端開機時傳 false，略過隊伍上限檢查（partyOverflow，佔玩家端驗證約 3/4 時間）。
// - partyFlow:false 只少「隊伍上限」那一條錯誤，其他錯誤（交叉引用、欄位、引用不存在…）照報，而且真的不呼叫 partyOverflow；
// - 預設（不傳）仍是完整檢查；tools/check-data.mjs（CI 的 npm run check）不傳，對會超員的資料照樣以結束碼 1 失敗。
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { validateBundle } from '../../web/src/core/validate.js';
import { partyOverflow } from '../../web/src/core/party-flow.js';
import { M5_FIXTURE_DIR } from '../ui/load-fixture.js';
import { overflowPatch, brokenRefPatch, loadPatched, readPatched, WEB_DATA, MISSING_DIALOGUE, TEST_ALLIES } from '../lib/bad-data.js';

vi.mock('../../web/src/core/party-flow.js', async (importOriginal) => {
  const mod = await importOriginal();
  return { ...mod, partyOverflow: vi.fn(mod.partyOverflow) };
});

const ROOT = resolve(import.meta.dirname, '../..');
const PARTY = /隊伍上限/;
const notParty = (errs) => errs.filter((e) => !PARTY.test(e));
const same = (rel, data) => data;
const m5 = (patch = same) => loadPatched(M5_FIXTURE_DIR, patch);
const startMap = (b) => b.maps.find((m) => m.id === b.manifest.start.map);

/** 既有 validate 測試常見的幾種壞資料（各自套在一份 bundle 上）。 */
const BREAKS = {
  交叉引用不存在的對話: (b) => { startMap(b).objects.find((o) => o.look).look = MISSING_DIALOGUE; },
  起點引用不存在的地圖: (b) => { b.manifest.start.map = 'map_test_missing'; },
  欄位型別錯誤: (b) => { b.tiles[0].solid = 'yes'; },
  效果引用不存在的道具: (b) => { const n = b.story[0].dialogues[0].nodes[0]; n.effects = [...(n.effects ?? []), { give_item: 'item_test_missing' }]; },
  id重複: (b) => { b.items.push(structuredClone(b.items[0])); },
};

beforeEach(() => { partyOverflow.mockClear(); });

describe('validateBundle：partyFlow 選項（隊伍上限檢查）', () => {
  it('測試資料本身合法；加上三名入隊後，預設只報一條隊伍上限', () => {
    expect(validateBundle(m5())).toEqual([]);
    const errs = validateBundle(m5(overflowPatch));
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatch(PARTY);
    for (const id of TEST_ALLIES) expect(errs[0]).toContain(id);
  });

  it('partyFlow:false：同一份會超員的資料不報錯，也不呼叫 partyOverflow；預設與 partyFlow:true 各呼叫一次', () => {
    const b = m5(overflowPatch);
    expect(validateBundle(b, { partyFlow: false })).toEqual([]);
    expect(partyOverflow).not.toHaveBeenCalled();
    validateBundle(b);
    expect(partyOverflow).toHaveBeenCalledTimes(1);
    expect(validateBundle(b, { partyFlow: true })).toEqual(validateBundle(b));
    expect(partyOverflow).toHaveBeenCalledTimes(3);
  });

  for (const [name, brk] of Object.entries(BREAKS)) {
    it(`partyFlow:false 其他錯誤照報（${name}）：錯誤清單＝完整檢查扣掉隊伍上限`, () => {
      for (const patch of [same, overflowPatch]) {
        const b = m5(patch);
        brk(b);
        const full = validateBundle(b);
        const off = validateBundle(b, { partyFlow: false });
        expect(off.length, `${name} 應該有錯誤`).toBeGreaterThan(0);
        expect(off.some((e) => PARTY.test(e))).toBe(false);
        expect(off).toEqual(notParty(full));
        if (patch === overflowPatch) expect(full.length - off.length, `完整檢查應該多一條隊伍上限：\n${full.join('\n')}`).toBe(1);
      }
    });
  }

  it('partyFlow:false 不改變其他防呆：bundle 不是物件照樣報錯', () => {
    expect(validateBundle(null, { partyFlow: false })).toEqual(validateBundle(null));
    expect(validateBundle(null, { partyFlow: false })).toHaveLength(1);
  });
});

describe('E2E 用的壞資料（正式 web/data 加修改）：每種只產生預期那一類錯誤', () => {
  it('會超員：完整檢查只報隊伍上限；partyFlow:false 沒有錯誤（正式版可進標題）', () => {
    const b = loadPatched(WEB_DATA, overflowPatch);
    const errs = validateBundle(b);
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatch(PARTY);
    expect(validateBundle(b, { partyFlow: false })).toEqual([]);
  });
  it('交叉引用壞掉：兩種模式都報錯，而且錯誤都指向那段不存在的對話', () => {
    const b = loadPatched(WEB_DATA, brokenRefPatch);
    for (const errs of [validateBundle(b), validateBundle(b, { partyFlow: false })]) {
      expect(errs.length).toBeGreaterThan(0);
      expect(errs.every((e) => e.includes(MISSING_DIALOGUE)), errs.join('\n')).toBe(true);
    }
  });
});

describe('CI 守門：tools/check-data.mjs 仍跑隊伍上限檢查', () => {
  it('原始碼呼叫 validateBundle 時不傳選項（不會帶 partyFlow:false）', () => {
    const src = readFileSync(join(ROOT, 'tools', 'check-data.mjs'), 'utf8');
    expect(src).not.toMatch(/partyFlow/);
    const calls = src.match(/validateBundle\([^)]*\)/g) ?? [];
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) expect(c).toBe('validateBundle(bundle)');
  });

  it('對會超員的資料夾實際執行：結束碼 1、列出隊伍上限；同一份資料不超員時結束碼 0', () => {
    // OS 暫存區裡自己的目錄；依專案規則不在測試裡做刪除，由 OS 清理暫存區
    const write = (dir, patch) => {
      const manifest = JSON.parse(readFileSync(join(M5_FIXTURE_DIR, 'manifest.json'), 'utf8'));
      const rels = ['manifest.json', 'tiles.json', 'items.json', 'characters.json', 'skills.json', 'enemies.json', 'encounters.json', 'portraits.json',
        ...Object.entries(manifest.files).flatMap(([k, ids]) => ids.map((id) => `${k}/${id}.json`))];
      for (const rel of rels) {
        const data = readPatched(M5_FIXTURE_DIR, rel, patch);
        if (data === undefined) continue;
        mkdirSync(dirname(join(dir, rel)), { recursive: true });
        writeFileSync(join(dir, rel), JSON.stringify(data));
      }
    };
    const run = (dir) => spawnSync(process.execPath, [join(ROOT, 'tools', 'check-data.mjs'), dir], { encoding: 'utf8' });

    const good = mkdtempSync(join(tmpdir(), 'sl-party-ok-'));
    write(good, same);
    const ok = run(good);
    expect(ok.status, ok.stderr).toBe(0);

    const bad = mkdtempSync(join(tmpdir(), 'sl-party-over-'));
    write(bad, overflowPatch);
    const r = run(bad);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(PARTY);
  });
});
