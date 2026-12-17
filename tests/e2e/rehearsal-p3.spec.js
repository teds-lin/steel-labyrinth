// 跨部：第二部終章的「繼續」、讀檔後的結局判定、進入第三部，以及標題畫面的「從第三部開始」。
import { readFileSync } from 'node:fs';
import { test, expect, game, TEST_URL, seedSaves } from './helpers.js';

const readData = (rel) => JSON.parse(readFileSync(new URL(`../../web/data/${rel}`, import.meta.url), 'utf8'));
const P2F = readData('story/p2_finale.json');
const PART1 = ['prologue', 'chapter1', 'chapter2', 'chapter3', 'chapter4', 'chapter5', 'chapter6', 'chapter7', 'finale'];
const PART2 = ['p2_prologue', 'p2_chapter1', 'p2_chapter2', 'p2_chapter3', 'p2_chapter4', 'p2_chapter5', 'p2_chapter6', 'p2_chapter7', 'p2_finale'];

function p2Done({ flags = {}, ending = null } = {}) {
  return {
    schema_version: 5, player: { name: '艾琳' },
    lineage: { id: 'trace', rank: 5, learned: [{ id: 'trace', from: 9, to: 5 }] },
    location: { map: 'office_p2_dawn', x: 6, y: 6, dir: 'up' },
    flags: { dream_unlocked: true, met_guests: true, three_revealed: true, nine_revealed: true, six_seated: true, p2_allies_promoted: true, ...flags },
    items: { revolver: 1, pocket_watch: 1 }, echo: { charges: 0 }, collapse: 10, resonance: {},
    chapter: 'p2_finale', chapter_done: [...PART1, ...PART2], playtime_s: 14400,
    party: [{ id: 'hero', hp: null, sp: null }, { id: 'ada', hp: null, sp: null }], ammo: 3, pending: null, dream_return: null,
    promotions: [[8, 'chapter4'], [7, 'chapter7'], [6, 'p2_chapter4'], [5, 'p2_chapter7']].map(([rank, chapter]) => ({ lineage: 'trace', rank, forced: false, chapter })),
    ending, allies: { ada: { rank: 7 }, marlo: { rank: 6 }, herb: { rank: 8 }, nara: { rank: 7 } }, playtime_base: 0,
  };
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

test.describe('跨部：第二部終章 → 第三部', () => {
  for (const [label, flags, bad, want, map] of [
    ['掩護過三點、結局是 null', { p2c5_covered_three: true }, null, 'beyond_the_line', 'office_p3'],
    ['什麼都沒有、結局亂寫', {}, 'true_end', 'on_the_rails', 'office_p3'],
    ['讓汽笛蓋過、結局亂寫', { p2_let_silence: true }, 'beyond_the_line_x', 'silenced', 'sanatorium_ward'],
  ]) {
    test(`已完結的第二部存檔（${label}）→ 讀檔重新判定為 ${want} → 「繼續」進第三部開場（${map}）`, async ({ page }) => {
      await seedSaves(page, { 1: p2Done({ flags, ending: bad }) });
      const g = game(page);
      await page.goto(TEST_URL);
      await loadSlot(g);
      await g.waitScene('ChapterEnd');
      await page.waitForFunction(() => window.__SL.debug().chapterEnd?.ending);
      const ce = (await page.evaluate(() => window.__SL.debug())).chapterEnd;
      const ending = P2F.endings.find((e) => e.id === want);
      expect(ce.ending).toMatchObject({ id: want, title: ending.title, partTitle: P2F.end_screen.title });
      expect((await g.st()).ending).toBe(want);
      await page.waitForFunction(() => (window.__SL.debug().chapterEnd?.items ?? []).length > 0);
      await g.pickChapterEnd('繼續');
      await g.waitScene('Map', 15_000);
      await g.waitDialogue(10_000);
      const s = await g.st();
      expect(s.chapter).toBe('p3_prologue');
      expect(s.location.map).toBe(map);
    });
  }

  test('p2_finale 的 end_screen 副標是下一部的名稱', async () => {
    expect(P2F.end_screen.subtitle).toBe('第三部　銘名之夜');
  });

  test('標題「新遊戲」→ 子選單列出全部其他起點 →「從第三部開始」→ 取名 → 第三部序章', async ({ page }) => {
    const g = game(page);
    await page.goto(TEST_URL);
    await g.waitScene('Title', 15_000);
    await g.sleep(300);
    await g.key('Enter');
    await page.waitForFunction(() => (window.__SL.title()?.items ?? []).some((it) => it.label === '從頭開始'));
    // 其他起點依開放的部數增加：從資料讀，第二、三部的起點一定在
    const labels = ['從頭開始', ...readData('manifest.json').alt_starts.map((a) => a.label), '返回'];
    expect(labels).toEqual(expect.arrayContaining(['從第二部開始', '從第三部開始']));
    expect((await page.evaluate(() => window.__SL.title().items)).map((it) => it.label)).toEqual(labels);
    await focusTitleItem(g, page, '從第三部開始');
    await g.key('Enter');
    await g.waitScene('Name');
    await page.fill('.sl-name-input', '艾琳');
    await page.press('.sl-name-input', 'Enter');
    await g.waitScene('Map', 15_000);
    const s = await g.st();
    expect(s).toMatchObject({ chapter: 'p3_prologue', ending: 'beyond_the_line', lineage: { id: 'trace', rank: 5 } });
    expect(s.flags.p3_new_game).toBe(true);
  });

  test('newGame 輔助函式（toName）在有其他起點時照樣走「從頭開始」', async ({ page }) => {
    const g = game(page);
    await page.goto(TEST_URL);
    await g.newGame('艾琳');
    expect((await g.st()).chapter).toBe('prologue');
  });
});
