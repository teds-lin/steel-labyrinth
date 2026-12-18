// 與物件互動：面前目標、【調查】、【殘響】、解鎖（DATA-FORMAT「lock」與「探索標籤」）。
import { DIRS, objectsAt, isUnlocked } from './grid.js';
import { ECHO_TAG, hasEcho, spendEcho, echoCharges } from './echo.js';
import { availableFieldTags, lineageFieldTags, abilityTag } from './state.js';
import { FIRST_RANK } from './lineage.js';
import { evalCondition } from './conditions.js';
import { isDreamMap, dreamTarget } from './dream.js';

/** 調查鍵沒找到東西時的提示：學過讀痕者、序章的暫時殘響，以及資料沒有寫 field_empty 時用這一句（見 emptyMessage）。 */
export const NO_TRACE_MESSAGE = '沒有殘留痕跡';
export const NO_CHARGE_MESSAGE = '殘響次數已用盡';
/** 【調查】面前沒有東西（或物件沒有任何可看的內容）時的提示。 */
export const NOTHING_HERE_MESSAGE = '這裡沒什麼特別的';

/**
 * 調查鍵沒找到東西時的提示（面前沒有物件、物件沒有 echo 對話、調查鍵解不開的鎖，三種情況同一句）。
 * 調查鍵是 trace（學過讀痕者、序章的暫時殘響）→「沒有殘留痕跡」；其他 → 目前譜系階 9 的 field_empty[調查鍵的標籤]
 * （和 abilityTag 查的是同一條譜系，提示一定對得上按鍵名稱），資料沒寫就退回「沒有殘留痕跡」。
 */
export function emptyMessage(state, data) {
  const tag = abilityTag(state, data);
  if (tag === ECHO_TAG) return NO_TRACE_MESSAGE;
  const def = (data?.lineages ?? []).find((l) => l?.id === state.lineage.id);
  const texts = (def?.ranks ?? []).find((r) => r?.rank === FIRST_RANK)?.field_empty;
  const text = ownStr(texts, tag);
  return text !== null && text.trim() !== '' ? text : NO_TRACE_MESSAGE;
}

/** 解析 lock.fallback；目前只支援 item:<id>。 */
export function parseFallback(fallback) {
  const m = typeof fallback === 'string' ? /^item:(.+)$/.exec(fallback) : null;
  if (!m) throw new Error(`不支援的 fallback 寫法：${JSON.stringify(fallback)}（目前只支援 item:<id>）`);
  return { kind: 'item', id: m[1] };
}

/** 玩家面前那一格存在的物件（if 成立）；沒有回 null。 */
export function facingTarget(map, state, data) {
  const loc = state.location;
  if (typeof loc?.dir !== 'string' || !Object.hasOwn(DIRS, loc.dir)) return null;
  const d = DIRS[loc.dir];
  return objectsAt(map, state, loc.x + d.dx, loc.y + d.dy)[0] ?? null;
}

/** 玩家面前那一格是不是出口（門口、樓梯：走過去就換地圖）。 */
export function facingExit(map, state) {
  const loc = state.location;
  if (typeof loc?.dir !== 'string' || !Object.hasOwn(DIRS, loc.dir)) return false;
  const d = DIRS[loc.dir];
  return (map.exits ?? []).some((e) => e.x === loc.x + d.dx && e.y === loc.y + d.dy);
}

/** 【調查】：回傳要播放的對話 id（沒有則 null），不改 state。 */
export function look(obj, state) {
  return { state, dialogue: typeof obj.look === 'string' ? obj.look : null };
}

/**
 * 目前可用的解法（不含已解開的情況）。
 * 標籤解法依 solvable_by 順序，cost 為 'echo' 表示要消耗殘響；最後是 fallback 道具。
 */
export function unlockOptions(obj, state, data) {
  const lock = obj.lock;
  if (!lock) return [];
  const all = new Set(availableFieldTags(state, data));
  const free = new Set(lineageFieldTags(state, data));
  const opts = [];
  for (const tag of lock.solvable_by ?? []) {
    if (!all.has(tag)) continue;
    opts.push({ method: 'tag', tag, cost: free.has(tag) ? null : (tag === ECHO_TAG ? 'echo' : null) });
  }
  const fb = parseFallback(lock.fallback);
  if ((state.items?.[fb.id] ?? 0) > 0) opts.push({ method: 'item', item: fb.id, cost: null });
  return opts;
}

// 預設偏好：不花代價的標籤 > 道具 > 要花殘響的標籤（避免玩家有鑰匙還被扣殘響）。
const rank = (o) => (o.method === 'tag' && o.cost === null ? 0 : o.method === 'item' ? 1 : 2);

const ownStr = (obj, k) => (obj !== null && typeof obj === 'object' && Object.hasOwn(obj, k) && typeof obj[k] === 'string' ? obj[k] : null);

/**
 * 嘗試解鎖：tryUnlock(obj, state, data, { method?, tag?, allowCost? })。
 * - method 可指定 'tag'（可再指定 tag）或 'item'；不指定時自動選。
 * - allowCost 預設 false：只考慮免費解法（譜系標籤、道具），沒有就回 locked 對話、不扣殘響。
 *   true 時才允許用暫時殘響的 trace（扣 1 次、崩解 +5）。道具不會被消耗。
 * 回傳 { state, dialogue, unlocked, via: 'tag'|'item'|'already'|null, tag?, item? }。
 */
export function tryUnlock(obj, state, data, opts = {}) {
  const lock = obj?.lock;
  if (!lock) throw new Error(`物件「${obj?.id}」沒有 lock`);
  if (isUnlocked(obj, state)) {
    return { state, dialogue: typeof obj.look === 'string' ? obj.look : null, unlocked: true, via: 'already' };
  }
  let candidates = unlockOptions(obj, state, data);
  if (opts.allowCost !== true) candidates = candidates.filter((o) => o.cost === null);
  if (opts.method) candidates = candidates.filter((o) => o.method === opts.method && (opts.tag === undefined || o.tag === opts.tag));
  const pick = [...candidates].sort((a, b) => rank(a) - rank(b))[0];
  if (!pick) return { state, dialogue: lock.locked ?? null, unlocked: false, via: null };

  let next = pick.cost === 'echo' ? spendEcho(state) : state;
  next = { ...next, flags: { ...next.flags, [lock.flag]: true } };
  if (pick.method === 'tag') {
    return { state: next, dialogue: ownStr(lock.on_tag, pick.tag), unlocked: true, via: 'tag', tag: pick.tag };
  }
  return { state: next, dialogue: lock.on_item ?? null, unlocked: true, via: 'item', item: pick.item };
}

/** 調查鍵的標籤（state.js 的 abilityTag）是不是譜系本身已提供（此時【殘響】／調查鍵免費、不限次數）。 */
const keyIsFree = (tag, state, data) => lineageFieldTags(state, data).includes(tag);

/**
 * HUD 用：{ free:譜系已提供調查鍵的標籤, charges:剩餘暫時殘響次數, usable:現在按調查鍵有沒有用, tag:調查鍵的標籤 }。
 * tag 是 trace 時調查鍵叫「回溯」（學過讀痕者），其他依目前譜系（畫面用 field_labels 顯示名稱）。
 */
export function echoAvailable(state, data) {
  const tag = abilityTag(state, data);
  const free = keyIsFree(tag, state, data);
  const charges = echoCharges(state);
  return { free, charges, usable: free || charges > 0, tag };
}

/**
 * 【殘響】（調查鍵）：echo(obj, state, data)。調查鍵的標籤 K 由 abilityTag 決定：學過讀痕者是 trace，
 * 沒學過的是目前譜系階 9 的探索標籤，還沒有譜系時是暫時殘響的 trace。
 * - 譜系已提供 K → 免費（不扣次數、不加崩解）。
 * - 否則次數為 0 → NO_CHARGE_MESSAGE，不改 state。
 * - 對尚未解開、且 solvable_by 含 K 的 lock 物件 → 以 K 解開（暫時殘響時扣 1 次）。
 * - 物件有 echo 對話 → 回傳該對話（暫時殘響時扣 1 次）。
 * - 否則 → emptyMessage（學過讀痕者「沒有殘留痕跡」，其他依譜系），不扣次數。
 * - M5：鎖不吃 K，但譜系提供的其他免費標籤（voice、shadow）解得開 → 以那個標籤解開（最先判斷；不扣次數、不加崩解、
 *   不用道具）。回傳值一律帶 unlock：這次解開了鎖時為 { via:'tag', tag }，否則 null。
 */
export function echo(obj, state, data) {
  const key = abilityTag(state, data);
  // M5：鎖不吃調查鍵的標籤、但譜系提供的其他免費標籤（voice、shadow…）解得開 → 直接用那個標籤（不用道具、不花代價、不看殘響次數）
  if (obj.lock && !isUnlocked(obj, state) && !(obj.lock.solvable_by ?? []).includes(key)) {
    const r = tryUnlock(obj, state, data, { method: 'tag', allowCost: false });
    if (r.unlocked) return { ...r, unlock: { via: 'tag', tag: r.tag } };
  }
  const free = keyIsFree(key, state, data);
  if (!free && !hasEcho(state)) return { state, dialogue: null, message: NO_CHARGE_MESSAGE, unlock: null };
  if (obj.lock && !isUnlocked(obj, state) && (obj.lock.solvable_by ?? []).includes(key)) {
    const r = tryUnlock(obj, state, data, { method: 'tag', tag: key, allowCost: true });
    return { ...r, unlock: r.unlocked ? { via: 'tag', tag: key } : null };
  }
  if (typeof obj.echo === 'string') return { state: free ? state : spendEcho(state), dialogue: obj.echo, unlock: null };
  return { state, dialogue: null, message: emptyMessage(state, data), unlock: null };
}

/**
 * 【調查】：investigate(obj, state, data) → { state, dialogues, unlocked, unlock }
 * unlock（M5）：這次調查解開了鎖時為 { via:'tag'|'item', tag（標籤解開時的標籤，道具時 null） }，否則 null（畫面播借聲／換影演出用）。
 * 調查絕不消耗殘響。dialogues 是依序要播的對話 id（畫面層依序播放，每段用前一段結束後的 state）。
 * - 一般物件：[look]（沒有 look 則空陣列），unlocked 為 null。
 * - 已解開的 lock 物件：[look]，unlocked true。
 * - 鎖著：先 look，再嘗試免費解法（譜系標籤、道具）；成功接 on_tag／on_item，失敗接 locked。
 *   locked 只在沒有 look 時代替它（也就是 [locked]）——有 look 時是 [look, locked]。
 * - 物件有 battle（遭遇 id）時回傳值多一個 battle 鍵：畫面播完 dialogues 後開戰。
 * - 現實地圖的 dream 物件（dream.if 成立）多一個 dream 鍵 { map, spawn }：畫面播完後問「入夢」。
 * - 夢客物件多一個 guest 鍵（夢客 id）。
 * 注意：回傳的 state 已含解鎖旗標。這一次才解開、又有 look 時多一個 lookFirst: true：呼叫端要先用原本的 state 播 dialogues[0]（look），
 *   播完再套用解鎖、播其餘對話（畫面是 MapScene.lookThenUnlock），以 lock.flag 分歧的 look 才會說「鎖著」。
 */
export function investigate(obj, state, data) {
  const out = investigateInner(obj, state, data);
  if (typeof obj?.battle === 'string') out.battle = obj.battle; // 播完 dialogues 後開戰
  // 鐘塔之夢：現實地圖的 dream 物件（if 成立）→ look 之後多一個「入夢」選項；夢客回傳 guest id
  if (obj?.dream !== null && typeof obj?.dream === 'object' && !Array.isArray(obj.dream)) {
    const here = (data?.maps ?? []).find((m) => m?.id === state?.location?.map);
    const ok = obj.dream.if === undefined || evalCondition(obj.dream.if, out.state);
    const target = ok && !isDreamMap(here) ? dreamTarget(obj, data) : null;
    if (target) out.dream = target;
  }
  if (typeof obj?.guest === 'string' && obj.guest !== '') out.guest = obj.guest;
  return out;
}

function investigateInner(obj, state, data) {
  const lookId = typeof obj?.look === 'string' ? obj.look : null;
  if (!obj?.lock) return { state, dialogues: lookId ? [lookId] : [], unlocked: null, unlock: null };
  if (isUnlocked(obj, state)) return { state, dialogues: lookId ? [lookId] : [], unlocked: true, unlock: null };
  const r = tryUnlock(obj, state, data, { allowCost: false });
  const dialogues = [lookId, r.dialogue].filter((d) => typeof d === 'string');
  const unlock = r.unlocked ? { via: r.via, tag: r.via === 'tag' ? r.tag : null } : null;
  // 這一次才解開、又有 look：look 要在還沒開的狀態播（不然會先說「門開著」才開鎖），播完再套用 state
  return { state: r.state, dialogues, unlocked: r.unlocked, unlock, ...(r.unlocked && lookId ? { lookFirst: true } : {}) };
}
