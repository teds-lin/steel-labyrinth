// 通關後從結局畫面再和夢客交談（重訪；DATA-FORMAT「通關後交談」）：入口條件、要送出的章節與旗標、聊天紀錄的鍵。
// 純函式，不修改輸入、不丟例外。結局畫面（scenes/ChapterEndScene.js）與交談畫面（scenes/DreamChatScene.js）共用。
import { endingsOf } from './ending.js';
import { guestFor } from './dream.js';
import { flagsForDream } from '../cloud/dream.js';

/** 交談畫面的情境：一般模式是 null（照目前的存檔），重訪模式是 { mode: REVISIT_MODE, chapter, flags }。 */
export const REVISIT_MODE = 'revisit';
/** revisit.guests 的上限（結局畫面的清單放得下 6 位＋「返回」）。 */
export const MAX_REVISIT_GUESTS = 6;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v !== '';
const isStrList = (v) => Array.isArray(v) && v.every(isStr);

/** story 的 revisit 欄位 → 整理過的複本；形狀不對回 null。 */
function cleanRevisit(rv) {
  if (!isObj(rv) || !isStr(rv.chapter)) return null;
  if (!isStrList(rv.guests) || rv.guests.length === 0) return null;
  if (rv.omit_flags !== undefined && !isStrList(rv.omit_flags)) return null;
  if (typeof rv.label !== 'string' || rv.label.trim() === '') return null;
  return { chapter: rv.chapter, guests: [...rv.guests], omit_flags: [...(rv.omit_flags ?? [])], label: rv.label };
}

/**
 * 結局畫面要不要顯示重訪的按鈕：這一章的 story 有 revisit、state.ending 是這一章 endings 的結局、chapter_done 含這一章。
 * 成立時回傳 { chapter, guests, omit_flags, label }（複本），否則 null（資料壞掉也是 null）。
 */
export function revisitFor(chapterId, state, data) {
  try {
    if (!isStr(chapterId) || !isObj(state)) return null;
    const story = Array.isArray(data?.story) ? data.story.find((s) => isObj(s) && s.id === chapterId) : undefined;
    const rv = cleanRevisit(story?.revisit);
    if (!rv) return null;
    if (!isStr(state.ending) || !endingsOf(chapterId, data).some((e) => e.id === state.ending)) return null;
    if (!Array.isArray(state.chapter_done) || !state.chapter_done.includes(chapterId)) return null;
    return rv;
  } catch {
    return null;
  }
}

/**
 * 重訪時送出的旗標：先從 state.flags 拿掉 omit_flags，再交給 flagsForDream 排序與截斷
 * （先過濾再截斷：拿掉的旗標不佔名額，也不會因為截斷位置不同而漏掉別的旗標）。結局 id 不在旗標裡，不會送出。
 * 譜系衍生的 lin_start_*、lin_now_*（flagsForDream 依 state.lineage 產生）一起帶上，omit_flags 拿不掉。
 */
export function revisitFlags(state, revisit) {
  const flags = isObj(state?.flags) ? state.flags : {};
  const omit = new Set(isStrList(revisit?.omit_flags) ? revisit.omit_flags : []);
  const kept = Object.fromEntries(Object.entries(flags).filter(([k]) => !omit.has(k)));
  return flagsForDream({ flags: kept, lineage: isObj(state) ? state.lineage : null });
}

/** 重訪的交談情境（啟動交談畫面時傳入）：章節固定是 revisit.chapter，旗標是 revisitFlags。凍結。 */
export function revisitContext(revisit, state) {
  return Object.freeze({ mode: REVISIT_MODE, chapter: revisit.chapter, flags: Object.freeze(revisitFlags(state, revisit)) });
}

/** 重訪的夢客清單：[{ id, name, guest }]。名字照 guestFor 在 revisit.chapter 找；找不到時 guest 是 null、名字用 id。 */
export function revisitGuests(revisit, data) {
  const st = { chapter: revisit?.chapter };
  return (isStrList(revisit?.guests) ? revisit.guests : []).map((id) => {
    const guest = guestFor(id, st, data);
    return { id, name: isStr(guest?.name) ? guest.name : id, guest: guest ?? null };
  });
}

/** 交談畫面收到的情境：合法的重訪情境 → 凍結的複本；不傳或壞掉 → null（一般模式）。 */
export function normalizeChatContext(raw) {
  if (!isObj(raw) || raw.mode !== REVISIT_MODE || !isStr(raw.chapter) || !isStrList(raw.flags)) return null;
  return Object.freeze({ mode: REVISIT_MODE, chapter: raw.chapter, flags: Object.freeze([...raw.flags]) });
}

/** 找夢客定義用的狀態：一般模式是目前的 state；重訪模式是 { chapter: 情境的章節 }。 */
export function chatGuestState(context, state) {
  return context ? { chapter: context.chapter } : state;
}

/**
 * 旗標快照的短雜湊（8 位十六進位，FNV-1a 32 位元；不是加密用途）：每個名稱後面接 \0 再算，["ab"] 和 ["a","b"] 不同。
 * flags 是 revisitFlags 的結果：順序固定（最前面是譜系的 lin_start_*、lin_now_*，其餘排序過），同一份存檔每次算出來都一樣。
 */
export function flagsDigest(flags) {
  let h = 0x811c9dc5;
  for (const f of flags) {
    for (const ch of `${f}\0`) {
      h ^= ch.codePointAt(0);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * 聊天紀錄與送出中請求的鍵：一般模式是夢客 id（同原本）；重訪模式是 revisit:<章節>:<旗標快照的短雜湊>:<夢客 id>，
 * 和一般模式分開，也和另一份通關存檔（旗標不同）的重訪分開（同一頁讀了別條路線的存檔，舊路線的對話不會當成 history 送出）。
 */
export function chatLogKey(context, guestId) {
  return context ? `${REVISIT_MODE}:${context.chapter}:${flagsDigest(context.flags)}:${guestId}` : guestId;
}

/**
 * 送出時的章節與旗標：一般模式讀送出當下的 state（沒有章節時用 manifest 的第一章，再沒有用 prologue）；
 * 重訪模式固定用情境的章節與旗標。
 */
export function chatSendContext(context, state, data) {
  if (context) return { chapter: context.chapter, flags: [...context.flags] };
  const chapter = typeof state?.chapter === 'string' ? state.chapter : (data?.manifest?.chapters?.[0] ?? 'prologue');
  return { chapter, flags: flagsForDream(state) };
}
