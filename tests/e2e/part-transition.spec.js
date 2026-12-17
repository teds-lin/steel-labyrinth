// 跨部銜接（測試資料）：在正式資料上加一個「下一章」與其他起點（page.route；不進正式資料）。
// - 第一部結局畫面出現「繼續」→ 進下一章的地圖、播開場（依結局分流、記下時間起點）。
// - continue.alt 依旗標分流到另一段開場。
// - 標題「新遊戲」→ 子選單 → 其他起點 → 取名 → 依預設存檔開始；「返回」與 Esc 回主選單。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, game, seedSaves } from './helpers.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const WEB_DATA = join(ROOT, 'web', 'data');
const PREFIX = '__fixture/transition/';
const URL_TX = `./?test=1&data=${PREFIX}`;
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

const TX_ROOM = { id: 'tx_room', name: '測試房間', tiles: ['#######', '#.....#', '#.....#', '#######'], legend: { '#': 'wall', '.': 'floor' }, spawns: [{ id: 'default', x: 3, y: 2, dir: 'up' }], objects: [{ id: 'obj_tx_door', x: 5, y: 1, look: 'dlg_tx_end' }] };
const TX_STORY = {
  id: 'tx_next', title: '測試章', end_screen: { title: '測試章　完', subtitle: '待續' },
  dialogues: [
    { id: 'dlg_tx_open', start: 'n1', nodes: [
      { id: 'n1', speaker: null, text: '三個月後。', branches: [{ if: { ending: 'lamp_kept' }, next: 'n_lamp' }], next: 'n2' },
      { id: 'n_lamp', speaker: null, text: '燈還亮著。', effects: [{ set_flag: 'tx_lamp' }], next: 'n2' },
      { id: 'n2', speaker: null, text: '開始。', effects: [{ mark_playtime_base: true }], next: 'END' },
    ] },
    { id: 'dlg_tx_end', start: 'n1', nodes: [{ id: 'n1', speaker: null, text: '結束。', effects: [{ chapter_end: 'tx_next' }], next: 'END' }] },
    { id: 'dlg_tx_b', start: 'n1', nodes: [{ id: 'n1', speaker: null, text: '另一條路。', effects: [{ set_flag: 'tx_b_open' }, { mark_playtime_base: true }], next: 'END' }] },
  ],
};
const ALT = { id: 'tx', label: '從測試起點開始', chapter: 'tx_next', map: 'tx_room', spawn: 'default', dialogue: 'dlg_tx_open',
  state: { lineage: { id: 'trace', rank: 7 }, ending: 'lamp_kept', party: ['ada'], flags: { dream_unlocked: true }, items: { revolver: 1 }, ammo: 6 } };

/**
 * 正式的其他起點加上測試起點（排最後）。子選單最多 3 個起點（validate 的上限）：正式起點已經 3 個時去掉最早的一個，
 * 較新的起點保留（它們的開場交接會檢查起點設的旗標）。
 */
const MAX_ALT_STARTS = 3;
const withTestStart = (alts = []) => [...alts.slice(Math.max(0, alts.length - (MAX_ALT_STARTS - 1))), ALT];
/** 子選單的選項（依位置選會隨開放的部數改變，一律依名稱選） */
const SUB_LABELS = ['從頭開始', ...withTestStart(readJson(join(WEB_DATA, 'manifest.json')).alt_starts ?? []).map((a) => a.label), '返回'];
/** 在標題的子選單把游標移到 label（預設聚焦第一項） */
async function focusTitleItem(g, page, label) {
  const items = (await page.evaluate(() => window.__SL.title().items)).map((it) => it.label);
  const i = items.indexOf(label);
  expect(i, `子選單沒有「${label}」：${items.join('、')}`).toBeGreaterThanOrEqual(0);
  for (let k = 0; k < i; k += 1) await g.key('ArrowDown');
}

const PART1 = ['prologue', 'chapter1', 'chapter2', 'chapter3', 'chapter4', 'chapter5', 'chapter6', 'chapter7', 'finale'];

async function useTransitionFixture(page) {
  await page.route(`**/${PREFIX}**`, async (route) => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname.split(`/${PREFIX}`)[1] ?? '');
    const send = (obj) => route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(obj) });
    if (rel === 'manifest.json') {
      // 測試章插在第一部終章之後；之後的章節照舊（測試章結束時接回終章原本的「繼續」）
      const m = readJson(join(WEB_DATA, 'manifest.json'));
      const at = m.chapters.indexOf('finale') + 1;
      m.chapters = [...m.chapters.slice(0, at), 'tx_next', ...m.chapters.slice(at)];
      m.files.story = [...m.files.story, 'tx_next'];
      m.files.maps = [...m.files.maps, 'tx_room'];
      m.alt_starts = withTestStart(m.alt_starts ?? []);
      // validate 要求起點的 chapter_done 列出起點之前的全部已開放章節：插入測試章後重算（正式起點多了 tx_next）
      m.alt_starts = m.alt_starts.map((a) => ({ ...a, state: { ...a.state, chapter_done: m.chapters.slice(0, m.chapters.indexOf(a.chapter)) } }));
      return send(m);
    }
    if (rel === 'story/tx_next.json') {
      const realNext = readJson(join(WEB_DATA, 'story', 'finale.json')).end_screen?.continue;
      return send(realNext ? { ...TX_STORY, end_screen: { ...TX_STORY.end_screen, continue: realNext } } : TX_STORY);
    }
    if (rel === 'maps/tx_room.json') return send(TX_ROOM);
    if (rel === 'story/finale.json') {
      const f = readJson(join(WEB_DATA, rel));
      f.end_screen.continue = { map: 'tx_room', spawn: 'default', dialogue: 'dlg_tx_open', alt: [{ if: { flag: 'tx_route_b' }, map: 'tx_room', spawn: 'default', dialogue: 'dlg_tx_b' }] };
      return send(f);
    }
    if (!rel.endsWith('.json')) return route.fulfill({ path: join(WEB_DATA, rel) });
    return send(readJson(join(WEB_DATA, rel)));
  });
}

function clearedSave(flags = {}) {
  return {
    schema_version: 5, player: { name: '艾琳' },
    lineage: { id: 'trace', rank: 7, learned: [{ id: 'trace', from: 9, to: 7 }] },
    location: { map: 'office_dawn', x: 9, y: 6, dir: 'up' },
    flags: { dream_unlocked: true, marlo_trusted: true, ...flags }, items: { revolver: 1 }, echo: { charges: 0 }, collapse: 10, resonance: {},
    chapter: 'finale', chapter_done: PART1, playtime_s: 7200,
    party: [{ id: 'hero', hp: null, sp: null }, { id: 'ada', hp: null, sp: null }], ammo: 3, pending: null, dream_return: null,
    promotions: [{ lineage: 'trace', rank: 8, forced: false, chapter: 'chapter4' }, { lineage: 'trace', rank: 7, forced: false, chapter: 'chapter7' }],
    ending: 'lamp_kept', allies: {}, playtime_base: 0,
  };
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

test.describe('跨部銜接（測試資料）', () => {
  test('第一部結局畫面有「繼續」：進下一章、依結局分流、記下時間起點', async ({ page }) => {
    await useTransitionFixture(page);
    await seedSaves(page, { 1: clearedSave() });
    const g = game(page);
    await page.goto(URL_TX);
    await loadSlot(g);
    await g.waitScene('ChapterEnd');
    await page.waitForFunction(() => (window.__SL.debug().chapterEnd?.items ?? []).some((it) => it.label === '繼續'));
    const labels = (await page.evaluate(() => window.__SL.debug().chapterEnd.items)).map((it) => it.label);
    expect(labels).toEqual(['繼續', '存檔', '回標題']);
    await g.pickChapterEnd('繼續');
    await g.waitScene('Map');
    await g.finishDialogue();
    const s = await g.st();
    expect(s.chapter).toBe('tx_next');
    expect(s.location.map).toBe('tx_room');
    expect(s.flags.tx_lamp).toBe(true);
    expect(s.playtime_base).toBeGreaterThanOrEqual(7200);
  });

  test('continue.alt：依旗標走另一段開場', async ({ page }) => {
    await useTransitionFixture(page);
    await seedSaves(page, { 1: clearedSave({ tx_route_b: true }) });
    const g = game(page);
    await page.goto(URL_TX);
    await loadSlot(g);
    await g.waitScene('ChapterEnd');
    await g.pickChapterEnd('繼續');
    await g.waitScene('Map');
    await g.finishDialogue();
    const s = await g.st();
    expect(s.flags.tx_b_open).toBe(true);
    expect(s.flags.tx_lamp).toBeUndefined();
  });

  test('標題「新遊戲」→ 子選單 → 其他起點 → 取名 → 依預設存檔開始', async ({ page }) => {
    await useTransitionFixture(page);
    const g = game(page);
    await page.goto(URL_TX);
    await g.waitScene('Title', 15_000);
    await g.sleep(300);
    await g.key('Enter'); // 新遊戲
    await page.waitForFunction(() => (window.__SL.title()?.items ?? []).some((it) => it.label === '從頭開始'));
    expect((await page.evaluate(() => window.__SL.title().items)).map((it) => it.label)).toEqual(SUB_LABELS);
    await focusTitleItem(g, page, ALT.label);
    await g.key('Enter');
    await g.waitScene('Name');
    await page.fill('.sl-name-input', '艾琳');
    await page.press('.sl-name-input', 'Enter');
    await g.waitScene('Map');
    await g.finishDialogue();
    const s = await g.st();
    expect(s).toMatchObject({
      chapter: 'tx_next', ending: 'lamp_kept', location: { map: 'tx_room' },
      lineage: { id: 'trace', rank: 7, learned: [{ id: 'trace', from: 9, to: 7 }] },
      flags: { dream_unlocked: true, tx_lamp: true }, ammo: 6,
    });
    expect(s.party.map((m) => m.id)).toEqual(['hero', 'ada']);
  });

  test('子選單的「返回」與 Esc 回到主選單', async ({ page }) => {
    await useTransitionFixture(page);
    const g = game(page);
    await page.goto(URL_TX);
    await g.waitScene('Title', 15_000);
    await g.sleep(300);
    const main = async () => (await page.evaluate(() => window.__SL.title().items)).map((it) => it.label);
    const first = await main();
    await g.key('Enter');
    await page.waitForFunction(() => (window.__SL.title()?.items ?? []).some((it) => it.label === '返回'));
    await focusTitleItem(g, page, '返回');
    await g.key('Enter'); // 返回
    await page.waitForFunction(() => (window.__SL.title()?.items ?? [])[0]?.label === '新遊戲');
    expect(await main()).toEqual(first);
    await g.key('Enter');
    await page.waitForFunction(() => (window.__SL.title()?.items ?? []).some((it) => it.label === '返回'));
    await g.key('Escape');
    await page.waitForFunction(() => (window.__SL.title()?.items ?? [])[0]?.label === '新遊戲');
  });
});
