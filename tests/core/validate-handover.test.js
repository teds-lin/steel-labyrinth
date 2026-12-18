// validate.js：跨部交接（begin_part）——位置、分段的免費可達性、交接之後讀到前一部的旗標與道具、夢客重新定義、once 交換。
// 全部用假章節、假 id。
import { describe, it, expect } from 'vitest';
import { validateBundle } from '../../web/src/core/validate.js';

const one = (id, text, extra = {}) => ({ id, start: 'n1', nodes: [{ id: 'n1', text, next: 'END', ...extra }] });
const room = (id, extra = {}) => ({ id, name: id, tiles: ['....'], legend: { '.': 'floor' }, spawns: [{ id: 'default', x: 0, y: 0 }], ...extra });
const POTION = () => ({ materials: [{ item: 'ash', count: 1 }], resonance: 1, forced_collapse: 40 });
const BP = (extra = {}) => ({ begin_part: { id: 'pb', keep_flags: ['pa_end_good'], keep_items: [], ...extra } });
const guestDef = (id, extra = {}) => ({ id, name: id, scripted: { greeting: ['嗨'], fallback: ['嗯'], quota: ['先這樣'], filtered: ['當我沒說'], not_open: ['（未開放）'] }, ...extra });

function fixture() {
  return {
    manifest: { chapters: ['pa_end', 'pb_c1'], start: { map: 'office', spawn: 'default', dialogue: 'dlg_start' } },
    tiles: [{ id: 'floor', solid: false }],
    items: [
      { id: 'old_key', name: '舊鑰匙' }, { id: 'new_key', name: '新鑰匙' }, { id: 'ash', name: '灰' },
      { id: 'tonic', name: '補藥', target: 'ally', battle_effects: [{ type: 'heal', amount: 10 }] },
    ],
    lineages: [{ id: 'trace', ranks: [{ rank: 9, name: '甲', field: ['trace'] }, { rank: 8, name: '乙', potion: POTION() }], resonance_events: ['ev'] }],
    maps: [
      room('office'),
      room('office2', { objects: [{ id: 'desk', x: 1, y: 0, solid: true, look: 'dlg_desk' }] }),
      room('vault', { objects: [{ id: 'door', x: 1, y: 0, solid: true, look: 'dlg_vdoor', lock: { flag: 'vault_open', fallback: 'item:new_key', locked: 'dlg_vdoor' } }] }),
    ],
    story: [
      {
        id: 'pa_end', title: '前一部終章', end_screen: { title: '完', subtitle: '待續', continue: { map: 'office2', spawn: 'default', dialogue: 'dlg_open' } },
        guests: [guestDef('gx', { trades: [{ id: 'swap_a', label: '換', give: [{ item: 'tonic', count: 1 }], get: [{ item: 'ash', count: 1 }], once: true }] })],
        dialogues: [
          one('dlg_start', '醒來。', { effects: [{ set_lineage: { id: 'trace', rank: 9 } }, { set_flag: 'pa_secret' }, { set_flag: 'pa_end_good' }, { give_item: 'old_key' }, { give_item: 'tonic' }, { resonance: 'ev' }, { chapter_end: 'pa_end' }] }),
        ],
      },
      {
        id: 'pb_c1', title: '下一部第一章', end_screen: { title: '完', subtitle: '待續' },
        dialogues: [
          { id: 'dlg_open', start: 'n1', nodes: [
            { id: 'n1', text: '多年以後。', branches: [{ if: { flag: 'pa_secret' }, next: 'n2' }], next: 'n2' }, // begin_part 之前讀舊旗標：可以
            { id: 'n2', text: '開始。', effects: [BP(), { mark_playtime_base: true }], next: 'END' },
          ] },
          one('dlg_desk', '桌上有一把鑰匙。', { effects: [{ give_item: 'new_key' }, { give_item: 'ash' }, { goto: { map: 'vault', spawn: 'default' } }] }),
          one('dlg_vdoor', '金庫的門。'),
        ],
      },
    ],
  };
}
const story = (b, id) => b.story.find((s) => s.id === id);
const dlg = (b, id) => b.story.flatMap((s) => s.dialogues).find((d) => d.id === id);
const errsOf = (b) => validateBundle(b);
const expectError = (b, re) => {
  const errs = errsOf(b);
  expect(errs.some((e) => re.test(e)), `預期有錯誤符合 ${re}，實際：\n${errs.join('\n')}`).toBe(true);
};
const expectOk = (b) => expect(errsOf(b)).toEqual([]);

describe('validate：跨部交接（begin_part）', () => {
  it('合法的資料沒有錯誤', () => expectOk(fixture()));

  it('只能放在對話節點的 effects：選項、道具 → 報錯', () => {
    const b = fixture();
    dlg(b, 'dlg_desk').nodes[0].choices = [{ text: '拿', effects: [BP({ id: 'pz' })], next: 'END' }];
    expectError(b, /begin_part 只能放在對話節點的 effects/);
    const b2 = fixture();
    b2.items.push({ id: 'odd', name: '怪東西', field_effects: [BP({ id: 'pz' })] });
    expectError(b2, /begin_part 只能放在對話節點的 effects/);
  });

  it('只能放在開場對話、要在每條路徑上、之後不可以繞回前面', () => {
    const b = fixture();
    dlg(b, 'dlg_desk').nodes[0].effects.push(BP({ id: 'pz' }));
    expectError(b, /begin_part 只能放在每一部的開場對話/);
    const b2 = fixture();
    dlg(b2, 'dlg_open').nodes[0].branches = [{ if: { flag: 'pa_secret' }, next: 'END' }];
    expectError(b2, /不經過 begin_part 就結束的路徑/);
    const b3 = fixture();
    dlg(b3, 'dlg_open').nodes[1].next = 'n1';
    expectError(b3, /begin_part 之後的節點會繞回前面/);
  });

  it('同一個 id 出現在兩段開場（依條件分流）：保留清單要一致', () => {
    const b = fixture();
    story(b, 'pa_end').end_screen.continue.alt = [{ if: { flag: 'pa_end_good' }, map: 'office2', spawn: 'default', dialogue: 'dlg_open_b' }]; // 分流讀保留下來的旗標
    story(b, 'pb_c1').dialogues.push(one('dlg_open_b', '另一條路。', { effects: [BP()] }));
    expectOk(b);
    dlg(b, 'dlg_open_b').nodes[0].effects = [BP({ keep_flags: ['pa_end_good', 'pa_secret'] })];
    expectError(b, /keep_flags／keep_items 不一致/);
  });

  it('keep_flags 在交接之前從來沒被設過 → 打錯字', () => {
    const b = fixture();
    dlg(b, 'dlg_open').nodes[1].effects[0] = BP({ keep_flags: ['pa_end_good', 'pa_end_godo'] });
    expectError(b, /keep_flags「pa_end_godo」在交接時從來沒有被設過/);
  });

  it('keep_items 引用不存在的道具 → 報錯', () => {
    const b = fixture();
    dlg(b, 'dlg_open').nodes[1].effects[0] = BP({ keep_items: ['ghost'] });
    expectError(b, /keep_items 引用不存在的道具「ghost」/);
  });

  it('交接之後讀到清掉的舊旗標（flag、not_flag）→ 報錯；保留的、交接之前的讀取不算', () => {
    const b = fixture();
    dlg(b, 'dlg_desk').nodes[0].branches = [{ if: { flag: 'pa_secret' }, next: 'END' }];
    expectError(b, /交接（begin_part「pb」）之後讀到前一部的旗標「pa_secret」/);
    const b2 = fixture();
    dlg(b2, 'dlg_desk').nodes[0].branches = [{ if: { not_flag: 'pa_secret' }, next: 'END' }];
    expectError(b2, /讀到前一部的旗標「pa_secret」/);
    const b3 = fixture();
    dlg(b3, 'dlg_desk').nodes[0].branches = [{ if: { flag: 'pa_end_good' }, next: 'END' }];
    expectOk(b3);
  });

  it('交接之後讀到清掉的舊道具 → 報錯；有效果的消耗品照留不算', () => {
    const b = fixture();
    dlg(b, 'dlg_desk').nodes[0].branches = [{ if: { item: 'old_key' }, next: 'END' }];
    expectError(b, /讀到前一部的道具「old_key」/);
    const b2 = fixture();
    dlg(b2, 'dlg_desk').nodes[0].branches = [{ if: { item: 'tonic' }, next: 'END' }];
    expectOk(b2);
  });

  it('後一部的地圖不在第一段：鎖的 fallback 只有前一部拿得到 → 報錯', () => {
    const b = fixture();
    b.maps.find((m) => m.id === 'vault').objects[0].lock.fallback = 'item:old_key';
    expectError(b, /跨部交接（begin_part「pb」）之後解不開：lock.fallback 道具「old_key」/);
    b.story[1].dialogues[0].nodes[1].effects[0] = BP({ keep_items: ['old_key'] });
    expectOk(b);
  });

  it('後一部要晉升的材料只有前一部拿得到 → 報錯；列進 keep_items 就可以', () => {
    const b = fixture();
    dlg(b, 'dlg_desk').nodes[0].effects = dlg(b, 'dlg_desk').nodes[0].effects.filter((e) => !e.give_item || e.give_item !== 'ash');
    dlg(b, 'dlg_start').nodes[0].effects.push({ give_item: 'ash' });
    expectError(b, /跨部交接（begin_part「pb」）之後，譜系「trace」rank 8 的 potion 材料「ash」在這一段拿不到/);
    dlg(b, 'dlg_open').nodes[1].effects[0] = BP({ keep_items: ['ash'] });
    expectOk(b);
  });

  it('起點的開場對話含 begin_part：起點預設的旗標要都在 keep_flags 裡', () => {
    const b = fixture();
    b.manifest.alt_starts = [{ id: 'pb', label: '從下一部開始', chapter: 'pb_c1', map: 'office2', spawn: 'default', dialogue: 'dlg_open', state: { lineage: { id: 'trace', rank: 9 }, flags: { pa_end_good: true, pb_new_game: true }, chapter_done: ['pa_end'] } }];
    expectError(b, /起點預設的旗標 pb_new_game 不在 keep_flags 裡/);
    dlg(b, 'dlg_open').nodes[1].effects[0] = BP({ keep_flags: ['pa_end_good', 'pb_new_game'] });
    expectOk(b);
  });

  it('交接之前定義的夢客、之後又用到：要在交接那一章重新定義', () => {
    const b = fixture();
    dlg(b, 'dlg_desk').nodes[0].effects.push({ open_chat: 'gx' });
    expectError(b, /夢客「gx」在跨部交接（begin_part「pb」）之後用到時，會找到交接之前的定義/);
    story(b, 'pb_c1').guests = [guestDef('gx')];
    expectOk(b);
  });

  it('交接之後的 once 交換不可以沿用交接之前的 id', () => {
    const b = fixture();
    story(b, 'pb_c1').guests = [guestDef('gx', { trades: [{ id: 'swap_a', label: '換', give: [{ item: 'tonic', count: 1 }], get: [{ item: 'ash', count: 1 }], once: true }] })];
    expectError(b, /once 交換的 id 和跨部交接之前的重複/);
    story(b, 'pb_c1').guests[0].trades[0].id = 'swap_b';
    expectOk(b);
  });
});

describe('reachability：匯出的可達性分析', async () => {
  const { reachability } = await import('../../web/src/core/validate.js');
  it('分段結果：後一部的地圖只在交接之後的段落', () => {
    const r = reachability(fixture());
    expect(r.maps1.has('office2')).toBe(false);
    expect(r.segments).toHaveLength(1);
    expect(r.segments[0].id).toBe('pb');
    expect([...r.segments[0].maps].sort()).toEqual(['office2', 'vault']);
    expect(r.segments[0].startFlags.has('pa_secret')).toBe(false);
    expect(r.segments[0].startFlags.has('pa_end_good')).toBe(true);
  });
});

describe('從這一部開始的存檔與參考路線：交接之後的旗標一致', async () => {
  const { applyEffect } = await import('../../web/src/core/effects.js');
  it('參考路線清理後的旗標，扣掉起點專用的旗標，等於起點清理後的旗標', () => {
    const bp = { begin_part: { id: 'pb', keep_flags: ['pa_end_good', 'pb_new_game'], keep_items: [] } };
    const data = { items: [] };
    const route = applyEffect(bp, { flags: { pa_end_good: true, pa_secret: true, 'enter:office': true }, items: {} }, data); // 參考路線：前一部走完
    const fresh = applyEffect(bp, { flags: { pa_end_good: true, pb_new_game: true }, items: {} }, data); // 從這一部開始的預設存檔
    const startOnly = new Set(['pb_new_game']);
    const strip = (f) => Object.keys(f).filter((k) => !startOnly.has(k)).sort();
    expect(strip(route.flags)).toEqual(strip(fresh.flags));
  });
});

describe('validate：跨部交接（審查後補的規則）', () => {
  it('begin_part 之前放對話結束後才處理的效果（goto 等）→ 報錯', () => {
    const b = fixture();
    dlg(b, 'dlg_open').nodes[0].effects = [{ goto: { map: 'vault', spawn: 'default' } }];
    expectError(b, /begin_part 之前有對話結束後才處理的效果（goto）/);
  });
  it('開場地圖有 on_enter → 報錯', () => {
    const b = fixture();
    b.maps.find((m) => m.id === 'office2').on_enter = 'dlg_vdoor';
    expectError(b, /開場地圖「office2」有 on_enter/);
  });
  it('含 begin_part 的開場對話被物件的 look 引用 → 報錯', () => {
    const b = fixture();
    b.maps.find((m) => m.id === 'office').objects = [{ id: 'note', x: 1, y: 0, solid: true, look: 'dlg_open' }];
    expectError(b, /只能從開場進入，不可以被其他地方引用/);
  });
  it('同一個章末的開場分流有一條沒放 begin_part → 報錯', () => {
    const b = fixture();
    story(b, 'pa_end').end_screen.continue.alt = [{ if: { flag: 'pa_secret' }, map: 'office2', spawn: 'default', dialogue: 'dlg_open_b' }];
    story(b, 'pb_c1').dialogues.push(one('dlg_open_b', '另一條路。'));
    expectError(b, /開場分流有的有 begin_part、有的沒有/);
  });
  it('同一個 id 用在好幾章的章末開場 → 報錯', () => {
    const b = fixture();
    b.manifest.chapters.push('pc_c1');
    story(b, 'pb_c1').end_screen.continue = { map: 'office', spawn: 'default', dialogue: 'dlg_open_c' };
    story(b, 'pb_c1').dialogues.push(one('dlg_desk2', '…', { effects: [{ chapter_end: 'pb_c1' }] }));
    dlg(b, 'dlg_desk').nodes[0].effects.push({ goto: { map: 'office2', spawn: 'default', dialogue: 'dlg_desk2' } });
    b.story.push({ id: 'pc_c1', title: '再下一部', end_screen: { title: '完', subtitle: '待續' }, dialogues: [one('dlg_open_c', '又過了好久。', { effects: [BP()] })] });
    expectError(b, /begin_part「pb」用在多章的章末開場/);
  });
  it('交接之後在共用的地圖（前後兩部都到得了）讀到舊旗標 → 報錯；那張地圖有 on_enter 也報錯', () => {
    const b = fixture();
    b.maps.find((m) => m.id === 'office').objects = [{ id: 'lamp', x: 1, y: 0, solid: true, look: 'dlg_vdoor', if: { not_flag: 'pa_secret' } }];
    dlg(b, 'dlg_desk').nodes[0].effects.push({ goto: { map: 'office', spawn: 'default' } });
    expectError(b, /maps\/office.json objects\[0\]：跨部交接（begin_part「pb」）之後讀到前一部的旗標「pa_secret」/);
    const b2 = fixture();
    b2.maps.find((m) => m.id === 'office').on_enter = 'dlg_vdoor';
    dlg(b2, 'dlg_desk').nodes[0].effects.push({ goto: { map: 'office', spawn: 'default' } });
    expectError(b2, /maps\/office.json：跨部交接（begin_part「pb」）前後都到得了，但有 on_enter/);
  });
  it('第三部以後：讀到第二部清掉的旗標也抓得到；keep_flags 只看交接當下', () => {
    const b = fixture();
    b.manifest.chapters.push('pc_c1');
    story(b, 'pb_c1').end_screen.continue = { map: 'office', spawn: 'default', dialogue: 'dlg_open_c' };
    story(b, 'pb_c1').dialogues.push(one('dlg_desk2', '…', { effects: [{ set_flag: 'pb_secret' }, { chapter_end: 'pb_c1' }] }));
    dlg(b, 'dlg_desk').nodes[0].effects.push({ goto: { map: 'office2', spawn: 'default', dialogue: 'dlg_desk2' } });
    b.story.push({ id: 'pc_c1', title: '再下一部', end_screen: { title: '完', subtitle: '待續' }, dialogues: [
      { id: 'dlg_open_c', start: 'n1', nodes: [{ id: 'n1', text: '又過了好久。', effects: [{ begin_part: { id: 'pc', keep_flags: [], keep_items: [] } }], branches: [{ if: { flag: 'pb_secret' }, next: 'END' }], next: 'END' }] },
    ] });
    expectError(b, /交接（begin_part「pc」）之後讀到前一部的旗標「pb_secret」/);
    dlg(b, 'dlg_open').nodes[1].effects[0] = BP({ keep_flags: ['pa_end_good', 'pb_secret'] }); // pb_secret 是交接之後才設的
    expectError(b, /keep_flags「pb_secret」在交接時從來沒有被設過/);
  });
  it('交接之後才交織的譜系：之後的晉升材料只有前一部拿得到 → 報錯', () => {
    const b = fixture();
    b.lineages[0].ranks[1].potion.materials = [{ item: 'tonic', count: 1 }]; // trace 8 的材料是消耗品，交接照留
    b.lineages.push({ id: 'dream', source: 's', ranks: [{ rank: 9, name: '戊' }, { rank: 8, name: '丙', potion: { materials: [{ item: 'new_key', count: 1 }], resonance: 1, forced_collapse: 40 } }, { rank: 7, name: '丁', potion: { materials: [{ item: 'old_key', count: 1 }], resonance: 1, forced_collapse: 40 } }] });
    b.lineages[0].source = 's';
    b.lineages[0].weave_at = [8];
    const errs = errsOf(b).join('\n');
    expect(errs).not.toMatch(/dream」rank 7 的 potion 材料「old_key」在這一段拿不到/); // 還沒有任何地方交織 dream：不檢查
    dlg(b, 'dlg_desk').nodes[0].choices = [{ text: '交織', effects: [{ promote: { lineage: 'dream', rank: 8, weave: true } }], next: 'END' }, { text: '不要', next: 'END' }];
    delete dlg(b, 'dlg_desk').nodes[0].next;
    expectError(b, /跨部交接（begin_part「pb」）之後，譜系「dream」rank 7 的 potion 材料「old_key」在這一段拿不到/);
  });
  it('交接之前沒有譜系、交接之後才 set_lineage：探索標籤照樣算（不誤報）', () => {
    const b = fixture();
    dlg(b, 'dlg_start').nodes[0].effects = dlg(b, 'dlg_start').nodes[0].effects.filter((e) => !e.set_lineage);
    dlg(b, 'dlg_desk').nodes[0].effects.unshift({ set_lineage: { id: 'trace', rank: 9 } });
    const lock = b.maps.find((m) => m.id === 'vault').objects[0].lock;
    lock.solvable_by = ['trace'];
    lock.fallback = 'item:new_key';
    expect(errsOf(b).filter((e) => /解不開/.test(e))).toEqual([]);
  });
  it('夢客照執行時的規則：在第一次用到的章節重新定義就可以；交接之後的段落不算前一部的交換表', () => {
    const b = fixture();
    b.manifest.chapters.push('pb_c2');
    story(b, 'pb_c1').end_screen.continue = { map: 'office2', spawn: 'default', dialogue: 'dlg_c2' };
    dlg(b, 'dlg_desk').nodes[0].effects.push({ chapter_end: 'pb_c1' });
    b.story.push({ id: 'pb_c2', title: '下一部第二章', end_screen: { title: '完', subtitle: '待續' }, guests: [guestDef('gx')], dialogues: [one('dlg_c2', '第二章。', { effects: [{ open_chat: 'gx' }] })] });
    expectOk(b);
    const b2 = fixture();
    story(b2, 'pa_end').guests[0].trades.push({ id: 'swap_c', label: '換鑰匙', give: [{ item: 'tonic', count: 1 }], get: [{ item: 'new_key', count: 1 }] });
    story(b2, 'pb_c1').guests = [guestDef('gx', { trades: [] })];
    dlg(b2, 'dlg_desk').nodes[0].effects = [{ open_trade: 'gx' }, { goto: { map: 'vault', spawn: 'default' } }, { give_item: 'ash' }];
    expectError(b2, /交接（begin_part「pb」）之後解不開：lock.fallback 道具「new_key」/);
  });
  it('隊伍上限檢查：前一部的開場不會在後一部被當成重播（part_begun）', async () => {
    const { partyOverflow } = await import('../../web/src/core/party-flow.js');
    expect(partyOverflow(fixture())).toBeNull();
  });
});

describe('validate：跨部交接（第二輪審查補的規則）', () => {
  const threeParts = (b) => { // 再接一部：pb_c1 的章末接到 pc_c1 的開場（begin_part pc）
    b.manifest.chapters.push('pc_c1');
    story(b, 'pb_c1').end_screen.continue = { map: 'office', spawn: 'default', dialogue: 'dlg_open_c' };
    dlg(b, 'dlg_desk').nodes[0].effects.push({ chapter_end: 'pb_c1' });
    b.story.push({ id: 'pc_c1', title: '再下一部', end_screen: { title: '完', subtitle: '待續' }, dialogues: [{ id: 'dlg_open_c', start: 'n1', nodes: [{ id: 'n1', text: '又過了好久。', effects: [{ begin_part: { id: 'pc', keep_flags: [], keep_items: [] } }], next: 'END' }] }] });
    return b;
  };
  it('花殘響才設得到的旗標：keep_flags 可以列；交接之後讀它（沒列）要報錯', () => {
    const b = fixture();
    dlg(b, 'dlg_start').nodes[0].choices = [{ text: '回溯', if: { echo_gte: 1 }, effects: [{ use_echo: true }, { set_flag: 'pa_echo_truth' }], next: 'END' }, { text: '不要', next: 'END' }];
    delete dlg(b, 'dlg_start').nodes[0].next;
    dlg(b, 'dlg_desk').nodes[0].branches = [{ if: { flag: 'pa_echo_truth' }, next: 'END' }];
    expectError(b, /讀到前一部的旗標「pa_echo_truth」/);
    dlg(b, 'dlg_open').nodes[1].effects[0] = BP({ keep_flags: ['pa_end_good', 'pa_echo_truth'] });
    expectOk(b);
  });
  it('開場分流沒寫 dialogue 的那一條：要有開場對話與同一個 begin_part', () => {
    const b = fixture();
    story(b, 'pa_end').end_screen.continue.alt = [{ if: { flag: 'pa_secret' }, map: 'office2', spawn: 'default' }];
    expectError(b, /沒有開場對話/);
  });
  it('同一段含 begin_part 的開場被兩章的章末引用 → 報錯', () => {
    const b = fixture();
    b.manifest.chapters.unshift('pa_mid');
    b.story.unshift({ id: 'pa_mid', title: '前一部中段', end_screen: { title: '完', subtitle: '待續', continue: { map: 'office2', spawn: 'default', dialogue: 'dlg_open' } }, dialogues: [] });
    expectError(b, /被好多章的章末引用/);
  });
  it('第一次交接的檢查只到第二次交接之前（不誤報）；第三部讀第一部的舊旗標照樣抓得到', () => {
    const b = threeParts(fixture());
    dlg(b, 'dlg_open_c').nodes[0].effects.push({ set_flag: 'pa_secret' });
    dlg(b, 'dlg_open_c').nodes.push({ id: 'n2', text: '…', branches: [{ if: { flag: 'pa_secret' }, next: 'END' }], next: 'END' });
    dlg(b, 'dlg_open_c').nodes[0].next = 'n2';
    expect(errsOf(b).filter((e) => /讀到前一部的旗標/.test(e))).toEqual([]);
    const b2 = threeParts(fixture());
    dlg(b2, 'dlg_open_c').nodes[0].branches = [{ if: { flag: 'pa_secret' }, next: 'END' }];
    expectError(b2, /交接（begin_part「pc」）之後讀到前一部的旗標「pa_secret」/);
  });
  it('validate 也保留前幾部的 part_begun（讀它不誤報）', () => {
    const b = threeParts(fixture());
    dlg(b, 'dlg_open_c').nodes[0].branches = [{ if: { flag: 'part_begun:pb' }, next: 'END' }];
    expect(errsOf(b).filter((e) => /part_begun/.test(e))).toEqual([]);
  });
  it('起點的開場就是交接：起點預設的劇情道具要在 keep_items 裡', () => {
    const b = fixture();
    b.manifest.alt_starts = [{ id: 'pb', label: '從下一部開始', chapter: 'pb_c1', map: 'office2', spawn: 'default', dialogue: 'dlg_open', state: { lineage: { id: 'trace', rank: 9 }, flags: { pa_end_good: true }, items: { old_key: 1 } } }];
    expectError(b, /起點預設的道具 old_key 不在 keep_items 裡/);
  });
  it('共用地圖的 once 觸發點：只在交接之後才成立的條件擋住的不報', () => {
    const b = fixture();
    dlg(b, 'dlg_open').nodes[1].effects.push({ set_flag: 'pb_started' });
    b.maps.find((m) => m.id === 'office').triggers = [{ id: 'tb', x: 1, y: 0, once: true, if: { flag: 'pb_started' }, dialogue: 'dlg_vdoor' }];
    dlg(b, 'dlg_desk').nodes[0].effects.push({ goto: { map: 'office', spawn: 'default' } });
    expect(errsOf(b).filter((e) => /once 觸發點/.test(e))).toEqual([]);
  });
  it('once 交換：交接之前不是 once 的同名交換不算重複', () => {
    const b = fixture();
    story(b, 'pa_end').guests[0].trades[0].once = false;
    story(b, 'pb_c1').guests = [guestDef('gx', { trades: [{ id: 'swap_a', label: '換', give: [{ item: 'tonic', count: 1 }], get: [{ item: 'ash', count: 1 }], once: true }] })];
    expect(errsOf(b).filter((e) => /once 交換的 id/.test(e))).toEqual([]);
  });
  it('前一部地圖的鎖設計成後一部回來才開得了：交接之後拿得到解法就算通過', () => {
    const b = fixture();
    b.maps.find((m) => m.id === 'office').objects = [{ id: 'safe', x: 1, y: 0, solid: true, look: 'dlg_vdoor', lock: { flag: 'safe_open', fallback: 'item:new_key', locked: 'dlg_vdoor' } }];
    dlg(b, 'dlg_desk').nodes[0].effects.push({ goto: { map: 'office', spawn: 'default' } });
    expect(errsOf(b).filter((e) => /safe|new_key/.test(e))).toEqual([]);
  });
  it('開場在 begin_part 之前轉存的摘要旗標，在第二段的初始世界裡；同一個節點 begin_part 之後的效果算第二段', async () => {
    const { reachability } = await import('../../web/src/core/validate.js');
    const b = fixture();
    dlg(b, 'dlg_open').nodes[0].effects = [{ set_flag: 'pb_from_good' }];
    dlg(b, 'dlg_open').nodes[1].effects = [{ set_flag: 'pb_pre' }, BP({ keep_flags: ['pa_end_good', 'pb_from_good', 'pb_pre'] }), { set_flag: 'pb_post' }];
    const r = reachability(b);
    expect(r.segments[0].startFlags.has('pb_from_good')).toBe(true);
    expect(r.segments[0].startFlags.has('pb_pre')).toBe(true);
    expect(r.segments[0].setFlags.has('pb_post')).toBe(true);
    expect(r.flagsBefore.has('pb_post')).toBe(false);
  });
  it('起點在交接之前、一路走到邊界：起點也產生交接之後的段落', async () => {
    const { reachability } = await import('../../web/src/core/validate.js');
    const b = fixture();
    b.manifest.alt_starts = [{ id: 'pa', label: '從前一部終章開始', chapter: 'pa_end', map: 'office', spawn: 'default', dialogue: 'dlg_start', state: {} }];
    const r = reachability(b);
    expect(r.alts[0].segments.map((sg) => sg.id)).toEqual(['pb']);
    expect(r.alts[0].maps.has('office2')).toBe(false);
  });
  it('隊伍上限：交接清掉前一部的旗標，後一部依舊旗標入隊的分支不會被當成可能', async () => {
    const { partyOverflow } = await import('../../web/src/core/party-flow.js');
    const b = fixture();
    b.characters = ['hero', 'ally_a', 'ally_b', 'ally_c'].map((id) => ({ id, name: id, base: { hp: 50, sp: 20, atk: 7, def: 5, spd: 10, will: 10, eva: 5 }, skills: [] }));
    dlg(b, 'dlg_start').nodes[0].effects.push({ join_party: 'ally_a' });
    dlg(b, 'dlg_desk').nodes[0].branches = [{ if: { flag: 'pa_secret' }, next: 'j' }];
    dlg(b, 'dlg_desk').nodes.push({ id: 'j', text: '…', effects: [{ join_party: 'ally_b' }, { join_party: 'ally_c' }], next: 'END' });
    expect(partyOverflow(b)).toBeNull();
    dlg(b, 'dlg_open').nodes[1].effects[0] = BP({ keep_flags: ['pa_end_good', 'pa_secret'] });
    expect(partyOverflow(b)).not.toBeNull();
  });
});

describe('validate：跨部交接（第三輪審查補的規則）', () => {
  const threeParts = (b) => {
    b.manifest.chapters.push('pc_c1');
    story(b, 'pb_c1').end_screen.continue = { map: 'office', spawn: 'default', dialogue: 'dlg_open_c' };
    dlg(b, 'dlg_desk').nodes[0].effects.push({ chapter_end: 'pb_c1' });
    b.story.push({ id: 'pc_c1', title: '再下一部', end_screen: { title: '完', subtitle: '待續' }, dialogues: [{ id: 'dlg_open_c', start: 'n1', nodes: [{ id: 'n1', text: '又過了好久。', effects: [{ begin_part: { id: 'pc', keep_flags: [], keep_items: ['ash'] } }], next: 'END' }] }] });
    return b;
  };
  it('開場在 begin_part 之前花殘響設的旗標、轉存的摘要旗標：keep_flags 可以列', () => {
    const b = fixture();
    dlg(b, 'dlg_open').nodes[0] = { id: 'n1', text: '多年以後。', choices: [{ text: '回想', if: { echo_gte: 1 }, effects: [{ use_echo: true }, { set_flag: 'pb_recall' }], next: 'n2' }, { text: '不要', next: 'n2' }] };
    dlg(b, 'dlg_open').nodes[1].effects[0] = BP({ keep_flags: ['pa_end_good', 'pb_recall'] });
    expectOk(b);
  });
  it('共用地圖上只屬於前一部的 once 觸發點與鎖（not_flag part_begun 擋住）：不誤報', () => {
    const b = fixture();
    b.maps.find((m) => m.id === 'office').triggers = [{ id: 'old_t', x: 1, y: 0, once: true, if: { not_flag: 'part_begun:pb' }, dialogue: 'dlg_vdoor' }];
    b.maps.find((m) => m.id === 'office').objects = [{ id: 'safe', x: 2, y: 0, solid: true, look: 'dlg_vdoor', if: { not_flag: 'part_begun:pb' }, lock: { flag: 'safe_open', fallback: 'item:old_key', locked: 'dlg_vdoor' } }];
    dlg(b, 'dlg_desk').nodes[0].effects.push({ goto: { map: 'office', spawn: 'default' } });
    expect(errsOf(b).filter((e) => /office/.test(e))).toEqual([]);
  });
  it('第二次交接的 keep_flags 列了第一次交接已經清掉的旗標 → 報錯', () => {
    const b = threeParts(fixture());
    dlg(b, 'dlg_open_c').nodes[0].effects[0] = { begin_part: { id: 'pc', keep_flags: ['pa_secret'], keep_items: ['ash'] } };
    expectError(b, /begin_part「pc」的 keep_flags「pa_secret」在交接時從來沒有被設過/);
  });
  it('後一部才有的道具效果設的旗標：後一部讀它不誤報', () => {
    const b = fixture();
    b.items.push({ id: 'whistle', name: '哨子', field_effects: [{ set_flag: 'pb_whistled' }] });
    dlg(b, 'dlg_desk').nodes[0].effects.push({ give_item: 'whistle' });
    dlg(b, 'dlg_vdoor').nodes[0].branches = [{ if: { flag: 'pb_whistled' }, next: 'END' }];
    expect(errsOf(b).filter((e) => /pb_whistled/.test(e))).toEqual([]);
  });
  it('跳過一部再回來的地圖：on_enter 會重播 → 報錯', () => {
    const b = threeParts(fixture());
    b.maps.push(room('attic', { on_enter: 'dlg_vdoor' }));
    dlg(b, 'dlg_start').nodes[0].effects.push({ goto: { map: 'attic', spawn: 'default' } });
    dlg(b, 'dlg_start').nodes[0].effects = dlg(b, 'dlg_start').nodes[0].effects.filter((e) => !e.chapter_end).concat([{ chapter_end: 'pa_end' }]);
    dlg(b, 'dlg_open_c').nodes[0].effects.push({ goto: { map: 'attic', spawn: 'default' } });
    expectError(b, /maps\/attic.json：跨部交接（begin_part「pc」）前後都到得了，但有 on_enter/);
  });
  it('開場在 begin_part 之前 set_lineage（補階）：後一部的地圖不漏進交接之前', async () => {
    const { reachability } = await import('../../web/src/core/validate.js');
    const b = fixture();
    dlg(b, 'dlg_open').nodes[0].effects = [{ set_lineage: { id: 'trace', rank: 9 } }];
    b.maps.find((m) => m.id === 'vault').triggers = [{ id: 'tv', x: 2, y: 0, once: true, dialogue: 'dlg_vdoor' }];
    expect(errsOf(b).filter((e) => /once 觸發點/.test(e))).toEqual([]);
    const r = reachability(b);
    expect(r.maps2.has('vault')).toBe(false);
  });
  it('開場對話寫在前一章的檔案裡：交接章節照開場進入的章節算', () => {
    const b = fixture();
    const open = dlg(b, 'dlg_open');
    story(b, 'pb_c1').dialogues = story(b, 'pb_c1').dialogues.filter((d) => d.id !== 'dlg_open');
    story(b, 'pa_end').dialogues.push(open);
    story(b, 'pa_end').dialogues.push(one('dlg_pa_talk', '前一部的閒聊。', { branches: [{ if: { flag: 'pa_secret' }, next: 'END' }] }));
    b.maps.find((m) => m.id === 'office').objects = [{ id: 'npc', x: 1, y: 0, solid: true, look: 'dlg_pa_talk' }];
    expect(errsOf(b).filter((e) => /dlg_pa_talk/.test(e))).toEqual([]);
  });
  it('進入交接的章末 continue.alt 讀沒保留的旗標 → 報錯（交接之後讀檔修復會重新判斷）', () => {
    const b = fixture();
    story(b, 'pa_end').end_screen.continue.alt = [{ if: { flag: 'pa_secret' }, map: 'office2', spawn: 'default', dialogue: 'dlg_open_b' }];
    story(b, 'pb_c1').dialogues.push(one('dlg_open_b', '另一條路。', { effects: [BP()] }));
    expectError(b, /continue.alt\[0\]（交接之後讀檔修復時會重新判斷）/);
  });
  it('交接之後讀前一部地圖的 enter: 旗標 → 報錯；保留 enter: 旗標不算打錯字，共用地圖的 on_enter 也不算重播', () => {
    const b = fixture();
    dlg(b, 'dlg_desk').nodes[0].branches = [{ if: { flag: 'enter:office' }, next: 'END' }];
    expectError(b, /讀到前一部的旗標「enter:office」/);
    const b2 = fixture();
    b2.maps.find((m) => m.id === 'office').on_enter = 'dlg_vdoor';
    dlg(b2, 'dlg_desk').nodes[0].effects.push({ goto: { map: 'office', spawn: 'default' } });
    dlg(b2, 'dlg_open').nodes[1].effects[0] = BP({ keep_flags: ['pa_end_good', 'enter:office'] });
    expect(errsOf(b2).filter((e) => /office/.test(e))).toEqual([]);
  });
});

describe('validate：跨部交接（第四輪審查補的規則）', () => {
  it('開場在 begin_part 之前轉存的摘要旗標或道具，沒列進保留清單、交接之後讀到 → 報錯', () => {
    const b = fixture();
    dlg(b, 'dlg_open').nodes[0].effects = [{ set_flag: 'pb_from_secret' }];
    dlg(b, 'dlg_desk').nodes[0].branches = [{ if: { flag: 'pb_from_secret' }, next: 'END' }];
    expectError(b, /讀到前一部的旗標「pb_from_secret」/);
    const b2 = fixture();
    dlg(b2, 'dlg_open').nodes[1].effects.unshift({ set_flag: 'pb_pre' });
    dlg(b2, 'dlg_desk').nodes[0].branches = [{ if: { not_flag: 'pb_pre' }, next: 'END' }];
    expectError(b2, /讀到前一部的旗標「pb_pre」/);
    const b3 = fixture();
    b3.items.push({ id: 'memo', name: '筆記' });
    dlg(b3, 'dlg_open').nodes[0].effects = [{ give_item: 'memo' }];
    dlg(b3, 'dlg_desk').nodes[0].branches = [{ if: { item: 'memo' }, next: 'END' }];
    expectError(b3, /讀到前一部的道具「memo」/);
  });
  it('起點在交接那一章、開場沒有 begin_part → 報錯；在那一部更後面的章節、沒有 part_begun → 報錯', () => {
    const b = fixture();
    story(b, 'pb_c1').dialogues.push(one('dlg_newgame', '新遊戲。'));
    b.manifest.alt_starts = [{ id: 'pb', label: '從下一部開始', chapter: 'pb_c1', map: 'office2', spawn: 'default', dialogue: 'dlg_newgame', state: { lineage: { id: 'trace', rank: 9 } } }];
    expectError(b, /從跨部交接那一章開始，開場對話要含 begin_part「pb」/);
    const b2 = fixture();
    b2.manifest.chapters.push('pb_c2');
    b2.story.push({ id: 'pb_c2', title: '下一部第二章', end_screen: { title: '完', subtitle: '待續' }, dialogues: [one('dlg_c2', '第二章。')] });
    b2.manifest.alt_starts = [{ id: 'pbc2', label: '從第二章開始', chapter: 'pb_c2', map: 'office2', spawn: 'default', dialogue: 'dlg_c2', state: { lineage: { id: 'trace', rank: 9 }, chapter_done: ['pa_end', 'pb_c1'] } }];
    expectError(b2, /state.flags 要有「part_begun:pb」/);
    b2.manifest.alt_starts[0].state.flags = { 'part_begun:pb': true };
    expect(errsOf(b2).filter((e) => /alt_starts/.test(e))).toEqual([]);
  });
  it('交接之後不會出現的物件與觸發點（not_flag part_begun 擋住）：條件裡讀前一部的旗標不報', () => {
    const b = fixture();
    const office = b.maps.find((m) => m.id === 'office');
    office.objects = [{ id: 'npc', x: 1, y: 0, solid: true, look: 'dlg_vdoor', if: { all: [{ not_flag: 'part_begun:pb' }, { flag: 'pa_secret' }] } }];
    office.triggers = [{ id: 'tt', x: 2, y: 0, if: { all: [{ not: { flag: 'part_begun:pb' } }, { flag: 'pa_secret' }] }, dialogue: 'dlg_vdoor' }];
    dlg(b, 'dlg_desk').nodes[0].effects.push({ goto: { map: 'office', spawn: 'default' } });
    expect(errsOf(b).filter((e) => /office/.test(e))).toEqual([]);
  });
  it('共用地圖上前一部打得開的鎖：交接之後重新上鎖 → 報錯；保留鎖的旗標就可以', () => {
    const b = fixture();
    b.maps.find((m) => m.id === 'office').objects = [{ id: 'safe', x: 1, y: 0, solid: true, look: 'dlg_vdoor', lock: { flag: 'safe_open', fallback: 'item:tonic', locked: 'dlg_vdoor' } }];
    dlg(b, 'dlg_desk').nodes[0].effects.push({ goto: { map: 'office', spawn: 'default' } });
    expectError(b, /物件 safe 的鎖會在交接之後重新上鎖/);
    dlg(b, 'dlg_open').nodes[1].effects[0] = BP({ keep_flags: ['pa_end_good', 'safe_open'] });
    expect(errsOf(b).filter((e) => /重新上鎖/.test(e))).toEqual([]);
  });
  it('共用地圖的 once 觸發點，條件是譜系（交接之前就成立）：會重播 → 報錯', () => {
    const b = fixture();
    b.maps.find((m) => m.id === 'office').triggers = [{ id: 'tl', x: 1, y: 0, once: true, if: { lineage: 'trace' }, dialogue: 'dlg_vdoor' }];
    dlg(b, 'dlg_desk').nodes[0].effects.push({ goto: { map: 'office', spawn: 'default' } });
    expectError(b, /once 觸發點（tl）/);
  });
  it('交接之後還觸發得到的 once 觸發點的 trigger: 旗標、重新進入的 enter: 旗標：讀它不算舊旗標', () => {
    const b = fixture();
    dlg(b, 'dlg_open').nodes[1].effects.push({ set_flag: 'pb_started' });
    b.maps.find((m) => m.id === 'office').triggers = [{ id: 'tb', x: 1, y: 0, once: true, if: { flag: 'pb_started' }, dialogue: 'dlg_vdoor' }];
    dlg(b, 'dlg_desk').nodes[0].effects.push({ goto: { map: 'office', spawn: 'default' } });
    dlg(b, 'dlg_vdoor').nodes[0].branches = [{ if: { flag: 'trigger:office:tb' }, next: 'END' }, { if: { flag: 'enter:office' }, next: 'END' }];
    expect(errsOf(b).filter((e) => /trigger:office|enter:office/.test(e))).toEqual([]);
  });
  it('只能花殘響拿到的道具，它的效果設的旗標：keep_flags 可以列', () => {
    const b = fixture();
    b.items.push({ id: 'charm', name: '護符', field_effects: [{ set_flag: 'pa_charmed' }] });
    dlg(b, 'dlg_start').nodes[0].choices = [{ text: '回溯', if: { echo_gte: 1 }, effects: [{ use_echo: true }, { give_item: 'charm' }], next: 'END' }, { text: '不要', next: 'END' }];
    delete dlg(b, 'dlg_start').nodes[0].next;
    dlg(b, 'dlg_open').nodes[1].effects[0] = BP({ keep_flags: ['pa_end_good', 'pa_charmed'] });
    expect(errsOf(b).filter((e) => /pa_charmed/.test(e))).toEqual([]);
  });
});

describe('validate：跨部交接（第五輪審查補的規則）', () => {
  const threeParts = (b) => {
    b.manifest.chapters.push('pc_c1');
    story(b, 'pb_c1').end_screen.continue = { map: 'office', spawn: 'default', dialogue: 'dlg_open_c' };
    dlg(b, 'dlg_desk').nodes[0].effects.push({ chapter_end: 'pb_c1' });
    b.story.push({ id: 'pc_c1', title: '再下一部', end_screen: { title: '完', subtitle: '待續' }, dialogues: [{ id: 'dlg_open_c', start: 'n1', nodes: [{ id: 'n1', text: '又過了好久。', effects: [{ begin_part: { id: 'pc', keep_flags: [], keep_items: ['ash'] } }], next: 'END' }] }] });
    return b;
  };
  it('後一部地圖上的物件、觸發點、出口直接讀舊旗標或舊道具 → 報錯（交接之後照樣可能出現）', () => {
    const b = fixture();
    const vault = b.maps.find((m) => m.id === 'vault');
    vault.objects.push({ id: 'ghost', x: 2, y: 0, solid: true, look: 'dlg_vdoor', if: { flag: 'pa_secret' } });
    vault.triggers = [{ id: 'tt', x: 3, y: 0, if: { item: 'old_key' }, dialogue: 'dlg_vdoor' }];
    vault.exits = [{ x: 0, y: 0, to: 'office2', spawn: 'default', requires: { item: 'old_key' } }];
    const errs = errsOf(b).join('\n');
    expect(errs).toMatch(/maps\/vault.json objects\[1\]：.*讀到前一部的旗標「pa_secret」/);
    expect(errs).toMatch(/maps\/vault.json triggers\[0\]：.*讀到前一部的道具「old_key」/);
    expect(errs).toMatch(/maps\/vault.json exits\[0\]：.*讀到前一部的道具「old_key」/);
  });
  it('後一部的鎖：物件 if 只靠花殘響的旗標成立時，鎖照樣要解得開', () => {
    const b = fixture();
    dlg(b, 'dlg_vdoor').nodes[0].choices = [{ text: '回想', if: { echo_gte: 1 }, effects: [{ use_echo: true }, { set_flag: 'pb_seen' }], next: 'END' }, { text: '不要', next: 'END' }];
    delete dlg(b, 'dlg_vdoor').nodes[0].next;
    b.maps.find((m) => m.id === 'vault').objects.push({ id: 'chest', x: 2, y: 0, solid: true, look: 'dlg_vdoor', if: { flag: 'pb_seen' }, lock: { flag: 'chest_open', fallback: 'item:old_key', locked: 'dlg_vdoor' } });
    expectError(b, /之後解不開：lock.fallback 道具「old_key」/);
  });
  it('下一部的開場在 begin_part 之前讀到更早清掉的旗標 → 報錯', () => {
    const b = threeParts(fixture());
    const o = dlg(b, 'dlg_open_c');
    o.start = 'n0';
    o.nodes.unshift({ id: 'n0', text: '回想。', branches: [{ if: { flag: 'pa_secret' }, next: 'n1' }], next: 'n1' });
    expectError(b, /dlg_open_c」節點「n0」 branches\[0\]：跨部交接（begin_part「pb」）之後讀到前一部的旗標「pa_secret」/);
  });
  it('跳過一部再回來的地圖：保留 enter: 只有中間每一次交接都保留才算數', () => {
    const b = threeParts(fixture());
    b.maps.push(room('attic', { on_enter: 'dlg_vdoor' }));
    dlg(b, 'dlg_start').nodes[0].effects = [...dlg(b, 'dlg_start').nodes[0].effects.filter((e) => !e.chapter_end), { goto: { map: 'attic', spawn: 'default' } }, { chapter_end: 'pa_end' }];
    dlg(b, 'dlg_open_c').nodes[0].effects = [{ begin_part: { id: 'pc', keep_flags: ['enter:attic'], keep_items: ['ash'] } }, { goto: { map: 'attic', spawn: 'default' } }];
    const errs = errsOf(b).join('\n');
    expect(errs).toMatch(/keep_flags「enter:attic」在交接時不會存在/);
    expect(errs).toMatch(/maps\/attic.json：跨部交接（begin_part「pc」）前後都到得了，但有 on_enter/);
  });
  it('起點：帶 part_begun 時藏起來的前一部鎖不誤報；從更後面一部開始要帶前幾部的 part_begun；已帶 part_begun 的起點不必經過開場', () => {
    const b = fixture();
    b.manifest.chapters.push('pb_c2');
    b.story.push({ id: 'pb_c2', title: '下一部第二章', end_screen: { title: '完', subtitle: '待續' }, dialogues: [one('dlg_c2', '第二章。')] });
    b.maps.find((m) => m.id === 'office').objects = [{ id: 'safe', x: 1, y: 0, solid: true, look: 'dlg_vdoor', if: { not_flag: 'part_begun:pb' }, lock: { flag: 'safe_open', fallback: 'item:old_key', locked: 'dlg_vdoor' } }];
    b.manifest.alt_starts = [{ id: 'pbc2', label: '從第二章開始', chapter: 'pb_c2', map: 'office', spawn: 'default', dialogue: 'dlg_c2', state: { lineage: { id: 'trace', rank: 9 }, flags: { 'part_begun:pb': true } } }];
    expect(errsOf(b).filter((e) => /safe|part_begun|開場對話/.test(e))).toEqual([]);
    const b2 = threeParts(fixture());
    b2.manifest.alt_starts = [{ id: 'pc', label: '從再下一部開始', chapter: 'pc_c1', map: 'office', spawn: 'default', dialogue: 'dlg_open_c', state: { lineage: { id: 'trace', rank: 9 } } }];
    expectError(b2, /state.flags 要有「part_begun:pb」/);
    b2.manifest.alt_starts[0].state.flags = { 'part_begun:pb': true };
    expect(errsOf(b2).filter((e) => /part_begun|開場對話/.test(e))).toEqual([]);
    const b3 = fixture();
    story(b3, 'pb_c1').dialogues.push(one('dlg_late', '序章後半。'));
    b3.manifest.alt_starts = [{ id: 'pbl', label: '從序章後半開始', chapter: 'pb_c1', map: 'office2', spawn: 'default', dialogue: 'dlg_late', state: { lineage: { id: 'trace', rank: 9 }, flags: { 'part_begun:pb': true } } }];
    expect(errsOf(b3).filter((e) => /part_begun|開場對話/.test(e))).toEqual([]);
  });
  it('交接之後才交織的譜系，材料只在前一部拿得到 → 報錯', () => {
    const b = fixture();
    b.lineages[0].source = 's';
    b.lineages[0].weave_at = [8];
    b.lineages[0].ranks[1].potion.materials = [{ item: 'tonic', count: 1 }];
    b.lineages.push({ id: 'dream', source: 's', weave_at: [8], ranks: [{ rank: 9, name: '丙' }, { rank: 8, name: '丁', potion: { materials: [{ item: 'old_key', count: 1 }], resonance: 1, forced_collapse: 40 } }] });
    dlg(b, 'dlg_desk').nodes[0].effects.unshift({ promote: { lineage: 'dream', rank: 8, weave: true } });
    expectError(b, /之後的交織（譜系「dream」rank 8）的 potion 材料「old_key」在這一段拿不到/);
  });
  it('交換拿到的道具：交接之後再換得到不算舊道具；交接之前交換拿到的道具，它的效果設的旗標可以保留', () => {
    const b = fixture();
    story(b, 'pb_c1').guests = [guestDef('gx', { trades: [{ id: 'swap_k', label: '換鑰匙', give: [{ item: 'tonic', count: 1 }], get: [{ item: 'old_key', count: 1 }] }] })];
    dlg(b, 'dlg_desk').nodes[0].effects.push({ open_trade: 'gx' });
    dlg(b, 'dlg_vdoor').nodes[0].branches = [{ if: { item: 'old_key' }, next: 'END' }];
    expect(errsOf(b).filter((e) => /old_key/.test(e))).toEqual([]);
    const b2 = fixture();
    b2.items.push({ id: 'bell', name: '鈴', field_effects: [{ set_flag: 'pa_rang' }] });
    story(b2, 'pa_end').guests[0].trades.push({ id: 'swap_bell', label: '換鈴', give: [{ item: 'tonic', count: 1 }], get: [{ item: 'bell', count: 1 }] });
    dlg(b2, 'dlg_open').nodes[1].effects[0] = BP({ keep_flags: ['pa_end_good', 'pa_rang'] });
    expect(errsOf(b2).filter((e) => /pa_rang/.test(e))).toEqual([]);
  });
});

describe('validate：跨部交接（第六輪審查補的規則）', () => {
  const threeParts = (b) => {
    b.manifest.chapters.push('pc_c1');
    story(b, 'pb_c1').end_screen.continue = { map: 'office', spawn: 'default', dialogue: 'dlg_open_c' };
    dlg(b, 'dlg_desk').nodes[0].effects.push({ chapter_end: 'pb_c1' });
    b.story.push({ id: 'pc_c1', title: '再下一部', end_screen: { title: '完', subtitle: '待續' }, dialogues: [{ id: 'dlg_open_c', start: 'n1', nodes: [{ id: 'n1', text: '又過了好久。', effects: [{ begin_part: { id: 'pc', keep_flags: [], keep_items: ['ash'] } }], next: 'END' }] }] });
    return b;
  };
  it('帶 part_begun、不經過開場的起點：預設存檔帶著交接時已清掉的旗標、道具 → 報錯', () => {
    const b = fixture();
    story(b, 'pb_c1').dialogues.push(one('dlg_late', '序章後半。'));
    b.manifest.alt_starts = [{ id: 'pbl', label: '從序章後半開始', chapter: 'pb_c1', map: 'office2', spawn: 'default', dialogue: 'dlg_late', state: { lineage: { id: 'trace', rank: 9 }, flags: { 'part_begun:pb': true, pa_secret: true }, items: { old_key: 1 } } }];
    expectError(b, /預設存檔帶著跨部交接（begin_part「pb」）時已清掉的旗標 pa_secret、道具 old_key/);
  });
  it('跳過一部再回來：更早幾部用道具打開的鎖會重新上鎖 → 報錯', () => {
    const b = threeParts(fixture());
    b.maps.push(room('attic', { objects: [{ id: 'chest', x: 1, y: 0, solid: true, look: 'dlg_vdoor', lock: { flag: 'attic_open', fallback: 'item:old_key', locked: 'dlg_vdoor' } }] }));
    dlg(b, 'dlg_start').nodes[0].effects = [...dlg(b, 'dlg_start').nodes[0].effects.filter((e) => !e.chapter_end), { goto: { map: 'attic', spawn: 'default' } }, { chapter_end: 'pa_end' }];
    dlg(b, 'dlg_open_c').nodes[0].effects.push({ give_item: 'old_key' }, { goto: { map: 'attic', spawn: 'default' } });
    expectError(b, /maps\/attic.json：跨部交接（begin_part「pc」）前後都到得了，但物件 chest 的鎖會在交接之後重新上鎖/);
  });
  it('前一部只有花殘響才進得去的地圖：保留 enter: 不算不會存在', () => {
    const b = fixture();
    b.maps.push(room('cellar'));
    dlg(b, 'dlg_start').nodes[0].choices = [{ text: '回溯', if: { echo_gte: 1 }, effects: [{ use_echo: true }, { goto: { map: 'cellar', spawn: 'default' } }], next: 'END' }, { text: '不要', next: 'END' }];
    delete dlg(b, 'dlg_start').nodes[0].next;
    dlg(b, 'dlg_open').nodes[1].effects[0] = BP({ keep_flags: ['pa_end_good', 'enter:cellar'] });
    expect(errsOf(b).filter((e) => /enter:cellar/.test(e))).toEqual([]);
  });
  it('共用地圖上只屬於後一部的 once 觸發點與鎖（條件用開場前半的摘要旗標）：不算重播、不算重新上鎖', () => {
    const b = fixture();
    dlg(b, 'dlg_open').nodes[0].effects = [{ set_flag: 'pb_from_a' }];
    dlg(b, 'dlg_open').nodes[1].effects[0] = BP({ keep_flags: ['pa_end_good', 'pb_from_a'] });
    const office = b.maps.find((m) => m.id === 'office');
    office.triggers = [{ id: 't_a', x: 1, y: 0, once: true, if: { flag: 'pb_from_a' }, dialogue: 'dlg_vdoor' }];
    office.objects = [{ id: 'drawer', x: 2, y: 0, solid: true, look: 'dlg_vdoor', if: { flag: 'pb_from_a' }, lock: { flag: 'drawer_open', fallback: 'item:tonic', locked: 'dlg_vdoor' } }];
    dlg(b, 'dlg_desk').nodes[0].effects.push({ goto: { map: 'office', spawn: 'default' } });
    expect(errsOf(b).filter((e) => /once 觸發點|重新上鎖/.test(e))).toEqual([]);
  });
});

describe('validate：其他起點交接之後的晉升材料，只查這個起點可能走到的譜系', () => {
  const POT = (item) => ({ materials: [{ item, count: 1 }], resonance: 1, forced_collapse: 40 });
  const START = 'manifest\\.json：alt_starts\\[0\\]（pal）：跨部交接（begin_part「pb」）之後的';
  // 開局可以選 trace（甲源流）、dream（甲源流）、forge、watch（乙源流）；另一個起點固定是 trace。後一部依目前的譜系給各自的材料，各自晉升；晉升桌上同源流可以互換
  // weave: false：晉升桌上不能互換，材料也只給目前那一條
  const make = ({ drop = [], weave = true } = {}) => {
    const b = fixture(); const all = ['trace', 'dream', 'forge', 'watch']; const mat = (l) => `mat_${l}`;
    b.items.push(...all.map((l) => ({ id: mat(l), name: mat(l) })));
    b.lineages = all.map((id) => ({ id, source: id === 'trace' || id === 'dream' ? 's1' : 's2', weave_at: [8], ranks: [{ rank: 9, name: '甲' }, { rank: 8, name: '乙', potion: POT(mat(id)) }], resonance_events: [`ev_${id}`] }));
    const start = dlg(b, 'dlg_start').nodes[0]; const keep = start.effects.filter((e) => !e.set_lineage && !e.resonance); delete start.effects;
    dlg(b, 'dlg_start').nodes = [{ id: 'n1', text: '選一瓶。', choices: all.map((l) => ({ text: l, effects: [{ set_lineage: { id: l, rank: 9 } }], next: 'n2' })) }, { id: 'n2', text: '醒來。', effects: keep, next: 'END' }];
    const give = (l) => ({ id: `g_${l}`, text: '拿到了。', effects: drop.includes(l) ? [] : [{ give_item: mat(l) }], next: 'ask' });
    const kin = { trace: 'dream', dream: 'trace', forge: 'watch', watch: 'forge' }; const giveBoth = (l) => ({ ...give(l), effects: (weave ? [l, kin[l]] : [l]).filter((x) => !drop.includes(x)).map((x) => ({ give_item: mat(x) })) });
    dlg(b, 'dlg_desk').start = 'sw';
    dlg(b, 'dlg_desk').nodes = [{ id: 'sw', branches: all.map((l) => ({ if: { lineage: l }, next: `g_${l}` })), next: 'END' }, ...all.map(giveBoth),
      { id: 'ask', text: '喝哪一瓶？', choices: [...all.flatMap((l) => [{ text: `留在${l}`, if: { lineage: l }, effects: [{ promote: { lineage: l, rank: 8 } }], next: 'out' }, ...(weave ? [{ text: `換到${kin[l]}`, if: { lineage: l }, effects: [{ promote: { lineage: kin[l], rank: 8, weave: true } }], next: 'out' }] : [])]), { text: '先不喝', next: 'out' }] },
      { id: 'out', text: '走吧。', effects: [{ give_item: 'new_key' }, { goto: { map: 'vault', spawn: 'default' } }], next: 'END' }];
    b.manifest.alt_starts = [{ id: 'pal', label: '從前一部開始', chapter: 'pa_end', map: 'office', spawn: 'default', dialogue: 'dlg_alt', state: { lineage: { id: 'trace', rank: 9 }, flags: { pa_end_good: true } } }];
    story(b, 'pa_end').dialogues.push(one('dlg_alt', '醒來。', { effects: [{ chapter_end: 'pa_end' }] }));
    return b;
  };
  const material = (b) => errsOf(b).filter((e) => /potion 材料/.test(e));
  it('材料照目前的譜系給、每條都齊全 → 沒有錯誤（起點不會變成別的源流，不要求它拿得到）', () => expect(material(make())).toEqual([]));
  for (const l of ['forge', 'watch', 'trace', 'dream']) it(`少給 ${l} 的材料：主線照樣報`, () => expectError(make({ drop: [l] }), new RegExp(`主線：跨部交接（begin_part「pb」）之後的(晉升|交織)（譜系「${l}」rank 8）的 potion 材料「mat_${l}」在這一段拿不到`)));
  it('從這個起點換得過去的譜系（同源流）缺材料 → 照樣報；換不過去的只在主線報', () => {
    expectError(make({ drop: ['dream'] }), new RegExp(`${START}(晉升|交織)（譜系「dream」rank 8）的 potion 材料「mat_dream」`));
    expect(material(make({ drop: ['forge'] })).filter((e) => e.includes('（pal）'))).toEqual([]);
  });
  it('起點還沒有譜系：以後喝哪一瓶都有可能，照舊要查', () => {
    const b = make({ drop: ['forge'] }); delete b.manifest.alt_starts[0].state.lineage;
    expectError(b, new RegExp(`${START}(晉升|交織)（譜系「forge」rank 8）`));
  });
  it('譜系沒有寫 source：看不出換不換得過去，照舊要查', () => {
    const b = make({ drop: ['forge'] }); delete b.lineages.find((x) => x.id === 'forge').source;
    expectError(b, new RegExp(`${START}(晉升|交織)（譜系「forge」rank 8）`));
  });
  describe('交接之後沒有任何交織：固定譜系的起點換不到同源流的另一條', () => {
    it('材料照目前的譜系給、每條都齊全 → 沒有錯誤（不要求這個起點拿得到另一條的材料）', () => expect(material(make({ weave: false }))).toEqual([]));
    for (const l of ['forge', 'watch', 'trace', 'dream']) it(`少給 ${l} 的材料：主線照樣報；這個起點只報它自己那一條`, () => {
      const b = make({ weave: false, drop: [l] }); expectError(b, new RegExp(`主線：跨部交接（begin_part「pb」）之後的晉升（譜系「${l}」rank 8）的 potion 材料「mat_${l}」在這一段拿不到`));
      expect(material(b).some((e) => e.includes('（pal）'))).toBe(l === 'trace');
    });
    it('桌上還有一個選項換得過去、只是材料沒有人給 → 照樣報', () => {
      const b = make({ weave: false, drop: ['dream'] }); dlg(b, 'dlg_desk').nodes.find((n) => n.id === 'ask').choices.unshift({ text: '換到dream', if: { lineage: 'trace' }, effects: [{ promote: { lineage: 'dream', rank: 8, weave: true } }], next: 'out' });
      expectError(b, new RegExp(`${START}(晉升|交織)（譜系「dream」rank 8）的 potion 材料「mat_dream」`));
    });
    it('換得過去的那個選項在交接之前（起點那一章）→ 以後可能已經換過，照樣報', () => {
      const b = make({ weave: false, drop: ['dream'] }); dlg(b, 'dlg_alt').nodes = [{ id: 'n1', text: '換嗎？', choices: [{ text: '換到dream', if: { lineage: 'trace' }, effects: [{ promote: { lineage: 'dream', rank: 8, weave: true } }], next: 'n2' }, { text: '不換', next: 'n2' }] }, { id: 'n2', text: '醒來。', effects: [{ chapter_end: 'pa_end' }], next: 'END' }];
      expectError(b, new RegExp(`${START}(晉升|交織)（譜系「dream」rank 8）的 potion 材料「mat_dream」`));
    });
    it('起點還沒有譜系 → 照舊要查', () => {
      const b = make({ weave: false, drop: ['dream'] }); delete b.manifest.alt_starts[0].state.lineage; expectError(b, new RegExp(`${START}晉升（譜系「dream」rank 8）`));
    });
    it('主線：開局選不到、也換不過去的譜系，照舊要查（只有固定譜系的其他起點才略過）', () => {
      const b = make({ weave: false, drop: ['dream'] }); const n1 = dlg(b, 'dlg_start').nodes[0]; n1.choices = n1.choices.filter((c) => c.text !== 'dream');
      expectError(b, /主線：跨部交接（begin_part「pb」）之後的晉升（譜系「dream」rank 8）的 potion 材料「mat_dream」/); expect(material(b).filter((x) => x.includes('（pal）'))).toEqual([]);
    });
    it('那條譜系沒有寫 source → 照舊要查', () => {
      const b = make({ weave: false, drop: ['dream'] }); delete b.lineages.find((x) => x.id === 'dream').source; expectError(b, new RegExp(`${START}晉升（譜系「dream」rank 8）`));
    });
  });
});

describe('validate：防禦性補階（ensure_rank）', () => {
  const POT = (item) => ({ materials: [{ item, count: 1 }], resonance: 1, forced_collapse: 40 });
  const fiveRanks = (b) => { // trace 9～5：階 8～6 的材料只在前一部、階 5 的在後一部
    b.lineages[0].ranks = [{ rank: 9, name: '甲', field: ['trace'] }, { rank: 8, name: '乙', potion: POT('ash') }, { rank: 7, name: '丙', potion: POT('ash') }, { rank: 6, name: '丁', potion: POT('ash') }, { rank: 5, name: '戊', potion: POT('new_key') }];
    dlg(b, 'dlg_desk').nodes[0].effects = dlg(b, 'dlg_desk').nodes[0].effects.filter((e) => e.give_item !== 'ash');
    dlg(b, 'dlg_start').nodes[0].effects.push({ give_item: 'ash' });
    return b;
  };
  it('開場補階到 6：之後只要求階 5 的材料（前一部的階 8～6 不再要求）', () => {
    const b = fiveRanks(fixture());
    expectError(b, /rank 8 的 potion 材料「ash」在這一段拿不到/); // 沒有補階：最保守的情況
    dlg(b, 'dlg_open').nodes[1].effects.splice(1, 0, { ensure_rank: 6 });
    expect(errsOf(b).filter((e) => /potion 材料/.test(e))).toEqual([]);
  });
  it('只能放在開場對話 begin_part 之後、每條路徑上；目前可能的譜系都要有這一階', () => {
    const b = fixture();
    dlg(b, 'dlg_desk').nodes[0].effects.push({ ensure_rank: 9 });
    expectError(b, /ensure_rank 只能放在開場對話 begin_part 之後/);
    const b2 = fixture();
    dlg(b2, 'dlg_open').nodes[0].effects = [{ ensure_rank: 9 }];
    expectError(b2, /ensure_rank 只能放在開場對話 begin_part 之後/);
    const b3 = fixture();
    dlg(b3, 'dlg_open').nodes[1].next = 'n3';
    dlg(b3, 'dlg_open').nodes[1].branches = [{ if: { flag: 'pa_end_good' }, next: 'END' }];
    dlg(b3, 'dlg_open').nodes.push({ id: 'n3', text: '補階。', effects: [{ ensure_rank: 9 }], next: 'END' });
    expectError(b3, /ensure_rank 要在 begin_part 之後的每條路徑上/);
    dlg(b3, 'dlg_open').nodes[1].branches = [{ if: { flag: 'pa_end_good' }, next: 'n4' }];
    dlg(b3, 'dlg_open').nodes.push({ id: 'n4', text: '另一路補階。', effects: [{ ensure_rank: 9 }], next: 'END' });
    expect(errsOf(b3).filter((e) => /ensure_rank/.test(e))).toEqual([]); // 分路線各放一個：每條路徑都補到
    dlg(b3, 'dlg_open').nodes[3].effects = [{ ensure_rank: 8 }];
    expectError(b3, /ensure_rank 的值不一致/);
    const b4 = fixture();
    dlg(b4, 'dlg_open').nodes[1].effects.push({ ensure_rank: 7 });
    expectError(b4, /ensure_rank 7：譜系「trace」沒有開放這一階/);
    const b5 = fixture();
    delete b5.story[1].dialogues[0].nodes[1].effects; // 沒有任何交接
    b5.story[1].dialogues[0].nodes[1].effects = [{ ensure_rank: 9 }];
    expectError(b5, /ensure_rank 只能放在開場對話 begin_part 之後/);
  });
});

describe('validate：防禦性補階（審查後補的規則）', () => {
  it('同一個交接的開場分流，補階要一致', () => {
    const b = fixture();
    story(b, 'pa_end').end_screen.continue.alt = [{ if: { flag: 'pa_end_good' }, map: 'office2', spawn: 'default', dialogue: 'dlg_open_b' }];
    story(b, 'pb_c1').dialogues.push(one('dlg_open_b', '另一條路。', { effects: [BP()] }));
    dlg(b, 'dlg_open').nodes[1].effects.push({ ensure_rank: 9 });
    expectError(b, /ensure_rank 不一致/);
    dlg(b, 'dlg_open_b').nodes[0].effects.push({ ensure_rank: 9 });
    expect(errsOf(b).filter((e) => /ensure_rank/.test(e))).toEqual([]);
  });
  it('起點帶的譜系也要有補階的那一階', () => {
    const b = fixture();
    b.lineages.push({ id: 'short', ranks: [{ rank: 9, name: '短' }] });
    b.manifest.alt_starts = [{ id: 'pb', label: '從下一部開始', chapter: 'pb_c1', map: 'office2', spawn: 'default', dialogue: 'dlg_open', state: { lineage: { id: 'short', rank: 9 }, flags: { pa_end_good: true } } }];
    dlg(b, 'dlg_open').nodes[1].effects.push({ ensure_rank: 8 });
    expectError(b, /ensure_rank 8：譜系「short」沒有開放這一階/);
  });
  it('補階不套用到交接之後才取得的譜系（不白送探索標籤）', () => {
    const b = fixture();
    b.lineages[0].ranks[1] = { rank: 8, name: '乙', potion: { materials: [{ item: 'tonic', count: 1 }], resonance: 1, forced_collapse: 40 } };
    b.lineages.push({ id: 'late', ranks: [{ rank: 9, name: '晚' }, { rank: 8, name: '晚八', field: ['late8'], potion: { materials: [{ item: 'tonic', count: 1 }], resonance: 1, forced_collapse: 40 } }] });
    dlg(b, 'dlg_desk').nodes[0].effects.unshift({ set_lineage: { id: 'late', rank: 9 } });
    const lock = b.maps.find((m) => m.id === 'vault').objects[0].lock;
    lock.solvable_by = ['late8'];
    lock.fallback = 'item:old_key';
    dlg(b, 'dlg_open').nodes[1].effects.push({ ensure_rank: 8 });
    expectError(b, /之後解不開/);
  });
});
