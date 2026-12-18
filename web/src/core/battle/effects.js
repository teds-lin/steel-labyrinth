// 戰鬥效果積木（DATA-FORMAT「效果積木」「公式」）。套用到戰鬥狀態。
// 對外：applyBattleEffect（純函式）；engine 內部用 applyEffectMut 在 draft 上就地套用。
// 未知的 type 或欄位型別錯誤一律丟錯。
import { nextFloat, chance } from '../rng.js';
import { HERO_ID } from '../stats.js';
import { effectiveStat, hpRatio, hasStatus, BATTLE_STATUSES, MOD_STATS, UNTIL_ACTION, enemyDef, unitOf, findIn } from './statcalc.js';
import { makeEnemyUnit } from './units.js';
import { decideIntentMut, redirectIntentMut, restoreIntentTarget, recheckIntentMut, cancelIntentMut, wakeIntentMut } from './ai.js';

export { BATTLE_STATUSES, MOD_STATS };
export const CRIT_CHANCE = 5;
export const CRIT_MULT = 1.5;
export const GUARD_MULT = 0.5;
export const DEF_FACTOR = 0.5;
export const RAND_MIN = 0.9;
export const RAND_MAX = 1.1;
export const COLLAPSE_MAX = 100;
/** 規格補充 2 第 3 條：執行被預兆揭露的意圖時，對我方的傷害與崩解增加量乘上這個值（其他減免之後；round，最少 1）。 */
export const FORESEEN_MULT = 0.5;
const foresee = (v) => Math.max(1, Math.round(v * FORESEEN_MULT));
/** 規格補充 3 第 2 條：睡眠中的目標受到的第一次傷害 × 這個值（其他倍率之後、round 之前），然後醒來。 */
export const SLEEP_MULT = 1.5;
/** M8 定式：連續第幾次用同一招起加成、加成倍率；噩夢：睡眠中被跳過的回合扣最大生命的比例。 */
export const STANCE_STREAK = 3;
export const STANCE_MULT = 1.3;
export const NIGHTMARE_PCT = 8;
/** 噩夢每跳的上限（Boss 生命多，比例扣血太重）。 */
export const NIGHTMARE_CAP = 12;
/** M9 延遲結算的傷害：每個目標最多幾筆、最多延後幾回合。 */
export const DELAYED_MAX = 3;
export const DELAYED_TURNS_MAX = 3;
/** 持續傷害（dot 積木）：種類（灼燒、中毒，規則完全相同）、最多幾回合、power 上限。扣血時依這個順序。 */
export const DOT_KINDS = Object.freeze(['burn', 'poison']);
export const DOT_TURNS_MAX = 5;
export const DOT_POWER_MAX = 100;
/** 這些積木一次行動只作用一次（不分目標）；其他積木逐一作用在每個目標上。 */
export const ONCE_PER_ACTION = Object.freeze(['collapse', 'summon']);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const posNum = (v) => isNum(v) && v > 0;
const posInt = (v) => Number.isInteger(v) && v > 0;
const isBool = (v) => typeof v === 'boolean';
const nonZeroInt = (v) => Number.isInteger(v) && v !== 0;

// 每種積木：{ 欄位: [必填?, 檢查] }；共通的選填欄位 on（只能是 'self'）。
const SPEC = Object.freeze(Object.assign(Object.create(null), {
  damage: { power: [false, posNum], stat: [false, (v) => MOD_STATS.includes(v)], ignore_def: [false, isBool], fixed: [false, posInt] },
  heal: { pct: [false, posNum], amount: [false, posInt] },
  sp: { amount: [true, nonZeroInt] },
  buff: { stat: [true, (v) => MOD_STATS.includes(v)], pct: [false, posNum], amount: [false, posInt], turns: [true, posInt] },
  debuff: { stat: [true, (v) => MOD_STATS.includes(v)], pct: [false, posNum], amount: [false, posInt], turns: [true, posInt] },
  // cancel_intent（只用在 sleep）：施加睡眠時取消目標敵人已決定的下一步，醒來時重新決定（DATA-FORMAT「戰鬥機制（續）」）
  status: { status: [true, (v) => BATTLE_STATUSES.includes(v)], chance: [false, (v) => isNum(v) && v > 0 && v <= 100], turns: [true, posInt], cancel_intent: [false, (v) => v === true] },
  cure: { status: [true, (v) => BATTLE_STATUSES.includes(v) || DOT_KINDS.includes(v)] }, // M8：解除指定狀態（例如解除禁聲的道具）；也可以解除持續傷害
  // 持續傷害：施放時算好每回合的量（不取亂數），目標之後每次輪到時扣（DATA-FORMAT「持續傷害與主角能力值」）
  dot: {
    kind: [true, (v) => DOT_KINDS.includes(v)],
    power: [true, (v) => isNum(v) && v >= 1 && v <= DOT_POWER_MAX],
    turns: [true, (v) => Number.isInteger(v) && v >= 1 && v <= DOT_TURNS_MAX],
  },
  reveal_intent: {},
  collapse: { amount: [true, nonZeroInt] },
  summon: { enemy: [true, (v) => typeof v === 'string' && v !== ''], max: [true, posInt] },
  // M9 延遲結算的傷害：施放時算好數值，目標之後輪到時結算（DATA-FORMAT「戰鬥機制（M9）」）
  delayed_damage: { power: [true, (v) => isNum(v) && v >= 1 && v <= 300], turns: [true, (v) => Number.isInteger(v) && v >= 1 && v <= DELAYED_TURNS_MAX] },
  // 目標身上所有待結算的延遲傷害立刻依序結算（DATA-FORMAT「戰鬥機制（續）」）
  settle_delayed: {},
}));

/** 靜態檢查一個效果積木，回傳錯誤字串陣列。 */
export function checkBattleEffect(e, path = 'effect') {
  if (!isObj(e)) return [`${path}：效果積木必須是物件`];
  const { type } = e;
  if (typeof type !== 'string' || !Object.hasOwn(SPEC, type)) return [`${path}：未知的效果積木 type「${String(type)}」`];
  const spec = SPEC[type];
  const errs = [];
  for (const [k, v] of Object.entries(e)) {
    if (k === 'type') continue;
    if (k === 'on') { if (v !== 'self') errs.push(`${path}：on 只能是 "self"`); continue; }
    if (!Object.hasOwn(spec, k)) { errs.push(`${path}：${type} 不認得的欄位「${k}」`); continue; }
    if (spec[k][1](v)) continue;
    if (k === 'cancel_intent') errs.push(`${path}：${type}.cancel_intent 只能寫 true，不需要時整個欄位拿掉`);
    else errs.push(`${path}：${type}.${k} 的值不合法：${JSON.stringify(v)}`);
  }
  for (const [k, [required]] of Object.entries(spec)) if (required && !Object.hasOwn(e, k)) errs.push(`${path}：${type} 缺少 ${k}`);
  if (type === 'damage') {
    const hasP = Object.hasOwn(e, 'power');
    const hasF = Object.hasOwn(e, 'fixed');
    if (hasP === hasF) errs.push(`${path}：damage 必須剛好有 power 或 fixed 其中之一`);
  }
  if (type === 'status' && Object.hasOwn(e, 'cancel_intent') && e.status !== 'sleep') {
    errs.push(`${path}：status 的 cancel_intent 只能用在 sleep（施加睡眠時取消目標已決定的下一步）`);
  }
  if ((type === 'heal' || type === 'buff' || type === 'debuff') && Object.hasOwn(e, 'pct') === Object.hasOwn(e, 'amount')) {
    errs.push(`${path}：${type} 必須剛好有 pct 或 amount 其中之一`);
  }
  return errs;
}

// ---------- 公式（純數學，平衡測試共用） ----------

/** 傷害：atk × power ÷ 100，未 ignoreDef 時 −def × 0.5；× mult、爆擊 ×1.5、防禦中 ×0.5、睡眠中 ×1.5；round，最少 1。 */
export function damageAmount({ atk, power, def = 0, ignoreDef = false, mult = 1, crit = false, guard = false, sleep = false }) {
  let v = (atk * power) / 100;
  if (!ignoreDef) v -= def * DEF_FACTOR;
  v *= mult;
  if (crit) v *= CRIT_MULT;
  if (guard) v *= GUARD_MULT;
  if (sleep) v *= SLEEP_MULT;
  return Math.max(1, Math.round(v));
}

/** 命中率（%）：攻擊方是敵人、目標是我方時＝100 − 目標 eva（含增益），夾在 0～100；其餘必中。 */
export function hitChance(attacker, target) {
  if (attacker.side !== 'enemy' || target.side === attacker.side) return 100;
  return Math.min(100, Math.max(0, 100 - effectiveStat(target, 'eva')));
}

/** 持續傷害每回合的量：施放者 atk（含增益）× power ÷ 100，不看防禦；round，最少 1。 */
export const dotAmount = (atk, power) => Math.max(1, Math.round((atk * power) / 100));

/** 異常狀態機率（%）：對敵對陣營＝chance × 50 ÷ (50＋目標 will)；對自己／同陣營不減免。 */
export function statusChance(base, source, target) {
  if (source.side === target.side) return base;
  return (base * 50) / (50 + effectiveStat(target, 'will'));
}

/** 崩解實際值：增加時＝round(amount × 50 ÷ (50＋主角 will))；降低（負值）時不受意志縮放。 */
export const collapseAmount = (amount, will) => (amount < 0 ? amount : Math.round((amount * 50) / (50 + will)));

/** 主角的 will（含增益）；主角倒下也照算。 */
function heroWill(draft) {
  const hero = draft.units.find((u) => u.side === 'party' && u.id === HERO_ID);
  return hero ? effectiveStat(hero, 'will') : 0;
}

// ---------- 套用 ----------

function rollDrops(draft, unit, data, log) {
  const def = enemyDef(data, unit.id);
  for (const d of Array.isArray(def.drops) ? def.drops : []) {
    let ok;
    [ok, draft.rng] = chance(draft.rng, d.chance);
    if (!ok) continue;
    const cur = draft.drops.find((x) => x.item === d.item);
    if (cur) cur.count += 1; else draft.drops.push({ item: d.item, count: 1 });
    log.push({ type: 'drop', uid: unit.uid, item: d.item });
  }
}

/**
 * 生命降到門檻以下 → 進入該階段。一次跨過多個門檻時依門檻由高到低依序觸發（同門檻依資料順序），每段只觸發一次。
 * onKill：這一擊把敵人打倒了——只觸發標了 on_kill: true 的階段（例如潮兆的第十三響），其他階段跳過（M5 最後修正 2）。
 */
export function checkPhases(draft, unit, data, log, { onKill = false } = {}) {
  const def = enemyDef(data, unit.id);
  const phases = (Array.isArray(def.phases) ? def.phases : []).map((ph, index) => ({ ph, index }))
    .sort((a, b) => b.ph.hp_lte_pct - a.ph.hp_lte_pct || a.index - b.index);
  phases.forEach(({ ph, index }) => {
    if (unit.phasesDone.includes(index) || !(hpRatio(unit) * 100 <= ph.hp_lte_pct)) return;
    if (onKill && ph.on_kill !== true) return;
    unit.phasesDone.push(index);
    unit.extraAi.push(...structuredClone(Array.isArray(ph.add_ai) ? ph.add_ai : []));
    log.push({ type: 'phase', uid: unit.uid, index, dialogue: typeof ph.dialogue === 'string' ? ph.dialogue : null });
  });
}

/** 讓 unit 倒下：清掉狀態與意圖；敵人擲掉落。 */
export function defeat(draft, unit, data, log) {
  unit.hp = 0;
  unit.alive = false;
  unit.status = {};
  unit.mods = {};
  unit.intent = null;
  unit.revealed = false;
  delete unit.intentCancelled; // 睡眠取消的下一步：倒下就沒有要醒來重新決定的事
  delete unit.delayed; // M9：還沒結算的延遲傷害一併清掉
  delete unit.dot; // 還沒扣完的持續傷害一併清掉
  // M9：敵人的 defeat_text（取代「X倒下了」）跟著事件帶出去，畫面不必再查回敵人 id
  const dt = unit.side === 'enemy' && Array.isArray(data?.enemies) ? data.enemies.find((x) => isObj(x) && x.id === unit.id)?.defeat_text : undefined;
  log.push({ type: 'defeated', uid: unit.uid, ...(typeof dt === 'string' && dt.trim() ? { defeat_text: dt } : {}) });
  if (unit.side === 'enemy') rollDrops(draft, unit, data, log);
}

/**
 * M9 延遲結算的傷害：u 輪到時每筆回合數 −1，歸 0 的依序扣血（不看防禦、防禦中、閃避；不會叫醒睡眠）。
 * 敵人比照噩夢：沒倒時照常進入階段；打倒時先觸發 on_kill 階段再倒下（倒下會清掉還沒結算的部分）。
 * now：一次全部結算（settle_delayed 積木）——不扣回合數、全部依記下的順序結算，事件是 delayed_settled；
 *   打倒時同樣先觸發 on_kill 階段再倒下，剩下的不再結算。沒有待結算時不做事（delayed_none 由積木送出）。
 */
export function settleDelayed(draft, u, data, log, { now = false } = {}) {
  if (now) {
    if (!Array.isArray(u.delayed) || u.delayed.length === 0) return;
    const pending = u.delayed;
    delete u.delayed;
    for (const d of pending) {
      u.hp = Math.max(0, u.hp - d.amount);
      log.push({ type: 'delayed_settled', uid: u.uid, source: d.source, amount: d.amount, hp: u.hp });
      if (u.hp === 0) {
        if (u.side === 'enemy') checkPhases(draft, u, data, log, { onKill: true });
        defeat(draft, u, data, log);
        return;
      }
      if (u.side === 'enemy') checkPhases(draft, u, data, log);
    }
    return;
  }
  if (!Array.isArray(u.delayed) || u.delayed.length === 0) return;
  const entries = u.delayed.map((d) => ({ ...d, turns: d.turns - 1 }));
  u.delayed = entries.filter((d) => d.turns > 0);
  for (const d of entries.filter((x) => x.turns <= 0)) {
    u.hp = Math.max(0, u.hp - d.amount);
    log.push({ type: 'delayed_hit', uid: u.uid, source: d.source, amount: d.amount, hp: u.hp });
    if (u.hp === 0) {
      if (u.side === 'enemy') checkPhases(draft, u, data, log, { onKill: true });
      defeat(draft, u, data, log);
      return;
    }
    if (u.side === 'enemy') checkPhases(draft, u, data, log);
  }
  if (u.delayed.length === 0) delete u.delayed;
}

/**
 * 持續傷害：u 輪到時（engine 的 proceed，狀態遞減與延遲傷害之後），依 DOT_KINDS 的順序各扣一次，回合數 −1，歸 0 的移除（送 expire）。
 * 不看防禦與閃避、不會叫醒睡眠、不取亂數。敵人比照延遲傷害：沒倒時照常進入階段；打倒時先觸發 on_kill 階段再倒下（倒下會清掉還沒扣的）。
 */
export function tickDots(draft, u, data, log) {
  if (!isObj(u.dot)) return;
  for (const kind of DOT_KINDS) {
    const d = u.dot?.[kind];
    if (!isObj(d)) continue;
    if (!Number.isFinite(d.amount)) { delete u.dot[kind]; continue; } // 寫壞的一筆（記憶體中的狀態被程式寫錯）：拿掉，不扣血
    u.hp = Math.max(0, u.hp - d.amount);
    log.push({ type: 'dot_hit', uid: u.uid, kind, amount: d.amount, hp: u.hp });
    if (u.hp === 0) {
      if (u.side === 'enemy') checkPhases(draft, u, data, log, { onKill: true });
      defeat(draft, u, data, log);
      return;
    }
    d.turns -= 1;
    if (d.turns <= 0) {
      delete u.dot[kind];
      log.push({ type: 'expire', uid: u.uid, kind: 'dot', key: kind });
    }
    if (u.side === 'enemy') checkPhases(draft, u, data, log);
  }
  if (isObj(u.dot) && Object.keys(u.dot).length === 0) delete u.dot;
}

/**
 * 敵人資料的 status_turns_max：敵對陣營施加的狀態回合數上限（0＝不會中）。沒有限制時回 undefined。
 * 敵人自己或同陣營施加的、我方角色身上的都不受限制。
 */
function statusCap(data, source, target, status) {
  if (target.side !== 'enemy' || source.side === target.side) return undefined;
  const cap = findIn(data?.enemies, target.id)?.status_turns_max;
  return isObj(cap) && Number.isInteger(cap[status]) ? cap[status] : undefined;
}

/**
 * 在 draft 上就地套用一個積木（engine 內部用）。sourceUid 是施放者；targetUid 是這個積木的目標
 * （collapse／summon 不看目標）。戰鬥已結束時不做任何事。
 * opts.foreseen：這是被預兆揭露的敵人意圖 → 對我方的傷害、崩解增加量 × FORESEEN_MULT（事件帶 foreseen: true）。
 * opts.quietCureNone：cure 解除不到時不送 cure_none（一招解除多種狀態時由 engine 彙總成一筆）。
 */
export function applyEffectMut(draft, effect, sourceUid, targetUid, data, log, opts = {}) {
  const errs = checkBattleEffect(effect);
  if (errs.length) throw new Error(`效果積木不合法：${errs.join('；')}`);
  if (draft.outcome !== null) return;
  const source = unitOf(draft, sourceUid);
  if (!source) throw new Error(`找不到施放者「${sourceUid}」`);
  const target = targetUid === null || targetUid === undefined ? null : unitOf(draft, targetUid);
  const needTarget = !ONCE_PER_ACTION.includes(effect.type);
  if (needTarget && !target) throw new Error(`找不到目標「${targetUid}」`);
  if (needTarget && !target.alive) return; // 倒下的目標不受任何效果

  switch (effect.type) {
    case 'damage': {
      let amount;
      let crit = false;
      const sleeping = hasStatus(target, 'sleep');
      if (Object.hasOwn(effect, 'fixed')) {
        amount = sleeping ? Math.max(1, Math.round(effect.fixed * SLEEP_MULT)) : effect.fixed;
      } else {
        let r;
        [r, draft.rng] = nextFloat(draft.rng);
        const mult = RAND_MIN + r * (RAND_MAX - RAND_MIN);
        [crit, draft.rng] = chance(draft.rng, CRIT_CHANCE);
        amount = damageAmount({
          atk: effectiveStat(source, effect.stat ?? 'atk'), power: effect.power, def: effectiveStat(target, 'def'),
          ignoreDef: effect.ignore_def === true, mult, crit, guard: hasStatus(target, 'guard'), sleep: sleeping,
        });
        if (crit) log.push({ type: 'crit', source: source.uid, target: target.uid });
      }
      // M8 定式：期間連續第 STANCE_STREAK 次用同一招起，傷害 × STANCE_MULT
      if (hasStatus(source, 'stance') && (source.combo?.n ?? 0) >= STANCE_STREAK) amount = Math.max(1, Math.round(amount * STANCE_MULT));
      const foreseen = opts.foreseen === true && target.side === 'party';
      if (foreseen) amount = foresee(amount);
      target.hp = Math.max(0, target.hp - amount);
      log.push({ type: 'damage', source: source.uid, target: target.uid, amount, crit, hp: target.hp, ...(foreseen ? { foreseen: true } : {}), ...(sleeping ? { sleeping: true } : {}) });
      if (target.hp === 0) {
        // M5 修正輪 6／最後修正 2：一擊打倒時，跨過的階段中標了 on_kill 的（例如潮兆的第十三響）仍依序觸發，之後才倒下
        if (target.side === 'enemy') checkPhases(draft, target, data, log, { onKill: true });
        defeat(draft, target, data, log);
        return;
      }
      if (amount >= 1 && sleeping) { // 規格補充 2 第 2 條：受到傷害就醒（第一下已經 × SLEEP_MULT）
        delete target.status.sleep;
        log.push({ type: 'wake', uid: target.uid });
      }
      if (target.side === 'enemy') checkPhases(draft, target, data, log);
      // 下一步被睡眠取消的敵人受傷醒來：階段的規則加入之後才重新決定（沒有被取消過的不做事）
      if (target.intentCancelled === true) wakeIntentMut(draft, target, data, log);
      return;
    }
    case 'delayed_damage': {
      // 數值在施放時算好（同 damage 的公式），不看目標當下的防禦中與睡眠、不吃定式加成；目標之後輪到時才扣（engine 的 proceed）
      if ((target.delayed?.length ?? 0) >= DELAYED_MAX) {
        log.push({ type: 'delayed_full', source: source.uid, target: target.uid });
        return;
      }
      let r;
      let crit;
      [r, draft.rng] = nextFloat(draft.rng);
      [crit, draft.rng] = chance(draft.rng, CRIT_CHANCE);
      const amount = damageAmount({
        atk: effectiveStat(source, 'atk'), power: effect.power, def: effectiveStat(target, 'def'),
        ignoreDef: false, mult: RAND_MIN + r * (RAND_MAX - RAND_MIN), crit, guard: false, sleep: false,
      });
      target.delayed = [...(target.delayed ?? []), { amount, turns: effect.turns, source: source.uid }];
      log.push({ type: 'delayed_set', source: source.uid, target: target.uid, amount, turns: effect.turns, ...(crit ? { crit: true } : {}) });
      return;
    }
    case 'dot': {
      // 每回合的量在施加時算好（不取亂數、不看防禦、預兆不減半）；同一種整筆擇一（同增減益）：量較大的留下，一樣大時回合取較長
      const fresh = { amount: dotAmount(effectiveStat(source, 'atk'), effect.power), turns: effect.turns };
      const old = target.dot?.[effect.kind];
      const keepOld = isObj(old) && (old.amount > fresh.amount || (old.amount === fresh.amount && old.turns > fresh.turns));
      const keep = keepOld ? old : fresh;
      target.dot = { ...(isObj(target.dot) ? target.dot : {}), [effect.kind]: { amount: keep.amount, turns: keep.turns } };
      log.push({ type: 'dot', source: source.uid, target: target.uid, kind: effect.kind, amount: keep.amount, turns: keep.turns, ...(keepOld ? { kept: true } : {}) });
      return;
    }
    case 'heal': {
      const want = Object.hasOwn(effect, 'pct') ? Math.round((target.stats.hp * effect.pct) / 100) : effect.amount;
      const before = target.hp;
      target.hp = Math.min(target.stats.hp, target.hp + want);
      log.push({ type: 'heal', source: source.uid, target: target.uid, amount: target.hp - before, hp: target.hp });
      return;
    }
    case 'sp': {
      const before = target.sp;
      target.sp = Math.min(target.stats.sp, Math.max(0, target.sp + effect.amount));
      log.push({ type: 'sp', source: source.uid, target: target.uid, amount: target.sp - before, sp: target.sp });
      return;
    }
    case 'buff':
    case 'debuff': {
      // M9：同一種能力值的同類效果整筆擇一：留對目標實際增減量較大的那一筆（連同它自己的回合；pct 換算成基礎值 × pct%），
      // 一樣大時回合取較長。所以疊加不會比任何一招單獨施放更強（不會拿 A 的數值配 B 的回合）。
      const key = `${effect.type}:${effect.stat}`;
      const fresh = Object.hasOwn(effect, 'pct') ? { pct: effect.pct, turns: effect.turns } : { amount: effect.amount, turns: effect.turns };
      const baseStat = target.stats?.[effect.stat] ?? 0;
      // 減益最多把能力值減到 0：實際減少量不超過基礎值（兩筆都減到底時算一樣大，回合取較長）
      const size = (m) => { const v = Object.hasOwn(m, 'pct') ? (baseStat * m.pct) / 100 : m.amount; return effect.type === 'debuff' ? Math.min(v, baseStat) : v; };
      const old = target.mods[key];
      let keep = fresh;
      if (isObj(old)) {
        const d = size(fresh) - size(old);
        if (d < 0) keep = old;
        else if (d === 0) keep = fresh.turns >= old.turns ? fresh : old;
      }
      target.mods[key] = { ...keep };
      const { turns, ...mod } = keep;
      log.push({ type: effect.type, source: source.uid, target: target.uid, stat: effect.stat, ...mod, turns, ...(keep === old ? { kept: true } : {}) }); // kept：已經有更強的效果，這次沒有改變
      return;
    }
    case 'status': {
      // 敵人的狀態回合上限 0：不會中（不擲骰；排在噩夢的判斷之前，事件只有一個）
      const cap = statusCap(data, source, target, effect.status);
      if (cap === 0) {
        log.push({ type: 'status_immune', source: source.uid, target: target.uid, status: effect.status });
        return;
      }
      // M8 噩夢：只對睡著的目標有效，而且睡著時必定生效（「先催眠再噩夢」只擲一次骰）
      if (effect.status === 'nightmare' && !hasStatus(target, 'sleep')) {
        log.push({ type: 'status_no_effect', source: source.uid, target: target.uid, status: effect.status });
        return;
      }
      const p = effect.status === 'nightmare' ? 100 : statusChance(effect.chance ?? 100, source, target);
      let ok = true;
      if (p < 100) [ok, draft.rng] = chance(draft.rng, p);
      if (!ok) {
        log.push({ type: 'status_resisted', source: source.uid, target: target.uid, status: effect.status });
        return;
      }
      const refresh = effect.status === 'stance' && hasStatus(target, 'stance'); // 定式寫在攻擊技能上，每次都會重上：只更新回合數，不再送事件
      // 回合上限只砍這次的回合數（誤認、轉向不照回合計算，只看是不是 0）；身上已經有更長的同一種狀態時照舊取較長
      const fresh = cap !== undefined && !UNTIL_ACTION.includes(effect.status) ? Math.min(effect.turns, cap) : effect.turns;
      const turns = Math.max(Number.isInteger(target.status[effect.status]) ? target.status[effect.status] : 0, fresh); // M9：重上同一種狀態時回合取較長
      target.status[effect.status] = turns;
      if (refresh) return;
      // 睡著的當下取消已決定的下一步，醒來重新決定（不擲亂數、不送別的事件；status 事件帶 intent_cancelled，畫面當下拿掉頭上的下一步）
      const cancelled = effect.status === 'sleep' && effect.cancel_intent === true && cancelIntentMut(draft, target);
      log.push({ type: 'status', source: source.uid, target: target.uid, status: effect.status, turns, ...(cancelled ? { intent_cancelled: true } : {}) });
      if (effect.status === 'deceived' || effect.status === 'misdirect') redirectIntentMut(draft, target, data, log);
      else if (effect.status === 'silence' && target.side === 'enemy') recheckIntentMut(draft, target, data, log); // 禁聲上身：耗靈力的意圖重新決定
      return;
    }
    case 'cure': {
      if (DOT_KINDS.includes(effect.status)) { // 持續傷害
        if (!isObj(target.dot?.[effect.status])) {
          if (opts.quietCureNone !== true) log.push({ type: 'cure_none', source: source.uid, target: target.uid, status: effect.status });
          return;
        }
        delete target.dot[effect.status];
        if (Object.keys(target.dot).length === 0) delete target.dot;
        log.push({ type: 'cure', source: source.uid, target: target.uid, status: effect.status });
        return;
      }
      if (!Object.hasOwn(target.status, effect.status)) {
        if (opts.quietCureNone !== true) log.push({ type: 'cure_none', source: source.uid, target: target.uid, status: effect.status });
        return;
      }
      delete target.status[effect.status];
      log.push({ type: 'cure', source: source.uid, target: target.uid, status: effect.status });
      // 解除敵人的誤認、轉向：意圖的目標改回一般選法（不擲骰）
      if ((effect.status === 'deceived' || effect.status === 'misdirect') && target.side === 'enemy' && target.intent) restoreIntentTarget(draft, target, data);
      // 解除睡眠：下一步被取消過的敵人照醒來重新決定
      if (effect.status === 'sleep' && target.intentCancelled === true) wakeIntentMut(draft, target, data, log);
      return;
    }
    case 'settle_delayed': {
      if (!Array.isArray(target.delayed) || target.delayed.length === 0) {
        log.push({ type: 'delayed_none', source: source.uid, target: target.uid });
        return;
      }
      settleDelayed(draft, target, data, log, { now: true });
      return;
    }
    case 'reveal_intent': {
      if (target.side !== 'enemy') return;
      if (!target.intent) {
        // 下一步被睡眠取消、還沒醒：沒有東西可顯示，送帶 sleeping: true 的 intent_revealed（畫面「X睡著了，看不出下一步」）；
        // 記下揭露，醒來重新決定時照樣揭露（intent_changed 帶 revealed: true）
        if (target.intentCancelled === true) {
          target.revealed = true;
          log.push({
            type: 'intent_revealed', source: source.uid, target: target.uid, target_name: target.name, sleeping: true,
            skill: null, skill_name: null, intent_target: null, intent_target_name: null,
          });
        }
        return;
      }
      target.revealed = true;
      // 畫面當下就要顯示「誰要對誰用什麼」，所以名稱一併帶上，不必之後再查。
      const it = target.intent.target ? unitOf(draft, target.intent.target) : null;
      const sk = Array.isArray(data?.skills) ? data.skills.find((x) => isObj(x) && x.id === target.intent.skill) : undefined;
      log.push({
        type: 'intent_revealed', source: source.uid, target: target.uid, target_name: target.name,
        skill: target.intent.skill, skill_name: sk?.name ?? target.intent.skill,
        intent_target: target.intent.target ?? null, intent_target_name: it ? it.name : null,
      });
      return;
    }
    case 'collapse': {
      let amount = collapseAmount(effect.amount, heroWill(draft));
      const foreseen = opts.foreseen === true && amount > 0;
      if (foreseen) amount = foresee(amount);
      draft.collapse = Math.min(COLLAPSE_MAX, Math.max(0, draft.collapse + amount));
      log.push({ type: 'collapse', source: source.uid, amount, total: draft.collapse, ...(foreseen ? { foreseen: true } : {}) });
      if (draft.collapse >= COLLAPSE_MAX) {
        draft.outcome = 'lost_control';
        draft.actor = null;
        log.push({ type: 'lost_control' });
      }
      return;
    }
    case 'summon': {
      const alive = draft.units.filter((u) => u.alive && u.side === 'enemy' && u.id === effect.enemy).length;
      if (alive >= effect.max) {
        log.push({ type: 'summon_failed', source: source.uid, enemy: effect.enemy });
        return;
      }
      const u = makeEnemyUnit(enemyDef(data, effect.enemy), `e${draft.nextUid}`);
      draft.nextUid += 1;
      draft.units.push(u);
      decideIntentMut(draft, u, data);
      log.push({ type: 'summon', source: source.uid, uid: u.uid, enemy: effect.enemy });
      return;
    }
    default:
      throw new Error(`未知的效果積木 type「${effect.type}」`);
  }
}

/** 純函式版：回傳 { battle（新）, log }。 */
export function applyBattleEffect(battle, effect, sourceUid, targetUid, data) {
  const draft = structuredClone(battle);
  const log = [];
  applyEffectMut(draft, effect, sourceUid, targetUid, data, log);
  return { battle: draft, log };
}
