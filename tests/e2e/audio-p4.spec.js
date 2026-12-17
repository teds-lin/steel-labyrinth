// 跨部選曲：第三部之後那一部的最終戰遭遇曲、終章各結局的結局曲、沒有背景音樂的地圖
// （?test=1 NullBackend：__SL.audio() 的 bgm／amb／battle／paused／music 記錄 director 的選曲）。
// 遭遇、結局、地圖與曲目一律從 web/data 與 web/audio/catalog.json 讀，這裡不寫死。
import { readFileSync } from 'node:fs';
import { test, expect, game, TEST_URL, seedSaves } from './helpers.js';
import { evalCondition } from '../../web/src/core/conditions.js';
import { freshLineage } from '../../web/src/core/lineage.js';

const readJson = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));
const readData = (rel) => readJson(`../../web/data/${rel}`);
const MANIFEST = readData('manifest.json');
const CHAPTERS = MANIFEST.chapters;
const CATALOG = readJson('../../web/audio/catalog.json');
const ENCOUNTERS = readData('encounters.json');
const story = (id) => readData(`story/${id}.json`);
const mapData = (id) => readData(`maps/${id}.json`);
const isTouch = (testInfo) => testInfo.project.name === 'mobile';

const P3F_ID = 'p3_finale';
const LATER = CHAPTERS.slice(CHAPTERS.indexOf(P3F_ID) + 1);
const EARLIER = CHAPTERS.slice(0, CHAPTERS.indexOf(P3F_ID) + 1);
const LAST_ID = LATER.findLast((id) => (story(id).endings ?? []).length > 0);
const LAST = story(LAST_ID);
const BEFORE_LAST = CHAPTERS[CHAPTERS.indexOf(LAST_ID) - 1];
const ALT = MANIFEST.alt_starts.at(-1);

/** 最終戰：不可逃、bgm 有寫而且不是一般 Boss 曲的遭遇。 */
const FINAL_FIGHTS = ENCOUNTERS.filter((e) => e.can_flee === false && typeof e.bgm === 'string' && e.bgm !== 'bgm_boss');

/** 資料裡出現過的字串（找某幾章的 story 提到哪些地圖）。 */
function strings(o, out = new Set()) {
  if (typeof o === 'string') out.add(o);
  else if (o && typeof o === 'object') for (const v of Object.values(o)) strings(v, out);
  return out;
}
const mentioned = (chapters) => chapters.reduce((s, id) => strings(story(id), s), new Set());
/**
 * 沒有背景音樂的下一部地圖：bgm === null、不是夢境、只在第三部之後的 story 提到。
 * 回傳 { map, chapter（第一個提到它的章節） }。
 */
function quietMap() {
  const earlier = mentioned(EARLIER);
  // 先挑環境音是 amb_harbor 的地圖，沒有才退回任何一張不放背景音樂的地圖
  for (const prefer of [(m) => m.amb === 'amb_harbor', () => true]) {
    for (const chapter of LATER) {
      const refs = mentioned([chapter]);
      for (const id of MANIFEST.files.maps) {
        if (!refs.has(id) || earlier.has(id)) continue;
        const m = mapData(id);
        if (m.bgm === null && m.dream !== true && prefer(m)) return { map: m, chapter };
      }
    }
  }
  return null;
}

function spawnAt(mapId, spawnId) {
  const spawns = mapData(mapId).spawns;
  const sp = spawns.find((s) => s.id === spawnId) ?? spawns[0];
  return { map: mapId, x: sp.x, y: sp.y, dir: sp.dir ?? 'down' };
}

/** 依 endings[].if 組出會成立的旗標與硬喝的階數（any 取第一支）。 */
function satisfy(cond, out = { flags: {}, forced: [] }) {
  if (cond === undefined) return out;
  if (Object.hasOwn(cond, 'flag')) out.flags[cond.flag] = true;
  else if (Object.hasOwn(cond, 'promoted_forced')) out.forced.push(cond.promoted_forced);
  else if (Array.isArray(cond.all)) cond.all.forEach((c) => satisfy(c, out));
  else if (Array.isArray(cond.any)) satisfy(cond.any[0], out);
  else throw new Error(`測試不會組這種條件：${JSON.stringify(cond)}`);
  return out;
}

/** 存檔：沿用 manifest 最後一個其他起點的預設狀態（兩支跨部測試共用同一套寫法）。done：chapter_done 列到哪一章（停在地圖上的存檔是前一章）。 */
function makeSave({ chapter, location, flags = {}, forced = [], ending = null, done = chapter }) {
  const pre = ALT.state;
  const base = Object.fromEntries(Object.entries(pre.flags).filter(([k]) => !/new_game$/.test(k) && !k.startsWith('p3_')));
  const promotions = pre.promotions.map((p) => ({ ...p, forced: forced.includes(p.rank) }));
  for (const rank of forced) {
    if (!promotions.some((p) => p.rank === rank)) promotions.push({ lineage: pre.lineage.id, rank, forced: true, chapter });
  }
  return {
    schema_version: 5, player: { name: '艾琳' },
    lineage: freshLineage(pre.lineage.id, Math.min(pre.lineage.rank, ...forced)),
    location, flags: { ...base, ...flags }, items: { ...pre.items }, echo: { charges: 0 }, collapse: 10, resonance: {},
    chapter, chapter_done: CHAPTERS.slice(0, CHAPTERS.indexOf(done) + 1), playtime_s: 14400,
    party: [{ id: 'hero', hp: null, sp: null }, ...pre.party.map((id) => ({ id, hp: null, sp: null }))], ammo: pre.ammo, pending: null, dream_return: null,
    promotions, ending, allies: structuredClone(pre.allies ?? {}), playtime_base: 0,
  };
}

const audio = (page) => page.evaluate(() => window.__SL.audio());
const waitMusic = (page, want, timeout = 5_000) => page.waitForFunction((w) => {
  const a = window.__SL.audio();
  return Object.entries(w).every(([k, v]) => JSON.stringify(a[k]) === JSON.stringify(v));
}, want, { timeout });
const lastMusic = async (page, n) => (await audio(page)).music.slice(-n).map((m) => [m.bgm, m.amb, m.battle]);

/** 標題「繼續」→ 存檔 1（按鍵也算手勢，之後的選曲會真的播）。 */
async function loadSlot(g) {
  await g.waitScene('Title', 15_000);
  await g.sleep(300);
  await g.key('ArrowDown');
  await g.key('Enter');
  await g.waitScene('Menu');
  await g.sleep(100);
  await g.key('Enter');
}

test.describe('跨部選曲：第三部之後的最終戰、結局與安靜的地圖', () => {
  test('資料：最終戰與結局用到的曲目都在目錄裡', () => {
    expect(FINAL_FIGHTS.length).toBeGreaterThan(0);
    const cues = new Set(Object.keys(CATALOG.cues));
    for (const e of FINAL_FIGHTS) expect(cues.has(e.bgm), `目錄沒有 ${e.bgm}`).toBe(true);
    for (const e of LAST.endings) {
      expect(typeof e.bgm).toBe('string');
      expect(cues.has(e.bgm), `目錄沒有 ${e.bgm}`).toBe(true);
    }
    // 三個結局各有自己的結局曲
    expect(new Set(LAST.endings.map((e) => e.bgm)).size).toBe(LAST.endings.length);
  });

  FINAL_FIGHTS.forEach((enc, i) => {
    test(`最終戰（第 ${i + 1} 場）：播遭遇指定的 ${enc.bgm}，地圖曲暫停`, async ({ page }, testInfo) => {
      test.skip(isTouch(testInfo), '選曲與輸入方式無關，只跑 desktop');
      const location = spawnAt(ALT.map, ALT.spawn);
      const done = CHAPTERS[CHAPTERS.indexOf(ALT.chapter) - 1];
      await seedSaves(page, { 1: makeSave({ chapter: ALT.chapter, done, location, flags: { [`enter:${ALT.map}`]: true }, ending: ALT.state.ending }) });
      const g = game(page);
      await page.goto(TEST_URL);
      await loadSlot(g);
      await g.waitScene('Map');
      const startMap = mapData(ALT.map);
      const mapBgm = Object.hasOwn(startMap, 'bgm') ? startMap.bgm : CATALOG.defaults.map;
      await waitMusic(page, { bgm: mapBgm, battle: false });
      if ((await g.dlg()) !== null) await g.finishDialogue();
      // 用遊戲自己的開戰流程（同 audio-p3.spec.js）
      await page.evaluate(async (id) => {
        const { game: phaser } = await window.__slImport('./src/main.js');
        phaser.scene.getScene('Map').doBattle(id);
      }, enc.id);
      await g.waitScene('Battle');
      await waitMusic(page, { bgm: enc.bgm, battle: true });
      expect((await audio(page)).paused).toEqual(mapBgm === null ? null : expect.objectContaining({ id: mapBgm }));
      const [[bgm, , battle]] = await lastMusic(page, 1);
      expect([bgm, battle]).toEqual([enc.bgm, true]);
    });
  });

  LAST.endings.forEach((ending, i) => {
    test(`終章結局（第 ${i + 1} 種）：結局畫面播 ${ending.bgm}`, async ({ page }, testInfo) => {
      test.skip(isTouch(testInfo), '選曲與輸入方式無關，只跑 desktop');
      const { flags, forced } = satisfy(ending.if);
      const cont = story(BEFORE_LAST).end_screen.continue;
      const save = makeSave({ chapter: LAST_ID, location: spawnAt(cont.map, cont.spawn), flags, forced });
      const hit = LAST.endings.find((e) => e.if === undefined || evalCondition(e.if, save));
      expect(hit.id).toBe(ending.id);
      await seedSaves(page, { 1: { ...save, ending: hit.id } });
      const g = game(page);
      await page.goto(TEST_URL);
      await loadSlot(g);
      await g.waitScene('ChapterEnd');
      await page.waitForFunction(() => window.__SL.debug().chapterEnd?.ending);
      expect((await page.evaluate(() => window.__SL.debug().chapterEnd)).ending.id).toBe(ending.id);
      await waitMusic(page, { bgm: ending.bgm, amb: null, battle: false });
      expect(await lastMusic(page, 1)).toEqual([[ending.bgm, null, false]]);
    });
  });

  test('沒有背景音樂的地圖：不播背景音樂、環境音照資料', async ({ page }, testInfo) => {
    test.skip(isTouch(testInfo), '選曲與輸入方式無關，只跑 desktop');
    const quiet = quietMap();
    expect(quiet, '第三部之後應該有 bgm 是 null、不是夢境的地圖').not.toBeNull();
    const { map, chapter } = quiet;
    const amb = Object.hasOwn(map, 'amb') ? map.amb : CATALOG.defaults.map_amb;
    const done = CHAPTERS[CHAPTERS.indexOf(chapter) - 1];
    await seedSaves(page, { 1: makeSave({ chapter, done, location: spawnAt(map.id), flags: { [`enter:${map.id}`]: true }, ending: ALT.state.ending }) });
    const g = game(page);
    await page.goto(TEST_URL);
    await loadSlot(g);
    await g.waitScene('Map');
    expect((await g.st()).location.map).toBe(map.id);
    await waitMusic(page, { bgm: null, amb, battle: false, paused: null });
    // 標題的主題曲之後換到這張地圖：背景音樂停掉、只剩環境音
    const music = (await audio(page)).music.map((m) => [m.bgm, m.amb, m.battle]);
    expect(music.at(-1)).toEqual([null, amb, false]);
    expect(music.some((m) => m[0] !== null)).toBe(true);
  });
});
