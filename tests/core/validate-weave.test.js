// validate.js：交織（promote 的 weave、can_promote 的物件寫法）、譜系的 source／weave_at／resonance_events，
// 以及免費可達性模擬交織（交織後才成立的條件、新譜系的材料）。
import { describe, it, expect } from 'vitest';
import { validateBundle } from '../../web/src/core/validate.js';

const one = (id, text, extra = {}) => ({ id, start: 'n1', nodes: [{ id: 'n1', text, next: 'END', ...extra }] });
const POTION = (item) => ({ materials: [{ item, count: 1 }], resonance: 4, forced_collapse: 30 });

function fixture() {
  return {
    manifest: {
      chapters: ['c1'],
      start: { map: 'room', spawn: 'default', dialogue: 'dlg_start' },
      files: { maps: ['room'], story: ['c1'], lineages: ['lin_a', 'lin_b', 'lin_c'] },
    },
    tiles: [{ id: 'floor', solid: false }],
    items: [{ id: 'item_feather', name: '羽' }, { id: 'item_sand', name: '沙' }, { id: 'item_gear', name: '輪' }],
    lineages: [
      { id: 'lin_a', source: 'src_x', weave_at: [6], resonance_events: ['event_a1'], ranks: [
        { rank: 9, name: '甲', field: ['lin_a'] }, { rank: 8, name: '乙' }, { rank: 7, name: '丙' },
      ] },
      { id: 'lin_b', source: 'src_x', resonance_events: ['event_b1'], ranks: [
        { rank: 9, name: '子', field: ['tag_b9'] }, { rank: 8, name: '丑' }, { rank: 7, name: '寅' },
        { rank: 6, name: '卯', field: ['tag_b6'], potion: POTION('item_feather') },
        { rank: 5, name: '辰', potion: POTION('item_sand') },
      ] },
      { id: 'lin_c', source: 'src_y', ranks: [
        { rank: 9, name: '天' }, { rank: 8, name: '地' }, { rank: 7, name: '玄' }, { rank: 6, name: '黃', potion: POTION('item_gear') },
      ] },
    ],
    maps: [
      { id: 'room', name: '房間', tiles: ['....'], legend: { '.': 'floor' }, spawns: [{ id: 'default', x: 0, y: 0 }],
        objects: [
          { id: 'altar', x: 1, y: 0, solid: true, look: 'dlg_altar' },
          { id: 'shelf', x: 2, y: 0, solid: true, look: 'dlg_shelf' },
        ] },
    ],
    story: [{
      id: 'c1', title: '第一章', end_screen: { title: '完', subtitle: '待續' },
      dialogues: [
        one('dlg_start', '醒來。', { effects: [{ set_lineage: { id: 'lin_a', rank: 7 } }, { give_item: 'item_feather' }, { give_item: 'item_gear' }] }),
        { id: 'dlg_altar', start: 'n1', nodes: [{ id: 'n1', text: '祭壇。', choices: [
          { text: '換到乙', if: { can_promote: { lineage: 'lin_b', rank: 6 } }, effects: [{ promote: { lineage: 'lin_b', rank: 6, weave: true } }], next: 'END' },
          { text: '離開', next: 'END' },
        ] }] },
        // 交織成乙九之後才拿得到材料乙五（乙九階 5 的材料）
        { id: 'dlg_shelf', start: 'n1', nodes: [{ id: 'n1', text: '架子。', choices: [
          { text: '拿材料乙五', if: { lineage: 'lin_b' }, effects: [{ give_item: 'item_sand' }], next: 'END' },
          { text: '升階', if: { can_promote: { lineage: 'lin_b', rank: 5 } }, effects: [{ promote: { lineage: 'lin_b', rank: 5 } }], next: 'END' },
          { text: '離開', next: 'END' },
        ] }] },
      ],
    }],
  };
}
const dlg = (b, id) => b.story[0].dialogues.find((d) => d.id === id);
const lin = (b, id) => b.lineages.find((l) => l.id === id);
const expectError = (b, re) => {
  const errs = validateBundle(b);
  expect(errs.some((e) => re.test(e)), `預期有錯誤符合 ${re}，實際：\n${errs.join('\n')}`).toBe(true);
};
const expectOk = (b) => expect(validateBundle(b)).toEqual([]);

describe('validate：交織', () => {
  it('合法的交織沒有錯誤；交織後才成立的條件（lineage: lin_b）與新譜系的材料都算免費可達', () => {
    expectOk(fixture());
  });

  it('拿掉交織的 promote → 材料乙五到不了，乙九階 5 的材料無法免費取得', () => {
    const b = fixture();
    dlg(b, 'dlg_altar').nodes[0].choices.shift();
    expectError(b, /lin_b.*rank 5 的 potion 材料「item_sand」無法從免費入口取得/);
  });

  it('沒有任何譜系能在這一階交織到目標（不同源流、或沒有 weave_at）→ 報錯', () => {
    const b = fixture();
    dlg(b, 'dlg_altar').nodes[0].choices[0].effects = [{ promote: { lineage: 'lin_c', rank: 6, weave: true } }];
    expectError(b, /promote.*交織.*rank 6.*lin_c/);
    const b2 = fixture();
    delete lin(b2, 'lin_a').weave_at;
    expectError(b2, /promote.*交織.*rank 6.*lin_b/);
  });

  it('can_promote 物件寫法：引用不存在的譜系 → 報錯；永遠不會成立 → 報錯', () => {
    const b = fixture();
    dlg(b, 'dlg_altar').nodes[0].choices[0].if = { can_promote: { lineage: 'nope', rank: 6 } };
    expectError(b, /can_promote.*不存在的譜系「nope」/);
    const b2 = fixture();
    dlg(b2, 'dlg_altar').nodes[0].choices[0].if = { can_promote: { lineage: 'lin_a', rank: 6 } }; // lin_a 沒有階 6
    expectError(b2, /can_promote.*lin_a.*永遠不會成立/);
  });
});

describe('validate：譜系的 source／weave_at／resonance_events', () => {
  it('source 必須是非空字串', () => {
    const b = fixture();
    lin(b, 'lin_a').source = '';
    expectError(b, /譜系「lin_a」的 source 必須是非空字串/);
  });
  it('weave_at 必須是 1～9 的整數陣列，而且該譜系要有上一階（從那裡交織出去）', () => {
    const b = fixture();
    lin(b, 'lin_a').weave_at = ['6'];
    expectError(b, /譜系「lin_a」的 weave_at/);
    const b2 = fixture();
    lin(b2, 'lin_a').weave_at = [3];
    expectError(b2, /譜系「lin_a」的 weave_at 3：沒有 rank 4/);
  });
  it('resonance_events 必須是不重複的非空字串陣列', () => {
    const b = fixture();
    lin(b, 'lin_a').resonance_events = ['event_a1', 'event_a1'];
    expectError(b, /譜系「lin_a」的 resonance_events/);
  });
});

describe('validate：審查修正', () => {
  it('交織後在新譜系晉升，不會把新譜系更低階的標籤算成免費（tag_b7 是乙九階 7 的標籤；階 9 的入門標籤另見「入門感官」）', () => {
    const b = fixture();
    b.items.push({ id: 'key', name: '鑰匙' }, { id: 'pearl', name: '珠' });
    b.maps[0].tiles = ['.....'];
    lin(b, 'lin_b').ranks.find((r) => r.rank === 7).field = ['tag_b7'];
    b.maps[0].objects.push({ id: 'gate', x: 3, y: 0, solid: true, look: 'dlg_gate', lock: { flag: 'gate_open', solvable_by: ['tag_b7'], fallback: 'item:key', locked: 'dlg_gate', on_tag: { tag_b7: 'dlg_gate_open' } } });
    b.story[0].dialogues.push(one('dlg_gate', '門。'), one('dlg_gate_open', '門開了。', { effects: [{ give_item: 'pearl' }] }));
    lin(b, 'lin_b').ranks.push({ rank: 4, name: '巳', potion: POTION('pearl') });
    expectError(b, /pearl/);
  });

  it('沒寫 weave：目標譜系只能靠交織到達 → 報錯並提示加 weave: true', () => {
    const b = fixture();
    dlg(b, 'dlg_altar').nodes[0].choices[0].effects = [{ promote: { lineage: 'lin_b', rank: 6 } }];
    expectError(b, /lin_b.*weave: true/);
  });

  it('同一個選項的 can_promote { lineage, rank } 和 promote 的譜系要一致', () => {
    const b = fixture();
    dlg(b, 'dlg_altar').nodes[0].choices[0].if = { can_promote: { lineage: 'lin_a', rank: 6 } };
    expectError(b, /can_promote.*promote.*不一致/);
  });

  it('not 底下的 can_promote 不拿來比對（「不能交織時才顯示留下」是合理的寫法）', () => {
    const b = fixture();
    const choices = dlg(b, 'dlg_altar').nodes[0].choices;
    lin(b, 'lin_a').ranks.push({ rank: 6, name: '丁', potion: POTION('item_feather') });
    choices.splice(1, 0, { text: '留下', if: { all: [{ can_promote: { lineage: 'lin_a', rank: 6 } }, { not: { can_promote: { lineage: 'lin_b', rank: 6 } } }] }, effects: [{ promote: { lineage: 'lin_a', rank: 6 } }], next: 'END' });
    expect(validateBundle(b).filter((e) => /不一致/.test(e))).toEqual([]);
  });

  it('有譜系定義 resonance_events 時，每個 resonance 效果都要屬於某條譜系的清單（拼錯會報錯）', () => {
    const b = fixture();
    dlg(b, 'dlg_start').nodes[0].effects.push({ resonance: 'fear_sooth' });
    expectError(b, /resonance「fear_sooth」不在任何譜系的 resonance_events 裡/);
  });

  it('同一源流可以交織的階位最多 3 個（learned 最多 4 段）', () => {
    const b = fixture();
    lin(b, 'lin_a').weave_at = [8, 7, 6];
    lin(b, 'lin_b').weave_at = [5];
    expectError(b, /源流「src_x」可以交織的階位超過 3 個/);
  });
});

describe('validate：起始譜系與學過的譜系（lineage_start／lineage_learned）', () => {
  it('條件引用不存在的譜系 → 報錯', () => {
    for (const k of ['lineage_start', 'lineage_learned']) {
      const b = fixture();
      dlg(b, 'dlg_shelf').nodes[0].choices[0].if = { [k]: 'nope' };
      expectError(b, /條件引用不存在的譜系「nope」/);
      const b2 = fixture();
      dlg(b2, 'dlg_shelf').nodes[0].choices[0].if = { any: [{ not: { [k]: 'ghost' } }, { flag: 'x' }] };
      expectError(b2, /條件引用不存在的譜系「ghost」/);
    }
  });
  it('免費可達性：已取得的譜系，起點／學過的條件都可能成立（不會被當成走不到）', () => {
    for (const cond of [{ lineage_start: 'lin_a' }, { lineage_learned: 'lin_b' }, { lineage_learned: 'lin_a' }, { all: [{ lineage_start: 'lin_a' }, { lineage: 'lin_b' }] }]) {
      const b = fixture();
      dlg(b, 'dlg_shelf').nodes[0].choices[0].if = cond;
      expect(validateBundle(b), JSON.stringify(cond)).toEqual([]);
    }
  });
  it('還沒取得的譜系，條件不成立：材料拿不到 → 報錯', () => {
    const b = fixture();
    dlg(b, 'dlg_shelf').nodes[0].choices[0].if = { lineage_learned: 'lin_c' };
    expectError(b, /item_sand/);
  });
});

describe('validate：調查鍵依譜系、交織時的入門感官', () => {
  it('譜系不是讀痕者：物件的 echo 對話照樣算免費入口（調查鍵免費）', () => {
    const b = fixture();
    const shelf = dlg(b, 'dlg_shelf').nodes[0].choices;
    shelf.splice(0, 1); // 材料乙五改由 echo 對話給
    b.maps[0].tiles = ['.....'];
    b.maps[0].objects.push({ id: 'urn', x: 3, y: 0, solid: true, look: 'dlg_urn', echo: 'dlg_urn_echo' });
    b.story[0].dialogues.push(one('dlg_urn', '甕。'), one('dlg_urn_echo', '甕裡有沙。', { effects: [{ give_item: 'item_sand' }] }));
    expectOk(b);
    // 對照：主角會走的譜系（甲、交織後的乙）階 9 都沒有探索標籤時，調查鍵用不了，echo 對話不算入口
    const b2 = structuredClone(b);
    lin(b2, 'lin_a').ranks[0].field = [];
    lin(b2, 'lin_b').ranks[0].field = [];
    expectError(b2, /item_sand/);
    // 只有交織進來的乙有入門標籤（入門感官）：交織之後調查鍵就能用，echo 對話算入口（材料乙五拿得到）；
    // 甲階 9 沒有探索標籤本身是資料錯誤（交織之前沒有調查鍵），另外報，只報這一條
    const b3 = structuredClone(b);
    lin(b3, 'lin_a').ranks[0].field = [];
    expect(validateBundle(b3)).toEqual([expect.stringMatching(/譜系「lin_a」的階 9 沒有探索標籤/)]);
  });
  it('交織時也拿到新譜系階 9 的探索標籤（只有階 9，階 8、7 不算）', () => {
    const b = fixture();
    b.items.push({ id: 'key', name: '鑰匙' }, { id: 'pearl', name: '珠' });
    b.maps[0].tiles = ['.....'];
    b.maps[0].objects.push({ id: 'gate', x: 3, y: 0, solid: true, look: 'dlg_gate', lock: { flag: 'gate_open', solvable_by: ['tag_b9'], fallback: 'item:key', locked: 'dlg_gate', on_tag: { tag_b9: 'dlg_gate_open' } } });
    b.story[0].dialogues.push(one('dlg_gate', '門。'), one('dlg_gate_open', '門開了。', { effects: [{ give_item: 'pearl' }] }));
    lin(b, 'lin_b').ranks.push({ rank: 4, name: '巳', potion: POTION('pearl') });
    expectOk(b);
  });
});

// 把夾具的起點甲（lin_a）換成讀痕者（trace）：讀痕者起點的存檔交織時沒有入門感官
const asTraceStart = (b) => JSON.parse(JSON.stringify(b).replaceAll('"lin_a"', '"trace"'));
const gateTagB9 = (b) => {
  b.items.push({ id: 'key', name: '鑰匙' }, { id: 'pearl', name: '珠' });
  b.maps[0].tiles = ['.....'];
  b.maps[0].objects.push({ id: 'gate', x: 3, y: 0, solid: true, look: 'dlg_gate', lock: { flag: 'gate_open', solvable_by: ['tag_b9'], fallback: 'item:key', locked: 'dlg_gate', on_tag: { tag_b9: 'dlg_gate_open' } } });
  b.story[0].dialogues.push(one('dlg_gate', '門。'), one('dlg_gate_open', '門開了。', { effects: [{ give_item: 'pearl' }] }));
  lin(b, 'lin_b').ranks.push({ rank: 4, name: '巳', potion: POTION('pearl') });
  return b;
};

describe('validate：入門感官只在有非讀痕者起點時給', () => {
  it('讀痕者起點交織成乙：乙階 9 的標籤拿不到，只吃 tag_b9 的鎖（後備道具拿不到）→ 報錯', () => {
    const b = gateTagB9(asTraceStart(fixture()));
    expectError(b, /pearl/);
  });
  it('非讀痕者起點交織成乙：照樣拿到乙階 9 的標籤', () => {
    expectOk(gateTagB9(fixture()));
  });
  it('非讀痕者起點在別的源流（交織不到乙）：讀痕者起點交織成乙時照樣不給', () => {
    const b = gateTagB9(asTraceStart(fixture()));
    b.lineages.find((l) => l.id === 'lin_c').ranks[0].field = ['tag_c9'];
    b.story[0].dialogues.push(one('dlg_other_start', '另一個起點。', { effects: [{ set_lineage: { id: 'lin_c', rank: 9 } }] }));
    b.maps[0].tiles = ['......'];
    b.maps[0].objects.push({ id: 'cradle', x: 4, y: 0, solid: true, look: 'dlg_other_start' });
    expectError(b, /pearl/);
  });
  it('同源流也有非讀痕者起點：合併的世界分不出起點，交織時給（偏寬）', () => {
    const b = gateTagB9(asTraceStart(fixture()));
    b.story[0].dialogues.push(one('dlg_other_start', '另一個起點。', { effects: [{ set_lineage: { id: 'lin_b', rank: 9 } }] }));
    b.maps[0].tiles = ['......'];
    b.maps[0].objects.push({ id: 'cradle', x: 4, y: 0, solid: true, look: 'dlg_other_start' });
    expect(validateBundle(b).filter((e) => /pearl/.test(e))).toEqual([]);
  });
});

describe('validate：lin_start_、lin_now_ 開頭的旗標是保留的名稱', () => {
  it('效果 set_flag／clear_flag、條件 flag／not_flag、鎖的 flag 用到 → 報錯', () => {
    const cases = [
      (b) => dlg(b, 'dlg_start').nodes[0].effects.push({ set_flag: 'lin_now_lin_a' }),
      (b) => dlg(b, 'dlg_start').nodes[0].effects.push({ clear_flag: 'lin_start_lin_b' }),
      (b) => { dlg(b, 'dlg_shelf').nodes[0].choices[0].if = { any: [{ flag: 'lin_now_lin_b' }, { lineage: 'lin_b' }] }; },
      (b) => { dlg(b, 'dlg_shelf').nodes[0].choices[2].if = { not_flag: 'lin_start_lin_a' }; },
      (b) => { b.maps[0].objects[0].lock = { flag: 'lin_now_x', solvable_by: ['lin_a'], fallback: 'item:item_gear', locked: 'dlg_altar' }; },
    ];
    for (const [i, f] of cases.entries()) {
      const b = fixture();
      f(b);
      expect(validateBundle(b).some((e) => /保留的旗標名稱「lin_(start|now)_/.test(e)), `第 ${i} 種寫法`).toBe(true);
    }
  });
  it('只是名稱裡含 lin_ 的一般旗標不報錯', () => {
    const b = fixture();
    dlg(b, 'dlg_start').nodes[0].effects.push({ set_flag: 'berlin_now_open' }, { set_flag: 'lin_nowhere' });
    expect(validateBundle(b).filter((e) => /保留的旗標名稱/.test(e))).toEqual([]);
  });
});

describe('validate：主角喝得到的譜系，階 9 要有探索標籤、名稱與沒找到東西的提示（調查鍵）', () => {
  const labeled = () => {
    const b = fixture();
    lin(b, 'lin_a').ranks[0].field_labels = { lin_a: '甲眼' };
    lin(b, 'lin_a').ranks[0].field_empty = { lin_a: '甲看了看，沒有收穫' };
    lin(b, 'lin_b').ranks[0].field_labels = { tag_b9: '乙眼' };
    lin(b, 'lin_b').ranks[0].field_empty = { tag_b9: '乙看了看，沒有收穫' };
    return b;
  };
  it('都有 → 沒有錯誤', () => expectOk(labeled()));
  it('set_lineage 取得的譜系、交織進來的譜系：階 9 沒有探索標籤或名稱 → 報錯', () => {
    const b = labeled();
    delete lin(b, 'lin_a').ranks[0].field_labels;
    expectError(b, /譜系「lin_a」.*階 9.*field_labels/);
    const b2 = labeled();
    lin(b2, 'lin_b').ranks[0].field = [];
    delete lin(b2, 'lin_b').ranks[0].field_labels;
    expectError(b2, /譜系「lin_b」.*階 9.*探索標籤/);
  });
  it('set_lineage 取得的譜系、交織進來的譜系：階 9 的第一個標籤沒有 field_empty → 報錯', () => {
    for (const [id, tag] of [['lin_a', 'lin_a'], ['lin_b', 'tag_b9']]) {
      const b = labeled();
      delete lin(b, id).ranks[0].field_empty;
      expect(validateBundle(b)).toEqual([expect.stringMatching(new RegExp(`譜系「${id}」的階 9 沒有 field_empty\\.${tag}`))]);
      // 只寫了別的標籤，也算沒寫
      const b2 = labeled();
      lin(b2, id).ranks[0].field.push('tag_extra');
      lin(b2, id).ranks[0].field_empty = { tag_extra: '沒有收穫' };
      expectError(b2, new RegExp(`譜系「${id}」的階 9 沒有 field_empty\\.${tag}`));
    }
  });
  it('field_empty 的格式：要是物件、鍵在這個階位的 field 裡、值是非空字串（和 field_labels 相同；不看主角喝不喝得到）', () => {
    for (const bad of [null, '沒有收穫', ['沒有收穫'], { lin_a: '' }, { lin_a: '  ' }, { lin_a: 3 }, { lin_a: '沒有收穫', other: '沒有收穫' }]) {
      const b = labeled();
      lin(b, 'lin_a').ranks[0].field_empty = bad;
      expectError(b, /譜系「lin_a」rank 9 的 field_empty/);
    }
    const c = labeled();
    lin(c, 'lin_c').ranks[1].field_empty = { nope: '沒有收穫' };
    expectError(c, /譜系「lin_c」rank 8 的 field_empty 有「nope」/);
  });
  it('主角喝不到的譜系（只是隊友的譜系、沒人用）不檢查', () => {
    const b = labeled();
    expect(lin(b, 'lin_c').ranks[0].field).toBeUndefined();
    expectOk(b);
    lin(b, 'lin_c').ranks[0].field = ['tag_c9']; // 有標籤、沒有名稱與提示，還是不檢查
    expectOk(b);
  });
});

describe('validate：第二輪（保留旗標的清單欄位、起點存檔的譜系、讀痕者的入門標籤）', () => {
  const reserved = (b) => validateBundle(b).filter((e) => /保留的旗標名稱「lin_(start|now)_/.test(e));
  const altStart = (lineage) => ({ id: 'alt', label: '另一個開始', chapter: 'c1', map: 'room', spawn: 'default', state: { lineage } });
  it('保留旗標出現在 begin_part 的 keep_flags、revisit 的 omit_flags、起點存檔的旗標 → 報錯', () => {
    const b1 = fixture();
    dlg(b1, 'dlg_start').nodes[0].effects.push({ begin_part: { id: 'px', keep_flags: ['lin_now_lin_a'] } });
    expect(reserved(b1).length).toBeGreaterThan(0);
    const b2 = fixture();
    b2.story[0].revisit = { chapter: 'c1', guests: ['g_one'], omit_flags: ['lin_start_lin_a'], label: '再聊' };
    expect(reserved(b2).length).toBeGreaterThan(0);
    const b3 = fixture();
    b3.manifest.alt_starts = [{ ...altStart({ id: 'lin_a', rank: 9 }), state: { lineage: { id: 'lin_a', rank: 9 }, flags: { lin_now_lin_b: true } } }];
    expect(reserved(b3).length).toBeGreaterThan(0);
    const ok = fixture();
    ok.manifest.alt_starts = [{ ...altStart({ id: 'lin_a', rank: 9 }), state: { lineage: { id: 'lin_a', rank: 9 }, flags: { some_flag: true } } }];
    expect(reserved(ok)).toEqual([]);
  });
  it('只靠起點存檔取得的譜系也要檢查：階 9 沒有探索標籤（不管資料有沒有 field_labels）、有 field_labels 的資料缺名稱 → 報錯', () => {
    const b = fixture();
    b.manifest.alt_starts = [altStart({ id: 'lin_c', rank: 9 })];
    expectError(b, /譜系「lin_c」.*階 9.*探索標籤/);
    const b2 = fixture();
    lin(b2, 'lin_a').ranks[0].field_labels = { lin_a: '甲眼' };
    lin(b2, 'lin_a').ranks[0].field_empty = { lin_a: '甲看了看，沒有收穫' };
    lin(b2, 'lin_b').ranks[0].field_labels = { tag_b9: '乙眼' };
    lin(b2, 'lin_b').ranks[0].field_empty = { tag_b9: '乙看了看，沒有收穫' };
    lin(b2, 'lin_c').ranks[0].field = ['tag_c9'];
    b2.manifest.alt_starts = [altStart({ id: 'lin_c', rank: 9 })];
    expectError(b2, /譜系「lin_c」.*階 9.*field_labels\.tag_c9/);
    lin(b2, 'lin_c').ranks[0].field_labels = { tag_c9: '丙眼' };
    expectError(b2, /譜系「lin_c」.*階 9.*field_empty\.tag_c9/);
    lin(b2, 'lin_c').ranks[0].field_empty = { tag_c9: '丙看了看，沒有收穫' };
    expect(validateBundle(b2).filter((e) => /譜系「lin_c」.*階 9/.test(e))).toEqual([]);
  });
  it('資料完全沒有 field_labels 時只免查名稱；主角喝得到的譜系階 9 沒有探索標籤照樣報錯', () => {
    const b = fixture();
    lin(b, 'lin_b').ranks[0].field = [];
    expectError(b, /譜系「lin_b」.*階 9.*探索標籤/);
  });
  it('讀痕者（trace）階 9 的第一個探索標籤必須是 trace', () => {
    const b = asTraceStart(fixture());
    expect(validateBundle(b).filter((e) => /讀痕者/.test(e) && /trace/.test(e))).toEqual([]);
    // 有名稱的資料：讀痕者不要求 field_labels、field_empty（畫面用預設的「回溯」與原句）
    lin(b, 'lin_b').ranks[0].field_labels = { tag_b9: '乙眼' };
    lin(b, 'lin_b').ranks[0].field_empty = { tag_b9: '乙看了看，沒有收穫' };
    expect(validateBundle(b).filter((e) => /field_(labels|empty)/.test(e))).toEqual([]);
    lin(b, 'trace').ranks[0].field = ['other', 'trace'];
    expectError(b, /譜系「trace」.*階 9.*第一個探索標籤.*trace/);
  });
});
