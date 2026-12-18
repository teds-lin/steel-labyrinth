// 檢查器的加速（免費可達性的重走紀錄、隊伍狀態的編號）不可以改變結果：這裡放容易被加速弄壞的情境，
// 另外用「節點被讀幾次」確認工作量不會隨輪數、狀態數成長（不看時間，不受機器快慢影響）。
import { describe, it, expect } from 'vitest';
import { validateBundle, reachability, EFFECT_REPEAT, effectRepeat } from '../../web/src/core/validate.js';
import { EFFECT_NAMES } from '../../web/src/core/effects.js';
import { partyOverflow } from '../../web/src/core/party-flow.js';

const node = (id, extra = {}) => ({ id, speaker: null, text: '……', next: 'END', ...extra });
const dlg = (id, nodes) => ({ id, start: nodes[0].id, nodes });
const fx = (id, effects) => dlg(id, [node('n1', { effects })]);
const object = (id, look, extra = {}) => ({ id, x: 0, y: 1, look, ...extra });

describe('免費可達性：重走時照紀錄重來，結果和每一輪都重走相同', () => {
  const bundle = (dialogues, { objects, encounters = [], items = [], guests = [], lineages = [], maps = [], alt_starts, ...story }) => ({
    manifest: { chapters: ['c1'], start: { map: 'm', spawn: 's' }, ...(alt_starts ? { alt_starts } : {}) },
    tiles: [{ id: 'floor', solid: false }],
    items: items.map((id) => ({ id, name: id })),
    lineages,
    maps: [{ id: 'm', name: '測試', tiles: ['..', '..'], legend: { '.': 'floor' }, spawns: [{ id: 's', x: 0, y: 0 }], objects }, ...maps],
    story: [{ id: 'c1', title: '測試', dialogues, end_screen: { title: '完' }, guests, ...story }],
    encounters,
  });
  const flagsOf = (b) => [...reachability(b).flagsBefore];

  it('上一輪不成立的分支，條件成立之後要走進去', () => {
    const b = bundle([
      dlg('d_a', [node('n1', { branches: [{ if: { flag: 'f1' }, next: 'n2' }] }), node('n2', { effects: [{ set_flag: 'f2' }] })]),
      fx('d_b', [{ set_flag: 'f1' }]),
    ], { objects: [object('a', 'd_a'), object('b', 'd_b')] });
    expect(flagsOf(b)).toEqual(['f1', 'f2']);
  });

  it('途中打的遭遇每一輪都要重走：勝利後的對話之後才成立的分支不會漏掉', () => {
    const b = bundle([
      fx('d_a', [{ battle: 'e1' }]),
      dlg('d_win', [node('n1', { branches: [{ if: { flag: 'f1' }, next: 'n2' }] }), node('n2', { effects: [{ set_flag: 'f2' }] })]),
      fx('d_b', [{ set_flag: 'f1' }]),
    ], { objects: [object('a', 'd_a'), object('b', 'd_b')], encounters: [{ id: 'e1', enemies: [], on_win: { dialogue: 'd_win' } }] });
    expect(flagsOf(b)).toEqual(['f1', 'f2']);
  });

  it('途中的遭遇讓「更前面」的條件成立：這一輪照樣先走後面的，下一輪才走前面的（加入的順序不變）', () => {
    // n1 依序判斷 fa、打 e1；e1 勝利後的對話等 f0（第二輪才有）才設 fa、fb，之後的 n2 判斷 fb
    const b = bundle([
      dlg('d_a', [
        node('n1', { branches: [{ if: { flag: 'fa' }, next: 'na' }], next: 'n2' }),
        node('n2', { effects: [{ battle: 'e1' }], branches: [{ if: { flag: 'fb' }, next: 'nb' }] }),
        node('na', { effects: [{ set_flag: 'got_a' }], next: 'nb' }),
        node('nb', { effects: [{ set_flag: 'got_b' }] }),
      ]),
      dlg('d_win', [node('n1', { branches: [{ if: { flag: 'f0' }, next: 'n2' }] }), node('n2', { effects: [{ set_flag: 'fa' }, { set_flag: 'fb' }] })]),
      fx('d_b', [{ set_flag: 'f0' }]),
    ], { objects: [object('a', 'd_a'), object('b', 'd_b')], encounters: [{ id: 'e1', enemies: [], on_win: { dialogue: 'd_win' } }] });
    expect(flagsOf(b)).toEqual(['f0', 'fa', 'fb', 'got_b', 'got_a']);
  });

  it('途中的遭遇讓更前面的條件成立、之後世界不再變化：下一輪照樣發現', () => {
    const b = bundle([
      dlg('d_a', [
        node('n1', { branches: [{ if: { flag: 'fa' }, next: 'na' }], next: 'n2' }),
        node('n2', { effects: [{ battle: 'e1' }] }),
        node('na', { effects: [{ set_flag: 'got_a' }] }),
      ]),
      dlg('d_win', [node('n1', { branches: [{ if: { flag: 'f0' }, next: 'n2' }] }), node('n2', { effects: [{ set_flag: 'fa' }] })]),
      fx('d_b', [{ set_flag: 'f0' }]),
    ], { objects: [object('a', 'd_a'), object('b', 'd_b')], encounters: [{ id: 'e1', enemies: [], on_win: { dialogue: 'd_win' } }] });
    expect(flagsOf(b)).toEqual(['f0', 'fa', 'got_a']);
  });

  it('交換每一輪都要再算一次：之後才拿到的材料換得到', () => {
    const guest = { id: 'g', name: '測試', scripted: {}, trades: [{ id: 't', label: '換', give: [{ item: 'i1', count: 1 }], get: [{ item: 'i2', count: 1 }] }] };
    const b = bundle([fx('d_a', [{ open_trade: 'g' }]), fx('d_b', [{ give_item: 'i1' }])],
      { objects: [object('a', 'd_a'), object('b', 'd_b')], items: ['i1', 'i2'], guests: [guest] });
    expect([...reachability(b).items1]).toEqual(['i1', 'i2']);
  });

  it('晉升每一輪都要再算一次：之後才拿到的材料也算', () => {
    const lineages = [{ id: 'l1', ranks: [{ rank: 9, field: ['t9'] }, { rank: 8, field: ['t8'], potion: { materials: [{ item: 'i1', count: 1 }], resonance: 0, forced_collapse: 0 } }] }];
    const b = bundle([fx('d_a', [{ promote: { lineage: 'l1', rank: 8 } }]), fx('d_b', [{ give_item: 'i1' }]), fx('d_c', [{ set_lineage: { id: 'l1', rank: 9 } }])],
      { objects: [object('a', 'd_a'), object('b', 'd_b', { if: { lineage: 'l1' } }), object('c', 'd_c')], items: ['i1'], lineages });
    expect([...reachability(b).tags2]).toEqual(['t9', 't8']);
  });

  it('每一種效果都明確歸類；沒歸類的一律每輪重算（忘了登記只會變慢，不會漏算）', () => {
    expect(Object.keys(EFFECT_REPEAT).sort()).toEqual([...EFFECT_NAMES].sort());
    expect(Object.values(EFFECT_REPEAT).filter((x) => !['once', 'dest', 'each'].includes(x))).toEqual([]);
    for (const [name, rule] of Object.entries(EFFECT_REPEAT)) expect(effectRepeat(name)).toBe(rule);
    for (const name of ['not_registered', 'toString', '__proto__']) expect(effectRepeat(name)).toBe('each'); // 沒登記的名稱（含原型鍵）
  });

  const rank = (r, id, materials) => ({ rank: r, field: [`${id}_${r}`], ...(materials ? { potion: { materials: materials.map((item) => ({ item, count: 1 })), resonance: 0, forced_collapse: 0 } } : {}) });

  it('補階每一輪都要再算一次：之後才取得的譜系也補到', () => {
    // l2 要先有 l1 才拿得到（喝下之後的階段才成立），而且排在補階後面
    const lineages = ['l1', 'l2'].map((id) => ({ id, ranks: [rank(9, id), rank(8, id, [])] }));
    const b = bundle([fx('d_first', [{ set_lineage: { id: 'l1', rank: 9 } }]), fx('d_a', [{ ensure_rank: 8 }]), fx('d_b', [{ set_lineage: { id: 'l2', rank: 9 } }])],
      { objects: [object('first', 'd_first'), object('a', 'd_a'), object('b', 'd_b', { if: { lineage: 'l1' } })], lineages });
    expect([...reachability(b).tags2]).toEqual(['l1_9', 'l1_8', 'l2_9', 'l2_8']);
  });

  it('判定結局每一輪都要再算一次：之後才成立的結局也會播', () => {
    const b = bundle([fx('d_a', [{ resolve_ending: true }]), fx('d_b', [{ set_flag: 'f1' }]), fx('d_x', [{ set_flag: 'got_x' }]), fx('d_y', [{ set_flag: 'got_y' }])],
      { objects: [object('a', 'd_a'), object('b', 'd_b')], endings: [{ id: 'x', title: '甲', if: { flag: 'f1' }, dialogue: 'd_x' }, { id: 'y', title: '乙', dialogue: 'd_y' }] });
    expect(flagsOf(b)).toEqual(['f1', 'got_y', 'got_x']);
  });

  it('取得譜系每一輪都要再算一次：取得時的階位以同一輪最後執行的為準（補階在前、重新取得在後）', () => {
    const lineages = [{ id: 'l1', ranks: [rank(9, 'l1'), rank(8, 'l1', [])] }];
    const entryAfter = (first, second) => {
      const b = bundle([fx('d_open', [{ begin_part: { id: 'p', keep_flags: [], keep_items: [] } }]), fx('d_ensure', [{ ensure_rank: 8 }]), fx('d_set', [{ set_lineage: { id: 'l1', rank: 9 } }])],
        { objects: [object('a', first), object('b', second)], lineages, alt_starts: [{ id: 's1', label: '測試', chapter: 'c1', map: 'm', spawn: 's', dialogue: 'd_open', state: { lineage: { id: 'l1', rank: 9 } } }] });
      return [...reachability(b).alts[0].segments[0].endEntry];
    };
    expect(entryAfter('d_ensure', 'd_set')).toEqual([['l1', 9]]);
    expect(entryAfter('d_set', 'd_ensure')).toEqual([['l1', 8]]);
  });

  for (const [name, effect, extra] of [
    ['goto', { goto: { map: 'm2', spawn: 's', dialogue: 'd_open' } }, {}],
    ['chapter_end', { chapter_end: 'c1' }, { end_screen: { title: '完', subtitle: '待續', continue: { map: 'm2', spawn: 's', dialogue: 'd_open' } } }],
  ]) {
    it(`${name} 到含 begin_part 的開場：交接的記號之後才有時，目的地圖與開場後半照樣補進來`, () => {
      const m2 = { id: 'm2', name: '測試', tiles: ['..'], legend: { '.': 'floor' }, spawns: [{ id: 's', x: 0, y: 0 }] };
      // 第一輪接到開場，第二輪走開場（停在 begin_part）之後才有記號，第三輪才走得到後半
      const mark = dlg('d_b', [node('n1', { branches: [{ if: { flag: 'f0' }, next: 'n2' }] }), node('n2', { effects: [{ set_flag: 'part_begun:p' }] })]);
      const b = bundle([fx('d_a', [effect]), mark, fx('d_c', [{ set_flag: 'f0' }]), fx('d_open', [{ begin_part: { id: 'p', keep_flags: [], keep_items: [] } }, { set_flag: 'opened' }])],
        { objects: [object('a', 'd_a'), object('b', 'd_b'), object('c', 'd_c')], maps: [m2], ...extra });
      expect([...reachability(b).maps1]).toEqual(['m', 'm2']);
      expect(flagsOf(b)).toEqual(['f0', 'part_begun:p', 'opened']);
    });
  }

  // i1 換 i2；d_win 等 f0（第二輪才有）才給 i1；d_c 有 i1 之後給 i3。換到 i2 要等再下一輪，所以 i3 在 i2 前面
  const trader = { id: 'g', name: '測試', scripted: {}, trades: [{ id: 't', label: '換', give: [{ item: 'i1', count: 1 }], get: [{ item: 'i2', count: 1 }] }] };
  const later = [
    dlg('d_win', [node('n1', { branches: [{ if: { flag: 'f0' }, next: 'n2' }] }), node('n2', { effects: [{ give_item: 'i1' }, { set_flag: 'fb' }] })]),
    fx('d_b', [{ set_flag: 'f0' }]),
    dlg('d_c', [node('n1', { branches: [{ if: { item: 'i1' }, next: 'n2' }] }), node('n2', { effects: [{ give_item: 'i3' }] })]),
  ];
  const laterOpts = { objects: [object('a', 'd_a'), object('b', 'd_b'), object('c', 'd_c')], items: ['i1', 'i2', 'i3'], guests: [trader] };
  it('遭遇 on_win 的效果只在走遭遇時算，不會在外層對話又算一次（加入的順序不變）', () => {
    const b = bundle([fx('d_a', [{ battle: 'e1' }]), ...later], { ...laterOpts, encounters: [{ id: 'e1', enemies: [], on_win: { effects: [{ open_trade: 'g' }], dialogue: 'd_win' } }] });
    expect([...reachability(b).items1]).toEqual(['i1', 'i3', 'i2']);
  });
  it('條件變成立而從頭重走時，前面的效果不會在同一輪又算一次（加入的順序不變）', () => {
    const b = bundle([dlg('d_a', [node('n1', { effects: [{ open_trade: 'g' }, { battle: 'e1' }], branches: [{ if: { flag: 'fb' }, next: 'n2' }] }), node('n2', { effects: [{ set_flag: 'got_b' }] })]), ...later],
      { ...laterOpts, encounters: [{ id: 'e1', enemies: [], on_win: { dialogue: 'd_win' } }] });
    expect([...reachability(b).items1]).toEqual(['i1', 'i3', 'i2']);
    expect(flagsOf(b)).toContain('got_b');
  });

  it('每一輪才前進一步的長鏈：節點不會每一輪都重走', () => {
    // 物件的順序和鏈的方向相反：N 段對話要 N 輪才走完
    const N = 60;
    let reads = 0;
    const counted = (n) => { const { effects } = n; return Object.defineProperty(n, 'effects', { enumerable: true, get() { reads += 1; return effects; } }); };
    const dialogues = Array.from({ length: N }, (_, i) => dlg(`d${i}`, [
      counted(node('n1', { effects: [], branches: [{ if: { flag: `f${i}` }, next: 'n2' }] })),
      counted(node('n2', { effects: [{ set_flag: `f${i + 1}` }] })),
    ]));
    dialogues.push(fx('d_first', [{ set_flag: 'f0' }]));
    const objects = Array.from({ length: N }, (_, i) => object(`o${i}`, `d${N - 1 - i}`));
    objects.push(object('first', 'd_first'));
    const b = bundle(dialogues, { objects });
    validateBundle(b, { partyFlow: false });
    // 每個節點讀固定的次數（各項檢查、走訪、成立之後重走一次），和 N 無關；每一輪都重走的話會是 N 倍
    expect(reads / (2 * N)).toBeLessThan(40);
    expect(flagsOf(b).length).toBe(N + 1);
  });

  /** 物件某一欄被讀的次數（讀取本身照常） */
  const countReads = (o, key) => {
    const v = o[key];
    const c = { n: 0 };
    Object.defineProperty(o, key, { enumerable: true, configurable: true, get() { c.n += 1; return v; } });
    return c;
  };

  it('同一段對話在很多張地圖上播：節點表只建一次', () => {
    const M = 40;
    const n = node('n1');
    const c = countReads(n, 'id');
    const map = (i) => ({ id: `m${i}`, name: '測試', tiles: ['..', '..'], legend: { '.': 'floor' }, spawns: [{ id: 's', x: 0, y: 0 }], objects: [object('o', 'd_a')], exits: [{ x: 1, y: 0, to: `m${i + 1}`, spawn: 's' }] });
    const b = bundle([dlg('d_a', [n])], { objects: [object('o', 'd_a')], maps: Array.from({ length: M }, (_, i) => map(i)) });
    b.maps[0].exits = [{ x: 1, y: 0, to: 'm0', spawn: 's' }];
    c.n = 0;
    expect(reachability(b).maps1.size).toBe(M + 1);
    expect(c.n).toBeLessThan(M);
  });

  it('世界沒有再變化時，不成立的條件不重新判斷', () => {
    // 兩種順序都剛好走兩輪。旗標在 d_a 之前就設好：第一輪判斷時已經是最後的世界，第二輪不必再判斷；在 d_a 之後才設：第二輪要再判斷一次
    const reads = (order) => {
      const cond = { flag: 'never' };
      const c = countReads(cond, 'flag');
      reachability(bundle([dlg('d_a', [node('n1', { branches: [{ if: cond, next: 'n2' }] }), node('n2')]), fx('d_b', [{ set_flag: 'f1' }])], { objects: order.map((d) => object(d, d)) }));
      return c.n;
    };
    expect(reads(['d_b', 'd_a'])).toBeLessThan(reads(['d_a', 'd_b']));
  });
});

describe('隊伍上限檢查：狀態編號之後，結果和直接比對內容相同', () => {
  const G = (map, dialogue) => ({ goto: { map, spawn: 's', dialogue } });
  const bundle = (dialogues, { objects = [{ id: 'o', look: 'd_talk' }], encounters = [], items = [], alt_starts } = {}) => ({
    manifest: { chapters: ['c1'], start: { dialogue: 'd_open' }, ...(alt_starts ? { alt_starts } : {}) },
    story: [{ id: 'c1', title: '測試', dialogues }], maps: [{ id: 'm', objects }], encounters, items,
  });

  it('人數一樣多的超員隊伍有好幾種：回報先找到的那一種（選項從最後一個開始找）', () => {
    const choice = (id) => ({ text: id, next: 'END', effects: [{ join_party: id }] });
    const b = bundle([dlg('d_open', [node('n1', { effects: [{ join_party: 'a' }, { join_party: 'b' }], next: undefined, choices: [choice('c'), choice('d'), choice('e')] })])]);
    expect(partyOverflow(b)).toEqual(['a', 'b', 'e']);
  });

  it('起點的預設存檔有重複的隊友：照原樣計算人數；套用效果之後才去掉重複', () => {
    const start = (party) => [{ id: 's1', chapter: 'c1', dialogue: 'd_open', state: { party } }];
    const talk = [fx('d_open', []), fx('d_talk', [{ join_party: 'b' }, { leave_party: 'b' }, { join_party: 'c' }, { leave_party: 'c' }])];
    expect(partyOverflow(bundle(talk, { alt_starts: start(['a', 'a', 'a']) }))).toEqual(['a', 'a', 'a']);
    expect(partyOverflow(bundle(talk, { alt_starts: start(['a', 'a']) }))).toBe(null);
  });

  // 目的地圖寫錯（不是字串）時照樣播 goto 的對話；JSON 相同的寫錯方式算同一件事，錯誤訊息照原樣印
  const loop = (maps) => bundle([fx('d_open', [{ join_party: 'a' }, { join_party: 'b' }, { leave_party: 'b' }]),
    fx('d_talk', maps.map((m) => G(m, 'd_x'))), fx('d_x', [{ join_party: 'c' }, { leave_party: 'c' }])]);
  it('同一件事在等待中排到上限（64 次）還不算循環，超過才報', () => {
    expect(partyOverflow(loop(Array.from({ length: 64 }, () => 'm1')))).toBe(null);
    expect(() => partyOverflow(loop(Array.from({ length: 65 }, () => 'm1')))).toThrow('隊伍上限檢查：對話 d_talk 的接續形成循環（等待中的接續裡，goto 地圖 m1 對話 d_x 超過 64 次；');
  });
  it('goto 的地圖寫成 undefined 與 null：合起來算次數，訊息印出超過的那一個', () => {
    const half = (v) => Array.from({ length: 32 }, () => v);
    expect(partyOverflow(loop([...half(undefined), ...half(null)]))).toBe(null);
    expect(() => partyOverflow(loop([...half(undefined), ...half(null), undefined]))).toThrow('goto 地圖 undefined 對話 d_x 超過 64 次');
    expect(() => partyOverflow(loop([...half(undefined), ...half(null), null]))).toThrow('goto 地圖 null 對話 d_x 超過 64 次');
  });

  // 對話 d_talk 的條件由「確定的部分」和「不確定的部分」（讀道具，模型不追蹤）組成：整個是不確定，兩條路都要走
  const unsure = (cond, yes, no) => bundle([fx('d_open', [{ join_party: 'a' }, { join_party: 'b' }]),
    dlg('d_talk', [node('n1', { branches: [{ if: cond, next: 'y' }], next: 'n' }), node('y', { effects: yes }), node('n', { effects: no })])]);
  it('any 裡一個不成立、一個不確定：成立的那條路也要走（會超員就要報）', () => {
    expect(partyOverflow(unsure({ any: [{ in_party: 'zz' }, { item: 'i1' }] }, [{ join_party: 'c' }], []))).toEqual(['a', 'b', 'c']);
  });
  it('all 裡一個成立、一個不確定：不成立的那條路也要走（會超員就要報）', () => {
    expect(partyOverflow(unsure({ all: [{ in_party: 'a' }, { item: 'i1' }] }, [], [{ join_party: 'c' }]))).toEqual(['a', 'b', 'c']);
  });

  it('很多段對話接到同一段對話：同樣的隊伍與旗標只播一次', () => {
    // d_sub 每播一次就判斷一次旗標 probe：數「集合裡有沒有 probe」被問了幾次。讀 d_sub 的條件之外，準備工作每段對話固定問一次左右
    const asked = (N) => {
      const b = bundle([
        fx('d_open', [{ join_party: 'a' }]),
        dlg('d_sub', [node('n1', { branches: [{ if: { flag: 'probe' }, next: 'j' }] }), node('j', { effects: [{ set_party: ['b'] }, { set_party: ['c'] }] })]),
        fx('d_probe', [{ set_flag: 'probe' }]),
        ...Array.from({ length: N }, (_, i) => fx(`d_npc${i}`, [G('m', 'd_sub')])),
      ], { objects: [{ id: 'p', look: 'd_probe' }, ...Array.from({ length: N }, (_, i) => ({ id: `o${i}`, look: `d_npc${i}` }))] });
      const { has } = Set.prototype;
      let n = 0;
      Set.prototype.has = function (v) { if (v === 'probe') n += 1; return has.call(this, v); }; // 只在這次呼叫裡數，馬上還原
      try { partyOverflow(b); } finally { Set.prototype.has = has; }
      return n;
    };
    const [small, large] = [asked(20), asked(60)];
    expect(small).toBeGreaterThan(0);
    expect(large - small).toBeLessThan(40 * 2); // 多 40 段：每段都重播的話，每個狀態都要再各問 40 次
  });

  it('狀態很多時，對話的節點只整理一次，不會每個狀態都重讀', () => {
    // 10 個旗標各自可開可關（1,024 種組合），由入隊的對話讀取
    const flags = Array.from({ length: 10 }, (_, i) => `f${i}`);
    let reads = 0;
    const talk = node('n1', { next: 'END', branches: flags.map((f) => ({ if: { flag: f }, next: `j_${f}` })) });
    const counted = Object.defineProperty({ ...talk }, 'branches', { enumerable: true, get() { reads += 1; return talk.branches; } });
    const b = bundle([
      fx('d_open', [{ join_party: 'a' }]),
      dlg('d_talk', [counted, ...flags.map((f, i) => node(`j_${f}`, { effects: [{ join_party: `x${i}` }, { leave_party: `x${i}` }] }))]),
      ...flags.flatMap((f) => [fx(`d_on_${f}`, [{ set_flag: f }]), fx(`d_off_${f}`, [{ clear_flag: f }])]),
    ], { objects: [{ id: 'o', look: 'd_talk' }, ...flags.flatMap((f) => [{ id: `on_${f}`, look: `d_on_${f}` }, { id: `off_${f}`, look: `d_off_${f}` }])] });
    expect(partyOverflow(b)).toBe(null);
    expect(reads).toBeLessThan(200);
  });
});
