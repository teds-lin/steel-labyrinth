// 遊戲事實狀態：建立新遊戲、計算探索標籤、推導能力值。
import { sanitizeName } from './name.js';
import { ECHO_TAG, TRACE_LINEAGE, hasEcho } from './echo.js';
import { CURRENT_VERSION, MAX_ECHO_CHARGES } from './save.js';
import { HERO_ID, reachedRanksOf, deriveStats as deriveCharStats } from './stats.js';
import { entryFieldTag, entryFieldTags } from './lineage.js';

/** manifest.start.echo_charges 沒寫時的殘響次數。序章在 manifest 裡寫 3。 */
export const DEFAULT_ECHO_CHARGES = 0;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const findById = (list, id) => (Array.isArray(list) ? list.find((x) => x?.id === id) : undefined);

/**
 * 建立初始狀態。maps（選填）用來把 start.spawn 解析成座標；
 * 未提供時 location 帶 spawn、x/y 為 null，由 grid.enterMap 解析。
 */
export function newGame({ name, manifest, maps } = {}) {
  const start = manifest?.start;
  if (!start || typeof start.map !== 'string') throw new Error('manifest 缺少 start.map');
  const echoCharges = start.echo_charges ?? DEFAULT_ECHO_CHARGES;
  if (!Number.isInteger(echoCharges) || echoCharges < 0 || echoCharges > MAX_ECHO_CHARGES) {
    throw new Error(`manifest.start.echo_charges 必須是 0～${MAX_ECHO_CHARGES} 的整數，實際為 ${JSON.stringify(start.echo_charges)}`);
  }
  let location = { map: start.map, spawn: start.spawn, x: null, y: null, dir: 'down' };
  if (maps !== undefined) {
    const map = findById(maps, start.map);
    if (!map) throw new Error(`找不到起始地圖「${start.map}」`);
    const sp = findById(map.spawns, start.spawn);
    if (!sp) throw new Error(`起始地圖「${start.map}」找不到 spawn「${start.spawn}」`);
    location = { map: map.id, x: sp.x, y: sp.y, dir: sp.dir ?? 'down' };
  }
  return {
    schema_version: CURRENT_VERSION,
    player: { name: sanitizeName(name) },
    lineage: null,
    location,
    flags: {},
    items: {},
    echo: { charges: echoCharges },
    collapse: 0,
    resonance: {},
    chapter: manifest.chapters?.[0] ?? null,
    chapter_done: [],
    playtime_s: 0,
    party: [{ id: HERO_ID, hp: null, sp: null }], // null＝滿值（上限由 deriveStats 算）
    ammo: 0,
    pending: null,
    dream_return: null, // 存檔 v3：夢境中記住的現實位置（{ map, x, y, dir }）
    promotions: [], // 存檔 v4：晉升紀錄 [{ lineage, rank, forced, chapter }]
    ending: null, // 存檔 v4：結局 id（resolveEnding 寫入）
    allies: {}, // 存檔 v5：隊友的階位 { <id>: { rank } }（沒有就用 characters.json 的預設）
    playtime_base: 0, // 存檔 v5：時間起點（第二部開始時記下 playtime_s）
  };
}

/** 目前譜系已達到的階位（rank 數字 >= 目前階位）。找不到譜系回空陣列。 */
function reachedRanks(state, data) {
  return reachedRanksOf(state?.lineage, data);
}

/**
 * 入門感官：起點（learned[0]）不是讀痕者的主角，交織時也拿到新譜系階 9 的探索標籤（learned 第二段起，每一段一份）。
 * 只給探索標籤；能力值與技能照 stats.js 的 reachedRanksOf（新譜系只從交織的階位開始）。
 * 讀痕者起點、只有一段、沒有 learned 的舊狀態（含捷徑起點）都不適用。
 * hasEntrySense 判斷適不適用（直接看 learned 本身；畫面層 m5-view 共用），entrySenseTags 給標籤。
 */
export function hasEntrySense(learned) {
  return Array.isArray(learned) && learned.length >= 2 && isObj(learned[0]) && learned[0].id !== TRACE_LINEAGE;
}
function entrySenseTags(state, data) {
  const learned = state?.lineage?.learned;
  if (!hasEntrySense(learned)) return [];
  return learned.slice(1).flatMap((seg) => (isObj(seg) ? entryFieldTags(findById(data?.lineages, seg.id)) : []));
}

/** 譜系提供的永久標籤（排序、不重複）＝已達到階位的 field ∪ 入門感官。 */
export function lineageFieldTags(state, data) {
  const tags = new Set([...reachedRanks(state, data).flatMap((r) => (Array.isArray(r.field) ? r.field : [])), ...entrySenseTags(state, data)]);
  return [...tags].sort();
}

/**
 * 調查鍵（E 鍵、觸控的能力鍵）用的探索標籤：
 * - 主角有 trace（讀痕者起點、或起點不是讀痕者而交織成讀痕者時的入門感官）：trace（「回溯」）。
 *   學過讀痕者的主角一定有 trace（讀痕者階 9 的探索標籤），讀痕者起點的存檔一律是這個。
 * - 沒學過讀痕者：目前譜系階 9 的第一個探索標籤（顯示名稱用它的 field_labels，沒找到東西的提示用 field_empty），要是主角已經有這個標籤。
 * - 還沒有譜系、或目前譜系階 9 沒有可用的標籤：trace（序章的暫時殘響，有次數限制）。
 */
export function abilityTag(state, data) {
  const lin = state?.lineage;
  if (!isObj(lin)) return ECHO_TAG;
  const tags = lineageFieldTags(state, data);
  if (tags.includes(ECHO_TAG)) return ECHO_TAG;
  const own = entryFieldTag(findById(data?.lineages, lin.id));
  return own !== undefined && tags.includes(own) ? own : ECHO_TAG;
}

/** 暫時能力提供的標籤（序章：殘響 > 0 時提供 trace）。 */
export function temporaryFieldTags(state) {
  return hasEcho(state) ? [ECHO_TAG] : [];
}

/** 目前可用的探索標籤＝譜系已達階位的 field ∪ 暫時能力。 */
export function availableFieldTags(state, data) {
  return [...new Set([...lineageFieldTags(state, data), ...temporaryFieldTags(state)])].sort();
}

/**
 * 能力值：轉呼叫 stats.js。
 * - 新介面 deriveStats(charId, state, data)。
 * - M1 舊介面 deriveStats(state, data)：等同 deriveStats('hero', state, data)。
 */
export function deriveStats(...args) {
  if (typeof args[0] === 'string') return deriveCharStats(args[0], args[1], args[2]);
  return deriveCharStats(HERO_ID, args[0], args[1]);
}
