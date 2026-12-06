// 隊伍上限的靜態檢查（規格補充 2 第 10 條＋規格補充 3 第 3 條＋M5 補充）：依劇情順序追蹤「可能的隊伍狀態」。
//
// 模型（保守：只會多報、不會漏報，除了下面列出的兩個假設）：
// - 世界（world）＝{ 隊伍成員, 追蹤中的旗標, 本章已播過的對話 }。從新遊戲（只有主角、旗標全空）開始。
// - 章節依 manifest.chapters 的順序處理。每一章：
//   1. 上一章結束（chapter_end）時的每個世界，先跑上一章 end_screen.continue 的對話（這一章的開場）。
//   2. 本章的「自由入口對話」（地圖物件、觸發點、出口等引用到的，或沒有被任何接續引用的）可以以任意順序、
//      任意次數播放：對每個世界反覆套用，直到不再出現新的世界（不動點）。
//   3. 對話內部逐條路徑模擬：節點 effects → branches（依序比對）／choices（條件不是「一定不成立」的都可以選）；
//      節點與選項留下的接續：battle（on_win.effects＋on_win.dialogue；可逃跑的遭遇也可能沒有接續）、
//      goto.dialogue、wake.dialogue、resolve_ending（每個結局對話），依播放順序累加，對話結束後整批依序處理；
//      接續裡又播的對話先處理完它自己的接續，才回到外層這一批剩下的（深度優先，和遊戲的 pending 相同）。
//      接續的對話只從接續進入，所以順序是確定的。
//   4. 本章的世界在 chapter_end 那一刻記為「章末世界」，交給下一章。
// - 條件三值求值：追蹤中的旗標（只由對話／遭遇／道具效果 set_flag、clear_flag 設定的旗標；begin_part 清掉保留清單以外的，
//   而且被含 join／leave／set_party 的對話讀取）與 in_party 可以確定真假；其他條件一律「不確定」，兩條路都走。
//   只為速度的精簡（結果相同）：真假都接到同一個節點的讀取不算（見下方「精簡」）；每章開始時，之後不會再改變去向的旗標從世界裡拿掉。
// 假設（與規格補充 3 的既有假設相同性質）：
//   A. 前一章的入隊／離隊對話不會在之後的章節重播（以旗標守門）。
//   B. 本章含 join／leave 的自由入口對話（連同它的接續），在本章結束前至少播過一次（入隊、離隊都是主線節拍）。
//      只含 set_party 的對話（值班表）玩家可以不碰，不在此列；但它和含 join／leave 的對話一樣參與旗標追蹤與任意順序的重播。
//      章末世界只採計滿足 B 的世界；如果一個都沒有（例如本章沒有 chapter_end），改用本章所有可能的世界。
// 回傳最大的超員隊伍（成員 id 陣列，不含主角），沒有超員回 null。
import { HERO_ID, MAX_PARTY } from './stats.js';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v !== '';
const arr = (v) => (Array.isArray(v) ? v : []);
const MAX_WORLDS = 20000;
// 同一個單元同時在等待中的接續（播放中對話自己的接續＋外層佇列）裡排了超過這麼多次＝接續形成循環（正式資料最多 1 次）。
// 合法的內容也可能排很多次（一段對話連打同一個遭遇、多個結局共用一段對話），所以上限放寬；
// 真正的循環會無限排下去，不提早停的話要跑到「狀態太多」才停，而且每一步都越來越慢。
// 已知限制（舊版就有）：選項 next 繞回中樞節點、選了就打遭遇的中樞選單，模型可能當成永遠選得到而報成循環
// （例如守門旗標沒被追蹤，或旗標在遭遇的 on_win 才設：接續要等對話結束才處理，回到選單時還沒設）。
// 這種選單的寫法：選項 next 設 END，挑戰放進 goto 的子對話，子對話裡先打遭遇、之後再 goto 回中樞
// （同一個節點的效果、之後的節點，或 on_win 都可以）；中樞重播時狀態相同，會被去重停下來。
// 勝利旗標照樣寫在 on_win，可逃跑的遭遇逃跑後挑戰還在。
const QUEUE_REPEAT_LIMIT = 64;

/** 對話的所有效果（節點與選項）。 */
const dialogueEffects = (dlg) => arr(dlg?.nodes).flatMap((n) => (isObj(n) ? [...arr(n.effects), ...arr(n.choices).flatMap((c) => (isObj(c) ? arr(c.effects) : []))] : [])).filter(isObj);

/** 條件裡 flag／not_flag 讀到的旗標。 */
function readFlags(cond, out) {
  if (!isObj(cond)) return;
  for (const [k, v] of Object.entries(cond)) {
    if ((k === 'flag' || k === 'not_flag') && isStr(v)) out.add(v);
    else if ((k === 'all' || k === 'any') && Array.isArray(v)) v.forEach((c) => readFlags(c, out));
    else if (k === 'not') readFlags(v, out);
  }
}

/** 物件裡所有字串值（地圖引用到哪些對話、遭遇）。 */
function collectStrings(v, out) {
  if (typeof v === 'string') out.add(v);
  else if (Array.isArray(v)) v.forEach((x) => collectStrings(x, out));
  else if (isObj(v)) Object.values(v).forEach((x) => collectStrings(x, out));
}

export function partyOverflow(bundle) {
  const stories = arr(bundle.story).filter((s) => isObj(s) && isStr(s.id));
  const dialogues = new Map();
  const fileOf = new Map();
  for (const s of stories) for (const d of arr(s.dialogues)) if (isObj(d) && isStr(d.id) && !dialogues.has(d.id)) { dialogues.set(d.id, d); fileOf.set(d.id, s.id); }
  const encounters = new Map(arr(bundle.encounters).filter((e) => isObj(e) && isStr(e.id)).map((e) => [e.id, e]));
  const endingDialogues = stories.flatMap((s) => arr(s.endings)).map((e) => e?.dialogue).filter(isStr);
  // 結局對話 → 結局 id（走進結局對話的世界記住自己的結局，給 ending 條件求值）
  // 兩個結局共用同一段對話時，走進來的世界不知道是哪一個結局（記成 null＝不確定），不會誤剪掉另一條路
  const endingOfDialogue = new Map();
  for (const e of stories.flatMap((s) => arr(s.endings))) {
    if (!isStr(e?.dialogue) || !isStr(e?.id)) continue;
    const k = `d:${e.dialogue}`;
    endingOfDialogue.set(k, endingOfDialogue.has(k) && endingOfDialogue.get(k) !== e.id ? null : e.id);
  }

  // 只有 join 對象（不含主角）＋主角不超過上限時，不可能超員
  const members = new Set();
  const noteJoins = (effects) => {
    for (const e of arr(effects)) {
      if (!isObj(e)) continue;
      if (isStr(e.join_party) && e.join_party !== HERO_ID) members.add(e.join_party);
      for (const id of arr(e.set_party)) if (isStr(id) && id !== HERO_ID) members.add(id); // M8：一次換整隊
    }
  };
  for (const d of dialogues.values()) noteJoins(dialogueEffects(d));
  for (const e of encounters.values()) noteJoins(e.on_win?.effects);
  for (const it of arr(bundle.items)) noteJoins(it?.field_effects);
  // M8：其他起點的預設存檔本身帶的隊友也算
  for (const a of arr(bundle.manifest?.alt_starts)) for (const id of arr(a?.state?.party)) if (isStr(id) && id !== HERO_ID) members.add(id);
  if (members.size + 1 <= MAX_PARTY) return null;

  // ---- 單元：對話 d:<id>、遭遇 e:<id>（on_win）、道具 i:<id>（field_effects） ----
  const units = new Map();
  const chainOf = (effects) => {
    const out = [];
    for (const e of arr(effects)) {
      if (!isObj(e)) continue;
      if (isStr(e.battle)) out.push(`e:${e.battle}`);
      if (isObj(e.goto) && isStr(e.goto.dialogue)) out.push(`d:${e.goto.dialogue}`);
      if (isObj(e.wake) && isStr(e.wake.dialogue)) out.push(`d:${e.wake.dialogue}`);
      if (e.resolve_ending === true) out.push(...endingDialogues.map((x) => `d:${x}`));
    }
    return out;
  };
  for (const [id, d] of dialogues) units.set(`d:${id}`, { effects: dialogueEffects(d), next: chainOf(dialogueEffects(d)) });
  for (const [id, e] of encounters) {
    const effects = arr(e.on_win?.effects).filter(isObj);
    units.set(`e:${id}`, { effects, next: [...chainOf(effects), ...(isStr(e.on_win?.dialogue) ? [`d:${e.on_win.dialogue}`] : [])] });
  }
  for (const it of arr(bundle.items)) if (isObj(it) && isStr(it.id) && Array.isArray(it.field_effects)) units.set(`i:${it.id}`, { effects: it.field_effects.filter(isObj), next: chainOf(it.field_effects) });

  const closure = new Map();
  const closureOf = (u) => {
    if (closure.has(u)) return closure.get(u);
    const seen = new Set();
    const stack = [u];
    while (stack.length) {
      const x = stack.pop();
      if (seen.has(x) || !units.has(x)) continue;
      seen.add(x);
      stack.push(...units.get(x).next);
    }
    closure.set(u, seen);
    return seen;
  };
  const hasParty = (u) => units.get(u)?.effects.some((e) => isStr(e.join_party) || isStr(e.leave_party) || Array.isArray(e.set_party));

  // 追蹤的旗標：含 join／leave 的對話讀到的旗標，排除引擎暗中設定的（lock 旗標、含冒號的 enter:／trade:／一次性觸發點）
  const lockFlags = new Set();
  for (const m of arr(bundle.maps)) for (const o of arr(m?.objects)) if (isStr(o?.lock?.flag)) lockFlags.add(o.lock.flag);
  const tracked = new Set();
  for (const [id, d] of dialogues) {
    if (!hasParty(`d:${id}`)) continue;
    for (const n of arr(d.nodes)) {
      for (const b of arr(n?.branches)) readFlags(b?.if, tracked);
      for (const c of arr(n?.choices)) readFlags(c?.if, tracked);
    }
  }
  // continue.alt 的 if 讀到的旗標也追蹤（依條件選開場，路線互斥）
  for (const s of stories) for (const a of arr(s.end_screen?.continue?.alt)) readFlags(a?.if, tracked);
  for (const f of [...tracked]) if (f.includes(':') || lockFlags.has(f)) tracked.delete(f);
  // 精簡前的追蹤集合：決定哪些單元要執行（relevant）。只寫被精簡掉的旗標的單元照樣執行——它的接續可能走進結局對話、改寫世界的結局
  const tracked0 = new Set(tracked);
  // 精簡（只影響速度，結果完全相同）：一個條件的每個結果，經過「沒有作用、也沒有條件」的節點之後都接到同一個節點時，
  // 它讀的旗標不改變任何世界（有作用＝入隊、離隊、換隊、寫追蹤中的旗標、交接、章末、接續）。選項另外要有一個不帶條件的（不會全部被藏起來）。
  // 任何一段對話裡都沒有「會改變去向」的讀取的旗標不追蹤；追蹤的旗標變少，有作用的效果也跟著變少，所以反覆精簡到不再變動為止。
  const acts = (effects) => arr(effects).some((e) => isObj(e) && (isStr(e.join_party) || isStr(e.leave_party) || Array.isArray(e.set_party)
    || (isStr(e.set_flag) && tracked.has(e.set_flag)) || (isStr(e.clear_flag) && tracked.has(e.clear_flag)) || isObj(e.begin_part)
    || isStr(e.chapter_end) || chainOf([e]).length > 0));
  /** 對話裡「會改變去向」的條件讀到的旗標（依目前追蹤的旗標判斷有沒有作用）。 */
  const decisiveReads = (d) => {
    const out = new Set();
    const nodes = new Map();
    for (const n of arr(d.nodes)) if (isObj(n) && isStr(n.id) && !nodes.has(n.id)) nodes.set(n.id, n); // 同 run：重複的 id 取第一個
    const plain = (n) => !acts(n.effects) && !(Array.isArray(n.choices) && n.choices.length) && arr(n.branches).length === 0;
    /** 從 next 往後跳過沒有作用、沒有條件的節點，回傳第一個「有事」的節點（或 END、或繞圈的記號） */
    const land = (next) => {
      const seen = new Set();
      let cur = next;
      for (;;) {
        if (cur === 'END' || !isStr(cur) || !nodes.has(cur)) return 'END';
        if (seen.has(cur)) return `loop:${[...seen].sort()[0]}`;
        seen.add(cur);
        const n = nodes.get(cur);
        if (!plain(n)) return `n:${cur}`;
        cur = n.next;
      }
    };
    for (const n of nodes.values()) {
      const choices = Array.isArray(n.choices) && n.choices.length ? n.choices : null;
      const conds = choices ?? arr(n.branches);
      if (!conds.some((c) => isObj(c) && c.if !== undefined)) continue;
      let irrelevant;
      if (choices) {
        const to = choices.map((c, i) => (isObj(c) && !acts(c.effects) ? land(c.next) : `c:${i}`));
        irrelevant = to.every((x) => x === to[0]) && choices.some((c) => isObj(c) && c.if === undefined);
      } else {
        const to = [...conds.map((b) => (isObj(b) ? land(b.next) : 'bad')), land(n.next)];
        irrelevant = to.every((x) => x === to[0]);
      }
      if (!irrelevant) for (const c of conds) readFlags(c?.if, out);
    }
    return out;
  };
  const altReads = new Set();
  for (const s of stories) for (const a of arr(s.end_screen?.continue?.alt)) readFlags(a?.if, altReads);
  for (;;) {
    const keep = new Set(altReads);
    for (const d of dialogues.values()) decisiveReads(d).forEach((f) => keep.add(f));
    const next = [...tracked].filter((f) => keep.has(f));
    if (next.length === tracked.size) break;
    tracked.clear();
    next.forEach((f) => tracked.add(f));
  }
  const writesTracked = (u) => units.get(u)?.effects.some((e) => (isStr(e.set_flag) && tracked0.has(e.set_flag)) || (isStr(e.clear_flag) && tracked0.has(e.clear_flag)) || isObj(e.begin_part));
  const endsChapter = (u) => units.get(u)?.effects.some((e) => isStr(e.chapter_end));
  const relevant = (u) => [...closureOf(u)].some((x) => hasParty(x) || writesTracked(x) || endsChapter(x));
  // 假設 B 的「本章一定會播」只算 join／leave（主線節拍）；只有 set_party 的值班表玩家可以不碰，不列入
  const hasJoinLeave = (u) => units.get(u)?.effects.some((e) => isStr(e.join_party) || isStr(e.leave_party));
  const partyRelevant = (u) => [...closureOf(u)].some(hasJoinLeave);

  // 自由入口：地圖引用到的，或沒有被任何接續（goto／wake／on_win／結局／continue／manifest.start）引用的對話
  const mapRefs = new Set();
  collectStrings(arr(bundle.maps), mapRefs);
  const chained = new Set();
  for (const u of units.values()) for (const x of u.next) chained.add(x);
  // 章節開場：continue 的對話，以及依條件分流（alt）的對話
  const allOpenings = (s) => [s?.end_screen?.continue?.dialogue, ...arr(s?.end_screen?.continue?.alt).map((a) => a?.dialogue)].filter(isStr).map((d) => `d:${d}`);
  for (const s of stories) for (const d of allOpenings(s)) chained.add(d);
  // M8：其他起點（manifest.alt_starts）的開場對話
  const altStarts = arr(bundle.manifest?.alt_starts).filter((a) => isObj(a) && isStr(a.chapter));
  for (const a of altStarts) if (isStr(a.dialogue)) chained.add(`d:${a.dialogue}`);
  for (const x of endingDialogues) chained.add(`d:${x}`);
  const startDlg = bundle.manifest?.start?.dialogue;
  if (isStr(startDlg)) chained.add(`d:${startDlg}`);
  const isFree = (u) => mapRefs.has(u.slice(2)) || !chained.has(u);
  // 每章都可能發生的：地圖直接引用的遭遇、道具
  const globalFree = [...units.keys()].filter((u) => ((u.startsWith('e:') && mapRefs.has(u.slice(2))) || u.startsWith('i:')) && relevant(u));

  // ---- 世界 ----
  // 用 JSON 編碼：id 含逗號、直線也不會讓兩個不同的世界撞成同一個 key（例如隊伍 ['a,b'] 與 ['a','b']）
  const keyOf = (w) => JSON.stringify([w.party, w.flags, w.mask, w.ending]);
  const mk = (party, flags, mask, ending = null) => ({ party: [...party].sort(), flags: [...flags].sort(), mask, ending });
  let worst = null;
  const notePeak = (party) => {
    if (party.length + 1 > MAX_PARTY && (!worst || party.length > worst.length)) worst = [...party].sort();
  };

  /** 三值條件：true／false／null（不確定）。 */
  const ev = (c, w) => {
    if (!isObj(c)) return null;
    const keys = Object.keys(c);
    if (keys.length !== 1) return null;
    const [k] = keys;
    const v = c[k];
    switch (k) {
      case 'flag': return tracked.has(v) ? w.flags.includes(v) : null;
      case 'not_flag': return tracked.has(v) ? !w.flags.includes(v) : null;
      case 'in_party': return v === HERO_ID ? true : w.party.includes(v);
      case 'ending': return w.ending === null ? null : w.ending === v; // 走過結局對話（或起點帶著結局）才知道
      case 'all': { const r = arr(v).map((x) => ev(x, w)); return r.includes(false) ? false : r.every((x) => x === true) ? true : null; }
      case 'any': { const r = arr(v).map((x) => ev(x, w)); return r.includes(true) ? true : r.every((x) => x === false) ? false : null; }
      case 'not': { const r = ev(v, w); return r === null ? null : !r; }
      default: return null;
    }
  };

  /** 套用效果：回傳 { w, pend（新增的接續）, ended }。 */
  const apply = (effects, w) => {
    const party = new Set(w.party);
    const flags = new Set(w.flags);
    const pend = [];
    let ended = false;
    for (const e of arr(effects)) {
      if (!isObj(e)) continue;
      if (isStr(e.join_party) && e.join_party !== HERO_ID) { party.add(e.join_party); notePeak([...party]); }
      if (isStr(e.leave_party)) party.delete(e.leave_party);
      if (Array.isArray(e.set_party)) { party.clear(); for (const id of e.set_party) if (isStr(id) && id !== HERO_ID) party.add(id); notePeak([...party]); }
      if (isStr(e.set_flag) && tracked.has(e.set_flag)) flags.add(e.set_flag);
      if (isStr(e.clear_flag) && tracked.has(e.clear_flag)) flags.delete(e.clear_flag);
      if (isObj(e.begin_part) && isStr(e.begin_part.id) && !flags.has(`part_begun:${e.begin_part.id}`)) { // 跨部交接：只留保留清單的旗標（每一部只執行一次）
        const keep = new Set(arr(e.begin_part.keep_flags));
        for (const f of [...flags]) if (!keep.has(f) && !f.startsWith('part_begun:')) flags.delete(f);
        flags.add(`part_begun:${e.begin_part.id}`);
      }
      if (isStr(e.chapter_end)) ended = true;
      pend.push(...chainOf([e]));
    }
    return { w: mk(party, flags, w.mask, w.ending), pend, ended };
  };

  const unitName = (u) => `${{ d: '對話', e: '遭遇', i: '道具' }[u[0]]} ${u.slice(2)}`;
  /** 等待中的接續（對話自己的 dq＋外層的 queue）裡同一個單元排太多次就停（接續形成循環，例如遭遇贏了之後的對話又接回同一個遭遇）。 */
  const checkRepeat = (src, dq, queue) => {
    if (dq.length + queue.length <= QUEUE_REPEAT_LIMIT) return;
    const count = new Map();
    for (const list of [dq, queue]) {
      for (const x of list) {
        const n = (count.get(x) ?? 0) + 1;
        if (n > QUEUE_REPEAT_LIMIT) throw new Error(`隊伍上限檢查：${unitName(src)} 的接續形成循環（等待中的接續裡，${unitName(x)} 超過 ${QUEUE_REPEAT_LIMIT} 次；檢查節點的 next、goto、wake、battle、on_win 是否接回自己）`);
        count.set(x, n);
      }
    }
  };
  /** 遭遇、道具（不是對話頂點）的接續：馬上排到外層佇列最前面。 */
  const enqueue = (src, pend, queue) => {
    if (!pend.length) return queue;
    const q = [...pend, ...queue];
    checkRepeat(src, [], q);
    return q;
  };
  /** 對話頂點的接續：依播放順序累加到這段對話自己的 dq，對話結束時（finish）才整批排到外層佇列最前面。 */
  const accrue = (src, pend, st) => {
    if (!pend.length) return st.dq;
    const dq = [...st.dq, ...pend];
    checkRepeat(src, dq, st.queue);
    return dq;
  };

  /**
   * 從世界 w 執行單元 u（含所有接續）。回傳 { ends: 世界[], exits: 世界[] }。
   * 狀態：{ at: 'u'（單元，unit）或 'v'（對話頂點：dlg、node、ci＝選項序號或 null）, w, queue（之後要接續的單元）,
   *   dq（播放中的這段對話到目前為止留下的接續，依播放順序；不在對話裡時是空的）, ended }。
   * 對話結束時 dq 整批排到 queue 最前面：同一段對話的接續依序處理，接續裡又播的對話也先處理完自己的（深度優先），才回到外層剩下的。
   * 位置用欄位記，不拼成字串再解析（id 含冒號也不會解錯）。
   */
  const run = (u, w0) => {
    const ends = new Map();
    const exits = new Map();
    const seen = new Set();
    const stack = [{ at: 'u', unit: u, w: w0, queue: [], dq: [], ended: false }];
    const finish = (st) => {
      if (st.ended) { exits.set(keyOf(st.w), st.w); return; }
      const q = st.dq.length ? [...st.dq, ...st.queue] : st.queue; // 對話結束：這段對話的接續整批排到最前面
      if (q.length) { stack.push({ at: 'u', unit: q[0], w: st.w, queue: q.slice(1), dq: [], ended: false }); return; }
      ends.set(keyOf(st.w), st.w);
    };
    while (stack.length) {
      const st = stack.pop();
      // 狀態的 key：一次 JSON 編碼（單元 8 欄、對話頂點 10 欄，長度不同不會撞；id 含任何符號都不會混淆）
      const sw = st.w;
      const sk = JSON.stringify(st.at === 'u'
        ? [st.unit, sw.party, sw.flags, sw.mask, sw.ending, st.queue, st.dq, st.ended]
        : [st.dlg, st.node, st.ci, sw.party, sw.flags, sw.mask, sw.ending, st.queue, st.dq, st.ended]);
      if (seen.has(sk)) continue;
      seen.add(sk);
      if (seen.size > MAX_WORLDS * 10) throw new Error('隊伍上限檢查：狀態太多');
      if (st.at === 'u') {
        const id = st.unit;
        if (id.startsWith('d:')) {
          const d = dialogues.get(id.slice(2));
          if (!d || !isStr(d.start)) { finish(st); continue; }
          const w = endingOfDialogue.has(id) ? mk(st.w.party, st.w.flags, st.w.mask, endingOfDialogue.get(id)) : st.w;
          stack.push({ ...st, w, at: 'v', dlg: d.id, node: d.start, ci: null });
        } else if (id.startsWith('e:')) {
          const enc = encounters.get(id.slice(2));
          if (!enc) { finish(st); continue; }
          // 可逃跑：也可能沒有接續
          if (enc.can_flee === true) finish(st);
          const r = apply(enc.on_win?.effects, st.w);
          const more = [...r.pend, ...(isStr(enc.on_win?.dialogue) ? [`d:${enc.on_win.dialogue}`] : [])];
          finish({ ...st, w: r.w, queue: enqueue(id, more, st.queue), ended: st.ended || r.ended });
        } else {
          const it = arr(bundle.items).find((x) => x?.id === id.slice(2));
          const r = apply(it?.field_effects, st.w);
          finish({ ...st, w: r.w, queue: enqueue(id, r.pend, st.queue), ended: st.ended || r.ended });
        }
        continue;
      }
      // 對話頂點：節點（ci＝null）或節點上的第 ci 個選項
      const { dlg: dlgId, node: nodeId, ci } = st;
      const d = dialogues.get(dlgId);
      const node = arr(d?.nodes).find((n) => isObj(n) && n.id === nodeId);
      if (!node) { finish(st); continue; }
      const goNext = (next, s) => {
        if (next === 'END' || !isStr(next)) finish(s);
        else stack.push({ ...s, at: 'v', dlg: dlgId, node: next, ci: null });
      };
      if (ci !== null) {
        const c = arr(node.choices)[ci];
        const r = apply(c?.effects, st.w);
        goNext(c?.next, { ...st, w: r.w, dq: accrue(`d:${dlgId}`, r.pend, st), ended: st.ended || r.ended });
        continue;
      }
      const r = apply(node.effects, st.w);
      const s = { ...st, w: r.w, dq: accrue(`d:${dlgId}`, r.pend, st), ended: st.ended || r.ended };
      if (Array.isArray(node.choices) && node.choices.length) {
        node.choices.forEach((c, i) => {
          if (isObj(c) && (c.if === undefined || ev(c.if, s.w) !== false)) stack.push({ ...s, at: 'v', dlg: dlgId, node: nodeId, ci: i });
        });
        continue;
      }
      let fallthrough = true;
      for (const b of arr(node.branches)) {
        if (!isObj(b)) continue;
        const t = ev(b.if, s.w);
        if (t === false) continue;
        goNext(b.next, s);
        if (t === true) { fallthrough = false; break; }
      }
      if (fallthrough) goNext(node.next, s);
    }
    return { ends: [...ends.values()], exits: [...exits.values()] };
  };

  /**
   * 世界 w 接下來的開場對話（依 continue.alt 的 if 三值依序求值）：確定成立 → 用它、停止；確定不成立 → 跳過；
   * 不確定 → 兩種都可能（加入它，繼續看下一個）；沒有確定成立的就加上預設的 continue。null 表示那條路沒有開場對話。
   */
  const openingsFor = (s, w) => {
    const cont = s?.end_screen?.continue;
    if (!isObj(cont)) return [null]; // 沒有 continue：下一章沒有開場對話，世界照樣帶過去
    const out = [];
    for (const a of arr(cont.alt)) {
      if (!isObj(a)) continue;
      const t = ev(a.if, w);
      if (t === false) continue;
      out.push(isStr(a.dialogue) ? `d:${a.dialogue}` : null);
      if (t === true) return out;
    }
    out.push(isStr(cont.dialogue) ? `d:${cont.dialogue}` : null);
    return out;
  };

  // ---- 章節 ----
  const order = Array.isArray(bundle.manifest?.chapters) ? bundle.manifest.chapters.filter((c) => stories.some((s) => s.id === c)) : [];
  for (const s of stories) if (!order.includes(s.id)) order.push(s.id);

  // 旗標的存活範圍：每一章開始時，只留下這一章或之後還可能「改變去向」的追蹤旗標（其餘的讀取不論真假都接到同一個節點，
  // 結果相同；留著只會讓同樣的隊伍分裂成很多個世界）。「這一章會執行」＝這一章的自由入口、每章都可能發生的單元、開場對話，
  // 連同它們的接續；加上這一章 continue.alt 讀的旗標（決定下一章的開場）。
  const readsOfUnit = new Map([...dialogues].map(([id, d]) => [`d:${id}`, decisiveReads(d)]));
  const freeOf = (ch) => [...units.keys()].filter((u) => u.startsWith('d:') && fileOf.get(u.slice(2)) === ch && isFree(u) && relevant(u));
  const liveFrom = new Array(order.length + 1).fill(null);
  liveFrom[order.length] = new Set();
  for (let i = order.length - 1; i >= 0; i -= 1) {
    const ch = order[i];
    const prev = i > 0 ? stories.find((s) => s.id === order[i - 1]) : null;
    const entry = [...freeOf(ch), ...globalFree, ...(i === 0 && isStr(startDlg) ? [`d:${startDlg}`] : []), ...(prev ? allOpenings(prev) : []),
      ...altStarts.filter((a) => a.chapter === ch && isStr(a.dialogue)).map((a) => `d:${a.dialogue}`)];
    const live = new Set(liveFrom[i + 1]);
    for (const u of entry) for (const x of closureOf(u)) for (const f of readsOfUnit.get(x) ?? []) if (tracked.has(f)) live.add(f);
    for (const a of arr(stories.find((s) => s.id === ch)?.end_screen?.continue?.alt)) { const r = new Set(); readFlags(a?.if, r); for (const f of r) if (tracked.has(f)) live.add(f); }
    liveFrom[i] = live;
  }
  const liveFlags = (flags, i) => flags.filter((f) => f.startsWith('part_begun:') || liveFrom[i].has(f));

  // carry：上一章結束時的世界與這一章的開場對話們（continue 與 alt 都可能，取聯集）
  let carry = [{ w: mk([], [], 0), openings: isStr(startDlg) ? [`d:${startDlg}`] : [null] }];
  for (const [ci, ch] of order.entries()) {
    // 其他起點：從這一章開始的預設存檔（隊友、追蹤中的旗標）
    for (const a of altStarts.filter((x) => x.chapter === ch)) {
      const st = isObj(a.state) ? a.state : {};
      const flags = Object.entries(isObj(st.flags) ? st.flags : {}).filter(([f, v]) => v === true && tracked.has(f)).map(([f]) => f);
      const party = arr(st.party).filter((id) => isStr(id) && id !== HERO_ID);
      notePeak(party);
      carry.push({ w: mk(party, flags, 0, isStr(st.ending) ? st.ending : null), openings: [isStr(a.dialogue) ? `d:${a.dialogue}` : null] });
    }
    const free = freeOf(ch);
    const required = free.filter(partyRelevant);
    const bit = new Map(required.map((u, i) => [u, 2 ** i]));
    const full = 2 ** required.length - 1;
    const all = new Map();
    const exits = new Map();
    const queue = [];
    const add = (w) => { const k = keyOf(w); if (!all.has(k)) { all.set(k, w); queue.push(w); } };
    const addExit = (w) => { if ((w.mask & full) === full) { const x = mk(w.party, w.flags, 0, w.ending); exits.set(keyOf(x), x); } };
    const starts = new Map();
    for (const { w, openings } of carry) {
      const start = mk(w.party, liveFlags(w.flags, ci), 0, w.ending);
      const k = `${keyOf(start)}|${JSON.stringify(openings)}`; // 兩段都是 JSON（自帶邊界），id 含「|」也不會混淆
      if (!starts.has(k)) starts.set(k, { start, openings });
    }
    for (const { start, openings } of starts.values()) {
      for (const o of openings) {
        if (o === null) { add(start); continue; }
        const r = run(o, start); r.ends.forEach(add); r.exits.forEach(addExit);
      }
    }
    while (queue.length) {
      if (all.size > MAX_WORLDS) throw new Error('隊伍上限檢查：可能的隊伍狀態太多');
      const w = queue.shift();
      for (const u of [...free, ...globalFree]) {
        const r = run(u, { ...w, mask: w.mask | (bit.get(u) ?? 0) });
        r.ends.forEach(add);
        r.exits.forEach(addExit);
      }
    }
    const story = stories.find((s) => s.id === ch);
    carry = (exits.size ? [...exits.values()] : [...all.values()].map((w) => mk(w.party, w.flags, 0, w.ending))).map((w) => ({ w, openings: openingsFor(story, w) }));
  }
  return worst;
}
