// 內容資料檢查（DATA-FORMAT 的所有硬規則）。純函式、不丟例外、不修改輸入；
// 瀏覽器（開發模式自檢）與 tools/check-data.mjs 共用。
// bundle = { manifest, tiles, items, lineages:[], maps:[], story:[], characters?:[], skills?:[], enemies?:[], encounters?:[] }
// （四個戰鬥檔案可以省略，視為空陣列：序章資料沒有它們。）
import { checkCondition, DATA_CONDITIONS } from './conditions.js';
import { checkEffect } from './effects.js';
import { DIRS } from './grid.js';
import { ECHO_TAG } from './echo.js';
import { STAT_KEYS, HERO_ID, MAX_PARTY } from './stats.js';
import { checkBattleEffect } from './battle/effects.js';
import { checkBattleCondition } from './battle/ai.js';
import { newGameAt } from './chapter.js';
import { sanitizeLoadedState, serialize, deserialize } from './save.js';
import { partyOverflow } from './party-flow.js';

const END = 'END';
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v !== '';
const arr = (v) => (Array.isArray(v) ? v : []);
const q = (v) => (typeof v === 'string' ? v : JSON.stringify(v));
const has = (obj, k) => isObj(obj) && Object.hasOwn(obj, k); // 不用 in：避免原型鍵（toString…）混過
const isBool = (v) => typeof v === 'boolean';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const SKILL_TARGETS = ['enemy', 'enemy_all', 'ally', 'ally_all', 'self'];
const ON_LOSE = ['retry', 'continue'];
/** 規格補充 2 第 10 條：遭遇的初始敵人上限、含召喚時同時在場的上限。 */
const MAX_ENCOUNTER_ENEMIES = 3;
const MAX_ENEMIES_ON_FIELD = 4;
/** 規格補充 2 第 5 條：階段對話只能用的效果。 */
const PHASE_DIALOGUE_EFFECTS = ['set_flag', 'clear_flag'];
/** 物件裡不在 allowed 清單的鍵（_ 開頭的私有註記發布前會剝除，這裡放行）。 */
const extraKeys = (obj, allowed) => Object.keys(obj).filter((k) => !allowed.includes(k) && !k.startsWith('_'));

/** 回傳錯誤字串陣列；空陣列代表資料合法。 */
export function validateBundle(bundle) {
  const errors = [];
  try {
    run(bundle, errors);
  } catch (e) {
    errors.push(`檢查器內部錯誤（資料形狀可能嚴重錯誤）：${e?.message ?? e}`);
  }
  return errors;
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

function run(bundle, errors) {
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

  const ctx = { errors, tiles, items, maps, dialogues, lineages, storyIds, characters, skills, enemies, encounters, guests, storyById: new Map(), free: null, endingIds: new Map() };
  // M8 交織：哪些譜系用 set_lineage 取得、哪些只靠交織到達（交織進來的最高階位）；所有譜系的共鳴事件
  ctx.lineageEntry = scanLineageEntries(bundle);
  ctx.bundle = bundle;
  ctx.allEndings = new Set(arr(bundle.story).flatMap((s) => (isObj(s) ? arr(s.endings) : [])).map((e) => e?.id).filter(isStr));
  ctx.resonanceEvents = [...lineages.values()].some((l) => Array.isArray(l.resonance_events))
    ? new Set([...lineages.values()].flatMap((l) => arr(l.resonance_events))) : null;
  checkWeaveCounts(lineages, errors);
  ctx.free = analyzeFree(bundle, ctx);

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
  checkCharacters(characters, ctx);
  for (const sk of skills.values()) checkSkill(sk, ctx);
  for (const en of enemies.values()) checkEnemy(en, ctx);
  for (const enc of encounters.values()) checkEncounter(enc, ctx);
  arr(bundle.story).forEach((story) => { if (isObj(story) && isStr(story.id)) checkStoryMeta(story, errors, ctx); });
  checkPartySkills(ctx);
  checkPartyLimit(bundle, ctx);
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
    if (r.potion !== undefined) checkPotion(r.potion, where, ctx);
    // M5 整合：探索標籤的顯示名稱（畫面讀資料，沒有就顯示標籤 id）
    if (r.field_labels !== undefined) {
      if (!isObj(r.field_labels)) errors.push(`${where} 的 field_labels 必須是物件（{ 標籤: 顯示名稱 }）`);
      else {
        for (const [tag, label] of Object.entries(r.field_labels)) {
          if (!arr(r.field).includes(tag)) errors.push(`${where} 的 field_labels 有「${tag}」，但這個階位的 field 沒有這個標籤`);
          if (!(typeof label === 'string' && label.trim() !== '')) errors.push(`${where} 的 field_labels.${tag} 必須是非空字串`);
        }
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
  // M8：其他起點：起點之後還要晉升的階位（起點帶的譜系、或之後交織進來的譜系，階位比目前低的），材料要從起點拿得到
  for (const a of arr(free.alts)) {
    for (const [id, cur] of a.lineages) {
      const lin = ctx.lineages.get(id);
      for (const r of arr(lin?.ranks)) {
        if (!isObj(r) || !Number.isInteger(r.rank) || r.rank >= cur || !isObj(r.potion)) continue;
        for (const m of arr(r.potion.materials)) {
          if (isObj(m) && isStr(m.item) && ctx.items.has(m.item) && !a.items.has(m.item)) {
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
        if (!free.items1.has(m.item) && !free.items2.has(m.item)) {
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
      checkEffects(item.field_effects, `${where} field_effects`, ctx);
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
    if (e.type === 'reveal_intent' && (e.on === 'self' || !['enemy', 'enemy_all'].includes(target))) {
      errors.push(`${where}：${field}[${i}] reveal_intent 只能用在以敵人為目標（enemy／enemy_all）的技能`);
    }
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
 * 主角：沒有譜系、以及每個譜系的每個階位；隊友：自己譜系的每個階位。能力值＝base＋該階位以上（rank ≥）各階的 stats。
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
        if (!isObj(r) || !Number.isInteger(r.rank) || r.rank < k.rank || !isObj(r.stats)) continue;
        for (const key of STAT_KEYS) if (isNum(r.stats[key])) st[key] += r.stats[key];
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
  if (!Number.isInteger(en.rank)) errors.push(`${where}：rank 必須是整數`);
  checkStatBlock(en.stats, `${where} 的 stats`, errors);
  checkSkillList(en.skills, where, ctx);
  if (!Array.isArray(en.ai) || en.ai.length === 0) {
    errors.push(`${where}：ai 必須是至少一條規則的陣列`);
  } else {
    en.ai.forEach((rule, i) => checkAiRule(rule, `${where} ai[${i}]`, ctx, en.skills));
    if (!en.ai.some((rule) => isObj(rule) && rule.if === undefined)) errors.push(`${where}：ai 至少要有一條沒有 if 的規則（確保永遠有行動可選）`);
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
      checkEffects(enc.on_win.effects, `${where} on_win`, ctx);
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
    errors.push(`${W}：缺少 end_screen（{ title, subtitle }）`);
    return;
  }
  for (const k of ['title', 'subtitle']) {
    if (!isStr(story.end_screen[k])) errors.push(`${W}：end_screen.${k} 必須是非空字串`);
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
}

// ---------- 結局（M5） ----------

const ENDING_ID_RE = /^[a-z0-9_]{1,32}$/;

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
    case 'not_flag': return true;
    case 'not': return true;
    case 'echo_gte': return typeof v === 'number' && v <= 0;
    case 'lineage': return world.lineages.has(v);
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

// defs：譜系定義（ctx.lineages），can_promote／promote 查 potion 用；resonance／collapse：是否已收集到會增加共鳴／崩解的效果。
// lineageFrom：每條譜系是從哪一階起算的（set_lineage＝9 以上全部；交織＝交織的階位），之後的同譜系晉升沿用，不會連帶拿到更低階的標籤。
const newWorld = (ctx) => ({ flags: new Set(), items: new Set(), party: new Set(), ammo: false, lineages: new Map(), lineageFrom: new Map(), tags: new Set(), defs: ctx.lineages, resonance: false, collapse: false });
const cloneWorld = (w) => ({ flags: new Set(w.flags), items: new Set(w.items), party: new Set(w.party), ammo: w.ammo, lineages: new Map(w.lineages), lineageFrom: new Map(w.lineageFrom), tags: new Set(w.tags), defs: w.defs, resonance: w.resonance, collapse: w.collapse });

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
 * g.from（選填）：交織時新譜系只從交織的階位開始（只加 rank ≤ from 的標籤，不會連帶拿到新譜系 9～7 的標籤）。
 */
function grantLineage(world, g, ctx) {
  const def = ctx.lineages.get(g.id);
  if (!def || !Number.isInteger(g.rank)) return false;
  let changed = false;
  const cur = world.lineages.get(g.id);
  if (cur === undefined || g.rank < cur) { world.lineages.set(g.id, g.rank); changed = true; }
  // g.from：交織時是交織的階位；同譜系晉升沿用這條譜系起算的階位；set_lineage（沒有 from、也不是晉升）是 9 以上全部
  const from = Number.isInteger(g.from) ? g.from : (g.promote ? (world.lineageFrom.get(g.id) ?? Infinity) : Infinity);
  const prevFrom = world.lineageFrom.get(g.id);
  if (prevFrom === undefined || from > prevFrom) { world.lineageFrom.set(g.id, from); changed = true; }
  for (const r of arr(def.ranks)) {
    if (!isObj(r) || !Number.isInteger(r.rank) || r.rank < g.rank || r.rank > from) continue;
    for (const t of arr(r.field)) if (isStr(t) && !world.tags.has(t)) { world.tags.add(t); changed = true; }
  }
  return changed;
}

/**
 * 一個階段的不動點：從 startMaps 與 entries（{ dlg, map }：在哪張地圖上播的對話）出發，反覆擴張直到不再變化。
 * - 入口：entries；可達地圖的 on_enter、if 可能成立的觸發點（dialogue 與 battle）、有 requires 的出口 blocked、
 *   可見（if 可能成立）物件的 look、battle 與 lock.locked；lock 的 on_item 只有在「fallback 道具已在集合中」時才算，
 *   同時把 lock.flag 加入旗標集合。
 * - lineageActive（喝下靈劑之後的階段）：world.tags 裡的標籤可以免費解開 solvable_by 含該標籤的 lock（走 on_tag），
 *   有 trace 時物件的【殘響】對話也免費。
 * - 出口 requires 可能成立 → 目的地圖可達；goto、chapter_end 對應章節的 end_screen.continue → 目的地圖可達，其 dialogue 在該地圖播放。
 * - 遭遇（battle 效果、物件／觸發點的 battle）假設打得贏：on_win.effects 與 on_win.dialogue 算入（在觸發它的地圖播放）。
 *   戰鬥中 phases 的 dialogue 不算（不保證會觸發）。
 * - 對話內沿 next／branches／choices 走；branch／choice 的 if 要可能成立才走；帶 use_echo 的節點或選項不往下走、不算它的效果。
 * - 收集 set_flag／give_item／join_party／set_party／give_ammo；set_lineage 記成 grant（第一階段不生效，第二階段立即生效）。
 * 物件 echo（第一階段）與 lock.on_tag（沒有對應的免費標籤時）不算入口；沒人引用的孤兒對話不算。
 */
function explore(ctx, { world, startMaps, entries, lineageActive }) {
  const maps = new Set(startMaps.filter((m) => ctx.maps.has(m)));
  const ents = [];
  const entKeys = new Set();
  const grants = [];
  const grantKeys = new Set();
  const costly = (effects) => arr(effects).some((e) => has(e, 'use_echo'));
  let changed = true;
  const addEntry = (dlg, map) => {
    const key = `${dlg}@${map}`;
    if (!isStr(dlg) || entKeys.has(key)) return;
    entKeys.add(key);
    ents.push({ dlg, map });
    changed = true;
  };
  for (const e of entries) addEntry(e.dlg, e.map);
  const addMap = (id) => { if (ctx.maps.has(id) && !maps.has(id)) { maps.add(id); changed = true; } };
  const addFlag = (f) => { if (isStr(f) && !world.flags.has(f)) { world.flags.add(f); changed = true; } };
  const addDest = (d) => {
    if (!isObj(d) || !isStr(d.map) || !ctx.maps.has(d.map)) return;
    addMap(d.map);
    if (d.dialogue !== undefined) addEntry(d.dialogue, d.map);
  };

  let walked;
  let encWalked;
  const collect = (effects, mapCtx, dlgId) => {
    for (const e of arr(effects)) {
      if (!isObj(e)) continue;
      if (has(e, 'give_item') && isStr(e.give_item) && !world.items.has(e.give_item)) { world.items.add(e.give_item); changed = true; }
      if (has(e, 'set_flag')) addFlag(e.set_flag);
      if (has(e, 'join_party') && isStr(e.join_party) && !world.party.has(e.join_party)) { world.party.add(e.join_party); changed = true; }
      // M8：一次換整隊的隊友也可能在隊上（只加不刪，同離隊不移除的保守模型）
      for (const id of has(e, 'set_party') ? arr(e.set_party) : []) if (isStr(id) && !world.party.has(id)) { world.party.add(id); changed = true; }
      if (has(e, 'give_ammo') && !world.ammo) { world.ammo = true; changed = true; }
      if (has(e, 'resonance') && !world.resonance) { world.resonance = true; changed = true; }
      if (has(e, 'collapse') && typeof e.collapse === 'number' && e.collapse > 0 && !world.collapse) { world.collapse = true; changed = true; }
      // M5 晉升：喝下靈劑之後的階段，材料都能免費取得時才算晉升（新階位的 field 標籤隨之免費）；硬喝會增加崩解
      const weave = isObj(e.promote) && e.promote.weave === true;
      if (has(e, 'promote') && isObj(e.promote) && lineageActive
        && (weave ? weavable(world, e.promote.lineage, e.promote.rank) : promotable(world, e.promote.lineage, e.promote.rank))) {
        // 交織：新譜系只從交織的階位開始（from＝rank）；同譜系晉升：沿用這條譜系起算的階位（lineageFrom）
        if (grantLineage(world, { id: e.promote.lineage, rank: e.promote.rank, from: weave ? e.promote.rank : undefined, promote: true }, ctx)) changed = true;
        const fc = arr(ctx.lineages.get(e.promote.lineage)?.ranks).find((r) => isObj(r) && r.rank === e.promote.rank)?.potion?.forced_collapse;
        if (typeof fc === 'number' && fc > 0 && !world.collapse) { world.collapse = true; changed = true; }
      }
      // M5 交換：開啟交換介面後，if 可能成立、give 都能免費取得的交換，get 也算免費取得
      if (has(e, 'open_trade')) {
        for (const t of arr(ctx.guests.get(e.open_trade)?.defs).flatMap((d) => arr(d.guest.trades))) { // 各章的交換表都算
          if (!isObj(t) || !maybe(t.if, world) || !arr(t.give).every((g) => isObj(g) && world.items.has(g.item))) continue;
          for (const g of arr(t.get)) if (isObj(g) && isStr(g.item) && !world.items.has(g.item)) { world.items.add(g.item); changed = true; }
        }
      }
      if (has(e, 'set_lineage') && isObj(e.set_lineage)) {
        const g = { id: e.set_lineage.id, rank: e.set_lineage.rank, map: mapCtx, dlg: dlgId };
        const key = `${g.id}:${g.rank}@${g.map}:${g.dlg}`;
        if (!grantKeys.has(key)) { grantKeys.add(key); grants.push(g); }
        if (lineageActive && grantLineage(world, g, ctx)) changed = true;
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
      .some((x) => isObj(x) && x.type === 'collapse' && typeof x.amount === 'number' && x.amount > 0)))) { world.collapse = true; changed = true; }
    const onWin = isObj(enc.on_win) ? enc.on_win : {};
    collect(onWin.effects, mapCtx, isStr(onWin.dialogue) ? onWin.dialogue : null);
    walk(onWin.dialogue, mapCtx);
  };
  const walk = (id, mapCtx) => {
    const dlg = isStr(id) ? ctx.dialogues.get(id)?.dlg : undefined;
    const key = `${id}@${mapCtx}`;
    if (!dlg || !Array.isArray(dlg.nodes) || walked.has(key)) return;
    walked.add(key);
    const nodes = new Map(dlg.nodes.filter((n) => isObj(n) && isStr(n.id)).map((n) => [n.id, n]));
    const seen = new Set();
    const stack = [dlg.start];
    while (stack.length) {
      const nid = stack.pop();
      if (seen.has(nid) || !nodes.has(nid)) continue;
      seen.add(nid);
      const n = nodes.get(nid);
      if (costly(n.effects)) continue;
      collect(n.effects, mapCtx, id);
      if (isStr(n.next)) stack.push(n.next);
      for (const b of arr(n.branches)) if (isObj(b) && isStr(b.next) && maybe(b.if, world)) stack.push(b.next);
      for (const c of arr(n.choices)) {
        if (!isObj(c) || costly(c.effects) || !maybe(c.if, world)) continue;
        collect(c.effects, mapCtx, id);
        if (isStr(c.next)) stack.push(c.next);
      }
    }
  };

  while (changed) {
    changed = false;
    walked = new Set();
    encWalked = new Set();
    for (let i = 0; i < ents.length; i++) walk(ents[i].dlg, ents[i].map);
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
        if (lineageActive && world.tags.has(ECHO_TAG)) walk(obj.echo, mapId);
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
  return { world, maps, grants };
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
  const start = isObj(bundle.manifest) && isObj(bundle.manifest.start) ? bundle.manifest.start : {};
  const s1 = explore(ctx, { world: newWorld(ctx), startMaps: [start.map], entries: [{ dlg: start.dialogue, map: start.map }], lineageActive: false });
  let s2 = null;
  if (s1.grants.length) {
    const world = cloneWorld(s1.world);
    for (const g of s1.grants) grantLineage(world, g, ctx);
    s2 = explore(ctx, {
      world,
      startMaps: s1.grants.map((g) => g.map),
      entries: s1.grants.filter((g) => isStr(g.dlg)).map((g) => ({ dlg: g.dlg, map: g.map })),
      lineageActive: true,
    });
  }
  const out = {
    items1: s1.world.items, maps1: s1.maps,
    items2: s2 ? s2.world.items : new Set(), maps2: s2 ? s2.maps : new Set(), tags2: s2 ? s2.world.tags : new Set(),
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
    const r = explore(ctx, { world, startMaps: [a.map], entries: isStr(a.dialogue) ? [{ dlg: a.dialogue, map: a.map }] : [], lineageActive });
    out.alts.push({ label: `manifest.json：alt_starts[${i}]（${a.id}）`, items: r.world.items, maps: r.maps, tags: r.world.tags, lineages: r.world.lineages, flags: r.world.flags });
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
    for (const id of conditionRefs(cond, 'lineage')) if (!ctx.lineages.has(id)) ctx.errors.push(`${where}：條件引用不存在的譜系「${id}」`);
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

/** opts.story：效果所在對話的章節 id（道具 field_effects、遭遇 on_win 沒有章節）。 */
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
    if (obj.lock !== undefined) checkLock(obj.lock, where, ctx, map.id);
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

function checkLock(lock, where, ctx, mapId) {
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
    else if (!freelySolvable(lock, m[1], mapId, ctx.free)) {
      errors.push(`${where}：lock.fallback 道具「${m[1]}」無法從免費入口取得（不花殘響、沒有譜系時，必須能從 start／可達地圖的 on_enter／觸發點／look／locked、或已能用道具開的鎖的 on_item 對話裡拿到；條件不可能成立的選項／branch／物件／觸發點／出口、物件 echo、lock.on_tag、要花殘響的選項、孤兒對話、以及只靠這道鎖自己 on_item 的循環都不算）`);
    } else {
      // M8：從其他起點到得了這張地圖時，起點的玩家也要解得開（起點的預設存檔沒有主線前面拿到的東西）
      for (const a of arr(ctx.free.alts)) {
        if (!a.maps.has(mapId)) continue;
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
    checkEffects(n.effects, where, ctx, { story });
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
