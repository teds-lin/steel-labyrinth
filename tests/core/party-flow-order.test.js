// 隊伍上限檢查（party-flow.js）：模型處理接續的順序要和遊戲（MapScene 的 runDialogue／runPending）一致，否則會漏報。
// 每一組都有「修正前漏報」的情境，以及「不會因此多報」的對照。
import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { partyOverflow } from '../../web/src/core/party-flow.js';
import { loadBundle } from '../../tools/lib/bundle.mjs';

const node = (id, extra = {}) => ({ id, speaker: null, text: '……', ...extra });
const dlg = (id, nodes) => ({ id, start: nodes[0].id, nodes });
const fx = (id, effects) => dlg(id, [node('n1', { effects, next: 'END' })]);
const G = (d, map = 'm') => ({ goto: { map, spawn: 'default', ...(d ? { dialogue: d } : {}) } });
const ABC = ['ally_a', 'ally_b', 'ally_c'];
const story = (id, dialogues, extra = {}) => ({ id, title: '測試', dialogues, ...extra });
const bundle = (stories, { maps = [{ id: 'm', objects: [{ id: 'o', dialogue: 'dlg_talk' }] }], encounters = [], items = [], start } = {}) => ({
  manifest: { chapters: stories.map((s) => s.id), start: start ?? { dialogue: stories[0].dialogues[0].id } },
  story: stories, maps, encounters, items,
});
const cont = (dialogue, map = 'm') => ({ end_screen: { title: '完', subtitle: '待續', continue: { map, spawn: 'default', dialogue } } });

describe('隊伍上限檢查：resolve_ending 只挑這一章的一個結局（分岔）', () => {
  // 開場兩人；判定對話 resolve_ending
  const open = fx('dlg_open', [{ join_party: 'ally_a' }, { join_party: 'ally_b' }]);
  const talk = fx('dlg_talk', [{ resolve_ending: true }]);

  it('第一個結局的 if 不確定、第二個結局的對話入隊：第二個結局那條路會超員', () => {
    const b = bundle([story('c1', [open, talk,
      fx('dlg_end_a', [{ chapter_end: 'c1' }]),
      fx('dlg_end_b', [{ join_party: 'ally_c' }, { chapter_end: 'c1' }])],
    { endings: [{ id: 'end_a', if: { flag: 'zz' }, dialogue: 'dlg_end_a' }, { id: 'end_b', dialogue: 'dlg_end_b' }] })]);
    expect(partyOverflow(b)).toEqual(ABC);
  });

  it('只看所在那一章的 endings：第二章判定時不會播第一章的結局對話', () => {
    const c1 = story('c1', [open, fx('dlg_c1_judge', [{ resolve_ending: true }]), fx('dlg_end_x', [{ chapter_end: 'c1' }])],
      { endings: [{ id: 'end_x', dialogue: 'dlg_end_x' }], ...cont('dlg_c2_open') });
    const c2 = story('c2', [fx('dlg_c2_open', []), talk, fx('dlg_end_y', [{ join_party: 'ally_c' }, { chapter_end: 'c2' }])],
      { endings: [{ id: 'end_y', dialogue: 'dlg_end_y' }] });
    expect(partyOverflow(bundle([c1, c2]))).toEqual(ABC);
  });

  it('目前章節沒有 endings：同 ending.js，改用唯一一個有 endings 的章節', () => {
    const c1 = story('c1', [open, fx('dlg_c1_judge', [{ resolve_ending: true }])], cont('dlg_c2_open'));
    const c2 = story('c2', [fx('dlg_c2_open', []), fx('dlg_end_y', [{ join_party: 'ally_c' }, { chapter_end: 'c2' }])],
      { endings: [{ id: 'end_y', dialogue: 'dlg_end_y' }] });
    expect(partyOverflow(bundle([c1, c2]))).toEqual(ABC);
  });

  it('下一章依結局分歧：不確定的結局那條路也會走到讀它的那一章', () => {
    const c1 = story('c1', [open, talk, fx('dlg_end_a', [{ chapter_end: 'c1' }]), fx('dlg_end_b', [{ chapter_end: 'c1' }])],
      { endings: [{ id: 'end_a', if: { flag: 'zz' }, dialogue: 'dlg_end_a' }, { id: 'end_b', dialogue: 'dlg_end_b' }], ...cont('dlg_c2_open') });
    const c2 = story('c2', [dlg('dlg_c2_open', [node('n1', { branches: [{ if: { ending: 'end_b' }, next: 'j' }], next: 'END' }), node('j', { effects: [{ join_party: 'ally_c' }], next: 'END' })])]);
    expect(partyOverflow(bundle([c1, c2]))).toEqual(ABC);
  });

  it('結局帶著自己的 id 進下一章：每個結局只走自己的分支，不報（結局換章變成不確定的話會誤報）', () => {
    // end_b 讓 ally_b 離隊；下一章 end_a 走「離隊再入隊」、其他結局走「入隊」。只有 end_a 的世界走到「入隊」才會超員
    const c1 = story('c1', [open, talk, fx('dlg_end_a', [{ chapter_end: 'c1' }]), fx('dlg_end_b', [{ leave_party: 'ally_b' }, { chapter_end: 'c1' }])],
      { endings: [{ id: 'end_a', if: { flag: 'zz' }, dialogue: 'dlg_end_a' }, { id: 'end_b', dialogue: 'dlg_end_b' }], ...cont('dlg_c2_open') });
    const c2 = story('c2', [dlg('dlg_c2_open', [node('n1', { branches: [{ if: { ending: 'end_a' }, next: 'na' }], next: 'nb' }),
      node('na', { effects: [{ leave_party: 'ally_b' }, { join_party: 'ally_c' }], next: 'END' }), node('nb', { effects: [{ join_party: 'ally_c' }], next: 'END' })])]);
    expect(partyOverflow(bundle([c1, c2]))).toBe(null);
  });

  it('結局隔一章才讀（中間那一章沒有 ending 條件）：結局照樣帶到讀它的那一章', () => {
    const c1 = story('c1', [open, talk, fx('dlg_end_a', [{ chapter_end: 'c1' }]), fx('dlg_end_b', [{ chapter_end: 'c1' }])],
      { endings: [{ id: 'end_a', if: { flag: 'zz' }, dialogue: 'dlg_end_a' }, { id: 'end_b', dialogue: 'dlg_end_b' }], ...cont('dlg_c2_open') });
    const c2 = story('c2', [fx('dlg_c2_open', []), fx('dlg_c2_end', [{ chapter_end: 'c2' }])], cont('dlg_c3_open'));
    const c3 = story('c3', [dlg('dlg_c3_open', [node('n1', { branches: [{ if: { ending: 'end_b' }, next: 'j' }], next: 'END' }), node('j', { effects: [{ join_party: 'ally_c' }], next: 'END' })])]);
    const b = bundle([c1, c2, c3], { maps: [{ id: 'm', objects: [{ id: 'o', dialogue: 'dlg_talk' }, { id: 'p', dialogue: 'dlg_c2_end' }] }] });
    expect(partyOverflow(b)).toEqual(ABC);
  });

  it('前一章設的追蹤旗標之後只在結局的 if 讀：照樣帶進判定的那一章（不會被當成沒設而跳過那個結局）', () => {
    // fk 被含入隊的對話讀取（追蹤中）、第一章就設好；第二章只有結局的 if 讀它
    const c1 = story('c1', [fx('dlg_open', [{ join_party: 'ally_a' }, { join_party: 'ally_b' }, { set_flag: 'fk' }]),
      dlg('dlg_side', [node('n1', { branches: [{ if: { flag: 'fk' }, next: 'END' }], next: 'j' }), node('j', { effects: [{ join_party: 'ally_a' }], next: 'END' })]),
      fx('dlg_end1', [{ chapter_end: 'c1' }])], cont('dlg_c2_open'));
    const c2 = story('c2', [fx('dlg_c2_open', []), talk,
      fx('dlg_end_a', [{ join_party: 'ally_c' }, { chapter_end: 'c2' }]),
      fx('dlg_end_b', [{ chapter_end: 'c2' }])],
    { endings: [{ id: 'end_a', if: { flag: 'fk' }, dialogue: 'dlg_end_a' }, { id: 'end_b', dialogue: 'dlg_end_b' }] });
    const b = bundle([c1, c2], { maps: [{ id: 'm', objects: [{ id: 'o', dialogue: 'dlg_talk' }, { id: 'p', dialogue: 'dlg_end1' }] }] });
    expect(partyOverflow(b)).toEqual(ABC);
  });

  it('對照：第一個結局的 if 用追蹤中的旗標、判定時一定不成立：跳過它，不報', () => {
    // fk 被含入隊的對話讀取（追蹤中），但從來沒有設
    const b = bundle([story('c1', [open, talk,
      dlg('dlg_side', [node('n1', { branches: [{ if: { flag: 'fk' }, next: 'END' }], next: 'j' }), node('j', { effects: [{ join_party: 'ally_a' }], next: 'END' })]),
      fx('dlg_end_a', [{ join_party: 'ally_c' }, { chapter_end: 'c1' }]),
      fx('dlg_end_b', [{ chapter_end: 'c1' }])],
    { endings: [{ id: 'end_a', if: { flag: 'fk' }, dialogue: 'dlg_end_a' }, { id: 'end_b', dialogue: 'dlg_end_b' }] })]);
    expect(partyOverflow(b)).toBe(null);
  });

  it('對照：第一個結局沒有 if（一定成立），後面的結局永遠不會播：不報', () => {
    const b = bundle([story('c1', [open, talk,
      fx('dlg_end_a', [{ chapter_end: 'c1' }]),
      fx('dlg_end_b', [{ join_party: 'ally_c' }, { chapter_end: 'c1' }])],
    { endings: [{ id: 'end_a', dialogue: 'dlg_end_a' }, { id: 'end_b', dialogue: 'dlg_end_b' }] })]);
    expect(partyOverflow(b)).toBe(null);
  });

  it('對照：第一個結局的 if 用追蹤中的旗標、判定時一定成立：只走第一個結局，不報', () => {
    // fk 被含入隊的對話讀取（追蹤中）；開場就設好
    const b = bundle([story('c1', [fx('dlg_open', [{ join_party: 'ally_a' }, { join_party: 'ally_b' }, { set_flag: 'fk' }]), talk,
      dlg('dlg_side', [node('n1', { branches: [{ if: { flag: 'fk' }, next: 'END' }], next: 'j' }), node('j', { effects: [{ join_party: 'ally_a' }], next: 'END' })]),
      fx('dlg_end_a', [{ chapter_end: 'c1' }]),
      fx('dlg_end_b', [{ join_party: 'ally_c' }, { chapter_end: 'c1' }])],
    { endings: [{ id: 'end_a', if: { flag: 'fk' }, dialogue: 'dlg_end_a' }, { id: 'end_b', dialogue: 'dlg_end_b' }] })]);
    expect(partyOverflow(b)).toBe(null);
  });

  it('對照：下一章依結局分歧，判定一定是第一個結局：不報', () => {
    const c1 = story('c1', [open, talk, fx('dlg_end_a', [{ chapter_end: 'c1' }]), fx('dlg_end_b', [{ chapter_end: 'c1' }])],
      { endings: [{ id: 'end_a', dialogue: 'dlg_end_a' }, { id: 'end_b', dialogue: 'dlg_end_b' }], ...cont('dlg_c2_open') });
    const c2 = story('c2', [dlg('dlg_c2_open', [node('n1', { branches: [{ if: { ending: 'end_b' }, next: 'j' }], next: 'END' }), node('j', { effects: [{ join_party: 'ally_c' }], next: 'END' })])]);
    expect(partyOverflow(bundle([c1, c2]))).toBe(null);
  });
});

describe('隊伍上限檢查：遭遇的 on_win.effects 留下的接續', () => {
  // 開場兩人；對話打遭遇
  const open = fx('dlg_open', [{ join_party: 'ally_a' }, { join_party: 'ally_b' }]);
  const join = fx('dlg_join', [{ join_party: 'ally_c' }]);
  const leave = fx('dlg_leave', [{ leave_party: 'ally_b' }]);

  it('on_win.effects 先套用（接續寫進待處理），on_win.dialogue 先播：入隊對話先、goto 離隊後，會超員', () => {
    const b = bundle([story('c1', [open, fx('dlg_talk', [{ battle: 'enc_x' }]), join, leave])],
      { encounters: [{ id: 'enc_x', on_win: { effects: [G('dlg_leave')], dialogue: 'dlg_join' } }] });
    expect(partyOverflow(b)).toEqual(ABC);
  });

  it('對照：反過來（on_win.dialogue 離隊、effects 的 goto 入隊）：先離隊再入隊，不報', () => {
    const b = bundle([story('c1', [open, fx('dlg_talk', [{ battle: 'enc_x' }]), join, leave])],
      { encounters: [{ id: 'enc_x', on_win: { effects: [G('dlg_join')], dialogue: 'dlg_leave' } }] });
    expect(partyOverflow(b)).toBe(null);
  });

  it('沒有 on_win.dialogue：接續留著，同一批後面的 goto 先播（入隊），之後才輪到它（離隊），會超員', () => {
    const b = bundle([story('c1', [open, fx('dlg_talk', [{ battle: 'enc_x' }, G('dlg_join')]), join, leave])],
      { encounters: [{ id: 'enc_x', on_win: { effects: [G('dlg_leave')] } }] });
    expect(partyOverflow(b)).toEqual(ABC);
  });

  it('對照：反過來（遭遇留下的 goto 入隊、同一批後面的 goto 離隊）：先離隊再入隊，不報', () => {
    const b = bundle([story('c1', [open, fx('dlg_talk', [{ battle: 'enc_x' }, G('dlg_leave')]), join, leave])],
      { encounters: [{ id: 'enc_x', on_win: { effects: [G('dlg_join')] } }] });
    expect(partyOverflow(b)).toBe(null);
  });
});

describe('隊伍上限檢查：遭遇的保守分支（逃跑、重新挑戰）', () => {
  const open = fx('dlg_open', [{ join_party: 'ally_a' }, { join_party: 'ally_b' }]);
  const leave = fx('dlg_leave', [{ leave_party: 'ally_b' }]);
  // fr 被含入隊的對話讀取（追蹤中）；dlg_join 是自由入口：fr 設了才讓 ally_c 入隊
  const gatedJoin = dlg('dlg_join', [node('n1', { branches: [{ if: { flag: 'fr' }, next: 'j' }], next: 'END' }), node('j', { effects: [{ join_party: 'ally_c' }], next: 'END' })]);
  const maps = [{ id: 'm', objects: [{ id: 'o', dialogue: 'dlg_talk' }, { id: 'p', dialogue: 'dlg_join' }] }];

  it('可逃跑的遭遇：逃跑就沒有 on_win（不離隊），接著 goto 入隊，會超員', () => {
    const b = bundle([story('c1', [open, fx('dlg_talk', [{ battle: 'enc_x' }, G('dlg_j')]), fx('dlg_j', [{ join_party: 'ally_c' }])])],
      { encounters: [{ id: 'enc_x', can_flee: true, on_win: { effects: [{ leave_party: 'ally_b' }] } }] });
    expect(partyOverflow(b)).toEqual(ABC);
  });

  it('重新挑戰清掉 pending：同一批前一場遭遇留下的 goto（離隊）消失，之後入隊會超員', () => {
    const b = bundle([story('c1', [open, fx('dlg_talk', [{ set_flag: 'fr' }, { battle: 'enc_x' }, { battle: 'enc_y' }]), gatedJoin, leave])],
      { maps, encounters: [{ id: 'enc_x', on_win: { effects: [G('dlg_leave')] } }, { id: 'enc_y', on_win: { effects: [] } }] });
    expect(partyOverflow(b)).toEqual(ABC);
  });

  it('對照：前一場遭遇的離隊放在 on_win.dialogue（打完馬上播，不留在 pending）：重新挑戰清不掉，不報', () => {
    const b = bundle([story('c1', [open, fx('dlg_talk', [{ set_flag: 'fr' }, { battle: 'enc_x' }, { battle: 'enc_y' }]), gatedJoin, leave])],
      { maps, encounters: [{ id: 'enc_x', on_win: { dialogue: 'dlg_leave' } }, { id: 'enc_y', on_win: { effects: [] } }] });
    expect(partyOverflow(b)).toBe(null);
  });
});

describe('隊伍上限檢查：只有目前章節的 chapter_end 算章末', () => {
  // 第一章的遭遇 enc_g 贏了播第一章的章末對話；第二章再打一次 enc_g、接著打 enc_x（入隊）
  const rematch = (secondJoin) => bundle([
    story('c1', [fx('dlg_open', [{ join_party: 'ally_c' }]), fx('dlg_boss', [{ battle: 'enc_g' }]), fx('dlg_c1_end', [{ chapter_end: 'c1' }])], cont(null)),
    story('c2', [fx('dlg_c2_join', [{ join_party: 'ally_b' }]), fx('dlg_c2_rematch', [{ battle: 'enc_g' }, { battle: 'enc_x' }]), fx('dlg_c2_end', [{ chapter_end: 'c2' }])]),
  ], {
    maps: [{ id: 'm', objects: [{ id: 'o1', dialogue: 'dlg_boss' }, { id: 'o2', dialogue: 'dlg_c2_join' }, { id: 'o3', dialogue: 'dlg_c2_rematch' }, { id: 'o4', dialogue: 'dlg_c2_end' }] }],
    encounters: [{ id: 'enc_g', on_win: { dialogue: 'dlg_c1_end' } }, { id: 'enc_x', on_win: { effects: secondJoin } }],
  });
  it('已經結束過的章節的 chapter_end 不算章末：同一批後面的遭遇照打（入隊），會超員', () => {
    expect(partyOverflow(rematch([{ join_party: 'ally_a' }]))).toEqual(ABC);
  });
  it('對照：後面的遭遇不入隊：不報', () => {
    expect(partyOverflow(rematch([]))).toBe(null);
  });
});

describe('隊伍上限檢查：前面章節檔案裡的對話在之後的章節重播', () => {
  // 共用地圖上的 NPC（第一章檔案）只設旗標；第一章章末清掉旗標，第二章再跟 NPC 說話又會設回來
  const crossfile = (npcEffects) => bundle([
    story('c1', [fx('dlg_open', [{ join_party: 'ally_a' }]), fx('dlg_npc', npcEffects), fx('dlg_c1_end', [{ clear_flag: 'fk' }, { chapter_end: 'c1' }])], cont(null)),
    story('c2', [dlg('dlg_gate', [node('n1', { effects: [{ join_party: 'ally_b' }], branches: [{ if: { flag: 'fk' }, next: 'j' }], next: 'END' }), node('j', { effects: [{ join_party: 'ally_c' }], next: 'END' })]),
      fx('dlg_c2_end', [{ chapter_end: 'c2' }])]),
  ], { maps: [{ id: 'm', objects: [{ id: 'npc', dialogue: 'dlg_npc' }, { id: 'o1', dialogue: 'dlg_c1_end' }, { id: 'o2', dialogue: 'dlg_gate' }, { id: 'o3', dialogue: 'dlg_c2_end' }] }] });
  it('只設旗標的 NPC 對話在下一章重播：旗標可能又設回來，會超員', () => {
    expect(partyOverflow(crossfile([{ set_flag: 'fk' }]))).toEqual(ABC);
  });
  it('對照（假設 A）：前一章含入隊的對話不在之後的章節重播', () => {
    // NPC 對話讓 ally_c 入隊又離隊、並設旗標：假設 A 不重播它，第二章 fk 確定沒設
    expect(partyOverflow(crossfile([{ join_party: 'ally_c' }, { leave_party: 'ally_c' }, { set_flag: 'fk' }]))).toBe(null);
  });
});

describe('隊伍上限檢查：重播的對話（篩選、存活範圍、不動點）', () => {
  const objs = (...ids) => ids.map((d, i) => ({ id: `o${i}`, dialogue: d }));
  const gate = (cond) => dlg('dlg_gate', [node('n1', { effects: [{ join_party: 'ally_b' }], branches: [{ if: cond, next: 'j' }], next: 'END' }), node('j', { effects: [{ join_party: 'ally_c' }], next: 'END' })]);
  // 第一章的 NPC 要第二章的旗標才走到接續（battle 或 goto），接到第二章的章末；另一個章末用值班表收成一人
  const replayEnd = (npcNext, encounters = []) => bundle([
    story('c1', [fx('dlg_open', [{ join_party: 'ally_a' }]),
      dlg('dlg_npc', [node('n1', { branches: [{ if: { flag: 'c2_ready' }, next: 'n2' }], next: 'END' }), node('n2', { effects: [npcNext], next: 'END' })]),
      fx('dlg_c1_end', [{ chapter_end: 'c1' }])], cont(null)),
    story('c2', [fx('dlg_c2_join', [{ join_party: 'ally_b' }, { set_flag: 'c2_ready' }]), fx('dlg_c2_fin', [{ chapter_end: 'c2' }]),
      fx('dlg_c2_alt_end', [{ set_party: ['ally_a'] }, { chapter_end: 'c2' }])], cont(null)),
    story('c3', [fx('dlg_c3_join', [{ join_party: 'ally_c' }]), fx('dlg_c3_end', [{ chapter_end: 'c3' }])]),
  ], { maps: [{ id: 'm', objects: objs('dlg_npc', 'dlg_c1_end', 'dlg_c2_join', 'dlg_c2_alt_end', 'dlg_c3_join', 'dlg_c3_end') }], encounters });
  // validate 會擋下這種資料（前章檔案的流程往後跳到之後章節的章末）；這裡直接測模型的保險
  it('前章的 NPC 經 battle → on_win.dialogue 接到本章的章末（validate 會擋，測模型的保險）：照樣重播，會超員', () => {
    expect(partyOverflow(replayEnd({ battle: 'enc_x' }, [{ id: 'enc_x', on_win: { dialogue: 'dlg_c2_fin' } }]))).toEqual(ABC);
  });
  it('前章的 NPC 經 goto 接到本章的章末（validate 會擋，測模型的保險）：照樣重播，會超員', () => {
    expect(partyOverflow(replayEnd(G('dlg_c2_fin')))).toEqual(ABC);
  });

  // 重播的 NPC 讀 f2（第二章只有它讀）才設 fk：f2 要留在第二章的存活範圍裡
  const replayReads = (withSetter) => bundle([
    story('c1', [fx('dlg_open', [{ join_party: 'ally_a' }]),
      dlg('dlg_npc', [node('n1', { branches: [{ if: { flag: 'f2' }, next: 's' }], next: 'END' }), node('s', { effects: [{ set_flag: 'fk' }], next: 'END' })]),
      ...(withSetter ? [fx('dlg_set_f2', [{ set_flag: 'f2' }])] : []),
      dlg('dlg_c1_p', [node('n1', { branches: [{ if: { flag: 'f2' }, next: 'q' }], next: 'END' }), node('q', { effects: [{ join_party: 'ally_a' }], next: 'END' })]),
      fx('dlg_c1_end', [{ clear_flag: 'fk' }, { chapter_end: 'c1' }])], cont(null)),
    story('c2', [gate({ flag: 'fk' }), fx('dlg_c2_end', [{ chapter_end: 'c2' }])]),
  ], { maps: [{ id: 'm', objects: objs('dlg_npc', ...(withSetter ? ['dlg_set_f2'] : []), 'dlg_c1_p', 'dlg_c1_end', 'dlg_gate', 'dlg_c2_end') }] });
  it('重播的對話讀到的旗標也算存活範圍（之後讀不到的旗標才拿掉）：會超員', () => {
    expect(partyOverflow(replayReads(true))).toEqual(ABC);
  });
  it('對照：沒有人設 f2：不報', () => {
    expect(partyOverflow(replayReads(false))).toBe(null);
  });

  it('重播的 NPC 只 clear_flag：照樣重播，會超員', () => {
    const b = (withNpc) => bundle([
      story('c1', [fx('dlg_open', [{ join_party: 'ally_a' }]), ...(withNpc ? [fx('dlg_npc', [{ clear_flag: 'fk' }])] : []), fx('dlg_c1_end', [{ set_flag: 'fk' }, { chapter_end: 'c1' }])], cont(null)),
      story('c2', [gate({ not_flag: 'fk' }), fx('dlg_c2_end', [{ chapter_end: 'c2' }])]),
    ], { maps: [{ id: 'm', objects: objs(...(withNpc ? ['dlg_npc'] : []), 'dlg_c1_end', 'dlg_gate', 'dlg_c2_end') }] });
    expect(partyOverflow(b(true))).toEqual(ABC);
    expect(partyOverflow(b(false))).toBe(null);
  });

  it('重播的 NPC 重新判定結局（resolve_ending）：下一章依結局分歧，會超員', () => {
    const b = (withSetter) => bundle([
      story('c1', [fx('dlg_open', [{ join_party: 'ally_a' }]),
        dlg('dlg_c1_p', [node('n1', { branches: [{ if: { flag: 'zz' }, next: 'q' }], next: 'END' }), node('q', { effects: [{ join_party: 'ally_a' }], next: 'END' })]),
        fx('dlg_npc', [{ resolve_ending: true }]),
        fx('dlg_end_a', [{ chapter_end: 'c1' }]), fx('dlg_end_b', [{ chapter_end: 'c1' }])],
      { endings: [{ id: 'end_a', if: { flag: 'zz' }, dialogue: 'dlg_end_a' }, { id: 'end_b', dialogue: 'dlg_end_b' }], ...cont(null) }),
      story('c2', [...(withSetter ? [fx('dlg_set_zz', [{ set_flag: 'zz' }])] : []), gate({ ending: 'end_a' }), fx('dlg_c2_end', [{ chapter_end: 'c2' }])]),
    ], { maps: [{ id: 'm', objects: objs('dlg_c1_p', 'dlg_npc', ...(withSetter ? ['dlg_set_zz'] : []), 'dlg_gate', 'dlg_c2_end') }] });
    expect(partyOverflow(b(true))).toEqual(ABC);
    expect(partyOverflow(b(false))).toBe(null);
  });
});

describe('隊伍上限檢查：同一段對話有章末和沒有章末兩種結果', () => {
  // 對話先打遭遇（贏了入隊），再選「結束這一章」或「再等等」：選再等等的那條路，遭遇照打、會超員
  for (const order of ['章末在前', '章末在後']) {
    it(`選項順序：${order}，兩種結果都要留著`, () => {
      const end = { text: '結束', effects: [{ chapter_end: 'c1' }], next: 'END' };
      const stay = { text: '再等等', next: 'END' };
      const b = bundle([story('c1', [fx('dlg_open', [{ join_party: 'ally_a' }, { join_party: 'ally_b' }]),
        dlg('dlg_talk', [node('n1', { effects: [{ battle: 'enc_x' }], choices: order === '章末在前' ? [end, stay] : [stay, end] })])])],
      { encounters: [{ id: 'enc_x', on_win: { effects: [{ join_party: 'ally_c' }] } }] });
      expect(partyOverflow(b)).toEqual(ABC);
    });
  }
});

describe('隊伍上限檢查：wake 的對話', () => {
  it('醒來後播 wake 帶的對話（接續）：入隊，會超員', () => {
    const b = bundle([story('c1', [fx('dlg_open', [{ join_party: 'ally_a' }, { join_party: 'ally_b' }]),
      fx('dlg_talk', [{ wake: { dialogue: 'dlg_j' } }]), fx('dlg_j', [{ join_party: 'ally_c' }])])]);
    expect(partyOverflow(b)).toEqual(ABC);
  });
});

describe('隊伍上限檢查：一批處理完再取一次 pending', () => {
  it('子對話打的遭遇（沒有 on_win.dialogue）留下的 goto，在子對話這一批處理完時就處理，早於外層這一批剩下的', () => {
    const b = bundle([story('c1', [fx('dlg_open', [{ join_party: 'ally_a' }, { join_party: 'ally_b' }]),
      fx('dlg_talk', [G('dlg_sub'), G('dlg_leave')]), fx('dlg_sub', [{ battle: 'enc_x' }]),
      fx('dlg_join', [{ join_party: 'ally_c' }]), fx('dlg_leave', [{ leave_party: 'ally_b' }])])],
    { encounters: [{ id: 'enc_x', on_win: { effects: [G('dlg_join')] } }] });
    expect(partyOverflow(b)).toEqual(ABC);
  });
});

describe('隊伍上限檢查：晉升、交談、交換的選項繞回中樞', () => {
  // 中樞選單的選項帶 promote／open_chat／open_trade、next 繞回自己：不播劇情對話、不改變世界，不可以報成循環或超員
  const hub = (eff, { overflow = false } = {}) => bundle([story('c1', [
    fx('dlg_open', [{ join_party: 'ally_a' }]),
    dlg('dlg_hub', [node('h', { choices: [{ text: '做', effects: [eff], next: 'h' },
      { text: '走', effects: [{ join_party: 'ally_b' }, ...(overflow ? [{ join_party: 'ally_c' }] : [{ leave_party: 'ally_b' }])], next: 'END' }] })]),
    fx('dlg_x', [{ join_party: 'ally_c' }, { leave_party: 'ally_c' }])])],
  { maps: [{ id: 'm', objects: [{ id: 'o', dialogue: 'dlg_hub' }, { id: 'p', dialogue: 'dlg_x' }] }] });
  for (const [name, eff] of [['promote', { promote: { lineage: 'lin_x', rank: 8 } }], ['open_chat', { open_chat: 'guest_x' }], ['open_trade', { open_trade: 'guest_x' }]]) {
    it(`${name}：不會誤報`, () => {
      expect(partyOverflow(hub(eff))).toBe(null);
    });
    it(`${name}：同樣的中樞、離開時真的超員：照樣報出來`, () => {
      expect(partyOverflow(hub(eff, { overflow: true }))).toEqual(ABC);
    });
  }
});

describe('隊伍上限檢查：道具 field_effects 留下的接續', () => {
  // 開場一人。道具接到「ally_b 在隊上才讓 ally_c 入隊」的對話；dlg_talk 本身 ally_b 入隊、接續 goto 讓 ally_b 離隊
  const open = fx('dlg_open', [{ join_party: 'ally_a' }]);
  const gated = dlg('dlg_gated', [node('n1', { branches: [{ if: { in_party: 'ally_b' }, next: 'j' }], next: 'END' }), node('j', { effects: [{ join_party: 'ally_c' }], next: 'END' })]);
  const leave = fx('dlg_leave', [{ leave_party: 'ally_b' }]);

  it('道具的接續等下一段對話播完才處理（在那段對話自己的接續之前）：ally_b 還在隊上，會超員', () => {
    const b = bundle([story('c1', [open, fx('dlg_talk', [{ join_party: 'ally_b' }, G('dlg_leave')]), gated, leave])],
      { items: [{ id: 'it_x', name: '測試道具', desc: '…', field_effects: [G('dlg_gated')] }] });
    expect(partyOverflow(b)).toEqual(ABC);
  });

  it('下一段對話不影響隊伍（模型平常略過）也會把道具的接續取出來處理', () => {
    // 開場兩人；唯一會動隊伍的自由入口是讓 ally_b 離隊。跟不相干的 NPC 說話（dlg_talk）時，道具的接續在 ally_b 還在時處理
    const b = bundle([story('c1', [fx('dlg_open', [{ join_party: 'ally_a' }, { join_party: 'ally_b' }]), fx('dlg_talk', []), gated, leave])],
      { maps: [{ id: 'm', objects: [{ id: 'o', dialogue: 'dlg_talk' }, { id: 'p', dialogue: 'dlg_leave' }] }],
        items: [{ id: 'it_x', name: '測試道具', desc: '…', field_effects: [G('dlg_gated')] }] });
    expect(partyOverflow(b)).toEqual(ABC);
  });

  it('存檔再讀檔會清掉 pending：道具設的旗標還在、接續（離隊）沒了，之後入隊會超員', () => {
    // 道具設 fu 並 goto 離隊；dlg_talk 接續的 dlg_fu 要 fu 才讓 ally_c 入隊。不存檔的話離隊一定先處理
    const fu = dlg('dlg_fu', [node('n1', { branches: [{ if: { flag: 'fu' }, next: 'j' }], next: 'END' }), node('j', { effects: [{ join_party: 'ally_c' }], next: 'END' })]);
    const b = bundle([story('c1', [fx('dlg_open', [{ join_party: 'ally_a' }, { join_party: 'ally_b' }]), fx('dlg_talk', [G('dlg_fu')]), fu, leave])],
      { items: [{ id: 'it_x', name: '測試道具', desc: '…', field_effects: [{ set_flag: 'fu' }, G('dlg_leave')] }] });
    expect(partyOverflow(b)).toEqual(ABC);
  });

  it('留下的待處理照使用的先後處理：後用的道具排在後面（集合裡排序在前的不一定先處理）', () => {
    // it_x 接到「ally_c 入隊」；it_y 先讓 ally_c 離隊、再接到「ally_c 在隊上才讓 ally_b 入隊」。
    // 先用 it_x 再用 it_y、之後才播對話：取出時 ally_c 先入隊，it_y 的接續看到 ally_c 在隊上，會超員
    const b = bundle([story('c1', [fx('dlg_open', [{ join_party: 'ally_a' }]), fx('dlg_talk', []),
      fx('dlg_zx', [{ join_party: 'ally_c' }]),
      dlg('dlg_ay', [node('n1', { branches: [{ if: { in_party: 'ally_c' }, next: 'j' }], next: 'END' }), node('j', { effects: [{ join_party: 'ally_b' }], next: 'END' })])])],
    { items: [{ id: 'it_x', name: '測試道具', desc: '…', field_effects: [G('dlg_zx')] },
      { id: 'it_y', name: '測試道具', desc: '…', field_effects: [{ leave_party: 'ally_c' }, G('dlg_ay')] }] });
    expect(partyOverflow(b)).toEqual(ABC);
  });

  // 每個道具 goto 一段讓同一人入隊又離隊的對話：世界只差在留下的待處理是哪幾個（集合，不是排列）
  const many = (n, { overflow = false } = {}) => {
    const items = [];
    const ds = [];
    for (let i = 0; i < n; i++) {
      items.push({ id: `it_${i}`, name: '測試道具', desc: '…', field_effects: [G(`dlg_i${i}`)] });
      ds.push(fx(`dlg_i${i}`, overflow && i === n - 1 ? [{ join_party: 'ally_a' }, { join_party: 'ally_b' }, { join_party: 'ally_c' }] : [{ join_party: 'ally_a' }, { leave_party: 'ally_a' }]));
    }
    return bundle([story('c1', [fx('dlg_open', [{ join_party: 'ally_b' }, { join_party: 'ally_c' }, { leave_party: 'ally_c' }]), fx('dlg_talk', []), ...ds])], { items });
  };
  for (const n of [8, 10]) {
    it(`${n} 個會留下不同接續的道具：在合理時間內算完（不會因為排列而爆量）`, () => {
      const t = performance.now();
      expect(partyOverflow(many(n))).toBe(null);
      expect(performance.now() - t).toBeLessThan(8000);
    }, 30000);
  }
  it('同樣 8 個道具、其中一個真的會超員：照樣報出來', () => {
    expect(partyOverflow(many(8, { overflow: true }))).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });

  it('對照：那段對話的接續在道具的接續之後（ally_b 先離隊）：不會在兩人之外再多一人，不報', () => {
    // dlg_talk 本身就讓 ally_b 離隊（不靠接續）：道具的接續處理時 ally_b 已經不在
    const b = bundle([story('c1', [open, fx('dlg_talk', [{ join_party: 'ally_b' }, { leave_party: 'ally_b' }]), gated, leave])],
      { items: [{ id: 'it_x', name: '測試道具', desc: '…', field_effects: [G('dlg_gated')] }] });
    expect(partyOverflow(b)).toBe(null);
  });
});

describe('隊伍上限檢查：進入有 on_enter 的地圖', () => {
  // 開場 ally_b；dlg_talk 讓 ally_a 入隊後 goto（或入夢）到地圖 m2，goto 的對話讓 ally_a 離隊
  const open = fx('dlg_open', [{ join_party: 'ally_b' }]);
  const leaveA = fx('dlg_leave', [{ leave_party: 'ally_a' }]);
  const enter = fx('dlg_enter', [{ join_party: 'ally_c' }, { leave_party: 'ally_c' }]);
  const maps = (onEnter = 'dlg_enter') => [{ id: 'm', objects: [{ id: 'o', dialogue: 'dlg_talk' }] }, { id: 'm2', ...(onEnter ? { on_enter: onEnter } : {}), objects: [] }];

  it('goto：先播 on_enter（第一次進入）再播 goto 的對話：on_enter 播的時候 ally_a 還在，會超員', () => {
    const b = bundle([story('c1', [open, fx('dlg_talk', [{ join_party: 'ally_a' }, G('dlg_leave', 'm2')]), leaveA, enter])], { maps: maps() });
    expect(partyOverflow(b)).toEqual(ABC);
  });

  it('enter_dream：入夢時播 on_enter，之後才輪到同一批後面的接續（離隊），會超員', () => {
    const b = bundle([story('c1', [open, fx('dlg_talk', [{ join_party: 'ally_a' }, { enter_dream: { map: 'm2', spawn: 'default' } }, G('dlg_leave')]), leaveA, enter])], { maps: maps() });
    expect(partyOverflow(b)).toEqual(ABC);
  });

  it('下一章的開場：先播 continue 地圖的 on_enter，再播 continue 的對話', () => {
    // 第一章結束時只有 ally_a；第二章 on_enter 讓 ally_c 入隊，開場對話讓 ally_b 暫時入隊
    const c1 = story('c1', [fx('dlg_open', [{ join_party: 'ally_a' }]), fx('dlg_end1', [{ chapter_end: 'c1' }])], cont('dlg_c2_open', 'm2'));
    const c2 = story('c2', [fx('dlg_c2_open', [{ join_party: 'ally_b' }, { leave_party: 'ally_b' }]), fx('dlg_enter', [{ join_party: 'ally_c' }])]);
    const b = bundle([c1, c2], { maps: [{ id: 'm', objects: [{ id: 'o', dialogue: 'dlg_end1' }] }, { id: 'm2', on_enter: 'dlg_enter', objects: [] }] });
    expect(partyOverflow(b)).toEqual(ABC);
  });

  it('goto：不是第一次進入（on_enter 不播），goto 的對話入隊，會超員', () => {
    // on_enter 讓 ally_b 離隊；第一次進入的話先離隊再入隊
    const b = bundle([story('c1', [fx('dlg_open', [{ join_party: 'ally_a' }, { join_party: 'ally_b' }]), fx('dlg_talk', [G('dlg_j', 'm2')]),
      fx('dlg_j', [{ join_party: 'ally_c' }]), fx('dlg_oe', [{ leave_party: 'ally_b' }])])],
    { maps: [{ id: 'm', objects: [{ id: 'o', dialogue: 'dlg_talk' }] }, { id: 'm2', on_enter: 'dlg_oe', objects: [] }] });
    expect(partyOverflow(b)).toEqual(ABC);
  });

  it('下一章的開場：continue 的地圖不是第一次進入（on_enter 不播），開場對話入隊，會超員', () => {
    const c1 = story('c1', [fx('dlg_open', [{ join_party: 'ally_a' }, { join_party: 'ally_b' }]), fx('dlg_end1', [{ chapter_end: 'c1' }])], cont('dlg_c2_open', 'm2'));
    const c2 = story('c2', [fx('dlg_c2_open', [{ join_party: 'ally_c' }]), fx('dlg_oe', [{ leave_party: 'ally_b' }])]);
    const b = bundle([c1, c2], { maps: [{ id: 'm', objects: [{ id: 'o', dialogue: 'dlg_end1' }] }, { id: 'm2', on_enter: 'dlg_oe', objects: [] }] });
    expect(partyOverflow(b)).toEqual(ABC);
  });

  it('新遊戲：先播起點的對話再播起點地圖的 on_enter', () => {
    // on_enter 只在第一次（旗標守門）、而且 ally_b 在隊上時讓 ally_c 暫時入隊；起點的對話讓 ally_a、ally_b 入隊
    const oe = dlg('dlg_oe', [node('n2', { branches: [{ if: { all: [{ in_party: 'ally_b' }, { not_flag: 'oe_seen' }] }, next: 'j' }], next: 'n3' }),
      node('j', { effects: [{ join_party: 'ally_c' }, { leave_party: 'ally_c' }], next: 'n3' }), node('n3', { effects: [{ set_flag: 'oe_seen' }], next: 'END' })]);
    const b = bundle([story('c1', [fx('dlg_open', [{ join_party: 'ally_a' }, { join_party: 'ally_b' }]), oe])],
      { maps: [{ id: 'm0', on_enter: 'dlg_oe', objects: [] }], start: { map: 'm0', spawn: 'default', dialogue: 'dlg_open' } });
    expect(partyOverflow(b)).toEqual(ABC);
  });

  it('goto 沒帶 dialogue、目的地圖有 on_enter：照樣播 on_enter，之後才輪到同一批後面的接續（離隊），會超員', () => {
    const b = bundle([story('c1', [open, fx('dlg_talk', [{ join_party: 'ally_a' }, G(null, 'm2'), G('dlg_leave')]), leaveA, enter])], { maps: maps() });
    expect(partyOverflow(b)).toEqual(ABC);
  });

  it('enter_dream：不是第一次進入（on_enter 不播），接著 goto 入隊，會超員', () => {
    const b = bundle([story('c1', [fx('dlg_open', [{ join_party: 'ally_a' }, { join_party: 'ally_b' }]),
      fx('dlg_talk', [{ enter_dream: { map: 'm2', spawn: 'default' } }, G('dlg_join')]),
      fx('dlg_join', [{ join_party: 'ally_c' }]), fx('dlg_oe', [{ leave_party: 'ally_b' }])])],
    { maps: [{ id: 'm', objects: [{ id: 'o', dialogue: 'dlg_talk' }] }, { id: 'm2', on_enter: 'dlg_oe', objects: [] }] });
    expect(partyOverflow(b)).toEqual(ABC);
  });

  it('對照：on_enter 的對話不影響隊伍：不報', () => {
    const b = bundle([story('c1', [open, fx('dlg_talk', [{ join_party: 'ally_a' }, G('dlg_leave', 'm2')]), leaveA, fx('dlg_enter', [])])], { maps: maps() });
    expect(partyOverflow(b)).toBe(null);
  });

  it('對照：地圖沒有 on_enter：不報', () => {
    const b = bundle([story('c1', [open, fx('dlg_talk', [{ join_party: 'ally_a' }, G('dlg_leave', 'm2')]), leaveA, enter])], { maps: maps(null) });
    expect(partyOverflow(b)).toBe(null);
  });
});

describe('隊伍上限檢查：正式資料的效能守門', () => {
  // 重播的篩選、對話結果的記憶等精簡被拿掉時會慢上幾十倍（篩選拿掉約 44 秒）：守住上限
  it('web/data 在 10 秒內算完（超員與否由資料檢查負責）', () => {
    const { bundle } = loadBundle(fileURLToPath(new URL('../../web/data/', import.meta.url)));
    const t = performance.now();
    partyOverflow(bundle);
    expect(performance.now() - t).toBeLessThan(10000);
  }, 60000);
});
