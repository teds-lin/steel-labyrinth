// 畫面層 M5 純邏輯（web/src/ui/m5-view.js）：晉升進度與演出、晉升失敗說明、交換清單、結局畫面、讀檔後的畫面、探索標籤名稱。
import { describe, it, expect } from 'vitest';
import { loadDir, M5_FIXTURE_DIR } from './load-fixture.js';
import { validateBundle } from '../../web/src/core/validate.js';
import { applyEffect } from '../../web/src/core/effects.js';
import { applyTrade } from '../../web/src/core/trade.js';
import {
  promotionProgress, promotionFxView, promoteFailedDialogue, tradeRows, tradeConfirm, tradeDoneText,
  endingScreen, resumeScene, fieldTagLabel, tagSourceLineage, heroTagLabel,
} from '../../web/src/ui/m5-view.js';

const data = loadDir(M5_FIXTURE_DIR);
const base = (o = {}) => ({
  schema_version: 4, player: { name: '艾琳' }, lineage: { id: 'trace', rank: 9 },
  location: { map: 'fx_room', x: 4, y: 3, dir: 'down' }, flags: {}, items: {}, echo: { charges: 0 }, collapse: 0,
  resonance: {}, chapter: 'fx_ch4', chapter_done: [], playtime_s: 0, party: [{ id: 'hero', hp: null, sp: null }],
  ammo: 0, pending: null, dream_return: null, promotions: [], ending: null, ...o,
});

describe('M5 測試 fixture', () => {
  it('通過 validateBundle（Boot 會擋）', () => {
    expect(validateBundle(data)).toEqual([]);
  });
});

describe('promotionProgress（選單「隊伍 → 晉升進度」）', () => {
  it('列出目前階位、下一階、材料 有／需要、共鳴 有／需要', () => {
    const v = promotionProgress(base({ items: { echo_moss: 2 }, resonance: { a: 3, b: 2 } }), data);
    expect(v.current).toEqual({ name: '讀痕者', rank: 9 });
    expect(v.next).toEqual({ name: '借聲者', rank: 8 });
    expect(v.materials).toEqual([
      { name: '回聲苔', have: 2, need: 2, ok: true },
      { name: '唱詩蠟', have: 0, need: 1, ok: false },
    ]);
    expect(v.resonance).toEqual({ have: 5, need: 12, ok: false });
    expect(v.canPromote).toBe(false);
    expect(v.lines).toContain('下一階：借聲者（階 8）');
    expect(v.lines).toContain('・回聲苔　2／2　已備齊');
    expect(v.lines).toContain('・唱詩蠟　0／1　還缺 1');
    expect(v.lines.some((l) => l.startsWith('共鳴　5／12'))).toBe(true);
  });
  it('材料齊、共鳴不足 → 提醒硬喝會增加崩解', () => {
    const v = promotionProgress(base({ items: { echo_moss: 2, choir_wax: 1 }, resonance: { a: 1 } }), data);
    expect(v.canPromote).toBe(true);
    expect(v.forced).toBe(true);
    expect(v.lines.join('\n')).toMatch(/硬喝.*崩解 \+40/);
  });
  it('材料與共鳴都齊 → 可以喝下', () => {
    const v = promotionProgress(base({ items: { echo_moss: 2, choir_wax: 1 }, resonance: { a: 12 } }), data);
    expect(v.forced).toBe(false);
    expect(v.lines.join('\n')).toMatch(/可以喝下靈劑/);
  });
  it('沒有下一階（已開放的最高階）或沒有譜系', () => {
    const top = promotionProgress(base({ lineage: { id: 'trace', rank: 7 } }), data);
    expect(top.next).toBeNull();
    expect(top.lines.join('\n')).toMatch(/目前沒有可以晉升的下一階/);
    const none = promotionProgress(base({ lineage: null }), data);
    expect(none.current).toBeNull();
    expect(none.lines.join('\n')).toMatch(/還沒有喝下任何靈劑/);
  });
});

describe('promotionFxView（喝下靈劑的演出）', () => {
  it('正常晉升：新階位名稱、獲得的探索能力與技能', () => {
    const before = base({ items: { echo_moss: 2, choir_wax: 1 }, resonance: { a: 12 } });
    const after = applyEffect({ promote: { lineage: 'trace', rank: 8 } }, before, data);
    const v = promotionFxView(before, after, data);
    expect(v).toMatchObject({ forced: false, rank: 8, name: '借聲者', collapseGain: 0 });
    expect(v.abilities).toEqual(['借聲']);
    expect(v.skills).toEqual(['借來的聲音']);
    expect(v.lines).toContain('獲得探索能力【借聲】');
    expect(v.lines).toContain('新技能：借來的聲音');
  });
  it('硬喝：forced、崩解增加量與崩解提示', () => {
    const before = base({ items: { echo_moss: 2, choir_wax: 1 }, collapse: 10 });
    const after = applyEffect({ promote: { lineage: 'trace', rank: 8 } }, before, data);
    const v = promotionFxView(before, after, data);
    expect(v.forced).toBe(true);
    expect(v.collapseGain).toBe(40);
    expect(v.lines.join('\n')).toMatch(/崩解 \+40（目前 50／100）/);
    expect(v.warning).toMatch(/共鳴不足/);
  });
  it('沒有新的晉升紀錄 → null', () => {
    const s = base();
    expect(promotionFxView(s, { ...s, flags: { x: true } }, data)).toBeNull();
    expect(promotionFxView(null, s, data)).toBeNull();
  });
  it('M5 整合：依 pending 的 promoted 判斷，不比對 promotions 長度', () => {
    const s = base();
    // promotions 多了一筆、但沒有 promoted pending（例如讀檔換了存檔）→ 不演出
    expect(promotionFxView(s, { ...s, promotions: [{ lineage: 'trace', rank: 8, forced: false, chapter: 'fx_ch4' }] }, data)).toBeNull();
    // 只有 promoted pending（promotions 長度不變）→ 演出，內容取自 pending
    const after = { ...s, lineage: { id: 'trace', rank: 7 }, pending: [{ type: 'promoted', lineage: 'trace', rank: 7, forced: true }] };
    expect(promotionFxView(s, after, data)).toMatchObject({ rank: 7, name: '換影者', forced: true, abilities: ['換影'] });
    // 對話開始前就已經在 pending 裡的 promoted 不重播
    expect(promotionFxView(after, { ...after, flags: { y: true } }, data)).toBeNull();
  });
});

describe('promoteFailedDialogue（pending 的 promote_failed）', () => {
  it('材料不足：列出缺少的材料（名稱 有／需要）', () => {
    const s = applyEffect({ promote: { lineage: 'trace', rank: 8 } }, base({ items: { echo_moss: 1 } }), data);
    const p = s.pending.find((x) => x.type === 'promote_failed');
    const d = promoteFailedDialogue(p, data);
    const texts = d.nodes.map((n) => n.text).join('\n');
    expect(texts).toMatch(/材料不足/);
    expect(texts).toMatch(/回聲苔 1／2/);
    expect(texts).toMatch(/唱詩蠟 0／1/);
    expect(d.id.startsWith('__')).toBe(true);
  });
  it('階位不符、譜系不合各有說明', () => {
    const t = (reason) => promoteFailedDialogue({ type: 'promote_failed', promote_failed: reason, lineage: 'trace', rank: 7, missing: [] }, data).nodes.map((n) => n.text).join('');
    expect(t('rank')).toMatch(/換影者.*還喝不了|階位/);
    expect(t('lineage')).toMatch(/途徑|譜系/);
  });
});

describe('tradeRows／tradeConfirm（交換介面）', () => {
  const dream = (o) => base({ location: { map: 'fx_dream', x: 4, y: 2, dir: 'up' }, dream_return: { map: 'fx_room', x: 3, y: 5, dir: 'left' }, ...o });
  it('列出 label、給出／得到與目前持有數；付不起的灰掉並說明', () => {
    const rows = tradeRows('nine', dream({ items: { sedative_incense: 3 } }), data);
    expect(rows.map((r) => r.id)).toEqual(['fx5_moss', 'fx5_wax']); // fx5_ink 要階 8 才開放
    expect(rows[0]).toMatchObject({ label: '兩包鎮靜香換一份回聲苔', enabled: true });
    expect(rows[0].sub).toBe('給出：鎮靜香×2（持有 3）\n得到：回聲苔×1（持有 0）');
    expect(rows[1].enabled).toBe(false);
    expect(rows[1].sub).toBe('材料不足｜給出：回聲苔×1（持有 0）\n得到：唱詩蠟×1（持有 0）');
  });
  it('once 的交換做完不再列出', () => {
    let s = dream({ items: { echo_moss: 1 } });
    s = applyTrade('fx5_wax', s, data, 'nine');
    expect(tradeRows('nine', s, data).map((r) => r.id)).toEqual(['fx5_moss']);
  });
  it('目前章節的夢客（guestFor）：終章換成終章的交換表', () => {
    const rows = tradeRows('nine', dream({ chapter: 'fx_finale', items: { shade_ink: 1 } }), data);
    expect(rows.map((r) => r.id)).toEqual(['fx5_final']);
  });
  it('確認頁的文字：持有數的變化、只能交換一次', () => {
    const s = dream({ items: { echo_moss: 1, sedative_incense: 1 } });
    const c = tradeConfirm('nine', 'fx5_wax', s, data);
    expect(c.lines).toEqual(['給出：回聲苔 ×1（持有 1 → 0）', '得到：唱詩蠟 ×1（持有 0 → 1）', '這個交換只能做一次。']);
    expect(tradeDoneText(c)).toBe('交換完成：得到 唱詩蠟 ×1');
  });
});

describe('endingScreen（結局畫面）', () => {
  it('有結局：結局名稱＋end_screen.title＋致謝', () => {
    const v = endingScreen('fx_finale', base({ chapter: 'fx_finale', ending: 'fx_fog', chapter_done: ['fx_finale'] }), data);
    expect(v).toMatchObject({ id: 'fx_fog', title: '霧中行者', partTitle: '第一部　霧中鐘聲　完' });
    expect(v.credits).toEqual(['致謝', '（測試）謝謝艾琳陪我們走到這裡。']); // end_screen.credits，{name} 代入
  });
  it('M5 整合：end_screen 沒有 credits → 致謝是空陣列（畫面不再寫死致謝）', () => {
    const d = structuredClone(data);
    delete d.story.find((s) => s.id === 'fx_finale').end_screen.credits;
    expect(endingScreen('fx_finale', base({ chapter: 'fx_finale', ending: 'fx_fog', chapter_done: ['fx_finale'] }), d).credits).toEqual([]);
  });
  it('end_screen 沒有 subtitle → 副標是空字串（不是 undefined）', () => {
    const d = structuredClone(data);
    delete d.story.find((s) => s.id === 'fx_finale').end_screen.subtitle;
    expect(endingScreen('fx_finale', base({ chapter: 'fx_finale', ending: 'fx_fog', chapter_done: ['fx_finale'] }), d).subtitle).toBe('');
  });
  it('沒有結局或結局 id 不在該章 → null', () => {
    expect(endingScreen('fx_finale', base({ ending: null }), data)).toBeNull();
    expect(endingScreen('fx_ch4', base({ ending: 'fx_fog' }), data)).toBeNull();
    expect(endingScreen('fx_finale', base({ ending: 'nope' }), data)).toBeNull();
  });
});

describe('resumeScene（讀檔後的畫面）', () => {
  it('已完結的存檔（chapter_done＋ending）→ 結局畫面', () => {
    expect(resumeScene(base({ chapter: 'fx_finale', chapter_done: ['fx_ch4', 'fx_finale'], ending: 'fx_dawn' }), data)).toEqual({ scene: 'ChapterEnd', chapter: 'fx_finale' });
  });
  // M5 修正輪（惡意玩家回報）：已完結的存檔 ending 是 null 或非法 → 用 resolveEnding 重新判定，回結局畫面（不落在終章地圖）
  it.each([
    ['null', null],
    ['不存在的結局 id', 'true_end'],
    ['別章的 id（不是終章的結局）', 'fx_ch4'],
    ['不是字串', 42],
  ])('已完結但 ending 是 %s → 重新判定結局，回結局畫面並帶回判定後的 state', (_why, ending) => {
    const calm = base({ chapter: 'fx_finale', chapter_done: ['fx_ch4', 'fx_finale'], ending, flags: { fx5_trusted: true }, collapse: 10 });
    const r = resumeScene(calm, data);
    expect(r).toMatchObject({ scene: 'ChapterEnd', chapter: 'fx_finale' });
    expect(r.state.ending).toBe('fx_lamp');
    expect(endingScreen('fx_finale', r.state, data).id).toBe('fx_lamp');
    const frayed = resumeScene(base({ chapter: 'fx_finale', chapter_done: ['fx_finale'], ending, collapse: 80 }), data);
    expect(frayed.state.ending).toBe('fx_fog');
    expect(calm.ending).toBe(ending); // 純函式：不改輸入
  });
  // 第二部上線後終章也有 continue：ending 壞掉時仍要先重新判定（不能直接帶著空的結局進下一部）
  it.each([['null', null], ['不存在的結局 id', 'true_end']])('終章有 continue、已完結但 ending 是 %s → 仍重新判定並帶回 state', (_why, ending) => {
    const withContinue = structuredClone(data);
    withContinue.story.find((st) => st.id === 'fx_finale').end_screen.continue = { map: 'fx_room', spawn: 'default' };
    const r = resumeScene(base({ chapter: 'fx_finale', chapter_done: ['fx_ch4', 'fx_finale'], ending, flags: { fx5_trusted: true }, collapse: 10 }), withContinue);
    expect(r).toMatchObject({ scene: 'ChapterEnd', chapter: 'fx_finale' });
    expect(r.state.ending).toBe('fx_lamp');
    const ok = resumeScene(base({ chapter: 'fx_finale', chapter_done: ['fx_finale'], ending: 'fx_dawn', flags: { fx5_trusted: true } }), withContinue);
    expect(ok).toEqual({ scene: 'ChapterEnd', chapter: 'fx_finale' });
  });
  it('終章有 continue、ending 壞掉而且重新判定失敗（資料沒有保底結局）→ 地圖，不帶著壞結局進下一章', () => {
    const broken = structuredClone(data);
    const fin = broken.story.find((st) => st.id === 'fx_finale');
    fin.end_screen.continue = { map: 'fx_room', spawn: 'default' };
    fin.endings = fin.endings.map((e) => ({ ...e, if: { flag: 'never_set_anywhere' } }));
    const warn = console.warn;
    console.warn = () => {};
    try {
      expect(resumeScene(base({ chapter: 'fx_finale', chapter_done: ['fx_finale'], ending: null }), broken)).toEqual({ scene: 'Map' });
    } finally { console.warn = warn; }
  });
  it('合法 ending 不重新判定（不帶 state）', () => {
    const r = resumeScene(base({ chapter: 'fx_finale', chapter_done: ['fx_finale'], ending: 'fx_dawn', flags: { fx5_trusted: true } }), data);
    expect(r).toEqual({ scene: 'ChapterEnd', chapter: 'fx_finale' });
  });
  it('終章還沒完結 → 地圖；有 continue 的章節結尾 → 章節結束畫面', () => {
    expect(resumeScene(base({ chapter: 'fx_finale', chapter_done: ['fx_ch4'] }), data)).toEqual({ scene: 'Map' });
    const withContinue = structuredClone(data);
    withContinue.story[0].end_screen.continue = { map: 'fx_room', spawn: 'default' };
    expect(resumeScene(base({ chapter: 'fx_ch4', chapter_done: ['fx_ch4'] }), withContinue)).toEqual({ scene: 'ChapterEnd', chapter: 'fx_ch4' });
  });
});

describe('fieldTagLabel', () => {
  it('M5 整合：名稱來自資料（lineage rank 的 field_labels）；沒有就用標籤 id', () => {
    expect(fieldTagLabel('voice', data)).toBe('借聲');
    expect(fieldTagLabel('shadow', data)).toBe('換影');
    expect(fieldTagLabel('trace', data)).toBe('trace'); // fixture 的 rank 9 沒有 field_labels
    expect(fieldTagLabel('zzz', data)).toBe('zzz');
    expect(fieldTagLabel('voice')).toBe('voice'); // 沒有資料
  });
  it('正式資料：trace.json 每個階位的探索標籤都有顯示名稱', async () => {
    const { loadDir: ld, WEB_DATA_DIR } = await import('./load-fixture.js');
    const web = ld(WEB_DATA_DIR);
    expect(['trace', 'voice', 'shadow'].map((t) => fieldTagLabel(t, web))).toEqual(['回溯', '借聲', '換影']);
  });
});

describe('fieldTagLabel：指定譜系時先找那條譜系的名稱（同一個標籤在兩條譜系各有名稱）', () => {
  // a 的階 9 與 b 的階 3 都有 gate，名稱不同；全域查的時候 a 在前面
  const two = { lineages: [
    { id: 'a', ranks: [{ rank: 9, field: ['gate'], field_labels: { gate: '甲門' } }, { rank: 8, field: ['seal'] }] },
    { id: 'b', ranks: [{ rank: 9, field: ['seal'], field_labels: { seal: '乙封' } }, { rank: 3, field: ['gate'], field_labels: { gate: '乙門' } }] },
  ] };
  it('指定譜系有名稱就用它的；沒指定照舊取第一條有名稱的', () => {
    expect(fieldTagLabel('gate', two, 'b')).toBe('乙門');
    expect(fieldTagLabel('gate', two, 'a')).toBe('甲門');
    expect(fieldTagLabel('gate', two)).toBe('甲門');
  });
  it('指定的譜系沒有這個標籤的名稱、或譜系不存在：退回全域', () => {
    expect(fieldTagLabel('seal', two, 'a')).toBe('乙封');
    expect(fieldTagLabel('gate', two, 'zzz')).toBe('甲門');
    expect(fieldTagLabel('zzz', two, 'b')).toBe('zzz');
    expect(fieldTagLabel('gate', two, null)).toBe('甲門');
  });
  it('tagSourceLineage：目前譜系有這個標籤就是它；否則學過的譜系裡最後一條有的；都沒有時是目前譜系；還沒有譜系是 null', () => {
    const lin = { id: 'b', rank: 3, learned: [{ id: 'a', from: 9, to: 4 }, { id: 'b', from: 3, to: 3 }] };
    expect(tagSourceLineage('gate', { lineage: lin }, two)).toBe('b');
    expect(tagSourceLineage('seal', { lineage: { id: 'a', rank: 8 } }, two)).toBe('a');
    expect(tagSourceLineage('seal', { lineage: { id: 'b', rank: 3, learned: [{ id: 'a', from: 9, to: 4 }, { id: 'b', from: 3, to: 3 }] } }, two)).toBe('b');
    expect(tagSourceLineage('gate', { lineage: { id: 'a', rank: 9 } }, two)).toBe('a');
    expect(tagSourceLineage('zzz', { lineage: lin }, two)).toBe('b');
    expect(tagSourceLineage('gate', { lineage: { id: 'b', rank: 9, learned: [{ id: 'b', from: 9, to: 9 }] } }, two)).toBe('b'); // 沒有人給：退回目前譜系
    expect(tagSourceLineage('gate', { lineage: null }, two)).toBeNull();
    expect(tagSourceLineage('gate', {}, two)).toBeNull();
  });
  it('tagSourceLineage：目前譜系沒有、學過的譜系有 → 學過的那一條', () => {
    const three = { lineages: [...two.lineages, { id: 'c', ranks: [{ rank: 9, field: ['look'] }] }] };
    const lin = { id: 'c', rank: 6, learned: [{ id: 'a', from: 9, to: 7 }, { id: 'c', from: 6, to: 6 }] };
    expect(tagSourceLineage('gate', { lineage: lin }, three)).toBe('a');
  });
  it('晉升演出：探索能力的名稱用晉升的那條譜系', () => {
    const before = { pending: [], collapse: 0 };
    const after = { pending: [{ type: 'promoted', lineage: 'b', rank: 3 }], collapse: 0 };
    expect(promotionFxView(before, after, two).abilities).toEqual(['乙門']);
    const afterA = { pending: [{ type: 'promoted', lineage: 'a', rank: 9 }], collapse: 0 };
    expect(promotionFxView(before, afterA, two).abilities).toEqual(['甲門']);
  });
  it('正式資料：讀痕者的每個探索標籤，指定讀痕者和不指定的名稱完全相同（只學讀痕者時畫面不變）', async () => {
    const { loadDir: ld, WEB_DATA_DIR } = await import('./load-fixture.js');
    const web = ld(WEB_DATA_DIR);
    const trace = web.lineages.find((l) => l.id === 'trace');
    const tags = [...new Set(trace.ranks.flatMap((r) => r.field ?? []))];
    expect(tags.length).toBeGreaterThan(3);
    for (const t of tags) expect(fieldTagLabel(t, web, 'trace'), t).toBe(fieldTagLabel(t, web));
  });
  it('正式資料：兩條譜系共用的標籤（例如 maze），各自有名稱時各顯示各的', async () => {
    const { loadDir: ld, WEB_DATA_DIR } = await import('./load-fixture.js');
    const web = ld(WEB_DATA_DIR);
    const own = (id, tag) => web.lineages.find((l) => l.id === id)?.ranks.map((r) => r.field_labels?.[tag]).find((x) => typeof x === 'string' && x !== '');
    const shared = [];
    for (const l of web.lineages) for (const r of l.ranks) for (const t of Object.keys(r.field_labels ?? {})) shared.push([l.id, t]);
    const pairs = shared.filter(([id, t]) => shared.some(([id2, t2]) => t2 === t && id2 !== id && own(id2, t) !== own(id, t)));
    expect(pairs.length).toBeGreaterThan(0);
    for (const [id, t] of pairs) expect(fieldTagLabel(t, web, id), `${id} ${t}`).toBe(own(id, t));
  });
});

describe('探索標籤的名稱只看主角實際學過的區間（learned 的 from～to，和引擎的 reachedRanksOf、入門感官同一套判斷）', () => {
  // x、y 同時有 q：x 在階 8，y 在階 5；w 的 force 在階 8、7 各有名稱
  const d = { lineages: [
    { id: 'x', ranks: [{ rank: 9, field: ['p'], field_labels: { p: '甲' } }, { rank: 8, field: ['q'], field_labels: { q: '甲八' } }, { rank: 7, field: [] }] },
    { id: 'y', ranks: [{ rank: 9, field: ['r'], field_labels: { r: '乙' } }, { rank: 6, field: [] }, { rank: 5, field: ['q'], field_labels: { q: '乙五' } }] },
    { id: 'w', ranks: [{ rank: 9, field: ['dk'], field_labels: { dk: '丙' } }, { rank: 8, field: ['fc'], field_labels: { fc: '丙八' } }, { rank: 7, field: ['fc'], field_labels: { fc: '丙七' } }, { rank: 6, field: [] }] },
  ] };
  it('學過的譜系在沒學到的階才有這個標籤：不算它給的', () => {
    // x 學到 7（拿到 q），交織成 y 階 6（y 的 q 在階 5，還沒到）
    const s6 = { lineage: { id: 'y', rank: 6, learned: [{ id: 'x', from: 9, to: 7 }, { id: 'y', from: 6, to: 6 }] } };
    expect(tagSourceLineage('q', s6, d)).toBe('x');
    expect(heroTagLabel('q', s6, d)).toBe('甲八');
    // y 晉升到 5 之後換成 y 給的
    const s5 = { lineage: { id: 'y', rank: 5, learned: [{ id: 'x', from: 9, to: 7 }, { id: 'y', from: 6, to: 5 }] } };
    expect(tagSourceLineage('q', s5, d)).toBe('y');
    expect(heroTagLabel('q', s5, d)).toBe('乙五');
    // x 只學到 9（q 在階 8 沒學到）：沒有人給，退回目前譜系
    const s9 = { lineage: { id: 'y', rank: 6, learned: [{ id: 'x', from: 9, to: 9 }, { id: 'y', from: 6, to: 6 }] } };
    expect(tagSourceLineage('q', s9, d)).toBe('y');
  });
  it('入門感官：起點不是讀痕者、交織過的主角，新譜系階 9 的標籤算那條譜系給的，名稱用階 9 的', () => {
    const s = { lineage: { id: 'y', rank: 6, learned: [{ id: 'x', from: 9, to: 7 }, { id: 'y', from: 6, to: 6 }] } };
    expect(tagSourceLineage('r', s, d)).toBe('y');
    expect(heroTagLabel('r', s, d)).toBe('乙');
    // 起點是讀痕者時沒有入門感官
    const t = { lineages: [{ id: 'trace', ranks: [{ rank: 9, field: ['p'] }, { rank: 8, field: [] }] }, d.lineages[1]] };
    const st = { lineage: { id: 'y', rank: 6, learned: [{ id: 'trace', from: 9, to: 8 }, { id: 'y', from: 6, to: 6 }] } };
    expect(tagSourceLineage('r', st, t)).toBe('y'); // 沒有人給，退回目前譜系
    expect(heroTagLabel('r', st, t)).toBe('乙'); // 退回那條譜系的名稱
  });
  it('同一條譜系同一個標籤在兩階各有名稱：取已到達的最高階', () => {
    expect(heroTagLabel('fc', { lineage: { id: 'w', rank: 8 } }, d)).toBe('丙八');
    expect(heroTagLabel('fc', { lineage: { id: 'w', rank: 7 } }, d)).toBe('丙七');
    expect(heroTagLabel('fc', { lineage: { id: 'w', rank: 6, learned: [{ id: 'w', from: 9, to: 6 }] } }, d)).toBe('丙七');
    expect(fieldTagLabel('fc', d, 'w')).toBe('丙八'); // 不看階位時照舊取第一個
  });
  it('晉升演出：先用那一階自己的名稱，再用那條譜系的，最後退回全域', () => {
    const fx = (lineage, rank) => promotionFxView({ pending: [], collapse: 0 }, { pending: [{ type: 'promoted', lineage, rank }], collapse: 0 }, d).abilities;
    expect(fx('w', 7)).toEqual(['丙七']);
    expect(fx('w', 8)).toEqual(['丙八']);
    const noOwn = { lineages: [d.lineages[2], { id: 'v', ranks: [{ rank: 9, field: ['fc'] }] }] };
    const fx2 = promotionFxView({ pending: [], collapse: 0 }, { pending: [{ type: 'promoted', lineage: 'v', rank: 9 }], collapse: 0 }, noOwn).abilities;
    expect(fx2).toEqual(['丙八']);
  });
  it('learned 畸形時和引擎一致：不是陣列 → 當成目前譜系 9～目前階位；learned[0] 不是物件 → 沒有入門感官；最後一段照 learned 的 to，不看 lineage.rank', async () => {
    const { reachedRanksOf } = await import('../../web/src/core/stats.js');
    const { lineageFieldTags } = await import('../../web/src/core/state.js');
    // 不是陣列：和沒有 learned 一樣
    const bad = { lineage: { id: 'w', rank: 7, learned: 'oops' } };
    expect(reachedRanksOf(bad.lineage, d).map((r) => r.rank)).toEqual([9, 8, 7]);
    expect(heroTagLabel('fc', bad, d)).toBe('丙七');
    // learned[0] 不是物件：引擎不給入門感官（不是先濾掉再判斷）。r 在 y 階 9（入門感官）與 x 階 8 都有，各自的名稱不同
    const dr = { lineages: [{ id: 'x', ranks: [{ rank: 9, field: ['p'] }, { rank: 8, field: ['r'], field_labels: { r: '甲r' } }, { rank: 7, field: [] }] }, d.lineages[1]] };
    const holed = { lineage: { id: 'y', rank: 6, learned: [null, { id: 'x', from: 9, to: 7 }, { id: 'y', from: 6, to: 6 }] } };
    expect(lineageFieldTags(holed, dr)).toContain('r'); // x 階 8 給的
    expect(heroTagLabel('r', holed, dr)).toBe('甲r');
    const ok = { lineage: { id: 'y', rank: 6, learned: [{ id: 'x', from: 9, to: 7 }, { id: 'y', from: 6, to: 6 }] } };
    expect(heroTagLabel('r', ok, dr)).toBe('乙'); // 對照：正常的 learned 有入門感官，目前譜系優先
    // 只有一段、起點不是讀痕者：沒有入門感官
    expect(heroTagLabel('r', { lineage: { id: 'x', rank: 7, learned: [{ id: 'x', from: 9, to: 7 }] } }, dr)).toBe('甲r');
    // 最後一段的 to 落後 lineage.rank：照 learned（和 reachedRanksOf 一樣只算到階 8）
    const lag = { lineage: { id: 'w', rank: 7, learned: [{ id: 'w', from: 9, to: 8 }] } };
    expect(reachedRanksOf(lag.lineage, d).map((r) => r.rank)).toEqual([9, 8]);
    expect(heroTagLabel('fc', lag, d)).toBe('丙八');
    // 段落不是物件、id 不是字串：略過，不丟錯
    expect(heroTagLabel('fc', { lineage: { id: 'w', rank: 7, learned: [7, { id: 3 }, { id: 'w', from: 9, to: 7 }] } }, d)).toBe('丙七');
  });
  it('晉升演出：晉升前已經有這個標籤、只是名稱變了 → 寫成「進一步成為」，不寫成獲得新能力；名稱沒變或新的標籤照舊', () => {
    const before = { lineage: { id: 'w', rank: 8, learned: [{ id: 'w', from: 9, to: 8 }] }, pending: [], collapse: 0 };
    const after = { lineage: { id: 'w', rank: 7, learned: [{ id: 'w', from: 9, to: 7 }] }, pending: [{ type: 'promoted', lineage: 'w', rank: 7 }], collapse: 0 };
    const v = promotionFxView(before, after, d);
    expect(v.abilities).toEqual(['丙七']);
    expect(v.lines).toEqual(['【丙八】進一步成為【丙七】']);
    // 名稱相同的重複標籤：照舊
    const same = { lineages: [{ id: 'w', ranks: [{ rank: 9, field: [] }, { rank: 8, field: ['fc'], field_labels: { fc: '同' } }, { rank: 7, field: ['fc', 'nw'], field_labels: { fc: '同', nw: '新' } }] }] };
    expect(promotionFxView(before, after, same).lines).toEqual(['獲得探索能力【同】', '獲得探索能力【新】']);
    // 晉升前沒有這個標籤（還沒有譜系的狀態）：照舊
    expect(promotionFxView({ pending: [], collapse: 0 }, after, d).lines).toEqual(['獲得探索能力【丙七】']);
  });
  it('晉升演出的換名用和畫面同一套規則：低階再列同一個標籤但沒有名稱時，不會倒退成較高階的舊名稱', () => {
    // 階 8 叫【甲】、階 7 叫【乙】、階 5 再列一次但沒有名稱：畫面在階 5 仍然是【乙】
    const g = { lineages: [{ id: 'g', ranks: [{ rank: 9, field: [] }, { rank: 8, field: ['t'], field_labels: { t: '甲' } }, { rank: 7, field: ['t'], field_labels: { t: '乙' } }, { rank: 6, field: [] }, { rank: 5, field: ['t'] }] }] };
    const st = (rank, pending = []) => ({ lineage: { id: 'g', rank, learned: [{ id: 'g', from: 9, to: rank }] }, pending, collapse: 0 });
    expect(heroTagLabel('t', st(5), g)).toBe('乙');
    const v = promotionFxView(st(6), st(5, [{ type: 'promoted', lineage: 'g', rank: 5 }]), g);
    expect(v.lines.join('\n')).not.toMatch(/進一步成為【甲】/);
    expect(v.lines.join('\n')).not.toMatch(/【甲】/);
    expect(v.abilities).toEqual(['乙']);
    // 階 8 → 7 照舊是換名
    expect(promotionFxView(st(8), st(7, [{ type: 'promoted', lineage: 'g', rank: 7 }]), g).lines).toEqual(['【甲】進一步成為【乙】']);
  });
  it('晉升演出（正式資料）：同一條譜系相鄰兩階對同一個標籤各給一個名稱的地方，寫成「進一步成為」；讀痕者每一階的演出和舊規則逐字相同', async () => {
    const { loadDir: ld, WEB_DATA_DIR } = await import('./load-fixture.js');
    const web = ld(WEB_DATA_DIR);
    const prom = (id, from, to, learned) => promotionFxView(
      { lineage: { id, rank: from, ...(learned ? { learned: [{ id, from: 9, to: from }] } : {}) }, pending: [], collapse: 0 },
      { lineage: { id, rank: to, ...(learned ? { learned: [{ id, from: 9, to }] } : {}) }, pending: [{ type: 'promoted', lineage: id, rank: to }], collapse: 0 }, web);
    // 從資料找：r＋1 階與 r 階都有這個標籤、名稱不同
    const renames = web.lineages.flatMap((l) => l.ranks.flatMap((r) => (r.field ?? []).map((t) => {
      const up = l.ranks.find((x) => x.rank === r.rank + 1);
      const a = up?.field_labels?.[t]; const b = r.field_labels?.[t];
      return (up?.field ?? []).includes(t) && typeof a === 'string' && typeof b === 'string' && a !== b ? { id: l.id, rank: r.rank, a, b } : null;
    }).filter(Boolean)));
    expect(renames.length).toBeGreaterThan(0);
    for (const x of renames) {
      const lines = prom(x.id, x.rank + 1, x.rank, true).lines;
      expect(lines, `${x.id} ${x.rank}`).toContain(`【${x.a}】進一步成為【${x.b}】`);
      expect(lines, `${x.id} ${x.rank}`).not.toContain(`獲得探索能力【${x.b}】`);
    }
    const trace = web.lineages.find((l) => l.id === 'trace');
    let n = 0;
    for (const r of trace.ranks.filter((x) => x.rank <= 8)) {
      // 舊規則：這一階的每個標籤都寫「獲得探索能力」、每個技能寫「新技能」
      const old = [...(r.field ?? []).map((t) => `獲得探索能力【${r.field_labels?.[t] ?? fieldTagLabel(t, web, 'trace')}】`), ...(r.skills ?? []).map((sid) => `新技能：${web.skills.find((s) => s.id === sid)?.name ?? sid}`)];
      for (const learned of [true, false]) { expect(prom('trace', r.rank + 1, r.rank, learned).lines, `trace ${r.rank}`).toEqual(old); n++; }
    }
    expect(n).toBe(16);
  });
  it('反向：讀痕者排在最後時，指定讀痕者仍然是讀痕者自己的名稱', async () => {
    const fake = { lineages: [{ id: 'o', ranks: [{ rank: 9, field: ['k'], field_labels: { k: '他' } }] }, { id: 'trace', ranks: [{ rank: 9, field: ['k'], field_labels: { k: '回' } }] }] };
    expect(fieldTagLabel('k', fake, 'trace')).toBe('回');
    expect(heroTagLabel('k', { lineage: { id: 'trace', rank: 9 } }, fake)).toBe('回');
    expect(fieldTagLabel('k', fake)).toBe('他');
    const { loadDir: ld, WEB_DATA_DIR } = await import('./load-fixture.js');
    const web = ld(WEB_DATA_DIR);
    const last = { ...web, lineages: [...web.lineages.filter((l) => l.id !== 'trace'), web.lineages.find((l) => l.id === 'trace')] };
    const trace = last.lineages.at(-1);
    for (const r of trace.ranks) for (const t of r.field ?? []) {
      const own = r.field_labels?.[t];
      if (typeof own !== 'string') continue;
      expect(fieldTagLabel(t, last, 'trace'), t).toBe(own);
      expect(heroTagLabel(t, { lineage: { id: 'trace', rank: r.rank } }, last), t).toBe(own);
    }
  });
  it('正式資料：只學讀痕者時（每一階、有沒有 learned），調查鍵、解鎖提示、晉升演出的名稱都和照譜系順序查的舊規則相同', async () => {
    const { loadDir: ld, WEB_DATA_DIR } = await import('./load-fixture.js');
    const web = ld(WEB_DATA_DIR);
    const { abilityButtonLabel } = await import('../../web/src/ui/hud.js');
    const trace = web.lineages.find((l) => l.id === 'trace');
    const tags = [...new Set([...trace.ranks.flatMap((r) => r.field ?? []), ...web.lineages.flatMap((l) => l.ranks.flatMap((r) => r.field ?? []))])];
    let n = 0;
    for (const r of trace.ranks) {
      for (const lineage of [{ id: 'trace', rank: r.rank }, { id: 'trace', rank: r.rank, learned: [{ id: 'trace', from: 9, to: r.rank }] }]) {
        const st = { lineage };
        for (const t of tags) { expect(heroTagLabel(t, st, web), `${r.rank} ${t}`).toBe(fieldTagLabel(t, web)); n++; }
        expect(abilityButtonLabel({ free: true, tag: 'trace' }, web, st)).toBe(abilityButtonLabel({ free: true, tag: 'trace' }, web));
      }
      const fx = promotionFxView({ pending: [], collapse: 0 }, { pending: [{ type: 'promoted', lineage: 'trace', rank: r.rank }], collapse: 0 }, web);
      expect(fx.abilities).toEqual((r.field ?? []).map((t) => fieldTagLabel(t, web)));
    }
    expect(n).toBeGreaterThan(50);
  });
});
