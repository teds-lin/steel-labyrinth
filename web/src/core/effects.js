// 效果（DATA-FORMAT「效果」「地圖與對話的擴充」）。一律回傳新 state，不原地修改。未知寫法丟錯。
// battle／goto／enter_dream／wake／open_chat／open_trade／resolve_ending 不在這裡執行：寫進 state.pending（陣列，依序累加），
// 由畫面在對話結束後用 takePending 取出處理。promote 失敗時也在 pending 加入 { type:'promote_failed', … }（畫面顯示原因）；成功時加入 { type:'promoted', lineage, rank, forced }（晉升演出）。
// M5：applyEffect(effect, state, data)／applyEffects(effects, state, data)。promote、begin_part、ensure_rank 需要遊戲資料（data），沒有時丟錯。
import { freshLineage, learnedOf, withRank } from './lineage.js';
import { spendEcho, clampCollapse } from './echo.js';
import { applyPromote } from './promotion.js';
import { HERO_ID, MAX_AMMO, MAX_PARTY, characterDef } from './stats.js';

export { MAX_AMMO, MAX_PARTY };

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNonEmptyStr = (v) => typeof v === 'string' && v !== '';
const isStrList = (v) => Array.isArray(v) && v.every(isNonEmptyStr) && new Set(v).size === v.length;
/** 物件剛好有 required 的鍵，其餘只能是 optional 的鍵。 */
function exactKeys(v, required, optional) {
  const keys = Object.keys(v);
  return required.every((k) => Object.hasOwn(v, k)) && keys.every((k) => required.includes(k) || optional.includes(k));
}
const pushPending = (state, action) => ({ ...state, pending: [...(Array.isArray(state.pending) ? state.pending : []), action] });
const partyOf = (state) => (Array.isArray(state.party) ? state.party : []);

// null 原型＋Object.hasOwn：原型鍵（toString、constructor、__proto__…）一律視為未知寫法。
const RULES = Object.freeze(Object.assign(Object.create(null), {
  set_flag: isNonEmptyStr,
  clear_flag: isNonEmptyStr,
  give_item: isNonEmptyStr,
  take_item: isNonEmptyStr,
  resonance: isNonEmptyStr,
  chapter_end: isNonEmptyStr,
  collapse: (v) => Number.isInteger(v), // 必須是整數：存檔的 collapse 只接受 0～100 整數，小數會產生讀不回來的存檔
  use_echo: (v) => v === true,
  clear_echo: (v) => v === true, // 清掉殘響次數（第一章喝下非讀痕者的靈劑時，序章的殘響熄滅）
  battle: isNonEmptyStr,
  set_lineage: (v) => isObj(v) && exactKeys(v, ['id', 'rank'], []) && isNonEmptyStr(v.id) && Number.isInteger(v.rank),
  join_party: isNonEmptyStr,
  leave_party: isNonEmptyStr,
  give_ammo: (v) => Number.isInteger(v) && v > 0,
  heal_party: (v) => v === true,
  // M8：一次換整隊（隊友 id，不含主角、不重複，加上主角最多 MAX_PARTY 人）；隊友晉升（寫進存檔的 allies）
  set_party: (v) => Array.isArray(v) && v.length <= MAX_PARTY - 1 && v.every((id) => isNonEmptyStr(id) && id !== HERO_ID) && new Set(v).size === v.length,
  promote_ally: (v) => isObj(v) && exactKeys(v, ['id', 'rank'], []) && isNonEmptyStr(v.id) && v.id !== HERO_ID && Number.isInteger(v.rank),
  goto: (v) => isObj(v) && exactKeys(v, ['map', 'spawn'], ['dialogue']) && isNonEmptyStr(v.map) && isNonEmptyStr(v.spawn)
    && (v.dialogue === undefined || isNonEmptyStr(v.dialogue)),
  // 鐘塔之夢（M4）：同 battle／goto，寫進 pending，由畫面在對話結束後處理
  enter_dream: (v) => isObj(v) && exactKeys(v, ['map', 'spawn'], []) && isNonEmptyStr(v.map) && isNonEmptyStr(v.spawn),
  wake: (v) => v === true || (isObj(v) && exactKeys(v, ['dialogue'], []) && isNonEmptyStr(v.dialogue)), // 補充：醒來後播的對話
  open_chat: isNonEmptyStr,
  // M5：晉升、交換、結局
  mark_playtime_base: (v) => v === true, // M8：把目前的遊戲時間記成時間起點（第二部開場；通關回報扣掉它）
  promote: (v) => isObj(v) && exactKeys(v, ['lineage', 'rank'], ['weave']) && isNonEmptyStr(v.lineage) && Number.isInteger(v.rank) && (v.weave === undefined || typeof v.weave === 'boolean'),
  open_trade: isNonEmptyStr,
  resolve_ending: (v) => v === true,
  // 跨部交接：每一部開場清掉前一部用不到的旗標與劇情道具（DATA-FORMAT「跨部交接」）
  begin_part: (v) => isObj(v) && exactKeys(v, ['id', 'keep_flags', 'keep_items'], []) && isNonEmptyStr(v.id) && isStrList(v.keep_flags) && isStrList(v.keep_items),
  // 防禦性補階（M9）：保留 learned，只把最後一段的階位補到 v；只升不降；清空共鳴（DATA-FORMAT「跨部交接」）
  ensure_rank: (v) => Number.isInteger(v) && v >= 1 && v <= 9,
}));
/** 認得的效果寫法。新增效果時，validate.js 的 EFFECT_REPEAT 也要歸類（有測試對照）。 */
export const EFFECT_NAMES = Object.freeze(Object.keys(RULES));
/** begin_part 設的自動旗標（每一部只執行一次） */
export const partBegunFlag = (id) => `part_begun:${id}`;
/** 只讀自有屬性的計數（不吃原型鏈）；不是數字時當 0。 */
const count = (obj, k) => {
  const n = isObj(obj) && Object.hasOwn(obj, k) ? obj[k] : 0;
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
};

/** 靜態檢查效果寫法，回傳錯誤字串陣列。 */
export function checkEffect(effect, path = 'effect') {
  if (!isObj(effect)) return [`${path}：效果必須是物件`];
  const keys = Object.keys(effect);
  if (keys.length !== 1) return [`${path}：效果必須剛好一個鍵，實際為 ${JSON.stringify(keys)}`];
  const [k] = keys;
  if (!Object.hasOwn(RULES, k)) return [`${path}：未知的效果寫法「${k}」`];
  return RULES[k](effect[k]) ? [] : [`${path}：「${k}」的值不合法：${JSON.stringify(effect[k])}`];
}

/** 套用單一效果，回傳新 state。data（選填）：promote 需要。 */
export function applyEffect(effect, state, data) {
  const errors = checkEffect(effect);
  if (errors.length) throw new Error(`效果不合法：${errors.join('；')}`);
  const [k] = Object.keys(effect);
  const v = effect[k];
  switch (k) {
    case 'set_flag':
      return { ...state, flags: { ...state.flags, [v]: true } };
    case 'clear_flag': {
      const flags = { ...state.flags };
      delete flags[v];
      return { ...state, flags };
    }
    case 'give_item':
      return { ...state, items: { ...state.items, [v]: count(state.items, v) + 1 } };
    case 'take_item': {
      const items = { ...state.items };
      if (!Object.hasOwn(items, v)) return { ...state, items };
      const n = count(items, v) - 1;
      if (n > 0) items[v] = n; else delete items[v]; // 沒有時不變（不丟錯，見回報）
      return { ...state, items };
    }
    case 'resonance':
      return { ...state, resonance: { ...state.resonance, [v]: count(state.resonance, v) + 1 } };
    case 'collapse':
      return { ...state, collapse: clampCollapse((state.collapse ?? 0) + v) };
    case 'use_echo':
      return spendEcho(state);
    case 'clear_echo':
      return { ...state, echo: { ...(isObj(state.echo) ? state.echo : {}), charges: 0 } };
    case 'chapter_end': {
      const done = state.chapter_done ?? [];
      return done.includes(v) ? { ...state, chapter_done: [...done] } : { ...state, chapter_done: [...done, v] };
    }
    case 'battle':
      return pushPending(state, { type: 'battle', encounter: v });
    case 'goto':
      return pushPending(state, { type: 'goto', map: v.map, spawn: v.spawn, dialogue: v.dialogue ?? null });
    case 'enter_dream':
      return pushPending(state, { type: 'enter_dream', map: v.map, spawn: v.spawn });
    case 'wake':
      return pushPending(state, { type: 'wake', dialogue: v === true ? null : v.dialogue });
    case 'open_chat':
      return pushPending(state, { type: 'open_chat', guest: v });
    case 'open_trade':
      return pushPending(state, { type: 'open_trade', guest: v });
    case 'resolve_ending':
      return pushPending(state, { type: 'resolve_ending' });
    case 'mark_playtime_base':
      return { ...state, playtime_base: Number.isFinite(state.playtime_s) ? state.playtime_s : 0 };
    case 'promote':
      return applyPromote(v, state, data);
    case 'set_lineage':
      return { ...state, lineage: freshLineage(v.id, v.rank) };
    case 'join_party': {
      const party = partyOf(state);
      if (party.some((m) => m?.id === v)) return { ...state, party: party.map((m) => ({ ...m })) };
      if (party.length >= MAX_PARTY) throw new Error(`隊伍最多 ${MAX_PARTY} 人，「${v}」無法加入`);
      return { ...state, party: [...party.map((m) => ({ ...m })), { id: v, hp: null, sp: null }] };
    }
    case 'leave_party':
      if (v === HERO_ID) throw new Error('主角不可以離開隊伍');
      return { ...state, party: partyOf(state).filter((m) => m?.id !== v).map((m) => ({ ...m })) };
    case 'give_ammo': {
      const cur = Number.isInteger(state.ammo) ? state.ammo : 0;
      return { ...state, ammo: Math.min(MAX_AMMO, cur + v) };
    }
    case 'heal_party':
      return { ...state, party: partyOf(state).map((m) => ({ ...m, hp: null, sp: null })) };
    case 'set_party': {
      // 主角保留目前的生命與靈力；原本就在隊上的隊友保留，新加入的回滿（同 join_party）
      const party = partyOf(state);
      const hero = party.find((m) => m?.id === HERO_ID) ?? { id: HERO_ID, hp: null, sp: null };
      return { ...state, party: [{ ...hero }, ...v.map((id) => { const m = party.find((x) => x?.id === id); return m ? { ...m } : { id, hp: null, sp: null }; })] };
    }
    case 'begin_part': {
      if (!Array.isArray(data?.items)) throw new Error('begin_part 需要遊戲資料（道具定義）');
      const done = partBegunFlag(v.id);
      if (isObj(state.flags) && state.flags[done] === true) return { ...state, flags: { ...state.flags }, items: { ...(state.items ?? {}) } };
      // 旗標：只留 keep_flags 裡目前有設的（自動旗標 enter:／trigger:／trade: 也一起清掉）
      const flags = Object.create(null);
      for (const f of v.keep_flags) if (isObj(state.flags) && Object.hasOwn(state.flags, f) && state.flags[f] === true) flags[f] = true;
      for (const f of Object.keys(isObj(state.flags) ? state.flags : {})) if (f.startsWith('part_begun:') && state.flags[f] === true) flags[f] = true; // 前幾部的記號一律保留（開場重播也不會再清一次）
      flags[done] = true;
      // 道具：keep_items，以及有效果（battle_effects 或 field_effects）的消耗品照留；劇情道具與找不到定義的清掉
      const hasEffects = (id) => { const def = data.items.find((x) => isObj(x) && x.id === id); return !!def && (Array.isArray(def.battle_effects) || Array.isArray(def.field_effects)); };
      const items = {};
      for (const [id, n] of Object.entries(isObj(state.items) ? state.items : {})) if (v.keep_items.includes(id) || hasEffects(id)) items[id] = n;
      return { ...state, flags: { ...flags }, items };
    }
    case 'ensure_rank': {
      if (!Array.isArray(data?.lineages)) throw new Error('ensure_rank 需要遊戲資料（譜系定義）');
      const lin = state.lineage;
      if (!isObj(lin) || !Number.isInteger(lin.rank) || lin.rank <= v) return { ...state }; // 沒有譜系、或已經達到：不變
      const def = Array.isArray(data?.lineages) ? data.lineages.find((l) => isObj(l) && l.id === lin.id) : undefined;
      // 最後一段補到 v 之後，from～v 每一階都要開放（讀檔檢查逐階驗證；缺任何一階都會建出讀不回來的存檔）
      const from = learnedOf(lin).at(-1).from;
      for (let r = from; r >= v; r--) if (!(def && Array.isArray(def.ranks) && def.ranks.some((x) => x?.rank === r))) throw new Error(`ensure_rank：譜系「${lin.id}」沒有開放階位 ${r}`);
      return { ...state, lineage: withRank(lin, v), resonance: {} }; // 不補 promotions 紀錄、不播晉升演出
    }
    case 'promote_ally': {
      const def = characterDef(v.id, data);
      const lin = def?.lineage;
      if (!lin || typeof lin.id !== 'string') throw new Error(`promote_ally：角色「${v.id}」不存在或沒有譜系`);
      const linDef = Array.isArray(data?.lineages) ? data.lineages.find((l) => l?.id === lin.id) : undefined;
      if (!linDef || !Array.isArray(linDef.ranks) || !linDef.ranks.some((r) => r?.rank === v.rank)) throw new Error(`promote_ally：角色「${v.id}」的譜系「${lin.id}」沒有開放階位 ${v.rank}`);
      const cur = Math.min(lin.rank, Number.isInteger(state.allies?.[v.id]?.rank) ? state.allies[v.id].rank : lin.rank);
      const next = Math.min(cur, v.rank); // 階位只升不降（重播不會倒退）
      if (next >= lin.rank) return { ...state, allies: { ...(state.allies ?? {}) } }; // 不比預設強：不寫入
      return { ...state, allies: { ...(state.allies ?? {}), [v.id]: { rank: next } } };
    }
    default:
      throw new Error(`未知的效果寫法「${k}」`);
  }
}

/** 取出對話結束後要處理的事（battle／goto／enter_dream／wake／open_chat／open_trade／resolve_ending／promote_failed／promoted），回傳 { state（pending 清成 null）, pending:[…] }。 */
export function takePending(state) {
  const pending = Array.isArray(state?.pending) ? state.pending.map((p) => ({ ...p })) : [];
  return { state: { ...state, pending: null }, pending };
}

/** 依序套用效果陣列；undefined 視為沒有效果。data（選填）傳給每一個效果。 */
export function applyEffects(effects, state, data) {
  if (effects === undefined) return state;
  if (!Array.isArray(effects)) throw new Error('effects 必須是陣列');
  return effects.reduce((s, e) => applyEffect(e, s, data), state);
}
