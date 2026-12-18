// 起始譜系（第一部第一章的藥櫃）：讀痕者以外的七條起點都能從畫面上選到、看得清楚、玩得下去、存得起來。
// 桌機用鍵盤、手機全程用 tap。選項的走法、名稱、技能一律從公開資料讀，不寫死；讀痕者的主線流程在 battle.spec.js，這裡不重複。
// 標題以「線上驗證用：」開頭的那一項，上線後會對正式網站跑（只有靜態檔，不碰雲端）；雲端那一項用模擬 API（cloud-mock.js）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, game, TEST_URL, makeSave, seedSaves } from './helpers.js';
import { createMockCloud, MOCK_API } from './cloud-mock.js';
import { installFakeTurnstile } from './fake-turnstile.js';

const isTouch = (testInfo) => testInfo.project.name === 'mobile';
const readData = (rel) => JSON.parse(readFileSync(new URL(`../../web/data/${rel}`, import.meta.url), 'utf8'));
const CH1 = readData('story/chapter1.json');
const SKILLS = readData('skills.json');
const dialogue = (id) => CH1.dialogues.find((d) => d.id === id);
const CABINET = dialogue('dlg_cabinet');
const OLD_START = 'trace';
const CLOUD_URL = `./?test=1&api=${encodeURIComponent(MOCK_API)}`;

/** 藥櫃裡走到 set_lineage <id> 的選項：[{ node, text, index }]（從分排那一句開始，條件分流走預設的 next）。 */
function picksFor(id) {
  const byId = new Map(CABINET.nodes.map((n) => [n.id, n]));
  const queue = [['shelf', []]];
  const seen = new Set();
  while (queue.length) {
    const [at, picks] = queue.shift();
    const n = byId.get(at);
    if (!n || seen.has(at)) continue;
    seen.add(at);
    if ((n.effects ?? []).some((e) => e.set_lineage?.id === id)) return picks;
    if (n.choices) n.choices.forEach((c, index) => queue.push([c.next, [...picks, { node: n.id, text: c.text, index }]]));
    else queue.push([n.next, picks]);
  }
  throw new Error(`藥櫃裡選不到 ${id}`);
}
/** 一條起點在畫面上會看到的字：階 9 的名稱、調查鍵名稱、第一個技能 */
function startInfo(id) {
  const r9 = readData(`lineages/${id}.json`).ranks.find((r) => r.rank === 9);
  return { id, name: r9.name, key: r9.field_labels[r9.field[0]], skill: SKILLS.find((s) => s.id === r9.skills[0]), picks: picksFor(id) };
}
const STARTS = [...new Set(CABINET.nodes.flatMap((n) => (n.effects ?? []).map((e) => e.set_lineage?.id)).filter(Boolean))];
const NEW_STARTS = STARTS.filter((id) => id !== OLD_START).map(startInfo);

/** 第一章：聽完說明、站在辦公室、還沒喝靈劑的存檔（用長一點的名字，順便看名牌與對話排得下） */
const beforeCabinet = (over = {}) => makeSave({
  player: { name: '亞歷山大・雷恩' },
  location: { map: 'office', x: 10, y: 3, dir: 'right' },
  flags: { 'enter:attic': true, 'enter:hallway': true, 'enter:street': true, 'enter:office': true, door_open: true, talked_landlady: true, told_truth: true, ch1_briefed: true },
  items: { attic_key: 1, pocket_watch: 1 },
  chapter: 'chapter1',
  chapter_done: ['prologue'],
  playtime_s: 700,
  ...over,
});

const hud = (page) => page.evaluate(() => window.__SL.hud());
const menu = (page) => page.evaluate(() => window.__SL.menu());
/** 設了 SL_SHOT_DIR 才存截圖（人工看畫面用；和 cloud.spec.js 同一個變數）。 */
async function shot(page, name) {
  if (process.env.SL_SHOT_DIR) await page.screenshot({ path: join(process.env.SL_SHOT_DIR, `${name}.png`) });
}

/** 標題 →「繼續」→ 存檔 slot → 地圖。 */
async function loadSlot(page, g, slot) {
  await g.waitScene('Title', 15_000);
  await page.waitForFunction(() => (window.__SL.title()?.items ?? []).some((it) => it.label === '繼續' && it.enabled), null, { timeout: 8_000 });
  await g.sleep(200);
  const it = (await page.evaluate(() => window.__SL.title())).items.find((x) => x.label === '繼續');
  await g.pointAt(it.x, it.y);
  await g.waitScene('Menu');
  await g.pickMenu(`存檔 ${slot}`);
  await g.waitScene('Map');
  await g.sleep(150);
}

/** 對話框與選項現在的排版（邏輯座標 360×640）：文字有沒有超出按鈕或畫面、有沒有被縮成「…」。 */
const layout = (page) => page.evaluate(async () => {
  const { game: phaser } = await window.__slImport('./src/main.js');
  const box = phaser.scene.getScene('UI').dialogue;
  const b = box.text.getBounds();
  return {
    text: box.text.text, lines: box.text.getWrappedText(box.text.text), textBox: { left: b.left, right: b.right, bottom: b.bottom },
    choices: (box.choiceList?.buttons ?? []).map((x) => ({ label: x.label.text, width: x.label.displayWidth, scale: x.label.scaleX, room: x.w, left: x.x - x.w / 2, right: x.x + x.w / 2, top: x.y - x.h / 2, h: x.h })),
  };
});
/** HUD 與能力鍵的排版。 */
const hudLayout = (page) => page.evaluate(async () => {
  const { game: phaser } = await window.__slImport('./src/main.js');
  const ui = phaser.scene.getScene('UI');
  const r = (o) => { const b = o.getBounds(); return { left: b.left, right: b.right }; };
  return { map: r(ui.mapName), echo: r(ui.echoText), info: { ...r(ui.infoText), scale: ui.infoText.scaleX }, collapse: r(ui.collapseText), key: { width: ui.abilityButton.label.displayWidth, room: ui.abilityButton.w } };
});

/** 對話框的範圍（DialogueBox.js 的 BOX）。 */
const BOX = { left: 8, right: 352, bottom: 632 };

async function expectReadable(page, d) {
  const v = await layout(page);
  expect(v.textBox.left, `「${v.text}」左邊`).toBeGreaterThanOrEqual(BOX.left);
  expect(v.textBox.right, `「${v.text}」右邊`).toBeLessThanOrEqual(BOX.right);
  expect(v.textBox.bottom, `「${v.text}」下面`).toBeLessThanOrEqual(BOX.bottom);
  if (!d.choices) return;
  expect(v.choices.map((c) => c.label), '選項的字完整，沒有縮成「…」').toEqual(d.choices);
  for (const c of v.choices) {
    expect(c.width, `選項「${c.label}」的字在按鈕裡`).toBeLessThanOrEqual(c.room - 8);
    expect(c.scale, `選項「${c.label}」太長，字被縮小了`).toBe(1); // 按鈕的字太長時會等比縮小（widgets.js 的 fit）
    expect(c.left).toBeGreaterThanOrEqual(0);
    expect(c.right).toBeLessThanOrEqual(360);
    expect(c.top, `選項「${c.label}」在畫面裡`).toBeGreaterThanOrEqual(0);
    expect(c.h, `選項「${c.label}」手指點得到`).toBeGreaterThanOrEqual(44);
  }
}

/**
 * 播完目前這段對話，每一句都檢查排版；picks 是依序要選的選項文字。回傳看過的句子。
 * stopAt：停在這個選項節點（文字）前，不往下選。onLine(句子)：每一句檢查完排版時叫。
 */
async function readThrough(page, g, touch, picks, { stopAt = null, onLine = null } = {}) {
  const seen = [];
  const queue = [...picks];
  for (let guard = 0; guard < 150; guard++) {
    const d = await g.dlg();
    if (d === null) { expect(queue, '選項都用到了').toEqual([]); return seen; }
    await expectReadable(page, d);
    seen.push(d.text);
    await onLine?.(d.text);
    if (stopAt && d.choices && d.text === stopAt && !queue.length) return seen;
    const seq = await page.evaluate(() => window.__SL.dialogueSeq().seq);
    if (d.choices) {
      const want = queue.shift();
      const i = d.choices.indexOf(want);
      expect(i, `選項「${want}」在 ${JSON.stringify(d.choices)}`).toBeGreaterThanOrEqual(0);
      if (touch) await g.tapChoice(i);
      else { for (let j = 0; j < i; j++) await g.key('ArrowDown'); await g.key('Enter'); }
    } else if (touch) await g.tap(180, 560); else await g.key('Space');
    await page.waitForFunction((p) => window.__SL.dialogueSeq().seq !== p, seq, { timeout: 3_000 });
  }
  throw new Error('對話跑不完');
}

/** 喝下之後：存檔狀態、HUD、能力鍵、選單的隊伍頁都是這條起點，而且排得下。 */
async function expectStarted(page, g, start) {
  const s = await g.st();
  expect(s.lineage).toMatchObject({ id: start.id, rank: 9, learned: [{ id: start.id, from: 9, to: 9 }] });
  expect(s.flags.drank_potion).toBe(true);
  expect(s.echo.charges, '殘響熄滅，改用調查鍵').toBe(0);
  const h = await hud(page);
  expect(h.echo).toBe(`${start.key} ∞`);
  expect(h.abilityButton).toBe(start.key);
  expect(h.rank).toBe(start.name);
  const l = await hudLayout(page);
  expect(l.map.right, '地圖名稱不壓到調查鍵').toBeLessThanOrEqual(l.echo.left);
  expect(l.echo.right).toBeLessThanOrEqual(360);
  expect(l.info.right, '階位與共鳴不壓到崩解').toBeLessThanOrEqual(l.collapse.left);
  expect(l.info.scale, '第二列沒有縮到看不清楚').toBeGreaterThanOrEqual(0.8);
  expect(l.key.width, '能力鍵的字在按鈕裡').toBeLessThanOrEqual(l.key.room - 8);
}

/** 斷行：沒有一行以收尾的標點開頭，「階」和數字不會拆成兩行。 */
async function expectCleanBreaks(page) {
  const { lines } = await layout(page);
  expect(lines.length).toBeGreaterThan(1);
  for (const [i, l] of lines.entries()) {
    expect(l.trim(), '行首不是收尾的標點').not.toMatch(/^[」』】）〉》，。、；：！？…]/);
    if (i > 0) expect(`${lines[i - 1].trim()}\n${l.trim()}`, '「階」和數字在同一行').not.toMatch(/階\n\d/);
  }
}

async function drink(page, g, touch, start, { shots = null } = {}) {
  await g.useOn('obj_cabinet');
  const tells = (t) => t.includes(`「${start.name}」`) && t.includes(`【${start.key}】`);
  const seen = await readThrough(page, g, touch, start.picks.map((p) => p.text), { onLine: async (t) => { if (!tells(t)) return; if (shots) await shot(page, `${shots}-dialogue`); await expectCleanBreaks(page); } });
  await g.sleep(150);
  expect(seen.some(tells), '喝下後的說明寫出階位名稱與調查鍵名稱').toBe(true);
  if (shots) await shot(page, `${shots}-map`);
  await expectStarted(page, g, start);
  return seen;
}

/** 先用自己的技能（能用就用；給同伴的用在自己身上），之後照一般打法。 */
const ownSkillPolicy = (skillId) => {
  let used = false;
  return (b) => {
    const enemy = b.units.filter((u) => u.side === 'enemy' && u.alive)[0].uid;
    const own = b.commands.skills.find((s) => s.id === skillId);
    if (!used && own?.usable) { used = true; return { skill: skillId, target: own.target === 'enemy' ? enemy : b.actor.uid }; }
    return { skill: 'attack', target: enemy };
  };
};

test.describe('起始譜系：藥櫃', () => {
  test('藥櫃列出八條起點，除了讀痕者都是分排 → 握瓶 → 喝下', () => {
    expect(NEW_STARTS).toHaveLength(7);
    for (const s of NEW_STARTS) expect(s.picks, s.id).toHaveLength(3);
  });

  for (const start of NEW_STARTS) {
    test(`選「${start.name}」：分排 → 握瓶 → 喝下；階位名稱、調查鍵與「∞」正確，字沒有被切掉`, async ({ page }, testInfo) => {
      const touch = isTouch(testInfo);
      await seedSaves(page, { 1: beforeCabinet() });
      const g = game(page, { touch });
      await page.goto(TEST_URL);
      await loadSlot(page, g, 1);
      expect((await hud(page)).abilityButton).toBe('殘響');
      await drink(page, g, touch, start, { shots: `start-${start.id}-${testInfo.project.name}` });
      await g.noHScroll();
      // 選單 → 隊伍 → 晉升進度：目前階位
      await g.act('menu');
      await g.waitScene('Menu');
      await g.pickMenu('隊伍');
      await g.pickMenu('晉升進度');
      expect((await menu(page)).note).toContain(`目前：${start.name}（階 9）`);
      // 再看一次藥櫃：已經喝過，不能再選
      for (let i = 0; i < 3; i++) await g.key('Escape');
      await g.waitScene('Map');
      await g.useOn('obj_cabinet');
      const again = await g.finishDialogue();
      expect(again.some((t) => t.startsWith('?'))).toBe(false);
      expect((await g.st()).lineage.id).toBe(start.id);
    });
  }

  test('放回去換一瓶、返回上一層、再想想、對話中按 Esc：都不會喝下；之後還是能選', async ({ page }, testInfo) => {
    const touch = isTouch(testInfo);
    await seedSaves(page, { 1: beforeCabinet() });
    const g = game(page, { touch });
    await page.goto(TEST_URL);
    await loadSlot(page, g, 1);
    const before = await g.st();
    const [a, b] = [NEW_STARTS[0], NEW_STARTS.find((s) => s.picks[0].text !== NEW_STARTS[0].picks[0].text)];
    const shelf = CABINET.nodes.find((n) => n.id === 'shelf');
    const later = shelf.choices.at(-1).text;
    const optionOf = (nodeId, not) => CABINET.nodes.find((n) => n.id === nodeId).choices.map((c) => c.text).find((t) => t !== not);
    // 握起 a → 放回去 → 進 b 那一排 → 返回 → 停在分排
    const putBack = optionOf(a.picks[2].node, a.picks[2].text);
    const back = CABINET.nodes.find((n) => n.id === b.picks[1].node).choices.at(-1).text;
    await g.useOn('obj_cabinet');
    const seen = await readThrough(page, g, touch, [a.picks[0].text, a.picks[1].text, putBack, b.picks[0].text, back], { stopAt: shelf.text });
    expect(seen.filter((t) => t === shelf.text), '放回去、返回都回到分排').toHaveLength(3);
    // Esc 不會跳過選擇，也不會喝下
    await g.key('Escape');
    await g.sleep(150);
    expect((await g.dlg())?.text).toBe(shelf.text);
    expect(await g.scene()).toBe('Map');
    await readThrough(page, g, touch, [later]);
    let s = await g.st();
    expect(s.lineage).toBeNull();
    expect(s.flags.drank_potion).toBeFalsy();
    expect(s.echo.charges).toBe(before.echo.charges);
    expect(s.collapse).toBe(before.collapse);
    // 換一瓶：先握 a、放回去，再喝 b
    await g.sleep(150);
    await g.act('investigate');
    await g.waitDialogue();
    await readThrough(page, g, touch, [a.picks[0].text, a.picks[1].text, putBack, ...b.picks.map((p) => p.text)]);
    await g.sleep(150);
    await expectStarted(page, g, b);
    s = await g.st();
    expect(s.lineage.id).toBe(b.id);
  });
});

test.describe('起始譜系：教學戰、存檔', () => {
  // 一條的技能用在敵人身上、一條用在自己人身上
  const pick = (target) => NEW_STARTS.filter((s) => s.skill.target === target).at(-1);
  for (const start of [pick('enemy'), pick('ally')]) {
    test(`「${start.name}」打完自己的教學戰：對練遭遇、技能「${start.skill.name}」、結束的對話`, async ({ page }, testInfo) => {
      test.setTimeout(300_000);
      const touch = isTouch(testInfo);
      await seedSaves(page, { 1: beforeCabinet() });
      const g = game(page, { touch });
      await page.goto(`${TEST_URL}&seed=7`);
      await loadSlot(page, g, 1);
      await drink(page, g, touch, start);
      await g.takeExit('training');
      await g.waitDialogue();
      await g.finishDialogue();
      await g.useOn('obj_marlo_train');
      await g.finishDialogue();
      await g.waitScene('Battle');
      const auto = await page.evaluate(() => JSON.parse(localStorage.getItem('steel-labyrinth:save:auto')));
      expect(auto.auto_battle).toBe(`enc_sparring_${start.id}`);
      expect(auto.lineage.id).toBe(start.id);
      const r = await g.fightBattle(ownSkillPolicy(start.skill.id));
      expect(r.first.commands.skills.find((s) => s.id === start.skill.id)?.name).toBe(start.skill.name);
      const hero = r.first.units.find((u) => u.id === 'hero').uid;
      expect(r.last.log.some((e) => e.type === 'action' && e.uid === hero && e.skill === start.skill.id), `用過「${start.skill.name}」`).toBe(true);
      expect(['victory', 'defeat']).toContain(r.last.result.outcome); // 輸贏都接劇情
      expect(r.scene).toBe('Map');
      await g.waitDialogue();
      expect((await g.st()).flags.sparred).toBe(true);
      const after = await g.finishDialogue();
      const mine = dialogue('dlg_spar_after').nodes.find((n) => n.branches?.some((x) => x.if?.lineage === start.id)).branches.find((x) => x.if?.lineage === start.id).next;
      const line = dialogue('dlg_spar_after').nodes.find((n) => n.id === mine);
      expect(after.some((t) => t.endsWith(line.text.replaceAll('{name}', '亞歷山大・雷恩'))), '對練後說的是這條起點的話').toBe(true);
      await g.waitDialogue();
      await g.finishDialogue();
      await g.waitScene('ChapterEnd');
      const s = await g.st();
      expect(s.lineage).toMatchObject({ id: start.id, rank: 9 });
      expect(s.party.map((m) => m.id)).toEqual(['hero', 'ada']);
    });
  }

  test('線上驗證用：藥櫃選一條新起點 → 存檔 → 重新整理 → 讀檔，譜系與調查鍵都還在', async ({ page }, testInfo) => {
    const touch = isTouch(testInfo);
    const start = NEW_STARTS.at(-1);
    await seedSaves(page, { 1: beforeCabinet() });
    const g = game(page, { touch });
    await page.goto(TEST_URL);
    await loadSlot(page, g, 1);
    await drink(page, g, touch, start);
    const before = await g.st();
    await g.act('menu');
    await g.waitScene('Menu');
    await g.pickMenu('存檔');
    await page.waitForFunction(() => window.__SL.menu()?.page === 'save');
    await g.pickMenu('存檔 2');
    await page.waitForFunction(() => localStorage.getItem('steel-labyrinth:save:2') !== null, null, { timeout: 5_000 });
    await page.reload();
    await loadSlot(page, g, 2);
    await expectStarted(page, g, start);
    const s = await g.st();
    for (const k of ['lineage', 'flags', 'items', 'echo', 'collapse', 'resonance', 'location']) expect(s[k], k).toEqual(before[k]);
    // 讀檔後調查鍵真的能用：對空地按不扣東西、不出錯
    await g.act('echo');
    await g.sleep(250);
    if (await g.dlg()) await g.finishDialogue();
    expect((await g.st()).echo.charges).toBe(0);
  });

  test('雲端（模擬 API）：新起點的存檔上傳後，另一台裝置用轉移碼接續，譜系還在', async ({ page, browser }, testInfo) => {
    const touch = isTouch(testInfo);
    const start = NEW_STARTS[0];
    const save = {
      ...beforeCabinet(), schema_version: 5, lineage: { id: start.id, rank: 9, learned: [{ id: start.id, from: 9, to: 9 }] }, echo: { charges: 0 }, collapse: 5,
      party: [{ id: 'hero', hp: null, sp: null }], ammo: 0, pending: null, dream_return: null, promotions: [], ending: null, allies: {}, playtime_base: 0,
    };
    save.flags = { ...save.flags, drank_potion: true };
    const mock = createMockCloud();
    await mock.attach(page);
    await seedSaves(page, { 1: save });
    const outside = [];
    const watch = (p) => p.on('request', (r) => { if (/workers\.dev|\/api\//.test(r.url()) && !r.url().startsWith(MOCK_API)) outside.push(r.url()); });
    watch(page);
    const g = game(page, { touch });
    const cloudPage = (p, name) => p.waitForFunction((x) => window.__SL.menu()?.cloud?.page === x, name, { timeout: 10_000 });
    const pickId = async (p, gg, id) => {
      await p.waitForFunction((x) => (window.__SL.menu()?.items ?? []).some((it) => it.id === x && it.enabled), id, { timeout: 8_000 });
      const it = (await menu(p)).items.find((x) => x.id === id);
      await gg.pointAt(it.x, it.y);
    };
    await page.goto(CLOUD_URL);
    await loadSlot(page, g, 1);
    await expectStarted(page, g, start);
    await g.act('menu');
    await g.waitScene('Menu');
    await g.pickMenu('雲端存檔');
    await cloudPage(page, 'intro');
    await pickId(page, g, 'enable');
    await cloudPage(page, 'cloud');
    await pickId(page, g, 'up1');
    await page.waitForFunction(() => window.__SL.menu()?.cloud?.status === '已上傳存檔 1', null, { timeout: 10_000 });
    expect(JSON.parse(mock.players[0].saves[1].data).lineage).toEqual(save.lineage);

    const u = testInfo.project.use;
    const ctx = await browser.newContext({ viewport: u.viewport, hasTouch: u.hasTouch, isMobile: u.isMobile, deviceScaleFactor: u.deviceScaleFactor, baseURL: u.baseURL });
    try {
      await installFakeTurnstile(ctx);
      const other = await ctx.newPage();
      const errors = [];
      other.on('console', (m) => { if (m.type() === 'error' && !/GL Driver Message/.test(m.text())) errors.push(m.text()); });
      other.on('pageerror', (e) => errors.push(e.message));
      watch(other);
      await mock.attach(other);
      const gB = game(other, { touch });
      await other.goto(CLOUD_URL);
      await gB.waitScene('Title', 15_000);
      await other.waitForFunction(() => (window.__SL.title()?.items ?? []).some((it) => it.label === '用轉移碼接續' && it.enabled), null, { timeout: 8_000 });
      await gB.sleep(200);
      const it = (await other.evaluate(() => window.__SL.title())).items.find((x) => x.label === '用轉移碼接續');
      await gB.pointAt(it.x, it.y);
      await cloudPage(other, 'transfer-input');
      await other.locator('.sl-code-input').fill(mock.players[0].code); // 模擬 API 產生的假碼
      await pickId(other, gB, 'transfer-go');
      await cloudPage(other, 'transfer-slots');
      await pickId(other, gB, 'cloud1');
      await cloudPage(other, 'transfer-target');
      await pickId(other, gB, 'to1');
      await cloudPage(other, 'transfer-done');
      await pickId(other, gB, 'play');
      await gB.waitScene('Map');
      await gB.sleep(150);
      const s = await gB.st();
      expect(s.lineage).toEqual(save.lineage);
      const h = await hud(other);
      expect(h.echo).toBe(`${start.key} ∞`);
      expect(h.rank).toBe(start.name);
      expect(errors).toEqual([]);
    } finally { await ctx.close(); }
    expect(outside, '沒有碰正式的雲端').toEqual([]);
  });
});
