// 調查鍵（E 鍵／觸控的能力鍵）依譜系、交織時的入門感官、清掉殘響之後 HUD 的變化。
// - 學過讀痕者（learned 有 trace）：調查鍵維持「回溯」，HUD「回溯 ∞」。讀痕者起點的存檔（含交織出去的）畫面完全不變。
// - 沒學過讀痕者：依目前譜系換名（目前譜系階 9 的探索標籤，名稱用 field_labels），一樣免費、不限次數。
// - 沒找到東西的提示：沒學過讀痕者用目前譜系階 9 的 field_empty（查不到退回「沒有殘留痕跡」），學過讀痕者一律「沒有殘留痕跡」。
// - 入門感官：起點不是讀痕者的存檔，交織時拿到新譜系階 9 的探索標籤（能力值、技能不受影響）；讀痕者起點不受影響。
import { describe, it, expect, beforeAll } from 'vitest';
import { fileURLToPath } from 'node:url';
import { lineageFieldTags, availableFieldTags, abilityTag } from '../../web/src/core/state.js';
import { reachedRanksOf, deriveStats, availableSkills } from '../../web/src/core/stats.js';
import { echoAvailable, echo, investigate, NO_CHARGE_MESSAGE, NO_TRACE_MESSAGE } from '../../web/src/core/interact.js';
import { applyEffect, applyEffects } from '../../web/src/core/effects.js';
import { echoHud, abilityButtonLabel } from '../../web/src/ui/hud.js';
import { echoFacing } from '../../web/src/adapters.js';
import { loadBundle } from '../../tools/lib/bundle.mjs';

const POTION = (item) => ({ materials: [{ item, count: 1 }], resonance: 0, forced_collapse: 30 });
const rk = (rank, field, labels, extra = {}) => ({ rank, name: `階${rank}`, field, ...(labels ? { field_labels: labels } : {}), stats: { hp: 10 - rank }, skills: [`sk_${field[0] ?? 'none'}_${rank}`], ...extra });
// 和正式資料同形狀的小資料：讀痕者、入夢者、算籌師（鏡）；鍛造者（爐，階 9 沒有 field_labels、field_empty）
const DREAM_EMPTY = '你凝神探了一下，一無所獲';
const ABACUS_EMPTY = '你算了一遍，沒有頭緒';
const DATA = Object.freeze({
  lineages: [
    { id: 'trace', source: 'mirror', weave_at: [6, 3], ranks: [
      rk(9, ['trace'], { trace: '回溯' }), rk(8, ['voice'], { voice: '借聲' }), rk(7, ['shadow'], { shadow: '換影' }),
      rk(6, ['falsify'], { falsify: '假證' }, { potion: POTION('m6') }), rk(5, ['mirror'], { mirror: '鏡門' }), rk(4, ['alias'], { alias: '冒名' }),
      rk(3, ['maze'], { maze: '改道' }, { potion: POTION('m3') }),
    ] },
    { id: 'dream', source: 'mirror', weave_at: [6, 3], ranks: [
      rk(9, ['dreamwalk'], { dreamwalk: '探夢' }, { field_empty: { dreamwalk: DREAM_EMPTY } }), rk(8, ['calm'], { calm: '安撫' }), rk(7, ['memory'], { memory: '取憶' }),
      rk(6, ['dreamcraft'], { dreamcraft: '造夢' }, { potion: POTION('m6') }), rk(5, ['dreamroad'], { dreamroad: '夢徑' }), rk(4, ['mass_sleep'], { mass_sleep: '群夢' }),
      rk(3, [], null, { potion: POTION('m3') }),
    ] },
    { id: 'abacus', source: 'mirror', weave_at: [3], ranks: [
      rk(9, ['cipher'], { cipher: '拆解' }, { field_empty: { cipher: ABACUS_EMPTY } }), rk(8, ['patrol'], { patrol: '推演' }), rk(7, ['gamble'], { gamble: '賭局' }),
      rk(6, ['engine'], { engine: '差分機' }, { potion: POTION('m6') }), rk(5, []), rk(4, []), rk(3, [], null, { potion: POTION('m3') }),
    ] },
    { id: 'forge', source: 'forge', ranks: [rk(9, ['repair']), rk(8, ['build'], { build: '架橋' })] },
  ],
  characters: [{ id: 'hero', name: '{name}', base: { hp: 50, sp: 20, atk: 10, def: 5, spd: 10, will: 5, eva: 5 }, skills: ['attack'] }],
});
const seg = (id, from, to) => ({ id, from, to });
const lin = (...segs) => ({ id: segs.at(-1).id, rank: segs.at(-1).to, learned: segs });
const st = (lineage, over = {}) => ({ flags: {}, items: {}, echo: { charges: 0 }, collapse: 0, resonance: {}, lineage, party: [{ id: 'hero', hp: null, sp: null }], ...over });
/** 改動之前的算法：learned 各段 from～to 範圍內階位的 field（沒有入門感官） */
const oldTags = (s, data) => [...new Set(reachedRanksOf(s.lineage, data).flatMap((r) => r.field ?? []))].sort();
const hud = (s, data = DATA) => {
  const view = echoAvailable(s, data);
  return { view, text: echoHud({ ...view, label: abilityButtonLabel(view, data), max: 3 }).text, button: abilityButtonLabel(view, data) };
};

describe('入門感官：起點不是讀痕者，交織時拿到新譜系階 9 的探索標籤', () => {
  it('入夢者／算籌師起點在階 6 交織成讀痕者：falsify 之外多一個 trace', () => {
    for (const start of ['dream', 'abacus']) {
      const s = st(lin(seg(start, 9, 7), seg('trace', 6, 6)));
      expect(lineageFieldTags(s, DATA), start).toContain('trace');
      expect(lineageFieldTags(s, DATA), start).toContain('falsify');
      expect(lineageFieldTags(s, DATA), start).not.toContain('voice'); // 階 8、7 照舊不給
      expect(lineageFieldTags(s, DATA), start).not.toContain('shadow');
    }
  });
  it('入夢者起點在階 3 交織成讀痕者：maze 之外多一個 trace', () => {
    const s = st(lin(seg('dream', 9, 4), seg('trace', 3, 3)));
    expect(lineageFieldTags(s, DATA)).toEqual(['calm', 'dreamcraft', 'dreamroad', 'dreamwalk', 'mass_sleep', 'maze', 'memory', 'trace']);
  });
  it('每一段都補：入夢者 → 讀痕者 → 算籌師', () => {
    const s = st(lin(seg('dream', 9, 7), seg('trace', 6, 4), seg('abacus', 3, 3)));
    const tags = lineageFieldTags(s, DATA);
    for (const t of ['trace', 'cipher', 'falsify', 'alias', 'dreamwalk']) expect(tags, t).toContain(t);
    expect(tags).not.toContain('patrol');
  });
  it('讀痕者起點交織成入夢者／算籌師：標籤和改動之前一模一樣（不多出 dreamwalk、cipher）', () => {
    const cases = [
      lin(seg('trace', 9, 7), seg('dream', 6, 6)), lin(seg('trace', 9, 7), seg('abacus', 6, 4)),
      lin(seg('trace', 9, 4), seg('dream', 3, 3)), lin(seg('trace', 9, 4), seg('abacus', 3, 3)),
      lin(seg('trace', 9, 7), seg('dream', 6, 4), seg('abacus', 3, 3)), lin(seg('trace', 9, 7), seg('dream', 6, 4), seg('trace', 3, 3)),
    ];
    for (const l of cases) {
      const s = st(l);
      expect(lineageFieldTags(s, DATA), JSON.stringify(l.learned)).toEqual(oldTags(s, DATA));
      expect(lineageFieldTags(s, DATA)).not.toContain('dreamwalk');
      expect(lineageFieldTags(s, DATA)).not.toContain('cipher');
    }
  });
  it('只有一段、沒有 learned 的舊狀態、沒有譜系：和改動之前一樣', () => {
    for (const s of [st(lin(seg('dream', 9, 6))), st({ id: 'trace', rank: 7 }), st({ id: 'dream', rank: 8 }), st(null)]) {
      expect(lineageFieldTags(s, DATA)).toEqual(oldTags(s, DATA));
    }
  });
  it('能力值與技能清單不受影響（入夢者起點 → 讀痕者）', () => {
    const s = st(lin(seg('dream', 9, 7), seg('trace', 6, 6)));
    const ranks = reachedRanksOf(s.lineage, DATA);
    expect(ranks.map((r) => `${r.name}`)).toEqual(['階9', '階8', '階7', '階6']); // 讀痕者只從階 6 起算
    expect(availableSkills('hero', s, DATA)).toEqual(['attack', 'sk_dreamwalk_9', 'sk_calm_8', 'sk_memory_7', 'sk_falsify_6']);
    expect(availableSkills('hero', s, DATA)).not.toContain('sk_trace_9');
    expect(deriveStats('hero', s, DATA).hp).toBe(50 + 1 + 2 + 3 + 4);
  });
  it('暫時能力照舊合併', () => {
    const s = st(lin(seg('dream', 9, 7), seg('trace', 6, 6)), { echo: { charges: 2 } });
    expect(availableFieldTags(s, DATA)).toEqual(lineageFieldTags(s, DATA));
  });
});

describe('調查鍵依譜系', () => {
  it('還沒有譜系：暫時的殘響（trace，有次數）', () => {
    expect(abilityTag(st(null, { echo: { charges: 3 } }), DATA)).toBe('trace');
    expect(echoAvailable(st(null, { echo: { charges: 3 } }), DATA)).toEqual({ free: false, charges: 3, usable: true, tag: 'trace' });
    expect(echoAvailable(st(null), DATA)).toEqual({ free: false, charges: 0, usable: false, tag: 'trace' });
    expect(hud(st(null, { echo: { charges: 2 } }))).toMatchObject({ text: '殘響 ●●○', button: '殘響' });
  });
  it('讀痕者起點（含交織出去、沒有 learned 的舊狀態）：一律「回溯」，畫面和以前一樣', () => {
    for (const l of [lin(seg('trace', 9, 9)), { id: 'trace', rank: 8 }, lin(seg('trace', 9, 7), seg('dream', 6, 6)), lin(seg('trace', 9, 4), seg('abacus', 3, 3)), lin(seg('trace', 9, 7), seg('dream', 6, 4), seg('abacus', 3, 3))]) {
      const s = st(l);
      expect(abilityTag(s, DATA), JSON.stringify(l)).toBe('trace');
      expect(echoAvailable(s, DATA)).toEqual({ free: true, charges: 0, usable: true, tag: 'trace' });
      expect(hud(s)).toMatchObject({ text: '回溯 ∞', button: '回溯' });
    }
  });
  it('沒學過讀痕者：依目前譜系換名（階 9 的探索標籤與 field_labels），免費、不限次數', () => {
    expect(hud(st(lin(seg('dream', 9, 7))))).toMatchObject({ view: { free: true, charges: 0, usable: true, tag: 'dreamwalk' }, text: '探夢 ∞', button: '探夢' });
    expect(hud(st(lin(seg('abacus', 9, 9))))).toMatchObject({ view: { free: true, tag: 'cipher' }, text: '拆解 ∞', button: '拆解' });
    // 入夢者起點交織成算籌師（沒學過讀痕者）：換成目前譜系的名稱
    expect(hud(st(lin(seg('dream', 9, 4), seg('abacus', 3, 3))))).toMatchObject({ view: { free: true, tag: 'cipher' }, text: '拆解 ∞', button: '拆解' });
  });
  it('資料沒有 field_labels 時顯示標籤 id；HUD 與按鍵一致', () => {
    expect(hud(st(lin(seg('forge', 9, 8))))).toMatchObject({ view: { free: true, tag: 'repair' }, text: 'repair ∞', button: 'repair' });
  });
  it('起點不是讀痕者的人交織成讀痕者：HUD 的「回溯 ∞」與調查鍵「回溯」重新亮起', () => {
    for (const [start, at] of [['dream', 6], ['abacus', 6], ['dream', 3]]) {
      const before = st(lin(seg(start, 9, at + 1)));
      expect(hud(before).button).not.toBe('回溯');
      const after = st(lin(seg(start, 9, at + 1), seg('trace', at, at)));
      expect(hud(after), `${start}→trace@${at}`).toMatchObject({ view: { free: true, tag: 'trace' }, text: '回溯 ∞', button: '回溯' });
    }
  });
  it('第一章喝下非讀痕者的靈劑：clear_echo 之後殘響熄滅，換成自己譜系的調查鍵', () => {
    const prologue = st(null, { echo: { charges: 2 } });
    expect(hud(prologue).text).toBe('殘響 ●●○');
    const drank = applyEffects([{ set_lineage: { id: 'dream', rank: 9 } }, { clear_echo: true }], prologue);
    expect(drank.echo.charges).toBe(0);
    expect(hud(drank)).toMatchObject({ text: '探夢 ∞', button: '探夢' });
    expect(availableFieldTags(drank, DATA)).not.toContain('trace'); // 暫時的 trace 也一起沒了
    // 讀痕者照舊：喝下之後「回溯 ∞」（殘響留著也不影響畫面）
    const trace = applyEffect({ set_lineage: { id: 'trace', rank: 9 } }, prologue);
    expect(hud(trace)).toMatchObject({ text: '回溯 ∞', button: '回溯' });
  });
});

describe('調查鍵的行為：沒學過讀痕者時用目前譜系的入門標籤，免費', () => {
  const vial = { id: 'vial', echo: 'dlg_vial_echo' };
  const plain = { id: 'plain', look: 'dlg_plain' };
  const door = { id: 'door', lock: { flag: 'door_open', solvable_by: ['dreamwalk'], fallback: 'item:key', locked: 'dlg_locked', on_tag: { dreamwalk: 'dlg_dream_open' } } };
  const traceDoor = { id: 'tdoor', lock: { flag: 'tdoor_open', solvable_by: ['trace'], fallback: 'item:key', locked: 'dlg_locked', on_tag: { trace: 'dlg_trace_open' } } };
  const dream = st(lin(seg('dream', 9, 9)));
  it('有 echo 對話的物件：播對話，不扣次數、不加崩解', () => {
    const r = echo(vial, dream, DATA);
    expect(r).toMatchObject({ dialogue: 'dlg_vial_echo', unlock: null });
    expect(r.state).toBe(dream);
  });
  it('鎖吃目前譜系的入門標籤：調查鍵免費解開', () => {
    const r = echo(door, dream, DATA);
    expect(r).toMatchObject({ unlocked: true, via: 'tag', tag: 'dreamwalk', dialogue: 'dlg_dream_open', unlock: { via: 'tag', tag: 'dreamwalk' } });
    expect(r.state.collapse).toBe(0);
    expect(investigate(door, dream, DATA)).toMatchObject({ unlocked: true, dialogues: ['dlg_dream_open'] });
  });
  it('解不開的鎖、沒有 echo 對話的物件：沒學過讀痕者顯示自己譜系的提示（不是次數用完）', () => {
    expect(echo(traceDoor, dream, DATA)).toMatchObject({ message: DREAM_EMPTY, dialogue: null, unlock: null });
    expect(echo(plain, dream, DATA)).toEqual({ state: dream, dialogue: null, message: DREAM_EMPTY, unlock: null });
  });
  it('入夢者起點交織成讀痕者：trace 的鎖打得開（入門感官給的 trace）', () => {
    const s = st(lin(seg('dream', 9, 7), seg('trace', 6, 6)));
    expect(echo(traceDoor, s, DATA)).toMatchObject({ unlocked: true, tag: 'trace' });
    expect(investigate(traceDoor, s, DATA)).toMatchObject({ unlocked: true, dialogues: ['dlg_trace_open'] });
  });
  it('畫面轉接：用調查鍵本身的標籤解開時不另播標籤演出（同回溯）；其他免費標籤照舊播', () => {
    const map = { id: 'm', tiles: ['...'], legend: { '.': 'floor' }, objects: [{ ...door, x: 1, y: 0, solid: true }] };
    const data = { ...DATA, tiles: [{ id: 'floor', solid: false }], maps: [map] };
    const at = (lineage) => st(lineage, { location: { map: 'm', x: 0, y: 0, dir: 'right' } });
    expect(echoFacing(map, at(lin(seg('dream', 9, 9))), data).unlock).toBeNull();
    // 讀痕者起點交織成入夢者：調查鍵是回溯，dreamwalk 的門（階 6 交織拿不到 dreamwalk）照舊鎖著
    expect(echoFacing(map, at(lin(seg('trace', 9, 7), seg('dream', 6, 6))), data).dialogues).toEqual([]);
  });
});

describe('調查鍵沒找到東西的提示：沒學過讀痕者依目前譜系，學過讀痕者照舊', () => {
  const plain = { id: 'plain', x: 1, y: 0, solid: true, look: 'dlg_plain' };
  // 下面每一種主角都沒有 voice，這道鎖一律打不開
  const voiceDoor = { id: 'vdoor', x: 1, y: 0, solid: true, lock: { flag: 'vdoor_open', solvable_by: ['voice'], fallback: 'item:key', locked: 'dlg_locked', on_tag: { voice: 'dlg_voice_open' } } };
  const mapOf = (...objects) => ({ id: 'm', tiles: ['...'], legend: { '.': 'floor' }, objects });
  /** 三種情況各按一次調查鍵：面前沒有物件、物件沒有 echo 對話、調查鍵解不開的鎖。 */
  const press = (lineage, over = {}) => [mapOf(), mapOf(plain), mapOf(voiceDoor)].map((map) => {
    const s = st(lineage, { location: { map: 'm', x: 0, y: 0, dir: 'right' }, ...over });
    const r = echoFacing(map, s, { ...DATA, tiles: [{ id: 'floor', solid: false }], maps: [map] });
    expect(r).toMatchObject({ dialogues: [], unlock: null });
    expect(r.state).toBe(s);
    return r.message;
  });
  const all = (text) => [text, text, text];
  it('沒學過讀痕者：三種情況都是自己譜系那一句', () => {
    expect(press(lin(seg('dream', 9, 9)))).toEqual(all(DREAM_EMPTY));
    expect(press(lin(seg('dream', 9, 7)))).toEqual(all(DREAM_EMPTY)); // 晉升之後照舊查階 9
    expect(press(lin(seg('abacus', 9, 9)))).toEqual(all(ABACUS_EMPTY));
  });
  it('交織之後跟著調查鍵的名稱換：入夢者交織成算籌師 → 算籌師那一句', () => {
    const woven = lin(seg('dream', 9, 4), seg('abacus', 3, 3));
    expect(hud(st(woven)).button).toBe('拆解');
    expect(press(woven)).toEqual(all(ABACUS_EMPTY));
  });
  it('學過讀痕者（讀痕者起點、交織出去、交織進來、沒有 learned 的舊狀態）：三種情況照舊「沒有殘留痕跡」', () => {
    for (const l of [
      lin(seg('trace', 9, 9)), { id: 'trace', rank: 9 }, lin(seg('dream', 9, 7), seg('trace', 6, 6)), lin(seg('dream', 9, 4), seg('trace', 3, 3)),
      lin(seg('dream', 9, 7), seg('trace', 6, 4), seg('abacus', 3, 3)),
    ]) expect(press(l), JSON.stringify(l)).toEqual(all('沒有殘留痕跡'));
    // 讀痕者起點交織成入夢者：有 voice，鎖打得開，只看前兩種情況
    const out = st(lin(seg('trace', 9, 7), seg('dream', 6, 6)), { location: { map: 'm', x: 0, y: 0, dir: 'right' } });
    for (const map of [mapOf(), mapOf(plain)]) expect(echoFacing(map, out, { ...DATA, maps: [map] }).message).toBe('沒有殘留痕跡');
  });
  it('讀痕者一律用原句，資料替 trace 寫了 field_empty 也不看', () => {
    const data = structuredClone(DATA);
    data.lineages.find((l) => l.id === 'trace').ranks[0].field_empty = { trace: '別的句子' };
    expect(echo(plain, st(lin(seg('trace', 9, 9))), data).message).toBe(NO_TRACE_MESSAGE);
  });
  it('資料沒有對應的句子（沒有 field_empty、沒有這個標籤、不是非空字串）→ 退回「沒有殘留痕跡」', () => {
    expect(press(lin(seg('forge', 9, 9)))).toEqual(all(NO_TRACE_MESSAGE));
    for (const bad of [null, 'x', {}, { other: '別的標籤' }, { repair: '' }, { repair: '  ' }, { repair: 3 }]) {
      const data = structuredClone(DATA);
      data.lineages.find((l) => l.id === 'forge').ranks[0].field_empty = bad;
      expect(echo(plain, st(lin(seg('forge', 9, 9))), data).message, JSON.stringify(bad)).toBe(NO_TRACE_MESSAGE);
    }
  });
  it('序章的暫時殘響：有次數時「沒有殘留痕跡」，次數 0 時「殘響次數已用盡」', () => {
    expect(press(null, { echo: { charges: 2 } })).toEqual(all(NO_TRACE_MESSAGE));
    expect(press(null)).toEqual(all(NO_CHARGE_MESSAGE));
  });
});

describe('正式資料：讀痕者起點的交織紀錄，探索標籤和調查鍵都不變', () => {
  let data;
  beforeAll(() => {
    const { bundle, errors } = loadBundle(fileURLToPath(new URL('../../web/data/', import.meta.url)));
    expect(errors).toEqual([]);
    data = bundle;
  });
  it('每一種讀痕者起點的交織紀錄：標籤＝改動之前的算法、調查鍵是「回溯 ∞」', () => {
    const weavable = (id) => data.lineages.find((l) => l.id === id)?.weave_at ?? [];
    const mirror = data.lineages.filter((l) => l.source === data.lineages.find((x) => x.id === 'trace').source).map((l) => l.id);
    const recs = [];
    for (const r1 of [9, 7, 4]) recs.push(lin(seg('trace', 9, r1)));
    for (const w1 of weavable('trace')) {
      for (const b of mirror.filter((x) => x !== 'trace')) {
        recs.push(lin(seg('trace', 9, w1 + 1), seg(b, w1, w1)));
        for (const w2 of [...weavable(b), ...weavable('trace')].filter((w) => w < w1)) {
          for (const c of mirror.filter((x) => x !== b)) recs.push(lin(seg('trace', 9, w1 + 1), seg(b, w1, w2 + 1), seg(c, w2, w2)));
        }
      }
    }
    expect(recs.length).toBeGreaterThan(5);
    for (const l of recs) {
      const s = st(l);
      expect(lineageFieldTags(s, data), JSON.stringify(l.learned)).toEqual(oldTags(s, data));
      expect(hud(s, data), JSON.stringify(l.learned)).toMatchObject({ text: '回溯 ∞', button: '回溯' });
    }
  });
  it('沒學過讀痕者的每一條譜系：按調查鍵沒找到東西時是自己那一句，不是讀痕者的原句，也不重複', () => {
    const empty = { id: 'plain', look: 'dlg_plain' };
    const said = data.lineages.filter((l) => l.id !== 'trace' && l.ranks.some((r) => r.rank === 9 && r.field_labels)).map((l) => echo(empty, st(lin(seg(l.id, 9, 9))), data).message);
    expect(said.length).toBeGreaterThanOrEqual(7);
    expect(said).not.toContain(NO_TRACE_MESSAGE);
    expect(new Set(said).size).toBe(said.length);
    expect(echo(empty, st(lin(seg('trace', 9, 9))), data).message).toBe('沒有殘留痕跡');
  });
});
