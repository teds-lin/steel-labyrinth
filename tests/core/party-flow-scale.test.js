// 隊伍上限檢查（party-flow.js）的規模：只讀不影響結果的旗標、之後都讀不到的旗標，不可以讓可能的世界成倍增加。
// 兩種情境在精簡之前都會超過 MAX_WORLDS（拋出「可能的隊伍狀態太多」）；精簡之後結果不變（沒有超員、超員照樣報）。
import { describe, it, expect } from 'vitest';
import { partyOverflow } from '../../web/src/core/party-flow.js';

const node = (id, extra = {}) => ({ id, speaker: null, text: '……', ...extra });
const dlg = (id, nodes) => ({ id, start: nodes[0].id, nodes });
/** 一段可以隨時播的對話：選「是」就設旗標 */
const picker = (id, flag) => dlg(id, [node('n1', { choices: [{ text: '是', effects: [{ set_flag: flag }], next: 'END' }, { text: '否', next: 'END' }] })]);
const endDlg = (id, ch) => dlg(id, [node('n1', { effects: [{ chapter_end: ch }], next: 'END' })]);
const bundle = (stories) => ({
  manifest: { chapters: stories.map((s) => s.id), start: { dialogue: stories[0].dialogues[0].id } },
  story: stories, maps: [], encounters: [], items: [],
});

describe('隊伍上限檢查：旗標多的時候不爆量', () => {
  it('入隊對話裡只換台詞的條件（每個去向都回到同一處）：讀到的旗標不追蹤', () => {
    const flags = Array.from({ length: 15 }, (_, i) => `fx_${i}`);
    const nodes = [];
    flags.forEach((f, i) => {
      nodes.push(node(`b${i}`, { branches: [{ if: { flag: f }, next: `t${i}` }], next: `b${i + 1}` }));
      nodes.push(node(`t${i}`, { next: `b${i + 1}` }));
    });
    nodes.push(node(`b${flags.length}`, { effects: [{ join_party: 'ally_a' }, { leave_party: 'ally_a' }, { join_party: 'ally_b' }, { join_party: 'ally_c' }, { leave_party: 'ally_b' }, { leave_party: 'ally_c' }], next: 'END' }));
    const s = { id: 'cx1', title: '測試', dialogues: [dlg('dlg_cx_open', [node('n1', { next: 'END' })]), dlg('dlg_cx_party', nodes), ...flags.map((f) => picker(`dlg_cx_pick_${f}`, f)), endDlg('dlg_cx_end', 'cx1')] };
    expect(partyOverflow(bundle([s]))).toBe(null);
  });

  it('同樣的對話但真的會超員：照樣報出來', () => {
    const flags = Array.from({ length: 15 }, (_, i) => `fx_${i}`);
    const nodes = [];
    flags.forEach((f, i) => {
      nodes.push(node(`b${i}`, { branches: [{ if: { flag: f }, next: `t${i}` }], next: `b${i + 1}` }));
      nodes.push(node(`t${i}`, { next: `b${i + 1}` }));
    });
    nodes.push(node(`b${flags.length}`, { effects: [{ join_party: 'ally_a' }, { join_party: 'ally_b' }, { join_party: 'ally_c' }], next: 'END' }));
    const s = { id: 'cx1', title: '測試', dialogues: [dlg('dlg_cx_open', [node('n1', { next: 'END' })]), dlg('dlg_cx_party', nodes), ...flags.map((f) => picker(`dlg_cx_pick_${f}`, f)), endDlg('dlg_cx_end', 'cx1')] };
    expect(partyOverflow(bundle([s]))).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });

  // 每一章都有 8 個會影響換隊的旗標（只在這一章讀）：章與章相乘會超過上限，只留下之後還讀得到的旗標就不會
  const chapterWith = (ch, prefix, { open, overflow = false }) => {
    const flags = Array.from({ length: 8 }, (_, i) => `${prefix}_${i}`);
    const nodes = [];
    flags.forEach((f, i) => {
      nodes.push(node(`b${i}`, { branches: [{ if: { flag: f }, next: `s${i}` }], next: `b${i + 1}` }));
      nodes.push(node(`s${i}`, { effects: [{ set_party: i % 2 ? ['ally_a', 'ally_b'] : ['ally_b', 'ally_c'] }], next: `b${i + 1}` }));
    });
    nodes.push(node(`b${flags.length}`, { effects: overflow ? [{ set_party: ['ally_a', 'ally_b', 'ally_c'] }] : [], next: 'END' }));
    return {
      id: ch, title: '測試',
      ...(open ? { end_screen: { title: '完', subtitle: '待續', continue: { map: 'm', spawn: 'default', dialogue: open } } } : {}),
      dialogues: [dlg(`dlg_${ch}_open`, [node('n1', { next: 'END' })]), dlg(`dlg_${ch}_roster`, nodes), ...flags.map((f) => picker(`dlg_${ch}_pick_${f}`, f)), endDlg(`dlg_${ch}_end`, ch)],
    };
  };

  it('前一章的旗標之後都讀不到：不帶進下一章', () => {
    const b = bundle([chapterWith('cy1', 'fy', { open: 'dlg_cy2_open' }), chapterWith('cy2', 'fz', {})]);
    expect(partyOverflow(b)).toBe(null);
  });

  it('下一章才超員：照樣報出來', () => {
    const b = bundle([chapterWith('cy1', 'fy', { open: 'dlg_cy2_open' }), chapterWith('cy2', 'fz', { overflow: true })]);
    expect(partyOverflow(b)).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });

  it('後面的章節還會讀前一章的旗標：照樣追蹤（第二章依第一章的旗標換成三人才超員）', () => {
    const c1 = chapterWith('cy1', 'fy', { open: 'dlg_cy2_open' });
    const c2 = { id: 'cy2', title: '測試', dialogues: [
      dlg('dlg_cy2_open', [node('n1', { next: 'END' })]),
      dlg('dlg_cy2_late', [node('n1', { branches: [{ if: { all: [{ flag: 'fy_0' }, { flag: 'fy_1' }] }, next: 'n2' }], next: 'END' }), node('n2', { effects: [{ join_party: 'ally_c' }], next: 'END' })]),
      endDlg('dlg_cy2_end', 'cy2'),
    ] };
    // 第一章 fy_1 成立時換成 ally_a＋ally_b，第二章 fy_0＆fy_1 再加 ally_c → 4 人
    expect(partyOverflow(bundle([c1, c2]))).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });
  // 精簡不可以改變結果：讀取「真假接到不同節點」、唯一的選項被條件守門、章末被條件守門，旗標都要照樣追蹤（對抗審查的反例）
  const chFlags = { id: 'cz1', title: '測試', end_screen: { title: '完', subtitle: '待續', continue: { map: 'm', spawn: 'default', dialogue: 'dlg_cz2_open' } }, dialogues: [
    dlg('dlg_cz1_open', [node('n1', { next: 'END' })]),
    dlg('dlg_cz1_p', [node('n1', { branches: [{ if: { flag: 'fa' }, next: 'j' }], next: 'END' }), node('j', { effects: [{ join_party: 'ally_z' }, { leave_party: 'ally_z' }], next: 'END' })]),
    picker('dlg_cz1_pa', 'fa'), picker('dlg_cz1_pb', 'fb'), endDlg('dlg_cz1_end', 'cz1')] };
  const join3 = node('J', { effects: [{ join_party: 'ally_a' }, { join_party: 'ally_b' }, { join_party: 'ally_c' }], next: 'END' });
  const chWith = (nodes) => ({ id: 'cz2', title: '測試', dialogues: [dlg('dlg_cz2_open', [node('n1', { next: 'END' })]), dlg('dlg_cz2_n', nodes), endDlg('dlg_cz2_end', 'cz2')] });

  it('巢狀條件：兩個結果再各看別的旗標（之後走得到的地方相同，但不是同一個節點）→ 前一章的旗標照樣帶過來', () => {
    const c2 = chWith([
      node('n', { branches: [{ if: { flag: 'fa' }, next: 'p' }], next: 'q' }),
      node('p', { branches: [{ if: { flag: 'fb' }, next: 'J' }], next: 'END' }),
      node('q', { branches: [{ if: { flag: 'fh' }, next: 'J' }], next: 'END' }), join3]);
    expect(partyOverflow(bundle([chFlags, c2]))).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });

  it('唯一的選項被條件守門（不成立就走不下去）→ 照樣追蹤', () => {
    const c2 = chWith([node('n', { choices: [{ text: '…', if: { flag: 'fa' }, next: 'J' }] }), join3]);
    expect(partyOverflow(bundle([chFlags, c2]))).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });

  it('章末被條件守門（旗標從沒設定 → 本章走不到章末，改用所有世界）→ 結果和不精簡時一樣', () => {
    const k0 = { id: 'k0', title: '測試', end_screen: { title: '完', subtitle: '待續', continue: { map: 'm', spawn: 'default', dialogue: 'dlg_k1_open' } }, dialogues: [
      dlg('dlg_k0_open', [node('n1', { next: 'END' })]), dlg('dlg_k0_join', [node('n1', { effects: [{ join_party: 'ally_a' }], next: 'END' })]), endDlg('dlg_k0_end', 'k0')] };
    const k1 = { id: 'k1', title: '測試', end_screen: { title: '完', subtitle: '待續', continue: { map: 'm', spawn: 'default', dialogue: 'dlg_k2_open' } }, dialogues: [
      dlg('dlg_k1_open', [node('n1', { next: 'END' })]),
      dlg('dlg_k1_leave', [node('n1', { effects: [{ leave_party: 'ally_a' }], next: 'END' })]),
      dlg('dlg_k1_p', [node('n1', { branches: [{ if: { flag: 'fa' }, next: 't' }], next: 't' }), node('t', { effects: [{ join_party: 'ally_q' }, { leave_party: 'ally_q' }], next: 'END' })]),
      dlg('dlg_k1_end', [node('n1', { branches: [{ if: { flag: 'fa' }, next: 'e' }], next: 'END' }), node('e', { effects: [{ chapter_end: 'k1' }], next: 'END' })])] };
    const k2 = { id: 'k2', title: '測試', dialogues: [
      dlg('dlg_k2_open', [node('n1', { next: 'END' })]), dlg('dlg_k2_join', [node('n1', { effects: [{ join_party: 'ally_b' }, { join_party: 'ally_c' }], next: 'END' })]), endDlg('dlg_k2_end', 'k2')] };
    expect(partyOverflow(bundle([k0, k1, k2]))).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });
  // 存活範圍的入口：隔一章才讀、接續（goto）裡才讀、其他起點帶來的旗標、continue.alt 讀的旗標，都要帶到讀的那一章
  const plainCh = (id, dialogues, cont) => ({ id, title: '測試', ...(cont ? { end_screen: { title: '完', subtitle: '待續', continue: cont } } : {}),
    dialogues: [dlg(`dlg_${id}_open`, [node('n1', { next: 'END' })]), ...dialogues, endDlg(`dlg_${id}_end`, id)] });
  const next = (id) => ({ map: 'm', spawn: 'default', dialogue: `dlg_${id}_open` });
  const joinA = dlg('dlg_cw1_join', [node('n1', { effects: [{ join_party: 'ally_a' }], next: 'END' })]);
  const readJoin = (id) => dlg(id, [node('n1', { branches: [{ if: { flag: 'fw' }, next: 'J' }], next: 'END' }), node('J', { effects: [{ join_party: 'ally_b' }, { join_party: 'ally_c' }], next: 'END' })]);

  it('第一章設的旗標隔一章（第三章）才讀', () => {
    const b = bundle([plainCh('cw1', [joinA, picker('dlg_cw1_pick', 'fw')], next('cw2')), plainCh('cw2', [], next('cw3')), plainCh('cw3', [readJoin('dlg_cw3_read')])]);
    expect(partyOverflow(b)).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });

  it('只在 goto 接續的對話裡讀', () => {
    const go = dlg('dlg_cw2_go', [node('n1', { effects: [{ goto: { map: 'm', spawn: 'default', dialogue: 'dlg_cw2_read' } }], next: 'END' })]);
    const b = bundle([plainCh('cw1', [joinA, picker('dlg_cw1_pick', 'fw')], next('cw2')), plainCh('cw2', [go, readJoin('dlg_cw2_read')])]);
    expect(partyOverflow(b)).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });

  it('其他起點帶來的旗標，在起點的開場對話裡讀', () => {
    const b = bundle([plainCh('cw1', [], next('cw2')), plainCh('cw2', [readJoin('dlg_cw2_start')])]);
    b.manifest.alt_starts = [{ id: 'alt', label: '從測試起點開始', chapter: 'cw2', map: 'm', spawn: 'default', dialogue: 'dlg_cw2_start', state: { party: ['ally_a'], flags: { fw: true } } }];
    expect(partyOverflow(b)).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });

  it('第一章設的旗標只在第二章的 continue.alt 讀（決定第三章的開場）', () => {
    const c2 = plainCh('cw2', [], { ...next('cw3'), alt: [{ if: { flag: 'fw' }, map: 'm', spawn: 'default', dialogue: 'dlg_cw3_alt' }] });
    const c3 = plainCh('cw3', [dlg('dlg_cw3_alt', [node('n1', { effects: [{ join_party: 'ally_b' }, { join_party: 'ally_c' }], next: 'END' })])]);
    const b = bundle([plainCh('cw1', [joinA, picker('dlg_cw1_pick', 'fw')], next('cw2')), c2, c3]);
    expect(partyOverflow(b)).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });
  it('交接（begin_part）每一部只執行一次：之後的章節再遇到同一個交接，不會清掉交接之後才設的旗標', () => {
    const c2 = plainCh('cw2', [picker('dlg_cw2_pick', 'fw')], next('cw3'));
    c2.dialogues[0] = dlg('dlg_cw2_open', [node('n1', { effects: [{ begin_part: { id: 'pz', keep_flags: [] } }], next: 'END' })]);
    const c3 = plainCh('cw3', [dlg('dlg_cw3_bp', [node('n1', { effects: [{ begin_part: { id: 'pz', keep_flags: [] } }], next: 'n2' }),
      node('n2', { branches: [{ if: { flag: 'fw' }, next: 'J' }], next: 'END' }), node('J', { effects: [{ join_party: 'ally_b' }, { join_party: 'ally_c' }], next: 'END' })])]);
    expect(partyOverflow(bundle([plainCh('cw1', [joinA], next('cw2')), c2, c3]))).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });
  it('節點 id 含冒號（模擬時當成對話結束）：精簡和模擬用同樣的判斷，結果不變', () => {
    const c2 = chWith([node('n', { branches: [{ if: { not_flag: 'fa' }, next: 'x:y' }], next: 'J' }), node('x:y', { next: 'J' }), join3]);
    expect(partyOverflow(bundle([chFlags, c2]))).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });
  it('只寫被精簡掉的旗標、接著走進結局對話的單元照樣執行（世界的結局會被改寫）', () => {
    const b = {
      manifest: { chapters: ['ce1'], start: { dialogue: 'dlg_ce_o' }, alt_starts: [{ id: 'x', label: '測試起點', chapter: 'ce1', dialogue: 'dlg_ce_o', state: { party: ['ally_a', 'ally_b'], ending: 'end_a', flags: {} } }] },
      maps: [], encounters: [], items: [],
      story: [{ id: 'ce1', title: '測試', endings: [{ id: 'end_e', dialogue: 'dlg_ce_end_e' }], dialogues: [
        dlg('dlg_ce_o', [node('n1', { next: 'END' })]),
        dlg('dlg_ce_u', [node('n1', { effects: [{ set_flag: 'fg' }, { goto: { map: 'm', spawn: 'default', dialogue: 'dlg_ce_end_e' } }], next: 'END' })]),
        dlg('dlg_ce_end_e', [node('n1', { next: 'END' })]),
        dlg('dlg_ce_p', [node('n1', { branches: [{ if: { flag: 'fg' }, next: 'n2' }], next: 'n2' }), node('n2', { effects: [{ leave_party: 'ally_z' }], next: 'END' })]),
        dlg('dlg_ce_j', [node('n1', { branches: [{ if: { ending: 'end_e' }, next: 'n2' }], next: 'END' }), node('n2', { effects: [{ join_party: 'ally_c' }], next: 'END' })]),
      ] }],
    };
    expect(partyOverflow(b)).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });

  it('旗標只在道具（field_effects）接到的對話裡讀（每章都可能發生的單元）', () => {
    // 道具每章都能用：入隊放在第二章，第一章用道具不會超員，旗標一定要帶到第二章
    const c2 = plainCh('cw2', [dlg('dlg_cw2_join', [node('n1', { effects: [{ join_party: 'ally_a' }], next: 'END' })]),
      dlg('dlg_cw2_item', [node('n1', { branches: [{ if: { all: [{ flag: 'fw' }, { in_party: 'ally_a' }] }, next: 'J' }], next: 'END' }), node('J', { effects: [{ join_party: 'ally_b' }, { join_party: 'ally_c' }], next: 'END' })])]);
    const b = bundle([plainCh('cw1', [picker('dlg_cw1_pick', 'fw')], next('cw2')), c2]);
    // dlg_cw2_item 只從道具接進來（被接續引用，不是自由入口）
    b.items = [{ id: 'it_x', name: '測試道具', desc: '…', field_effects: [{ goto: { map: 'm', spawn: 'default', dialogue: 'dlg_cw2_item' } }] }];
    expect(partyOverflow(b)).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });
  it('id 含冒號照樣模擬（位置用欄位記，不再拼成字串解析）：對話「…:c」、數字節點、「名稱:數字」的節點都是真的節點', () => {
    const c2 = { id: 'cz2', title: '測試', dialogues: [dlg('dlg_cz2_open', [node('n1', { next: 'END' })]),
      dlg('dlg_cz2:c', [node('s', { branches: [{ if: { not_flag: 'fa' }, next: '7' }], next: 'J:0' }), node('7', { next: 'J:0' }), node('J:0', { next: 'J' }), join3]),
      endDlg('dlg_cz2_end', 'cz2')] };
    expect(partyOverflow(bundle([chFlags, c2]))).toEqual(['ally_a', 'ally_b', 'ally_c']);
    const c3 = { ...c2, dialogues: [c2.dialogues[0], dlg('dlg_cz2:n', [node('1', { effects: [{ join_party: 'ally_a' }, { join_party: 'ally_b' }, { join_party: 'ally_c' }], next: 'END' })]), c2.dialogues[2]] };
    expect(partyOverflow(bundle([chFlags, c3]))).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });
  it('合併重複的起始世界時，開場清單不會因為對話 id 含逗號而混淆', () => {
    const k1 = { id: 'kc1', title: '測試', end_screen: { title: '完', subtitle: '待續', continue: { map: 'm', spawn: 'default', dialogue: 'y', alt: [{ if: { ending: 'end_q' }, map: 'm', spawn: 'default', dialogue: 'x' }] } },
      dialogues: [dlg('dlg_kc1_open', [node('n1', { next: 'END' })]), endDlg('dlg_kc1_end', 'kc1')] };
    const k2 = { id: 'kc2', title: '測試', dialogues: [dlg('x', [node('n1', { next: 'END' })]), dlg('y', [node('n1', { next: 'END' })]),
      dlg('x,d:y', [node('n1', { effects: [{ join_party: 'ally_a' }, { join_party: 'ally_b' }, { join_party: 'ally_c' }], next: 'END' })]), endDlg('dlg_kc2_end', 'kc2')] };
    const b = bundle([k1, k2]);
    b.manifest.alt_starts = [{ id: 'alt', label: '測試起點', chapter: 'kc2', map: 'm', spawn: 'default', dialogue: 'x,d:y', state: {} }];
    expect(partyOverflow(b)).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });
});

describe('隊伍上限檢查：世界的 key 不會撞', () => {
  it('隊友 id 含逗號：「ally_a,ally_b」一個人和 ally_a＋ally_b 兩個人是不同的世界（舊的 key 會把後者合併掉、漏報超員）', () => {
    // 只能選一次：一個人（id 含逗號）或兩個人；選過之後再加 ally_c。選兩個人那條路會超員。
    const pick = dlg('dlg_kk_pick', [
      node('n0', { branches: [{ if: { flag: 'kk_picked' }, next: 'END' }], next: 'n1' }),
      node('n1', { choices: [
        { text: '一', effects: [{ join_party: 'ally_a,ally_b' }, { set_flag: 'kk_picked' }], next: 'END' },
        { text: '二', effects: [{ join_party: 'ally_a' }, { join_party: 'ally_b' }, { set_flag: 'kk_picked' }], next: 'END' },
      ] }),
    ]);
    const late = dlg('dlg_kk_late', [node('n0', { branches: [{ if: { flag: 'kk_picked' }, next: 'J' }], next: 'END' }), node('J', { effects: [{ join_party: 'ally_c' }], next: 'END' })]);
    const s = { id: 'kk1', title: '測試', dialogues: [dlg('dlg_kk_open', [node('n1', { next: 'END' })]), pick, late] };
    expect(partyOverflow(bundle([s]))).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });

  it('id 含直線「|」也不會和欄位分隔混淆', () => {
    // 世界一：隊伍 ['x|y']、旗標 ['z']；世界二：隊伍 ['x']、旗標 ['y|z']——舊的 key 都是「x|y|z|…」。世界二之後會超員
    const s = { id: 'kb1', title: '測試', dialogues: [
      dlg('dlg_kb_open', [node('n1', { next: 'END' })]),
      dlg('dlg_kb_pick', [
        node('n0', { branches: [{ if: { any: [{ flag: 'z' }, { flag: 'y|z' }] }, next: 'END' }], next: 'n1' }),
        node('n1', { choices: [
          { text: '一', effects: [{ join_party: 'x|y' }, { set_flag: 'z' }], next: 'END' },
          { text: '二', effects: [{ join_party: 'x' }, { set_flag: 'y|z' }], next: 'END' },
        ] }),
      ]),
      dlg('dlg_kb_late', [node('n0', { branches: [{ if: { flag: 'y|z' }, next: 'J' }], next: 'END' }), node('J', { effects: [{ join_party: 'ally_b' }, { join_party: 'ally_c' }], next: 'END' })]),
    ] };
    expect(partyOverflow(bundle([s]))).toEqual(['ally_b', 'ally_c', 'x']);
  });
});

describe('隊伍上限檢查：接續形成循環時提早報錯', () => {
  // 遭遇贏了之後的對話又接回同一個遭遇（同時還有另一個接續）：舊的檢查要排到「狀態太多」才停，而且越跑越慢
  const loopBundle = () => ({
    manifest: { chapters: ['kl1'], start: { dialogue: 'dlg_kl_open' } },
    maps: [{ id: 'm', objects: [{ id: 'o', dialogue: 'dlg_kl_talk' }] }],
    items: [],
    encounters: [{ id: 'enc_kl', on_win: { dialogue: 'dlg_kl_after' } }],
    story: [{ id: 'kl1', title: '測試', dialogues: [
      dlg('dlg_kl_open', [node('n1', { next: 'END' })]),
      dlg('dlg_kl_talk', [node('n1', { effects: [{ join_party: 'ally_a' }, { join_party: 'ally_b' }, { join_party: 'ally_c' }, { leave_party: 'ally_c' }, { battle: 'enc_kl' }], next: 'END' })]),
      dlg('dlg_kl_after', [node('n1', { effects: [{ battle: 'enc_kl' }, { goto: { map: 'm', spawn: 'default', dialogue: 'dlg_kl_open' } }], next: 'END' })]),
    ] }],
  });

  it('很快丟出清楚的錯誤，指出是哪個單元形成循環', () => {
    const t = performance.now();
    expect(() => partyOverflow(loopBundle())).toThrow(/循環.*(enc_kl|dlg_kl_after)|(enc_kl|dlg_kl_after).*循環/);
    expect(performance.now() - t).toBeLessThan(2000);
  }, 10000);

  // 不是循環、只是同一個單元排了很多次：照樣算出超員，不可以報成循環
  const legitBundle = (dialogues, extra = {}) => ({
    manifest: { chapters: ['kl2'], start: { dialogue: 'dlg_kl2_open' } },
    maps: [], items: [], encounters: [{ id: 'enc_kl2', on_win: {} }],
    story: [{ id: 'kl2', title: '測試', dialogues: [dlg('dlg_kl2_open', [node('n1', { next: 'END' })]), ...dialogues], ...extra }],
  });
  const joins = [{ join_party: 'ally_a' }, { join_party: 'ally_b' }, { join_party: 'ally_c' }, { leave_party: 'ally_c' }];
  it('一段對話連打同一個遭遇 12 次：不是循環', () => {
    const b = legitBundle([dlg('dlg_kl2_x', [node('n0', { effects: joins, next: 'n1' }),
      ...Array.from({ length: 12 }, (_, i) => node(`n${i + 1}`, { effects: [{ battle: 'enc_kl2' }], next: i === 11 ? 'END' : `n${i + 2}` }))])]);
    expect(partyOverflow(b)).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });
  it('12 個結局共用同一段對話再 resolve_ending：不是循環', () => {
    const b = legitBundle([dlg('dlg_kl2_x', [node('n0', { effects: [...joins, { resolve_ending: true }], next: 'END' })]), dlg('dlg_kl2_end', [node('n1', { next: 'END' })])],
      { endings: Array.from({ length: 12 }, (_, i) => ({ id: `end_${i}`, dialogue: 'dlg_kl2_end' })) });
    expect(partyOverflow(b)).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });
});

describe('隊伍上限檢查：接續依遊戲的順序處理', () => {
  // 遊戲：對話中的接續依序累加，對話結束後整批依序處理；接續裡又播的對話先處理完自己的接續，才回到外層剩下的
  const G = (d) => ({ goto: { map: 'm', spawn: 'default', dialogue: d } });
  const orderBundle = (talkNodes, extraDialogues = []) => ({
    manifest: { chapters: ['ko1'], start: { dialogue: 'dlg_ko_open' } },
    maps: [{ id: 'm', objects: [{ id: 'o', dialogue: 'dlg_ko_talk' }] }],
    items: [], encounters: [{ id: 'enc_ko', on_win: { effects: [{ join_party: 'ally_c' }] } }],
    story: [{ id: 'ko1', title: '測試', dialogues: [
      dlg('dlg_ko_open', [node('n1', { effects: [{ join_party: 'ally_a' }, { join_party: 'ally_b' }], next: 'END' })]),
      dlg('dlg_ko_talk', talkNodes),
      dlg('dlg_ko_leave', [node('l1', { effects: [{ leave_party: 'ally_b' }], next: 'END' })]),
      ...extraDialogues,
    ] }],
  });

  it('前一個節點打遭遇（贏了入隊）、後一個節點 goto 離隊對話：先入隊再離隊，會超員', () => {
    const b = orderBundle([node('n1', { effects: [{ battle: 'enc_ko' }], next: 'n2' }), node('n2', { effects: [G('dlg_ko_leave')], next: 'END' })]);
    expect(partyOverflow(b)).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });

  it('前一個節點 goto 入隊對話、後一個節點 goto 離隊對話：先入隊再離隊，會超員', () => {
    const b = orderBundle([node('n1', { effects: [G('dlg_ko_join')], next: 'n2' }), node('n2', { effects: [G('dlg_ko_leave')], next: 'END' })],
      [dlg('dlg_ko_join', [node('j1', { effects: [{ join_party: 'ally_c' }], next: 'END' })])]);
    expect(partyOverflow(b)).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });

  // 中樞選單：選項 next 設 END、goto 子對話；子對話先打遭遇，下一個節點再 goto 回中樞
  const hubBundle = ({ overflow }) => ({
    manifest: { chapters: ['kh1'], start: { dialogue: 'dlg_kh_open' } },
    maps: [{ id: 'm', objects: [{ id: 'npc', dialogue: 'dlg_kh_hub' }, { id: 'x', dialogue: 'dlg_kh_end' }] }],
    items: [], encounters: [{ id: 'enc_kh', can_flee: true, on_win: { effects: [{ set_flag: 'kh_won' }, ...(overflow ? [{ join_party: 'ally_c' }] : [])] } }],
    story: [{ id: 'kh1', title: '測試', dialogues: [
      dlg('dlg_kh_open', [node('o1', { effects: overflow ? [{ join_party: 'ally_a' }, { join_party: 'ally_b' }] : [], next: 'END' })]),
      // 讀勝利旗標的換隊對話（讓旗標被追蹤）
      dlg('dlg_kh_party', [node('p0', { branches: [{ if: { flag: 'kh_won' }, next: 'p2' }], next: 'p1' }),
        node('p1', { effects: [{ join_party: 'ally_a' }, { leave_party: 'ally_a' }], next: 'END' }),
        node('p2', { effects: [{ join_party: 'ally_b' }, { leave_party: 'ally_b' }, { join_party: 'ally_c' }, { leave_party: 'ally_c' }], next: 'END' })]),
      dlg('dlg_kh_hub', [node('h1', { choices: [
        { text: '挑戰', if: { not_flag: 'kh_won' }, effects: [G('dlg_kh_sub')], next: 'END' },
        { text: '離開', next: 'END' },
      ] })]),
      dlg('dlg_kh_sub', [node('s1', { effects: [{ battle: 'enc_kh' }], next: 's2' }), node('s2', { effects: [G('dlg_kh_hub')], next: 'END' })]),
      dlg('dlg_kh_end', [node('e1', { effects: [{ chapter_end: 'kh1' }], next: 'END' })]),
    ] }],
  });

  it('中樞選單的子對話先打遭遇、下一個節點再 goto 回中樞：不是循環', () => {
    expect(partyOverflow(hubBundle({ overflow: false }))).toBe(null);
  });

  it('同樣的中樞選單，遭遇贏了會超員：照樣報出來', () => {
    expect(partyOverflow(hubBundle({ overflow: true }))).toEqual(['ally_a', 'ally_b', 'ally_c']);
  });
});
