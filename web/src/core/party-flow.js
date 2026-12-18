// 隊伍上限的靜態檢查（規格補充 2 第 10 條＋規格補充 3 第 3 條＋M5 補充）：依劇情順序追蹤「可能的隊伍狀態」。
//
// 模型（保守：只會多報、不會漏報，除了下面列出的假設）：
// - 世界（world）＝{ 隊伍成員, 追蹤中的旗標, 本章已播過哪些必播的自由入口（假設 B）, 結局, 還沒處理的待處理（state.pending） }。
//   從新遊戲（只有主角、旗標全空）開始。
// - 章節依 manifest.chapters 的順序處理。每一章：
//   1. 上一章結束（chapter_end）時的每個世界，先跑這一章的開場：continue（依 alt 的 if）地圖的 on_enter（第一次進入才有，
//      兩種都走），再播 continue 的對話（ChapterEndScene.continueNext）。新遊戲、其他起點則是先播起點的對話再播 on_enter（NameScene）。
//   2. 本章的「自由入口對話」（本章檔案裡、地圖物件、觸發點、出口等引用到的，或沒有被任何接續引用的；加上前面章節檔案裡
//      地圖引用到、連同接續都不動隊伍、但會寫這一章或之後還會讀的旗標、改寫結局，或接續會走到本章章末的對話，例如共用地圖上的 NPC）可以以任意順序、
//      任意次數播放：對每個世界反覆套用，直到不再出現新的世界（不動點）。
//   3. 對話內部逐條路徑模擬：節點 effects → branches（依序比對）／choices（條件不是「一定不成立」的都可以選）。
//      待處理的事（battle、goto、enter_dream、wake、resolve_ending；promote、open_chat、open_trade 也寫進 pending，但不播劇情對話、
//      不改變世界，模型不寫）的處理順序照遊戲（MapScene 的 runDialogue／runPending）：
//      效果把待處理接在世界的 pending 後面；對話播完才把 pending 整批取出依序處理，這一批處理完再取，直到取不到；
//      這一批裡又播的對話播完時同樣整批取走（巢狀），處理完才回到外層這一批剩下的。
//      - 遭遇：可逃跑的也可能沒有劇情；贏了先套 on_win.effects（待處理接在 pending 後面），有 on_win.dialogue 才接著播；
//        沒有的話 on_win.effects 留下的待處理等下一次取 pending（下一段對話播完、或外層這一批處理完）才處理。
//      - goto：先播目的地圖的 on_enter（第一次進入才有：模型不知道是不是第一次，兩種都走）再播 goto.dialogue；enter_dream：on_enter。
//      - resolve_ending：同 ending.js，用目前章節的 endings 依序三值求值：確定成立 → 取它並停止；不確定 → 也可能（繼續看下一個）；
//        確定不成立 → 跳過。每個可能的結局各走一條路（世界記住結局 id），只播那個結局的對話。
//      - 道具（地圖選單）、觸發點／調查直接開打的遭遇留下的待處理，流程結束時還在 pending，等下一段對話播完才處理；
//        存檔一律把 pending 寫成 null，所以也加上清掉的世界。留下的 pending 存成集合（見假設 C）。
//      - 戰鬥輸了「重新挑戰」：prepareRetry 把 pending 清成 null 再開戰，打贏後外層各批照跑（見 D）。
//   4. 本章的世界在本章的 chapter_end 那一刻（那段對話播完時；剩下的待處理清掉）記為「章末世界」，交給下一章。
//      chapter_end 只在對話裡有效（遊戲在對話播完時比對 chapter_done 偵測）；遭遇 on_win、道具裡的 chapter_end 由 validate 擋下。
//      已經結束過的章節的 chapter_end（例如前一章的對話在這一章重播）不算章末，沒有作用。之後章節的 chapter_end 在這一章播出時，
//      遊戲會直接跳到那一章的章末，模型不模擬；validate 用位置推定擋下大部分：chapter_end 的值必須等於所在對話的章節；其他起點的
//      chapter_done 必須列出之前的全部章節；前面章節檔案裡的流程經接續走到之後章節的章末對話；地圖直接開打的遭遇勝利後走到任何章末。
//      檢查不到的見假設 E。
// - 條件三值求值：追蹤中的旗標（只由對話／遭遇／道具效果 set_flag、clear_flag 設定的旗標；begin_part 清掉保留清單以外的，
//   而且被含 join／leave／set_party 的對話讀取）、in_party、結局（判定過或起點帶著）可以確定真假；其他條件一律「不確定」，兩條路都走。
//   只為速度的精簡（結果相同）：真假都接到同一個節點的讀取不算（見下方「精簡」）；每章開始時，之後不會再改變去向的旗標從世界裡拿掉，
//   之後讀不到的結局記成不確定；同一個世界播同一段對話的結果記起來重複使用。
// 假設（與規格補充 3 的既有假設相同性質）：
//   A. 前面章節檔案裡含入隊／離隊／換隊（連同接續）的對話不會在之後的章節重播（以旗標守門）；不動隊伍的照樣重播（見 2.）。
//   B. 本章含 join／leave 的自由入口對話（連同它的接續），在本章結束前至少播過一次（入隊、離隊都是主線節拍）。
//      只含 set_party 的對話（值班表）玩家可以不碰，不在此列；但它和含 join／leave 的對話一樣參與旗標追蹤與任意順序的重播。
//      章末世界只採計滿足 B 的世界；如果一個都沒有（例如本章沒有 chapter_end），改用本章所有可能的世界。
//   C. 流程結束時留下的待處理（道具、直接開打的遭遇）存成排序過、不重複的集合，取出時分岔「下一個處理哪一個」，各種順序都走
//      （遊戲照使用的先後處理，是其中一種，所以順序不會漏）。唯一的簡化：同一件事累積多次（同一個道具連用、中間不播任何對話）
//      只處理一次。模型裡這些來源隨時可用、次數不限，世界數最多是「會留下不同待處理的來源數」的 2 的次方倍（不是階乘）。
//   D. 不是假設，是遊戲的現況（模型照著走）：重新挑戰清掉的 pending 包含同一批前面的遭遇（沒有 on_win.dialogue）留下的接續，
//      那些接續就此消失；所以 pending 不空時，遭遇多一條「先清掉 pending 再套 on_win」的路。
//      （validate 已禁止道具 field_effects 與遭遇 on_win.effects 放會留下接續的效果（battle、goto、enter_dream、wake、open_chat、
//      open_trade、resolve_ending、promote），所以假設 C、D 與留下集合的分岔在合法資料裡不會發生；模型照樣保留，當作保險。）
//   E. 之後章節檔案裡、地圖直接引用的對話（物件 look／echo／lock、觸發點、出口 blocked、地圖 on_enter），在之前的章節不會播出
//      （劇本要用旗標守門，例如 pX_started；validate 不做可達性分析，檢查不到）。
// 回傳最大的超員隊伍（成員 id 陣列，不含主角），沒有超員回 null。
import { HERO_ID, MAX_PARTY } from './stats.js';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v !== '';
const arr = (v) => (Array.isArray(v) ? v : []);
const MAX_WORLDS = 20000;
// 同一件事同時在等待中（世界的 pending＋各批還沒處理的項目）排了超過這麼多次＝接續形成循環。
// 合法的內容也可能排很多次（例如一段對話連打同一個遭遇），所以上限放寬；
// 真正的循環會無限排下去，不提早停的話要跑到「狀態太多」才停，而且每一步都越來越慢。
// 已知限制（舊版就有）：選項 next 繞回中樞節點、選了就打遭遇的中樞選單，模型可能當成永遠選得到而報成循環
// （例如守門旗標沒被追蹤，或旗標在遭遇的 on_win 才設：遭遇要等對話播完才打，回到選單時還沒設）。
// 這種選單的寫法：選項 next 設 END，挑戰放進 goto 的子對話，子對話裡先打遭遇、之後再 goto 回中樞
// （同一個節點的效果、之後的節點，或 on_win.dialogue 的對話都可以）；中樞重播時狀態相同，會被去重停下來。
// 勝利旗標照樣寫在 on_win，可逃跑的遭遇逃跑後挑戰還在。
const QUEUE_REPEAT_LIMIT = 64;

/**
 * 四個整數一組的集合（開放定址的雜湊表），記「走過的狀態」用：狀態的每個部分都先編號，比對只比四個整數。
 * clear 只換一個世代編號，不重新配置（一次檢查要清十幾萬次）。
 */
class TupleSet {
  constructor() { this.cap = 1024; this.data = new Int32Array(this.cap * 5); this.gen = 1; this.size = 0; }

  clear() { this.gen += 1; this.size = 0; }

  /** 加入一組；回傳是不是新的。 */
  add(a, b, c, d) {
    if (this.size * 2 >= this.cap) this.grow();
    const { data, gen } = this;
    let h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b) ^ Math.imul(c, 0xc2b2ae35) ^ Math.imul(d, 0x27d4eb2f);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    for (let i = (h ^ (h >>> 13)) & (this.cap - 1); ; i = (i + 1) & (this.cap - 1)) {
      const p = i * 5;
      if (data[p] !== gen) {
        data[p] = gen; data[p + 1] = a; data[p + 2] = b; data[p + 3] = c; data[p + 4] = d;
        this.size += 1;
        return true;
      }
      if (data[p + 1] === a && data[p + 2] === b && data[p + 3] === c && data[p + 4] === d) return false;
    }
  }

  grow() {
    const { data: old, gen, cap } = this;
    this.cap = cap * 2; this.data = new Int32Array(this.cap * 5); this.gen = 1; this.size = 0;
    for (let p = 0; p < old.length; p += 5) if (old[p] === gen) this.add(old[p + 1], old[p + 2], old[p + 3], old[p + 4]);
  }
}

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
  const itemById = new Map();
  for (const it of arr(bundle.items)) if (isObj(it) && isStr(it.id) && !itemById.has(it.id)) itemById.set(it.id, it);
  const storyById = new Map();
  for (const s of stories) if (!storyById.has(s.id)) storyById.set(s.id, s);
  // 地圖的 on_enter（第一次進入時播；goto、enter_dream、章節開場都會進入地圖）
  const mapById = new Map();
  for (const m of arr(bundle.maps)) if (isObj(m) && isStr(m.id) && !mapById.has(m.id)) mapById.set(m.id, m);
  const onEnterOf = (mapId) => { const m = mapById.get(mapId); return isStr(m?.on_enter) ? m.on_enter : null; };
  const endingDialogues = stories.flatMap((s) => arr(s.endings)).map((e) => e?.dialogue).filter(isStr);
  const endingDlgSet = new Set(endingDialogues);
  /** resolve_ending 判定用的 endings（同 ending.js 的 pickStory：目前章節有 endings 就用它，否則唯一一個有 endings 的章節；都不是＝判定失敗）。 */
  const hasEndings = (s) => isObj(s) && Array.isArray(s.endings) && s.endings.length > 0;
  const endingsFor = (ch) => {
    const cur = storyById.get(ch);
    if (hasEndings(cur)) return cur.endings.filter(isObj);
    const withEndings = stories.filter(hasEndings);
    return withEndings.length === 1 ? withEndings[0].endings.filter(isObj) : [];
  };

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

  // ---- 待處理的事（task，同遊戲的 state.pending 與 runPending 的一批）----
  // ['d', 對話]、['D', 結局對話]（resolve_ending 挑中的）、['e', 遭遇]、['i', 道具]、['g', 地圖, 對話或 null]（goto）、
  // ['n', 地圖]（enter_dream）、['r']（resolve_ending）、['S', [...]]（流程結束時留下的待處理，集合）、
  // ['$']（runPending：把目前的待處理整批取出來處理，處理完再取，直到沒有）
  /** 一個效果寫進待處理的事（沒有作用的 goto、enter_dream、wake 不寫：之後不會播任何對話）。 */
  const tasksOf = (e) => {
    if (!isObj(e)) return [];
    if (isStr(e.battle)) return [['e', e.battle]];
    if (isObj(e.goto)) { const d = isStr(e.goto.dialogue) ? e.goto.dialogue : null; return d !== null || onEnterOf(e.goto.map) !== null ? [['g', e.goto.map, d]] : []; }
    if (isObj(e.enter_dream)) return onEnterOf(e.enter_dream.map) !== null ? [['n', e.enter_dream.map]] : [];
    if (isObj(e.wake) && isStr(e.wake.dialogue)) return [['d', e.wake.dialogue]]; // 醒來（不重播 on_enter）之後播
    if (e.resolve_ending === true) return [['r']];
    // promote（失敗時）、open_chat（沒開雲端時）、open_trade 也寫進 pending，但不播劇情對話、不改變世界；晉升失敗與自由交談的系統對話
    // 播完雖然也會取走 pending，合法資料裡那時 pending 一定是空的（道具、遭遇 on_win 不能留下接續，validate 擋），所以不寫
    return [];
  };

  // ---- 單元：對話 d:<id>、遭遇 e:<id>（on_win）、道具 i:<id>（field_effects）。next＝之後可能接著播的單元（只用來算可達範圍） ----
  const units = new Map();
  const nextOf = (effects) => {
    const out = [];
    for (const e of arr(effects)) {
      if (!isObj(e)) continue;
      if (isStr(e.battle)) out.push(`e:${e.battle}`);
      if (isObj(e.goto)) for (const d of [onEnterOf(e.goto.map), e.goto.dialogue]) if (isStr(d)) out.push(`d:${d}`);
      if (isObj(e.enter_dream) && onEnterOf(e.enter_dream.map) !== null) out.push(`d:${onEnterOf(e.enter_dream.map)}`);
      if (isObj(e.wake) && isStr(e.wake.dialogue)) out.push(`d:${e.wake.dialogue}`);
      if (e.resolve_ending === true) out.push(...endingDialogues.map((x) => `d:${x}`));
    }
    return out;
  };
  for (const [id, d] of dialogues) units.set(`d:${id}`, { effects: dialogueEffects(d), next: nextOf(dialogueEffects(d)) });
  for (const [id, e] of encounters) {
    const effects = arr(e.on_win?.effects).filter(isObj);
    units.set(`e:${id}`, { effects, next: [...nextOf(effects), ...(isStr(e.on_win?.dialogue) ? [`d:${e.on_win.dialogue}`] : [])] });
  }
  for (const it of itemById.values()) if (Array.isArray(it.field_effects)) units.set(`i:${it.id}`, { effects: it.field_effects.filter(isObj), next: nextOf(it.field_effects) });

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
    || isStr(e.chapter_end) || tasksOf(e).length > 0));
  /** 對話裡「會改變去向」的條件讀到的旗標（依目前追蹤的旗標判斷有沒有作用）。 */
  const decisiveReads = (d) => {
    const out = new Set();
    const nodes = new Map();
    for (const n of arr(d.nodes)) if (isObj(n) && isStr(n.id)) nodes.set(n.id, n); // 同 dialogue.js（new Map）：重複的 id 取最後一個（validate 本來就擋）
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
  // continue.alt 與 endings 的 if 讀到的旗標一定會改變去向（開場、結局），不精簡掉
  const altReads = new Set();
  for (const s of stories) for (const a of arr(s.end_screen?.continue?.alt)) readFlags(a?.if, altReads);
  for (const s of stories) for (const e of arr(s.endings)) readFlags(e?.if, altReads);
  for (;;) {
    const keep = new Set(altReads);
    for (const d of dialogues.values()) decisiveReads(d).forEach((f) => keep.add(f));
    const next = [...tracked].filter((f) => keep.has(f));
    if (next.length === tracked.size) break;
    tracked.clear();
    next.forEach((f) => tracked.add(f));
  }
  // 改寫世界：寫追蹤中的旗標、交接、判定結局（世界的結局）、不經判定走進結局對話（世界的結局變成不確定）
  const writesWorld = (u) => (u.startsWith('d:') && endingDlgSet.has(u.slice(2))) || units.get(u)?.effects.some((e) => (isStr(e.set_flag) && tracked0.has(e.set_flag))
    || (isStr(e.clear_flag) && tracked0.has(e.clear_flag)) || isObj(e.begin_part) || e.resolve_ending === true);
  const endsChapter = (u) => units.get(u)?.effects.some((e) => isStr(e.chapter_end));
  const relevant = (u) => [...closureOf(u)].some((x) => hasParty(x) || writesWorld(x) || endsChapter(x));
  // 假設 B 的「本章一定會播」只算 join／leave（主線節拍）；只有 set_party 的值班表玩家可以不碰，不列入
  const hasJoinLeave = (u) => units.get(u)?.effects.some((e) => isStr(e.join_party) || isStr(e.leave_party));
  const partyRelevant = (u) => [...closureOf(u)].some(hasJoinLeave);

  // 自由入口：地圖引用到的，或沒有被任何接續（goto／wake／on_win／結局／continue／manifest.start）引用的對話
  const mapRefs = new Set();
  collectStrings(arr(bundle.maps), mapRefs);
  const chained = new Set();
  for (const u of units.values()) for (const x of u.next) chained.add(x);
  // 章節開場（同 ChapterEndScene.continueNext）：continue 與依條件分流（alt）的地圖的 on_enter，以及它們的對話
  const contEntries = (s) => { const c = s?.end_screen?.continue; return isObj(c) ? [c, ...arr(c.alt).filter(isObj)] : []; };
  const allOpenings = (s) => contEntries(s).flatMap((c) => [onEnterOf(c.map), c.dialogue]).filter(isStr).map((d) => `d:${d}`);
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
  // 世界＝{ s（處境：隊伍、旗標、結局）, mask, pend（還沒處理的待處理，同 state.pending）, key }。
  // pend 只有遭遇（沒有 on_win.dialogue）與道具會在流程結束時留下，等下一段對話播完才處理。
  //
  // 編號（只影響速度，走過的狀態、先後順序、狀態數都和直接比對內容相同）：隊伍、旗標、處境、待處理的事、串列，同樣的內容只建一個物件，
  // 帶著編號；比對狀態只比編號，套用效果、串接串列的結果記在物件上重複使用。
  // 編號時用 JSON 編碼比對內容：id 含逗號、直線也不會讓兩個不同的世界撞在一起（例如隊伍 ['a,b'] 與 ['a','b']）。
  /** 字串陣列的編號池：同樣的內容（順序也相同）回傳同一個 { id, list, has }。 */
  const listPool = () => {
    const pool = new Map();
    return (list) => {
      const k = JSON.stringify(list);
      let x = pool.get(k);
      if (!x) { x = { id: pool.size, list, has: new Set(list) }; pool.set(k, x); }
      return x;
    };
  };
  const partyPool = listPool();
  const flagsPool = listPool();
  const situations = new Map();
  /** 處境：party、flags 是編號池裡的物件；dup＝隊伍有重複的 id（只有起點的預設存檔寫錯時才會），套用效果時會去掉。 */
  const situation = (party, flags, ending) => {
    const k = JSON.stringify([party.id, flags.id, ending]);
    let s = situations.get(k);
    if (!s) { s = { id: situations.size, party, flags, ending, dup: party.has.size !== party.list.length, byEnding: new Map() }; situations.set(k, s); }
    return s;
  };
  const mkSit = (party, flags, ending = null) => situation(partyPool([...party].sort()), flagsPool([...flags].sort()), ending);
  const withEnding = (s, ending) => {
    if (s.ending === ending) return s;
    let x = s.byEnding.get(ending);
    if (!x) { x = situation(s.party, s.flags, ending); s.byEnding.set(ending, x); }
    return x;
  };
  let worst = null;
  const notePeak = (party) => {
    if (party.length + 1 > MAX_PARTY && (!worst || party.length > worst.length)) worst = [...party].sort();
  };

  // ---- 待處理的事與串列（編號） ----
  // 一件事＝{ kind, a, b, json, cid, …}，對應 tasksOf 的 [kind, a, b]；cid 是內容（JSON）的編號。
  // goto 的地圖寫錯（不是字串）時，不同的值可能有相同的 JSON（例如 undefined 與 null）：物件分開（錯誤訊息照原樣），cid 相同（算同一件事）。
  const taskPool = new Map();
  const taskCids = new Map();
  const cidOf = (pool, k) => { let n = pool.get(k); if (n === undefined) { n = pool.size; pool.set(k, n); } return n; };
  let taskCount = 0;
  const newTask = (raw, parts = null) => {
    const json = JSON.stringify(raw);
    const t = { n: taskCount, kind: raw[0], a: raw[1], b: raw[2], json, cid: cidOf(taskCids, json), parts, one: null, seqs: null };
    taskCount += 1;
    return t;
  };
  const task = (raw) => {
    let byA = taskPool.get(raw[0]);
    if (!byA) { byA = new Map(); taskPool.set(raw[0], byA); }
    let byB = byA.get(raw[1]);
    if (!byB) { byB = new Map(); byA.set(raw[1], byB); }
    let t = byB.get(raw[2]);
    if (!t) { t = newTask(raw); byB.set(raw[2], t); }
    return t;
  };
  const DRAIN = task(['$']);
  const lists = new Map();
  const listCids = new Map();
  /** 一串事（依序）；同樣的內容回傳同一個 { items, len, cid }。 */
  const listOf = (items) => {
    const k = items.map((t) => t.n).join();
    let l = lists.get(k);
    if (!l) { l = { items, len: items.length, cid: cidOf(listCids, items.map((t) => t.cid).join()), rest: null, sealed: null, left: null, cats: new Map() }; lists.set(k, l); }
    return l;
  };
  const NIL = listOf([]);
  const one = (t) => { t.one ??= listOf([t]); return t.one; };
  /** 去掉第一件。 */
  const restOf = (l) => { l.rest ??= listOf(l.items.slice(1)); return l.rest; };
  /** 兩串接起來。 */
  const cat = (a, b) => {
    if (!a.len) return b;
    if (!b.len) return a;
    let l = a.cats.get(b);
    if (!l) { l = listOf([...a.items, ...b.items]); a.cats.set(b, l); }
    return l;
  };
  /** 對話播完要做 runPending（K 前面加一個 ['$']）。連續兩個 ['$'] 和一個相同（前一個取到沒有才結束，後一個一定取不到），只留一個。 */
  const sealed = (K) => { K.sealed ??= K.len && K.items[0] === DRAIN ? K : listOf([DRAIN, ...K.items]); return K.sealed; };
  const setTasks = new Map();
  /** 流程結束時留下的待處理 ['S', [...]]。 */
  const setTask = (parts) => {
    const k = parts.map((t) => t.n).join();
    let t = setTasks.get(k);
    if (!t) { t = newTask(['S', parts.map((x) => JSON.parse(x.json))], parts); setTasks.set(k, t); }
    return t;
  };
  /** 流程結束時留下的待處理 → 排序過、不重複的集合（攤平之前留下的集合；假設 C）；沒有就是空的。 */
  const leftover = (pend) => {
    if (!pend.len) return pend;
    if (!pend.left) {
      const all = new Map();
      for (const t of pend.items) for (const x of t.kind === 'S' ? t.parts : [t]) all.set(x.json, x);
      pend.left = one(setTask([...all.keys()].sort().map((k) => all.get(k))));
    }
    return pend.left;
  };

  const mkWorld = (s, mask, pend = NIL) => ({ s, mask, pend, key: `${s.id},${mask},${pend.cid}` });

  /** 三值條件：把條件編成函式（處境 → true／false／null（不確定））。每個條件物件只編一次。 */
  const UNSURE = () => null;
  const conds = new Map();
  const buildCond = (c) => {
    const keys = Object.keys(c);
    if (keys.length !== 1) return UNSURE;
    const [k] = keys;
    const v = c[k];
    switch (k) {
      case 'flag': return tracked.has(v) ? (s) => s.flags.has.has(v) : UNSURE;
      case 'not_flag': return tracked.has(v) ? (s) => !s.flags.has.has(v) : UNSURE;
      case 'in_party': return v === HERO_ID ? () => true : (s) => s.party.has.has(v);
      case 'ending': return (s) => (s.ending === null ? null : s.ending === v); // 判定過結局（或起點帶著結局）才知道
      case 'all': case 'any': {
        const subs = arr(v).map(condOf);
        const stop = k === 'any'; // all：有一個 false 就是 false；any：有一個 true 就是 true
        return (s) => {
          let res = !stop;
          for (const f of subs) { const r = f(s); if (r === stop) return stop; if (r === null) res = null; }
          return res;
        };
      }
      case 'not': { const f = condOf(v); return f === UNSURE ? UNSURE : (s) => { const r = f(s); return r === null ? null : !r; }; }
      default: return UNSURE;
    }
  };
  const condOf = (c) => {
    if (!isObj(c)) return UNSURE;
    let f = conds.get(c);
    if (!f) { f = buildCond(c); conds.set(c, f); }
    return f;
  };

  // 效果陣列（節點、選項、遭遇、道具）整理成 { ops（會改變隊伍、旗標的效果）, tasks（寫進待處理的事）, ce（chapter_end 的值）, memo }
  const cePool = listPool();
  const NO_CE = cePool([]);
  const NO_FX = { ops: [], tasks: NIL, ce: [], memo: null };
  const effectSets = new Map();
  const fxOf = (effects) => {
    if (!Array.isArray(effects) || !effects.length) return NO_FX;
    let fx = effectSets.get(effects);
    if (!fx) {
      const list = effects.filter(isObj);
      fx = {
        ops: list.filter((e) => isStr(e.join_party) || isStr(e.leave_party) || Array.isArray(e.set_party) || (isStr(e.set_flag) && tracked.has(e.set_flag))
          || (isStr(e.clear_flag) && tracked.has(e.clear_flag)) || (isObj(e.begin_part) && isStr(e.begin_part.id))),
        tasks: listOf(list.flatMap(tasksOf).map(task)),
        ce: list.map((e) => e.chapter_end).filter(isStr),
        memo: new Map(),
      };
      effectSets.set(effects, fx);
    }
    return fx;
  };
  /**
   * 套用效果之後的處境（待處理的事 fx.tasks 由呼叫的一方接在 pend 後面）。
   * fx.ce（chapter_end）只在對話裡算：遊戲只在對話播完時偵測章末，遭遇、道具的 chapter_end 偵測不到（validate 擋）。
   * 同一組效果套在同一個處境的結果記起來重複使用；最多人數（notePeak）第一次就記過，重複記不會改變結果。
   */
  const apply = (fx, s) => {
    if (!fx.ops.length && !s.dup) return s;
    const hit = fx.memo?.get(s);
    if (hit) return hit;
    const party = new Set(s.party.list);
    const flags = new Set(s.flags.list);
    for (const e of fx.ops) {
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
    }
    const res = mkSit(party, flags, s.ending);
    fx.memo?.set(s, res);
    return res;
  };

  const taskName = (t) => {
    switch (t?.kind) {
      case 'd': case 'D': return `對話 ${t.a}`;
      case 'e': return `遭遇 ${t.a}`;
      case 'i': return `道具 ${t.a}`;
      case 'g': return `goto 地圖 ${t.a}${t.b === null ? '' : ` 對話 ${t.b}`}`;
      case 'n': return `enter_dream 地圖 ${t.a}`;
      case 'r': return 'resolve_ending';
      case 'S': return t.parts.map(taskName).join('、');
      default: return '接續';
    }
  };
  /** 等待中的事（待處理 pend＋還沒處理完的各批 K）裡同一件事排太多次就停（接續形成循環，例如遭遇贏了之後的對話又接回同一個遭遇）。 */
  const checkRepeat = (src, pend, K) => {
    if (pend.len + K.len <= QUEUE_REPEAT_LIMIT) return;
    const count = new Map();
    for (const list of [pend.items, K.items]) {
      for (const t of list) {
        if (t === DRAIN) continue;
        const n = (count.get(t.cid) ?? 0) + 1;
        if (n > QUEUE_REPEAT_LIMIT) throw new Error(`隊伍上限檢查：${taskName(src)} 的接續形成循環（等待中的接續裡，${taskName(t)} 超過 ${QUEUE_REPEAT_LIMIT} 次；檢查節點的 next、goto、wake、battle、on_win 是否接回自己）`);
        count.set(t.cid, n);
      }
    }
  };

  /**
   * 把一段對話整理成「位置」：節點、選項各一個 { n（編號）, fx, next（下一個位置；null＝對話結束）, choices, branches }。
   * 指到不存在的節點也是一個位置（missing）：走到那裡對話就結束。
   */
  const compiled = new Map();
  const compile = (dlgId) => {
    let c = compiled.get(dlgId);
    if (c) return c;
    const d = dialogues.get(dlgId);
    const nodes = new Map();
    for (const n of arr(d?.nodes)) if (isObj(n) && isStr(n.id)) nodes.set(n.id, n); // 同 dialogue.js（new Map）：重複的 id 取最後一個（validate 本來就擋）
    const places = new Map();
    let count = 0;
    const newPlace = (fields) => { const p = { n: count, missing: false, fx: NO_FX, next: null, choices: null, branches: null, ...fields }; count += 1; return p; };
    const placeOf = (id) => {
      let p = places.get(id);
      if (!p) { p = newPlace({ missing: !nodes.has(id) }); places.set(id, p); }
      return p;
    };
    const to = (next) => (next === 'END' || !isStr(next) ? null : placeOf(next));
    const start = placeOf(d.start);
    for (const [id, node] of nodes) {
      const p = placeOf(id);
      p.fx = fxOf(node.effects);
      if (Array.isArray(node.choices) && node.choices.length) {
        p.choices = node.choices.filter(isObj).map((x) => ({ cond: x.if === undefined ? UNSURE : condOf(x.if), at: newPlace({ fx: fxOf(x.effects), next: to(x.next) }) }));
        continue;
      }
      p.next = to(node.next);
      p.branches = arr(node.branches).filter(isObj).map((b) => ({ cond: condOf(b.if), next: to(b.next) }));
    }
    c = { start, src: task(['d', dlgId]), memo: new Map() };
    compiled.set(dlgId, c);
    return c;
  };

  const bodySeen = new TupleSet(); // 走過的狀態、結果、run 走過的狀態（每次開始時清空，重複使用）
  const bodyOut = new TupleSet();
  const runSeen = new TupleSet();
  /**
   * 播一段對話（只有對話本身，不含之後的 runPending）：回傳所有可能的 { s（效果套用後的處境）, pend（這段對話留下的待處理）,
   *   ce（播過的 chapter_end 的值，排序、不重複；是不是章末由呼叫的一方依目前章節判斷，所以記起來的結果和章節無關） }。
   * 對話怎麼走只看隊伍、旗標、結局，和外面還有什麼待處理無關，所以同一個處境播同一段對話的結果記起來重複使用。
   * 節點 effects → branches（依序比對）／choices（條件不是「一定不成立」的都可以選）。
   */
  const body = (dlgId, s0) => {
    const { start, src, memo } = compile(dlgId);
    const hit = memo.get(s0);
    if (hit) return hit;
    const out = [];
    bodySeen.clear();
    bodyOut.clear();
    const stack = [{ at: start, s: s0, pend: NIL, ce: NO_CE }];
    const addCe = (a, b) => (b.length ? cePool([...new Set([...a.list, ...b])].sort()) : a);
    const push = (at, s, pend, ce) => { checkRepeat(src, pend, NIL); stack.push({ at, s, pend, ce }); };
    /** 往下一個位置走；null＝對話結束，記下結果 */
    const goNext = (at, s, pend, ce) => {
      if (at !== null) push(at, s, pend, ce);
      else if (bodyOut.add(s.id, pend.cid, ce.id, 0)) out.push({ s, pend, ce });
    };
    while (stack.length) {
      const st = stack.pop();
      const { at } = st;
      if (!bodySeen.add(at.n, st.s.id, st.pend.cid, st.ce.id)) continue;
      if (bodySeen.size > MAX_WORLDS * 10) throw new Error('隊伍上限檢查：狀態太多');
      if (at.missing) { goNext(null, st.s, st.pend, st.ce); continue; }
      const s = apply(at.fx, st.s);
      const pend = cat(st.pend, at.fx.tasks);
      const ce = addCe(st.ce, at.fx.ce);
      if (at.choices) {
        for (const c of at.choices) if (c.cond(s) !== false) push(c.at, s, pend, ce);
        continue;
      }
      let fallthrough = true;
      if (at.branches) {
        for (const b of at.branches) {
          const t = b.cond(s);
          if (t === false) continue;
          goNext(b.next, s, pend, ce);
          if (t === true) { fallthrough = false; break; }
        }
      }
      if (fallthrough) goNext(at.next, s, pend, ce);
    }
    memo.set(s0, out);
    return out;
  };

  /** 每一章 resolve_ending 要依序看的結局：{ cond, id, play（結局對話） }。 */
  const endingsCache = new Map();
  const endingRules = (ch) => {
    let r = endingsCache.get(ch);
    if (!r) {
      r = endingsFor(ch).map((e) => ({ cond: e.if === undefined ? () => true : condOf(e.if), id: isStr(e.id) ? e.id : null, play: isStr(e.dialogue) ? one(task(['D', e.dialogue])) : NIL }));
      endingsCache.set(ch, r);
    }
    return r;
  };

  /**
   * 從世界 w0 依序處理 K0（task 串列）。ch：目前章節（resolve_ending 用這一章的 endings）。回傳 { ends: 世界[], exits: 世界[] }。
   * 和遊戲（MapScene）的對應：
   * - runDialogue(d)＝['d', d]：播對話（效果的待處理接在 pend 後面），播完若章末 → exits（剩下的待處理清掉，之後都不執行）；
   *   否則 runPending＝['$']：pend 整批取出、接在 K 最前面，後面再一個 ['$']（這批處理完再取一次，直到取不到）。
   * - K 就是 runPending 巢狀呼叫的「各批剩下的項目」由內到外接起來（中間以 ['$'] 分隔），所以同一段對話的接續依序處理，
   *   接續裡又播的對話先處理完自己的（深度優先），才回到外層這一批剩下的。
   * - 遭遇：可逃跑的也可能什麼都沒有；贏了先套 on_win.effects（待處理接在 pend 後面），有 on_win.dialogue 才接著播
   *   （它播完的 runPending 會連同 on_win.effects 留下的一起取走）；沒有的話留在 pend，外層這一批剩下的先跑。
   *   pend 不空時另外走「重新挑戰」：pend 先清空再套 on_win（假設區 D）。
   * - goto：先播 on_enter（第一次進入才有：不知道是不是第一次，兩種都走）再播 goto.dialogue；enter_dream：on_enter（同樣兩種）。
   * - resolve_ending：依 ending.js 的挑法分岔（見 'r'）。
   * - K 處理完（流程結束）時 pend 可能還有東西（遭遇、道具留下的），存成集合 ['S', [...]] 留在世界裡等下一個入口（假設 C）；
   *   取出時 ['S', …] 分岔成「先處理其中一個，其餘的集合留在原處」。存檔一律把 pending 寫成 null，所以也加上清掉的那個世界（存檔再讀檔）。
   */
  const run = (K0, w0, ch) => {
    const { mask } = w0;
    const ends = new Map();
    const exits = new Map();
    runSeen.clear();
    const stack = [{ s: w0.s, pend: w0.pend, K: K0 }];
    const put = (map, s, pend) => { const x = mkWorld(s, mask, pend); map.set(x.key, x); };
    const push = (src, s, pend, K) => { checkRepeat(src, pend, K); stack.push({ s, pend, K }); };
    while (stack.length) {
      const { s, pend, K } = stack.pop();
      if (!runSeen.add(s.id, pend.cid, K.cid, 0)) continue;
      if (runSeen.size > MAX_WORLDS * 10) throw new Error('隊伍上限檢查：狀態太多');
      if (!K.len) {
        // 流程結束時留下的待處理（假設 C）：存成排序過、不重複的集合 ['S', [...]]，取出時再分岔「下一個處理哪一個」
        put(ends, s, leftover(pend));
        if (pend.len) put(ends, s, NIL);
        continue;
      }
      const t = K.items[0];
      const rest = restOf(K);
      switch (t.kind) {
        case '$': // runPending：取出待處理整批處理，處理完再取
          if (!pend.len) stack.push({ s, pend, K: rest });
          else push(pend.items[0], s, NIL, cat(pend, sealed(rest)));
          break;
        case 'd': case 'D': {
          const d = dialogues.get(t.a);
          if (!d || !isStr(d.start)) { stack.push({ s, pend, K: sealed(rest) }); break; }
          // 不經判定走進結局對話：遊戲的結局不會變，但模型不知道這時是哪一個（記成不確定），不會誤剪掉任何一條路
          const sIn = t.kind === 'd' && endingDlgSet.has(t.a) ? withEnding(s, null) : s;
          for (const o of body(t.a, sIn)) {
            // 章末：只有目前章節的 chapter_end 算（遊戲比對 chapter_done 的 before 快照；已經結束過的章節重複寫入不算）
            if (o.ce.has.has(ch)) put(exits, o.s, NIL);
            else push(t, o.s, cat(pend, o.pend), sealed(rest));
          }
          break;
        }
        case 'e': {
          const enc = encounters.get(t.a);
          if (!enc) { stack.push({ s, pend, K: rest }); break; }
          if (enc.can_flee === true) stack.push({ s, pend, K: rest }); // 逃跑：沒有劇情
          const next = isStr(enc.on_win?.dialogue) ? cat(one(task(['d', enc.on_win.dialogue])), rest) : rest;
          const fx = fxOf(enc.on_win?.effects);
          const won = apply(fx, s);
          push(t, won, cat(pend, fx.tasks), next);
          // 輸了「重新挑戰」：prepareRetry 把 pending 清成 null，打贏後外層各批照跑（假設 D）
          if (pend.len) push(t, won, fx.tasks, next);
          break;
        }
        case 'S': // 流程結束時留下的待處理（集合）：每一個都可能是下一個，其餘的留在原處
          t.parts.forEach((x, i) => {
            const others = t.parts.filter((_, j) => j !== i);
            push(x, s, pend, listOf([x, ...(others.length ? [setTask(others)] : []), ...rest.items]));
          });
          break;
        case 'i': {
          const fx = fxOf(itemById.get(t.a)?.field_effects);
          push(t, apply(fx, s), cat(pend, fx.tasks), rest);
          break;
        }
        case 'g': case 'n': { // 進入地圖：on_enter（第一次進入才有）、goto 的對話（去掉重複，同 doGoto 的 new Set）
          if (!t.seqs) {
            const oe = onEnterOf(t.a);
            const own = t.kind === 'g' && isStr(t.b) ? t.b : null;
            t.seqs = [...(oe === null ? [] : [[oe, own]]), [own]].map(seqOf);
          }
          for (const seq of t.seqs) push(t, s, pend, cat(seq, rest));
          break;
        }
        case 'r': { // resolve_ending：依序看這一章的 endings，確定成立→取它並停止；不確定→也可能（繼續看下一個）；確定不成立→跳過
          let decided = false;
          for (const e of endingRules(ch)) {
            const c = e.cond(s);
            if (c === false) continue;
            push(t, withEnding(s, e.id), pend, cat(e.play, rest));
            if (c === true) { decided = true; break; }
          }
          if (!decided) stack.push({ s, pend, K: rest }); // 沒有成立的結局：遊戲判定失敗，什麼都不做
          break;
        }
        default:
          stack.push({ s, pend, K: rest });
      }
    }
    return { ends: [...ends.values()], exits: [...exits.values()] };
  };

  // ---- 開場（進入地圖後依序播的對話；on_enter 只在第一次進入時播）----
  const seqOf = (xs) => listOf([...new Set(xs.filter(isStr))].map((x) => task(['d', x])));
  /** continue 的一個去處：先 on_enter 再 continue 的對話（ChapterEndScene.continueNext）。不知道是不是第一次進入，兩種都走。 */
  const contTasks = (c) => {
    const oe = onEnterOf(c.map);
    return oe === null ? [seqOf([c.dialogue])] : [seqOf([oe, c.dialogue]), seqOf([c.dialogue])];
  };
  /** 新遊戲、其他起點：先起點的對話再 on_enter（NameScene）。起點的存檔沒有記過進入這張地圖＝一定是第一次。 */
  const startTasks = (start, flags) => seqOf([start?.dialogue, isObj(flags) && flags[`enter:${start?.map}`] === true ? null : onEnterOf(start?.map)]);

  /**
   * 世界 w 接下來的開場（依 continue.alt 的 if 三值依序求值）：確定成立 → 用它、停止；確定不成立 → 跳過；
   * 不確定 → 兩種都可能（加入它，繼續看下一個）；沒有確定成立的就加上預設的 continue。回傳 task 串列的陣列（空串列＝沒有開場對話）。
   */
  const openingsFor = (s, w) => {
    const cont = s?.end_screen?.continue;
    if (!isObj(cont)) return [NIL]; // 沒有 continue：下一章沒有開場對話，世界照樣帶過去
    const out = [];
    for (const a of arr(cont.alt)) {
      if (!isObj(a)) continue;
      const t = condOf(a.if)(w.s);
      if (t === false) continue;
      out.push(...contTasks(a));
      if (t === true) return out;
    }
    out.push(...contTasks(cont));
    return out;
  };

  // ---- 章節 ----
  const order = Array.isArray(bundle.manifest?.chapters) ? bundle.manifest.chapters.filter((c) => stories.some((s) => s.id === c)) : [];
  for (const s of stories) if (!order.includes(s.id)) order.push(s.id);

  // 旗標的存活範圍：每一章開始時，只留下這一章或之後還可能「改變去向」的追蹤旗標（其餘的讀取不論真假都接到同一個節點，
  // 結果相同；留著只會讓同樣的隊伍分裂成很多個世界）。「這一章會執行」＝這一章的自由入口、每章都可能發生的單元、開場對話，
  // 連同它們的接續；加上這一章 continue.alt（決定下一章的開場）與 endings（resolve_ending 判定）的 if 讀的旗標。
  const readsOfUnit = new Map([...dialogues].map(([id, d]) => [`d:${id}`, decisiveReads(d)]));
  const freeOf = (ch) => [...units.keys()].filter((u) => u.startsWith('d:') && fileOf.get(u.slice(2)) === ch && isFree(u) && relevant(u));
  // 前面章節檔案裡、地圖引用到的對話（共用地圖上的 NPC 等）在之後的章節也可能重播：連同接續都不動隊伍（假設 A 只排除入隊、離隊、換隊的）、
  // 但會改寫世界（旗標、結局）的，照樣當成這一章的自由入口（不算假設 B 的必播）
  const hasPartyAny = (u) => [...closureOf(u)].some(hasParty);
  const replayOf = (i) => [...units.keys()].filter((u) => u.startsWith('d:') && mapRefs.has(u.slice(2)) && order.indexOf(fileOf.get(u.slice(2))) < i
    && order.indexOf(fileOf.get(u.slice(2))) >= 0 && relevant(u) && !hasPartyAny(u));
  const startUnits = (a) => startTasks(a, null).items.map((t) => `d:${t.a}`);
  const liveFrom = new Array(order.length + 1).fill(null);
  liveFrom[order.length] = new Set();
  // 世界的結局同樣只在這一章或之後還會被讀（ending 條件）時才留著；讀不到的記成不確定，同樣的隊伍不會因為結局不同而分裂
  const condReadsEnding = (c) => isObj(c) && Object.entries(c).some(([k, v]) => k === 'ending'
    || ((k === 'all' || k === 'any') && Array.isArray(v) && v.some(condReadsEnding)) || (k === 'not' && condReadsEnding(v)));
  const readsEnding = new Set([...dialogues].filter(([, d]) => arr(d.nodes).some((n) => isObj(n)
    && [...arr(n.branches), ...arr(n.choices)].some((c) => isObj(c) && condReadsEnding(c.if)))).map(([id]) => `d:${id}`));
  const endingLive = new Array(order.length + 1).fill(false);
  // 前面章節的對話重播（replayOf）只取會寫「這一章或之後還會讀」的旗標、會改寫結局、或接續會走到本章章末的：存活範圍和重播的對話互相影響，反覆算到不再變動
  let replay = order.map(() => []);
  const writesLive = (u, live, ch) => [...closureOf(u)].some((x) => (x.startsWith('d:') && endingDlgSet.has(x.slice(2)))
    || units.get(x)?.effects.some((e) => (isStr(e.set_flag) && live.has(e.set_flag)) || (isStr(e.clear_flag) && live.has(e.clear_flag)) || isObj(e.begin_part) || e.resolve_ending === true
      || (x.startsWith('d:') && e.chapter_end === ch))); // 接續會走到本章的章末（章末世界多一條路）：合法資料裡 validate 擋下往後跳，用不到；和假設 C、D 一樣是保險
  for (;;) {
  for (let i = order.length - 1; i >= 0; i -= 1) {
    const ch = order[i];
    const prev = i > 0 ? stories.find((s) => s.id === order[i - 1]) : null;
    const entry = [...freeOf(ch), ...replay[i], ...globalFree, ...(i === 0 ? startUnits(bundle.manifest?.start) : []), ...(prev ? allOpenings(prev) : []),
      ...altStarts.filter((a) => a.chapter === ch).flatMap(startUnits)];
    const live = new Set(liveFrom[i + 1]);
    for (const u of entry) for (const x of closureOf(u)) for (const f of readsOfUnit.get(x) ?? []) if (tracked.has(f)) live.add(f);
    // continue.alt 的 if（決定下一章的開場）、這一章 resolve_ending 判定用的 endings 的 if
    for (const c of [...arr(stories.find((s) => s.id === ch)?.end_screen?.continue?.alt), ...endingsFor(ch)]) { const r = new Set(); readFlags(c?.if, r); for (const f of r) if (tracked.has(f)) live.add(f); }
    liveFrom[i] = live;
    endingLive[i] = endingLive[i + 1] || entry.some((u) => [...closureOf(u)].some((x) => readsEnding.has(x)))
      || arr(stories.find((s) => s.id === ch)?.end_screen?.continue?.alt).some((a) => condReadsEnding(a?.if)) || endingsFor(ch).some((e) => condReadsEnding(e.if));
  }
    const next = order.map((_, i) => replayOf(i).filter((u) => writesLive(u, liveFrom[i], order[i])));
    if (JSON.stringify(next) === JSON.stringify(replay)) break;
    replay = next;
  }
  const liveFlags = (flags, i) => flags.filter((f) => f.startsWith('part_begun:') || liveFrom[i].has(f));

  // carry：上一章結束時的世界與這一章可能的開場（continue 與 alt 都可能，取聯集）
  let carry = [{ w: mkWorld(mkSit([], []), 0), openings: [startTasks(bundle.manifest?.start, null)] }];
  for (const [ci, ch] of order.entries()) {
    // 其他起點：從這一章開始的預設存檔（隊友、追蹤中的旗標）
    for (const a of altStarts.filter((x) => x.chapter === ch)) {
      const st = isObj(a.state) ? a.state : {};
      const flags = Object.entries(isObj(st.flags) ? st.flags : {}).filter(([f, v]) => v === true && tracked.has(f)).map(([f]) => f);
      const party = arr(st.party).filter((id) => isStr(id) && id !== HERO_ID);
      notePeak(party);
      carry.push({ w: mkWorld(mkSit(party, flags, isStr(st.ending) ? st.ending : null), 0), openings: [startTasks(a, st.flags)] });
    }
    const free = freeOf(ch);
    const required = free.filter(partyRelevant);
    const bit = new Map(required.map((u, i) => [u, 2 ** i]));
    const full = 2 ** required.length - 1;
    // 每個世界都要試的入口：單元 d:／e:／i: → task ['d'／'e'／'i', id]
    const entries = [...free, ...replay[ci], ...globalFree].map((u) => ({ K: one(task([u[0], u.slice(2)])), bit: bit.get(u) ?? 0 }));
    const all = new Map();
    const exits = new Map();
    const queue = [];
    const add = (w) => { if (!all.has(w.key)) { all.set(w.key, w); queue.push(w); } };
    const addExit = (w) => { if ((w.mask & full) === full) { const x = mkWorld(w.s, 0); exits.set(x.key, x); } };
    const starts = new Map();
    for (const { w, openings } of carry) {
      const start = mkWorld(mkSit(w.s.party.list, liveFlags(w.s.flags.list, ci), endingLive[ci] ? w.s.ending : null), 0, w.pend);
      const k = `${start.key}|${openings.map((o) => o.cid).join()}`;
      if (!starts.has(k)) starts.set(k, { start, openings });
    }
    for (const { start, openings } of starts.values()) {
      for (const o of openings) { const r = run(o, start, ch); r.ends.forEach(add); r.exits.forEach(addExit); }
    }
    for (let at = 0; at < queue.length; at += 1) {
      if (all.size > MAX_WORLDS) throw new Error('隊伍上限檢查：可能的隊伍狀態太多');
      const w = queue[at];
      for (const e of entries) {
        const r = run(e.K, { ...w, mask: w.mask | e.bit }, ch);
        r.ends.forEach(add);
        r.exits.forEach(addExit);
      }
      // 留下的待處理也可能被不影響世界的對話（上面略過的自由入口、出口的 on_enter…）播完時取走：直接處理
      if (w.pend.len) { const r = run(one(DRAIN), w, ch); r.ends.forEach(add); r.exits.forEach(addExit); }
    }
    const story = stories.find((s) => s.id === ch);
    carry = (exits.size ? [...exits.values()] : [...all.values()].map((w) => mkWorld(w.s, 0, w.pend))).map((w) => ({ w, openings: openingsFor(story, w) }));
  }
  return worst;
}
