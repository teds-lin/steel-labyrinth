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
  const DRAIN = Object.freeze(['$']);
  const isDrain = (t) => t[0] === '$';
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
  // pend：還沒處理的待處理（同 state.pending）。只有遭遇（沒有 on_win.dialogue）與道具會在流程結束時留下，等下一段對話播完才處理
  // 用 JSON 編碼：id 含逗號、直線也不會讓兩個不同的世界撞成同一個 key（例如隊伍 ['a,b'] 與 ['a','b']）
  const keyOf = (w) => JSON.stringify([w.party, w.flags, w.mask, w.ending, w.pend]);
  const mk = (party, flags, mask, ending = null, pend = []) => ({ party: [...party].sort(), flags: [...flags].sort(), mask, ending, pend });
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
      case 'ending': return w.ending === null ? null : w.ending === v; // 判定過結局（或起點帶著結局）才知道
      case 'all': { const r = arr(v).map((x) => ev(x, w)); return r.includes(false) ? false : r.every((x) => x === true) ? true : null; }
      case 'any': { const r = arr(v).map((x) => ev(x, w)); return r.includes(true) ? true : r.every((x) => x === false) ? false : null; }
      case 'not': { const r = ev(v, w); return r === null ? null : !r; }
      default: return null;
    }
  };

  /**
   * 套用效果：回傳 { w（待處理的事接在 w.pend 後面）, ce（這些效果裡 chapter_end 的值） }。
   * chapter_end 只在對話裡算（inDialogue）：遊戲只在對話播完時偵測章末，遭遇、道具的 chapter_end 偵測不到（validate 擋）。
   */
  const apply = (effects, w, inDialogue) => {
    const party = new Set(w.party);
    const flags = new Set(w.flags);
    const pend = [...w.pend];
    const ce = [];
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
      if (inDialogue && isStr(e.chapter_end)) ce.push(e.chapter_end);
      pend.push(...tasksOf(e));
    }
    return { w: mk(party, flags, w.mask, w.ending, pend), ce };
  };

  const taskName = (t) => {
    switch (t?.[0]) {
      case 'd': case 'D': return `對話 ${t[1]}`;
      case 'e': return `遭遇 ${t[1]}`;
      case 'i': return `道具 ${t[1]}`;
      case 'g': return `goto 地圖 ${t[1]}${t[2] === null ? '' : ` 對話 ${t[2]}`}`;
      case 'n': return `enter_dream 地圖 ${t[1]}`;
      case 'r': return 'resolve_ending';
      case 'S': return t[1].map(taskName).join('、');
      default: return '接續';
    }
  };
  /** 等待中的事（待處理 w.pend＋還沒處理完的各批 K）裡同一件事排太多次就停（接續形成循環，例如遭遇贏了之後的對話又接回同一個遭遇）。 */
  const checkRepeat = (src, w, K) => {
    if (w.pend.length + K.length <= QUEUE_REPEAT_LIMIT) return;
    const count = new Map();
    for (const list of [w.pend, K]) {
      for (const t of list) {
        if (isDrain(t)) continue;
        const k = JSON.stringify(t);
        const n = (count.get(k) ?? 0) + 1;
        if (n > QUEUE_REPEAT_LIMIT) throw new Error(`隊伍上限檢查：${taskName(src)} 的接續形成循環（等待中的接續裡，${taskName(t)} 超過 ${QUEUE_REPEAT_LIMIT} 次；檢查節點的 next、goto、wake、battle、on_win 是否接回自己）`);
        count.set(k, n);
      }
    }
  };
  /** 流程結束時留下的待處理 → 排序過、不重複的集合（攤平之前留下的集合；假設 C）；沒有就是空的。 */
  const leftover = (pend) => {
    if (!pend.length) return pend;
    const all = new Map();
    for (const t of pend) for (const x of t[0] === 'S' ? t[1] : [t]) all.set(JSON.stringify(x), x);
    return [['S', [...all.keys()].sort().map((k) => all.get(k))]];
  };
  /** 對話播完要做 runPending（K 前面加一個 ['$']）。連續兩個 ['$'] 和一個相同（前一個取到沒有才結束，後一個一定取不到），只留一個。 */
  const sealed = (K) => (K.length && isDrain(K[0]) ? K : [DRAIN, ...K]);

  /**
   * 播一段對話（只有對話本身，不含之後的 runPending）：回傳所有可能的 { w（效果套用後；pend 只有這段對話留下的待處理）,
   *   ce（播過的 chapter_end 的值，排序、不重複；是不是章末由呼叫的一方依目前章節判斷，所以記起來的結果和章節無關） }。
   * 對話怎麼走只看隊伍、旗標、結局，和外面還有什麼待處理無關，所以同一個世界播同一段對話的結果記起來重複使用（不含 mask、pend）。
   * 節點 effects → branches（依序比對）／choices（條件不是「一定不成立」的都可以選）。
   */
  const bodyMemo = new Map();
  const body = (dlgId, w0) => {
    const mk0 = JSON.stringify([dlgId, w0.party, w0.flags, w0.ending]);
    const hit = bodyMemo.get(mk0);
    if (hit) return hit;
    const out = new Map();
    const d = dialogues.get(dlgId);
    const nodes = new Map();
    for (const n of arr(d?.nodes)) if (isObj(n) && isStr(n.id)) nodes.set(n.id, n); // 同 dialogue.js（new Map）：重複的 id 取最後一個（validate 本來就擋）
    const src = ['d', dlgId];
    const seen = new Set();
    const stack = [{ node: d.start, ci: null, w: mk(w0.party, w0.flags, 0, w0.ending), ce: [] }];
    const done = (s) => { const k = JSON.stringify([keyOf(s.w), s.ce]); if (!out.has(k)) out.set(k, { w: s.w, ce: s.ce }); };
    const addCe = (a, b) => (b.length ? [...new Set([...a, ...b])].sort() : a);
    const push = (s) => { checkRepeat(src, s.w, []); stack.push(s); };
    while (stack.length) {
      const st = stack.pop();
      // 狀態的 key：一次 JSON 編碼（位置用欄位記，不拼成字串再解析：id 含冒號、任何符號都不會混淆）
      const sk = JSON.stringify([st.node, st.ci, st.w.party, st.w.flags, st.w.ending, st.w.pend, st.ce]);
      if (seen.has(sk)) continue;
      seen.add(sk);
      if (seen.size > MAX_WORLDS * 10) throw new Error('隊伍上限檢查：狀態太多');
      const node = nodes.get(st.node);
      if (!node) { done(st); continue; }
      const goNext = (next, s) => {
        if (next === 'END' || !isStr(next)) done(s);
        else push({ ...s, node: next, ci: null });
      };
      if (st.ci !== null) {
        const c = arr(node.choices)[st.ci];
        const r = apply(c?.effects, st.w, true);
        goNext(c?.next, { ...st, w: r.w, ce: addCe(st.ce, r.ce) });
        continue;
      }
      const r = apply(node.effects, st.w, true);
      const s = { ...st, w: r.w, ce: addCe(st.ce, r.ce) };
      if (Array.isArray(node.choices) && node.choices.length) {
        node.choices.forEach((c, i) => {
          if (isObj(c) && (c.if === undefined || ev(c.if, s.w) !== false)) push({ ...s, ci: i });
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
    const res = [...out.values()];
    bodyMemo.set(mk0, res);
    return res;
  };

  /**
   * 從世界 w 依序處理 K0（task 串列）。ch：目前章節（resolve_ending 用這一章的 endings）。回傳 { ends: 世界[], exits: 世界[] }。
   * 和遊戲（MapScene）的對應：
   * - runDialogue(d)＝['d', d]：播對話（效果的待處理接在 w.pend 後面），播完若章末 → exits（剩下的待處理清掉，之後都不執行）；
   *   否則 runPending＝['$']：w.pend 整批取出、接在 K 最前面，後面再一個 ['$']（這批處理完再取一次，直到取不到）。
   * - K 就是 runPending 巢狀呼叫的「各批剩下的項目」由內到外接起來（中間以 ['$'] 分隔），所以同一段對話的接續依序處理，
   *   接續裡又播的對話先處理完自己的（深度優先），才回到外層這一批剩下的。
   * - 遭遇：可逃跑的也可能什麼都沒有；贏了先套 on_win.effects（待處理接在 w.pend 後面），有 on_win.dialogue 才接著播
   *   （它播完的 runPending 會連同 on_win.effects 留下的一起取走）；沒有的話留在 w.pend，外層這一批剩下的先跑。
   *   w.pend 不空時另外走「重新挑戰」：w.pend 先清空再套 on_win（假設區 D）。
   * - goto：先播 on_enter（第一次進入才有：不知道是不是第一次，兩種都走）再播 goto.dialogue；enter_dream：on_enter（同樣兩種）。
   * - resolve_ending：依 ending.js 的挑法分岔（見 'r'）。
   * - K 處理完（流程結束）時 w.pend 可能還有東西（遭遇、道具留下的），存成集合 ['S', [...]] 留在世界裡等下一個入口（假設 C）；
   *   取出時 ['S', …] 分岔成「先處理其中一個，其餘的集合留在原處」。存檔一律把 pending 寫成 null，所以也加上清掉的那個世界（存檔再讀檔）。
   */
  const run = (K0, w0, ch) => {
    const ends = new Map();
    const exits = new Map();
    const seen = new Set();
    const stack = [{ w: w0, K: K0 }];
    const push = (st, src) => { checkRepeat(src, st.w, st.K); stack.push(st); };
    while (stack.length) {
      const st = stack.pop();
      const { w, K } = st;
      const sk = JSON.stringify([w.party, w.flags, w.mask, w.ending, w.pend, K]);
      if (seen.has(sk)) continue;
      seen.add(sk);
      if (seen.size > MAX_WORLDS * 10) throw new Error('隊伍上限檢查：狀態太多');
      if (!K.length) {
        // 流程結束時留下的待處理（假設 C）：存成排序過、不重複的集合 ['S', [...]]，取出時再分岔「下一個處理哪一個」
        const x = mk(w.party, w.flags, w.mask, w.ending, leftover(w.pend));
        ends.set(keyOf(x), x);
        if (w.pend.length) { const y = mk(w.party, w.flags, w.mask, w.ending); ends.set(keyOf(y), y); }
        continue;
      }
      const t = K[0];
      const rest = K.slice(1);
      switch (t[0]) {
        case '$': // runPending：取出待處理整批處理，處理完再取
          if (!w.pend.length) stack.push({ w, K: rest });
          else push({ w: mk(w.party, w.flags, w.mask, w.ending), K: [...w.pend, ...sealed(rest)] }, w.pend[0]);
          break;
        case 'd': case 'D': {
          const d = dialogues.get(t[1]);
          if (!d || !isStr(d.start)) { stack.push({ w, K: sealed(rest) }); break; }
          // 不經判定走進結局對話：遊戲的結局不會變，但模型不知道這時是哪一個（記成不確定），不會誤剪掉任何一條路
          const wIn = t[0] === 'd' && endingDlgSet.has(t[1]) ? mk(w.party, w.flags, w.mask, null, w.pend) : w;
          for (const o of body(d.id, wIn)) {
            // 章末：只有目前章節的 chapter_end 算（遊戲比對 chapter_done 的 before 快照；已經結束過的章節重複寫入不算）
            if (o.ce.includes(ch)) { const x = mk(o.w.party, o.w.flags, w.mask, o.w.ending); exits.set(keyOf(x), x); continue; }
            push({ w: mk(o.w.party, o.w.flags, w.mask, o.w.ending, [...w.pend, ...o.w.pend]), K: sealed(rest) }, t);
          }
          break;
        }
        case 'e': {
          const enc = encounters.get(t[1]);
          if (!enc) { stack.push({ w, K: rest }); break; }
          if (enc.can_flee === true) stack.push({ w, K: rest }); // 逃跑：沒有劇情
          const next = isStr(enc.on_win?.dialogue) ? [['d', enc.on_win.dialogue], ...rest] : rest;
          const r = apply(enc.on_win?.effects, w, false);
          push({ w: r.w, K: next }, t);
          // 輸了「重新挑戰」：prepareRetry 把 pending 清成 null，打贏後外層各批照跑（假設 D）
          if (w.pend.length) push({ w: apply(enc.on_win?.effects, mk(w.party, w.flags, w.mask, w.ending), false).w, K: next }, t);
          break;
        }
        case 'S': // 流程結束時留下的待處理（集合）：每一個都可能是下一個，其餘的留在原處
          t[1].forEach((x, i) => {
            const others = t[1].filter((_, j) => j !== i);
            push({ w, K: [x, ...(others.length ? [['S', others]] : []), ...rest] }, x);
          });
          break;
        case 'i': {
          const r = apply(itemById.get(t[1])?.field_effects, w, false);
          push({ w: r.w, K: rest }, t);
          break;
        }
        case 'g': case 'n': { // 進入地圖：on_enter（第一次進入才有）、goto 的對話（去掉重複，同 doGoto 的 new Set）
          const oe = onEnterOf(t[1]);
          const own = t[0] === 'g' && isStr(t[2]) ? t[2] : null;
          const seqs = [[...new Set([oe, own].filter(isStr))], own === null ? [] : [own]];
          for (const seq of oe === null ? seqs.slice(1) : seqs) push({ w, K: [...seq.map((x) => ['d', x]), ...rest] }, t);
          break;
        }
        case 'r': { // resolve_ending：依序看這一章的 endings，確定成立→取它並停止；不確定→也可能（繼續看下一個）；確定不成立→跳過
          let decided = false;
          for (const e of endingsFor(ch)) {
            const c = e.if === undefined ? true : ev(e.if, w);
            if (c === false) continue;
            push({ w: mk(w.party, w.flags, w.mask, isStr(e.id) ? e.id : null, w.pend), K: isStr(e.dialogue) ? [['D', e.dialogue], ...rest] : rest }, t);
            if (c === true) { decided = true; break; }
          }
          if (!decided) stack.push({ w, K: rest }); // 沒有成立的結局：遊戲判定失敗，什麼都不做
          break;
        }
        default:
          stack.push({ w, K: rest });
      }
    }
    return { ends: [...ends.values()], exits: [...exits.values()] };
  };

  // ---- 開場（進入地圖後依序播的對話；on_enter 只在第一次進入時播）----
  const seqOf = (xs) => [...new Set(xs.filter(isStr))].map((x) => ['d', x]);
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
    if (!isObj(cont)) return [[]]; // 沒有 continue：下一章沒有開場對話，世界照樣帶過去
    const out = [];
    for (const a of arr(cont.alt)) {
      if (!isObj(a)) continue;
      const t = ev(a.if, w);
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
  const startUnits = (a) => startTasks(a, null).map((t) => `d:${t[1]}`);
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
  let carry = [{ w: mk([], [], 0), openings: [startTasks(bundle.manifest?.start, null)] }];
  for (const [ci, ch] of order.entries()) {
    // 其他起點：從這一章開始的預設存檔（隊友、追蹤中的旗標）
    for (const a of altStarts.filter((x) => x.chapter === ch)) {
      const st = isObj(a.state) ? a.state : {};
      const flags = Object.entries(isObj(st.flags) ? st.flags : {}).filter(([f, v]) => v === true && tracked.has(f)).map(([f]) => f);
      const party = arr(st.party).filter((id) => isStr(id) && id !== HERO_ID);
      notePeak(party);
      carry.push({ w: mk(party, flags, 0, isStr(st.ending) ? st.ending : null), openings: [startTasks(a, st.flags)] });
    }
    const free = freeOf(ch);
    const replayHere = replay[ci];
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
      const start = mk(w.party, liveFlags(w.flags, ci), 0, endingLive[ci] ? w.ending : null, w.pend);
      const k = `${keyOf(start)}|${JSON.stringify(openings)}`; // 兩段都是 JSON（自帶邊界），id 含「|」也不會混淆
      if (!starts.has(k)) starts.set(k, { start, openings });
    }
    for (const { start, openings } of starts.values()) {
      for (const o of openings) { const r = run(o, start, ch); r.ends.forEach(add); r.exits.forEach(addExit); }
    }
    const entryTask = (u) => [[u[0], u.slice(2)]]; // 單元 d:／e:／i: → task ['d'／'e'／'i', id]
    while (queue.length) {
      if (all.size > MAX_WORLDS) throw new Error('隊伍上限檢查：可能的隊伍狀態太多');
      const w = queue.shift();
      for (const u of [...free, ...replayHere, ...globalFree]) {
        const r = run(entryTask(u), { ...w, mask: w.mask | (bit.get(u) ?? 0) }, ch);
        r.ends.forEach(add);
        r.exits.forEach(addExit);
      }
      // 留下的待處理也可能被不影響世界的對話（上面略過的自由入口、出口的 on_enter…）播完時取走：直接處理
      if (w.pend.length) { const r = run([DRAIN], w, ch); r.ends.forEach(add); r.exits.forEach(addExit); }
    }
    const story = stories.find((s) => s.id === ch);
    carry = (exits.size ? [...exits.values()] : [...all.values()].map((w) => mk(w.party, w.flags, 0, w.ending, w.pend))).map((w) => ({ w, openings: openingsFor(story, w) }));
  }
  return worst;
}
