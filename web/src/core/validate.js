// 內容資料檢查（DATA-FORMAT 的所有硬規則）。純函式、不丟例外、不修改輸入；
// 瀏覽器（開發模式自檢）與 tools/check-data.mjs 共用。
// bundle = { manifest, tiles, items, lineages:[], maps:[], story:[], characters?:[], skills?:[], enemies?:[], encounters?:[] }
// （四個戰鬥檔案可以省略，視為空陣列：序章資料沒有它們。）
import { checkCondition, DATA_CONDITIONS } from './conditions.js';
import { checkEffect, partBegunFlag } from './effects.js';
import { DIRS } from './grid.js';
import { ECHO_TAG, TRACE_LINEAGE } from './echo.js';
import { FIRST_RANK, entryFieldTag, LINEAGE_FLAG_RE } from './lineage.js';
import { STAT_KEYS, HERO_ID, MAX_PARTY, rankStatsFor } from './stats.js';
import { checkBattleEffect } from './battle/effects.js';
import { checkBattleCondition } from './battle/ai.js';
import { BATTLE_STATUSES, UNTIL_ACTION } from './battle/statcalc.js';
import { newGameAt } from './chapter.js';
import { sanitizeLoadedState, serialize, deserialize } from './save.js';
import { partyOverflow } from './party-flow.js';
import { guestFor } from './dream.js';
import { MAX_REVISIT_GUESTS } from './revisit.js';

const END = 'END';
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v !== '';
const arr = (v) => (Array.isArray(v) ? v : []);
const q = (v) => (typeof v === 'string' ? v : JSON.stringify(v));
const has = (obj, k) => isObj(obj) && Object.hasOwn(obj, k); // 不用 in：避免原型鍵（toString…）混過
const isBool = (v) => typeof v === 'boolean';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const SKILL_TARGETS = ['enemy', 'enemy_all', 'ally', 'ally_other', 'ally_all', 'self']; // M9：ally_other＝我方單體、不含自己
const ON_LOSE = ['retry', 'continue'];
/** 規格補充 2 第 10 條：遭遇的初始敵人上限、含召喚時同時在場的上限。 */
const MAX_ENCOUNTER_ENEMIES = 3;
const MAX_ENEMIES_ON_FIELD = 4;
/** 規格補充 2 第 5 條：階段對話只能用的效果。 */
const PHASE_DIALOGUE_EFFECTS = ['set_flag', 'clear_flag'];
/** 物件裡不在 allowed 清單的鍵（_ 開頭的私有註記發布前會剝除，這裡放行）。 */
const extraKeys = (obj, allowed) => Object.keys(obj).filter((k) => !allowed.includes(k) && !k.startsWith('_'));

/**
 * 回傳錯誤字串陣列；空陣列代表資料合法。
 * partyFlow：要不要跑隊伍上限檢查（partyOverflow）。預設 true，tools/check-data.mjs（CI 的 npm run check）與既有的資料測試都不傳、照跑完整檢查。
 * 只有正式版玩家端開機（web/src/data-loader.js，ASSET_VERSION 不是 'dev'）傳 false，理由：
 * - 發布的資料在 CI 已經用同一份完整檢查驗過，玩家端重跑只是重複；
 * - 玩家端唯一獨有的風險是部署後新舊檔案混用（快取）：引用壞掉的混用由其他結構檢查擋下；引用都對得上、只有隊伍超員的混用
 *   不會在開機擋下，要到執行期 join_party 丟錯（對話顯示略過或中止的提示，存檔不受影響，重新整理即可）——機率低、影響小，接受這個風險；
 * - partyOverflow 約佔玩家端驗證 3/4 的時間（要依劇情順序列舉可能的隊伍狀態）。接續循環的偵測也在 partyOverflow 裡，一併只在 CI／開發時跑。
 * 隊伍上限檢查只會往錯誤清單加東西、沒有其他副作用，略過它不影響其餘檢查的結果。
 */
export function validateBundle(bundle, { partyFlow = true } = {}) {
  const errors = [];
  try {
    run(bundle, errors, null, { partyFlow });
  } catch (e) {
    errors.push(`檢查器內部錯誤（資料形狀可能嚴重錯誤）：${e?.message ?? e}`);
  }
  return errors;
}

/**
 * 免費可達性的分析結果（給工具用，例如私有 repo 的章節檢查）：
 * { items1, maps1, items2, maps2, tags2, flagsBefore, segments:[跨部交接之後的段落], alts:[其他起點（含各自的 segments）] }。
 * 會跑完整的檢查；資料嚴重錯誤時回 null。
 */
export function reachability(bundle) {
  const box = {};
  try { run(bundle, [], box); } catch { return null; }
  return box.ctx?.free ?? null;
}

/** 檢查清單 id 唯一；回傳 id → 項目 的 Map（重複者保留第一個）。 */
function indexById(list, where, label, errors) {
  const map = new Map();
  if (!Array.isArray(list)) {
    errors.push(`${where}：必須是陣列`);
    return map;
  }
  list.forEach((item, i) => {
    if (!isObj(item) || !isStr(item.id)) {
      errors.push(`${where}：第 ${i} 個${label}缺少 id`);
      return;
    }
    if (map.has(item.id)) errors.push(`${where}：${label} id「${item.id}」重複`);
    else map.set(item.id, item);
  });
  return map;
}

/** M7 對話頭像的形狀錯誤清單（瀏覽器端載入時用：有錯就不用頭像，但不擋遊戲）。 */
export function portraitErrors(list) {
  const errors = [];
  checkPortraits(list, errors);
  return errors;
}

/** M7 對話頭像：[{ id, speakers: [原始講者字串] }]；圖檔尺寸由 build-data 檢查。 */
function checkPortraits(list, errors) {
  if (list === undefined) return;
  const ids = indexById(list, 'portraits.json', '頭像', errors);
  const owner = new Map();
  for (const p of ids.values()) {
    if (!/^[a-z0-9_]+$/.test(p.id)) errors.push(`portraits.json：頭像 id「${p.id}」只能用小寫英數與底線（也是檔名）`);
    if (!Array.isArray(p.speakers) || p.speakers.length === 0 || p.speakers.some((x) => !isStr(x) || !x)) {
      errors.push(`portraits.json：頭像「${p.id}」的 speakers 必須是非空字串陣列`);
      continue;
    }
    for (const sp of p.speakers) {
      if (owner.has(sp)) errors.push(`portraits.json：說話者「${sp}」同時對到頭像「${owner.get(sp)}」和「${p.id}」`);
      else owner.set(sp, p.id);
    }
  }
}

function run(bundle, errors, box = null, { partyFlow = true } = {}) {
  if (!isObj(bundle)) {
    errors.push('bundle：必須是物件');
    return;
  }
  const tiles = indexById(bundle.tiles, 'tiles.json', '地形', errors);
  const items = indexById(bundle.items, 'items.json', '道具', errors);
  const lineages = indexById(bundle.lineages ?? [], 'lineages', '譜系', errors);
  const maps = indexById(bundle.maps, 'maps', '地圖', errors);

  // 對話：跨所有 story 檔 id 唯一
  const dialogues = new Map(); // id → { dlg, file }
  const storyIds = indexById(bundle.story, 'story', '章節', errors);
  arr(bundle.story).forEach((story, si) => {
    const file = `story/${isObj(story) && isStr(story.id) ? story.id : `[${si}]`}.json`;
    if (!isObj(story)) return;
    if (!Array.isArray(story.dialogues)) {
      errors.push(`${file}：dialogues 必須是陣列`);
      return;
    }
    story.dialogues.forEach((dlg, di) => {
      if (!isObj(dlg) || !isStr(dlg.id)) {
        errors.push(`${file}：第 ${di} 段對話缺少 id`);
        return;
      }
      if (dialogues.has(dlg.id)) errors.push(`${file}：對話 id「${dlg.id}」重複（先前出現在 ${dialogues.get(dlg.id).file}）`);
      else dialogues.set(dlg.id, { dlg, file, story: isStr(story.id) ? story.id : null });
    });
  });

  const characters = indexById(bundle.characters ?? [], 'characters.json', '角色', errors);
  const skills = indexById(bundle.skills ?? [], 'skills.json', '技能', errors);
  const enemies = indexById(bundle.enemies ?? [], 'enemies.json', '敵人', errors);
  const encounters = indexById(bundle.encounters ?? [], 'encounters.json', '遭遇', errors);

  const guests = new Map(); // 夢客 id → { guest, file }
  arr(bundle.story).forEach((story) => { if (isObj(story) && isStr(story.id)) checkGuests(story, guests, errors); });

  const ctx = { errors, tiles, items, maps, dialogues, lineages, storyIds, characters, skills, enemies, encounters, guests, storyById: new Map(), free: null, endingIds: new Map(), nodeMaps: new Map() };
  // M8 交織：哪些譜系用 set_lineage 取得、哪些只靠交織到達（交織進來的最高階位）；所有譜系的共鳴事件
  ctx.lineageEntry = scanLineageEntries(bundle);
  ctx.bundle = bundle;
  ctx.allEndings = new Set(arr(bundle.story).flatMap((s) => (isObj(s) ? arr(s.endings) : [])).map((e) => e?.id).filter(isStr));
  ctx.resonanceEvents = [...lineages.values()].some((l) => Array.isArray(l.resonance_events))
    ? new Set([...lineages.values()].flatMap((l) => arr(l.resonance_events))) : null;
  checkWeaveCounts(lineages, errors);
  checkHeroEntryTags(ctx);
  checkReservedFlags(bundle, errors);
  ctx.free = analyzeFree(bundle, ctx);
  if (box) box.ctx = ctx;

  checkManifest(bundle.manifest, ctx, storyIds, lineages);
  checkPortraits(bundle.portraits, errors);
  for (const tile of tiles.values()) {
    if (!isBool(tile.solid)) errors.push(`tiles.json：地形「${tile.id}」的 solid 必須是 true/false`);
    if (tile.glow !== undefined && !isBool(tile.glow)) errors.push(`tiles.json：地形「${tile.id}」的 glow 必須是 true/false`);
  }
  for (const item of items.values()) checkItem(item, ctx);
  for (const lin of lineages.values()) checkLineage(lin, errors, ctx);
  checkPotionMaterialsFree(ctx);
  checkTrades(ctx);
  checkPartHandover(bundle, ctx);
  checkCharacters(characters, ctx);
  for (const sk of skills.values()) checkSkill(sk, ctx);
  for (const en of enemies.values()) checkEnemy(en, ctx);
  for (const enc of encounters.values()) checkEncounter(enc, ctx);
  arr(bundle.story).forEach((story) => { if (isObj(story) && isStr(story.id)) checkStoryMeta(story, errors, ctx); });
  checkPartySkills(ctx);
  checkForwardChapterEnd(bundle, ctx);
  if (partyFlow) checkPartyLimit(bundle, ctx); // 正式版玩家端略過，理由見 validateBundle
  for (const map of maps.values()) checkMap(map, ctx);
  for (const { dlg, file, story } of dialogues.values()) checkDialogue(dlg, file, ctx, story);
  checkDreamPlacement(ctx);
}

// ---------- 鐘塔之夢（M4） ----------

const GUEST_ID_RE = /^[a-z0-9_]{1,32}$/;
const SCRIPTED_KINDS = ['greeting', 'fallback', 'quota', 'filtered', 'not_open'];

/** story 檔的 guests：[{ id, name, sprite?, scripted:{ 五組非空字串陣列 } }]，id 跨章節唯一。 */
function checkGuests(story, guests, errors) {
  if (story.guests === undefined) return;
  const W = `story/${story.id}.json`;
  if (!Array.isArray(story.guests)) {
    errors.push(`${W}：guests 必須是陣列`);
    return;
  }
  story.guests.forEach((g, i) => {
    if (!isObj(g) || typeof g.id !== 'string') { errors.push(`${W}：guests[${i}] 缺少 id`); return; }
    const where = `${W} 夢客「${g.id}」`;
    if (!GUEST_ID_RE.test(g.id)) errors.push(`${where}：夢客 id「${g.id}」格式不合法（必須是 [a-z0-9_]{1,32}）`);
    // 補充（依故事聖經）3：同一位夢客可以在不同章節重新定義（以目前章節為準、往前找）；同一章裡不可重複
    const prev = guests.get(g.id);
    if (prev?.defs.some((d) => d.file === W)) errors.push(`${where}：夢客 id「${g.id}」重複（同一章裡只能定義一次）`);
    else if (prev) prev.defs.push({ guest: g, file: W });
    else guests.set(g.id, { guest: g, file: W, defs: [{ guest: g, file: W }] });
    if (!isStr(g.name)) errors.push(`${where}：name 必須是非空字串`);
    if (g.sprite !== undefined && !isStr(g.sprite)) errors.push(`${where}：sprite 必須是非空字串`);
    if (!isObj(g.scripted)) { errors.push(`${where}：scripted 必須是物件`); return; }
    for (const k of SCRIPTED_KINDS) {
      const list = has(g.scripted, k) ? g.scripted[k] : undefined;
      if (!Array.isArray(list) || list.length === 0 || !list.every(isStr)) errors.push(`${where}：scripted.${k} 必須是非空的字串陣列（每句非空）`);
    }
  });
}

/** 地圖直接引用的對話（on_enter、物件 look／echo／lock 的對話、出口 blocked、觸發點）。 */
function mapDialogueRefs(map) {
  const out = new Set();
  const add = (id) => { if (isStr(id)) out.add(id); };
  add(map.on_enter);
  for (const o of arr(map.objects)) {
    if (!isObj(o)) continue;
    add(o.look); add(o.echo);
    if (isObj(o.lock)) {
      add(o.lock.on_item); add(o.lock.locked);
      if (isObj(o.lock.on_tag)) Object.values(o.lock.on_tag).forEach(add);
    }
  }
  for (const ex of arr(map.exits)) if (isObj(ex)) add(ex.blocked);
  for (const t of arr(map.triggers)) if (isObj(t)) add(t.dialogue);
  return out;
}

/** 對話裡（節點與選項）有沒有某個效果鍵。 */
function dialogueUses(dlg, key) {
  for (const n of arr(dlg?.nodes)) {
    if (!isObj(n)) continue;
    const lists = [n.effects, ...arr(n.choices).map((c) => (isObj(c) ? c.effects : null))];
    for (const l of lists) for (const e of arr(l)) if (has(e, key)) return true;
  }
  return false;
}

/** enter_dream 只能從現實地圖、wake 只能在夢境地圖（以地圖直接引用的對話判斷）。 */
function checkDreamPlacement(ctx) {
  for (const map of ctx.maps.values()) {
    const dream = map.dream === true;
    for (const id of mapDialogueRefs(map)) {
      const dlg = ctx.dialogues.get(id)?.dlg;
      if (!dlg) continue;
      if (dream && dialogueUses(dlg, 'enter_dream')) ctx.errors.push(`maps/${map.id}.json：對話「${id}」有 enter_dream，但 enter_dream 只能在現實地圖使用（這裡是夢境地圖）`);
      if (!dream && dialogueUses(dlg, 'wake')) ctx.errors.push(`maps/${map.id}.json：對話「${id}」有 wake，但 wake 只能在夢境地圖使用`);
    }
  }
}

const DREAM_TEXT_KEYS = ['prompt', 'yes', 'no'];
const DREAM_TEXT_LABEL = { prompt: '提示文字', yes: '「入夢」選項', no: '「留在現實」選項' };

/** 地圖物件的 dream（入夢選項）與 guest（夢客）。 */
function checkDreamObject(obj, map, where, ctx) {
  const { errors } = ctx;
  const inDream = map.dream === true;
  if (obj.dream !== undefined) {
    if (!isObj(obj.dream)) {
      errors.push(`${where}：dream 必須是物件（{ "if": 條件 }）`);
    } else {
      if (extraKeys(obj.dream, ['if', 'map', 'spawn', ...DREAM_TEXT_KEYS]).length) errors.push(`${where}：dream 只能有 if、map、spawn、prompt、yes、no`);
      if (obj.dream.if !== undefined) checkCond(obj.dream.if, `${where} dream`, ctx, { noData: true });
      // 補充 5：入夢選項的文字（選填；沒寫用預設）
      for (const k of DREAM_TEXT_KEYS) {
        const v = obj.dream[k];
        if (v !== undefined && !(typeof v === 'string' && v.trim() !== '')) errors.push(`${where}：dream.${k} 必須是非空字串（入夢選項的${DREAM_TEXT_LABEL[k]}；不寫就用預設文字）`);
      }
      if (inDream) errors.push(`${where}：dream 只能放在現實地圖（這裡已經是夢境地圖）`);
      // DATA-FORMAT 補充 1：必須寫明目的地
      if (!isStr(obj.dream.map) || !isStr(obj.dream.spawn)) errors.push(`${where}：dream 必須寫明 map 與 spawn（{ "if": 條件, "map": 夢境地圖, "spawn": … }）`);
      else checkDreamDest({ map: obj.dream.map, spawn: obj.dream.spawn }, `${where}：dream.map`, ctx);
    }
  }
  if (obj.guest !== undefined) {
    if (!isStr(obj.guest)) errors.push(`${where}：guest 必須是非空字串`);
    else if (!ctx.guests.has(obj.guest)) errors.push(`${where}：guest 引用不存在的夢客「${obj.guest}」（story 檔的 guests 沒有它的預寫台詞）`);
    if (!inDream) errors.push(`${where}：guest 只能放在夢境地圖`);
  }
}

/** 入夢目的地：地圖存在、是夢境地圖、有該 spawn。 */
function checkDreamDest(dest, where, ctx) {
  const map = isStr(dest.map) ? ctx.maps.get(dest.map) : undefined;
  if (!map) { ctx.errors.push(`${where} 引用不存在的地圖「${q(dest.map)}」`); return; }
  if (map.dream !== true) ctx.errors.push(`${where}「${map.id}」不是夢境地圖（需要 dream: true）`);
  if (!arr(map.spawns).some((sp) => isObj(sp) && sp.id === dest.spawn)) ctx.errors.push(`${where}：地圖「${map.id}」沒有 spawn「${q(dest.spawn)}」`);
}

// ---------- 譜系、章節 ----------

function checkLineage(lin, errors, ctx) {
  const W = `lineages/${lin.id}.json`;
  if (!Array.isArray(lin.ranks)) {
    errors.push(`${W}：譜系「${lin.id}」的 ranks 必須是陣列`);
    return;
  }
  if (lin.show_resonance !== undefined && !isBool(lin.show_resonance)) errors.push(`${W}：譜系「${lin.id}」的 show_resonance 必須是 true/false`);
  // M8 交織：源流、可以交織的階位、共鳴事件（共鳴只算目前譜系的這些事件；沒寫就全部計入）
  if (lin.source !== undefined && !isStr(lin.source)) errors.push(`${W}：譜系「${lin.id}」的 source 必須是非空字串`);
  if (lin.weave_at !== undefined) {
    if (!Array.isArray(lin.weave_at) || !lin.weave_at.every((r) => Number.isInteger(r) && r >= 1 && r <= 9)) {
      errors.push(`${W}：譜系「${lin.id}」的 weave_at 必須是 1～9 的整數陣列`);
    } else {
      for (const r of lin.weave_at) {
        if (!lin.ranks.some((x) => isObj(x) && x.rank === r + 1)) errors.push(`${W}：譜系「${lin.id}」的 weave_at ${r}：沒有 rank ${r + 1}（要從上一階交織出去）`);
      }
      if (lin.weave_at.length && !isStr(lin.source)) errors.push(`${W}：譜系「${lin.id}」有 weave_at，必須寫明 source（交織只能在同一源流）`);
    }
  }
  if (lin.resonance_events !== undefined) {
    const ev = lin.resonance_events;
    if (!Array.isArray(ev) || ev.length === 0 || !ev.every(isStr) || new Set(ev).size !== ev.length) {
      errors.push(`${W}：譜系「${lin.id}」的 resonance_events 必須是不重複的非空字串陣列`);
    }
  }
  const seen = new Set();
  lin.ranks.forEach((r, i) => {
    if (!isObj(r) || !Number.isInteger(r.rank)) {
      errors.push(`${W}：譜系「${lin.id}」ranks[${i}] 的 rank 必須是整數`);
      return;
    }
    if (seen.has(r.rank)) errors.push(`${W}：譜系「${lin.id}」的 rank ${r.rank} 重複`);
    seen.add(r.rank);
    const where = `${W}：譜系「${lin.id}」rank ${r.rank}`;
    if (r.skills !== undefined) {
      if (!Array.isArray(r.skills)) errors.push(`${where} 的 skills 必須是陣列`);
      else for (const sk of r.skills) if (!isStr(sk) || !ctx.skills.has(sk)) errors.push(`${where} 的 skills 引用不存在的技能「${q(sk)}」`);
    }
    if (r.stats !== undefined) checkStatBlock(r.stats, `${where} 的 stats`, errors, { partial: true });
    if (r.hero_stats !== undefined) checkStatBlock(r.hero_stats, `${where} 的 hero_stats`, errors, { partial: true }); // 主角專用的成長（隊友讀 stats）
    if (r.potion !== undefined) checkPotion(r.potion, where, ctx);
    // M5 整合：field_labels 是探索標籤的顯示名稱（畫面讀資料，沒有就顯示標籤 id）；field_empty 是調查鍵沒找到東西時的提示
    for (const [key, what] of [['field_labels', '顯示名稱'], ['field_empty', '沒找到東西的提示']]) {
      if (r[key] === undefined) continue;
      if (!isObj(r[key])) { errors.push(`${where} 的 ${key} 必須是物件（{ 標籤: ${what} }）`); continue; }
      for (const [tag, text] of Object.entries(r[key])) {
        if (!arr(r.field).includes(tag)) errors.push(`${where} 的 ${key} 有「${tag}」，但這個階位的 field 沒有這個標籤`);
        if (!(typeof text === 'string' && text.trim() !== '')) errors.push(`${where} 的 ${key}.${tag} 必須是非空字串`);
      }
    }
  });
  // 存檔 v5：讀檔時 learned 範圍內的每一階都要存在，所以譜系的階位必須從 9 開始連續（不然存得出來、讀不回來）
  if (seen.size > 0) {
    const min = Math.min(...seen);
    for (let r = 9; r >= min; r--) {
      if (!seen.has(r)) { errors.push(`${W}：譜系「${lin.id}」的階位必須從 9 開始連續，缺少 rank ${r}`); break; }
    }
    if (Math.max(...seen) > 9) errors.push(`${W}：譜系「${lin.id}」的階位不可以大於 9`);
  }
}

// ---------- 晉升（M5） ----------

/** rank 的 potion：{ materials:[{ item, count }], resonance:非負整數, forced_collapse:0～100 整數 }。 */
function checkPotion(potion, where, ctx) {
  const { errors } = ctx;
  if (!isObj(potion)) {
    errors.push(`${where} 的 potion 必須是物件（{ materials, resonance, forced_collapse }）`);
    return;
  }
  for (const k of extraKeys(potion, ['materials', 'resonance', 'forced_collapse'])) errors.push(`${where} potion：不認得的欄位「${k}」`);
  if (!Array.isArray(potion.materials)) errors.push(`${where} potion.materials 必須是陣列`);
  else {
    const seen = new Set();
    potion.materials.forEach((m, i) => {
      const mw = `${where} potion.materials[${i}]`;
      if (!isObj(m)) { errors.push(`${mw}：必須是 { item, count }`); return; }
      if (extraKeys(m, ['item', 'count']).length) errors.push(`${mw}：只能有 item、count`);
      if (!isStr(m.item) || !ctx.items.has(m.item)) errors.push(`${mw}：item 引用不存在的道具「${q(m.item)}」`);
      else if (seen.has(m.item)) errors.push(`${where} potion.materials 的道具「${m.item}」重複（請合併成一筆並寫 count）`);
      else seen.add(m.item);
      if (!(Number.isInteger(m.count) && m.count > 0)) errors.push(`${mw}：count 必須是正整數，實際為 ${JSON.stringify(m.count)}`);
    });
  }
  if (!(Number.isInteger(potion.resonance) && potion.resonance >= 0)) errors.push(`${where} potion.resonance 必須是非負整數（共鳴門檻），實際為 ${JSON.stringify(potion.resonance)}`);
  const fc = potion.forced_collapse;
  if (!(Number.isInteger(fc) && fc >= 0 && fc <= 100)) errors.push(`${where} potion.forced_collapse 必須是 0～100 的整數（共鳴不足硬喝時增加的崩解），實際為 ${JSON.stringify(fc)}`);
}

/** 每個 potion 的材料都必須能從免費入口取得（喝下靈劑之前或之後的免費可達性分析；交換也算，見 explore）。 */
function checkPotionMaterialsFree(ctx) {
  const { free } = ctx;
  // M9 跨部交接：交接之後的初始世界裡每條譜系目前階位以下各階（之後還要晉升的）的材料，必須在這一段（含保留的道具）拿得到
  // later：同一條線之後各段拿得到的也算（後面幾部才開放的階位，材料在後面幾部拿得到即可）
  const chain = (segs, label, alt = false, from = -1) => segs.map((sg, i) => ({ sg, label, alt, from, later: new Set(segs.slice(i + 1).flatMap((x) => [...x.items])) }));
  const segLabeled = [...chain(arr(free.segments), 'manifest.json：主線'), ...arr(free.alts).flatMap((a) => chain(arr(a.segments), a.label, true, a.from))];
  // 其他起點（存檔帶著固定的譜系）只會留在原本的譜系，或交織到同一源流：和它走得到的譜系都不同源流的，這個起點一輩子不會喝到，不查。
  // 判斷只看源流、不看材料：同源流的交織缺材料時照樣要報。起點還沒有譜系的、沒有寫 source 的、主線的（每一種開局都要走得完）一律照查
  const sourceOf = (id) => ctx.lineages.get(id)?.source;
  const neverHere = (sg, id) => sg.lineages.size > 0 && !sg.lineages.has(id) && isStr(sourceOf(id)) && [...sg.lineages.keys()].every((x) => isStr(sourceOf(x)) && sourceOf(x) !== sourceOf(id));
  // 同源流的也一樣：從這個起點那一章到這一段為止，沒有任何交織會換到那一條，就一輩子不會喝到。有交織、只是材料拿不到的照樣要報；
  // 起點還沒有譜系的、沒有寫 source 的、主線的照舊一律照查
  const neverWoven = (sg, id, woven) => sg.lineages.size > 0 && !sg.lineages.has(id) && isStr(sourceOf(id)) && !woven.has(id);
  // 最保守的情況：玩家在交接時還停在取得譜系時的階位（之前的晉升可能沒喝、喝失敗）；交接之後才取得（交織）的譜系也算
  for (const { sg, label, later, alt, from } of segLabeled) {
    // 交接之後實際出現的晉升、交織（交織的材料在這一段拿不到時，目標譜系根本不會出現在 sg.lineages，要另外看效果）
    const b = ctx.bpChapter?.get(sg.id) ?? Infinity;
    const nb = Math.min(Infinity, ...[...(ctx.bpChapter?.values() ?? [])].filter((x) => x > b));
    const promos = [];
    const woven = new Set(); // 從這個起點那一章到這一段為止，交織會換到的譜系
    for (const [dId, { dlg, story }] of ctx.dialogues) {
      const ci = ctx.chIdx(story);
      const here = sg.dialogues.has(dId) || (ci >= b && ci < nb);
      if (!here && !(alt && ci >= from && ci < nb)) continue;
      for (const n of arr(dlg.nodes)) for (const e of [...arr(n?.effects), ...arr(n?.choices).flatMap((c) => arr(c?.effects))]) {
        if (!isObj(e) || !isObj(e.promote)) continue;
        if (here) promos.push(e.promote);
        if (e.promote.weave) woven.add(e.promote.lineage);
      }
    }
    const reportedP = new Set();
    for (const p of promos) {
      if (alt && (neverHere(sg, p.lineage) || neverWoven(sg, p.lineage, woven))) continue;
      const r = arr(ctx.lineages.get(p.lineage)?.ranks).find((x) => isObj(x) && x.rank === p.rank);
      for (const m of arr(r?.potion?.materials)) {
        const k = `${p.lineage}|${p.rank}|${m?.item}`;
        if (isObj(m) && isStr(m.item) && ctx.items.has(m.item) && !sg.items.has(m.item) && !later.has(m.item) && !reportedP.has(k)) {
          reportedP.add(k);
          ctx.errors.push(`${label}：跨部交接（begin_part「${sg.id}」）之後的${p.weave ? '交織' : '晉升'}（譜系「${p.lineage}」rank ${p.rank}）的 potion 材料「${m.item}」在這一段拿不到（交接會清掉前一部的劇情道具；要在這一部拿得到，或列進 keep_items）`);
        }
      }
    }
    for (const id of sg.lineages.keys()) {
      const cur = sg.endEntry.get(id) ?? sg.startEntry.get(id); // 開場的補階（ensure_rank）保證的階位已經寫進去
      if (!Number.isInteger(cur)) continue;
      for (const r of arr(ctx.lineages.get(id)?.ranks)) {
        if (!isObj(r) || !Number.isInteger(r.rank) || r.rank >= cur || !isObj(r.potion)) continue;
        for (const m of arr(r.potion.materials)) {
          if (isObj(m) && isStr(m.item) && ctx.items.has(m.item) && !sg.items.has(m.item) && !later.has(m.item)) {
            ctx.errors.push(`${label}：跨部交接（begin_part「${sg.id}」）之後，譜系「${id}」rank ${r.rank} 的 potion 材料「${m.item}」在這一段拿不到（交接會清掉前一部的劇情道具；要在這一部拿得到，或列進 keep_items）`);
          }
        }
      }
    }
  }
  // M8：其他起點：起點之後還要晉升的階位（起點帶的譜系、或之後交織進來的譜系，階位比目前低的），材料要從起點拿得到
  for (const a of arr(free.alts)) {
    const later = new Set(arr(a.segments).flatMap((sg) => [...sg.items])); // 起點之後跨部交接的段落拿得到的也算
    for (const [id, cur] of a.lineages) {
      const lin = ctx.lineages.get(id);
      for (const r of arr(lin?.ranks)) {
        if (!isObj(r) || !Number.isInteger(r.rank) || r.rank >= cur || !isObj(r.potion)) continue;
        for (const m of arr(r.potion.materials)) {
          if (isObj(m) && isStr(m.item) && ctx.items.has(m.item) && !a.items.has(m.item) && !later.has(m.item)) {
            ctx.errors.push(`${a.label}：從這裡開始的話，譜系「${id}」rank ${r.rank} 的 potion 材料「${m.item}」無法從免費入口取得`);
          }
        }
      }
    }
  }
  for (const lin of ctx.lineages.values()) {
    for (const r of arr(lin.ranks)) {
      if (!isObj(r) || !Number.isInteger(r.rank) || !isObj(r.potion)) continue;
      for (const m of arr(r.potion.materials)) {
        if (!isObj(m) || !isStr(m.item) || !ctx.items.has(m.item)) continue;
        if (!free.items1.has(m.item) && !free.items2.has(m.item) && !arr(free.segments).some((sg) => sg.items.has(m.item))) {
          ctx.errors.push(`lineages/${lin.id}.json：譜系「${lin.id}」rank ${r.rank} 的 potion 材料「${m.item}」無法從免費入口取得（不花殘響時，必須能從可達的對話、已能開的鎖、打得贏的遭遇或開放中的交換拿到；條件不可能成立的選項／branch、要花殘響的選項、孤兒對話都不算）`);
        }
      }
    }
  }
}

// ---------- 交換（M5） ----------

const TRADE_ID_RE = /^[a-z0-9_]{1,32}$/;
const TRADE_KEYS = ['id', 'label', 'give', 'get', 'if', 'once'];

/** 交換的 give／get：至少一項，每項 { item（存在）, count（正整數） }。 */
function checkTradeLines(list, field, tw, ctx) {
  if (!Array.isArray(list) || list.length === 0) {
    ctx.errors.push(`${tw}：${field} 必須是至少一項的陣列（[{ "item", "count" }]）`);
    return;
  }
  list.forEach((x, i) => {
    const lw = `${tw}：${field}[${i}]`;
    if (!isObj(x)) { ctx.errors.push(`${lw} 必須是 { item, count }`); return; }
    if (extraKeys(x, ['item', 'count']).length) ctx.errors.push(`${lw} 只能有 item、count`);
    if (!isStr(x.item) || !ctx.items.has(x.item)) ctx.errors.push(`${lw}：item 引用不存在的道具「${q(x.item)}」`);
    if (!(Number.isInteger(x.count) && x.count > 0)) ctx.errors.push(`${lw}：count 必須是正整數，實際為 ${JSON.stringify(x.count)}`);
  });
}

/**
 * 夢客的 trades：[{ id, label, give, get, if?, once? }]。交換 id 在同一份夢客定義裡唯一，而且不可被另一位夢客使用；
 * 同一位夢客在不同章節的定義可以重用同一個 id（同一筆交換，once 旗標 trade:<guest>:<id> 跨章節共用）。
 */
function checkTrades(ctx) {
  const seen = new Map(); // 交換 id → { guest, file }
  for (const { guest: g, file } of [...ctx.guests.values()].flatMap((x) => x.defs)) {
    if (g.trades === undefined) continue;
    const where = `${file} 夢客「${g.id}」`;
    if (!Array.isArray(g.trades)) { ctx.errors.push(`${where}：trades 必須是陣列`); continue; }
    g.trades.forEach((t, i) => {
      if (!isObj(t) || t.id === undefined) { ctx.errors.push(`${where}：trades[${i}] 缺少 id`); return; }
      if (!isStr(t.id) || !TRADE_ID_RE.test(t.id)) ctx.errors.push(`${where}：trades[${i}] 的 id「${q(t.id)}」格式不合法（必須是 [a-z0-9_]{1,32}）`);
      const prev = seen.get(t.id);
      if (prev && (prev.guest !== g.id || prev.file === file)) ctx.errors.push(`${where}：交換 id「${t.id}」重複（先前出現在 ${prev.file} 的夢客「${prev.guest}」；交換 id 不可跨夢客重用，同一份定義裡也不可重複）`);
      else if (!prev) seen.set(t.id, { guest: g.id, file });
      const tw = `${where} 交換「${t.id}」`;
      for (const k of extraKeys(t, TRADE_KEYS)) ctx.errors.push(`${tw}：不認得的欄位「${k}」`);
      if (!(typeof t.label === 'string' && t.label.trim() !== '')) ctx.errors.push(`${tw}：label 必須是非空字串（交換介面顯示的說明）`);
      checkTradeLines(t.give, 'give', tw, ctx);
      checkTradeLines(t.get, 'get', tw, ctx);
      if (t.if !== undefined) checkCond(t.if, tw, ctx);
      if (t.once !== undefined && !isBool(t.once)) ctx.errors.push(`${tw}：once 必須是 true/false`);
    });
  }
}

/** 能力值區塊：只能用 7 個能力值鍵、值為數字。partial＝成長值（可省略、可為負）；否則全部必填、非負、hp ≥ 1。 */
function checkStatBlock(stats, where, errors, { partial = false } = {}) {
  if (!isObj(stats)) {
    errors.push(`${where} 必須是物件`);
    return;
  }
  for (const k of extraKeys(stats, STAT_KEYS)) errors.push(`${where} 有不認得的能力值「${k}」（只能是 ${STAT_KEYS.join('／')}）`);
  for (const k of STAT_KEYS) {
    if (!Object.hasOwn(stats, k)) {
      if (!partial) errors.push(`${where.replace(/ 的 /, ' ')}.${k} 必填`);
      continue;
    }
    const v = stats[k];
    const label = `${where.replace(/ 的 /, ' ')}.${k}`;
    if (!isNum(v)) errors.push(`${label} 必須是數字，實際為 ${JSON.stringify(v)}`);
    else if (!partial && (v < 0 || (k === 'hp' && v < 1))) errors.push(`${label} 必須 ${k === 'hp' ? '≥ 1' : '≥ 0'}，實際為 ${v}`);
  }
}

// ---------- 戰鬥資料 ----------

function checkLineageRef(lin, where, ctx) {
  if (!isObj(lin) || !isStr(lin.id) || !Number.isInteger(lin.rank)) {
    ctx.errors.push(`${where}：lineage 必須是 { id, rank }`);
    return;
  }
  const def = ctx.lineages.get(lin.id);
  if (!def) ctx.errors.push(`${where}：lineage 引用不存在的譜系「${lin.id}」`);
  else if (!arr(def.ranks).some((r) => isObj(r) && r.rank === lin.rank)) ctx.errors.push(`${where}：譜系「${lin.id}」沒有開放階位 ${lin.rank}`);
}

function checkSkillList(list, where, ctx) {
  if (!Array.isArray(list)) {
    ctx.errors.push(`${where}：skills 必須是陣列`);
    return;
  }
  for (const sk of list) if (!isStr(sk) || !ctx.skills.has(sk)) ctx.errors.push(`${where}：skills 引用不存在的技能「${q(sk)}」`);
}

/** 道具：target＋battle_effects（戰鬥中使用）、field_effects（地圖選單中使用）；兩者都沒有＝劇情道具。 */
function checkItem(item, ctx) {
  const { errors } = ctx;
  const where = `items.json 道具「${item.id}」`;
  const hasT = item.target !== undefined;
  const hasB = item.battle_effects !== undefined;
  if (hasT !== hasB) errors.push(`${where}：target 與 battle_effects 必須一起寫（戰鬥中使用的道具）`);
  if (hasT && !SKILL_TARGETS.includes(item.target)) errors.push(`${where}：target「${q(item.target)}」必須是 ${SKILL_TARGETS.join('／')}`);
  if (hasB) checkBattleEffectList(item.battle_effects, item.target, where, 'battle_effects', ctx);
  if (item.field_effects !== undefined) {
    if (!Array.isArray(item.field_effects) || item.field_effects.length === 0) errors.push(`${where}：field_effects 必須是至少一個效果的陣列`);
    else {
      checkEffects(item.field_effects, `${where} field_effects`, ctx, { pending: 'item' });
      if (usesEcho(item.field_effects)) errors.push(`${where}：field_effects 不可使用 use_echo`);
    }
  }
}

/** 效果積木陣列（技能 effects、道具 battle_effects 共用）。 */
function checkBattleEffectList(list, target, where, field, ctx) {
  const { errors } = ctx;
  if (!Array.isArray(list) || list.length === 0) {
    errors.push(`${where}：${field} 必須是至少一個效果積木的陣列`);
    return;
  }
  list.forEach((e, i) => {
    const errs = checkBattleEffect(e, `${field}[${i}]`);
    for (const m of errs) errors.push(`${where}：${m}`);
    if (errs.length) return;
    if (e.type === 'summon' && !ctx.enemies.has(e.enemy)) errors.push(`${where}：${field}[${i}] summon 引用不存在的敵人「${e.enemy}」`);
    // reveal_intent、睡眠的 cancel_intent 作用在目標敵人的下一步：寫成 on: "self" 或用在不是以敵人為目標的技能上，當成寫錯
    const onEnemyIntent = (name, verb) => {
      if (e.on === 'self') errors.push(`${where}：${field}[${i}] ${name} 不能寫 on: "self"（${verb}的是目標敵人的下一步）`);
      else if (!['enemy', 'enemy_all'].includes(target)) errors.push(`${where}：${field}[${i}] ${name} 只能用在以敵人為目標（enemy／enemy_all）的技能`);
    };
    if (e.type === 'reveal_intent') onEnemyIntent('reveal_intent', '看穿');
    if (e.type === 'status' && Object.hasOwn(e, 'cancel_intent')) onEnemyIntent('cancel_intent', '取消');
  });
}

function checkCharacters(characters, ctx) {
  const { errors } = ctx;
  if (characters.size > 0 && !characters.has(HERO_ID)) errors.push(`characters.json：必須有主角「${HERO_ID}」`);
  for (const c of characters.values()) {
    const where = `characters.json 角色「${c.id}」`;
    if (!isStr(c.name)) errors.push(`${where}：name 必須是非空字串`);
    if (c.sprite !== undefined && !isStr(c.sprite)) errors.push(`${where}：sprite 必須是字串`);
    checkStatBlock(c.base, `${where} 的 base`, errors);
    checkSkillList(c.skills, where, ctx);
    if (c.id === HERO_ID && c.lineage !== undefined) errors.push(`${where}：主角的 lineage 來自遊戲狀態（喝下靈劑），不可寫在 characters.json`);
    else if (c.lineage !== undefined) checkLineageRef(c.lineage, where, ctx);
    // 規格補充 2 第 10 條：至少一個不消耗資源的技能（只看 characters.skills：譜系技能可能還沒開放）
    if (Array.isArray(c.skills) && c.skills.every((id) => isStr(id) && ctx.skills.has(id))
      && !c.skills.some((id) => isFreeSkill(ctx.skills.get(id)))) {
      errors.push(`${where}：skills 裡至少要有一個不消耗任何資源（沒有 sp／ammo 花費）的技能`);
    }
    checkRankStats(c, where, ctx);
  }
}

const isFreeSkill = (sk) => !isObj(sk.cost) || Object.values(sk.cost).every((v) => v === 0);

/**
 * 規格補充 2 第 10 條：角色在任何已開放階位的能力值都必須合法（hp、spd ≥ 1，其他 ≥ 0）。
 * 主角：沒有譜系、以及每個譜系的每個階位；隊友：自己譜系的每個階位。能力值＝base＋該階位以上（rank ≥）各階的 stats
 * （主角讀到有 hero_stats 的階位時用 hero_stats，同 deriveStats）。
 */
function checkRankStats(c, where, ctx) {
  if (!isObj(c.base)) return;
  const cases = [];
  if (c.id === HERO_ID) {
    cases.push({ label: '沒有譜系時', lin: null, rank: null });
    for (const lin of ctx.lineages.values()) for (const r of arr(lin.ranks)) if (isObj(r) && Number.isInteger(r.rank)) cases.push({ lin, rank: r.rank });
  } else if (isObj(c.lineage) && ctx.lineages.has(c.lineage.id)) {
    const lin = ctx.lineages.get(c.lineage.id);
    for (const r of arr(lin.ranks)) if (isObj(r) && Number.isInteger(r.rank)) cases.push({ lin, rank: r.rank });
  }
  const who = c.id === HERO_ID ? `${where}（主角）` : where;
  for (const k of cases) {
    const st = {};
    for (const key of STAT_KEYS) st[key] = isNum(c.base[key]) ? c.base[key] : 0;
    if (k.lin) {
      for (const r of arr(k.lin.ranks)) {
        const add = isObj(r) ? rankStatsFor(r, c.id) : undefined; // 主角有 hero_stats 時讀它，隊友讀 stats
        if (!isObj(r) || !Number.isInteger(r.rank) || r.rank < k.rank || !isObj(add)) continue;
        for (const key of STAT_KEYS) if (isNum(add[key])) st[key] += add[key];
      }
    }
    const label = k.lin ? `譜系「${k.lin.id}」rank ${k.rank} 時` : k.label;
    for (const key of STAT_KEYS) {
      const min = key === 'hp' || key === 'spd' ? 1 : 0;
      if (st[key] < min) ctx.errors.push(`${who}：${label} ${key} 為 ${st[key]}（hp、spd 至少 1，其他不得為負）`);
    }
  }
}

/** 規格補充 2 第 10 條：我方技能（角色 skills、任何譜系階位的 skills）不能有 summon。 */
function checkPartySkills(ctx) {
  const ids = new Set();
  for (const c of ctx.characters.values()) for (const id of arr(c.skills)) ids.add(id);
  for (const lin of ctx.lineages.values()) for (const r of arr(lin.ranks)) if (isObj(r)) for (const id of arr(r.skills)) ids.add(id);
  for (const id of ids) {
    const sk = isStr(id) ? ctx.skills.get(id) : undefined;
    if (sk && arr(sk.effects).some((e) => isObj(e) && e.type === 'summon')) {
      ctx.errors.push(`skills.json 技能「${id}」：我方技能（角色或譜系可用）不能有 summon`);
    }
  }
}

/**
 * 規格補充 2 第 10 條＋規格補充 3 第 3 條＋M5 補充：依劇情順序追蹤「可能的隊伍狀態」（章節順序、對話中 join／leave 的先後、
 * 接續對話的確定順序、旗標分歧），任何時刻人數（含主角）不超過 MAX_PARTY。模型與假設見 core/party-flow.js。
 */
function checkPartyLimit(bundle, ctx) {
  const worst = partyOverflow(bundle);
  if (worst) {
    ctx.errors.push(`join_party 隊伍上限：依劇情順序追蹤，可能同時在隊的隊友（${worst.join('、')}）加上主角共 ${worst.length + 1} 人，超過隊伍上限 ${MAX_PARTY}`
      + '（同一章裡不保證先後的對話視為任意順序；離隊要在入隊之前、或由確定的劇情順序與旗標分歧保證）');
  }
}

function checkSkill(sk, ctx) {
  const { errors } = ctx;
  const where = `skills.json 技能「${sk.id}」`;
  if (!isStr(sk.name)) errors.push(`${where}：name 必須是非空字串`);
  if (sk.desc !== undefined && typeof sk.desc !== 'string') errors.push(`${where}：desc 必須是字串`);
  if (!SKILL_TARGETS.includes(sk.target)) errors.push(`${where}：target「${q(sk.target)}」必須是 ${SKILL_TARGETS.join('／')}`);
  if (sk.cost !== undefined) {
    const ok = isObj(sk.cost) && extraKeys(sk.cost, ['sp', 'ammo']).length === 0
      && Object.values(sk.cost).every((v) => Number.isInteger(v) && v >= 0);
    if (!ok) errors.push(`${where}：cost 必須是 { sp?, ammo? }（非負整數），實際為 ${JSON.stringify(sk.cost)}`);
  }
  if (sk.tags !== undefined && !(Array.isArray(sk.tags) && sk.tags.every(isStr))) errors.push(`${where}：tags 必須是字串陣列`);
  if (sk.menu !== undefined && sk.menu !== 'root') errors.push(`${where}：menu 只能是 "root"（顯示在戰鬥指令第一層），實際為 ${JSON.stringify(sk.menu)}`);
  checkBattleEffectList(sk.effects, sk.target, where, 'effects', ctx);
}

function checkAiRule(rule, where, ctx, own) {
  const { errors } = ctx;
  if (!isObj(rule)) {
    errors.push(`${where}：必須是物件`);
    return;
  }
  for (const k of extraKeys(rule, ['skill', 'weight', 'if'])) errors.push(`${where}：不認得的欄位「${k}」`);
  if (!isStr(rule.skill) || !ctx.skills.has(rule.skill)) errors.push(`${where}：skill 引用不存在的技能「${q(rule.skill)}」`);
  else if (Array.isArray(own) && !own.includes(rule.skill)) errors.push(`${where}：skill「${rule.skill}」不在這名敵人的 skills 裡`);
  if (!isNum(rule.weight) || rule.weight <= 0) errors.push(`${where}：weight 必須是正數，實際為 ${JSON.stringify(rule.weight)}`);
  if (rule.if !== undefined) for (const m of checkBattleCondition(rule.if, 'if')) errors.push(`${where}：${m}`);
}

function checkEnemy(en, ctx) {
  const { errors } = ctx;
  const where = `enemies.json 敵人「${en.id}」`;
  if (!isStr(en.name)) errors.push(`${where}：name 必須是非空字串`);
  if (en.sprite !== undefined && !isStr(en.sprite)) errors.push(`${where}：sprite 必須是字串`);
  if (en.summon_text !== undefined && !isStr(en.summon_text)) errors.push(`${where}：summon_text 必須是非空字串`);
  if (en.defeat_text !== undefined && !(isStr(en.defeat_text) && en.defeat_text.trim())) errors.push(`${where}：defeat_text 必須是非空字串`); // M9：取代「X倒下了」（只有空白也不行）
  if (!Number.isInteger(en.rank)) errors.push(`${where}：rank 必須是整數`);
  checkStatBlock(en.stats, `${where} 的 stats`, errors);
  checkSkillList(en.skills, where, ctx);
  checkStatusTurnsMax(en.status_turns_max, where, errors);
  if (!Array.isArray(en.ai) || en.ai.length === 0) {
    errors.push(`${where}：ai 必須是至少一條規則的陣列`);
  } else {
    en.ai.forEach((rule, i) => checkAiRule(rule, `${where} ai[${i}]`, ctx, en.skills));
    if (!en.ai.some((rule) => isObj(rule) && rule.if === undefined)) errors.push(`${where}：ai 至少要有一條沒有 if 的規則（確保永遠有行動可選）`);
    // M9：ally_other 在只剩自己時選不到目標，所以「沒有 if 的規則」裡至少要有一條不是 ally_other
    else if (!en.ai.some((rule) => isObj(rule) && rule.if === undefined && ctx.skills.get(rule.skill)?.target !== 'ally_other')) errors.push(`${where}：ai 沒有 if 的規則至少要有一條不是 ally_other 的技能（只剩自己時要有行動可選）`);
  }
  if (en.phases !== undefined) {
    if (!Array.isArray(en.phases)) errors.push(`${where}：phases 必須是陣列`);
    else en.phases.forEach((ph, i) => {
      const pw = `${where} phases[${i}]`;
      if (!isObj(ph)) { errors.push(`${pw}：必須是物件`); return; }
      for (const k of extraKeys(ph, ['hp_lte_pct', 'add_ai', 'dialogue', 'on_kill'])) errors.push(`${pw}：不認得的欄位「${k}」`);
      if (ph.on_kill !== undefined && !isBool(ph.on_kill)) errors.push(`${pw}：on_kill 必須是 true/false`);
      if (!isNum(ph.hp_lte_pct) || ph.hp_lte_pct < 0 || ph.hp_lte_pct > 100) errors.push(`${pw}：hp_lte_pct 必須是 0～100 的數字`);
      if (ph.add_ai !== undefined) {
        if (!Array.isArray(ph.add_ai)) errors.push(`${pw}：add_ai 必須是陣列`);
        else ph.add_ai.forEach((rule, j) => checkAiRule(rule, `${pw} add_ai[${j}]`, ctx, en.skills));
      }
      refDialogue(ph.dialogue, pw, 'dialogue', ctx);
      checkPhaseDialogue(ph.dialogue, pw, ctx);
    });
  }
  if (en.drops !== undefined) {
    if (!Array.isArray(en.drops)) errors.push(`${where}：drops 必須是陣列`);
    else en.drops.forEach((d, i) => {
      const dw = `${where} drops[${i}]`;
      if (!isObj(d)) { errors.push(`${dw}：必須是物件`); return; }
      if (!isStr(d.item) || !ctx.items.has(d.item)) errors.push(`${dw}：item 引用不存在的道具「${q(d.item)}」`);
      if (!isNum(d.chance) || d.chance <= 0 || d.chance > 100) errors.push(`${dw}：chance 必須是 0（不含）～100 的數字`);
    });
  }
}

/** 敵人的狀態回合上限（選填）：{ 狀態: 0～9 的整數 }；誤認、轉向持續到下一次行動結束，只能寫 0。 */
function checkStatusTurnsMax(cap, where, errors) {
  if (cap === undefined) return;
  if (!isObj(cap)) { errors.push(`${where}：status_turns_max 必須是物件（狀態 → 回合上限）`); return; }
  for (const [k, v] of Object.entries(cap)) {
    if (!BATTLE_STATUSES.includes(k)) errors.push(`${where}：status_turns_max 不認得的狀態「${k}」`);
    else if (!Number.isInteger(v) || v < 0 || v > 9) errors.push(`${where}：status_turns_max.${k} 必須是 0～9 的整數，實際為 ${JSON.stringify(v)}`);
    else if (UNTIL_ACTION.includes(k) && v !== 0) errors.push(`${where}：status_turns_max.${k} 只能是 0（這種狀態持續到下一次行動結束，不照回合計算）`);
  }
}

/** 規格補充 2 第 5 條：階段對話（戰鬥中播放）只能有 set_flag／clear_flag 效果。 */
function checkPhaseDialogue(id, where, ctx) {
  if (!isStr(id) || !ctx.dialogues.has(id)) return;
  const { dlg } = ctx.dialogues.get(id);
  const bad = new Set();
  for (const n of arr(dlg.nodes)) {
    if (!isObj(n)) continue;
    const effs = [...arr(n.effects), ...arr(n.choices).flatMap((c) => (isObj(c) ? arr(c.effects) : []))];
    for (const e of effs) if (isObj(e)) for (const k of Object.keys(e)) if (!PHASE_DIALOGUE_EFFECTS.includes(k)) bad.add(k);
  }
  if (bad.size) ctx.errors.push(`${where}：dialogue「${id}」是階段對話，只能有 set_flag／clear_flag 效果，實際有「${[...bad].join('」「')}」`);
}

/**
 * 規格補充 2 第 10 條：遭遇「同時在場」敵人數的靜態上限。每種敵人最多＝max(初始數量, 任何會在場的敵人召喚它的 max)，
 * 召喚出來的敵人若也會召喚，一併展開；合計即上限。
 */
function maxEnemiesOnField(ids, ctx) {
  const cap = new Map();
  for (const id of ids) cap.set(id, (cap.get(id) ?? 0) + 1);
  for (let changed = true, guard = 0; changed && guard < 100; guard++) {
    changed = false;
    for (const id of [...cap.keys()]) {
      const en = ctx.enemies.get(id);
      for (const sid of arr(en?.skills)) {
        for (const e of arr(ctx.skills.get(sid)?.effects)) {
          if (!isObj(e) || e.type !== 'summon' || !isStr(e.enemy) || !Number.isInteger(e.max)) continue;
          if ((cap.get(e.enemy) ?? 0) < e.max) { cap.set(e.enemy, e.max); changed = true; }
        }
      }
    }
  }
  return [...cap.values()].reduce((a, b) => a + b, 0);
}

/**
 * 聲音欄位（M6 P3）：地圖的 bgm／amb、遭遇與結局的 bgm。只檢查型別（cue id 字串或 null＝安靜），
 * 不檢查 cue 是否存在——遊戲啟動時跑這裡，聲音的問題不能擋住遊戲；存在與否由 tools/check-data.mjs 對照音訊目錄檢查。
 */
const AUDIO_CUE_RE = /^[a-z][a-z0-9_]*$/;
function checkAudioField(o, k, where, errors) {
  if (o[k] === undefined || o[k] === null) return;
  if (!(typeof o[k] === 'string' && AUDIO_CUE_RE.test(o[k]))) errors.push(`${where}：${k} 必須是 cue id（小寫英數與底線）或 null（安靜）`);
}

function checkEncounter(enc, ctx) {
  const { errors } = ctx;
  const where = `encounters.json 遭遇「${enc.id}」`;
  if (!Array.isArray(enc.enemies) || enc.enemies.length === 0) errors.push(`${where}：enemies 必須至少一名敵人`);
  else {
    for (const id of enc.enemies) if (!isStr(id) || !ctx.enemies.has(id)) errors.push(`${where}：enemies 引用不存在的敵人「${q(id)}」`);
    if (enc.enemies.length > MAX_ENCOUNTER_ENEMIES) errors.push(`${where}：enemies 最多 ${MAX_ENCOUNTER_ENEMIES} 名，實際 ${enc.enemies.length} 名`);
    const n = maxEnemiesOnField(enc.enemies.filter(isStr), ctx);
    if (n > MAX_ENEMIES_ON_FIELD) errors.push(`${where}：含召喚，同時在場的敵人最多可能有 ${n} 名，超過 ${MAX_ENEMIES_ON_FIELD}`);
  }
  if (enc.bg !== undefined && !isStr(enc.bg)) errors.push(`${where}：bg 必須是字串`);
  checkAudioField(enc, 'bgm', where, errors);
  if (enc.can_flee !== undefined && !isBool(enc.can_flee)) errors.push(`${where}：can_flee 必須是 true/false`);
  if (enc.on_lose !== undefined && !ON_LOSE.includes(enc.on_lose)) errors.push(`${where}：on_lose「${q(enc.on_lose)}」必須是 retry 或 continue`);
  if (enc.on_win !== undefined) {
    if (!isObj(enc.on_win)) errors.push(`${where}：on_win 必須是物件`);
    else {
      for (const k of extraKeys(enc.on_win, ['effects', 'dialogue'])) errors.push(`${where}：on_win 不認得的欄位「${k}」`);
      checkEffects(enc.on_win.effects, `${where} on_win`, ctx, { pending: 'encounter' });
      refDialogue(enc.on_win.dialogue, `${where} on_win`, 'dialogue', ctx);
    }
  }
}

function refEncounter(id, where, ctx) {
  if (id === undefined) return;
  if (!isStr(id) || !ctx.encounters.has(id)) ctx.errors.push(`${where}：battle 引用不存在的遭遇「${q(id)}」`);
}

/** 目的地 { map, spawn, dialogue? }（goto、end_screen.continue 共用）。 */
function checkDestination(dest, where, ctx) {
  if (!isObj(dest) || !isStr(dest.map) || !isStr(dest.spawn) || extraKeys(dest, ['map', 'spawn', 'dialogue']).length) {
    ctx.errors.push(`${where} 必須是 { map, spawn, dialogue? }，實際為 ${JSON.stringify(dest)}`);
    return;
  }
  const map = ctx.maps.get(dest.map);
  if (!map) ctx.errors.push(`${where} 引用不存在的地圖「${dest.map}」`);
  else if (!arr(map.spawns).some((sp) => isObj(sp) && sp.id === dest.spawn)) ctx.errors.push(`${where}：地圖「${dest.map}」沒有 spawn「${dest.spawn}」`);
  if (dest.dialogue !== undefined && (!isStr(dest.dialogue) || !ctx.dialogues.has(dest.dialogue))) {
    ctx.errors.push(`${where} 的 dialogue 引用不存在的對話「${q(dest.dialogue)}」`);
  }
}

function checkStoryMeta(story, errors, ctx) {
  const W = `story/${story.id}.json`;
  if (!isStr(story.title)) errors.push(`${W}：title 必須是非空字串`);
  if (!isObj(story.end_screen)) {
    errors.push(`${W}：缺少 end_screen（{ title, subtitle }；subtitle 在沒有 continue 時可以省略）`);
    return;
  }
  if (!isStr(story.end_screen.title)) errors.push(`${W}：end_screen.title 必須是非空字串`);
  // subtitle：有寫就必須是非空字串；沒有 continue 的結束畫面可以不寫（畫面當成空字串）
  if (Object.hasOwn(story.end_screen, 'subtitle')) {
    if (!isStr(story.end_screen.subtitle)) errors.push(`${W}：end_screen.subtitle 必須是非空字串`);
  } else if (story.end_screen.continue !== undefined) {
    errors.push(`${W}：end_screen.subtitle 必須是非空字串（有 continue 的章節結束畫面一定要寫）`);
  }
  if (story.end_screen.continue !== undefined) {
    const { alt, ...cont } = isObj(story.end_screen.continue) ? story.end_screen.continue : { bad: story.end_screen.continue };
    checkDestination(cont, `${W}：end_screen.continue`, ctx);
    // M8：依條件分流的目的地（第一個 if 成立的取代預設；if 求值時沒有遊戲資料）
    if (alt !== undefined) {
      if (!Array.isArray(alt)) ctx.errors.push(`${W}：end_screen.continue.alt 必須是陣列`);
      else alt.forEach((a, i) => {
        const where = `${W}：end_screen.continue.alt[${i}]`;
        if (!isObj(a) || !isObj(a.if) || extraKeys(a, ['if', 'map', 'spawn', 'dialogue']).length) { ctx.errors.push(`${where} 必須是 { if, map, spawn, dialogue? }，實際為 ${JSON.stringify(a)}`); return; }
        const { if: cond, ...dest } = a;
        checkDestination(dest, where, ctx);
        checkCond(cond, where, ctx, { noData: true });
      });
    }
  }
  // M5 整合：結局畫面的致謝（選填；字串陣列，每行非空）
  const cr = story.end_screen.credits;
  if (cr !== undefined && !(Array.isArray(cr) && cr.length > 0 && cr.every((x) => typeof x === 'string' && x.trim() !== ''))) {
    errors.push(`${W}：end_screen.credits 必須是至少一行的字串陣列（每行非空）`);
  }
  if (story.endings !== undefined) checkEndings(story, W, ctx);
  if (story.revisit !== undefined) checkRevisit(story, W, ctx);
}

// ---------- 通關後交談（revisit） ----------

const REVISIT_KEYS = ['chapter', 'guests', 'omit_flags', 'label'];

/** 資料裡會被設成 true 的旗標名稱：所有效果的 set_flag、鎖的 flag（解鎖時設）、其他起點預設存檔的旗標。 */
function scanSetFlags(bundle) {
  const out = new Set();
  const walk = (v) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!isObj(v)) return;
    if (isStr(v.set_flag)) out.add(v.set_flag);
    if (isObj(v.lock) && isStr(v.lock.flag)) out.add(v.lock.flag);
    for (const x of Object.values(v)) walk(x);
  };
  walk([bundle?.story, bundle?.items, bundle?.encounters, bundle?.maps]);
  for (const a of arr(bundle?.manifest?.alt_starts)) for (const k of Object.keys(isObj(a?.state?.flags) ? a.state.flags : {})) out.add(k);
  return out;
}

/**
 * 有結局的章節的 revisit：{ chapter, guests, omit_flags?, label }（DATA-FORMAT「通關後交談」）。
 * chapter 在 manifest.chapters 裡、在這一章之前；guests 非空、不重複，每一位在 chapter 照 guestFor 的規則找得到；
 * omit_flags 的每個名稱在資料裡被設過（打錯字）；label 是非空字串；只能放在有 endings 的章節。
 */
function checkRevisit(story, W, ctx) {
  const { errors } = ctx;
  const rv = story.revisit;
  if (!isObj(rv)) { errors.push(`${W}：revisit 必須是物件（{ chapter, guests, omit_flags?, label }）`); return; }
  const rw = `${W} revisit`;
  for (const k of extraKeys(rv, REVISIT_KEYS)) errors.push(`${rw}：不認得的欄位「${k}」`);
  if (!(Array.isArray(story.endings) && story.endings.length > 0)) errors.push(`${W}：revisit 只能放在有 endings 的章節`);
  const chapters = arr(ctx.bundle?.manifest?.chapters);
  let chapterOk = false;
  if (!isStr(rv.chapter)) errors.push(`${rw}：revisit.chapter 必須是章節 id（字串）`);
  else if (!chapters.includes(rv.chapter)) errors.push(`${rw}：revisit.chapter「${rv.chapter}」不在 manifest.chapters 裡`);
  else if (!(chapters.indexOf(rv.chapter) < chapters.indexOf(story.id))) errors.push(`${rw}：revisit.chapter「${rv.chapter}」必須在這一章之前（manifest.chapters 的順序）`);
  else chapterOk = true;
  if (!Array.isArray(rv.guests) || rv.guests.length === 0) errors.push(`${rw}：revisit.guests 必須是非空的陣列（夢客 id）`);
  else {
    if (rv.guests.length > MAX_REVISIT_GUESTS) errors.push(`${rw}：revisit.guests 最多 ${MAX_REVISIT_GUESTS} 位（實際 ${rv.guests.length} 位）：結局畫面的清單放不下`);
    const seen = new Set();
    rv.guests.forEach((g, i) => {
      if (!isStr(g)) { errors.push(`${rw}：revisit.guests[${i}] 必須是夢客 id（字串）`); return; }
      if (seen.has(g)) { errors.push(`${rw}：revisit.guests 的「${g}」重複`); return; }
      seen.add(g);
      if (chapterOk && !guestFor(g, { chapter: rv.chapter }, ctx.bundle)) errors.push(`${rw}：revisit.guests 的「${g}」在「${rv.chapter}」找不到（照夢客定義的規則從該章往前找）`);
    });
  }
  if (rv.omit_flags !== undefined) {
    if (!Array.isArray(rv.omit_flags) || !rv.omit_flags.every(isStr)) errors.push(`${rw}：revisit.omit_flags 必須是旗標名稱（字串）的陣列`);
    else {
      ctx.setFlagNames ??= scanSetFlags(ctx.bundle);
      for (const f of rv.omit_flags) if (!ctx.setFlagNames.has(f)) errors.push(`${rw}：revisit.omit_flags 的「${f}」在資料裡從來沒有被設過（打錯字？）`);
    }
  }
  if (!(typeof rv.label === 'string' && rv.label.trim() !== '')) errors.push(`${rw}：revisit.label 必須是非空字串（結局畫面上顯示的文字）`);
}

// ---------- 結局（M5） ----------

const ENDING_ID_RE = /^[a-z0-9_]{1,32}$/;

/**
 * 限制（讓隊伍上限檢查成立）：前面章節的流程經接續（goto、wake、battle 的 on_win.dialogue、目的地圖的 on_enter、enter_dream、
 * resolve_ending、章末 continue）走到之後章節的章末對話時，遊戲會直接跳到那一章的章末，隊伍上限檢查不模擬，所以擋下。
 * 播放的章節只看位置推定、不看條件：對話所在的檔案；章末 continue（與它的地圖的 on_enter）是下一章；新遊戲、其他起點是起點那一章。
 * 之後章節播到已經結束過的章節的章末對話（重用前面章節的對話）不算章末，可以。
 * 地圖物件、觸發點直接開打的遭遇（不經對話）不知道在哪一章播，勝利後的對話連同接續不可以有任何 chapter_end。
 */
function checkForwardChapterEnd(bundle, ctx) {
  const chapters = arr(bundle.manifest?.chapters);
  const idx = (c) => chapters.indexOf(c);
  const onEnter = (m) => { const v = ctx.maps.get(m)?.on_enter; return isStr(v) ? v : null; };
  const withEndings = [...ctx.storyById.values()].filter((st) => arr(st.endings).length > 0);
  /** resolve_ending 判定用的 endings（同 ending.js：這一章有 endings 就用它，否則唯一一個有 endings 的章節）；不知道章節（null）時全部都算 */
  const endingsAt = (home) => {
    if (home === null) return withEndings.flatMap((st) => arr(st.endings));
    const own = arr(ctx.storyById.get(home)?.endings);
    return own.length ? own : withEndings.length === 1 ? arr(withEndings[0].endings) : [];
  };
  /** 一段對話播完之後接著會播的對話（在同一章播） */
  const next = (id, home) => {
    const out = [];
    for (const n of arr(ctx.dialogues.get(id)?.dlg?.nodes)) {
      if (!isObj(n)) continue;
      for (const l of [n.effects, ...arr(n.choices).map((c) => (isObj(c) ? c.effects : null))]) for (const e of arr(l)) {
        if (!isObj(e)) continue;
        if (isStr(e.battle)) { const w = ctx.encounters.get(e.battle)?.on_win; if (isObj(w) && isStr(w.dialogue)) out.push(w.dialogue); }
        if (isObj(e.goto)) out.push(onEnter(e.goto.map), e.goto.dialogue);
        if (isObj(e.enter_dream)) out.push(onEnter(e.enter_dream.map));
        if (isObj(e.wake)) out.push(e.wake.dialogue);
        if (e.resolve_ending === true) for (const en of endingsAt(home)) out.push(en?.dialogue);
      }
    }
    return out.filter((x) => isStr(x) && ctx.dialogues.has(x));
  };
  /** 從 from 開始（連同自己）會播到的對話 */
  const reach = (from, home) => {
    const seen = new Set([from]);
    const queue = [from];
    while (queue.length) for (const x of next(queue.shift(), home)) if (!seen.has(x)) { seen.add(x); queue.push(x); }
    return [...seen];
  };
  // 起點：[對話, 播放的章節, 錯誤訊息裡怎麼稱呼它]
  const starts = [];
  for (const [id, { story }] of ctx.dialogues) if (idx(story) >= 0) starts.push([id, story, `對話「${id}」（在「${story}」的檔案裡）`]);
  for (const s of arr(bundle.story)) {
    const nx = chapters[idx(s?.id) + 1];
    const c = isObj(s) && isObj(s.end_screen) ? s.end_screen.continue : undefined;
    if (idx(s?.id) < 0 || !nx || !isObj(c)) continue;
    for (const x of [c, ...arr(c.alt)]) if (isObj(x)) for (const d of [onEnter(x.map), x.dialogue]) if (isStr(d) && ctx.dialogues.has(d)) starts.push([d, nx, `「${s.id}」章末 continue 的對話「${d}」（在「${nx}」播放）`]);
  }
  for (const a of [bundle.manifest?.start ? { ...bundle.manifest.start, chapter: chapters[0] } : null, ...arr(bundle.manifest?.alt_starts)]) {
    if (!isObj(a) || idx(a.chapter) < 0) continue;
    for (const d of [a.dialogue, onEnter(a.map)]) if (isStr(d) && ctx.dialogues.has(d)) starts.push([d, a.chapter, `起點的對話「${d}」（從「${a.chapter}」開始）`]);
  }
  const reported = new Set();
  for (const [from, home, label] of starts) {
    for (const id of reach(from, home)) {
      for (const v of dialogueChapterEnds(ctx.dialogues.get(id)?.dlg)) {
        const k = `${label}|${id}|${v}`;
        if (idx(v) > idx(home) && !reported.has(k)) {
          reported.add(k);
          ctx.errors.push(`${ctx.dialogues.get(from).file}：${label}的接續會走到對話「${id}」的 chapter_end「${v}」（之後的章節：遊戲會直接跳到那一章的章末）；請把這條分支搬到「${v}」的檔案裡的新對話`);
        }
      }
    }
  }
  // 地圖物件、觸發點直接開打的遭遇
  for (const map of ctx.maps.values()) {
    for (const [kind, list] of [['物件', map.objects], ['觸發點', map.triggers]]) for (const o of arr(list)) {
      if (!isObj(o) || !isStr(o.battle)) continue;
      const w = ctx.encounters.get(o.battle)?.on_win;
      if (!isObj(w) || !isStr(w.dialogue) || !ctx.dialogues.has(w.dialogue)) continue;
      const hit = reach(w.dialogue, null).find((id) => dialogueChapterEnds(ctx.dialogues.get(id)?.dlg).length > 0);
      if (hit) ctx.errors.push(`maps/${map.id}.json：${kind}「${o.id}」直接開打的遭遇「${o.battle}」，勝利後的對話連同接續不可以有 chapter_end（對話「${hit}」；不知道在哪一章播）；請改成在對話裡用 battle 開打`);
    }
  }
}

/** 對話裡所有 chapter_end 的值。 */
function dialogueChapterEnds(dlg) {
  const out = [];
  for (const n of arr(dlg?.nodes)) {
    if (!isObj(n)) continue;
    for (const l of [n.effects, ...arr(n.choices).map((c) => (isObj(c) ? c.effects : null))]) for (const e of arr(l)) if (has(e, 'chapter_end')) out.push(e.chapter_end);
  }
  return out;
}

/** 終章 story 的 endings：依序比對，最後一筆沒有 if；id 跨章節唯一（也是 /api/clear 的 ENDINGS 白名單）；結局對話要有該章的 chapter_end。 */
function checkEndings(story, W, ctx) {
  const { errors } = ctx;
  const list = story.endings;
  if (!Array.isArray(list) || list.length === 0) {
    errors.push(`${W}：endings 必須是至少一筆的陣列`);
    return;
  }
  list.forEach((e, i) => {
    if (!isObj(e)) { errors.push(`${W}：endings[${i}] 必須是物件`); return; }
    if (!isStr(e.id) || !ENDING_ID_RE.test(e.id)) errors.push(`${W}：結局 id「${q(e.id)}」格式不合法（必須是 [a-z0-9_]{1,32}，也是 /api/clear 的 ENDINGS 白名單）`);
    else if (ctx.endingIds.has(e.id)) errors.push(`${W}：結局 id「${e.id}」重複（先前出現在 story/${ctx.endingIds.get(e.id)}.json）`);
    else ctx.endingIds.set(e.id, story.id);
    const ew = `${W} 結局「${q(e.id)}」`;
    for (const k of extraKeys(e, ['id', 'title', 'if', 'dialogue', 'bgm'])) errors.push(`${ew}：不認得的欄位「${k}」`);
    checkAudioField(e, 'bgm', ew, errors);
    if (!(typeof e.title === 'string' && e.title.trim() !== '')) errors.push(`${ew}：title 必須是非空字串（結局畫面顯示的結局名稱）`);
    if (e.if !== undefined) checkCond(e.if, ew, ctx);
    const last = i === list.length - 1;
    if (last && e.if !== undefined) errors.push(`${W}：endings 的最後一筆（「${q(e.id)}」）必須沒有 if（保證一定有結局）`);
    if (!last && e.if === undefined) errors.push(`${W}：endings[${i}]（「${q(e.id)}」）沒有 if，後面的結局永遠不會被選到`);
    refDialogue(e.dialogue, ew, 'dialogue', ctx, true);
    const d = isStr(e.dialogue) ? ctx.dialogues.get(e.dialogue)?.dlg : undefined;
    if (d && !dialogueChapterEnds(d).includes(story.id)) errors.push(`${ew}：結局對話「${e.dialogue}」必須有 { "chapter_end": "${story.id}" }（結局對話的最後進入第一部完結畫面）`);
  });
}

// ---------- 免費可達性（fallback 檢查） ----------

const fallbackItemOf = (lock) => {
  const m = isObj(lock) && typeof lock.fallback === 'string' ? /^item:(.+)$/.exec(lock.fallback) : null;
  return m ? m[1] : null;
};

/**
 * 在「免費世界」裡，條件有沒有可能成立（保守的靜態判斷）。
 * 免費世界＝殘響 0；譜系只有「已證明能免費喝下」的（第二階段才有）；flags／items 是目前已證明能免費取得的集合。
 * - flag／item：在集合裡才可能成立。
 * - echo_gte：值 ≤ 0 才成立（殘響 0）；lineage／rank_lte：已喝下的譜系／階位才成立。
 * - lineage_start／lineage_learned：已喝下的譜系才成立（不分起點與先後）。
 * - in_party：主角，或已證明能免費加入的隊友；ammo_gte：值 ≤ 0，或已證明能免費拿到子彈。
 * - not_flag／not：一律視為可能成立（避免誤報；旗標可能根本沒設）。
 * - any：任一子條件可能成立；all：每個子條件都可能成立。
 * 寫法不合法的條件當作不成立（另有檢查會報錯）。
 */
function maybeTrue(cond, world) {
  if (!isObj(cond)) return false;
  const keys = Object.keys(cond);
  if (keys.length !== 1) return false;
  const [k] = keys;
  const v = cond[k];
  switch (k) {
    case 'flag': return world.flags.has(v);
    case 'item': return world.items.has(v);
    case 'not_flag': return !(world.sure && world.sure.has(v)); // 跨部交接之後 part_begun:* 一定成立
    case 'not': return !(world.sure && isObj(v) && Object.keys(v).length === 1 && isStr(v.flag) && world.sure.has(v.flag)); // 交接之後 part_begun:* 一定成立
    case 'echo_gte': return typeof v === 'number' && v <= 0;
    case 'lineage': return world.lineages.has(v);
    // 起始譜系、學過的譜系：合併的世界分不出起點與先後，已取得的譜系都當作可能成立（偏寬，不會誤報）
    case 'lineage_start': return world.lineages.has(v);
    case 'lineage_learned': return world.lineages.has(v);
    case 'rank_lte': return typeof v === 'number' && [...world.lineages.values()].some((r) => r <= v);
    case 'in_party': return v === HERO_ID || world.party.has(v);
    case 'ammo_gte': return typeof v === 'number' && (v <= 0 || world.ammo);
    // M5：共鳴與崩解從 0 起算，只有收集到會增加它們的效果後才可能達到正的門檻
    case 'resonance_gte': return typeof v === 'number' && (v <= 0 || world.resonance);
    case 'collapse_lte': return true;
    case 'collapse_gte': return typeof v === 'number' && (v <= 0 || world.collapse);
    case 'promoted_forced': return Number.isInteger(v) && [...world.lineages.values()].some((r) => r <= v); // 已晉升到 v（硬喝與否都可能）
    case 'can_promote':
      if (isObj(v)) return promotable(world, v.lineage, v.rank) || weavable(world, v.lineage, v.rank);
      return Number.isInteger(v) && [...world.lineages.keys()].some((id) => promotable(world, id, v));
    case 'ending': return true; // 結局由 resolve_ending 判定，任何一個都可能（起點的預設存檔也可能帶著）
    case 'any': return Array.isArray(v) && v.some((c) => maybeTrue(c, world));
    case 'all': return Array.isArray(v) && v.every((c) => maybeTrue(c, world));
    default: return false;
  }
}
const maybe = (cond, world) => cond === undefined || maybeTrue(cond, world);
/**
 * 跨部交接之後「一定不成立」的條件：只認因為一定成立的旗標（part_begun:*）而必定不成立的寫法
 * （not_flag、not { flag }；all 有一個一定不成立、any 全部一定不成立）。其他條件一律當作可能成立（交接之後讀舊旗標的物件照樣要檢查）。
 */
function impossibleAfter(cond, sure) {
  if (!isObj(cond) || !sure || !sure.size) return false;
  const keys = Object.keys(cond);
  if (keys.length !== 1) return false;
  const [k] = keys;
  const v = cond[k];
  if (k === 'not_flag') return sure.has(v);
  if (k === 'not') return isObj(v) && Object.keys(v).length === 1 && isStr(v.flag) && sure.has(v.flag);
  if (k === 'all') return arr(v).some((x) => impossibleAfter(x, sure));
  if (k === 'any') return arr(v).length > 0 && arr(v).every((x) => impossibleAfter(x, sure));
  return false;
}

// defs：譜系定義（ctx.lineages），can_promote／promote 查 potion 用；resonance／collapse：是否已收集到會增加共鳴／崩解的效果。
// lineageFrom：每條譜系是從哪一階起算的（set_lineage＝9 以上全部；交織＝交織的階位），之後的同譜系晉升沿用，不會連帶拿到更低階的標籤。
//   交織另外給新譜系階 9 的探索標籤（入門感官：執行時只給起點不是讀痕者的存檔；合併的世界分不出起點，一律給，偏寬、不會誤報）。
// lineageEntry：取得這條譜系時的階位（最保守的情況：之後的晉升都沒喝）；跨部交接之後檢查晉升材料用
const newWorld = (ctx) => ({ flags: new Set(), items: new Set(), party: new Set(), ammo: false, lineages: new Map(), lineageFrom: new Map(), lineageEntry: new Map(), tags: new Set(), defs: ctx.lineages, resonance: false, collapse: false });
const cloneWorld = (w) => ({ sure: new Set(w.sure ?? []), flags: new Set(w.flags), items: new Set(w.items), party: new Set(w.party), ammo: w.ammo, lineages: new Map(w.lineages), lineageFrom: new Map(w.lineageFrom), lineageEntry: new Map(w.lineageEntry ?? []), tags: new Set(w.tags), defs: w.defs, resonance: w.resonance, collapse: w.collapse });

/** 免費世界裡，譜系 id 有沒有可能晉升到 rank：已達到 rank＋1（或更高階）、目標階位存在、potion 材料都已能免費取得。 */
function promotable(world, id, rank) {
  const cur = world.lineages.get(id);
  if (cur === undefined || cur > rank + 1) return false;
  const target = arr(world.defs.get(id)?.ranks).find((r) => isObj(r) && r.rank === rank);
  if (!target) return false;
  return arr(isObj(target.potion) ? target.potion.materials : []).every((m) => isObj(m) && world.items.has(m.item));
}

/**
 * 免費世界裡，能不能交織到 targetId 的 rank：已有其他譜系達到 rank＋1（或更高階）、它的 weave_at 含 rank、同一源流、
 * 目標階位存在、目標 potion 的材料都已能免費取得。
 */
function weavable(world, targetId, rank) {
  const to = world.defs.get(targetId);
  const target = arr(to?.ranks).find((r) => isObj(r) && r.rank === rank);
  if (!target || !isStr(to.source)) return false;
  const from = [...world.lineages.entries()].some(([id, cur]) => {
    const d = world.defs.get(id);
    return id !== targetId && cur <= rank + 1 && d?.source === to.source && arr(d.weave_at).includes(rank);
  });
  return from && arr(isObj(target.potion) ? target.potion.materials : []).every((m) => isObj(m) && world.items.has(m.item));
}

/**
 * 喝下 { id, rank }：記下譜系與階位，並加入已達到階位的 field 標籤。回傳是否有變化。
 * g.from（選填）：交織時新譜系只從交織的階位開始（只加 rank ≤ from 的標籤，不會連帶拿到新譜系 8、7 的標籤）；
 * 另外加新譜系階 9 的標籤（入門感官，見 lineageFrom 的說明）。
 */
/**
 * 世界裡有沒有「非讀痕者的起點」而且和 source 同源流：set_lineage 或起點存檔取得（lineageFrom 是 Infinity）、不是讀痕者的譜系。
 * 執行時入門感官只給起點不是讀痕者的存檔；全部從讀痕者起步的資料（目前的公開資料）交織時一律不給，和執行時一致。
 * 有非讀痕者起點時，合併的世界分不出這次交織是哪個起點，一律給（偏寬）。
 */
function entryStartIn(world, source) {
  if (!isStr(source)) return false;
  return [...world.lineageFrom].some(([id, f]) => f === Infinity && id !== TRACE_LINEAGE && world.defs.get(id)?.source === source);
}

function grantLineage(world, g, ctx) {
  const def = ctx.lineages.get(g.id);
  if (!def || !Number.isInteger(g.rank)) return false;
  let changed = false;
  const cur = world.lineages.get(g.id);
  const entry = world.lineageEntry?.get(g.id);
  if (world.lineageEntry && (cur === undefined || (!g.promote && (entry === undefined || g.rank > entry)))) world.lineageEntry.set(g.id, cur === undefined ? g.rank : Math.max(entry ?? g.rank, g.rank));
  if (cur === undefined || g.rank < cur) { world.lineages.set(g.id, g.rank); changed = true; }
  // g.from：交織時是交織的階位；同譜系晉升沿用這條譜系起算的階位；set_lineage（沒有 from、也不是晉升）是 9 以上全部
  const from = Number.isInteger(g.from) ? g.from : (g.promote ? (world.lineageFrom.get(g.id) ?? Infinity) : Infinity);
  const prevFrom = world.lineageFrom.get(g.id);
  if (prevFrom === undefined || from > prevFrom) { world.lineageFrom.set(g.id, from); changed = true; }
  // 交織：另外給階 9 的入門標籤，但只在世界裡有同源流、非讀痕者的起點時（執行時讀痕者起點交織不給，見 entryStartIn）
  const woven = Number.isInteger(g.from) && entryStartIn(world, def.source);
  for (const r of arr(def.ranks)) {
    if (!isObj(r) || !Number.isInteger(r.rank) || !((r.rank >= g.rank && r.rank <= from) || (woven && r.rank === FIRST_RANK))) continue;
    for (const t of arr(r.field)) if (isStr(t) && !world.tags.has(t)) { world.tags.add(t); changed = true; }
  }
  return changed;
}

/**
 * 調查鍵在這個世界裡能不能用（物件的 echo 對話算不算入口）：有 trace（讀痕者，或交織成讀痕者的入門感官），
 * 或某條已取得的譜系階 9 有探索標籤而且已經拿到（沒學過讀痕者的調查鍵用目前譜系的入門標籤，免費）。
 */
const keyUsable = (world, ctx) => world.tags.has(ECHO_TAG)
  || [...world.lineages.keys()].some((id) => { const t = entryFieldTag(ctx.lineages.get(id)); return t !== undefined && world.tags.has(t); });

/**
 * 免費可達性（explore）每一輪重來時，各種效果要不要再算一次：
 * - 'once'：收過一次就夠。再收一次一定沒有作用——只往世界、地圖、入口加固定的東西，或 explore 根本不看它。
 * - 'dest'：同 'once'，但目的地是含 begin_part 的開場時每輪都要算（目的地圖算不算這一段，看當時交接過了沒）。
 * - 'each'：每輪都要算。結果看當時的世界（材料、條件、譜系）、會打遭遇，或同一輪裡執行的先後有差別。
 * 沒列在這裡的一律當成 'each'：忘了歸類只會變慢，不會漏算。拿不準就寫 'each'。
 */
export const EFFECT_REPEAT = Object.freeze({
  set_flag: 'once', give_item: 'once', join_party: 'once', set_party: 'once', give_ammo: 'once', resonance: 'once', collapse: 'once',
  enter_dream: 'once', wake: 'once',
  clear_flag: 'once', take_item: 'once', leave_party: 'once', use_echo: 'once', clear_echo: 'once', heal_party: 'once', promote_ally: 'once', open_chat: 'once', mark_playtime_base: 'once', // explore 不看
  goto: 'dest', chapter_end: 'dest',
  battle: 'each', open_trade: 'each', promote: 'each', set_lineage: 'each', ensure_rank: 'each', resolve_ending: 'each', begin_part: 'each',
});
/** 效果 name 的歸類；沒列的是 'each'。 */
export const effectRepeat = (name) => (has(EFFECT_REPEAT, name) ? EFFECT_REPEAT[name] : 'each');
/** 章末 continue 的目的地（預設與 alt） */
const continueDests = (story) => { const c = isObj(story?.end_screen) ? story.end_screen.continue : undefined; return isObj(c) ? [c, ...arr(c.alt).filter(isObj)] : []; };

/** 對話的節點表（id → 節點，重複的 id 取最後一個）；每段對話只建一次，存在 ctx.nodeMaps。 */
function nodesOf(dlg, ctx) {
  let nodes = ctx.nodeMaps.get(dlg);
  if (!nodes) { nodes = new Map(dlg.nodes.filter((n) => isObj(n) && isStr(n.id)).map((n) => [n.id, n])); ctx.nodeMaps.set(dlg, nodes); }
  return nodes;
}

/**
 * 一個階段的不動點：從 startMaps 與 entries（{ dlg, map }：在哪張地圖上播的對話）出發，反覆擴張直到不再變化。
 * - 入口：entries；可達地圖的 on_enter、if 可能成立的觸發點（dialogue 與 battle）、有 requires 的出口 blocked、
 *   可見（if 可能成立）物件的 look、battle 與 lock.locked；lock 的 on_item 只有在「fallback 道具已在集合中」時才算，
 *   同時把 lock.flag 加入旗標集合。
 * - lineageActive（喝下靈劑之後的階段）：world.tags 裡的標籤可以免費解開 solvable_by 含該標籤的 lock（走 on_tag），
 *   調查鍵能用時（keyUsable：有 trace，或已取得的譜系的入門標籤）物件的【殘響】對話也免費。
 * - 出口 requires 可能成立 → 目的地圖可達；goto、chapter_end 對應章節的 end_screen.continue → 目的地圖可達，其 dialogue 在該地圖播放。
 * - 遭遇（battle 效果、物件／觸發點的 battle）假設打得贏：on_win.effects 與 on_win.dialogue 算入（在觸發它的地圖播放）。
 *   戰鬥中 phases 的 dialogue 不算（不保證會觸發）。
 * - 對話內沿 next／branches／choices 走；branch／choice 的 if 要可能成立才走；帶 use_echo 的節點或選項不往下走、不算它的效果。
 * - 收集 set_flag／give_item／join_party／set_party／give_ammo；set_lineage 記成 grant（第一階段不生效，第二階段立即生效）。
 * 物件 echo（第一階段）與 lock.on_tag（沒有對應的免費標籤時）不算入口；沒人引用的孤兒對話不算。
 *
 * 每一輪都從頭走全部的入口，直到一整輪沒有變化。世界只增不減，條件只會從不成立變成可能成立，所以同一段對話在同一張地圖上重走時，
 * 只要上次不成立的條件現在還是不成立，走的路就完全一樣，途中大部分的效果也早就收過（再收一次沒有作用）。
 * 所以走過一次就依序記下「不成立的條件」與「每一輪都要再算一次的效果」（log），之後照著 log 重來（replay），不必再走一遍節點；
 * 途中某個條件變成可能成立時才從頭重走，而且在那個條件之前只走路、不收效果（replay 已經照順序算過），
 * 結果和每一輪都重走完全相同（包括加入的先後順序，錯誤清單的順序靠它）。
 */
function explore(ctx, { world, startMaps, entries, lineageActive, tradeDefs = null, ensureIds = null }) {
  const maps = new Set(startMaps.filter((m) => ctx.maps.has(m)));
  const ents = [];
  const entKeys = new Set();
  const grants = [];
  const grantKeys = new Set();
  const crossings = []; // 跨部交接：走到還沒執行過的 begin_part 就停下，記下邊界（下一段從這裡接著走）
  const crossKeys = new Set();
  const costly = (effects) => arr(effects).some((e) => has(e, 'use_echo'));
  let changed = true;
  let version = 0; // 世界每變一次加 1：沒變過就不必重新判斷條件
  const touch = () => { changed = true; version += 1; };
  const addEntry = (dlg, map, resume = null) => {
    const key = `${dlg}@${map}${resume ? `#${resume.node}` : ''}`;
    if (!isStr(dlg) || entKeys.has(key)) return;
    entKeys.add(key);
    ents.push({ dlg, map, resume });
    touch();
  };
  for (const e of entries) addEntry(e.dlg, e.map, e.resume ?? null);
  /** 節點效果裡第一個還沒執行過（這個世界沒有 part_begun 記號）的 begin_part 的位置；沒有回 -1 */
  const bpIndex = (effects) => arr(effects).findIndex((e) => isObj(e) && has(e, 'begin_part') && isObj(e.begin_part) && isStr(e.begin_part.id) && !world.flags.has(partBegunFlag(e.begin_part.id)));
  /** 對話含還沒執行過的 begin_part（接續到這段對話時，目的地圖屬於下一段，這一段不加入） */
  const pendingBp = (dlgId) => arr(ctx.bpByDialogue?.get(dlgId)).some((id) => !world.flags.has(partBegunFlag(id)));
  const addMap = (id) => { if (ctx.maps.has(id) && !maps.has(id)) { maps.add(id); touch(); } };
  const addFlag = (f) => { if (isStr(f) && !world.flags.has(f)) { world.flags.add(f); touch(); } };
  const addDest = (d) => {
    if (!isObj(d) || !isStr(d.map) || !ctx.maps.has(d.map)) return;
    if (!(d.dialogue !== undefined && pendingBp(d.dialogue))) addMap(d.map);
    if (d.dialogue !== undefined) addEntry(d.dialogue, d.map);
  };

  let walked;
  let encWalked;
  const records = new Map(); // 走過的對話 → { dlg, map, idx, log, version（log 裡的條件都確認過不成立的那個世界；−1＝要重新判斷） }
  let log = null; // 目前走的對話的 log；null＝不記
  /** goto、chapter_end 的目的地 */
  const destsOf = (k, v) => (k === 'goto' ? [v] : continueDests(ctx.storyById.get(v))).filter(isObj);
  /** 這個效果每一輪都要再算一次嗎（見 EFFECT_REPEAT） */
  const recollect = (e) => Object.keys(e).some((k) => {
    const rule = effectRepeat(k);
    return rule === 'dest' ? destsOf(k, e[k]).some((d) => ctx.bpByDialogue.has(d.dialogue)) : rule !== 'once';
  });
  const collect = (effects, mapCtx, dlgId) => {
    for (const e of arr(effects)) {
      if (!isObj(e)) continue;
      if (log && recollect(e)) log.push({ effect: e, dlgId });
      if (has(e, 'give_item') && isStr(e.give_item) && !world.items.has(e.give_item)) { world.items.add(e.give_item); touch(); }
      if (has(e, 'set_flag')) addFlag(e.set_flag);
      if (has(e, 'join_party') && isStr(e.join_party) && !world.party.has(e.join_party)) { world.party.add(e.join_party); touch(); }
      // M8：一次換整隊的隊友也可能在隊上（只加不刪，同離隊不移除的保守模型）
      for (const id of has(e, 'set_party') ? arr(e.set_party) : []) if (isStr(id) && !world.party.has(id)) { world.party.add(id); touch(); }
      if (has(e, 'give_ammo') && !world.ammo) { world.ammo = true; touch(); }
      if (has(e, 'resonance') && !world.resonance) { world.resonance = true; touch(); }
      if (has(e, 'collapse') && typeof e.collapse === 'number' && e.collapse > 0 && !world.collapse) { world.collapse = true; touch(); }
      // M5 晉升：喝下靈劑之後的階段，材料都能免費取得時才算晉升（新階位的 field 標籤隨之免費）；硬喝會增加崩解
      const weave = isObj(e.promote) && e.promote.weave === true;
      if (has(e, 'promote') && isObj(e.promote) && lineageActive
        && (weave ? weavable(world, e.promote.lineage, e.promote.rank) : promotable(world, e.promote.lineage, e.promote.rank))) {
        // 交織：新譜系只從交織的階位開始（from＝rank）；同譜系晉升：沿用這條譜系起算的階位（lineageFrom）
        if (grantLineage(world, { id: e.promote.lineage, rank: e.promote.rank, from: weave ? e.promote.rank : undefined, promote: true }, ctx)) touch();
        const fc = arr(ctx.lineages.get(e.promote.lineage)?.ranks).find((r) => isObj(r) && r.rank === e.promote.rank)?.potion?.forced_collapse;
        if (typeof fc === 'number' && fc > 0 && !world.collapse) { world.collapse = true; touch(); }
      }
      // M5 交換：開啟交換介面後，if 可能成立、give 都能免費取得的交換，get 也算免費取得
      if (has(e, 'open_trade')) {
        for (const t of arr(tradeDefs ? tradeDefs(e.open_trade) : ctx.guests.get(e.open_trade)?.defs).flatMap((d) => arr(d.guest.trades))) { // 各章的交換表都算（跨部交接時只算這一段用得到的定義）
          if (!isObj(t) || !maybe(t.if, world) || !arr(t.give).every((g) => isObj(g) && world.items.has(g.item))) continue;
          for (const g of arr(t.get)) if (isObj(g) && isStr(g.item) && !world.items.has(g.item)) { world.items.add(g.item); touch(); }
        }
      }
      if (has(e, 'set_lineage') && isObj(e.set_lineage)) {
        const g = { id: e.set_lineage.id, rank: e.set_lineage.rank, map: mapCtx, dlg: dlgId };
        const key = `${g.id}:${g.rank}@${g.map}:${g.dlg}`;
        if (!grantKeys.has(key)) { grantKeys.add(key); grants.push(g); }
        if (lineageActive && grantLineage(world, g, ctx)) touch();
      }
      // 防禦性補階：目前的每條譜系補到 v（保證的階位：之後的晉升材料從這一階起算）
      if (has(e, 'ensure_rank') && Number.isInteger(e.ensure_rank) && lineageActive) {
        for (const id of [...world.lineages.keys()].filter((x) => !ensureIds || ensureIds.has(x))) { // 只補交接時已有的譜系（之後才取得的不算）
          if (grantLineage(world, { id, rank: e.ensure_rank, promote: true }, ctx)) touch();
          const en = world.lineageEntry.get(id);
          if (en === undefined || en > e.ensure_rank) world.lineageEntry.set(id, e.ensure_rank);
        }
      }
      if (has(e, 'goto')) addDest(e.goto);
      // 鐘塔之夢：入夢的目的地可達；醒來後播的對話也是入口（M5 的交換在夢境裡，必須算進來）
      if (has(e, 'enter_dream') && isObj(e.enter_dream)) addMap(e.enter_dream.map);
      if (has(e, 'wake') && isObj(e.wake) && isStr(e.wake.dialogue)) addEntry(e.wake.dialogue, mapCtx);
      // 判定結局：每個 if 可能成立的結局對話都可能播（在同一張地圖），結局對話裡的 chapter_end 再接到 continue
      if (has(e, 'resolve_ending') && e.resolve_ending === true) {
        // 只有對話所在那一章的 endings（resolve_ending 判定的是這一章的結局）
        const own = ctx.storyById.get(ctx.dialogueStory?.get(dlgId));
        for (const en of arr(own?.endings)) if (isObj(en) && isStr(en.dialogue) && maybe(en.if, world)) addEntry(en.dialogue, mapCtx);
      }
      if (has(e, 'chapter_end')) {
        const story = ctx.storyById.get(e.chapter_end);
        if (isObj(story?.end_screen)) {
          addDest(story.end_screen.continue);
          for (const a of arr(story.end_screen.continue?.alt)) addDest(a); // 依條件分流的目的地都可能到
        }
      }
      if (has(e, 'battle')) walkEncounter(e.battle, mapCtx);
    }
  };
  const walkEncounter = (id, mapCtx) => {
    const enc = isStr(id) ? ctx.encounters.get(id) : undefined;
    const key = `${id}@${mapCtx}`;
    if (!enc || encWalked.has(key)) return;
    encWalked.add(key);
    // M5：敵人的技能會增加崩解 → collapse_gte 可能成立
    if (!world.collapse && arr(enc.enemies).some((eid) => arr(ctx.enemies.get(eid)?.skills).some((sid) => arr(ctx.skills.get(sid)?.effects)
      .some((x) => isObj(x) && x.type === 'collapse' && typeof x.amount === 'number' && x.amount > 0)))) { world.collapse = true; touch(); }
    const onWin = isObj(enc.on_win) ? enc.on_win : {};
    const outer = log;
    log = null; // 遭遇每一輪都會重走，它的效果不記進外層對話的 log
    collect(onWin.effects, mapCtx, isStr(onWin.dialogue) ? onWin.dialogue : null);
    walk(onWin.dialogue, mapCtx);
    log = outer;
  };
  /**
   * 照 rec 的 log 重來。回傳 -1＝做完了，和重走一遍相同；否則是 log 的位置：那個條件現在可能成立了，要從頭重走
   * （在它之前的條件照樣不成立、效果已經在這裡算過）。
   */
  const replay = (rec) => {
    const from = version;
    for (let i = 0; i < rec.log.length; i += 1) {
      const x = rec.log[i];
      if (x.effect) collect([x.effect], rec.map, x.dlgId);
      else if (version !== rec.version && maybeTrue(x.cond, world)) return i;
    }
    rec.version = version === from ? version : -1;
    return -1;
  };
  // resume＝{ node, idx }：從某個節點的第 idx 個效果之後接著走（跨部交接的下一段，從 begin_part 之後開始）
  const walk = (id, mapCtx, resume = null) => {
    const dlg = isStr(id) ? ctx.dialogues.get(id)?.dlg : undefined;
    const key = `${id}@${mapCtx}${resume ? `#${resume.node}` : ''}`;
    if (!dlg || !Array.isArray(dlg.nodes) || walked.has(key)) return;
    walked.add(key);
    if (ctx.bpByDialogue.has(id)) { walkNodes(dlg, id, mapCtx, resume); return; } // 含 begin_part：停在哪裡看當時交接過了沒，每一輪都重走
    let rec = records.get(key);
    let redo = [];
    if (rec && rec.dlg === dlg && rec.map === mapCtx && rec.idx === resume?.idx) {
      const at = replay(rec);
      if (at < 0) return;
      redo = rec.log.slice(0, at + 1);
    }
    const from = version;
    const outer = log;
    log = redo.slice(0, -1);
    rec = { dlg, map: mapCtx, idx: resume?.idx, log, version: -1 };
    records.set(key, rec);
    walkNodes(dlg, id, mapCtx, resume, redo.filter((x) => !x.effect).map((x) => x.cond));
    log = outer;
    if (!redo.length && version === from) rec.version = version;
  };
  // redo：重走時，依序是 replay 判斷過不成立的條件；最後一個現在可能成立。走到最後一個之前只走路，不判斷、不收效果
  const walkNodes = (dlg, id, mapCtx, resume, redo = []) => {
    const nodes = nodesOf(dlg, ctx);
    let used = 0;
    const gather = (effects) => { if (used >= redo.length) collect(effects, mapCtx, id); };
    /** 條件可能成立嗎；不成立的記進 log */
    const passes = (cond) => {
      if (cond === undefined) return true;
      if (used < redo.length) {
        if (cond !== redo[used]) return true; // 上次成立的照樣成立
        used += 1;
        return used === redo.length;
      }
      if (maybeTrue(cond, world)) return true;
      log?.push({ cond });
      return false;
    };
    const seen = new Set();
    const stack = [];
    const succ = (n) => {
      if (isStr(n.next)) stack.push(n.next);
      for (const b of arr(n.branches)) if (isObj(b) && isStr(b.next) && passes(b.if)) stack.push(b.next);
      for (const c of arr(n.choices)) {
        if (!isObj(c) || costly(c.effects) || !passes(c.if)) continue;
        gather(c.effects);
        if (isStr(c.next)) stack.push(c.next);
      }
    };
    if (resume) {
      const n = nodes.get(resume.node);
      if (!n) return;
      seen.add(resume.node);
      gather(arr(n.effects).slice(resume.idx + 1));
      succ(n);
    } else stack.push(dlg.start);
    while (stack.length) {
      const nid = stack.pop();
      if (seen.has(nid) || !nodes.has(nid)) continue;
      seen.add(nid);
      const n = nodes.get(nid);
      if (costly(n.effects)) continue;
      const bi = bpIndex(n.effects);
      if (bi >= 0) { // 跨部交接：只收 begin_part 之前的效果，這條路在這裡停下
        collect(n.effects.slice(0, bi), mapCtx, id);
        const bp = n.effects[bi].begin_part;
        const ck = `${bp.id}|${id}|${nid}|${mapCtx}`;
        if (!crossKeys.has(ck)) { crossKeys.add(ck); crossings.push({ bp, dlg: id, node: nid, idx: bi, map: mapCtx }); }
        continue;
      }
      gather(n.effects);
      succ(n);
    }
  };

  while (changed) {
    changed = false;
    walked = new Set();
    encWalked = new Set();
    for (let i = 0; i < ents.length; i++) walk(ents[i].dlg, ents[i].map, ents[i].resume);
    for (const mapId of [...maps]) {
      const map = ctx.maps.get(mapId);
      walk(map.on_enter, mapId);
      for (const t of arr(map.triggers)) {
        if (!isObj(t) || !maybe(t.if, world)) continue;
        walk(t.dialogue, mapId);
        walkEncounter(t.battle, mapId);
      }
      for (const ex of arr(map.exits)) {
        if (!isObj(ex)) continue;
        if (ex.requires !== undefined) walk(ex.blocked, mapId);
        if (maybe(ex.requires, world)) addMap(ex.to);
      }
      for (const obj of arr(map.objects)) {
        if (!isObj(obj) || !maybe(obj.if, world)) continue;
        walk(obj.look, mapId);
        walkEncounter(obj.battle, mapId);
        if (isObj(obj.dream) && isStr(obj.dream.map) && maybe(obj.dream.if, world)) addMap(obj.dream.map); // 入夢選項
        if (lineageActive && keyUsable(world, ctx)) walk(obj.echo, mapId);
        if (!isObj(obj.lock)) continue;
        walk(obj.lock.locked, mapId);
        const fb = fallbackItemOf(obj.lock);
        if (fb !== null && world.items.has(fb)) {
          addFlag(obj.lock.flag);
          walk(obj.lock.on_item, mapId);
        }
        if (lineageActive) {
          for (const tag of arr(obj.lock.solvable_by)) {
            if (!world.tags.has(tag)) continue;
            addFlag(obj.lock.flag);
            if (has(obj.lock.on_tag, tag)) walk(obj.lock.on_tag[tag], mapId);
          }
        }
      }
    }
  }
  const dialogues = new Set([...walked].map((k) => k.split('@')[0])); // 這一段走得到的對話
  return { world, maps, grants, crossings, dialogues };
}

/** 道具有沒有效果（begin_part 照留有效果的消耗品） */
const itemHasEffects = (def) => isObj(def) && (Array.isArray(def.battle_effects) || Array.isArray(def.field_effects));

/** 跨部交接之後的初始世界：旗標只留 keep_flags（加上 part_begun 記號）、道具只留 keep_items 與有效果的；其餘照搬 */
function handoverWorld(w, bp, ctx) {
  const n = cloneWorld(w);
  const keepF = new Set(arr(bp.keep_flags));
  n.flags = new Set([...w.flags].filter((f) => keepF.has(f) || f.startsWith('part_begun:'))); // 前幾部的記號一律保留（同執行時）
  n.flags.add(partBegunFlag(bp.id));
  n.sure = new Set([...n.flags].filter((f) => f.startsWith('part_begun:'))); // 交接之後一定成立的旗標
  const keepI = new Set(arr(bp.keep_items));
  n.items = new Set([...w.items].filter((i) => keepI.has(i) || itemHasEffects(ctx.items.get(i))));
  return n;
}

/** 交接之後的段落用的夢客定義：交接那一章起的定義（執行時往前找最近一份；交接之前的定義不算） */
const defsFrom = (ctx, b) => {
  const next = Math.min(Infinity, ...[...ctx.bpChapter.values()].filter((x) => x > b)); // 下一個交接那一章之前
  return (gid) => arr(ctx.guests.get(gid)?.defs).filter((d) => { const ci = ctx.defChapter(d); return ci >= b && ci < next; });
};

/**
 * 從前一段停下的邊界（crossings）接著跑後面的段落。每個 begin_part id 一段；同一個 id 的邊界（依條件分流的開場）合成一段。
 * 每段從「找到邊界的那一段」的世界交接（不同 id 不會互相疊加）。邊界之後一律算已有譜系（lineageActive）。
 * 回傳 [{ id, items, maps, tags, flags, lineages, dialogues, startFlags, startItems, startEntry, endEntry, setFlags, gainedItems,
 *         beforeFlags, beforeItems, beforeMaps（交接當下的前一個世界） }]。
 */
function segmentsAfter(results, carry, ctx) {
  const segs = [];
  let queue = results.flatMap((r) => r.crossings.map((c) => ({ c, world: carry, maps: new Set(results.flatMap((x) => [...x.maps])) })));
  const done = new Set();
  for (let depth = 0; queue.length && depth < 8; depth++) {
    const { id } = queue[0].c.bp;
    const group = queue.filter((q2) => q2.c.bp.id === id);
    const before = group[0].world;
    const w0 = handoverWorld(before, group[0].c.bp, ctx);
    const start = cloneWorld(w0);
    const b = ctx.bpChapter.get(id) ?? -1;
    const r = explore(ctx, { world: w0, startMaps: [...new Set(group.map((q2) => q2.c.map))], entries: group.map((q2) => ({ dlg: q2.c.dlg, map: q2.c.map, resume: { node: q2.c.node, idx: q2.c.idx } })), lineageActive: true, tradeDefs: defsFrom(ctx, b), ensureIds: new Set(w0.lineages.keys()) });
    segs.push({
      id, items: r.world.items, maps: r.maps, tags: r.world.tags, flags: r.world.flags, lineages: r.world.lineages, dialogues: r.dialogues,
      startFlags: start.flags, startItems: start.items, startEntry: start.lineageEntry, endEntry: r.world.lineageEntry,
      setFlags: new Set([...r.world.flags].filter((f) => !start.flags.has(f))), gainedItems: new Set([...r.world.items].filter((i) => !start.items.has(i))),
      beforeFlags: new Set(before.flags), beforeItems: new Set(before.items), beforeMaps: new Set(group.flatMap((q2) => [...q2.maps])), world: r.world,
      beforeWorld: cloneWorld(before), localMaps: new Set(group.flatMap((q2) => [...(q2.local ?? q2.maps)])), // 交接時的世界；上一部（不累積）到過的地圖
    });
    done.add(id);
    const cumMaps = new Set([...group.flatMap((q2) => [...q2.maps]), ...r.maps]); // 這條線上交接之前到過的所有地圖（跳過一部再回來也算）
    queue = [...queue.filter((q2) => !done.has(q2.c.bp.id)), ...r.crossings.filter((c) => !done.has(c.bp.id)).map((c) => ({ c, world: r.world, maps: cumMaps, local: r.maps }))];
  }
  return segs;
}

/**
 * 兩階段的免費可達性：
 * 1. 喝下靈劑之前（沒有譜系、殘響 0）：從 manifest.start 出發的不動點。記下所有能免費抵達的 set_lineage。
 * 2. 喝下之後：沿用第 1 階段取得的旗標與道具，從「播放 set_lineage 的地圖」重新出發，譜系的 field 標籤免費。
 *    只有第 2 階段還到得了的地圖，lock 才可以用譜系標籤當免費解法（例如喝下讀痕者後的 trace）；
 *    之後回不去的地圖（例如序章）仍必須有免費 fallback。
 */
function analyzeFree(bundle, ctx) {
  ctx.storyById = new Map(arr(bundle.story).filter((s) => isObj(s) && isStr(s.id)).map((s) => [s.id, s]));
  // 對話 id → 所在章節（resolve_ending 只判定這一章的結局）
  ctx.dialogueStory = new Map([...ctx.storyById.values()].flatMap((s) => arr(s.dialogues).filter((d) => isObj(d) && isStr(d.id)).map((d) => [d.id, s.id])));
  // 跨部交接：對話 id → 對話裡 begin_part 的 id
  ctx.bpByDialogue = new Map();
  for (const { dlg } of ctx.dialogues.values()) for (const n of arr(dlg.nodes)) for (const e of arr(isObj(n) ? n.effects : undefined)) {
    if (isObj(e) && isObj(e.begin_part) && isStr(e.begin_part.id)) ctx.bpByDialogue.set(dlg.id, [...arr(ctx.bpByDialogue.get(dlg.id)), e.begin_part.id]);
  }
  const cutAt = (dlg) => isStr(dlg) && ctx.bpByDialogue.has(dlg); // 起點的開場對話含 begin_part：起點地圖屬於下一段
  // 章節的順序（manifest.chapters）；begin_part id → 交接那一章；夢客定義所在的章節
  const chapters = arr(bundle.manifest?.chapters);
  ctx.chIdx = (sid) => chapters.indexOf(sid);
  ctx.defChapter = (d) => ctx.chIdx(String(d.file).replace(/^story\//, '').replace(/\.json$/, ''));
  // 交接那一章＝開場進入的章節：章末 continue 的下一章、起點的章節（開場對話放在哪個檔案不算）
  const enteredOf = new Map();
  const noteEnter = (dlgId, ci) => { if (isStr(dlgId) && ci >= 0) enteredOf.set(dlgId, Math.min(enteredOf.get(dlgId) ?? Infinity, ci)); };
  for (const st of arr(bundle.story)) {
    const c = isObj(st) && isObj(st.end_screen) ? st.end_screen.continue : undefined;
    if (!isObj(c)) continue;
    const ci = ctx.chIdx(st.id);
    for (const d of [c, ...arr(c.alt)]) if (isObj(d) && ci >= 0) noteEnter(d.dialogue, ci + 1);
  }
  for (const a of arr(bundle.manifest?.alt_starts)) if (isObj(a)) noteEnter(a.dialogue, ctx.chIdx(a.chapter));
  ctx.bpChapter = new Map();
  for (const [dlgId, ids] of ctx.bpByDialogue) {
    const ci = enteredOf.get(dlgId) ?? ctx.chIdx(ctx.dialogues.get(dlgId)?.story);
    for (const id of ids) if (ci >= 0 && (!ctx.bpChapter.has(id) || ci < ctx.bpChapter.get(id))) ctx.bpChapter.set(id, ci);
  }
  const firstB = ctx.bpChapter.size ? Math.min(...ctx.bpChapter.values()) : Infinity;
  // 第一段（主線）只算交接那一章之前的夢客定義
  const beforeDefs = Number.isFinite(firstB) ? (gid) => arr(ctx.guests.get(gid)?.defs).filter((d) => ctx.defChapter(d) < firstB) : null;
  const start = isObj(bundle.manifest) && isObj(bundle.manifest.start) ? bundle.manifest.start : {};
  const s1 = explore(ctx, { world: newWorld(ctx), startMaps: cutAt(start.dialogue) ? [] : [start.map], entries: [{ dlg: start.dialogue, map: start.map }], lineageActive: false, tradeDefs: beforeDefs });
  let s2 = null;
  if (s1.grants.length) {
    const world = cloneWorld(s1.world);
    for (const g of s1.grants) grantLineage(world, g, ctx);
    s2 = explore(ctx, {
      world,
      startMaps: s1.grants.filter((g) => !(isStr(g.dlg) && cutAt(g.dlg))).map((g) => g.map), // 開場對話（含 begin_part）裡的 grant：地圖屬於下一段
      entries: s1.grants.filter((g) => isStr(g.dlg)).map((g) => ({ dlg: g.dlg, map: g.map })),
      lineageActive: true,
      tradeDefs: beforeDefs,
    });
  }
  const out = {
    items1: s1.world.items, maps1: s1.maps,
    items2: s2 ? s2.world.items : new Set(), maps2: s2 ? s2.maps : new Set(), tags2: s2 ? s2.world.tags : new Set(),
    flagsBefore: new Set([...s1.world.flags, ...(s2 ? s2.world.flags : [])]), // 第一段（跨部交接之前）設得到的旗標
    // 跨部交接之後的段落（邊界之後一律算已有譜系：喝藥前後兩階段都在邊界停下，取喝藥後的世界）
    segments: segmentsAfter([s1, s2].filter(Boolean), s2 ? s2.world : s1.world, ctx),
  };
  // M8：其他起點（manifest.alt_starts）各自再跑一次，結果另外記（不併進主線：主線要自己拿得到，起點也要自己拿得到）
  out.alts = [];
  for (const [i, a] of arr(bundle.manifest?.alt_starts).entries()) {
    if (!isObj(a) || !isStr(a.map)) continue;
    const st = isObj(a.state) ? a.state : {};
    const world = newWorld(ctx);
    for (const [f, v] of Object.entries(isObj(st.flags) ? st.flags : {})) if (v === true) world.flags.add(f);
    for (const id of Object.keys(isObj(st.items) ? st.items : {})) world.items.add(id);
    for (const id of arr(st.party)) if (isStr(id)) world.party.add(id);
    if (Number.isInteger(st.ammo) && st.ammo > 0) world.ammo = true;
    if (Number.isInteger(st.collapse) && st.collapse > 0) world.collapse = true;
    if (isObj(st.resonance) && Object.values(st.resonance).some((n) => Number.isInteger(n) && n > 0)) world.resonance = true;
    const lineageActive = isObj(st.lineage) && isStr(st.lineage.id);
    if (lineageActive) grantLineage(world, { id: st.lineage.id, rank: st.lineage.rank }, ctx);
    world.sure = new Set(Object.keys(isObj(st.flags) ? st.flags : {}).filter((f) => f.startsWith('part_begun:') && st.flags[f] === true)); // 起點帶的記號一定成立
    // 起點的第一段：起點那一章之後的第一個交接之前的夢客定義
    const ac = ctx.chIdx(a.chapter);
    const nextB = Math.min(Infinity, ...[...ctx.bpChapter.values()].filter((x) => x > ac));
    const altDefs = Number.isFinite(nextB) ? (gid) => arr(ctx.guests.get(gid)?.defs).filter((d) => ctx.defChapter(d) < nextB) : null;
    const r = explore(ctx, { world, startMaps: cutAt(a.dialogue) ? [] : [a.map], entries: isStr(a.dialogue) ? [{ dlg: a.dialogue, map: a.map }] : [], lineageActive, tradeDefs: altDefs });
    out.alts.push({ sure: world.sure, from: ac, label: `manifest.json：alt_starts[${i}]（${a.id}）`, items: r.world.items, maps: r.maps, tags: r.world.tags, lineages: r.world.lineages, flags: r.world.flags, segments: segmentsAfter([r], r.world, ctx) });
    for (const f of r.world.flags) out.flagsBefore.add(f);
  }
  return out;
}

/**
 * lock 是否「不花殘響就保證解得開」：
 * - fallback 道具在喝下靈劑之前就能免費取得；或
 * - lock 所在地圖在喝下之後仍到得了，而且（solvable_by 含已免費的譜系標籤，或 fallback 道具在喝下後能免費取得）；或
 * - 地圖完全到不了（另有引用檢查）時，fallback 道具在任一階段能免費取得。
 */
function freelySolvable(lock, item, mapId, free) {
  if (free.items1.has(item)) return true;
  if (free.maps2.has(mapId)) return arr(lock.solvable_by).some((t) => free.tags2.has(t)) || free.items2.has(item);
  return !free.maps1.has(mapId) && free.items2.has(item);
}

// ---------- 跨部交接（M9） ----------

const PENDING_EFFECTS = ['goto', 'battle', 'enter_dream', 'wake', 'open_chat', 'open_trade', 'resolve_ending']; // 對話結束後才處理的效果
// 會寫進 state.pending 的效果：上面那些，加上 promote（成功寫 promoted、失敗寫 promote_failed，失敗時畫面播一段說明對話）
const PENDING_WRITERS = [...PENDING_EFFECTS, 'promote'];

/**
 * begin_part 的位置與交接前後的一致性（DATA-FORMAT「跨部交接」）：
 * 1. 同一個 id 只能用在同一章章末的開場分流（與起點）；同一段對話只能一次；保留清單要一致；同一個章末的開場分流要用同一個 id。
 * 2. 含 begin_part 的對話只能被開場（章末 continue／continue.alt、起點）引用；在每條路徑上、之後不可以繞回前面；
 *    begin_part 之前不可以放對話結束後才處理的效果（goto、battle 等：實際上在交接之後才執行）；開場地圖不可以有 on_enter（在交接之前就播了）。
 * 3. 起點的開場對話含 begin_part 時，起點預設的旗標要都在 keep_flags 裡。
 * 4. keep_flags 在交接當下的世界裡完全沒被設過 → 打錯字。
 * 5. 交接之後（這一段走得到的對話與地圖、交接那一章起的劇情）讀到前一部的旗標或道具，但交接時已經清掉。
 * 6. 交接前後兩段都到得了的地圖不可以有 on_enter 或 once 觸發點（交接會清掉 enter:、trigger: 旗標，會再播一次）。
 * 7. 夢客照執行時的規則（從目前章節往前找最近一份定義）：交接之後用到時找到的是交接之前的定義 → 要重新定義。
 * 8. 交接之後的 once 交換 id 不可以和交接之前的重複（trade: 旗標會被清掉）。
 */
function checkPartHandover(bundle, ctx) {
  const { errors, free } = ctx;
  const occ = [];
  for (const [dlgId, { dlg, file, story }] of ctx.dialogues) for (const n of arr(dlg.nodes)) {
    if (!isObj(n)) continue;
    arr(n.effects).forEach((e, idx) => { if (isObj(e) && isObj(e.begin_part) && isStr(e.begin_part.id)) occ.push({ id: e.begin_part.id, bp: e.begin_part, dlg: dlgId, dlgObj: dlg, node: n.id, idx, file, story }); });
  }
  if (!occ.length) { // 沒有任何交接：補階效果放在哪裡都不對
    for (const [dlgId, { dlg, file }] of ctx.dialogues) for (const n of arr(dlg.nodes)) if (isObj(n) && arr(n.effects).some((e) => isObj(e) && has(e, 'ensure_rank'))) errors.push(`${file} 對話「${dlgId}」節點「${n.id}」：ensure_rank 只能放在開場對話 begin_part 之後`);
    return;
  }
  const bpDlgs = new Set(occ.map((o) => o.dlg));
  const setKey = (l) => [...new Set(arr(l))].sort().join('\n');
  const byId = new Map();
  for (const o of occ) byId.set(o.id, [...arr(byId.get(o.id)), o]);
  // 開場：章末 continue／continue.alt（記下屬於哪一章）、起點
  const openingOf = new Map(); // 對話 id → Set（章末所在的章節 id；起點記成 null）
  const noteOpening = (dlgId, sid) => openingOf.set(dlgId, new Set([...(openingOf.get(dlgId) ?? []), sid]));
  const contGroups = []; // [{ story, dests:[{ map, dialogue? }] }]（沒寫 dialogue 的分流也算）
  for (const st of arr(bundle.story)) {
    const c = isObj(st) && isObj(st.end_screen) ? st.end_screen.continue : undefined;
    if (!isObj(c)) continue;
    const dests = [c, ...arr(c.alt)].filter(isObj);
    contGroups.push({ story: st.id, dests });
    for (const d of dests) if (isStr(d.dialogue)) noteOpening(d.dialogue, st.id);
  }
  const startDests = [bundle.manifest?.start, ...arr(bundle.manifest?.alt_starts)].filter((d) => isObj(d) && isStr(d.dialogue));
  for (const d of startDests) noteOpening(d.dialogue, null);
  // 1. 同一個 id：同一章的開場分流、同一段對話一次、保留清單一致
  for (const [id, list] of byId) {
    const dl = list.map((o) => o.dlg);
    if (new Set(dl).size !== dl.length) errors.push(`${list[0].file} 對話「${list[0].dlg}」：begin_part「${id}」在同一段對話裡出現不只一次`);
    const ensureOf = (o) => [...new Set(arr(o.dlgObj.nodes).flatMap((n) => arr(n?.effects)).filter((e) => isObj(e) && Number.isInteger(e.ensure_rank)).map((e) => e.ensure_rank))].sort().join(',');
    if (new Set(list.map(ensureOf)).size > 1) errors.push(`begin_part「${id}」出現在 ${[...new Set(dl)].join('、')}，但 ensure_rank 不一致（${list.map((o) => `${o.dlg}：${ensureOf(o) || '沒有'}`).join('、')}）；同一部的開場分流要用同一個補階（保證的階位才可靠）`);
    if (new Set(list.map((o) => `${setKey(o.bp.keep_flags)}|${setKey(o.bp.keep_items)}`)).size > 1) errors.push(`begin_part「${id}」出現在 ${[...new Set(dl)].join('、')}，但 keep_flags／keep_items 不一致（同一部的開場分流要用同一份保留清單）`);
    const ends = new Set(list.flatMap((o) => [...(openingOf.get(o.dlg) ?? [])]).filter(isStr));
    if (ends.size > 1) errors.push(`begin_part「${id}」用在多章的章末開場（${[...ends].join('、')}）；每一部的交接要用不同的 id（同一個 id 執行過一次之後就不會再清理）`);
  }
  for (const o of occ) {
    const ends = [...(openingOf.get(o.dlg) ?? [])].filter(isStr);
    if (ends.length > 1) errors.push(`${o.file} 對話「${o.dlg}」：含 begin_part 的開場被好多章的章末引用（${ends.join('、')}）；交接會在前一部中途發生`);
  }
  for (const g of contGroups) {
    const ids = g.dests.map((d) => (isStr(d.dialogue) ? arr(ctx.bpByDialogue.get(d.dialogue)).join(',') : ''));
    if (ids.some((x) => x !== '') && new Set(ids).size > 1) errors.push(`story/${g.story}.json：end_screen.continue 的開場分流有的有 begin_part、有的沒有或 id 不同（${g.dests.map((d, i) => `${d.dialogue ?? `（${d.map}，沒有開場對話）`}：${ids[i] || '沒有'}`).join('、')}）；每一條開場都要有開場對話、用同一個 begin_part`);
    for (const d of g.dests) if (ctx.bpByDialogue.has(d.dialogue) && isStr(ctx.maps.get(d.map)?.on_enter)) errors.push(`story/${g.story}.json：開場地圖「${d.map}」有 on_enter；on_enter 在開場對話之前播放，也就是在交接之前（拿到的劇情道具會被清掉），開場地圖不要設 on_enter`);
  }
  for (const d of startDests) if (ctx.bpByDialogue.has(d.dialogue) && isStr(ctx.maps.get(d.map)?.on_enter)) errors.push(`manifest.json：起點的開場地圖「${d.map}」有 on_enter（在交接之前播放），開場地圖不要設 on_enter`);
  // 2. 只被開場引用；每條路徑；不繞回；begin_part 之前不放延後效果
  const otherRefs = new Map();
  const noteRef = (dlgId, where) => { if (bpDlgs.has(dlgId)) otherRefs.set(dlgId, [...arr(otherRefs.get(dlgId)), where]); };
  for (const map of ctx.maps.values()) for (const d of mapDialogueRefs(map)) noteRef(d, `maps/${map.id}.json`);
  for (const enc of ctx.encounters.values()) {
    if (isStr(enc?.on_win?.dialogue)) noteRef(enc.on_win.dialogue, `遭遇「${enc.id}」的 on_win`);
    for (const e of arr(enc?.on_win?.effects)) {
      if (isObj(e) && isObj(e.goto) && isStr(e.goto.dialogue)) noteRef(e.goto.dialogue, `遭遇「${enc.id}」的 on_win goto`);
      if (isObj(e) && isObj(e.wake) && isStr(e.wake.dialogue)) noteRef(e.wake.dialogue, `遭遇「${enc.id}」的 on_win wake`);
    }
  }
  for (const st of arr(bundle.story)) for (const en of arr(st?.endings)) if (isStr(en?.dialogue)) noteRef(en.dialogue, `story/${st.id}.json 的 endings`);
  for (const [, { dlg }] of ctx.dialogues) for (const n of arr(dlg.nodes)) for (const e of [...arr(n?.effects), ...arr(n?.choices).flatMap((c) => arr(c?.effects))]) {
    if (isObj(e) && isObj(e.goto) && isStr(e.goto.dialogue)) noteRef(e.goto.dialogue, `對話「${dlg.id}」的 goto`);
    if (isObj(e) && isObj(e.wake) && isStr(e.wake.dialogue)) noteRef(e.wake.dialogue, `對話「${dlg.id}」的 wake`);
  }
  for (const it of ctx.items.values()) for (const e of arr(it?.field_effects)) if (isObj(e) && isObj(e.goto) && isStr(e.goto.dialogue)) noteRef(e.goto.dialogue, `道具「${it.id}」`);
  for (const o of occ) {
    const where = `${o.file} 對話「${o.dlg}」節點「${o.node}」`;
    if (!openingOf.has(o.dlg)) errors.push(`${where}：begin_part 只能放在每一部的開場對話（章末 continue／continue.alt 或起點指定的對話）`);
    for (const r of arr(otherRefs.get(o.dlg))) errors.push(`${where}：含 begin_part 的開場對話只能從開場進入，不可以被其他地方引用（${r}），否則玩家在前一部中途就會觸發交接`);
    const nodes = new Map(arr(o.dlgObj.nodes).filter((n) => isObj(n) && isStr(n.id)).map((n) => [n.id, n]));
    const succ = (n) => [n?.next, ...arr(n?.branches).map((b) => b?.next), ...arr(n?.choices).map((c) => c?.next)].filter(isStr);
    const before = new Set();
    const st1 = [o.dlgObj.start];
    let leaks = false;
    while (st1.length) {
      const id = st1.pop();
      if (id === o.node || before.has(id)) continue;
      if (id === END) { leaks = true; continue; }
      if (!nodes.has(id)) continue;
      before.add(id);
      st1.push(...succ(nodes.get(id)));
    }
    if (leaks) errors.push(`${where}：開場對話有不經過 begin_part 就結束的路徑（begin_part 要在每條路徑上）`);
    const after = new Set();
    const st2 = succ(nodes.get(o.node));
    while (st2.length) {
      const id = st2.pop();
      if (id === END || after.has(id) || !nodes.has(id)) continue;
      after.add(id);
      st2.push(...succ(nodes.get(id)));
    }
    const back = [...after].filter((id) => before.has(id) || id === o.node);
    if (back.length) errors.push(`${where}：begin_part 之後的節點會繞回前面（${back.join('、')}）`);
    const preEffects = [...[...before].flatMap((nid) => { const n = nodes.get(nid); return [...arr(n?.effects), ...arr(n?.choices).flatMap((c) => arr(c?.effects))]; }), ...arr(nodes.get(o.node)?.effects).slice(0, o.idx)];
    const pend = [...new Set(preEffects.filter(isObj).flatMap((e) => Object.keys(e)).filter((k) => PENDING_EFFECTS.includes(k)))];
    if (pend.length) errors.push(`${where}：begin_part 之前有對話結束後才處理的效果（${pend.join('、')}），實際上會在交接之後才執行；請移到 begin_part 之後`);
    o.before = before;
    o.after = after; // begin_part 之後走得到的節點
  }
  // 防禦性補階：只能放在開場對話 begin_part 之後；每條路徑都要經過某一個補階（可以分路線各放一個），同一段對話的補階值要相同
  for (const [dlgId, { dlg, file }] of ctx.dialogues) {
    const nodes = new Map(arr(dlg.nodes).filter((x) => isObj(x) && isStr(x.id)).map((x) => [x.id, x]));
    const ens = [];
    for (const n of nodes.values()) arr(n.effects).forEach((e, ei) => { if (isObj(e) && has(e, 'ensure_rank')) ens.push({ n, ei, v: e.ensure_rank }); });
    if (!ens.length) continue;
    const o = occ.find((x) => x.dlg === dlgId);
    let ok = true;
    for (const { n, ei } of ens) {
      const afterBp = o && ((n.id === o.node && ei > o.idx) || (o.after ?? new Set()).has(n.id));
      if (!afterBp) { errors.push(`${file} 對話「${dlgId}」節點「${n.id}」：ensure_rank 只能放在開場對話 begin_part 之後`); ok = false; }
    }
    if (!ok) continue;
    if (new Set(ens.map((x) => x.v)).size > 1) { errors.push(`${file} 對話「${dlgId}」：ensure_rank 的值不一致（${[...new Set(ens.map((x) => x.v))].join('、')}）；分路線放多個補階時要補到同一階（保證的階位才可靠）`); continue; }
    if (ens.some((x) => x.n.id === o.node)) continue; // 和 begin_part 同一個節點：一定會執行
    const has_ = new Set(ens.map((x) => x.n.id));
    const succ = (x) => [x?.next, ...arr(x?.branches).map((b) => b?.next), ...arr(x?.choices).map((c) => c?.next)].filter(isStr);
    const st = succ(nodes.get(o.node)); const seen = new Set(); let leak = false;
    while (st.length) { const id = st.pop(); if (has_.has(id) || seen.has(id)) continue; if (id === END) { leak = true; continue; } if (!nodes.has(id)) continue; seen.add(id); st.push(...succ(nodes.get(id))); }
    if (leak) errors.push(`${file} 對話「${dlgId}」：ensure_rank 要在 begin_part 之後的每條路徑上（有路徑不經過任何補階就結束）`);
  }
  // 3. 起點預設的旗標都在 keep_flags 裡
  for (const [i, a] of arr(bundle.manifest?.alt_starts).entries()) {
    if (!isObj(a) || !isStr(a.dialogue)) continue;
    for (const o of occ.filter((x) => x.dlg === a.dialogue)) {
      const keep = new Set(arr(o.bp.keep_flags));
      const extra = Object.keys(isObj(a.state?.flags) ? a.state.flags : {}).filter((f) => !keep.has(f) && !f.startsWith('part_begun:')); // 前幾部的記號一律保留
      if (extra.length) errors.push(`manifest.json：alt_starts[${i}]（${a.id}）：開場對話「${a.dialogue}」有 begin_part，起點預設的旗標 ${extra.join('、')} 不在 keep_flags 裡（會被清掉）`);
      const keepI = new Set(arr(o.bp.keep_items));
      const lost = Object.keys(isObj(a.state?.items) ? a.state.items : {}).filter((it) => !keepI.has(it) && !itemHasEffects(ctx.items.get(it)));
      if (lost.length) errors.push(`manifest.json：alt_starts[${i}]（${a.id}）：開場對話「${a.dialogue}」有 begin_part，起點預設的道具 ${lost.join('、')} 不在 keep_items 裡（沒有效果，會被清掉）`);
    }
  }
  const allSegs = [...arr(free.segments), ...arr(free.alts).flatMap((a) => arr(a.segments))];
  // 起點在交接那一章：開場要經過 begin_part；在那一部更後面的章節：預設存檔要帶 part_begun（否則「交接之後 part_begun 一定成立」不成立）
  for (const [i, a] of arr(bundle.manifest?.alt_starts).entries()) {
    if (!isObj(a)) continue;
    const c = ctx.chIdx(a.chapter);
    for (const [id] of byId) {
      const b = ctx.bpChapter.get(id) ?? Infinity;
      const nb = Math.min(Infinity, ...[...ctx.bpChapter.values()].filter((x) => x > b));
      const has = isObj(a.state?.flags) && a.state.flags[partBegunFlag(id)] === true;
      if (c === b && !has && !arr(ctx.bpByDialogue.get(a.dialogue)).includes(id)) errors.push(`manifest.json：alt_starts[${i}]（${a.id}）從跨部交接那一章開始，開場對話要含 begin_part「${id}」（同章末的開場）`);
      else if (c > b && !has) errors.push(`manifest.json：alt_starts[${i}]（${a.id}）從跨部交接（begin_part「${id}」）之後的章節開始，state.flags 要有「${partBegunFlag(id)}」（交接之後一定成立的記號；之前的每一次交接都要帶）`);
    }
  }
  const altFlagsFor = (dlgIds) => new Set(arr(bundle.manifest?.alt_starts).filter((a) => isObj(a) && dlgIds.has(a.dialogue)).flatMap((a) => Object.keys(isObj(a.state?.flags) ? a.state.flags : {})));
  // 「交接之前可能設過」的旗標與道具（不只免費拿得到的：花殘響的選項、殘響對話、戰鬥階段的對話、條件不一定成立的分支也算）。
  // 依交接的順序串起來：第 k 次交接＝上一次交接那一章到這一章之間設的，加上上一次交接保留下來的（keep 清單或有效果的道具）。
  const AUTO = /^(enter|trigger|trade):/;
  const dlgEffects = (d) => arr(d?.nodes).flatMap((n) => (isObj(n) ? [...arr(n.effects), ...arr(n.choices).flatMap((c) => arr(c?.effects))] : [])).filter(isObj);
  const battlesOf = (effects) => effects.map((e) => e.battle).filter(isStr);
  const mapBattles = (mid) => { const m = ctx.maps.get(mid); return [...arr(m?.objects).map((o2) => o2?.battle), ...arr(m?.triggers).map((t) => t?.battle)].filter(isStr); };
  /** [lo, hi) 章節的對話效果、它們打的遭遇的 on_win、另外給定地圖上的遭遇、給定道具的 field_effects */
  const staticEffects = (lo, hi, maps, items) => {
    const out = [];
    for (const [dId, { dlg, story }] of ctx.dialogues) {
      const ops = occ.filter((o) => o.dlg === dId);
      if (ops.length) { // 開場對話：begin_part 之後的部分算它進入的那一章；之前的部分另外算（屬於交接之前）
        for (const o of ops) {
          const bo = ctx.bpChapter.get(o.id) ?? -1;
          if (bo < lo || bo >= hi) continue;
          const nodes = new Map(arr(dlg.nodes).filter((n) => isObj(n) && isStr(n.id)).map((n) => [n.id, n]));
          for (const nid of o.after ?? []) out.push(...dlgEffects({ nodes: [nodes.get(nid)] }));
          out.push(...arr(nodes.get(o.node)?.effects).slice(o.idx + 1).filter(isObj));
          out.push(...arr(nodes.get(o.node)?.choices).flatMap((c) => arr(c?.effects)).filter(isObj));
        }
        continue;
      }
      const ci = ctx.chIdx(story);
      if (ci >= lo && ci < hi) out.push(...dlgEffects(dlg));
    }
    const encs = new Set([...battlesOf(out), ...[...maps].flatMap(mapBattles)]);
    for (const id of encs) out.push(...arr(ctx.encounters.get(id)?.on_win?.effects).filter(isObj));
    // 道具效果：給定的道具加上這些效果給得到的道具（反覆加到不再增加）
    const its = new Set(items);
    for (const e of out) if (isStr(e.give_item)) its.add(e.give_item);
    const doneIt = new Set();
    for (let more = true; more;) {
      more = false;
      for (const it of [...its]) {
        if (doneIt.has(it)) continue;
        doneIt.add(it);
        for (const e of arr(ctx.items.get(it)?.field_effects).filter(isObj)) { out.push(e); if (isStr(e.give_item) && !its.has(e.give_item)) { its.add(e.give_item); more = true; } }
      }
    }
    return out;
  };
  const nextBoundary = (b) => Math.min(Infinity, ...[...ctx.bpChapter.values()].filter((x) => x > b));
  const prevBoundary = (b) => Math.max(0, ...[...ctx.bpChapter.values()].filter((x) => x < b));
  const chainPossible = new Map(); // id → { flags, items }（交接之前可能有的）
  for (const [id] of [...byId].sort((x, y) => (ctx.bpChapter.get(x[0]) ?? Infinity) - (ctx.bpChapter.get(y[0]) ?? Infinity))) {
    const list = byId.get(id);
    const b = ctx.bpChapter.get(id) ?? Infinity;
    const lo = prevBoundary(b);
    const mine = allSegs.filter((sg) => sg.id === id);
    const beforeMapsAll = new Set(mine.flatMap((sg) => [...sg.beforeMaps]));
    const localMaps = new Set(mine.flatMap((sg) => [...(sg.localMaps ?? sg.beforeMaps)])); // 上一部到過的地圖（鎖的旗標、地圖上的遭遇只算這一部的）
    const freeItems = new Set(mine.flatMap((sg) => [...sg.beforeItems]));
    const eff = Number.isFinite(b) ? staticEffects(lo, b, localMaps, freeItems) : [];
    const roamEff = eff.slice(); // 在地圖上走動時可能發生的（開場前半不算）
    // 開場對話在 begin_part 之前的部分（和交接同一章）
    const preEff = [];
    for (const o of list) {
      const nodes = new Map(arr(o.dlgObj.nodes).filter((n) => isObj(n) && isStr(n.id)).map((n) => [n.id, n]));
      for (const nid of o.before ?? []) { const n = nodes.get(nid); preEff.push(...[...arr(n?.effects), ...arr(n?.choices).flatMap((c) => arr(c?.effects))].filter(isObj)); }
      preEff.push(...arr(nodes.get(o.node)?.effects).slice(0, o.idx).filter(isObj));
    }
    eff.push(...preEff);
    const prevId = [...ctx.bpChapter].filter(([, x]) => x === lo && lo < b).map(([x]) => x)[0];
    const prev = prevId ? chainPossible.get(prevId) : null;
    const prevKeepF = prevId ? new Set(arr(byId.get(prevId)?.[0]?.bp.keep_flags)) : null;
    const prevKeepI = prevId ? new Set(arr(byId.get(prevId)?.[0]?.bp.keep_items)) : null;
    const lockFlags = [...localMaps].flatMap((mid) => arr(ctx.maps.get(mid)?.objects).map((o2) => (isObj(o2) && isObj(o2.lock) ? o2.lock.flag : null))).filter(isStr);
    const inRangeDef = (d) => { const ci = ctx.defChapter(d); return ci >= lo && ci < b; };
    const tradeGets = [...ctx.guests.values()].flatMap((gs) => arr(gs.defs)).filter(inRangeDef).flatMap((d) => arr(d.guest.trades)).flatMap((t) => arr(t?.get)).map((g) => g?.item).filter(isStr);
    const altBefore = arr(bundle.manifest?.alt_starts).filter((a) => isObj(a) && ctx.chIdx(a.chapter) >= lo && ctx.chIdx(a.chapter) < b);
    for (const e of staticEffects(Infinity, Infinity, new Set(), new Set(tradeGets))) eff.push(e); // 交換拿到的道具的效果
    const flags = new Set([...mine.flatMap((sg) => [...sg.beforeFlags]), ...eff.map((e) => e.set_flag).filter(isStr), ...lockFlags,
      ...altBefore.flatMap((a) => Object.keys(isObj(a.state?.flags) ? a.state.flags : {})),
      ...(prev ? [...prev.flags].filter((f) => prevKeepF.has(f)) : [])]);
    const items = new Set([...freeItems, ...eff.map((e) => e.give_item).filter(isStr), ...tradeGets,
      ...altBefore.flatMap((a) => Object.keys(isObj(a.state?.items) ? a.state.items : {})),
      ...(prev ? [...prev.items].filter((it) => prevKeepI.has(it) || itemHasEffects(ctx.items.get(it))) : [])]);
    // 任何更早的章節可能設過的（讀到時判斷是不是舊的：前幾次交接清掉的也算）
    const everEff = Number.isFinite(b) ? staticEffects(0, b, beforeMapsAll, freeItems) : [];
    const ever = { flags: new Set([...flags, ...everEff.map((e) => e.set_flag).filter(isStr)]), items: new Set([...items, ...everEff.map((e) => e.give_item).filter(isStr)]) };
    if (prev) { for (const f of prev.ever.flags) ever.flags.add(f); for (const it of prev.ever.items) ever.items.add(it); }
    // 交接時還可能存在的自動旗標：上一部到過的地圖的 enter:、trigger:，加上上一次交接保留下來的
    // 上一部可能到過的地圖：免費到得了的，加上那一部的效果（含花殘響的選項）goto／enter_dream 的目的地，再沿出口展開
    const reachMaps = new Set(localMaps);
    for (const e of roamEff) for (const d of [e.goto, e.enter_dream]) if (isObj(d) && isStr(d.map) && ctx.maps.has(d.map)) reachMaps.add(d.map);
    for (let more = true; more;) { more = false; for (const mid of [...reachMaps]) for (const ex of arr(ctx.maps.get(mid)?.exits)) if (isObj(ex) && isStr(ex.to) && ctx.maps.has(ex.to) && !reachMaps.has(ex.to)) { reachMaps.add(ex.to); more = true; } }
    const autoKept = new Set([...reachMaps].flatMap((mid) => [`enter:${mid}`, ...arr(ctx.maps.get(mid)?.triggers).filter((t) => isObj(t) && isStr(t.id)).map((t) => `trigger:${mid}:${t.id}`)]));
    if (prev) for (const f of prev.autoKept) if (prevKeepF.has(f)) autoKept.add(f);
    // 只在開場交接前一刻才有的（開場前半設的、從這段開場開始的起點帶的）：交接之前不可能在地圖上出現
    const openDlgs = new Set(list.map((o) => o.dlg));
    const openAlts = arr(bundle.manifest?.alt_starts).filter((a) => isObj(a) && openDlgs.has(a.dialogue));
    const roamFlags = new Set([...roamEff.map((e) => e.set_flag).filter(isStr), ...lockFlags, ...altBefore.flatMap((a) => Object.keys(isObj(a.state?.flags) ? a.state.flags : {})), ...(prev ? [...prev.flags].filter((f) => prevKeepF.has(f)) : [])]); // 免費探索的世界含開場前半，不拿來判斷
    const roamItems = new Set([...roamEff.map((e) => e.give_item).filter(isStr), ...tradeGets, ...altBefore.flatMap((a) => Object.keys(isObj(a.state?.items) ? a.state.items : {})), ...(prev ? [...prev.items] : []), ...freeItems]);
    const openingOnly = {
      flags: new Set([...preEff.map((e) => e.set_flag).filter(isStr), ...openAlts.flatMap((a) => Object.keys(isObj(a.state?.flags) ? a.state.flags : {}))].filter((f) => !roamFlags.has(f))),
      items: new Set([...preEff.map((e) => e.give_item).filter(isStr), ...openAlts.flatMap((a) => Object.keys(isObj(a.state?.items) ? a.state.items : {}))].filter((it) => !roamItems.has(it))),
    };
    chainPossible.set(id, { flags, items, beforeMapsAll, ever, autoKept, openingOnly });
  }
  for (const [id, list] of byId) {
    const mine = allSegs.filter((sg) => sg.id === id);
    const keepF = new Set(arr(list[0].bp.keep_flags));
    const keepI = new Set(arr(list[0].bp.keep_items));
    const b = ctx.bpChapter.get(id) ?? Infinity;
    const nb = nextBoundary(b); // 這個交接的範圍只到下一個交接之前（之後交給下一個交接檢查）
    const { beforeMapsAll, ever, autoKept, openingOnly } = chainPossible.get(id);
    const keptAuto = (f) => keepF.has(f) && autoKept.has(f); // 保留的 enter:、trigger: 只有在交接時還可能存在才算數
    const keptFlag = (f) => keepF.has(f) && beforeFlags.has(f);
    const beforeFlags = new Set([...chainPossible.get(id).flags, ...altFlagsFor(new Set(list.map((o) => o.dlg)))]);
    const beforeItems = new Set(chainPossible.get(id).items);
    for (const f of [...beforeFlags]) if (f.startsWith('part_begun:')) beforeFlags.delete(f); // 前幾部的記號一律保留
    // 4. keep_flags 打錯字
    for (const f of keepF) if (/^(enter|trigger):/.test(f) && !autoKept.has(f)) errors.push(`${list[0].file} 對話「${list[0].dlg}」：begin_part「${id}」的 keep_flags「${f}」在交接時不會存在（上一部沒去過那個地圖，或中間的交接沒有保留）`);
    for (const f of keepF) if (!beforeFlags.has(f) && !f.startsWith('part_begun:') && !AUTO.test(f)) errors.push(`${list[0].file} 對話「${list[0].dlg}」：begin_part「${id}」的 keep_flags「${f}」在交接時從來沒有被設過（打錯字？交接之後才設的旗標不用列）`);
    // 5. 交接之後讀到清掉的舊旗標、舊道具
    // 交接之後設得到的：這一段免費設得到的，加上 [交接那一章, 下一個交接) 的所有效果（含花殘響的、遭遇、這一段拿得到的道具）
    const segMapsAll = new Set(mine.flatMap((sg) => [...sg.maps]));
    const laterTrades = [...ctx.guests.values()].flatMap((gs) => arr(gs.defs)).filter((d) => { const ci = ctx.defChapter(d); return ci >= b && ci < nb; }).flatMap((d) => arr(d.guest.trades)).flatMap((t) => arr(t?.get)).map((g) => g?.item).filter(isStr);
    const laterEff = Number.isFinite(b) ? staticEffects(b, nb, segMapsAll, new Set([...mine.flatMap((sg) => [...sg.items]), ...laterTrades])) : [];
    laterEff.push(...laterTrades.map((it) => ({ give_item: it })));
    for (const o of list) { const n = arr(o.dlgObj.nodes).find((x) => isObj(x) && x.id === o.node); laterEff.push(...arr(n?.effects).slice(o.idx + 1).filter(isObj)); }
    const laterFlags = new Set([...mine.flatMap((sg) => [...sg.setFlags]), ...laterEff.map((e) => e.set_flag).filter(isStr)]);
    const laterItems = new Set([...mine.flatMap((sg) => [...sg.gainedItems]), ...laterEff.map((e) => e.give_item).filter(isStr)]);
    const autoOld = (f) => { // 交接時清掉的自動旗標：前一部的地圖進入、觸發點、once 交換
      if (keepF.has(f)) return false;
      const m = /^(enter|trigger):([^:]+)(?::(.+))?$/.exec(f);
      if (m) {
        if (!beforeMapsAll.has(m[2])) return false;
        if (!mine.some((sg) => sg.maps.has(m[2]))) return true;
        if (m[1] === 'enter') return false; // 交接之後重新進入那張地圖就會再設
        const t = arr(ctx.maps.get(m[2])?.triggers).find((x) => isObj(x) && x.id === m[3]);
        return !(t && t.once === true && mine.some((sg) => !impossibleAfter(t.if, sg.world?.sure))); // 交接之後還可能觸發就會再設
      }
      const t = /^trade:([^:]+):(.+)$/.exec(f);
      return !!t && arr(ctx.guests.get(t[1])?.defs).some((d) => { const ci = ctx.defChapter(d); return ci >= 0 && ci < b && arr(d.guest.trades).some((x) => isObj(x) && x.id === t[2] && x.once === true); });
    };
    // 舊的＝更早的章節可能設過，而且交接之後不會存在（沒有保留下來、交接之後也不會再設）
    const oldFlag = (f) => !f.startsWith('part_begun:') && (AUTO.test(f) ? autoOld(f) : (ever.flags.has(f) || beforeFlags.has(f)) && !laterFlags.has(f) && !(keepF.has(f) && beforeFlags.has(f)));
    const oldItem = (it) => (ever.items.has(it) || beforeItems.has(it)) && !laterItems.has(it) && !(keepI.has(it) && beforeItems.has(it)) && !(itemHasEffects(ctx.items.get(it)) && beforeItems.has(it));
    const seen = new Set();
    const readCond = (cond, where) => {
      for (const f of [...conditionRefs(cond, 'flag'), ...conditionRefs(cond, 'not_flag')]) if (oldFlag(f) && !seen.has(`${where}|${f}`)) { seen.add(`${where}|${f}`); errors.push(`${where}：跨部交接（begin_part「${id}」）之後讀到前一部的旗標「${f}」，但它不在 keep_flags 裡，交接時已經清掉（not_flag 會永遠成立、flag 永遠不成立）`); }
      for (const it of conditionRefs(cond, 'item')) if (oldItem(it) && !seen.has(`${where}|${it}`)) { seen.add(`${where}|${it}`); errors.push(`${where}：跨部交接（begin_part「${id}」）之後讀到前一部的道具「${it}」，但交接時已經清掉（列進 keep_items 或改寫條件）`); }
    };
    // 從這一部開始、帶 part_begun 而不經過開場的起點：預設存檔不可以帶交接時已清掉的旗標、道具
    for (const [i, a] of arr(bundle.manifest?.alt_starts).entries()) {
      if (!isObj(a) || arr(ctx.bpByDialogue.get(a.dialogue)).includes(id)) continue;
      const c = ctx.chIdx(a.chapter);
      if (!(c >= b && c < nb) || a.state?.flags?.[partBegunFlag(id)] !== true) continue;
      const fs = Object.keys(a.state.flags).filter((f) => !f.startsWith('part_begun:') && oldFlag(f));
      const its = Object.keys(isObj(a.state.items) ? a.state.items : {}).filter(oldItem);
      if (fs.length || its.length) errors.push(`manifest.json：alt_starts[${i}]（${a.id}）：預設存檔帶著跨部交接（begin_part「${id}」）時已清掉的${fs.length ? `旗標 ${fs.join('、')}` : ''}${fs.length && its.length ? '、' : ''}${its.length ? `道具 ${its.join('、')}` : ''}（正式玩家不可能有；列進 keep_flags／keep_items 或從預設存檔拿掉）`);
    }
    const inRange = (ci) => ci >= b && ci < nb;
    const dlgScope = new Set(mine.flatMap((sg) => [...sg.dialogues]).filter((dId) => { const ci = ctx.chIdx(ctx.dialogues.get(dId)?.story); return ci < nb; }));
    for (const [dId, { story }] of ctx.dialogues) if (inRange(ctx.chIdx(story))) dlgScope.add(dId);
    // 下一部的開場在 begin_part 之前的讀取：還在這個交接之後（下一個交接之前），由這個交接檢查
    for (const o of occ) {
      if ((ctx.bpChapter.get(o.id) ?? -1) !== nb) continue;
      const nodes = new Map(arr(o.dlgObj.nodes).filter((n) => isObj(n) && isStr(n.id)).map((n) => [n.id, n]));
      for (const nid of o.before ?? []) {
        const n = nodes.get(nid);
        const nw = `${o.file} 對話「${o.dlg}」節點「${nid}」`;
        arr(n?.branches).forEach((x, i) => readCond(x?.if, `${nw} branches[${i}]`));
        arr(n?.choices).forEach((x, i) => readCond(x?.if, `${nw} choices[${i}]`));
      }
    }
    for (const dId of dlgScope) {
      const ent = ctx.dialogues.get(dId);
      if (!ent) continue;
      const skip = list.find((o) => o.dlg === dId)?.before ?? new Set(); // 開場對話 begin_part 之前的讀取不算
      for (const n of arr(ent.dlg.nodes)) {
        if (!isObj(n) || skip.has(n.id)) continue;
        const nw = `${ent.file} 對話「${dId}」節點「${n.id}」`;
        arr(n.branches).forEach((x, i) => readCond(x?.if, `${nw} branches[${i}]`));
        arr(n.choices).forEach((x, i) => readCond(x?.if, `${nw} choices[${i}]`));
      }
    }
    for (const st of arr(bundle.story)) {
      if (!isObj(st) || !inRange(ctx.chIdx(st.id))) continue;
      const W = `story/${st.id}.json`;
      arr(st.endings).forEach((x, i) => readCond(x?.if, `${W} endings[${i}]`));
      arr(st.end_screen?.continue?.alt).forEach((x, i) => readCond(x?.if, `${W} end_screen.continue.alt[${i}]`));
      for (const g of arr(st.guests)) arr(g?.trades).forEach((t, i) => readCond(t?.if, `${W} 夢客「${g?.id}」trades[${i}]`));
    }
    // 進入這個交接的章末 continue.alt：交接之後讀檔修復、醒來位置不合法時會用目前的旗標重新判斷
    for (const g of contGroups) if (g.dests.some((d) => isStr(d.dialogue) && list.some((o) => o.dlg === d.dialogue))) {
      arr(ctx.storyById.get(g.story)?.end_screen?.continue?.alt).forEach((x, i) => readCond(x?.if, `story/${g.story}.json end_screen.continue.alt[${i}]（交接之後讀檔修復時會重新判斷）`));
    }
    const segMaps = new Set(mine.flatMap((sg) => [...sg.maps]));
    for (const mid of segMaps) {
      const map = ctx.maps.get(mid);
      const W = `maps/${mid}.json`;
      const afterOk = (cond) => mine.some((sg) => !impossibleAfter(cond, sg.world?.sure)); // 交接之後一定不會出現的（例如 not_flag part_begun）不檢查
      arr(map?.objects).forEach((o2, i) => { if (!afterOk(o2?.if)) return; readCond(o2?.if, `${W} objects[${i}]`); readCond(o2?.dream?.if, `${W} objects[${i}] dream`); });
      arr(map?.triggers).forEach((t, i) => { if (afterOk(t?.if)) readCond(t?.if, `${W} triggers[${i}]`); });
      arr(map?.exits).forEach((x, i) => { if (afterOk(x?.requires)) readCond(x?.requires, `${W} exits[${i}]`); });
    }
    // 6. 前後兩段都到得了的地圖：on_enter、once 觸發點會再播一次
    for (const mid of segMaps) {
      if (!beforeMapsAll.has(mid)) continue;
      const map = ctx.maps.get(mid);
      // 交接時的世界（譜系、隊伍、子彈也算），旗標與道具加寬成「可能有」
      const roamed = mine.filter((sg) => sg.beforeWorld && sg.beforeMaps.size > 0); // 從這段開場開始的起點沒有在交接之前走動過
      const bw = cloneWorld(roamed[0]?.beforeWorld ?? newWorld(ctx));
      for (const sg of roamed) { for (const [k, v] of sg.beforeWorld.lineages) if (!bw.lineages.has(k) || v < bw.lineages.get(k)) bw.lineages.set(k, v); for (const p of sg.beforeWorld.party) bw.party.add(p); if (sg.beforeWorld.ammo) bw.ammo = true; if (sg.beforeWorld.resonance) bw.resonance = true; }
      bw.sure = new Set();
      for (const f of beforeFlags) if (!openingOnly.flags.has(f)) bw.flags.add(f);
      for (const it of beforeItems) if (!openingOnly.items.has(it)) bw.items.add(it);
      for (const f of openingOnly.flags) bw.flags.delete(f);
      for (const it of openingOnly.items) bw.items.delete(it);
      const afterW = mine.map((sg) => sg.world).filter(Boolean);
      const both = (cond) => maybe(cond, bw) && afterW.some((w) => !impossibleAfter(cond, w.sure)); // 交接之前可能成立、交接之後不是一定不成立，才會重播
      const once = arr(map?.triggers).filter((t) => isObj(t) && t.once === true && both(t.if) && !keptAuto(`trigger:${mid}:${t.id}`)).map((t) => t.id);
      const oe = isStr(map?.on_enter) && !keptAuto(`enter:${mid}`);
      if (oe || once.length) errors.push(`maps/${mid}.json：跨部交接（begin_part「${id}」）前後都到得了，但有${oe ? ' on_enter' : ''}${once.length ? ` once 觸發點（${once.join('、')}）` : ''}；交接會清掉 enter:、trigger: 旗標，交接之後會再播一次（可以列進 keep_flags；跳過一部再回來的地圖，中間每一次交接都要保留）`);
      // 鎖：交接會清掉鎖的旗標，前後都看得到的鎖會重新上鎖、解鎖對話與獎勵再來一次
      const openedBefore = (lk) => { const fb = fallbackItemOf(lk); return arr(lk.solvable_by).some((t) => bw.tags.has(t)) || (fb !== null && (bw.items.has(fb) || ever.items.has(fb))); }; // 交接之前（含更早幾部）就打得開
      const relock = arr(map?.objects).filter((o2) => isObj(o2) && isObj(o2.lock) && isStr(o2.lock.flag) && both(o2.if) && !keptFlag(o2.lock.flag) && openedBefore(o2.lock)).map((o2) => o2.id);
      if (relock.length) errors.push(`maps/${mid}.json：跨部交接（begin_part「${id}」）前後都到得了，但物件 ${relock.join('、')} 的鎖會在交接之後重新上鎖（鎖的旗標被清掉，解鎖對話與拿到的東西會再來一次）；把鎖的旗標列進 keep_flags（跳過一部再回來的地圖，中間每一次交接都要保留），或用 not_flag part_begun 在交接之後藏起來`);
    }
    if (!Number.isFinite(b)) continue;
    // 7. 夢客：照執行時的規則找最近一份定義
    const defsOf = (gid) => arr(ctx.guests.get(gid)?.defs).map((d) => ({ d, ci: ctx.defChapter(d) })).filter((x) => x.ci >= 0);
    const reportedGuest = new Set();
    const guestErr = (gid, where) => { if (reportedGuest.has(gid)) return; reportedGuest.add(gid); errors.push(`${where}：夢客「${gid}」在跨部交接（begin_part「${id}」）之後用到時，會找到交接之前的定義（執行時從目前章節往前找最近一份）；要在交接那一章或用到它的章節之前重新定義（交換可以是空陣列）`); };
    for (const dId of dlgScope) {
      const ent = ctx.dialogues.get(dId);
      if (!ent) continue;
      const { dlg: d, file } = ent;
      const c = Math.max(b, ctx.chIdx(ent.story)); // 交接之前的章節的對話在交接之後播：執行時看的是目前章節（至少是交接那一章）
      for (const n of arr(d.nodes)) for (const e of [...arr(n?.effects), ...arr(n?.choices).flatMap((ch) => arr(ch?.effects))]) {
        const gid = isObj(e) ? (isStr(e.open_trade) ? e.open_trade : isStr(e.open_chat) ? e.open_chat : null) : null;
        if (!gid) continue;
        const near = defsOf(gid).filter((x) => x.ci <= c).sort((x, y) => y.ci - x.ci)[0];
        if (near && near.ci < b) guestErr(gid, `${file} 對話「${d.id}」`);
      }
    }
    for (const mid of segMaps) for (const o2 of arr(ctx.maps.get(mid)?.objects)) {
      if (!isObj(o2) || !isStr(o2.guest)) continue;
      const ds = defsOf(o2.guest);
      const near = ds.filter((x) => x.ci <= b).sort((x, y) => y.ci - x.ci)[0]; // 地圖不知道是哪一章到的：保守用交接那一章
      if (near && near.ci < b && !reportedGuest.has(o2.guest)) { reportedGuest.add(o2.guest); errors.push(`maps/${mid}.json：地圖上的夢客「${o2.guest}」在跨部交接（begin_part「${id}」）之後到得了，但交接那一章沒有它的定義；地圖上的夢客一律要在交接那一章重新定義（交換可以是空陣列）`); }
    }
    // 8. once 交換 id 不可以沿用交接之前的
    const beforeIds = new Set();
    const afterOnce = [];
    for (const [gid, gs] of ctx.guests) for (const d of arr(gs.defs)) {
      const ci = ctx.defChapter(d);
      for (const t of arr(d.guest.trades)) {
        if (!isObj(t) || !isStr(t.id)) continue;
        if (ci >= 0 && ci < b && t.once === true) beforeIds.add(`${gid}:${t.id}`); // 不是 once 的交換不會設 trade: 旗標
        else if (ci >= b && t.once === true) afterOnce.push({ gid, t, file: d.file });
      }
    }
    for (const x of afterOnce) if (beforeIds.has(`${x.gid}:${x.t.id}`)) errors.push(`${x.file} 夢客「${x.gid}」交換「${x.t.id}」：once 交換的 id 和跨部交接之前的重複（交接會清掉 trade: 旗標，前一部換過的人可以再換一次）；換一個新的 id`);
  }
}

// ---------- 共用：條件、效果、引用 ----------

/** 找出條件裡引用的 key（item／lineage）值。 */
function conditionRefs(cond, key, out = []) {
  if (!isObj(cond)) return out;
  if (has(cond, key) && isStr(cond[key])) out.push(cond[key]);
  for (const c of arr(has(cond, 'all') ? cond.all : undefined)) conditionRefs(c, key, out);
  for (const c of arr(has(cond, 'any') ? cond.any : undefined)) conditionRefs(c, key, out);
  if (has(cond, 'not') && isObj(cond.not)) conditionRefs(cond.not, key, out);
  return out;
}

/** 條件裡某個鍵的所有值（不限型別）。 */
/** 同 conditionValues，但略過 not 底下的條件（「不能交織時才顯示」這類否定的條件不拿來比對）。 */
function positiveConditionValues(cond, key, out = []) {
  if (!isObj(cond)) return out;
  if (has(cond, key)) out.push(cond[key]);
  for (const c of arr(has(cond, 'all') ? cond.all : undefined)) positiveConditionValues(c, key, out);
  for (const c of arr(has(cond, 'any') ? cond.any : undefined)) positiveConditionValues(c, key, out);
  return out;
}

function conditionValues(cond, key, out = []) {
  if (!isObj(cond)) return out;
  if (has(cond, key)) out.push(cond[key]);
  for (const c of arr(has(cond, 'all') ? cond.all : undefined)) conditionValues(c, key, out);
  for (const c of arr(has(cond, 'any') ? cond.any : undefined)) conditionValues(c, key, out);
  if (has(cond, 'not') && isObj(cond.not)) conditionValues(cond.not, key, out);
  return out;
}

/**
 * opts.noData：這個條件在畫面上求值時沒有遊戲資料（地圖的物件 if、出口 requires、觸發點 if、入夢 if），
 * 不可以用需要 data 的條件（DATA_CONDITIONS：can_promote、resonance_gte）。
 */
function checkCond(cond, where, ctx, opts = {}) {
  const errs = checkCondition(cond, 'if');
  for (const e of errs) ctx.errors.push(`${where}：${e}`);
  if (errs.length === 0) {
    for (const id of conditionRefs(cond, 'item')) if (!ctx.items.has(id)) ctx.errors.push(`${where}：條件引用不存在的道具「${id}」`);
    for (const k of ['lineage', 'lineage_start', 'lineage_learned']) for (const id of conditionRefs(cond, k)) if (!ctx.lineages.has(id)) ctx.errors.push(`${where}：條件引用不存在的譜系「${id}」`);
    for (const id of conditionRefs(cond, 'ending')) if (!ctx.allEndings?.has(id)) ctx.errors.push(`${where}：條件 ending 引用不存在的結局「${id}」`);
    for (const id of conditionRefs(cond, 'in_party')) if (id !== HERO_ID && !ctx.characters.has(id)) ctx.errors.push(`${where}：條件 in_party 引用不存在的角色「${id}」`);
    for (const v of conditionValues(cond, 'can_promote')) {
      if (isObj(v)) {
        // 物件寫法 { lineage, rank }：同譜系的下一階，或能交織到這條譜系
        const def = ctx.lineages.get(v.lineage);
        if (!def) { ctx.errors.push(`${where}：條件 can_promote 引用不存在的譜系「${v.lineage}」`); continue; }
        const hasRank = (r) => arr(def.ranks).some((x) => isObj(x) && x.rank === r);
        const same = hasRank(v.rank + 1) && canBeAt(v.lineage, v.rank + 1, ctx);
        const weave = weaveSources(v.lineage, v.rank, ctx).length > 0;
        if (!hasRank(v.rank) || (!same && !weave)) {
          ctx.errors.push(`${where}：條件 can_promote { lineage: ${v.lineage}, rank: ${v.rank} } 永遠不會成立：`
            + (!hasRank(v.rank) ? `譜系「${v.lineage}」沒有 rank ${v.rank}` : `主角不會是「${v.lineage}」的 rank ${v.rank + 1}（沒有 set_lineage、也沒有交織到那裡），也沒有能交織過來的譜系（要同一源流、weave_at 含 ${v.rank}、有 rank ${v.rank + 1}）`));
        }
        continue;
      }
      const n = v;
      const ok = [...ctx.lineages.values()].some((lin) => arr(lin.ranks).some((r) => isObj(r) && r.rank === n) && arr(lin.ranks).some((r) => isObj(r) && r.rank === n + 1));
      if (!ok) ctx.errors.push(`${where}：條件 can_promote ${n}：沒有任何譜系同時開放階位 ${n} 與 ${n + 1}，永遠不會成立`);
    }
    for (const n of conditionValues(cond, 'promoted_forced')) {
      const ok = [...ctx.lineages.values()].some((lin) => arr(lin.ranks).some((r) => isObj(r) && r.rank === n && isObj(r.potion)));
      if (!ok) ctx.errors.push(`${where}：條件 promoted_forced ${n}：沒有任何譜系的 rank ${n} 有 potion，永遠不會成立`);
    }
    if (opts.noData) {
      for (const k of DATA_CONDITIONS) {
        if (conditionValues(cond, k).length) ctx.errors.push(`${where}：${k} 只能用在對話（選項、branches）、交換與結局的條件（地圖的條件在畫面上求值時沒有遊戲資料；請改在 look 對話裡分歧）`);
      }
    }
  }
}

/**
 * opts.story：效果所在對話的章節 id（道具 field_effects、遭遇 on_win 沒有章節）。
 * opts.pending：'item'（道具 field_effects）、'encounter'（遭遇 on_win），都不在對話播放中套用。遊戲只在對話播完時比對 chapter_done 偵測章末
 * （MapScene.runDialogue 的 before 快照），這裡的 chapter_end 永遠偵測不到，之後同一章真正的章末也會因為已經記過而失效。
 * 會寫進 state.pending 的效果（PENDING_WRITERS）也不行：留在 pending 等下一段對話播完才處理（地圖選單用道具、沒有 on_win.dialogue
 * 的遭遇），重新挑戰、存檔都會把它清掉，順序也難以預料。勝利後要接劇情，寫在 on_win.dialogue 的對話裡。
 */
function checkEffects(effects, where, ctx, opts = {}) {
  if (effects === undefined) return;
  if (!Array.isArray(effects)) {
    ctx.errors.push(`${where}：effects 必須是陣列`);
    return;
  }
  effects.forEach((e, i) => {
    const errs = checkEffect(e, `effects[${i}]`);
    for (const m of errs) ctx.errors.push(`${where}：${m}`);
    if (errs.length) return;
    for (const k of ['give_item', 'take_item']) {
      if (has(e, k) && !ctx.items.has(e[k])) ctx.errors.push(`${where}：effects[${i}] ${k} 引用不存在的道具「${e[k]}」`);
    }
    if (has(e, 'chapter_end') && !ctx.storyIds.has(e.chapter_end)) {
      ctx.errors.push(`${where}：effects[${i}] chapter_end 引用沒有載入的章節（story）「${e.chapter_end}」`);
    }
    const hint = opts.pending === 'item' ? '不可以放在道具；要觸發劇情，改在對話裡判斷持有道具' : '不可以放在遭遇的 on_win；勝利後的劇情寫在 on_win.dialogue 的對話裡';
    if (has(e, 'chapter_end') && opts.pending) ctx.errors.push(`${where}：effects[${i}] chapter_end 只能放在對話（${hint}）`);
    // resolve_ending 另有自己的錯誤（只能用在有 endings 的章節的對話），不重複報
    if (opts.pending) for (const k of PENDING_WRITERS) if (k !== 'resolve_ending' && has(e, k)) ctx.errors.push(`${where}：effects[${i}] ${k} 會留下接續，只能放在對話（${hint}）`);
    // 限制（讓隊伍上限檢查成立）：遊戲比對 chapter_done 偵測章末，已經結束過的章節的 chapter_end 不算；
    // 值固定是所在對話的章節，模型才知道哪一段是章末。也代表結局對話必須和 endings 放在同一個檔案
    if (has(e, 'chapter_end') && isStr(opts.story) && e.chapter_end !== opts.story) ctx.errors.push(`${where}：effects[${i}] chapter_end 必須是所在對話的章節「${opts.story}」（這裡寫「${e.chapter_end}」）`);
    if (has(e, 'battle') && !ctx.encounters.has(e.battle)) ctx.errors.push(`${where}：effects[${i}] battle 引用不存在的遭遇「${e.battle}」`);
    if (has(e, 'set_lineage')) {
      const { id, rank } = e.set_lineage;
      const def = ctx.lineages.get(id);
      if (!def) ctx.errors.push(`${where}：effects[${i}] set_lineage 引用不存在的譜系「${id}」`);
      else if (!arr(def.ranks).some((r) => isObj(r) && r.rank === rank)) ctx.errors.push(`${where}：effects[${i}] set_lineage 譜系「${id}」沒有開放階位 ${rank}`);
    }
    for (const k of ['join_party', 'leave_party']) {
      if (!has(e, k)) continue;
      if (e[k] === HERO_ID) { if (k === 'leave_party') ctx.errors.push(`${where}：effects[${i}] leave_party 不可以讓主角離開隊伍`); }
      else if (!ctx.characters.has(e[k])) ctx.errors.push(`${where}：effects[${i}] ${k} 引用不存在的角色「${e[k]}」`);
    }
    if (has(e, 'set_party') && Array.isArray(e.set_party)) {
      for (const id of e.set_party) if (!ctx.characters.has(id)) ctx.errors.push(`${where}：effects[${i}] set_party 引用不存在的角色「${q(id)}」`);
    }
    if (has(e, 'promote_ally') && isObj(e.promote_ally)) {
      const { id, rank } = e.promote_ally;
      const lin = ctx.characters.get(id)?.lineage;
      if (!ctx.characters.has(id)) ctx.errors.push(`${where}：effects[${i}] promote_ally 引用不存在的角色「${q(id)}」`);
      else if (!isObj(lin) || !ctx.lineages.has(lin.id)) ctx.errors.push(`${where}：effects[${i}] promote_ally：角色「${id}」沒有譜系（characters.json 的 lineage）`);
      else if (!arr(ctx.lineages.get(lin.id).ranks).some((r) => isObj(r) && r.rank === rank)) ctx.errors.push(`${where}：effects[${i}] promote_ally：角色「${id}」的譜系「${lin.id}」沒有開放階位 ${rank}`);
      else if (Number.isInteger(lin.rank) && rank >= lin.rank) ctx.errors.push(`${where}：effects[${i}] promote_ally：角色「${id}」的階位 ${rank} 沒有強過預設（階 ${lin.rank}），永遠沒有效果`);
    }
    if (has(e, 'ensure_rank')) {
      if (opts.node !== true) ctx.errors.push(`${where}：effects[${i}] ensure_rank 只能放在對話節點的 effects（開場對話 begin_part 之後）`);
      // 此時可能是目前譜系的每一條（set_lineage 取得的、交織進來的）都要有這一階，否則會建出讀不回來的存檔
      const cands = [...ctx.lineageEntry.set, ...ctx.lineageEntry.weave.keys(), ...arr(ctx.bundle?.manifest?.alt_starts).map((a) => a?.state?.lineage?.id).filter(isStr)];
      for (const id of new Set(cands)) if (!arr(ctx.lineages.get(id)?.ranks).some((r) => isObj(r) && r.rank === e.ensure_rank)) ctx.errors.push(`${where}：effects[${i}] ensure_rank ${e.ensure_rank}：譜系「${id}」沒有開放這一階（可能是目前譜系的每一條都要有）`);
    }
    if (has(e, 'begin_part')) {
      if (opts.node !== true) ctx.errors.push(`${where}：effects[${i}] begin_part 只能放在對話節點的 effects（不可以放在選項、遭遇的 on_win、道具）`);
      for (const id of arr(e.begin_part.keep_items)) if (!ctx.items.has(id)) ctx.errors.push(`${where}：effects[${i}] begin_part 的 keep_items 引用不存在的道具「${q(id)}」`);
    }
    if (has(e, 'goto')) checkDestination(e.goto, `${where}：effects[${i}] goto`, ctx);
    if (has(e, 'enter_dream')) checkDreamDest(e.enter_dream, `${where}：effects[${i}] enter_dream`, ctx);
    if (has(e, 'wake') && isObj(e.wake)) refDialogue(e.wake.dialogue, `${where}：effects[${i}]`, 'wake 的 dialogue', ctx);
    if (has(e, 'open_chat') && !ctx.guests.has(e.open_chat)) ctx.errors.push(`${where}：effects[${i}] open_chat 引用不存在的夢客「${e.open_chat}」`);
    // M5：晉升、交換、結局
    if (has(e, 'promote')) checkPromoteEffect(e.promote, `${where}：effects[${i}] promote`, ctx);
    if (has(e, 'resonance') && ctx.resonanceEvents && !ctx.resonanceEvents.has(e.resonance)) {
      ctx.errors.push(`${where}：effects[${i}] resonance「${e.resonance}」不在任何譜系的 resonance_events 裡（名稱寫錯了嗎？不在清單裡的事件永遠不會算進共鳴）`);
    }
    if (has(e, 'open_trade')) {
      const gs = ctx.guests.get(e.open_trade);
      if (!gs) ctx.errors.push(`${where}：effects[${i}] open_trade 引用不存在的夢客「${e.open_trade}」`);
      else if (!gs.defs.some((d) => Array.isArray(d.guest.trades) && d.guest.trades.length > 0)) ctx.errors.push(`${where}：effects[${i}] open_trade 的夢客「${e.open_trade}」沒有 trades`);
    }
    if (has(e, 'resolve_ending')) {
      if (!isStr(opts.story)) ctx.errors.push(`${where}：effects[${i}] resolve_ending 只能用在有 endings 的章節的對話（不能放在道具或遭遇）`);
      else {
        const st = ctx.storyById.get(opts.story);
        if (!(isObj(st) && Array.isArray(st.endings) && st.endings.length > 0)) ctx.errors.push(`${where}：effects[${i}] resolve_ending 只能用在有 endings 的章節（這裡是「${opts.story}」）`);
      }
    }
  });
}

/** promote：譜系與目標階位存在、只能升一階（目標＋1 的階位存在）、目標階位有 potion。 */
/** 掃整份資料的效果：{ set: Set（set_lineage 的譜系）, weave: Map（譜系 → 交織進來的最高階位） }。 */
function scanLineageEntries(bundle) {
  const set = new Set();
  const weave = new Map();
  const walk = (v) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!isObj(v)) return;
    if (isObj(v.set_lineage) && isStr(v.set_lineage.id)) set.add(v.set_lineage.id);
    if (isObj(v.promote) && v.promote.weave === true && isStr(v.promote.lineage) && Number.isInteger(v.promote.rank)) {
      weave.set(v.promote.lineage, Math.max(weave.get(v.promote.lineage) ?? -Infinity, v.promote.rank));
    }
    for (const x of Object.values(v)) walk(x);
  };
  walk([bundle.story, bundle.items, bundle.encounters, bundle.maps]);
  return { set, weave };
}

/** 譜系 id 在階位 rank 有沒有可能已經是目前譜系（set_lineage 取得，或交織進來的階位 ≥ rank）。 */
function canBeAt(id, rank, ctx) {
  return ctx.lineageEntry.set.has(id) || (ctx.lineageEntry.weave.get(id) ?? -Infinity) >= rank;
}

/**
 * 主角喝得到的譜系（set_lineage 取得、交織進來、起點存檔帶的）階 9 要有探索標籤：沒學過讀痕者時，
 * 調查鍵用目前譜系階 9 的第一個標籤，沒有標籤就沒有調查鍵。只是隊友的譜系不檢查。
 * 讀痕者階 9 的第一個標籤必須是 trace（讀痕者的調查鍵是 trace；名稱沒寫時畫面用預設的「回溯」，提示用原句，所以不要求 field_labels、field_empty）。
 * 其他譜系的第一個標籤要有 field_labels（調查鍵的名稱）與 field_empty（沒找到東西時的提示；漏寫會顯示讀痕者的那一句）。
 * 這兩項只在資料有用顯示名稱（任何一條譜系寫了 field_labels）時檢查：
 * 正式資料都有；引擎測試的小資料多半沒有名稱，它們測的是別的規則（沒有 field_labels 的資料，畫面一律顯示標籤 id）。
 */
function checkHeroEntryTags(ctx) {
  const labeled = [...ctx.lineages.values()].some((l) => arr(l?.ranks).some((r) => isObj(r) && r.field_labels !== undefined));
  const ids = new Set([...ctx.lineageEntry.set, ...ctx.lineageEntry.weave.keys(),
    ...arr(ctx.bundle?.manifest?.alt_starts).map((a) => a?.state?.lineage?.id).filter(isStr)]);
  for (const id of ids) {
    const def = ctx.lineages.get(id);
    const r9 = arr(def?.ranks).find((r) => isObj(r) && r.rank === FIRST_RANK);
    if (!r9) continue; // 譜系不存在、沒有階 9：另有檢查
    const tag = entryFieldTag(def);
    const where = `lineages/${id}.json：譜系「${id}」的階 9`;
    if (tag === undefined) ctx.errors.push(`${where} 沒有探索標籤（field）；主角喝得到這條譜系，調查鍵要用階 9 的第一個探索標籤`);
    else if (id === TRACE_LINEAGE) { if (tag !== ECHO_TAG) ctx.errors.push(`${where} 第一個探索標籤是「${tag}」，要是 ${ECHO_TAG}（讀痕者的調查鍵是 ${ECHO_TAG}）`); }
    else if (labeled) {
      const has = (m) => isObj(m) && Object.hasOwn(m, tag) && isStr(m[tag]) && m[tag].trim() !== '';
      if (!has(r9.field_labels)) ctx.errors.push(`${where} 沒有 field_labels.${tag}（調查鍵的名稱）；主角喝得到這條譜系，沒學過讀痕者時調查鍵用這個名稱`);
      if (!has(r9.field_empty)) ctx.errors.push(`${where} 沒有 field_empty.${tag}（調查鍵沒找到東西時的提示）；主角喝得到這條譜系，沒有寫的話會顯示讀痕者的那一句`);
    }
  }
}

/** 效果 set_flag／clear_flag、條件 flag／not_flag、鎖的 flag、起點存檔的旗標、保留清單（keep_flags、omit_flags）裡的保留名稱。 */
function checkReservedFlags(bundle, errors) {
  const seen = new Set();
  const report = (f, where) => { const k = `${where}|${f}`; if (seen.has(k)) return; seen.add(k); errors.push(`${where}：保留的旗標名稱「${f}」（lin_start_、lin_now_ 開頭的旗標在送給夢客時依譜系自動加上，劇本不可以設、清或讀）`); };
  const walk = (v, where) => {
    if (Array.isArray(v)) { v.forEach((x) => walk(x, where)); return; }
    if (!isObj(v)) return;
    for (const k of ['set_flag', 'clear_flag', 'flag', 'not_flag']) if (isStr(v[k]) && LINEAGE_FLAG_RE.test(v[k])) report(v[k], where);
    for (const k of ['keep_flags', 'omit_flags']) for (const f of arr(v[k])) if (isStr(f) && LINEAGE_FLAG_RE.test(f)) report(f, where);
    for (const x of Object.values(v)) walk(x, where);
  };
  for (const st of arr(bundle?.story)) walk(st, `story/${isObj(st) ? st.id : '?'}.json`);
  for (const m of arr(bundle?.maps)) walk(m, `maps/${isObj(m) ? m.id : '?'}.json`);
  walk(bundle?.items, 'items.json');
  walk(bundle?.encounters, 'encounters.json');
  for (const [i, a] of arr(bundle?.manifest?.alt_starts).entries()) {
    walk(a, `manifest.json：alt_starts[${i}]`);
    for (const f of Object.keys(isObj(a?.state?.flags) ? a.state.flags : {})) if (LINEAGE_FLAG_RE.test(f)) report(f, `manifest.json：alt_starts[${i}]`);
  }
}

/** 同一源流可以交織的階位最多 3 個（learned 最多 4 段，見 lineage.js 的 MAX_LEARNED）。 */
function checkWeaveCounts(lineages, errors) {
  const bySource = new Map();
  for (const l of lineages.values()) {
    if (!isStr(l.source) || !Array.isArray(l.weave_at)) continue;
    const set = bySource.get(l.source) ?? new Set();
    for (const r of l.weave_at) if (Number.isInteger(r)) set.add(r);
    bySource.set(l.source, set);
  }
  for (const [src, set] of bySource) {
    if (set.size > 3) errors.push(`lineages：源流「${src}」可以交織的階位超過 3 個（${[...set].sort((a, b) => b - a).join('、')}；存檔的 learned 最多 4 段）`);
  }
}

/** 有沒有其他譜系能在階位 rank 交織到 targetId：同一源流（非空）、weave_at 含 rank、有 rank＋1。 */
function weaveSources(targetId, rank, ctx) {
  const to = ctx.lineages.get(targetId);
  return [...ctx.lineages.values()].filter((l) => l.id !== targetId && isStr(l.source) && l.source === to?.source
    && arr(l.weave_at).includes(rank) && arr(l.ranks).some((r) => isObj(r) && r.rank === rank + 1));
}

function checkPromoteEffect(v, where, ctx) {
  const def = ctx.lineages.get(v.lineage);
  if (!def) { ctx.errors.push(`${where} 引用不存在的譜系「${v.lineage}」`); return; }
  const target = arr(def.ranks).find((r) => isObj(r) && r.rank === v.rank);
  if (!target) { ctx.errors.push(`${where}：譜系「${v.lineage}」沒有開放階位 ${v.rank}`); return; }
  if (v.weave === true) {
    if (weaveSources(v.lineage, v.rank, ctx).length === 0) {
      ctx.errors.push(`${where} 是交織，但沒有任何譜系能在 rank ${v.rank} 交織到「${v.lineage}」（要同一源流、weave_at 含 ${v.rank}、而且有 rank ${v.rank + 1}）`);
    }
  } else if (arr(def.ranks).some((r) => isObj(r) && r.rank === v.rank + 1) && !canBeAt(v.lineage, v.rank + 1, ctx)) {
    ctx.errors.push(`${where}：譜系「${v.lineage}」沒有用 set_lineage 取得、也沒有交織到 rank ${v.rank + 1} 以上，主角不會是這條譜系的 rank ${v.rank + 1}，這個晉升永遠不會成功${weaveSources(v.lineage, v.rank, ctx).length ? '（要交織請加 weave: true）' : ''}`);
  } else if (!arr(def.ranks).some((r) => isObj(r) && r.rank === v.rank + 1)) {
    ctx.errors.push(`${where} 只能晉升一階：譜系「${v.lineage}」沒有 rank ${v.rank + 1}（目標 rank ${v.rank} 的上一階）`);
  }
  if (!isObj(target.potion)) ctx.errors.push(`${where} 的目標 譜系「${v.lineage}」rank ${v.rank} 沒有 potion（晉升要寫明靈劑材料與共鳴門檻）`);
}

function refDialogue(id, where, field, ctx, required = false) {
  if (id === undefined || id === null) {
    if (required) ctx.errors.push(`${where}：缺少 ${field}`);
    return;
  }
  if (!isStr(id) || !ctx.dialogues.has(id)) ctx.errors.push(`${where}：${field} 引用不存在的對話「${q(id)}」`);
}

// ---------- manifest ----------

/** M8：其他起點（標題畫面的「從第二部開始」之類）：{ id, label, chapter, map, spawn, dialogue?, state:{…} }。 */
function checkAltStarts(manifest, ctx) {
  const { errors } = ctx;
  if (!Array.isArray(manifest.alt_starts)) { errors.push('manifest.json：alt_starts 必須是陣列'); return; }
  if (manifest.alt_starts.length > 3) errors.push(`manifest.json：alt_starts 最多 3 個（標題畫面的子選單放不下更多），實際 ${manifest.alt_starts.length} 個`);
  const ids = new Set();
  manifest.alt_starts.forEach((a, i) => {
    const W = `manifest.json：alt_starts[${i}]`;
    if (!isObj(a)) { errors.push(`${W} 必須是物件`); return; }
    const extra = extraKeys(a, ['id', 'label', 'chapter', 'map', 'spawn', 'dialogue', 'state']);
    if (extra.length) errors.push(`${W} 有不認得的欄位：${extra.join('、')}`);
    if (!isStr(a.id) || !GUEST_ID_RE.test(a.id)) errors.push(`${W}.id 必須是 [a-z0-9_]{1,32}`);
    else if (ids.has(a.id)) errors.push(`${W}.id「${a.id}」重複`);
    else ids.add(a.id);
    if (!isStr(a.label)) errors.push(`${W}.label 必須是非空字串（標題畫面的選項文字）`);
    if (!arr(manifest.chapters).includes(a.chapter)) errors.push(`${W}.chapter「${q(a.chapter)}」不在 chapters 裡（起點的章節要已開放）`);
    const map = ctx.maps.get(a.map);
    if (!map) errors.push(`${W}.map 引用不存在的地圖「${q(a.map)}」`);
    else if (map.dream === true) errors.push(`${W}.map「${map.id}」是夢境地圖（起點必須是現實地圖，存檔才有醒來的位置）`);
    else if (!arr(map.spawns).some((s) => isObj(s) && s.id === a.spawn)) errors.push(`${W}.spawn「${q(a.spawn)}」不在地圖「${map.id}」裡`);
    refDialogue(a.dialogue, W, 'dialogue', ctx);
    const st = a.state === undefined ? {} : a.state;
    if (!isObj(st)) { errors.push(`${W}.state 必須是物件`); return; }
    const extraSt = extraKeys(st, ['lineage', 'ending', 'flags', 'items', 'ammo', 'party', 'chapter_done', 'promotions', 'collapse', 'resonance', 'allies']);
    if (extraSt.length) errors.push(`${W}.state 有不認得的欄位：${extraSt.join('、')}`);
    if (st.lineage !== undefined) {
      const l = st.lineage;
      const def = isObj(l) ? ctx.lineages.get(l.id) : undefined;
      if (!isObj(l) || extraKeys(l, ['id', 'rank']).length || !Number.isInteger(l.rank) || l.rank < 1 || l.rank > 9) {
        errors.push(`${W}.state.lineage 必須是 { id, rank }（rank 是 1～9 的整數），實際為 ${JSON.stringify(l)}`);
      } else if (!def) errors.push(`${W}.state.lineage 引用不存在的譜系「${q(l.id)}」`);
      else for (let r = 9; r >= l.rank; r--) {
        if (!arr(def.ranks).some((x) => isObj(x) && x.rank === r)) { errors.push(`${W}.state.lineage：譜系「${def.id}」沒有開放階位 ${r}`); break; }
      }
    }
    if (st.ending !== undefined && !ctx.allEndings.has(st.ending)) errors.push(`${W}.state.ending 引用不存在的結局「${q(st.ending)}」`);
    if (st.flags !== undefined && (!isObj(st.flags) || !Object.values(st.flags).every((v) => typeof v === 'boolean' || Number.isInteger(v)))) errors.push(`${W}.state.flags 的值只能是布林或整數`);
    if (st.items !== undefined) {
      if (!isObj(st.items)) errors.push(`${W}.state.items 必須是物件`);
      else for (const [id, n] of Object.entries(st.items)) {
        if (!ctx.items.has(id)) errors.push(`${W}.state.items 引用不存在的道具「${id}」`);
        if (!Number.isInteger(n) || n <= 0) errors.push(`${W}.state.items「${id}」的數量必須是正整數`);
      }
    }
    if (st.ammo !== undefined && (!Number.isInteger(st.ammo) || st.ammo < 0 || st.ammo > 12)) errors.push(`${W}.state.ammo 必須是 0～12 的整數`);
    if (st.party !== undefined) {
      if (!Array.isArray(st.party) || st.party.length + 1 > MAX_PARTY) errors.push(`${W}.state.party 必須是隊友 id 的陣列（加上主角最多 ${MAX_PARTY} 人）`);
      else {
        for (const id of st.party) if (id === HERO_ID || !ctx.characters.has(id)) errors.push(`${W}.state.party 引用不存在的角色「${q(id)}」`);
        if (new Set(st.party).size !== st.party.length) errors.push(`${W}.state.party 有重複的隊友`);
      }
    }
    // 已完成章節只能是起點之前的章節（起點那一章在裡面的話，章節結束時不會進結束畫面）
    const before = arr(manifest.chapters).slice(0, Math.max(0, arr(manifest.chapters).indexOf(a.chapter)));
    if (st.chapter_done !== undefined && (!Array.isArray(st.chapter_done) || !st.chapter_done.every((c) => before.includes(c)))) {
      errors.push(`${W}.state.chapter_done 只能列起點那一章（${q(a.chapter)}）之前的已開放章節`);
    } else {
      // 而且要全部列出（限制）：遊戲比對 chapter_done 偵測章末，少列的章節的 chapter_end 之後還會再算一次章末，隊伍上限檢查不模擬
      const done = Array.isArray(st.chapter_done) ? st.chapter_done : [];
      if (done.length !== before.length || new Set(done).size !== done.length) errors.push(`${W}.state.chapter_done 必須列出起點那一章（${q(a.chapter)}）之前的全部已開放章節（${before.join('、')}）`);
    }
    // 晉升紀錄：存檔格式（四個欄位），而且每一筆的階位都要已經達到（rank ≥ 目前階位、< 9）
    const curRank = isObj(st.lineage) && Number.isInteger(st.lineage.rank) ? st.lineage.rank : 10;
    if (st.promotions !== undefined && (!Array.isArray(st.promotions) || st.promotions.length > 16 || !st.promotions.every((p) => isObj(p) && Object.keys(p).length === 4
      && ctx.lineages.has(p.lineage) && Number.isInteger(p.rank) && p.rank >= curRank && p.rank < 9 && typeof p.forced === 'boolean' && (p.chapter === null || isStr(p.chapter))))) {
      errors.push(`${W}.state.promotions 必須是 [{ lineage, rank, forced, chapter }]，而且每一筆的階位都已經達到（rank 介於目前階位與 8 之間）`);
    }
    if (st.collapse !== undefined && (!Number.isInteger(st.collapse) || st.collapse < 0 || st.collapse > 100)) errors.push(`${W}.state.collapse 必須是 0～100 的整數`);
    if (st.resonance !== undefined && (!isObj(st.resonance) || !Object.values(st.resonance).every((n) => Number.isInteger(n) && n >= 0))) errors.push(`${W}.state.resonance 必須是 { 事件: 非負整數 }`);
    // 最後直接建一次存檔、跑讀檔驗證與存讀來回：任何讀不回來的設定都在這裡擋下
    if (isStr(a.id) && isObj(map) && map.dream !== true) {
      try {
        const s = newGameAt(a.id, { name: 'check', data: ctx.bundle });
        const r = sanitizeLoadedState(s, ctx.bundle);
        if (!r.ok) errors.push(`${W}：建出來的存檔讀檔驗證失敗（${r.reason}）`);
        else {
          // 讀檔時會被修正的設定（例如 allies 寫了不存在的隊友、沒開放或比預設弱的階位）也算錯：記憶體中與讀回來的不一樣
          for (const w of r.warnings) errors.push(`${W}：建出來的存檔讀檔時會被修正（${w.code}：${w.message}）`);
          deserialize(serialize(r.state));
        }
      } catch (e) {
        errors.push(`${W}：建出來的存檔不合法（${e?.message ?? e}）`);
      }
    }
  });
}

function checkManifest(manifest, ctx, storyIds, lineages) {
  const W = 'manifest.json';
  const { errors } = ctx;
  if (!isObj(manifest)) {
    errors.push(`${W}：缺少或不是物件`);
    return;
  }
  const start = manifest.start;
  if (!isObj(start)) {
    errors.push(`${W}：缺少 start`);
  } else {
    const map = ctx.maps.get(start.map);
    if (!map) errors.push(`${W}：start.map 引用不存在的地圖「${q(start.map)}」`);
    else if (!arr(map.spawns).some((s) => isObj(s) && s.id === start.spawn)) {
      errors.push(`${W}：start.spawn「${q(start.spawn)}」不在地圖「${map.id}」裡`);
    }
    refDialogue(start.dialogue, W, 'start.dialogue', ctx);
    if (has(start, 'echo_charges')) {
      const v = start.echo_charges;
      if (!Number.isInteger(v) || v < 0 || v > 99) errors.push(`${W}：start.echo_charges 必須是 0～99 的整數，實際為 ${JSON.stringify(v)}`);
    }
  }
  if (manifest.alt_starts !== undefined) checkAltStarts(manifest, ctx);
  if (!Array.isArray(manifest.chapters)) {
    errors.push(`${W}：chapters 必須是陣列`);
  } else {
    for (const id of manifest.chapters) if (!isStr(id) || !storyIds.has(id)) errors.push(`${W}：chapters 列出的章節「${q(id)}」沒有對應的 story`);
  }
  const files = manifest.files;
  if (isObj(files)) {
    const kinds = { maps: ctx.maps, story: storyIds, lineages };
    for (const [kind, loaded] of Object.entries(kinds)) {
      if (files[kind] === undefined) continue;
      if (!Array.isArray(files[kind])) {
        errors.push(`${W}：files.${kind} 必須是陣列`);
        continue;
      }
      for (const id of files[kind]) if (!loaded.has(id)) errors.push(`${W}：files.${kind} 列出的「${q(id)}」沒有載入（檔案不存在或 id 不符）`);
    }
  }
}

// ---------- maps ----------

function checkMap(map, ctx) {
  const W = `maps/${map.id}.json`;
  const { errors } = ctx;
  if (!isStr(map.name)) errors.push(`${W}：缺少 name`);
  if (map.dream !== undefined && !isBool(map.dream)) errors.push(`${W}：dream 必須是 true/false`);
  for (const k of ['bgm', 'amb']) checkAudioField(map, k, W, errors);

  // 地形
  const rows = Array.isArray(map.tiles) && map.tiles.every((r) => typeof r === 'string') ? map.tiles.map((r) => Array.from(r)) : null;
  if (!rows || rows.length === 0) {
    errors.push(`${W}：tiles 必須是非空的字串陣列`);
    return;
  }
  const width = rows[0].length;
  rows.forEach((r, y) => {
    if (r.length !== width) errors.push(`${W}：tiles 第 ${y} 列長度 ${r.length}，與第 0 列 ${width} 不等長`);
  });
  const legend = isObj(map.legend) ? map.legend : {};
  if (!isObj(map.legend)) errors.push(`${W}：缺少 legend`);
  for (const [ch, tid] of Object.entries(legend)) {
    if (Array.from(ch).length !== 1) errors.push(`${W}：legend 的鍵「${ch}」必須是單一字元`);
    if (!ctx.tiles.has(tid)) errors.push(`${W}：legend「${ch}」引用不存在的地形「${q(tid)}」`);
  }
  const unknownChars = new Set();
  rows.forEach((r) => r.forEach((ch) => { if (!Object.hasOwn(legend, ch)) unknownChars.add(ch); }));
  for (const ch of unknownChars) errors.push(`${W}：tiles 用到 legend 沒有定義的字元「${ch}」`);

  const solidTileAt = (x, y) => {
    const ch = rows[y]?.[x];
    const t = Object.hasOwn(legend, ch ?? '') ? ctx.tiles.get(legend[ch]) : undefined;
    return !t || t.solid === true; // 未知地形當作 solid
  };
  /** 檢查座標：整數、範圍內、不在 solid 地形。回傳是否在範圍內。 */
  const checkPos = (o, label) => {
    if (!isObj(o) || !Number.isInteger(o.x) || !Number.isInteger(o.y)) {
      errors.push(`${W}：${label} 座標必須是整數`);
      return false;
    }
    if (o.y < 0 || o.y >= rows.length || o.x < 0 || o.x >= (rows[o.y]?.length ?? 0)) {
      errors.push(`${W}：${label} 座標 (${o.x}, ${o.y}) 超出地圖範圍`);
      return false;
    }
    if (solidTileAt(o.x, o.y)) errors.push(`${W}：${label} 座標 (${o.x}, ${o.y}) 在 solid 地形上`);
    return true;
  };

  // spawns
  const solidObjects = arr(map.objects).filter((o) => isObj(o) && o.solid === true);
  const spawnIds = indexById(map.spawns ?? [], W, 'spawn', errors);
  for (const sp of spawnIds.values()) {
    if (checkPos(sp, `spawn「${sp.id}」`)) {
      for (const o of solidObjects) if (o.x === sp.x && o.y === sp.y) errors.push(`${W}：spawn「${sp.id}」放在 solid 物件「${o.id}」上`);
    }
    if (sp.dir !== undefined && !(typeof sp.dir === 'string' && Object.hasOwn(DIRS, sp.dir))) errors.push(`${W}：spawn「${sp.id}」的 dir「${q(sp.dir)}」必須是 up/down/left/right`);
  }

  refDialogue(map.on_enter, W, 'on_enter', ctx);

  // objects
  const objects = indexById(map.objects ?? [], W, '物件', errors);
  for (const obj of objects.values()) {
    const where = `${W} 物件「${obj.id}」`;
    checkPos(obj, `物件「${obj.id}」`);
    if (obj.solid !== undefined && !isBool(obj.solid)) errors.push(`${where}：solid 必須是 true/false`);
    if (obj.if !== undefined) checkCond(obj.if, where, ctx, { noData: true });
    refDialogue(obj.look, where, 'look', ctx);
    refDialogue(obj.echo, where, 'echo', ctx);
    refEncounter(obj.battle, where, ctx);
    if (obj.lock !== undefined) checkLock(obj.lock, where, ctx, map.id, obj.if);
    checkDreamObject(obj, map, where, ctx);
  }

  // exits
  arr(map.exits).forEach((ex, i) => {
    const label = `exits[${i}]`;
    const where = `${W} ${label}`;
    if (!isObj(ex)) {
      errors.push(`${where}：必須是物件`);
      return;
    }
    if (checkPos(ex, label)) {
      for (const obj of objects.values()) {
        if (obj.x === ex.x && obj.y === ex.y && obj.solid === true) {
          errors.push(`${where}：與 solid 物件「${obj.id}」重疊，永遠踩不到`);
        }
      }
    }
    const target = ctx.maps.get(ex.to);
    if (!target) errors.push(`${where}：to 引用不存在的地圖「${q(ex.to)}」`);
    else if (!arr(target.spawns).some((s) => isObj(s) && s.id === ex.spawn)) {
      errors.push(`${where}：地圖「${target.id}」沒有 spawn「${q(ex.spawn)}」`);
    }
    if (ex.requires !== undefined) checkCond(ex.requires, where, ctx, { noData: true });
    refDialogue(ex.blocked, where, 'blocked', ctx);
  });
  if (map.exits !== undefined && !Array.isArray(map.exits)) errors.push(`${W}：exits 必須是陣列`);

  // triggers
  const triggers = indexById(map.triggers ?? [], W, '觸發點', errors);
  for (const trg of triggers.values()) {
    const where = `${W} 觸發點「${trg.id}」`;
    if (checkPos(trg, `觸發點「${trg.id}」`)) {
      for (const obj of objects.values()) {
        if (obj.x === trg.x && obj.y === trg.y && obj.solid === true) {
          errors.push(`${where}：與 solid 物件「${obj.id}」重疊，永遠踩不到`);
        }
      }
    }
    refDialogue(trg.dialogue, where, 'dialogue', ctx, trg.battle === undefined); // 有 battle 時 dialogue 可省略
    refEncounter(trg.battle, where, ctx);
    if (trg.if !== undefined) checkCond(trg.if, where, ctx, { noData: true });
    if (trg.once !== undefined && !isBool(trg.once)) errors.push(`${where}：once 必須是 true/false`);
    // 規格補充 3 第 4 條：once 的觸發點逃跑後就不會再觸發，遭遇會永久消失
    if (trg.once === true) {
      for (const id of new Set([trg.battle, ...dialogueBattles(trg.dialogue, ctx)])) {
        if (isStr(id) && ctx.encounters.get(id)?.can_flee === true) {
          errors.push(`${where}：once: true 的觸發點接了可以逃跑的戰鬥「${id}」（逃跑後遭遇會永久消失）；請改用 if: { "not_flag": … } 搭配勝利旗標`);
        }
      }
    }
  }
}

/** 對話（只看這一段，不跟 goto）裡所有 battle 效果的遭遇 id。 */
function dialogueBattles(id, ctx) {
  const dlg = isStr(id) ? ctx.dialogues.get(id)?.dlg : undefined;
  const out = [];
  for (const n of arr(dlg?.nodes)) {
    if (!isObj(n)) continue;
    const lists = [n.effects, ...arr(n.choices).map((c) => (isObj(c) ? c.effects : null))];
    for (const l of lists) for (const e of arr(l)) if (isObj(e) && isStr(e.battle)) out.push(e.battle);
  }
  return out;
}

/** 前一部的地圖在交接之後的某一段也到得了，而且那一段解得開（設計成後一部回來才開得了的鎖） */
const solvableLater = (lock, item, mapId, free) => [...arr(free.segments), ...arr(free.alts).flatMap((a) => arr(a.segments))]
  .some((sg) => sg.maps.has(mapId) && (arr(lock.solvable_by).some((t) => sg.tags.has(t)) || sg.items.has(item)));
/** 地圖只在跨部交接之後的段落到得了（第一段到不了） */
const onlyLater = (mapId, free) => !free.maps1.has(mapId) && !free.maps2.has(mapId) && !arr(free.alts).some((a) => a.maps.has(mapId))
  && [...arr(free.segments), ...arr(free.alts).flatMap((a) => arr(a.segments))].some((sg) => sg.maps.has(mapId));
/**
 * 跨部交接之後到得了這張地圖的每一段，鎖都要解得開（交接會清掉鎖的旗標，除非列在 keep_flags；前一部的道具也清掉了）。
 * 回傳 true＝沒有問題（或不適用）。
 */
function lockSegmentsOk(lock, item, mapId, where, ctx, objIf) {
  let ok = true;
  const segs = [...arr(ctx.free.segments).map((sg) => ({ sg, label: '主線' })), ...arr(ctx.free.alts).flatMap((a) => arr(a.segments).map((sg) => ({ sg, label: a.label })))];
  for (const { sg, label } of segs) {
    if (!sg.maps.has(mapId)) continue;
    if (impossibleAfter(objIf, sg.world?.sure)) continue; // 交接之後這個物件一定不會出現（例如 not_flag part_begun）
    if (isStr(lock.flag) && sg.startFlags.has(lock.flag)) continue; // 鎖的旗標保留下來了：已經開著
    if (!arr(lock.solvable_by).some((t) => sg.tags.has(t)) && !sg.items.has(item)) {
      ctx.errors.push(`${where}：${label}跨部交接（begin_part「${sg.id}」）之後解不開：lock.fallback 道具「${item}」在這一段拿不到，也沒有能解開的探索標籤（交接會清掉鎖的旗標與前一部的劇情道具）`);
      ok = false;
    }
  }
  return ok;
}

function checkLock(lock, where, ctx, mapId, objIf) {
  const { errors } = ctx;
  if (!isObj(lock)) {
    errors.push(`${where}：lock 必須是物件`);
    return;
  }
  if (!isStr(lock.flag)) errors.push(`${where}：lock.flag 必填`);
  const tags = Array.isArray(lock.solvable_by) && lock.solvable_by.every(isStr) ? lock.solvable_by : null;
  if (lock.solvable_by !== undefined && !tags) errors.push(`${where}：lock.solvable_by 必須是字串陣列`);
  if (lock.fallback === undefined) {
    errors.push(`${where}：lock.fallback 必填（不靠能力的解法）`);
  } else {
    const m = typeof lock.fallback === 'string' ? /^item:(.+)$/.exec(lock.fallback) : null;
    if (!m) errors.push(`${where}：lock.fallback「${q(lock.fallback)}」寫法不支援（目前只支援 item:<id>）`);
    else if (!ctx.items.has(m[1])) errors.push(`${where}：lock.fallback 引用不存在的道具「${m[1]}」`);
    else if (!lockSegmentsOk(lock, m[1], mapId, where, ctx, objIf)) { /* 跨部交接之後的段落另外檢查（已報錯） */ }
    else if (!(onlyLater(mapId, ctx.free)) && !freelySolvable(lock, m[1], mapId, ctx.free) && !solvableLater(lock, m[1], mapId, ctx.free)) {
      errors.push(`${where}：lock.fallback 道具「${m[1]}」無法從免費入口取得（不花殘響、沒有譜系時，必須能從 start／可達地圖的 on_enter／觸發點／look／locked、或已能用道具開的鎖的 on_item 對話裡拿到；條件不可能成立的選項／branch／物件／觸發點／出口、物件 echo、lock.on_tag、要花殘響的選項、孤兒對話、以及只靠這道鎖自己 on_item 的循環都不算）`);
    } else {
      // M8：從其他起點到得了這張地圖時，起點的玩家也要解得開（起點的預設存檔沒有主線前面拿到的東西）
      for (const a of arr(ctx.free.alts)) {
        if (!a.maps.has(mapId)) continue;
        if (impossibleAfter(objIf, a.sure)) continue; // 起點帶的 part_begun 讓這個物件一定不會出現
        if (isStr(lock.flag) && a.flags.has(lock.flag)) continue; // 起點的預設存檔裡這道鎖已經開了
        if (!arr(lock.solvable_by).some((t) => a.tags.has(t)) && !a.items.has(m[1])) {
          errors.push(`${where}：從 ${a.label} 開始的話解不開：lock.fallback 道具「${m[1]}」拿不到，也沒有能解開的探索標籤`);
        }
      }
    }
  }
  if (lock.on_tag !== undefined) {
    if (!isObj(lock.on_tag)) errors.push(`${where}：lock.on_tag 必須是物件`);
    else {
      for (const [tag, dlg] of Object.entries(lock.on_tag)) {
        if (tags && !tags.includes(tag)) errors.push(`${where}：lock.on_tag 的標籤「${tag}」不在 solvable_by 裡，永遠不會播放`);
        refDialogue(dlg, where, `lock.on_tag.${tag}`, ctx);
      }
    }
  }
  refDialogue(lock.on_item, where, 'lock.on_item', ctx);
  refDialogue(lock.locked, where, 'lock.locked', ctx);
}

// ---------- 對話 ----------

const usesEcho = (effects) => arr(effects).some((e) => has(e, 'use_echo'));
/** 條件成立時是否保證殘響 ≥ 1：echo_gte ≥ 1 的葉，或 all 裡任一子條件保證。any／not 不算。 */
function guaranteesEcho(cond) {
  if (!isObj(cond)) return false;
  if (has(cond, 'echo_gte')) return typeof cond.echo_gte === 'number' && cond.echo_gte >= 1;
  if (has(cond, 'all') && Array.isArray(cond.all)) return cond.all.some(guaranteesEcho);
  return false;
}

function checkDialogue(dlg, file, ctx, story = null) {
  const W = `${file} 對話「${dlg.id}」`;
  const { errors } = ctx;
  if (!Array.isArray(dlg.nodes)) {
    errors.push(`${W}：nodes 必須是陣列`);
    return;
  }
  const nodes = new Map();
  dlg.nodes.forEach((n, i) => {
    if (!isObj(n) || !isStr(n.id)) {
      errors.push(`${W}：第 ${i} 個節點缺少 id`);
      return;
    }
    if (n.id === END) errors.push(`${W}：節點 id 不可以是保留字 END`);
    else if (nodes.has(n.id)) errors.push(`${W}：節點 id「${n.id}」重複`);
    else nodes.set(n.id, n);
  });

  const edges = new Map(); // id → 目標 id 陣列（含 END）
  const target = (where, field, next) => {
    if (next === END) return END;
    if (!isStr(next) || !nodes.has(next)) {
      errors.push(`${where}：${field} 指向不存在的節點「${q(next)}」`);
      return null;
    }
    return next;
  };

  for (const n of nodes.values()) {
    const where = `${W} 節點 ${n.id}`;
    const out = [];
    const hasChoices = n.choices !== undefined;
    const hasNext = n.next !== undefined;
    if (!hasNext && !hasChoices) errors.push(`${where}：必須有 next 或 choices`);
    if (hasNext && hasChoices) errors.push(`${where}：next 與 choices 不可同時存在（語意不明）`);
    if (n.branches !== undefined && hasChoices) errors.push(`${where}：branches 與 choices 不可同時存在`);
    if (n.branches !== undefined && !hasNext) errors.push(`${where}：有 branches 的節點必須有 next（都不成立時走的路）`);
    if (hasNext) out.push(target(where, 'next', n.next));
    if (n.branches !== undefined) {
      if (!Array.isArray(n.branches)) errors.push(`${where}：branches 必須是陣列`);
      else n.branches.forEach((b, i) => {
        const bw = `${where} branches[${i}]`;
        if (!isObj(b)) { errors.push(`${bw}：必須是物件`); return; }
        if (b.if === undefined) errors.push(`${bw}：缺少 if`);
        else checkCond(b.if, bw, ctx);
        out.push(target(bw, 'next', b.next));
      });
    }
    if (hasChoices) {
      if (!Array.isArray(n.choices) || n.choices.length === 0) {
        errors.push(`${where}：choices 必須至少一個選項`);
      } else {
        n.choices.forEach((c, i) => {
          const cw = `${where} choices[${i}]`;
          if (!isObj(c)) { errors.push(`${cw}：必須是物件`); return; }
          if (typeof c.text !== 'string') errors.push(`${cw}：缺少 text`);
          if (c.next === undefined) errors.push(`${cw}：缺少 next`);
          else out.push(target(cw, 'next', c.next));
          if (c.if !== undefined) checkCond(c.if, cw, ctx);
          checkEffects(c.effects, cw, ctx, { story });
          // M8 交織：同一個選項的 can_promote { lineage, rank } 和 promote 要指同一條譜系、同一階
          const promotes = arr(c.effects).filter((e) => isObj(e) && isObj(e.promote)).map((e) => e.promote);
          for (const cp of positiveConditionValues(c.if, 'can_promote').filter(isObj)) {
            for (const p of promotes) {
              if (p.rank === cp.rank && p.lineage !== cp.lineage) errors.push(`${cw}：條件 can_promote { lineage: ${cp.lineage}, rank: ${cp.rank} } 和效果 promote { lineage: ${p.lineage}, rank: ${p.rank} } 的譜系不一致`);
            }
          }
          if (usesEcho(c.effects) && !guaranteesEcho(c.if)) {
            errors.push(`${cw}：有 use_echo 的選項必須用 if 保證 echo_gte ≥ 1（例如 { "echo_gte": 1 }），否則殘響 0 時選了會出錯`);
          }
        });
        if (n.choices.every((c) => isObj(c) && c.if !== undefined)) {
          errors.push(`${where}：至少要有一個沒有 if 的選項，確保永遠有路可走`);
        }
      }
    }
    if (n.text !== undefined && n.text !== null && typeof n.text !== 'string') errors.push(`${where}：text 必須是字串`);
    if (n.speaker !== undefined && n.speaker !== null && typeof n.speaker !== 'string') errors.push(`${where}：speaker 必須是字串或 null`);
    if (n.screen !== undefined && n.screen !== 'dark') errors.push(`${where}：screen 只能是 "dark"`);
    checkEffects(n.effects, where, ctx, { story, node: true });
    if (usesEcho(n.effects)) {
      errors.push(`${where}：use_echo 只能放在選項上（並以 if 的 echo_gte ≥ 1 守門），不可放在節點的 effects`);
    }
    edges.set(n.id, out.filter((t) => t !== null));
  }

  // 可達性：從 start 出發
  if (!nodes.has(dlg.start)) {
    errors.push(`${W}：start 指向不存在的節點「${q(dlg.start)}」`);
    return;
  }
  const reached = new Set([dlg.start]);
  const stack = [dlg.start];
  while (stack.length) {
    for (const t of edges.get(stack.pop()) ?? []) {
      if (t !== END && !reached.has(t)) { reached.add(t); stack.push(t); }
    }
  }
  for (const id of nodes.keys()) if (!reached.has(id)) errors.push(`${W} 節點 ${id}：從 start 走不到`);

  // 死路：反向從 END 出發，找出走得到 END 的節點
  const canEnd = new Set();
  let changed = true;
  while (changed) {
    changed = false;
    for (const [id, outs] of edges) {
      if (!canEnd.has(id) && outs.some((t) => t === END || canEnd.has(t))) { canEnd.add(id); changed = true; }
    }
  }
  for (const id of nodes.keys()) {
    if (!canEnd.has(id)) errors.push(`${W} 節點 ${id}：無法走到 END（只能繞圈的死路）`);
  }
}
