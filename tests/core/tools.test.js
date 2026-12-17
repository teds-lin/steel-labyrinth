import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadBundle } from '../../tools/lib/bundle.mjs';
import { collectStrings, assertUniqueIds } from '../../tools/lib/strings.mjs';
import { stripPrivate } from '../../tools/lib/strip.mjs';
import { pngSize, pngChunks } from '../../tools/lib/png.mjs';
import { makePng } from '../lib/png.js';

const ROOT = resolve(import.meta.dirname, '../..');
const run = (script, args) => spawnSync(process.execPath, [join(ROOT, 'tools', script), ...args], { encoding: 'utf8' });

let dir;
const write = (rel, obj) => {
  const p = join(dir, rel);
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, typeof obj === 'string' ? obj : JSON.stringify(obj));
};
function writeGood({ lineage = true } = {}) {
  write('manifest.json', { chapters: ['prologue'], start: { map: 'attic', spawn: 'default', dialogue: 'dlg_a' },
    files: { maps: ['attic'], story: ['prologue'], lineages: ['trace'] } });
  write('tiles.json', [{ id: 'floor', solid: false }]);
  write('items.json', [{ id: 'key', name: '鑰匙', desc: '舊鑰匙' }]);
  if (lineage) write('lineages/trace.json', { id: 'trace', ranks: [{ rank: 9, field: ['trace'] }] });
  write('maps/attic.json', { id: 'attic', name: '閣樓', tiles: ['..'], legend: { '.': 'floor' },
    spawns: [{ id: 'default', x: 0, y: 0, dir: 'down' }], objects: [], exits: [], triggers: [] });
  write('story/prologue.json', { id: 'prologue', title: '序章', end_screen: { title: '序章　完', subtitle: '第一章　製作中' }, dialogues: [{ id: 'dlg_a', start: 'n1', nodes: [
    { id: 'n1', speaker: '{name}', text: '嗯。', choices: [{ text: '走', next: 'END' }, { text: '留', next: 'n2' }] },
    { id: 'n2', speaker: null, text: '你留下了。', effects: [{ give_item: 'key' }], next: 'END' },
  ] }] });
}

// 每個測試用 OS 暫存區裡自己的目錄；依專案規則不在測試裡做刪除，由 OS 清理暫存區。
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'sl-data-')); });

describe('loadBundle', () => {
  it('依 manifest.files 組成 bundle', () => {
    writeGood();
    const { bundle, errors } = loadBundle(dir);
    expect(errors).toEqual([]);
    expect(bundle.maps.map((m) => m.id)).toEqual(['attic']);
    expect(bundle.story.map((s) => s.id)).toEqual(['prologue']);
    expect(bundle.lineages.map((l) => l.id)).toEqual(['trace']);
    expect(bundle.items[0].id).toBe('key');
  });
  it('找不到 manifest、JSON 壞掉、列出的檔案不存在、檔名與 id 不符都回報', () => {
    expect(loadBundle(dir).errors[0]).toMatch(/manifest\.json/);
    writeGood({ lineage: false });
    write('items.json', '{oops');
    write('maps/attic.json', { id: 'loft', name: 'x', tiles: ['.'], legend: { '.': 'floor' }, spawns: [] });
    const errs = loadBundle(dir).errors.join('\n');
    expect(errs).toMatch(/items\.json.*JSON/);
    expect(errs).toMatch(/lineages\/trace\.json.*讀不到|lineages\/trace\.json.*不存在/);
    expect(errs).toMatch(/maps\/attic\.json.*loft/);
  });
});

describe('collectStrings', () => {
  it('收集地圖名、道具名與說明、章節標題與結束畫面、對話 speaker/text、選項 text', () => {
    writeGood();
    const rows = collectStrings(loadBundle(dir).bundle);
    expect(rows).toEqual([
      { unique_id: 'maps/attic.json#name', text: '閣樓' },
      { unique_id: 'items.json#key.name', text: '鑰匙' },
      { unique_id: 'items.json#key.desc', text: '舊鑰匙' },
      { unique_id: 'story/prologue.json#title', text: '序章' },
      { unique_id: 'story/prologue.json#end_screen.title', text: '序章　完' },
      { unique_id: 'story/prologue.json#end_screen.subtitle', text: '第一章　製作中' },
      { unique_id: 'story/prologue.json#dlg_a.n1.speaker', text: '{name}' },
      { unique_id: 'story/prologue.json#dlg_a.n1.text', text: '嗯。' },
      { unique_id: 'story/prologue.json#dlg_a.n1.choices[0].text', text: '走' },
      { unique_id: 'story/prologue.json#dlg_a.n1.choices[1].text', text: '留' },
      { unique_id: 'story/prologue.json#dlg_a.n2.text', text: '你留下了。' },
    ]);
  });
  it('assertUniqueIds：重複就丟錯並列出重複的 id', () => {
    expect(() => assertUniqueIds([{ unique_id: 'a' }, { unique_id: 'b' }])).not.toThrow();
    expect(() => assertUniqueIds([{ unique_id: 'a' }, { unique_id: 'a' }])).toThrow(/a/);
  });
});

describe('CLI：check-data', () => {
  it('合法資料 → 結束碼 0', () => {
    writeGood();
    const r = run('check-data.mjs', [dir]);
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
  });
  it('有錯 → 列出並結束碼 1', () => {
    writeGood();
    write('items.json', []);
    const r = run('check-data.mjs', [dir]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/key/);
  });
  it('找不到 manifest → 結束碼 1', () => {
    const r = run('check-data.mjs', [join(dir, 'nope')]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/manifest\.json/);
  });
});

describe('CLI：export-strings', () => {
  it('輸出 jsonl', () => {
    writeGood();
    const out = join(dir, 'out', 'strings.jsonl');
    const r = run('export-strings.mjs', [out, dir]);
    expect(r.status, r.stderr).toBe(0);
    const lines = readFileSync(out, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(lines).toHaveLength(11); // M5：多了章節 title 與 end_screen 的 title／subtitle
    expect(lines[0]).toEqual({ unique_id: 'maps/attic.json#name', text: '閣樓' });
  });
  it('unique_id 不唯一（例如重複對話 id）→ 報錯退出且不寫檔', () => {
    writeGood();
    const story = JSON.parse(readFileSync(join(dir, 'story/prologue.json'), 'utf8'));
    story.dialogues.push(structuredClone(story.dialogues[0]));
    write('story/prologue.json', story);
    const out = join(dir, 'dup.jsonl');
    const r = run('export-strings.mjs', [out, dir]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/dlg_a/);
    expect(existsSync(out)).toBe(false);
  });
  it('沒給輸出路徑 → 結束碼 1', () => {
    expect(run('export-strings.mjs', []).status).toBe(1);
  });
});

describe('build-data：剝除 _ 開頭的私有欄位', () => {
  it('stripPrivate 遞迴剝除物件與陣列裡的 _ 欄位，不修改輸入', () => {
    const src = { id: 'a', _note: '劇透', nested: { _todo: 1, keep: [{ _x: 1, y: 2 }, 3] }, list: [{ _a: 1 }] };
    const before = JSON.stringify(src);
    expect(stripPrivate(src)).toEqual({ id: 'a', nested: { keep: [{ y: 2 }, 3] }, list: [{}] });
    expect(JSON.stringify(src)).toBe(before);
  });
  it('單一字元的「_」不是私有欄位（地圖 legend 用它當地形字元）', () => {
    expect(stripPrivate({ legend: { _: 'threshold', '#': 'wall' } })).toEqual({ legend: { _: 'threshold', '#': 'wall' } });
  });
  it('「_」只在地圖 legend 物件裡放行，其他層級的「_」照樣剝除（N4b）', () => {
    const src = { _: '根層私有', id: 'attic', legend: { _: 'threshold', '#': 'wall', _x: 'floor' },
      objects: [{ id: 'o', _: '物件私有' }], meta: { _: 1, legend: { _: 'x' } } };
    expect(stripPrivate(src)).toEqual({ id: 'attic', legend: { _: 'threshold', '#': 'wall' }, objects: [{ id: 'o' }], meta: { legend: {} } });
  });
  it('CLI：輸出的檔案裡沒有任何 _ 欄位', () => {
    const design = join(dir, 'design');
    const chap = join(design, 'story', 'prologue');
    const w = (rel, obj) => { mkdirSync(join(chap, rel, '..'), { recursive: true }); writeFileSync(join(chap, rel), JSON.stringify(obj)); };
    w('manifest.json', { _comment: '私有', start: { map: 'attic', spawn: 'default' } });
    w('tiles.json', [{ id: 'floor', solid: false, _why: '私有' }]);
    w('items.json', [{ id: 'key', name: '鑰匙', desc: 'x', _spoiler: '第三章會壞掉' }]);
    w('maps/attic.json', { id: 'attic', _design: 'x', name: '閣樓', tiles: ['_'], legend: { _: 'floor' }, spawns: [{ id: 'default', x: 0, y: 0, _n: 1 }] });
    w('story/prologue.json', { id: 'prologue', _draft: true, dialogues: [{ id: 'd', _memo: 'x', start: 'n1', nodes: [{ id: 'n1', text: 'a', next: 'END', _alt: 'b' }] }] });
    const out = join(dir, 'out-data'); // 不存在的新目錄
    // 用測試自己的開放清單，不受真實 tools/release.json 開放哪些章節影響。
    const release = join(dir, 'release-test.json');
    writeFileSync(release, JSON.stringify({ unlocked: ['prologue'] }));
    const r = spawnSync(process.execPath, [join(ROOT, 'tools', 'build-data.mjs')], { encoding: 'utf8', env: { ...process.env, DESIGN_DIR: design, OUT_DIR: out, RELEASE_FILE: release } });
    expect(r.status, r.stderr).toBe(0);
    const files = ['manifest.json', 'tiles.json', 'items.json', 'maps/attic.json', 'story/prologue.json'];
    for (const f of files) {
      const text = readFileSync(join(out, f), 'utf8');
      expect(text, f).not.toMatch(/"_[^"]/);
    }
    expect(JSON.parse(readFileSync(join(out, 'maps/attic.json'), 'utf8')).legend).toEqual({ _: 'floor' });
    expect(existsSync(join(ROOT, 'web', 'data', 'manifest.json'))).toBe(true); // 沒動到正式輸出
  });
});

// ───────────── M2：戰鬥資料的四個新檔案 ─────────────
describe('M2：loadBundle／collectStrings 支援 characters／skills／enemies／encounters', () => {
  const battleFiles = () => {
    write('characters.json', [{ id: 'hero', name: '{name}', base: { hp: 60, sp: 20, atk: 10, def: 6, spd: 10, will: 10, eva: 5 }, skills: ['attack'] },
      { id: 'ada', name: '艾妲', base: { hp: 50, sp: 30, atk: 7, def: 5, spd: 12, will: 14, eva: 5 }, skills: ['attack'] }]);
    write('skills.json', [{ id: 'attack', name: '攻擊', desc: '普通攻擊。', target: 'enemy', effects: [{ type: 'damage', power: 100 }] }]);
    write('enemies.json', [{ id: 'fog', name: '霧行者', rank: 9, stats: { hp: 40, sp: 0, atk: 9, def: 4, spd: 9, will: 5, eva: 5 }, skills: ['attack'], ai: [{ skill: 'attack', weight: 1 }] }]);
    write('encounters.json', [{ id: 'enc_a', enemies: ['fog'] }]);
  };
  it('四個檔案存在時讀進 bundle；不存在時是空陣列（序章資料沒有它們）', () => {
    writeGood();
    let { bundle, errors } = loadBundle(dir);
    expect(errors).toEqual([]);
    for (const k of ['characters', 'skills', 'enemies', 'encounters']) expect(bundle[k], k).toEqual([]);
    battleFiles();
    ({ bundle, errors } = loadBundle(dir));
    expect(errors).toEqual([]);
    expect(bundle.characters.map((c) => c.id)).toEqual(['hero', 'ada']);
    expect(bundle.encounters[0].id).toBe('enc_a');
    write('skills.json', '{bad');
    expect(loadBundle(dir).errors.join('\n')).toMatch(/skills\.json.*JSON/);
  });
  it('字串匯出包含角色名、技能名與說明、敵人名（接在道具後面）', () => {
    writeGood();
    battleFiles();
    const rows = collectStrings(loadBundle(dir).bundle);
    const ids = rows.map((r) => r.unique_id);
    expect(ids.slice(3, 9)).toEqual([
      'characters.json#hero.name', 'characters.json#ada.name', 'skills.json#attack.name', 'skills.json#attack.desc', 'enemies.json#fog.name',
      'story/prologue.json#title', // M5 起匯出章節標題（接在敵人後面、對話前面）
    ]);
    expect(rows.find((r) => r.unique_id === 'enemies.json#fog.name').text).toBe('霧行者');
    expect(() => assertUniqueIds(rows)).not.toThrow();
  });
  it('字串匯出包含敵人的 summon_text（規格補充 2 第 7 條）', () => {
    const rows = collectStrings({ enemies: [{ id: 'fog', name: '霧行者', summon_text: '從霧裡出現了！' }] });
    expect(rows).toEqual([
      { unique_id: 'enemies.json#fog.name', text: '霧行者' },
      { unique_id: 'enemies.json#fog.summon_text', text: '從霧裡出現了！' },
    ]);
  });
  it('字串匯出包含現實物件 dream 的 prompt／yes／no（鐘塔之夢補充 5；沒寫的不輸出）', () => {
    const rows = collectStrings({ maps: [{ id: 'room', name: '房間', objects: [
      { id: 'bed', dream: { map: 'hall', spawn: 'c', prompt: '眼皮好重。', yes: '睡吧', no: '再撐一下' } },
      { id: 'cup', dream: { map: 'hall', spawn: 'c', yes: '喝一口' } },
      { id: 'desk' },
    ] }] });
    expect(rows).toEqual([
      { unique_id: 'maps/room.json#name', text: '房間' },
      { unique_id: 'maps/room.json#bed.dream.prompt', text: '眼皮好重。' },
      { unique_id: 'maps/room.json#bed.dream.yes', text: '睡吧' },
      { unique_id: 'maps/room.json#bed.dream.no', text: '再撐一下' },
      { unique_id: 'maps/room.json#cup.dream.yes', text: '喝一口' },
    ]);
  });
  it('check-data 對含戰鬥資料的目錄照樣檢查（壞引用 → 結束碼 1）', () => {
    writeGood();
    battleFiles();
    expect(run('check-data.mjs', [dir]).status).toBe(0);
    write('encounters.json', [{ id: 'enc_a', enemies: ['ghost'] }]);
    const r = run('check-data.mjs', [dir]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/ghost/);
  });
});

describe('M2：build-data 多章合併', () => {
  const chapterWriter = (design, chapter) => (rel, obj) => {
    const p = join(design, 'story', chapter, rel);
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, JSON.stringify(obj));
  };
  const setup = () => {
    const design = join(dir, 'design');
    const p = chapterWriter(design, 'prologue');
    p('manifest.json', { start: { map: 'attic', spawn: 'default' } });
    p('tiles.json', [{ id: 'floor', solid: false }]);
    p('items.json', [{ id: 'key', name: '鑰匙', desc: 'x' }]);
    p('maps/attic.json', { id: 'attic', name: '閣樓', tiles: ['.'], legend: { '.': 'floor' }, spawns: [{ id: 'default', x: 0, y: 0 }] });
    p('story/prologue.json', { id: 'prologue', dialogues: [] });
    const c1 = chapterWriter(design, 'chapter1');
    c1('items.json', [{ id: 'bandage', name: '繃帶', desc: 'x' }]);
    c1('characters.json', [{ id: 'hero', name: '{name}', _note: '私有' }]);
    c1('skills.json', [{ id: 'attack', name: '攻擊' }]);
    c1('enemies.json', [{ id: 'fog', name: '霧行者' }]);
    c1('encounters.json', [{ id: 'enc_a', enemies: ['fog'] }]);
    c1('maps/office.json', { id: 'office', name: '辦公室', tiles: ['.'], legend: { '.': 'floor' }, spawns: [{ id: 'door', x: 0, y: 0 }] });
    c1('story/chapter1.json', { id: 'chapter1', dialogues: [] });
    const c2 = chapterWriter(design, 'chapter2');
    c2('enemies.json', [{ id: 'porter', name: '搬運工' }]);
    c2('story/chapter2.json', { id: 'chapter2', dialogues: [] });
    const release = join(dir, 'release-all.json');
    writeFileSync(release, JSON.stringify({ unlocked: ['prologue', 'chapter1', 'chapter2'] }));
    return { design, release, c2 };
  };
  const build = (design, release, out) => spawnSync(process.execPath, [join(ROOT, 'tools', 'build-data.mjs')],
    { encoding: 'utf8', env: { ...process.env, DESIGN_DIR: design, OUT_DIR: out, RELEASE_FILE: release } });
  it('合併三章的四個新檔案；manifest 只取有 manifest.json 的章節（序章），chapters 列出全部開放章節', () => {
    const { design, release } = setup();
    const out = join(dir, 'out');
    const r = build(design, release, out);
    expect(r.status, r.stderr).toBe(0);
    const read = (f) => JSON.parse(readFileSync(join(out, f), 'utf8'));
    expect(read('characters.json')).toEqual([{ id: 'hero', name: '{name}' }]);
    expect(read('enemies.json').map((e) => e.id)).toEqual(['fog', 'porter']);
    expect(read('skills.json').map((e) => e.id)).toEqual(['attack']);
    expect(read('encounters.json').map((e) => e.id)).toEqual(['enc_a']);
    expect(read('items.json').map((e) => e.id)).toEqual(['key', 'bandage']);
    const m = read('manifest.json');
    expect(m.start).toEqual({ map: 'attic', spawn: 'default' });
    expect(m.chapters).toEqual(['prologue', 'chapter1', 'chapter2']);
    expect(m.files.maps).toEqual(['attic', 'office']);
    expect(m.files.story).toEqual(['prologue', 'chapter1', 'chapter2']);
  });
  it('跨章 id 重複就中止', () => {
    const { design, release, c2 } = setup();
    c2('enemies.json', [{ id: 'fog', name: '另一隻' }]);
    const r = build(design, release, join(dir, 'out2'));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/enemies.*fog/);
  });
  it('其他起點（alt_starts.json）跟著章節開放：開放時併進 manifest.alt_starts，沒開放就沒有', () => {
    const { design, release, c2 } = setup();
    c2('alt_starts.json', [{ id: 'later', label: '從後面開始', chapter: 'chapter2', map: 'office', spawn: 'door' }]);
    const out = join(dir, 'out4');
    expect(build(design, release, out).status).toBe(0);
    expect(JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8')).alt_starts).toEqual([{ id: 'later', label: '從後面開始', chapter: 'chapter2', map: 'office', spawn: 'door' }]);
    const r2 = join(dir, 'release-two.json');
    writeFileSync(r2, JSON.stringify({ unlocked: ['prologue', 'chapter1'] }));
    const out2 = join(dir, 'out5');
    expect(build(design, r2, out2).status).toBe(0);
    expect(JSON.parse(readFileSync(join(out2, 'manifest.json'), 'utf8')).alt_starts).toBeUndefined();
  });
  describe('M8：譜系延伸檔（lineage_ext/）跟著章節開放才合併', () => {
    const base = { id: 'lin_a', source: 'src_x', resonance_events: ['clue_found'], ranks: [{ rank: 9, name: '甲' }, { rank: 8, name: '乙' }] };
    const read = (out, f) => JSON.parse(readFileSync(join(out, f), 'utf8'));
    it('開放時接上階位、weave_at 與 resonance_events 取聯集；私有欄位剝除；沒開放就不合併', () => {
      const { design, release } = setup();
      chapterWriter(design, 'chapter1')('lineages/lin_a.json', base);
      chapterWriter(design, 'chapter2')('lineage_ext/lin_a.json', { id: 'lin_a', _note: '私有', weave_at: [7], resonance_events: ['clue_found', 'lie_told'], ranks: [{ rank: 7, name: '丙', _note: 'x' }] });
      const out = join(dir, 'ext1');
      const r = build(design, release, out);
      expect(r.status, r.stderr).toBe(0);
      expect(read(out, 'lineages/lin_a.json')).toEqual({
        id: 'lin_a', source: 'src_x', resonance_events: ['clue_found', 'lie_told'], weave_at: [7],
        ranks: [{ rank: 9, name: '甲' }, { rank: 8, name: '乙' }, { rank: 7, name: '丙' }],
      });
      const r2 = join(dir, 'release-ext.json');
      writeFileSync(r2, JSON.stringify({ unlocked: ['prologue', 'chapter1'] }));
      const out2 = join(dir, 'ext2');
      expect(build(design, r2, out2).status).toBe(0);
      expect(read(out2, 'lineages/lin_a.json')).toEqual(base);
    });
    it('兩章各有延伸檔時依開放順序接上；show_resonance 可以打開；基礎值不是陣列就中止', () => {
      const { design, release } = setup();
      const c3 = chapterWriter(design, 'chapter3');
      c3('story/chapter3.json', { id: 'chapter3', dialogues: [] });
      const rel = join(dir, 'release-three.json');
      writeFileSync(rel, JSON.stringify({ unlocked: ['prologue', 'chapter1', 'chapter2', 'chapter3'] }));
      chapterWriter(design, 'chapter1')('lineages/lin_a.json', base);
      chapterWriter(design, 'chapter2')('lineage_ext/lin_a.json', { id: 'lin_a', ranks: [{ rank: 7, name: '丙' }], show_resonance: true });
      c3('lineage_ext/lin_a.json', { id: 'lin_a', ranks: [{ rank: 6, name: '丁' }] });
      const out = join(dir, 'ext3');
      const r = build(design, rel, out);
      expect(r.status, r.stderr).toBe(0);
      const lin = read(out, 'lineages/lin_a.json');
      expect(lin.ranks.map((x) => x.rank)).toEqual([9, 8, 7, 6]);
      expect(lin.show_resonance).toBe(true);
      chapterWriter(design, 'chapter1')('lineages/lin_a.json', { ...base, weave_at: 6 });
      chapterWriter(design, 'chapter2')('lineage_ext/lin_a.json', { id: 'lin_a', weave_at: [7] });
      const r2 = build(design, rel, join(dir, 'ext4'));
      expect(r2.status).toBe(1);
      expect(r2.stderr).toMatch(/weave_at 不是陣列/);
    });
    it('基礎譜系不存在、階位重複、未知欄位、id 和檔名不一致都中止', () => {
      const cases = [
        [{ id: 'nope', ranks: [{ rank: 7, name: '丙' }] }, 'nope.json', /lineage_ext.*nope/],
        [{ id: 'lin_a', ranks: [{ rank: 8, name: '重複' }] }, 'lin_a.json', /已經有 rank 8/],
        [{ id: 'lin_a', name: '改名' }, 'lin_a.json', /不能有欄位 name/],
        [{ id: 'lin_a' }, 'lin_a.json', /沒有任何要合併的欄位/],
        [{ id: 'lin_a', ranks: [] }, 'other.json', /檔名/],
        [{ id: 'lin_a', ranks: 'x' }, 'lin_a.json', /ranks 必須是陣列/],
        [{ id: 'lin_a', show_resonance: 'yes' }, 'lin_a.json', /show_resonance 必須是/],
        [null, 'lin_a.json', /物件/],
      ];
      cases.forEach(([ext, file, re], i) => {
        const { design, release } = setup();
        rmSync(join(design, 'story', 'chapter2', 'lineage_ext'), { recursive: true, force: true }); // setup 共用同一個暫存目錄
        chapterWriter(design, 'chapter1')('lineages/lin_a.json', base);
        chapterWriter(design, 'chapter2')(`lineage_ext/${file}`, ext);
        const r = build(design, release, join(dir, `ext-bad${i}`));
        expect(r.status, `case ${i}`).toBe(1);
        expect(r.stderr, `case ${i}`).toMatch(re);
      });
    });
  });
  it('M8：最後一個開放章節的 end_screen.continue 會拿掉（下一章沒開放，不留下未開放章節的地圖或對話 id）', () => {
    const { design, release, c2 } = setup();
    c2('story/chapter2.json', { id: 'chapter2', dialogues: [], end_screen: { title: '完', subtitle: '待續', continue: { map: 'next_map', spawn: 'x', dialogue: 'dlg_next' } } });
    chapterWriter(design, 'chapter1')('story/chapter1.json', { id: 'chapter1', dialogues: [], end_screen: { title: '完', continue: { map: 'office', spawn: 'door' } } });
    const out = join(dir, 'cont1');
    expect(build(design, release, out).status).toBe(0);
    const read = (f) => JSON.parse(readFileSync(join(out, f), 'utf8'));
    expect(read('story/chapter2.json').end_screen).toEqual({ title: '完', subtitle: '待續' });
    expect(read('story/chapter1.json').end_screen.continue).toEqual({ map: 'office', spawn: 'door' });
  });
  describe('最後一個開放章節：拿掉 continue 之前先檢查 subtitle（建置後的資料已經沒有 continue，check-data 看不到）', () => {
    const MSG = /「chapter2」的 end_screen\.subtitle 必須是非空字串（有 continue 的章節結束畫面一定要寫）/;
    const lastWith = (endScreen, name) => {
      const { design, release, c2 } = setup();
      c2('story/chapter2.json', { id: 'chapter2', dialogues: [], end_screen: endScreen });
      const out = join(dir, name);
      return { r: build(design, release, out), out };
    };
    const NEXT = { map: 'next_map', spawn: 'x' };
    it('有 continue、沒寫 subtitle → 中止、指名章節、不輸出', () => {
      const { r, out } = lastWith({ title: '完', continue: NEXT }, 'sub-missing');
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(MSG);
      expect(existsSync(join(out, 'manifest.json'))).toBe(false);
    });
    it('有 continue、subtitle 是空字串或不是字串 → 中止', () => {
      for (const [i, v] of ['', null, 3].entries()) {
        const { r } = lastWith({ title: '完', subtitle: v, continue: NEXT }, `sub-bad${i}`);
        expect(r.status, `case ${i}`).toBe(1);
        expect(r.stderr, `case ${i}`).toMatch(MSG);
      }
    });
    it('對照：有 continue、有寫 subtitle → 通過，continue 拿掉、subtitle 留著', () => {
      const { r, out } = lastWith({ title: '完', subtitle: '待續', continue: NEXT }, 'sub-ok');
      expect(r.status).toBe(0);
      expect(JSON.parse(readFileSync(join(out, 'story', 'chapter2.json'), 'utf8')).end_screen).toEqual({ title: '完', subtitle: '待續' });
    });
    it('對照：沒有 continue、沒寫 subtitle → 通過（沒有「繼續」的結束畫面可以不寫副標）', () => {
      const { r, out } = lastWith({ title: '完' }, 'sub-none');
      expect(r.status).toBe(0);
      expect(JSON.parse(readFileSync(join(out, 'story', 'chapter2.json'), 'utf8')).end_screen).toEqual({ title: '完' });
    });
  });
  it('M9：中間章節的繼續接到沒開放的地圖或對話（release.json 順序寫錯）→ 中止並指名章節，不輸出', () => {
    for (const [i, cont] of [{ map: 'later_map', spawn: 'x' }, { map: 'office', spawn: 'door', dialogue: 'dlg_later' },
      { map: 'office', spawn: 'door', alt: [{ if: { ending: 'e2' }, map: 'later_map', spawn: 'x' }] }].entries()) {
      const { design, release } = setup();
      chapterWriter(design, 'chapter1')('story/chapter1.json', { id: 'chapter1', dialogues: [], end_screen: { title: '完', continue: cont } });
      const out = join(dir, `cont-bad${i}`);
      const r = build(design, release, out);
      expect(r.status, `case ${i}`).toBe(1);
      expect(r.stderr, `case ${i}`).toMatch(/「chapter1」的 end_screen\.continue 接到沒開放/);
      expect(existsSync(join(out, 'manifest.json')), `case ${i}`).toBe(false);
    }
    // 同一個章節資料夾裡的另一份 story 也檢查
    const { design, release } = setup();
    chapterWriter(design, 'chapter1')('story/side_story.json', { id: 'side_story', dialogues: [], end_screen: { title: '完', continue: { map: 'later_map', spawn: 'x' } } });
    const r = build(design, release, join(dir, 'cont-bad-side'));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/「side_story」的 end_screen\.continue 接到沒開放/);
  });
  it('最後一個開放章節沒有同名的 story → 中止', () => {
    const { design } = setup();
    const rel = join(dir, 'release-ghost.json');
    mkdirSync(join(design, 'story', 'ghost'), { recursive: true });
    writeFileSync(rel, JSON.stringify({ unlocked: ['prologue', 'chapter1', 'ghost'] }));
    const r = build(design, rel, join(dir, 'ghost-out'));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/ghost.*沒有同名的 story/);
  });
  it('沒有戰鬥資料的章節：四個檔案輸出空陣列', () => {
    const { design } = setup();
    const release = join(dir, 'release-prologue.json');
    writeFileSync(release, JSON.stringify({ unlocked: ['prologue'] }));
    const out = join(dir, 'out3');
    expect(build(design, release, out).status).toBe(0);
    expect(JSON.parse(readFileSync(join(out, 'characters.json'), 'utf8'))).toEqual([]);
  });
});

// ───────────── M7：對話頭像（AI 生成，放在私有 repo 的章節資料夾，跟著開放章節一起輸出） ─────────────
describe('M7：build-data 頭像', () => {
  const setup = () => {
    const design = join(dir, 'design');
    const w = (chapter, rel, data) => {
      const p = join(design, 'story', chapter, rel);
      mkdirSync(join(p, '..'), { recursive: true });
      writeFileSync(p, Buffer.isBuffer(data) ? data : JSON.stringify(data));
    };
    w('prologue', 'manifest.json', { start: { map: 'attic', spawn: 'default' } });
    w('prologue', 'tiles.json', [{ id: 'floor', solid: false }]);
    w('prologue', 'maps/attic.json', { id: 'attic', name: '閣樓', tiles: ['.'], legend: { '.': 'floor' }, spawns: [{ id: 'default', x: 0, y: 0 }] });
    w('prologue', 'story/prologue.json', { id: 'prologue', dialogues: [{ id: 'd0', start: 'a', nodes: [
      { id: 'a', speaker: '{name}', text: 'x', next: 'b' }, { id: 'b', speaker: '葛林太太', text: 'y', next: 'END' }] }] });
    w('prologue', 'portraits.json', [{ id: 'hero', speakers: ['{name}'], _prompt: '外觀描述（私有）' }, { id: 'landlady', speakers: ['葛林太太'] }]);
    w('prologue', 'portraits/hero.png', makePng(96, 96));
    w('prologue', 'portraits/landlady.png', makePng(96, 96));
    w('chapter1', 'story/chapter1.json', { id: 'chapter1', dialogues: [{ id: 'd1', start: 'a', nodes: [
      { id: 'a', speaker: '馬洛', text: 'z', next: 'END' }] }] });
    w('chapter1', 'portraits.json', [{ id: 'marlo', speakers: ['馬洛'] }]);
    w('chapter1', 'portraits/marlo.png', makePng(96, 96));
    return { design, w };
  };
  const build = (design, unlocked, out) => {
    const release = join(dir, `release-${unlocked.length}.json`);
    writeFileSync(release, JSON.stringify({ unlocked }));
    return spawnSync(process.execPath, [join(ROOT, 'tools', 'build-data.mjs')],
      { encoding: 'utf8', env: { ...process.env, DESIGN_DIR: design, OUT_DIR: out, RELEASE_FILE: release } });
  };

  it('pngSize 讀 PNG 的寬高；pngChunks 列出區塊；不是 PNG 回 null', () => {
    expect(pngSize(makePng(96, 48))).toEqual({ w: 96, h: 48 });
    expect(pngSize(Buffer.from('not a png'))).toBeNull();
    expect(pngChunks(makePng(4, 4))).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect(pngChunks(makePng(4, 4, { text: 'prompt' }))).toEqual(['IHDR', 'tEXt', 'IDAT', 'IEND']);
    expect(pngChunks(makePng(4, 4).subarray(0, 40))).toBeNull();
  });

  it('只輸出開放章節的頭像：portraits.json（剝除私有欄位）＋ portraits/<id>.png', () => {
    const { design } = setup();
    const out = join(dir, 'out-p');
    const r = build(design, ['prologue'], out);
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(readFileSync(join(out, 'portraits.json'), 'utf8'))).toEqual([
      { id: 'hero', speakers: ['{name}'] }, { id: 'landlady', speakers: ['葛林太太'] }]);
    expect(existsSync(join(out, 'portraits', 'hero.png'))).toBe(true);
    expect(existsSync(join(out, 'portraits', 'marlo.png'))).toBe(false); // 第一章沒開放：不能出現在公開 repo
    const r2 = build(design, ['prologue', 'chapter1'], join(dir, 'out-p2'));
    expect(r2.status, r2.stderr).toBe(0);
    expect(existsSync(join(dir, 'out-p2', 'portraits', 'marlo.png'))).toBe(true);
  });

  it('沒有任何頭像時輸出空陣列', () => {
    const bare = join(dir, 'bare');
    const p = join(bare, 'story', 'prologue');
    mkdirSync(join(p, 'maps'), { recursive: true }); mkdirSync(join(p, 'story'), { recursive: true });
    writeFileSync(join(p, 'manifest.json'), JSON.stringify({ start: { map: 'attic', spawn: 'default' } }));
    writeFileSync(join(p, 'story', 'prologue.json'), JSON.stringify({ id: 'prologue', dialogues: [] }));
    const r3 = build(bare, ['prologue'], join(dir, 'out-bare'));
    expect(r3.status, r3.stderr).toBe(0);
    expect(JSON.parse(readFileSync(join(dir, 'out-bare', 'portraits.json'), 'utf8'))).toEqual([]);
  });

  it('擋下：缺圖、尺寸不是 96×96、id 重複、同一個講者對到兩張頭像、id 含路徑、PNG 夾帶文字區塊', () => {
    const cases = [
      [(w) => w('chapter1', 'portraits.json', [{ id: '../prologue/portraits/hero', speakers: ['馬洛'] }]), /\.\.\/prologue/],
      [(w) => w('chapter1', 'portraits/marlo.png', makePng(96, 96, { text: 'a man in a black hat' })), /marlo.*tEXt/],
      [(w) => w('chapter1', 'portraits.json', [{ id: 'ghost', speakers: ['某人'] }]), /ghost/],
      [(w) => w('chapter1', 'portraits/marlo.png', makePng(64, 64)), /marlo.*96/],
      [(w) => w('chapter1', 'portraits.json', [{ id: 'hero', speakers: ['馬洛'] }]), /hero/],
      [(w) => { w('chapter1', 'portraits.json', [{ id: 'marlo', speakers: ['葛林太太'] }]); }, /葛林太太/],
    ];
    cases.forEach(([mutate, re], i) => {
      const { design, w } = setup();
      mutate(w);
      const r = build(design, ['prologue', 'chapter1'], join(dir, `out-bad${i}`));
      expect(r.status, `case ${i}`).toBe(1);
      expect(r.stderr, `case ${i}`).toMatch(re);
    });
  });
  it('講者必須出現在已開放章節的劇情裡：未開放章節才有的稱呼寫進早期章節時擋下（不然會跟著早期章節公開）', () => {
    const { design, w } = setup();
    w('prologue', 'portraits.json', [{ id: 'hero', speakers: ['{name}'] }, { id: 'landlady', speakers: ['葛林太太', '馬洛'] }]);
    w('chapter1', 'portraits.json', []);
    const r = build(design, ['prologue'], join(dir, 'out-alias'));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/馬洛.*已開放/);
    // 第一章開放後，「馬洛」出現在劇情裡，就可以
    expect(build(design, ['prologue', 'chapter1'], join(dir, 'out-alias2')).status).toBe(0);
  });

  it('頭像檢查失敗時不清掉原本的輸出目錄（檢查在寫出之前）', () => {
    const { design, w } = setup();
    const out = join(dir, 'out-keep');
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'manifest.json'), '{"keep":true}');
    w('chapter1', 'portraits.json', [{ id: 'marlo', speakers: ['葛林太太'] }]);
    const r = build(design, ['prologue', 'chapter1'], out);
    expect(r.status).toBe(1);
    expect(readFileSync(join(out, 'manifest.json'), 'utf8')).toBe('{"keep":true}');
  });
});
