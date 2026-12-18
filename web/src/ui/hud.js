import { fieldTagLabel, heroTagLabel } from './m5-view.js';
// HUD 顯示用的純函式：把 state 的數值轉成要畫的文字。
// 數值異常（NaN、負數、超大、非整數、字串）一律先 clamp，絕不因此丟錯。

/** 殘響最多畫幾個點；超過的用數字表示。 */
export const ECHO_DOTS_MAX = 10;
const ECHO_NUM_MAX = 99;
const COLLAPSE_HUD_MAX = 100;

function toInt(v, lo, hi) {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return lo;
  return Math.min(hi, Math.max(lo, Math.floor(n)));
}

/** 調查鍵名稱的預設（學過讀痕者；資料沒有提供名稱時也用它）。 */
const TRACE_LABEL = '回溯';

/**
 * 殘響區文字。view 來自 core 的 echoAvailable(state, data)：{ free, charges, tag }，
 * max 是新遊戲的殘響次數（manifest.start.echo_charges），用來畫空心點。
 * label（選填）：免費時的調查鍵名稱（abilityButtonLabel 算的），沒給時是「回溯」。
 * 回傳 { text, filled, free }。
 */
export function echoHud({ charges, free = false, max = 0, label } = {}) {
  if (free === true) return { text: `${typeof label === 'string' && label !== '' ? label : TRACE_LABEL} ∞`, filled: 0, free: true };
  const n = toInt(charges, 0, ECHO_NUM_MAX);
  if (n > ECHO_DOTS_MAX) {
    return { text: `殘響 ${'●'.repeat(ECHO_DOTS_MAX)} ${n}`, filled: ECHO_DOTS_MAX, free: false };
  }
  const total = Math.max(n, toInt(max, 0, ECHO_DOTS_MAX));
  return { text: `殘響 ${'●'.repeat(n)}${'○'.repeat(total - n)}`, filled: n, free: false };
}

/**
 * 觸控面板能力鍵（調查鍵）的名稱，HUD 免費時也用它。還沒有譜系時是暫時的「殘響」（有次數限制）；
 * 免費時用調查鍵標籤 view.tag 在資料裡的名稱（field_labels）：
 * - trace（學過讀痕者；沒有 tag 也當成 trace）：trace.json 的名稱，預設「回溯」；
 * - 其他（沒學過讀痕者，依目前譜系）：該標籤的 field_labels，沒有就顯示標籤 id。
 * state（選填）：給了就照主角實際學過的區間決定名稱（heroTagLabel，和解鎖提示同一條規則）；沒給照譜系順序找。
 */
export function abilityButtonLabel(view, data, state) {
  if (view?.free !== true) return '殘響';
  const tag = typeof view.tag === 'string' && view.tag !== '' ? view.tag : 'trace';
  const label = state !== null && typeof state === 'object' ? heroTagLabel(tag, state, data) : fieldTagLabel(tag, data);
  if (tag === 'trace') return label && label !== 'trace' ? label : TRACE_LABEL;
  return label;
}

/** 崩解值：回傳 { value, text, ratio, danger }。 */
export function collapseHud(c, max = COLLAPSE_HUD_MAX) {
  const top = toInt(max, 1, 10_000);
  const value = toInt(c, 0, top);
  return { value, text: `崩解 ${value}/${top}`, ratio: value / top, danger: value >= top * 0.6 };
}

/** 子彈：持有左輪或還有子彈時才顯示。回傳 { text, show }。 */
export function ammoHud(ammo, { hasGun = false } = {}) {
  const n = toInt(ammo, 0, 99);
  return { text: `子彈 ${n}`, show: hasGun || n > 0, value: n };
}

/**
 * 共鳴度。resonance：已算好的合計（數字，建議用 promotionStatus／resonanceTotal(state, data)，只算目前譜系的事件），
 * 或 state.resonance 物件（全部事件加總；舊寫法）。need（選填，M5）：下一階靈劑的共鳴門檻，> 0 時顯示「共鳴 有/需要」。
 */
export function resonanceHud(resonance, need = 0) {
  const vals = resonance && typeof resonance === 'object' ? Object.values(resonance) : [];
  const total = typeof resonance === 'number' ? toInt(resonance, 0, 9999) : vals.reduce((a, v) => a + toInt(v, 0, 9999), 0);
  const n = toInt(need, 0, 9999);
  return { text: n > 0 ? `共鳴 ${total}/${n}` : `共鳴 ${total}`, value: total, need: n };
}

/** 目前階位名稱（M5，HUD 第二列）：{ text, rank }；沒有譜系或資料不認得時 null。 */
export function rankHud(state, data) {
  const lin = state?.lineage;
  if (!lin || typeof lin !== 'object' || typeof lin.id !== 'string') return null;
  const def = (Array.isArray(data?.lineages) ? data.lineages : []).find((l) => l?.id === lin.id);
  const r = (Array.isArray(def?.ranks) ? def.ranks : []).find((x) => x?.rank === lin.rank);
  return typeof r?.name === 'string' && r.name !== '' ? { text: r.name, rank: lin.rank } : null;
}

/** 隊伍生命的精簡顯示：[{ name, hp, max, ratio, text }]（名字只取前兩個字）。 */
export function partyHud(list) {
  return (Array.isArray(list) ? list : []).map((m) => {
    const max = toInt(m?.max?.hp, 0, 99999);
    const hp = toInt(m?.hp, 0, max || 99999);
    const name = String(m?.name ?? '');
    const short = Array.from(name.split('・')[0]).slice(0, 2).join('');
    return { id: m?.id ?? null, name: short, hp, max, ratio: max > 0 ? hp / max : 0, text: `${short} ${hp}/${max}` };
  });
}
