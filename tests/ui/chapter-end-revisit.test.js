// 結局畫面（ChapterEndScene）的重訪：結局畫面 → 夢客清單 → 交談畫面 → 回到結局畫面。
// 場景直接載入，Phaser、session、雲端、介面元件換成記錄呼叫的替身（不開瀏覽器）。假章節、假夢客。
// 斷言：來回一次不再回報通關（cloud.reportClear）、不寫存檔（本機與雲端）、session.state 不變（同一個物件）、遊戲時間不變。
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  const calls = [];
  /** 記錄任何方法呼叫的替身（cloud、本機存檔）。 */
  const recorder = (name, overrides = {}) => new Proxy(overrides, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k === 'symbol' || k === 'then') return undefined;
      return (...args) => { calls.push(`${name}.${String(k)}`); return undefined; };
    },
  });
  const lists = [];
  class FakeButtonList {
    constructor(scene, { x, y, w, h: bh = 48, gap = 10, items }) {
      this.items = items;
      this.buttons = items.map((it, i) => ({ label: { text: it.label }, enabled: it.enabled !== false, x, y: y + i * (bh + gap), w, h: bh }));
      this.index = items.length ? 0 : -1;
      this.destroyed = false;
      this.y0 = y;
      lists.push(this);
    }
    focus(i) { this.index = i; }
    handleKey(code) {
      if (code === 'ArrowDown') { this.index = (this.index + 1) % this.items.length; return true; }
      if (code === 'ArrowUp') { this.index = (this.index - 1 + this.items.length) % this.items.length; return true; }
      if (code === 'Enter' || code === 'Space') { this.items[this.index]?.onSelect?.(this.index); return true; }
      return false;
    }
    destroy() { this.destroyed = true; }
  }
  const fakeObj = (props = {}) => {
    const o = new Proxy({ x: 0, y: 0, width: 100, height: 20, text: '', visible: true, ...props }, {
      get(t, k) {
        if (k in t) return t[k];
        if (typeof k === 'symbol' || k === 'then') return undefined;
        return (...args) => {
          if (k === 'setText') t.text = args[0];
          if (k === 'setVisible') t.visible = args[0];
          if (k === 'destroy') t.destroyed = true;
          return o;
        };
      },
    });
    return o;
  };
  const texts = [];
  // 高度：每行 20（致謝的行數會影響按鈕的位置）
  const addText = (scene, x, y, str) => { const o = fakeObj({ x, y, text: str, height: 20 * Math.max(1, String(str ?? '').split('\n').length) }); texts.push(o); return o; };
  return { calls, recorder, lists, FakeButtonList, fakeObj, texts, addText, session: {}, cloud: {}, cloudOn: { v: true } };
});

vi.mock('../../web/src/session.js', () => ({
  session: h.session,
  claimKey: (ev) => { if (!ev || ev.__slClaimed) return false; ev.__slClaimed = true; return true; },
}));
vi.mock('../../web/src/cloud-client.js', () => ({ cloud: h.cloud }));
vi.mock('../../web/src/audio/index.js', () => ({ audio: { sfx: () => {} } }));
vi.mock('../../web/src/ui/widgets.js', () => ({
  addText: h.addText,
  addPixelText: h.addText,
  fitPixel: () => {},
  ButtonList: h.FakeButtonList,
  panel: () => h.fakeObj(),
}));

const deepFreeze = (o) => { Object.values(o).forEach((v) => v && typeof v === 'object' && deepFreeze(v)); return Object.freeze(o); };
const SCRIPTED = (tag) => ({
  greeting: [`${tag}：你好。`], fallback: [`${tag}：嗯。`], quota: [`${tag}：明天見。`], filtered: [`${tag}：算了。`], not_open: [`${tag}：還不行。`],
});

function makeData({ revisit = true, cont = false, credits = 2, guests = 2, subtitle = '副標' } = {}) {
  const gIds = ['g_one', 'g_two', 'g_c', 'g_d', 'g_e', 'g_f'].slice(0, guests);
  return deepFreeze({
    manifest: { chapters: ['ch_a', 'ch_b', ...(cont ? ['ch_c'] : [])], start: { map: 'room', spawn: 'default' } },
    maps: [{ id: 'room', name: '房間', tiles: ['....'], legend: { '.': 'floor' }, spawns: [{ id: 'default', x: 0, y: 0 }] }],
    tiles: [{ id: 'floor', solid: false }],
    story: [
      { id: 'ch_a', title: '甲', guests: [
        { id: 'g_one', name: '一號', scripted: SCRIPTED('一') },
        { id: 'g_two', name: '二號', scripted: SCRIPTED('二') },
        ...['g_c', 'g_d', 'g_e', 'g_f'].map((id) => ({ id, name: id, scripted: SCRIPTED(id) })),
      ], dialogues: [] },
      {
        id: 'ch_b', title: '乙',
        end_screen: { title: '乙　完', ...(subtitle === null ? {} : { subtitle }), credits: ['致謝', ...Array.from({ length: credits - 1 }, (_, i) => `某人${i}`)], ...(cont ? { continue: { map: 'room', spawn: 'default' } } : {}) },
        guests: [{ id: 'g_one', name: '一號（後）', scripted: SCRIPTED('一後') }],
        endings: [{ id: 'e_good', title: '好', if: { flag: 'saw_y' }, dialogue: 'd1' }, { id: 'e_plain', title: '平', dialogue: 'd2' }],
        ...(revisit ? { revisit: { chapter: 'ch_a', guests: gIds, omit_flags: ['pick_x'], label: '重訪' } } : {}),
        dialogues: [],
      },
      ...(cont ? [{ id: 'ch_c', title: '丙', dialogues: [] }] : []),
    ],
  });
}

const STATE = () => deepFreeze({
  version: 5, chapter: 'ch_b', chapter_done: ['ch_a', 'ch_b'], ending: 'e_good', playtime_s: 1234,
  flags: { pick_x: true, saw_y: true, 'enter:room': true }, items: {}, location: { map: 'room', x: 0, y: 0, dir: 'down' },
});

let ChapterEndScene;
let NOT_OPEN_NOTE;
beforeAll(async () => {
  globalThis.Phaser = { Scene: class { constructor(key) { this.sceneKey = key; } } };
  ({ ChapterEndScene } = await import('../../web/src/scenes/ChapterEndScene.js'));
  ({ NOT_OPEN_NOTE } = await import('../../web/src/core/dream.js'));
});

function setup({ data = makeData(), state = STATE(), cloudOn = true } = {}) {
  h.calls.length = 0;
  h.lists.length = 0;
  h.texts.length = 0;
  for (const k of Object.keys(h.session)) delete h.session[k];
  const storage = h.recorder('storage');
  Object.assign(h.session, {
    data, state, scene: 'Map', elapsed: 0.4, storage,
    setState: vi.fn(), foldPlaytime: vi.fn(), saveBattleAuto: vi.fn(), loadSlot: vi.fn(),
    snapshot() { return { ...this.state, playtime_s: this.state.playtime_s + Math.floor(this.elapsed) }; },
  });
  for (const k of Object.keys(h.cloud)) delete h.cloud[k];
  const reportClear = vi.fn(async () => ({ ok: true }));
  const cloudFns = { enabled: () => cloudOn, configured: () => cloudOn, reportClear };
  Object.setPrototypeOf(h.cloud, h.recorder('cloud', cloudFns));

  const sc = new ChapterEndScene();
  const keyHandlers = [];
  const ops = [];
  sc.scene = {
    pause: vi.fn((k) => ops.push(['pause', k])),
    resume: vi.fn((k) => ops.push(['resume', k])),
    launch: vi.fn((k, d) => ops.push(['launch', k, d])),
    stop: vi.fn((k) => ops.push(['stop', k])),
    start: vi.fn((k) => ops.push(['start', k])),
  };
  sc.add = new Proxy({}, { get: () => () => h.fakeObj() });
  sc.cameras = { main: { setBackgroundColor() {} } };
  sc.tweens = { chain: ({ tweens }) => tweens.at(-1).onComplete?.() };
  sc.input = { keyboard: { on: (ev, fn) => { if (ev === 'keydown') keyHandlers.push(fn); } } };
  sc.events = { on() {}, once() {}, off() {} };
  sc.init({ chapter: 'ch_b' });
  sc.create();
  const key = (code) => { for (const fn of keyHandlers) fn({ code, repeat: false }); };
  return { sc, ops, key, reportClear, storage };
}
const H = 640;
/** 按鈕彼此不重疊、全部在畫面內、高度至少 44。 */
const expectStacked = (items) => {
  for (const it of items) expect(it.h).toBeGreaterThanOrEqual(44);
  for (let i = 1; i < items.length; i++) expect(items[i].y).toBeGreaterThanOrEqual(items[i - 1].y + items[i - 1].h);
  expect(items.at(-1).y + items.at(-1).h).toBeLessThanOrEqual(H);
};
const labels = (sc) => sc.debugInfo().items.map((i) => i.label);
const focused = (sc) => sc.debugInfo().items.findIndex((i) => i.focused);

describe('沒有副標（end_screen 不寫 subtitle；makeData 的 subtitle: null）', () => {
  const shown = () => h.texts.map((t) => t.text);
  /** 副標那一段文字：結局畫面在 y 250、一般章節結束畫面在 y 290（ChapterEndScene 的排版）。 */
  const subAt = (y) => { const hits = h.texts.filter((t) => t.y === y); expect(hits).toHaveLength(1); return hits[0].text; };
  it('結局畫面：副標是空字串、沒有 undefined，按鈕照常', () => {
    const { sc } = setup({ data: makeData({ subtitle: null }) });
    expect(sc.debugInfo().subtitle).toBe('');
    expect(shown().every((t) => typeof t === 'string' && !t.includes('undefined'))).toBe(true);
    expect(subAt(250)).toBe('');
    expect(labels(sc)).toEqual(['重訪', '存檔', '回標題']);
  });
  it('一般的章節結束畫面（沒有結局）：副標是空字串、沒有 undefined', () => {
    const { sc } = setup({ data: makeData({ subtitle: null, revisit: false }), state: deepFreeze({ ...STATE(), ending: null, chapter_done: ['ch_a'] }) });
    expect(sc.debugInfo().ending).toBeNull();
    expect(sc.debugInfo().subtitle).toBe('');
    expect(shown().every((t) => typeof t === 'string' && !t.includes('undefined'))).toBe(true);
    expect(subAt(290)).toBe('');
  });
  it('對照：有副標時照樣顯示在同一個位置（結局畫面、一般畫面）', () => {
    setup();
    expect(subAt(250)).toBe('副標');
    setup({ data: makeData({ revisit: false }), state: deepFreeze({ ...STATE(), ending: null, chapter_done: ['ch_a'] }) });
    expect(subAt(290)).toBe('副標');
  });
});

describe('「感謝遊玩」', () => {
  const thanks = () => h.texts.filter((t) => t.text === '感謝遊玩').length;
  const plain = deepFreeze({ ...STATE(), ending: null, chapter_done: ['ch_a'] });
  it('後面還有下一章（有「繼續」）時不顯示；沒有下一章時顯示', () => {
    const { sc } = setup({ data: makeData({ revisit: false, cont: true }), state: plain });
    expect(labels(sc)).toEqual(['繼續', '存檔', '回標題']);
    expect(thanks()).toBe(0);
    setup({ data: makeData({ revisit: false }), state: plain });
    expect(thanks()).toBe(1);
  });
});

describe('結局畫面：重訪的按鈕', () => {
  it('有 revisit 而且符合條件：按鈕列多一個 revisit.label（在「存檔」前）', () => {
    const { sc, reportClear } = setup();
    expect(reportClear).toHaveBeenCalledTimes(1); // 進結局畫面本來就回報一次
    expect(labels(sc)).toEqual(['重訪', '存檔', '回標題']);
    expect(sc.debugInfo().revisit).toMatchObject({ label: '重訪', view: 'buttons', guests: [{ id: 'g_one', name: '一號' }, { id: 'g_two', name: '二號' }] });
  });
  it('有「繼續」時排在「繼續」之後；四個按鈕時整列往上移，最後一個和三個按鈕時一樣不超出畫面', () => {
    const { sc } = setup({ data: makeData({ cont: true }) });
    expect(labels(sc)).toEqual(['繼續', '重訪', '存檔', '回標題']);
    const last = sc.debugInfo().items.at(-1);
    const three = setup().sc.debugInfo().items.at(-1);
    expect(last.y + last.h).toBeLessThanOrEqual(640);
    expect(last.y).toBeLessThanOrEqual(three.y);
  });
  it('沒有 revisit、結局不屬於這一章、chapter_done 沒有這一章 → 沒有這個按鈕', () => {
    expect(labels(setup({ data: makeData({ revisit: false }) }).sc)).toEqual(['存檔', '回標題']);
    const s = { ...STATE(), chapter_done: ['ch_a'] };
    const r = setup({ state: deepFreeze(s) });
    expect(labels(r.sc)).toEqual(['存檔', '回標題']);
    expect(r.sc.debugInfo().revisit).toBeNull();
  });
});

describe('結局畫面的按鈕排版', () => {
  it.each([[2, false], [2, true], [6, false], [6, true], [12, true]])('沒有重訪按鈕時和原本完全一樣（致謝 %i 行、繼續 %s）', (credits, cont) => {
    const { sc } = setup({ data: makeData({ revisit: false, credits, cont }) });
    const { items, creditsBottom } = sc.debugInfo();
    const n = items.length;
    const y = Math.min(Math.max(creditsBottom + 40, 500), H - 110 - (n - 2) * 60);
    expect(items.map((it) => [it.y, it.h])).toEqual(items.map((_, i) => [y - 25 + i * 60, 50]));
  });
  it.each([[2, false], [2, true], [4, false], [4, true], [6, false]])('有重訪按鈕時第一顆的上緣在致謝底部之下，最後一顆不超出畫面（致謝 %i 行、繼續 %s）', (credits, cont) => {
    const { sc } = setup({ data: makeData({ credits, cont }) });
    const { items, creditsBottom } = sc.debugInfo();
    expect(items).toHaveLength(cont ? 4 : 3);
    expect(items[0].y).toBeGreaterThanOrEqual(creditsBottom + 12);
    expectStacked(items);
  });
  it('有重訪按鈕、致謝短：和沒有重訪時一樣用高 50、間距 10', () => {
    const { items } = setup({ data: makeData({ credits: 2 }) }).sc.debugInfo();
    expect(items.map((it) => it.h)).toEqual([50, 50, 50]);
    expect(items[1].y - items[0].y).toBe(60);
  });
  it('致謝長到放不下時：縮小間距與高度（最低 44），仍不超出畫面', () => {
    const { items } = setup({ data: makeData({ credits: 12, cont: true }) }).sc.debugInfo();
    expectStacked(items);
  });
  it('夢客清單：6 位＋「返回」完整放進畫面、不蓋到標題', () => {
    const { sc, key } = setup({ data: makeData({ guests: 6 }) });
    key('Enter');
    const { items } = sc.debugInfo();
    expect(items).toHaveLength(7);
    expect(items[0].y).toBeGreaterThanOrEqual(140);
    expectStacked(items);
  });
});

describe('結局畫面 → 重訪 → 回到結局畫面', () => {
  it('來回一次：不回報通關、不存檔、不改 state、不改遊戲時間、不重新開始結局畫面', () => {
    const { sc, ops, key, reportClear } = setup();
    const stateRef = h.session.state;
    const before = structuredClone(stateRef);
    const elapsed = h.session.elapsed;
    h.calls.length = 0;
    reportClear.mockClear();

    // 結局畫面的按鈕 → 夢客清單（鍵盤）
    expect(focused(sc)).toBe(0);
    key('Enter');
    expect(labels(sc)).toEqual(['一號', '二號', '返回']);
    expect(sc.debugInfo().revisit.view).toBe('guests');
    // 選第二位 → 暫停結局畫面、開交談畫面（重訪情境）
    key('ArrowDown');
    key('Enter');
    expect(ops.map((o) => o.slice(0, 2))).toEqual([['pause', undefined], ['launch', 'DreamChat']]);
    const launched = ops[1][2];
    expect(launched.guest).toBe('g_two');
    expect(launched.context).toEqual({ mode: 'revisit', chapter: 'ch_a', flags: ['saw_y'] });
    expect(sc.debugInfo().revisit.view).toBe('chat');
    expect(sc.debugInfo().revisit.chatting).toBe('g_two');
    // 交談畫面離開 → 停掉交談、恢復結局畫面，回到夢客清單、焦點在剛才那位
    h.session.scene = 'DreamChat';
    launched.onClose();
    expect(ops.slice(2).map((o) => o.slice(0, 2))).toEqual([['stop', 'DreamChat'], ['resume', undefined]]);
    expect(h.session.scene).toBe('ChapterEnd');
    expect(labels(sc)).toEqual(['一號', '二號', '返回']);
    expect(focused(sc)).toBe(1);
    expect(sc.debugInfo().revisit.view).toBe('guests');
    // Escape 回到原本的按鈕列，焦點在重訪的按鈕
    key('Escape');
    expect(labels(sc)).toEqual(['重訪', '存檔', '回標題']);
    expect(focused(sc)).toBe(0);
    expect(sc.debugInfo().revisit.view).toBe('buttons');

    expect(reportClear).not.toHaveBeenCalled();
    expect(h.calls).toEqual([]); // 雲端與本機存檔的任何函式都沒被呼叫
    expect(h.session.setState).not.toHaveBeenCalled();
    expect(h.session.foldPlaytime).not.toHaveBeenCalled();
    expect(h.session.saveBattleAuto).not.toHaveBeenCalled();
    expect(h.session.state).toBe(stateRef);
    expect(h.session.state).toEqual(before);
    expect(h.session.elapsed).toBe(elapsed);
    expect(sc.scene.start).not.toHaveBeenCalled();
    // 舊的按鈕清單都清掉了（只剩目前這一份）
    expect(h.lists.filter((l) => !l.destroyed)).toHaveLength(1);
  });

  it('夢客清單用觸控（直接點）也一樣；「返回」回到按鈕列', () => {
    const { sc, ops } = setup();
    h.lists.at(-1).items[0].onSelect(0);
    h.lists.at(-1).items[0].onSelect(0);
    expect(ops[1][2].guest).toBe('g_one');
    ops[1][2].onClose();
    expect(focused(sc)).toBe(0);
    const list = h.lists.at(-1);
    list.items[list.items.length - 1].onSelect(list.items.length - 1);
    expect(labels(sc)).toEqual(['重訪', '存檔', '回標題']);
  });

  it('交談畫面開著時結局畫面的按鍵不作用；onClose 只作用一次', () => {
    const { sc, ops, key } = setup();
    key('Enter');
    key('Enter');
    const { onClose } = ops[1][2];
    key('Escape');
    expect(sc.debugInfo().revisit.view).toBe('chat');
    onClose();
    onClose();
    expect(ops.filter((o) => o[0] === 'resume')).toHaveLength(1);
  });

  it('雲端沒有啟用：在結局畫面顯示夢客的 not_open 台詞與說明，不開交談畫面；關閉後回到清單', () => {
    const { sc, ops, key, reportClear } = setup({ cloudOn: false });
    expect(reportClear).not.toHaveBeenCalled();
    key('Enter');
    key('ArrowDown');
    key('Enter');
    expect(ops).toEqual([]);
    const info = sc.debugInfo().revisit;
    expect(info.view).toBe('message');
    expect(info.message).toEqual({ guest: 'g_two', name: '二號', line: '二：還不行。', note: NOT_OPEN_NOTE });
    expect(labels(sc)).toEqual(['返回']);
    key('Escape');
    expect(sc.debugInfo().revisit.view).toBe('guests');
    expect(focused(sc)).toBe(1);
    // 用按鈕關閉也可以
    key('Enter');
    expect(sc.debugInfo().revisit.view).toBe('message');
    key('Enter');
    expect(sc.debugInfo().revisit.view).toBe('guests');
    expect(h.calls).toEqual([]);
    expect(h.session.setState).not.toHaveBeenCalled();
  });

  it('狀態不對時關閉清單、關閉說明不作用', () => {
    const { sc, key } = setup({ cloudOn: false });
    const n = h.lists.length;
    sc.closeRevisit(); // 還在按鈕列
    sc.closeRevisitMessage();
    expect(h.lists).toHaveLength(n);
    expect(sc.debugInfo().revisit.view).toBe('buttons');
    key('Enter'); // 夢客清單
    const m = h.lists.length;
    sc.closeRevisitMessage(); // 沒有說明框
    expect(h.lists).toHaveLength(m);
    expect(sc.debugInfo().revisit.view).toBe('guests');
    key('Enter'); // 說明框
    sc.closeRevisit(); // 說明框開著時不可以直接關掉清單
    expect(sc.debugInfo().revisit.view).toBe('message');
  });

  it('沒有重訪時 Escape 不做任何事', () => {
    const { sc, key } = setup({ data: makeData({ revisit: false }) });
    key('Escape');
    expect(labels(sc)).toEqual(['存檔', '回標題']);
  });
});
