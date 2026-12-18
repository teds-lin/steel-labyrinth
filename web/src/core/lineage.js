// 主角的譜系狀態 { id, rank, learned }（存檔 v5）。
// learned：依序記下每一段走過的譜系與階位範圍 [{ id, from, to }]（from ≥ to，數字越小越強）；
// 段與段相接（下一段的 from ＝ 上一段的 to − 1），最後一段就是目前的譜系與階位。
// 只走一條譜系時只有一段 { id, from: 9, to: rank }；交織（換到同一源流的另一條譜系）時多一段。

/** 譜系的起始階位（所有譜系都從 9 開始）。 */
export const FIRST_RANK = 9;
/** learned 的段數上限：全作最多交織兩次（3 段），留一點餘裕；段與段相接、都在 9～1，本來最多也只有 9 段。 */
export const MAX_LEARNED = 4;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isId = (v) => typeof v === 'string' && v !== '' && v.length <= 32;

/** 一段 { id, from, to }：只有這三個欄位、id 是非空字串（≤ 32）、from ≥ to、都在 1～9。 */
function isSegment(s) {
  return isObj(s) && Object.keys(s).length === 3 && isId(s.id)
    && Number.isInteger(s.from) && Number.isInteger(s.to) && s.from >= s.to && s.to >= 1 && s.from <= FIRST_RANK;
}

/**
 * learned 的格式是否合法（不看內容資料）：1～MAX_LEARNED 段、每段合法、第一段從 9 開始、
 * 段與段相接、相鄰兩段是不同的譜系（交織＝改走另一條）、最後一段和 id／rank 一致。
 * 同一源流要對照內容資料，在 save.js 的 sanitizeLoadedState 檢查（交織階位 weave_at 等譜系資料加上後再補）。
 * 同一源流裡換回原本的譜系（A→B→A）是允許的：交織只要求「改走另一條」。
 */
export function isLearnedValid(lin) {
  const l = lin?.learned;
  if (!Array.isArray(l) || l.length < 1 || l.length > MAX_LEARNED || !l.every(isSegment)) return false;
  if (l[0].from !== FIRST_RANK) return false;
  for (let i = 1; i < l.length; i++) if (l[i].from !== l[i - 1].to - 1 || l[i].id === l[i - 1].id) return false;
  const last = l[l.length - 1];
  return last.id === lin.id && last.to === lin.rank;
}

/** 剛喝下某條譜系的某一階（set_lineage）：只有一段，從 9 到 rank。 */
export function freshLineage(id, rank) {
  return { id, rank, learned: [{ id, from: FIRST_RANK, to: rank }] };
}

/**
 * 取得 learned 的複本。舊程式的 state（沒有 learned）當成只走過這一條譜系；
 * 有 learned 卻不合法是程式錯誤，直接丟錯（不悄悄重設成單一段，否則交織紀錄會不見）。
 */
export function learnedOf(lin) {
  if (!isObj(lin)) return [];
  if (!Object.hasOwn(lin, 'learned')) return [{ id: lin.id, from: FIRST_RANK, to: lin.rank }];
  if (!isLearnedValid(lin)) throw new Error(`譜系狀態的 learned 不合法：${JSON.stringify(lin.learned)}`);
  return lin.learned.map((s) => ({ ...s }));
}

/** 補上 learned（舊程式在記憶體中建立、還沒有 learned 的 state）；已有的不動（不合法的交給讀檔驗證擋下）；null 照舊回 null。 */
export function withLearned(lin) {
  if (!isObj(lin)) return lin ?? null;
  if (Object.hasOwn(lin, 'learned')) return lin;
  return { ...lin, learned: [{ id: lin.id, from: FIRST_RANK, to: lin.rank }] };
}

/** 同一條譜系晉升到 rank：最後一段的 to 改成 rank（前面的段保留）。 */
export function withRank(lin, rank) {
  const learned = learnedOf(lin);
  learned[learned.length - 1] = { ...learned[learned.length - 1], to: rank };
  return { id: lin.id, rank, learned };
}

/** 交織：改走 id 這條譜系的階位 rank（learned 多一段 { id, from: rank, to: rank }，前面的段保留）。 */
export function withWeave(lin, id, rank) {
  return { id, rank, learned: [...learnedOf(lin), { id, from: rank, to: rank }] };
}

/**
 * 條件 lineage_start／lineage_learned、夢客的衍生旗標用：learned 各段的譜系 id（依序）。
 * - lineage 不是物件（還沒有譜系）、或 learned 是 null（不合法的狀態）→ 空陣列；
 * - 沒有 learned 的舊狀態 → 照 learnedOf 當成只走過目前譜系；
 * - 不驗證 learned 的格式、不丟錯（畫面與條件求值不可以因為這裡中斷；不合法的存檔由讀檔驗證擋下）。
 */
export function learnedIds(lin) {
  if (!isObj(lin)) return [];
  if (!Object.hasOwn(lin, 'learned')) return isId(lin.id) ? [lin.id] : [];
  return Array.isArray(lin.learned) ? lin.learned.map((s) => (isObj(s) ? s.id : undefined)).filter(isId) : [];
}

/** 起始譜系（learned[0].id）；還沒有譜系、learned 是 null 時 null；沒有 learned 的舊狀態是目前譜系。 */
export function startLineageOf(lin) {
  if (!isObj(lin)) return null;
  if (!Object.hasOwn(lin, 'learned')) return isId(lin.id) ? lin.id : null;
  const first = Array.isArray(lin.learned) ? lin.learned[0] : undefined;
  return isObj(first) && isId(first.id) ? first.id : null;
}

/** 譜系定義的階 9（FIRST_RANK）探索標籤（field 裡的非空字串，照原順序）；沒有階 9 或沒有 field 時空陣列。只看定義。 */
export function entryFieldTags(def) {
  const ranks = isObj(def) && Array.isArray(def.ranks) ? def.ranks : [];
  const r9 = ranks.find((r) => isObj(r) && r.rank === FIRST_RANK);
  return isObj(r9) && Array.isArray(r9.field) ? r9.field.filter((t) => typeof t === 'string' && t !== '') : [];
}

/**
 * 譜系定義的入門標籤：階 9 的第一個探索標籤；沒有回 undefined。
 * 調查鍵（沒學過讀痕者時用目前譜系的這個標籤，state.js 的 abilityTag）與 validate 的調查鍵檢查共用。
 */
export const entryFieldTag = (def) => entryFieldTags(def)[0];

/**
 * 送給夢客時依譜系自動加上的旗標開頭（lin_start_<起始譜系>、lin_now_<目前譜系>，cloud/dream.js 的 flagsForDream）。
 * 存檔旗標裡同樣開頭的不送；劇本不可以設、清或讀這種名稱（validate 報錯）。
 */
export const LINEAGE_FLAG_RE = /^lin_(start|now)_/;
