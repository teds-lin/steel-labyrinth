// 章節之間的銜接：結局畫面的「繼續」、通關回報的紀錄、從其他起點（manifest.alt_starts）建立新遊戲。純函式，不修改輸入。
import { pickContinue } from './continue.js';
import { newGame } from './state.js';
import { freshLineage } from './lineage.js';
import { HERO_ID } from './stats.js';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const findById = (list, id) => (Array.isArray(list) ? list.find((x) => isObj(x) && x.id === id) : undefined);

/**
 * 章節 chapterId 結束後的「繼續」：{ map, spawn, dialogue, next }，或 null。
 * 條件：story.end_screen.continue 合法，而且 manifest.chapters 裡有下一章（下一章已開放）。有結局的章節（例如第一部終章）也一樣。
 */
export function continueTarget(chapterId, state, data) {
  const story = findById(data?.story, chapterId);
  const chapters = Array.isArray(data?.manifest?.chapters) ? data.manifest.chapters : [];
  const i = chapters.indexOf(chapterId);
  const next = i >= 0 && i + 1 < chapters.length ? chapters[i + 1] : null;
  if (!next) return null;
  const t = pickContinue(story?.end_screen?.continue, state);
  return t ? { ...t, next } : null;
}

/** 通關回報的紀錄（/api/clear）：遊戲時間扣掉時間起點（第二部從開場起算），不小於 0。 */
export function clearRecord(chapterId, state, ending) {
  const total = Number.isFinite(state?.playtime_s) ? state.playtime_s : 0;
  const base = Number.isFinite(state?.playtime_base) ? state.playtime_base : 0;
  return { chapter: chapterId, ending: typeof ending === 'string' ? ending : null, play_seconds: Math.max(0, total - base), collapse: Number.isInteger(state?.collapse) ? state.collapse : 0 };
}

/**
 * 從其他起點建立新遊戲（標題畫面的「從第二部開始」之類）。startId：manifest.alt_starts[].id。
 * 起點：{ id, label, chapter, map, spawn, dialogue?, state:{ lineage?:{ id, rank }, ending?, flags?, items?, ammo?, party?:[隊友 id], chapter_done?, promotions?, collapse?, resonance?, allies? } }。
 * 位置、章節、計時從零開始；echo.charges 為 0（譜系的回溯免費）；崩解、共鳴預設 0。找不到起點丟錯。
 */
export function newGameAt(startId, { name, data }) {
  const alt = (Array.isArray(data?.manifest?.alt_starts) ? data.manifest.alt_starts : []).find((a) => isObj(a) && a.id === startId);
  if (!alt) throw new Error(`找不到起點「${startId}」`);
  const preset = isObj(alt.state) ? alt.state : {};
  const base = newGame({ name, manifest: { ...data.manifest, start: { map: alt.map, spawn: alt.spawn, echo_charges: 0 }, chapters: [alt.chapter] }, maps: data.maps });
  return {
    ...base,
    chapter: alt.chapter,
    chapter_done: Array.isArray(preset.chapter_done) ? [...preset.chapter_done] : [],
    lineage: isObj(preset.lineage) ? freshLineage(preset.lineage.id, preset.lineage.rank) : null,
    ending: typeof preset.ending === 'string' ? preset.ending : null,
    flags: isObj(preset.flags) ? { ...preset.flags } : {},
    items: isObj(preset.items) ? { ...preset.items } : {},
    ammo: Number.isInteger(preset.ammo) ? preset.ammo : 0,
    party: [{ id: HERO_ID, hp: null, sp: null }, ...(Array.isArray(preset.party) ? preset.party : []).map((id) => ({ id, hp: null, sp: null }))],
    promotions: Array.isArray(preset.promotions) ? preset.promotions.map((p) => ({ ...p })) : [],
    collapse: Number.isInteger(preset.collapse) ? preset.collapse : 0,
    allies: isObj(preset.allies) ? Object.fromEntries(Object.entries(preset.allies).map(([k, a]) => [k, { ...a }])) : {},
    resonance: isObj(preset.resonance) ? { ...preset.resonance } : {},
  };
}
