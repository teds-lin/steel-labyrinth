// 章節結束後的接續地點：end_screen.continue＝{ map, spawn, dialogue?, alt?:[{ if, map, spawn, dialogue? }] }。
// alt 依序比對，第一個 if 成立的取代預設的 map／spawn／dialogue（例如依路線旗標去不同的據點）；都不成立就用預設。
// alt 的 if 求值時沒有遊戲資料，不能用 can_promote／resonance_gte（validate 擋）。
import { evalCondition } from './conditions.js';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v !== '';

/** 依 state 選出 continue 的目的地 { map, spawn, dialogue }（dialogue 可能是 null）；continue 不合法時回 null。 */
export function pickContinue(cont, state) {
  if (!isObj(cont) || !isStr(cont.map) || !isStr(cont.spawn)) return null;
  for (const a of Array.isArray(cont.alt) ? cont.alt : []) {
    if (isObj(a) && isStr(a.map) && isStr(a.spawn) && isObj(a.if) && evalCondition(a.if, state)) {
      return { map: a.map, spawn: a.spawn, dialogue: isStr(a.dialogue) ? a.dialogue : null };
    }
  }
  return { map: cont.map, spawn: cont.spawn, dialogue: isStr(cont.dialogue) ? cont.dialogue : null };
}
