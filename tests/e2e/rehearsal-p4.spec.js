// 跨部：第三部終章 → 下一部；下一部終章的讀檔判定、通關後交談、結局畫面版面，以及標題畫面的最後一個其他起點。
// 下一部的章節、地圖、結局、旗標、按鈕文字一律從 web/data 讀，這裡不寫死。
import { readFileSync } from 'node:fs';
import { test, expect, game, TEST_URL, seedSaves } from './helpers.js';
import { createMockCloud, MOCK_API } from './cloud-mock.js';
import { dreamUi } from './dream-ui.js';
import { evalCondition } from '../../web/src/core/conditions.js';
import { freshLineage } from '../../web/src/core/lineage.js';

const readData = (rel) => JSON.parse(readFileSync(new URL(`../../web/data/${rel}`, import.meta.url), 'utf8'));
const MANIFEST = readData('manifest.json');
const CHAPTERS = MANIFEST.chapters;
const story = (id) => readData(`story/${id}.json`);
const mapData = (id) => readData(`maps/${id}.json`);
const isTouch = (testInfo) => testInfo.project.name === 'mobile';
/** 遊戲的邏輯畫面高度（360×640）。 */
const LOGICAL_H = 640;

const P3F_ID = 'p3_finale';
const P3F = story(P3F_ID);
/** p3_finale 之後的第一章（下一部的第一章）。 */
const NEXT = CHAPTERS[CHAPTERS.indexOf(P3F_ID) + 1];
/** 下一部的終章：第三部之後最後一個有 endings 的章節；BEFORE_LAST 是它的前一章。 */
const LAST_ID = CHAPTERS.slice(CHAPTERS.indexOf(P3F_ID) + 1).findLast((id) => (story(id).endings ?? []).length > 0);
const LAST = story(LAST_ID);
const BEFORE_LAST = CHAPTERS[CHAPTERS.indexOf(LAST_ID) - 1];
/** 標題「新遊戲」子選單的最後一個其他起點（下一部的起點）。 */
const ALT = MANIFEST.alt_starts.at(-1);
const P3_START = MANIFEST.alt_starts.find((a) => a.chapter === 'p3_prologue');

const doneThrough = (id) => CHAPTERS.slice(0, CHAPTERS.indexOf(id) + 1);

/** 地圖的出生點 → 存檔的 location。 */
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

/** 第一個成立的結局（最後一筆沒有 if）。 */
const firstEnding = (endings, state) => endings.find((e) => e.if === undefined || evalCondition(e.if, state));

/**
 * 存檔：隊伍、道具、隊友沿用 manifest 最後一個其他起點的預設狀態；旗標去掉「新遊戲」與第三部的路線旗標，再加上 flags。
 * forced：要寫成硬喝的階數（沒有的那一階補一筆）。
 */
function makeSave({ chapter, location, flags = {}, forced = [], ending = null }) {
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
    chapter, chapter_done: doneThrough(chapter), playtime_s: 14400,
    party: [{ id: 'hero', hp: null, sp: null }, ...pre.party.map((id) => ({ id, hp: null, sp: null }))], ammo: pre.ammo, pending: null, dream_return: null,
    promotions, ending, allies: structuredClone(pre.allies ?? {}), playtime_base: 0,
  };
}

/** 結局寫錯的三種寫法：null、別章的結局 id、不存在的 id。 */
const OTHER_ENDING = story('finale').endings[0].id;
const badEnding = (i, want) => [null, OTHER_ENDING, `${want}_x`][i % 3];

/** 下一部終章的存檔（停在結局畫面）：第 i 種結局的旗標組合、ending 故意寫錯。 */
function lastSave(i) {
  const { flags, forced } = satisfy(LAST.endings[i].if);
  const cont = story(BEFORE_LAST).end_screen.continue;
  const save = makeSave({ chapter: LAST_ID, location: spawnAt(cont.map, cont.spawn), flags, forced });
  const want = firstEnding(LAST.endings, save);
  expect(want.id, `第 ${i + 1} 種旗標組合應該判定成第 ${i + 1} 個結局`).toBe(LAST.endings[i].id);
  return { save: { ...save, ending: badEnding(i, want.id) }, want };
}

/** 在標題的子選單把游標移到 label（預設聚焦第一項；依名稱選，不依位置） */
async function focusTitleItem(g, page, label) {
  const items = (await page.evaluate(() => window.__SL.title().items)).map((it) => it.label);
  const i = items.indexOf(label);
  expect(i, `子選單沒有「${label}」：${items.join('、')}`).toBeGreaterThanOrEqual(0);
  for (let k = 0; k < i; k += 1) await g.key('ArrowDown');
}

async function loadSlot(g) {
  await g.waitScene('Title', 15_000);
  await g.sleep(300);
  await g.key('ArrowDown');
  await g.key('Enter');
  await g.waitScene('Menu');
  await g.sleep(100);
  await g.key('Enter');
}

const chapterEnd = (page) => page.evaluate(() => window.__SL.debug().chapterEnd);
const waitEndButtons = (page) => page.waitForFunction(() => (window.__SL.debug().chapterEnd?.items ?? []).length > 0);

async function seedCloud(page, info) {
  await page.addInitScript((v) => {
    if (sessionStorage.getItem('__sl_cloud_seeded')) return;
    sessionStorage.setItem('__sl_cloud_seeded', '1');
    localStorage.setItem('steel-labyrinth:cloud', v);
  }, JSON.stringify(info));
}

const savedSlots = (page) => page.evaluate(() => Object.fromEntries(Object.keys(localStorage)
  .filter((k) => k.startsWith('steel-labyrinth:save:')).sort().map((k) => [k, localStorage.getItem(k)])));

test.describe('跨部：第三部終章 → 下一部', () => {
  P3F.endings.forEach((ending, i) => {
    const { flags, forced } = satisfy(ending.if);
    test(`第三部已完結的存檔（第 ${i + 1} 種旗標組合、結局寫錯）→ 讀檔重新判定為 ${ending.id} →「繼續」進下一部開場`, async ({ page }) => {
      const save = makeSave({ chapter: P3F_ID, location: spawnAt(P3_START.map, P3_START.spawn), flags, forced });
      expect(firstEnding(P3F.endings, save).id).toBe(ending.id);
      await seedSaves(page, { 1: { ...save, ending: badEnding(i, ending.id) } });
      const g = game(page);
      await page.goto(TEST_URL);
      await loadSlot(g);
      await g.waitScene('ChapterEnd');
      await page.waitForFunction(() => window.__SL.debug().chapterEnd?.ending);
      const ce = await chapterEnd(page);
      expect(ce.ending).toMatchObject({ id: ending.id, title: ending.title, partTitle: P3F.end_screen.title });
      expect((await g.st()).ending).toBe(ending.id);
      await waitEndButtons(page);
      await g.pickChapterEnd('繼續');
      await g.waitScene('Map', 15_000);
      await g.waitDialogue(10_000);
      // 下一部的開場地圖：end_screen.continue，alt 依結局分流
      const c = P3F.end_screen.continue;
      const map = ((c.alt ?? []).find((a) => evalCondition(a.if, { ...save, ending: ending.id })) ?? c).map;
      const s = await g.st();
      expect(s.chapter).toBe(NEXT);
      expect(s.location.map).toBe(map);
      expect(s.ending).toBe(ending.id);
    });
  });

  test('p3_finale 的 end_screen 副標是下一部的名稱', async () => {
    const partName = LAST.end_screen.title.replace(/[\s　]*完$/u, '');
    expect(partName).not.toBe(LAST.end_screen.title);
    expect(P3F.end_screen.subtitle).toBe(partName);
  });

  test('標題「新遊戲」→ 子選單列出全部其他起點 →「從第四部開始」（最後一個起點）→ 取名 → 起點的章節與狀態', async ({ page }) => {
    expect(ALT.chapter).toBe(NEXT);
    const g = game(page);
    await page.goto(TEST_URL);
    await g.waitScene('Title', 15_000);
    await g.sleep(300);
    await g.key('Enter');
    await page.waitForFunction(() => (window.__SL.title()?.items ?? []).some((it) => it.label === '從頭開始'));
    const labels = ['從頭開始', ...MANIFEST.alt_starts.map((a) => a.label), '返回'];
    expect((await page.evaluate(() => window.__SL.title().items)).map((it) => it.label)).toEqual(labels);
    await focusTitleItem(g, page, ALT.label);
    await g.key('Enter');
    await g.waitScene('Name');
    await page.fill('.sl-name-input', '艾琳');
    await page.press('.sl-name-input', 'Enter');
    await g.waitScene('Map', 15_000);
    const s = await g.st();
    expect(s).toMatchObject({
      chapter: ALT.chapter, ending: ALT.state.ending, lineage: { id: ALT.state.lineage.id, rank: ALT.state.lineage.rank },
      location: { map: ALT.map }, chapter_done: ALT.state.chapter_done,
    });
    expect(s.flags).toMatchObject(ALT.state.flags);
  });

  test('newGame 輔助函式（toName）在有其他起點時照樣走「從頭開始」', async ({ page }) => {
    const g = game(page);
    await page.goto(TEST_URL);
    await g.newGame('艾琳');
    expect((await g.st()).chapter).toBe(CHAPTERS[0]);
  });
});

test.describe('跨部：下一部終章的結局畫面', () => {
  LAST.endings.forEach((_, i) => {
    test(`下一部終章存檔（第 ${i + 1} 種旗標組合、結局寫錯）→ 讀檔後重新判定 → 沒有「繼續」、有通關後交談的按鈕`, async ({ page }) => {
      const { save, want } = lastSave(i);
      await seedSaves(page, { 1: save });
      const g = game(page);
      await page.goto(TEST_URL);
      await loadSlot(g);
      await g.waitScene('ChapterEnd');
      await page.waitForFunction(() => window.__SL.debug().chapterEnd?.ending);
      await waitEndButtons(page);
      const ce = await chapterEnd(page);
      expect(ce.ending).toMatchObject({ id: want.id, title: want.title, partTitle: LAST.end_screen.title });
      expect((await g.st()).ending).toBe(want.id);
      expect(ce.continue).toBeNull();
      const labels = ce.items.map((it) => it.label);
      expect(labels).not.toContain('繼續');
      expect(labels).toContain(LAST.revisit.label);
      expect(ce.revisit).toMatchObject({ label: LAST.revisit.label, view: 'buttons' });
    });
  });

  // 結局畫面 → 夢客清單 → 模擬 API 回一句 → 回到結局畫面：通關回報只送一次、存檔與 state 不變、送出的章節與旗標照 revisit。
  // 從前一章的章節結束畫面按「繼續」，實際播完終章的開場與結局對話（讀檔回到結局畫面不會回報通關）。
  test('通關後交談', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const touch = isTouch(testInfo);
    const mock = createMockCloud();
    await mock.attach(page);
    await seedCloud(page, mock.seedPlayer());
    const rv = LAST.revisit;
    const { flags, forced } = satisfy(LAST.endings[0].if);
    const cont = story(BEFORE_LAST).end_screen.continue;
    // revisit.omit_flags 全部放進存檔：送出時一個都不可以出現
    const omitted = Object.fromEntries(rv.omit_flags.map((f) => [f, true]));
    const save = makeSave({ chapter: BEFORE_LAST, location: spawnAt(cont.map, cont.spawn), flags: { ...flags, ...omitted }, forced, ending: ALT.state.ending });
    const want = firstEnding(LAST.endings, save);
    await seedSaves(page, { 1: save });
    const g = game(page, { touch });
    const u = dreamUi(page, g, touch);
    await page.goto(`${TEST_URL}&api=${encodeURIComponent(MOCK_API)}`);
    await loadSlot(g);
    await g.waitScene('ChapterEnd');
    await waitEndButtons(page);
    await g.pickChapterEnd('繼續');
    await g.waitScene('Map', 15_000);
    for (let k = 0; k < 40 && (await g.scene()) !== 'ChapterEnd'; k += 1) {
      if (await g.dlg()) await g.finishDialogue(); else await g.sleep(200);
    }
    await g.waitScene('ChapterEnd', 15_000);
    await page.waitForFunction(() => ['ok', 'failed'].includes(window.__SL.debug().chapterEnd?.clearReport?.status), null, { timeout: 10_000 });
    await waitEndButtons(page);
    const clears = () => mock.calls(/\/api\/clear$/, 'POST');
    let ce = await chapterEnd(page);
    expect(ce.ending.id).toBe(want.id);
    expect(ce.clearReport.status).toBe('ok');
    expect(clears()).toHaveLength(1);
    expect(clears()[0].body).toMatchObject({ chapter: LAST_ID, ending: want.id });
    const slots0 = await savedSlots(page);
    const st0 = await g.st();
    expect(st0.chapter_done).toContain(LAST_ID);

    // 結局畫面 → 夢客清單
    await g.pickChapterEnd(rv.label);
    await page.waitForFunction(() => window.__SL.debug().chapterEnd?.revisit?.view === 'guests');
    ce = await chapterEnd(page);
    expect(ce.revisit.guests.map((x) => x.id)).toEqual(rv.guests);
    const guest = ce.revisit.guests[0];
    await g.pickChapterEnd(guest.name);
    await u.waitChat();
    await u.waitReady();
    const last = await u.say('你好');
    expect(last.source).toBe('ai');
    const req = mock.calls(/^\/api\/dream\/chat$/, 'POST').at(-1).body;
    expect(req).toMatchObject({ guest: guest.id, chapter: rv.chapter });
    expect(Array.isArray(req.flags)).toBe(true);
    expect(req.flags.length).toBeGreaterThan(0);
    for (const f of rv.omit_flags) expect(req.flags).not.toContain(f);

    // 離開交談 → 夢客清單 →「返回」→ 結局畫面的按鈕列
    await u.tapButton('leave');
    await g.waitScene('ChapterEnd');
    await page.waitForFunction(() => window.__SL.debug().chapterEnd?.revisit?.view === 'guests');
    await g.pickChapterEnd('返回');
    await page.waitForFunction(() => window.__SL.debug().chapterEnd?.revisit?.view === 'buttons');
    ce = await chapterEnd(page);
    expect(ce.ending.id).toBe(want.id);
    expect(ce.items.map((it) => it.label)).toContain(rv.label);
    expect(clears()).toHaveLength(1);
    expect(await savedSlots(page)).toEqual(slots0);
    const st1 = await g.st();
    expect(st1.playtime_s).toBe(st0.playtime_s);
    expect(st1).toEqual(st0);
  });

  // 致謝用資料裡真的行數；桌面與手機各截一張圖（只存檔，不做快照比對）。
  test('結局畫面版面：按鈕列不蓋到致謝', async ({ page }, testInfo) => {
    const { save, want } = lastSave(0);
    await seedSaves(page, { 1: save });
    const g = game(page, { touch: isTouch(testInfo) });
    await page.goto(TEST_URL);
    await loadSlot(g);
    await g.waitScene('ChapterEnd');
    await waitEndButtons(page);
    await g.sleep(400);
    const ce = await chapterEnd(page);
    expect(ce.ending.id).toBe(want.id);
    expect(ce.credits).toHaveLength(LAST.end_screen.credits.length);
    expect(ce.items.map((it) => it.label)).toContain(LAST.revisit.label);
    expect(ce.creditsBottom).not.toBeNull();
    const top = Math.min(...ce.items.map((it) => it.y));
    const bottom = Math.max(...ce.items.map((it) => it.y + it.h));
    expect(top, `按鈕列上緣 ${top} 不可以高於致謝底部 ${ce.creditsBottom}`).toBeGreaterThanOrEqual(ce.creditsBottom);
    expect(bottom).toBeLessThanOrEqual(LOGICAL_H);
    await page.screenshot({ path: testInfo.outputPath(`ending-layout-${testInfo.project.name}.png`) });
  });
});
