// validate.js：跨部銜接——ending 條件、end_screen.continue 的 alt、manifest.alt_starts（格式、免費可達性、隊伍上限）。
import { describe, it, expect } from 'vitest';
import { validateBundle } from '../../web/src/core/validate.js';

const one = (id, text, extra = {}) => ({ id, start: 'n1', nodes: [{ id: 'n1', text, next: 'END', ...extra }] });
const room = (id, extra = {}) => ({ id, name: id, tiles: ['....'], legend: { '.': 'floor' }, spawns: [{ id: 'default', x: 0, y: 0 }], ...extra });
const char = (id) => ({ id, name: id, base: { hp: 50, sp: 20, atk: 7, def: 5, spd: 10, will: 10, eva: 5 }, skills: ['attack'] });

function fixture() {
  return {
    manifest: {
      chapters: ['finale', 'next1'],
      start: { map: 'office', spawn: 'default', dialogue: 'dlg_start' },
      alt_starts: [{
        id: 'part2', label: '從第二部開始', chapter: 'next1', map: 'office2', spawn: 'default', dialogue: 'dlg_open',
        state: { lineage: { id: 'trace', rank: 9 }, ending: 'lamp', flags: { trusted: true }, items: { coin: 1 }, ammo: 6, party: ['ada'], chapter_done: ['finale'] },
      }],
    },
    tiles: [{ id: 'floor', solid: false }],
    items: [{ id: 'coin', name: '銅幣' }],
    lineages: [{ id: 'trace', ranks: [{ rank: 9, name: '甲', field: ['trace'] }] }], // 起點存檔帶讀痕者：階 9 要有 trace（調查鍵）
    characters: [char('hero'), char('ada'), char('marlo'), char('herb')],
    skills: [{ id: 'attack', name: '攻擊', target: 'enemy', effects: [{ type: 'damage', power: 100 }] }],
    maps: [room('office'), room('office2'), room('dorm')],
    story: [
      {
        id: 'finale', title: '終章', endings: [{ id: 'lamp', title: '燈', dialogue: 'dlg_end' }],
        end_screen: { title: '完', subtitle: '待續', continue: { map: 'office2', spawn: 'default', dialogue: 'dlg_open', alt: [{ if: { flag: 'route_b' }, map: 'dorm', spawn: 'default', dialogue: 'dlg_dorm' }] } },
        dialogues: [
          one('dlg_start', '醒來。', { effects: [{ set_lineage: { id: 'trace', rank: 9 } }, { resolve_ending: true }] }),
          one('dlg_end', '燈還亮著。', { effects: [{ chapter_end: 'finale' }] }),
        ],
      },
      {
        id: 'next1', title: '第一章', end_screen: { title: '完', subtitle: '待續' },
        dialogues: [
          { id: 'dlg_open', start: 'n1', nodes: [{ id: 'n1', text: '三個月後。', branches: [{ if: { ending: 'lamp' }, next: 'n2' }], next: 'n2' }, { id: 'n2', text: '開始。', effects: [{ mark_playtime_base: true }], next: 'END' }] },
          one('dlg_dorm', '宿舍。'),
        ],
      },
    ],
  };
}
const story = (b, id) => b.story.find((s) => s.id === id);
const alt = (b) => b.manifest.alt_starts[0];
const expectError = (b, re) => {
  const errs = validateBundle(b);
  expect(errs.some((e) => re.test(e)), `預期有錯誤符合 ${re}，實際：\n${errs.join('\n')}`).toBe(true);
};
const expectOk = (b) => expect(validateBundle(b)).toEqual([]);

describe('validate：跨部銜接', () => {
  it('合法的資料沒有錯誤', () => expectOk(fixture()));

  it('ending 條件引用不存在的結局 → 報錯', () => {
    const b = fixture();
    story(b, 'next1').dialogues[0].nodes[0].branches[0].if = { ending: 'nope' };
    expectError(b, /條件 ending 引用不存在的結局「nope」/);
  });

  it('continue.alt：格式、地圖、對話都要合法；if 不能用需要遊戲資料的條件', () => {
    const b = fixture();
    story(b, 'finale').end_screen.continue.alt[0].map = 'nowhere';
    expectError(b, /alt\[0\] 引用不存在的地圖「nowhere」/);
    const b2 = fixture();
    story(b2, 'finale').end_screen.continue.alt[0].if = { can_promote: 8 };
    expectError(b2, /alt\[0\].*can_promote 只能用在對話/);
    const b3 = fixture();
    delete story(b3, 'finale').end_screen.continue.alt[0].if;
    expectError(b3, /alt\[0\] 必須是 \{ if, map, spawn, dialogue\? \}/);
  });

  it('alt_starts：章節要已開放、地圖與 spawn 存在、對話存在', () => {
    const b = fixture();
    alt(b).chapter = 'nope';
    expectError(b, /alt_starts\[0\]\.chapter「nope」不在 chapters 裡/);
    const b2 = fixture();
    alt(b2).map = 'nowhere';
    expectError(b2, /alt_starts\[0\]\.map 引用不存在的地圖「nowhere」/);
    const b3 = fixture();
    alt(b3).dialogue = 'nope';
    expectError(b3, /alt_starts\[0\].*dialogue 引用不存在的對話「nope」/);
  });

  it('alt_starts.state：譜系、道具、隊友、結局都要存在', () => {
    const b = fixture();
    Object.assign(alt(b).state, { lineage: { id: 'trace', rank: 3 }, items: { nope: 1 }, party: ['ghost'], ending: 'gone' });
    const errs = validateBundle(b).join('\n');
    expect(errs).toMatch(/alt_starts\[0\]\.state\.lineage.*沒有開放階位/);
    expect(errs).toMatch(/alt_starts\[0\]\.state\.items 引用不存在的道具「nope」/);
    expect(errs).toMatch(/alt_starts\[0\]\.state\.party 引用不存在的角色「ghost」/);
    expect(errs).toMatch(/alt_starts\[0\]\.state\.ending 引用不存在的結局「gone」/);
  });

  it('隊伍上限也從其他起點檢查：起點已有兩名隊友，開場對話再入隊一名 → 超員', () => {
    const b = fixture();
    alt(b).state.party = ['ada', 'marlo'];
    story(b, 'next1').dialogues[0].nodes[1].effects.push({ join_party: 'herb' });
    expectError(b, /隊伍上限/);
  });

  it('免費可達性也從其他起點出發：起點之後的晉升材料要從起點拿得到', () => {
    const b = fixture();
    // 主線也拿得到 coin（序章給），起點也有 → 沒問題
    story(b, 'finale').dialogues[0].nodes[0].effects.push({ give_item: 'coin' });
    b.lineages[0].ranks.push({ rank: 8, name: '乙', potion: { materials: [{ item: 'coin', count: 1 }], resonance: 0, forced_collapse: 0 } });
    expectOk(b);
    // 起點的預設存檔沒有 coin、起點之後也拿不到 → 從第二部開始的玩家升不了階
    alt(b).state.items = {};
    expectError(b, /alt_starts\[0\]（part2）.*rank 8 的 potion 材料「coin」/);
  });
});

describe('validate：審查修正（結局之後、ending 分流、起點）', () => {
  // 第二部的鎖：鑰匙只在「開場依結局分流」的支線裡拿得到
  const withLockAfterEnding = (b, { viaEnding = 'lamp' } = {}) => {
    b.items.push({ id: 'key', name: '鑰匙' });
    b.maps.find((m) => m.id === 'office2').objects = [{ id: 'gate', x: 1, y: 0, solid: true, look: 'dlg_gate', lock: { flag: 'gate_open', solvable_by: ['nope_tag'], fallback: 'item:key', locked: 'dlg_gate' } }];
    const open = story(b, 'next1').dialogues[0];
    open.nodes[0].branches = [{ if: { ending: viaEnding }, next: 'nk' }];
    open.nodes.push({ id: 'nk', text: '拿到鑰匙。', effects: [{ give_item: 'key' }], next: 'n2' });
    story(b, 'next1').dialogues.push(one('dlg_gate', '門。'));
    delete b.manifest.alt_starts; // 只靠正規路線（終章結局 → continue）分析
    return b;
  };

  it('免費可達性走得到「判定結局 → 結局對話 → 章節結束 → continue」，也認得 ending 條件', () => {
    expectOk(withLockAfterEnding(fixture()));
  });

  it('起點：階位必須是 1～9 的整數、只能有 id／rank', () => {
    for (const lineage of [{ id: 'trace' }, { id: 'trace', rank: 10 }, { id: 'trace', rank: '9' }, { id: 'trace', rank: 9, x: 1 }]) {
      const b = fixture();
      alt(b).state.lineage = lineage;
      expectError(b, /alt_starts\[0\]\.state\.lineage/);
    }
  });

  it('起點：隊友不能重複；晉升紀錄要符合存檔格式，而且和譜系階位一致', () => {
    const b = fixture();
    alt(b).state.party = ['ada', 'ada'];
    expectError(b, /alt_starts\[0\]\.state\.party.*重複/);
    const b2 = fixture();
    alt(b2).state.promotions = [{ lineage: 'trace', rank: 8, forced: false, chapter: null }]; // 譜系還是階 9
    expectError(b2, /alt_starts\[0\]\.state\.promotions/);
  });

  it('起點：已完成章節只能是起點之前的章節；地圖不能是夢境；起點最多 3 個', () => {
    const b = fixture();
    alt(b).state.chapter_done = ['finale', 'next1'];
    expectError(b, /alt_starts\[0\]\.state\.chapter_done/);
    const b2 = fixture();
    b2.maps.find((m) => m.id === 'office2').dream = true;
    expectError(b2, /alt_starts\[0\]\.map.*夢境/);
    const b3 = fixture();
    b3.manifest.alt_starts = [0, 1, 2, 3].map((i) => ({ ...alt(b3), id: `s${i}` }));
    expectError(b3, /alt_starts 最多 3 個/);
  });

  // 遊戲比對 chapter_done 偵測章末：少列前面的章節，那一章的 chapter_end 在之後還會再算一次章末（隊伍上限檢查不模擬）
  it('起點：已完成章節必須是起點之前的全部已開放章節（不能省略或少列）', () => {
    const b = fixture();
    delete alt(b).state.chapter_done;
    expectError(b, /alt_starts\[0\]\.state\.chapter_done 必須列出起點那一章（next1）之前的全部已開放章節（finale）/);
    const b2 = fixture();
    alt(b2).state.chapter_done = [];
    expectError(b2, /alt_starts\[0\]\.state\.chapter_done 必須列出起點那一章（next1）之前的全部已開放章節/);
    const b3 = fixture();
    alt(b3).state.chapter_done = ['finale', 'finale'];
    expectError(b3, /alt_starts\[0\]\.state\.chapter_done 必須列出/);
  });

  it('起點建出來的存檔要讀得回來（直接建一次、跑讀檔驗證）', () => {
    const b = fixture();
    alt(b).state.collapse = 101;
    expectError(b, /alt_starts\[0\]/);
  });

  it('起點的結果不併進主線：只有起點給的道具，主線拿不到 → 照樣報錯', () => {
    const b = fixture();
    b.lineages[0].ranks.push({ rank: 8, name: '乙', potion: { materials: [{ item: 'coin', count: 1 }], resonance: 0, forced_collapse: 0 } });
    // 起點的預設存檔有 coin，但主線（從頭玩）拿不到
    expectError(b, /rank 8 的 potion 材料「coin」無法從免費入口取得/);
  });

  it('隊伍上限：continue.alt 依條件互斥（路線 A 的隊伍不會跑到路線 B 的開場）', () => {
    const b = fixture();
    delete b.manifest.alt_starts;
    const fin = story(b, 'finale');
    // 路線 A：終章時已有兩名隊友；路線 B 的開場會再入隊一名（只有路線 B 會到）
    fin.dialogues[0].nodes[0].effects = [{ set_lineage: { id: 'trace', rank: 9 } }, { join_party: 'marlo' }, { join_party: 'herb' }];
    fin.dialogues.push({ id: 'dlg_route_b', start: 'n1', nodes: [{ id: 'n1', text: '要走哪條路？', choices: [
      { text: 'A', effects: [{ resolve_ending: true }], next: 'END' },
      { text: 'B', effects: [{ leave_party: 'marlo' }, { leave_party: 'herb' }, { set_flag: 'route_b' }, { resolve_ending: true }], next: 'END' },
    ] }] });
    b.maps[0].objects = [{ id: 'sign', x: 1, y: 0, solid: true, look: 'dlg_route_b' }];
    story(b, 'next1').dialogues[1].nodes[0].effects = [{ join_party: 'ada' }];
    expect(validateBundle(b).filter((e) => /隊伍上限/.test(e))).toEqual([]);
  });
});

describe('validate：第二輪審查修正', () => {
  const withGate = (b) => {
    b.items.push({ id: 'key', name: '鑰匙' });
    b.maps.find((m) => m.id === 'office2').objects = [{ id: 'gate', x: 1, y: 0, solid: true, look: 'dlg_gate', lock: { flag: 'gate_open', solvable_by: ['nope_tag'], fallback: 'item:key', locked: 'dlg_gate' } }];
    story(b, 'finale').dialogues[0].nodes[0].effects.push({ give_item: 'key' }); // 主線拿得到
    story(b, 'next1').dialogues.push(one('dlg_gate', '門。'));
    return b;
  };

  it('起點：拿不到鑰匙、門也沒開 → 報錯', () => {
    expectError(withGate(fixture()), /從 manifest\.json：alt_starts\[0\]（part2） 開始的話解不開/);
  });

  it('起點的預設存檔已經打開的門（lock.flag 為 true）不用再解', () => {
    const b = withGate(fixture());
    alt(b).state.flags.gate_open = true;
    expectOk(b);
  });

  it('隊伍上限：依結局互斥（不同結局的開場守門用 ending 條件）', () => {
    const b = fixture();
    delete b.manifest.alt_starts;
    const fin = story(b, 'finale');
    fin.endings = [{ id: 'lamp', title: '燈', if: { flag: 'trusted' }, dialogue: 'dlg_end' }, { id: 'fog', title: '霧', dialogue: 'dlg_end_fog' }];
    fin.dialogues[0].nodes[0].effects = [{ set_lineage: { id: 'trace', rank: 9 } }, { resolve_ending: true }];
    fin.dialogues.push(one('dlg_end_fog', '霧。', { effects: [{ join_party: 'marlo' }, { join_party: 'herb' }, { chapter_end: 'finale' }] }));
    // 開場：只有其中一種結局會再入隊一人（另一種結局已經有兩名隊友），用來測隊伍上限
    const open = story(b, 'next1').dialogues[0];
    open.nodes[0].branches = [{ if: { ending: 'lamp' }, next: 'n_join' }];
    open.nodes.push({ id: 'n_join', text: '有人來了。', effects: [{ join_party: 'ada' }], next: 'n2' });
    expect(validateBundle(b).filter((e) => /隊伍上限/.test(e))).toEqual([]);
  });
});

describe('validate：起點的 allies', () => {
  it('寫了讀檔時會被修正的 allies（不存在的隊友）→ 報錯', () => {
    const b = fixture();
    alt(b).state.allies = { ghost: { rank: 7 } };
    expectError(b, /alt_starts\[0\]：建出來的存檔讀檔時會被修正（allies_reset/);
  });
});
