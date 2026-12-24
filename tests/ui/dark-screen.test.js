// 對話節點的 screen: "dark"（DATA-FORMAT「對話」）：對話框後面蓋成黑幕，下一個沒有這個欄位的節點淡出；
// 對話結束、中止、開不起來都要把黑幕收掉；沒有這個欄位的對話、沒有黑幕的場景（戰鬥）不受影響。
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ session: {} }));
vi.mock('../../web/src/session.js', () => ({ session: h.session, claimKey: () => true }));
vi.mock('../../web/src/audio/index.js', () => ({ audio: { sfx: () => {} } }));
vi.mock('../../web/src/ui/bell.js', () => ({ playBell: () => {} }));
vi.mock('../../web/src/ui/promotion-fx.js', () => ({ PromotionFx: class {} }));
vi.mock('../../web/src/ui/widgets.js', () => {
  const text = () => new Proxy({ text: '', width: 10, style: { wordWrapWidth: 312, syncFont() {} }, context: { measureText: (s) => ({ width: s.length * 17 }) } }, {
    get: (t, k, self) => (k in t ? t[k] : k === 'then' ? undefined : (v) => { if (k === 'setText') t.text = v; return self; }),
  });
  return { ButtonList: class { constructor(s, o) { this.items = o.items; this.buttons = o.items.map(() => ({ setDepth() {} })); } destroy() {} }, Button: class {}, fitText: (t, s) => s, fitPixel: () => {}, addPixelText: text, addText: text };
});

const chain = () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'input' ? {} : () => chain()), set: (t, k, v) => { t[k] = v; return true; } });
let DialogueBox; let screenOf; let UIScene;
beforeAll(async () => {
  globalThis.Phaser = { Scene: class {} };
  ({ DialogueBox, screenOf } = await import('../../web/src/ui/DialogueBox.js'));
  ({ UIScene } = await import('../../web/src/scenes/UIScene.js'));
});

const DLG = { id: 'd', start: 'a', nodes: [
  { id: 'a', text: '一', screen: 'dark', next: 'b' },
  { id: 'b', text: '二', screen: 'dark', choices: [{ text: '甲', next: 'c' }, { text: '乙', next: 'missing' }] },
  { id: 'c', text: '三', next: 'e' },
  { id: 'e', text: '四', next: 'END' },
] };
const ENDS_DARK = { id: 'd2', start: 'a', nodes: [{ id: 'a', text: '一', screen: 'dark', next: 'END' }] };
const PLAIN = { id: 'd3', start: 'a', nodes: [{ id: 'a', text: '一', next: 'END' }] };
const calls = [];
function makeBox({ withDark = true } = {}) {
  calls.length = 0;
  const loop = { time: 0, frame: 0 };
  const scene = {
    add: { zone: chain, container: chain, graphics: chain, image: chain }, tweens: { add: () => ({}) }, textures: { exists: () => false }, game: { loop },
    time: { addEvent: (cfg) => ({ ...cfg, remove() {} }) }, onDialogueVisible() {}, toast() {},
    ...(withDark ? { darkScreen: (on) => calls.push(on) } : {}),
  };
  return { box: new DialogueBox(scene), loop };
}
beforeEach(() => {
  Object.assign(h.session, { dialogueSeq: 0, data: {}, state: { player: { name: '某' }, flags: {} }, setState(s) { h.session.state = s; }, dialogueById: () => null });
});

describe('對話框', () => {
  it('帶 dark 的節點（含選項節點）蓋黑幕，沒有的那一句開始淡出，結束時再收一次', async () => {
    const { box, loop } = makeBox();
    const done = box.play(DLG);
    expect(calls).toEqual([true]);
    box.onConfirm(); box.onConfirm(); // 快轉、下一句
    expect(calls).toEqual([true, true]);
    box.onConfirm(); // 打完，選項出現
    loop.frame += 1;
    box.choose(0);
    expect(calls).toEqual([true, true, false]);
    for (let i = 0; i < 4; i++) box.onConfirm(); // 連點到底：一句不少
    await done;
    expect(calls).toEqual([true, true, false, false, false]);
    expect(box.active).toBe(false);
  });
  it('停在黑幕那一句就結束，也會收掉', async () => {
    const { box } = makeBox();
    const done = box.play(ENDS_DARK);
    box.onConfirm(); box.onConfirm();
    await done;
    expect(calls).toEqual([true, false]);
  });
  it('對話中途出錯、對話找不到、開不起來：黑幕都收掉', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { box, loop } = makeBox();
    const done = box.play(DLG);
    box.onConfirm(); box.onConfirm(); box.onConfirm();
    loop.frame += 1;
    box.choose(1); // 指向不存在的節點
    await done;
    expect(calls.at(-1)).toBe(false);
    calls.length = 0;
    await box.play('nope');
    expect(calls).toEqual([false]);
    calls.length = 0;
    await box.play({ id: 'x', start: 'nope', nodes: [] });
    expect(calls).toEqual([false]);
    err.mockRestore();
  });
  it('沒有黑幕的場景（戰鬥）照樣播完', async () => {
    const { box } = makeBox({ withDark: false });
    const done = box.play(ENDS_DARK);
    box.onConfirm(); box.onConfirm();
    await done;
    expect(box.active).toBe(false);
  });
  it('沒有這個欄位的對話不會蓋黑幕', async () => {
    const { box } = makeBox();
    const done = box.play(PLAIN);
    box.onConfirm(); box.onConfirm();
    await done;
    expect(calls).not.toContain(true);
  });
  it('screenOf：預設看起始節點；沒有對話、沒有欄位回 null', () => {
    expect(screenOf(DLG)).toBe('dark');
    expect(screenOf(DLG, 'c')).toBeNull();
    expect(screenOf(PLAIN)).toBeNull();
    expect(screenOf(null)).toBeNull();
    expect(screenOf(undefined)).toBeNull();
  });
});

describe('UIScene.darkScreen', () => {
  const make = () => {
    const sc = new UIScene();
    const tweens = [];
    sc.tweens = { add: (cfg) => { const t = { ...cfg, removed: false, remove() { t.removed = true; } }; tweens.push(t); return t; } };
    sc.dark = { alpha: 0, visible: false, setAlpha(a) { this.alpha = a; return this; }, setVisible(v) { this.visible = v; return this; } };
    sc.darkTween = null;
    return { sc, tweens };
  };
  it('蓋上是立刻全黑；收掉是 600ms 淡出，淡完才隱藏；淡出中再收一次不會重來', () => {
    const { sc, tweens } = make();
    sc.darkScreen(true);
    expect(sc.dark).toMatchObject({ alpha: 1, visible: true });
    expect(tweens).toHaveLength(0);
    sc.darkScreen(false);
    sc.darkScreen(false);
    expect(tweens).toHaveLength(1);
    expect(tweens[0]).toMatchObject({ targets: sc.dark, alpha: 0, duration: 600 });
    expect(sc.dark.visible).toBe(true);
    tweens[0].onComplete();
    expect(sc.dark.visible).toBe(false);
  });
  it('淡出到一半又要黑：停掉淡出、回到全黑，之後還收得掉', () => {
    const { sc, tweens } = make();
    sc.darkScreen(true);
    sc.darkScreen(false);
    sc.dark.alpha = 0.4;
    sc.darkScreen(true);
    expect(tweens[0].removed).toBe(true);
    expect(sc.dark).toMatchObject({ alpha: 1, visible: true });
    sc.darkScreen(false);
    expect(tweens).toHaveLength(2);
  });
  it('本來就沒有黑幕時收掉，什麼都不做', () => {
    const { sc, tweens } = make();
    sc.darkScreen(false);
    expect(tweens).toHaveLength(0);
    expect(sc.dark.visible).toBe(false);
  });
});
