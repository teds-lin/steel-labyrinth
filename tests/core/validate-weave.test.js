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
  it('交織後在新譜系晉升，不會把新譜系更低階的標籤算成免費（tag_b9 是乙九階 9 的標籤）', () => {
    const b = fixture();
    b.items.push({ id: 'key', name: '鑰匙' }, { id: 'pearl', name: '珠' });
    b.maps[0].tiles = ['.....'];
    b.maps[0].objects.push({ id: 'gate', x: 3, y: 0, solid: true, look: 'dlg_gate', lock: { flag: 'gate_open', solvable_by: ['tag_b9'], fallback: 'item:key', locked: 'dlg_gate', on_tag: { tag_b9: 'dlg_gate_open' } } });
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
