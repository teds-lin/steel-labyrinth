// 戰鬥畫面用的純函式：把 core 的戰鬥狀態與 log 事件轉成要顯示的文字。不修改輸入、不碰 Phaser。
import { intentOf } from './core/battle/engine.js';
import { DOT_KINDS } from './core/battle/effects.js';
import { graphemes } from './core/name.js';

export const STATUS_NAMES = Object.freeze({ sleep: '睡眠', confuse: '混亂', taunt: '嘲諷', guard: '防禦', bind: '定身', silence: '禁聲', deceived: '誤認', misdirect: '轉向', decoy: '分身', nightmare: '噩夢', stance: '定式', burn: '灼燒', poison: '中毒' }); // burn、poison：持續傷害（dot 積木，不是 status）
export const STAT_NAMES = Object.freeze({ atk: '攻擊', def: '防禦', spd: '速度', will: '意志', eva: '閃避', hp: '生命', sp: '靈力' });
/** M9 延遲結算的傷害：狀態列的「待結算 N」（N 是還沒結算的合計）；沒有時回 null。 */
export function delayedPart(u) {
  const list = Array.isArray(u?.delayed) ? u.delayed : [];
  const sum = list.reduce((a, d) => a + (Number.isFinite(d?.amount) ? d.amount : 0), 0);
  return list.length ? `待結算${sum}` : null;
}
/** 持續傷害上身的說法（依種類換動詞）：「乙中毒了」「乙被灼燒」。 */
const DOT_ONSET = Object.freeze({ burn: '被灼燒', poison: '中毒了' });
/** 持續傷害：狀態列的「灼燒3」「中毒1」（剩下的回合數；依 DOT_KINDS 的固定順序）；沒有時空陣列。 */
export function dotParts(u) {
  const dot = u?.dot;
  if (!dot || typeof dot !== 'object') return [];
  return DOT_KINDS.filter((k) => Number.isFinite(dot[k]?.turns) && dot[k].turns > 0).map((k) => `${STATUS_NAMES[k]}${dot[k].turns}`);
}
/** 隊伍列的狀態放不下時分頁輪播：每頁盡量多放，結尾加「›」表示還有下一頁。fits(text) 回傳放不放得下。 */
export const STATUS_MORE = ' ›';
export const STATUS_PAGE_MS = 1600;
export function statusPages(parts, fits) {
  if (!parts.length) return [''];
  const all = parts.join(' ');
  if (fits(all)) return [all];
  const pages = [];
  let cur = [];
  for (const p of parts) {
    if (cur.length && !fits([...cur, p].join(' ') + STATUS_MORE)) {
      pages.push(cur.join(' ') + STATUS_MORE);
      cur = [p];
    } else cur.push(p);
  }
  if (cur.length) pages.push(cur.join(' ') + STATUS_MORE);
  return pages.length > 1 ? pages : [all]; // 只有一頁（單一狀態就放不下）：沒有下一頁，不加「›」，交給畫面截斷
}

export const REASON_TEXT = Object.freeze({ sp: '靈力不足', ammo: '子彈不足', no_target: '沒有可選的目標', silence: '禁聲中，無法使用' });
export const OUTCOME_TITLE = Object.freeze({ victory: '勝利', defeat: '戰敗', lost_control: '崩解', fled: '成功逃脫' });

const findIn = (list, id) => (Array.isArray(list) ? list.find((x) => x && x.id === id) : undefined);

/**
 * 每個 uid 的顯示名稱。同名的敵人（例如兩隻霧行者）依出場順序加上 A、B、C…，
 * 只有一隻時不加。召喚出來的敵人接在後面編號。
 */
export function unitLabels(battle) {
  const out = {};
  const byName = new Map();
  for (const u of battle.units) {
    if (u.side !== 'enemy') { out[u.uid] = u.name; continue; }
    if (!byName.has(u.name)) byName.set(u.name, []);
    byName.get(u.name).push(u.uid);
  }
  for (const [name, uids] of byName) {
    uids.forEach((uid, i) => { out[uid] = uids.length > 1 ? `${name}${String.fromCharCode(65 + i)}` : name; });
  }
  return out;
}

/** 行動順序列用的縮寫：名字前兩個字（主角的名字、「霧行者A」→「霧A」）。 */
export function shortLabel(label) {
  const g = graphemes(String(label ?? ''));
  const suffix = /[A-Z]$/.test(label ?? '') ? g[g.length - 1] : '';
  const base = suffix ? g.slice(0, -1) : g;
  return suffix ? `${base[0] ?? ''}${suffix}` : base.slice(0, 2).join('');
}

export const skillName = (data, id) => findIn(data?.skills, id)?.name ?? id ?? '';
export const itemName = (data, id) => findIn(data?.items, id)?.name ?? id ?? '';

/** 技能消耗的文字：「靈力 4」「子彈 1」，沒有消耗回「不消耗」。 */
export function costText(cost) {
  const parts = [];
  if (cost?.sp > 0) parts.push(`靈力 ${cost.sp}`);
  if (cost?.ammo > 0) parts.push(`子彈 ${cost.ammo}`);
  return parts.length ? parts.join('・') : '不消耗';
}

export const reasonText = (reason) => (reason ? REASON_TEXT[reason] ?? '現在無法使用' : '');

/** 技能按鈕的短資訊：可用時只放消耗，不可用時接上原因；完整描述改放在說明框（entry.detail）。 */
export const skillSub = (s) => (s.usable ? costText(s.cost) : `${costText(s.cost)}｜${reasonText(s.reason)}`);

/** 道具按鈕的短資訊：可用時不放字（描述在說明框），不可用時說明原因。 */
export const itemSub = (usable) => (usable ? null : '沒有可選的目標');

/** 說明框要顯示的文字：取聚焦項目的 detail；沒有（下一頁、返回、目標按鈕）回空字串。 */
export const helpText = (entry) => (typeof entry?.detail === 'string' ? entry.detail.trim() : '');

/** 說明框的字級、內距與預留行數（邏輯座標）。文字不截斷；預留行數＝玩家選單所有描述的最大行數（資料測試保證）。 */
export const HELP_BOX = Object.freeze({ fontSize: 15, minFontSize: 12, padX: 12, padY: 8, lineSpacing: 3, lineHeight: 22, lines: 2 });

/** 清單版面（技能、道具）：標題、說明框、按鈕由上而下都在面板內（y ≥ panelTop），不往戰場長。 */
export function listLayout() {
  const panelTop = 316;
  const textCap = HELP_BOX.lines * HELP_BOX.lineHeight + (HELP_BOX.lines - 1) * HELP_BOX.lineSpacing;
  const helpY = panelTop + 20;
  const helpH = textCap + HELP_BOX.padY * 2;
  return {
    panelTop,
    title: { centerY: panelTop + 11, bottom: panelTop + 20 },
    help: { y: helpY, h: helpH, textCap },
    buttons: { firstCenter: helpY + helpH + 3 + 22, h: 44, gap: 2 },
  };
}

/** 子選單標題：行動者名字已在上方的提示句（「○○要怎麼做？」），標題不重複。 */
export function menuTitle(kind, { sp = 0, maxSp = 0 } = {}) {
  return kind === 'skills' ? `技能　靈力 ${sp}/${maxSp}` : '道具';
}

export const TAP_AGAIN_HINT = '點一下使用';

/** 觸控：清單裡有說明的項目，第一次點未聚焦的只聚焦（看說明），已聚焦才使用。 */
export const shouldFocusFirst = ({ touch, layout, focused, hasDetail }) => !!touch && layout === 'list' && !focused && !!hasDetail;

/** 副標接上「點一下使用」提示（只在觸控且該項目已聚焦、可用時 with=true）。 */
export function subWithHint(base, withHint) {
  const b = base ?? '';
  if (!withHint) return b;
  return b ? `${b}｜${TAP_AGAIN_HINT}` : TAP_AGAIN_HINT;
}

/**
 * 估算說明文字換行後的行數（單元測試用；實機以 Phaser 量測為準，見 e2e）。
 * 依據：中文字與全形標點寬度 = 字級，半形英數約 0.56 倍字級；逐字換行（中文沒有空白可斷）。
 */
export function estimateHelpLines(text, wrapWidth, fontSize = HELP_BOX.fontSize) {
  let lines = 0;
  for (const para of String(text ?? '').split('\n')) {
    let used = 0;
    let n = 1;
    for (const ch of graphemes(para)) {
      const w = /[\u0020-\u007e]/.test(ch) ? fontSize * 0.56 : fontSize;
      if (used + w > wrapWidth) { n += 1; used = 0; }
      used += w;
    }
    lines += n;
  }
  return lines;
}

/** 我方回合的提示；不能逃跑的戰鬥（canFlee === false）要明講，免得玩家以為「逃跑」鍵不見了。 */
export const commandPrompt = (label, canFlee) => `${label}要怎麼做？${canFlee === false ? '（無法逃跑）' : ''}`;

/**
 * 被預兆揭露的意圖文字：「下一步：重擊 → 雷恩」。單體以外的技能不寫目標（全體寫「全體」）。
 * 沒有被揭露時回 null。
 */
export function intentText(battle, uid, data, labels = unitLabels(battle)) {
  const it = intentOf(battle, uid, data);
  if (!it) return null;
  return formatIntent({ uid, skill: it.skill, skill_name: it.skill_name, target: it.target }, data, labels);
}

/**
 * 意圖 → 「下一步：重擊 → 雷恩」。intent：{ uid（敵人自己）, skill, skill_name?, target?, target_name? }。
 * 目標名稱優先用畫面標籤（同名敵人有 A、B），沒有時用 target_name。
 */
export function formatIntent(intent, data, labels = {}) {
  const skill = findIn(data?.skills, intent.skill);
  const name = intent.skill_name ?? skill?.name ?? intent.skill ?? '';
  if (skill?.target === 'enemy_all') return `下一步：${name} → 全體`;
  const t = intent.target;
  const tName = (t && labels[t]) || intent.target_name || null;
  if (t && tName && t !== intent.uid) return `下一步：${name} → ${tName}`;
  return `下一步：${name}`;
}

/** intent_revealed 事件 → 意圖（給 formatIntent）。 */
export const revealedIntent = (ev) => ({
  uid: ev.target, skill: ev.skill, skill_name: ev.skill_name, target: ev.intent_target ?? null, target_name: ev.intent_target_name ?? null,
});

/** 召喚訊息：敵人的 summon_text（可含 {name}；不含時接在名字後面），沒有時「{name}出現了！」。 */
export function summonText(name, def) {
  const t = typeof def?.summon_text === 'string' && def.summon_text.trim() ? def.summon_text : '{name}出現了！';
  return t.includes('{name}') ? t.split('{name}').join(name) : `${name}${t}`;
}

/** 倒下訊息（M9）：敵人的 defeat_text（可含 {name}；不含時接在名字後面），沒有時「{name}倒下了」。 */
export function defeatText(name, text) {
  const t = typeof text === 'string' && text.trim() ? text : '{name}倒下了';
  return t.includes('{name}') ? t.split('{name}').join(name) : `${name}${t}`;
}

/** log 事件 → 訊息列的文字；不需要文字的事件回 null。 */
export function describe(ev, labels, data) {
  const n = (uid) => labels[uid] ?? uid ?? '';
  switch (ev.type) {
    case 'turn_start': return null;
    case 'sleep_skip': return `${n(ev.uid)}睡著了，無法行動`;
    case 'bind_skip': return `${n(ev.uid)}動彈不得`; // M9：中性的說法
    case 'wake': return `${n(ev.uid)}醒過來了！`;
    case 'expire': return null;
    case 'action':
      if (ev.item) return `${n(ev.uid)}使用了${itemName(data, ev.item)}`;
      return `${n(ev.uid)}的「${skillName(data, ev.skill)}」`;
    case 'cost': return null;
    case 'item_used': return null;
    case 'confused': return `${n(ev.uid)}陷入混亂，搞錯了目標！`;
    case 'retarget': return `目標已經倒下，改向${n(ev.to)}出手`;
    case 'deceived': return `${n(ev.uid)}把${n(ev.target)}誤認成敵人！`;
    case 'misdirect': return ev.intent ? `${n(ev.uid)}的目標轉向了${n(ev.target)}！` : `${n(ev.uid)}的攻擊轉向了${n(ev.target)}！`;
    case 'nightmare': return `${n(ev.uid)}在噩夢中受到 ${ev.amount} 點傷害`;
    case 'delayed_set': return `${n(ev.target)}身上記下了 ${ev.amount} 點待結算的傷害（${ev.turns} 回合後）`;
    case 'delayed_full': return `${n(ev.target)}身上的待結算已經滿了`;
    case 'delayed_hit': return `${n(ev.uid)}的待結算到期，受到 ${ev.amount} 點傷害`;
    case 'delayed_settled': return `${n(ev.uid)}的待結算全部結算，受到 ${ev.amount} 點傷害`;
    case 'delayed_none': return `${n(ev.target)}身上沒有待結算`;
    case 'cure': return `${n(ev.target)}的${STATUS_NAMES[ev.status] ?? ev.status}解除了`;
    case 'cure_none': // statuses：一招解除多種狀態、一種都沒解除（只有一行）
      if (Array.isArray(ev.statuses)) return `${n(ev.target)}沒有這招能解除的狀態`;
      return `${n(ev.target)}沒有${STATUS_NAMES[ev.status] ?? ev.status}`;
    case 'dot': // 持續傷害
      if (ev.kept) return `${n(ev.target)}身上已經有同等以上的${STATUS_NAMES[ev.kind] ?? ev.kind}`;
      return `${n(ev.target)}${DOT_ONSET[ev.kind] ?? `陷入${ev.kind}`}，接下來 ${ev.turns} 回合每回合受到 ${ev.amount} 點傷害`;
    case 'dot_hit': return `${n(ev.uid)}因${STATUS_NAMES[ev.kind] ?? ev.kind}受到 ${ev.amount} 點傷害`;
    case 'status_no_effect':
    case 'status_immune': return `對${n(ev.target)}沒有效果`; // status_immune：敵人的狀態回合上限 0
    case 'miss': return `${n(ev.target)}閃開了！`;
    case 'crit': return '爆擊！';
    case 'damage': return `${n(ev.target)}受到 ${ev.amount} 點傷害`;
    case 'heal': return `${n(ev.target)}回復了 ${ev.amount} 點生命`;
    case 'sp': return ev.amount >= 0 ? `${n(ev.target)}回復了 ${ev.amount} 點靈力` : `${n(ev.target)}失去了 ${-ev.amount} 點靈力`;
    case 'buff':
    case 'debuff':
      if (ev.kept) return `${n(ev.target)}的${STAT_NAMES[ev.stat] ?? ev.stat}已經有同等以上的效果`; // M9：整筆擇一，這次沒有改變
      return `${n(ev.target)}的${STAT_NAMES[ev.stat] ?? ev.stat}${ev.type === 'buff' ? '提升了' : '下降了'}`;
    case 'status':
      if (ev.status === 'guard') return `${n(ev.target)}擺好了防禦架勢`;
      if (ev.status === 'decoy') return `${n(ev.target)}身邊出現了分身`; // M8：增益狀態不用「陷入」
      if (ev.status === 'stance') return `${n(ev.target)}擺出了定式`;
      return `${n(ev.target)}陷入${STATUS_NAMES[ev.status] ?? ev.status}`;
    case 'status_resisted': return `${n(ev.target)}抵抗了${STATUS_NAMES[ev.status] ?? ev.status}`;
    case 'intent_revealed': // sleeping：下一步被睡眠取消、還沒醒（醒來重新決定時才看得到）
      return ev.sleeping ? `${n(ev.target)}睡著了，看不出下一步` : `看穿了${n(ev.target)}的${formatIntent(revealedIntent(ev), data, labels)}`;
    case 'intent_changed': // 敵人重新決定了下一步（中禁聲、被取消下一步的睡眠醒來）：揭露過才顯示（玩家本來就看不到沒揭露的意圖）
      return ev.revealed ? `${n(ev.uid)}改變了${formatIntent({ uid: ev.uid, skill: ev.skill, skill_name: ev.skill_name, target: ev.intent_target, target_name: ev.intent_target_name }, data, labels)}` : null;
    case 'collapse': return ev.amount >= 0 ? `崩解上升了 ${ev.amount}` : `崩解下降了 ${-ev.amount}`;
    case 'summon': return summonText(n(ev.uid), findIn(data?.enemies, ev.enemy));
    case 'summon_failed': return '但是什麼也沒有出現';
    case 'phase': return null;
    case 'defeated': return defeatText(n(ev.uid), ev.defeat_text);
    case 'drop': return `${n(ev.uid)}掉落了${itemName(data, ev.item)}`;
    case 'victory': return '戰鬥勝利！';
    case 'defeat': return '隊伍全滅了……';
    case 'lost_control': return '崩解到達極限，失去了自我……';
    case 'fled': return '成功逃脫了！';
    case 'flee_failed': return '逃跑失敗了！';
    default: return null;
  }
}

/** 掉落 → 「繃帶 ×1」的清單文字。 */
export function rewardLines(rewards, data) {
  const items = Array.isArray(rewards?.items) ? rewards.items : [];
  return items.map((d) => `${itemName(data, d.item)} ×${d.count}`);
}
