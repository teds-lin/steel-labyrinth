// 逐字顯示（DialogueBox、交談畫面）：整句的斷行先算好，打到標點時已經露出的字不會換行；
// 逐字的節奏（每次計時器觸發露出一個字）、送字音、快轉、計時器多觸發一次的保護都不變。
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ session: {}, sfx: [], texts: [] }));
vi.mock('../../web/src/session.js', () => ({ session: h.session, claimKey: () => true }));
vi.mock('../../web/src/audio/index.js', () => ({ audio: { sfx: (id) => h.sfx.push(id) } }));
vi.mock('../../web/src/cloud-client.js', () => ({ cloud: {}, dream: {} }));
vi.mock('../../web/src/textures.js', () => ({ spriteKey: (k) => k }));
vi.mock('../../web/src/ui/turnstile-panel.js', () => ({ mountTurnstile: () => ({}) }));
vi.mock('../../web/src/ui/widgets.js', () => ({
  ButtonList: class { constructor() { this.buttons = []; } destroy() {} },
  Button: class {},
  addPixelText: () => ({}),
  fitText: (t, s) => s,
  // 假的文字物件：全形字寬 17；setText 照 Phaser 的作法經過 wordWrap.callback
  addText: (scene, x, y, str, style = {}) => {
    const t = {
      text: '', shown: '', width: 10, letterSpacing: 0, canvas: {}, history: [],
      context: { measureText: (s) => ({ width: Array.from(s).length * 17 }) },
      style: { wordWrapWidth: style.wordWrap?.width, syncFont() {} },
      setText(v) { t.text = v; t.shown = style.wordWrap ? style.wordWrap.callback(v, t).join('\n') : v; t.history.push(t.shown); return t; },
      setOrigin: () => t, setVisible: () => t, setAlpha: () => t, setDepth: () => t,
    };
    h.texts.push(t);
    return t;
  },
}));

const chain = () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'input' ? {} : () => chain()), set: (t, k, v) => { t[k] = v; return true; } });
let timers;
const fakeScene = () => {
  timers = [];
  return {
    add: { zone: chain, container: chain, graphics: chain, image: chain },
    tweens: { add: () => ({}) }, textures: { exists: () => false }, game: { loop: { time: 0, frame: 0 } },
    time: { addEvent: (cfg) => { const t = { ...cfg, removed: false, remove() { t.removed = true; } }; timers.push(t); return t; } },
  };
};

let DialogueBox;
let DreamChatScene;
beforeAll(async () => {
  globalThis.Phaser = { Scene: class {} };
  ({ DialogueBox } = await import('../../web/src/ui/DialogueBox.js'));
  ({ DreamChatScene } = await import('../../web/src/scenes/DreamChatScene.js'));
});
beforeEach(() => { h.sfx.length = 0; h.texts.length = 0; Object.assign(h.session, { dialogueSeq: 0, data: null }); });

const SENTENCE = `${'字'.repeat(17)}「${'字'.repeat(16)}。」${'字'.repeat(10)}`;
function open(text) {
  const box = new DialogueBox(fakeScene());
  box.runner = { current: () => ({ text, speaker: null, choices: null }) };
  box.show();
  box.text.history.length = 0;
  return box;
}

describe('對話框', () => {
  it('每觸發一次多一個字，已經露出的字不換行位置，最後和整句的排版相同', () => {
    const box = open(SENTENCE);
    expect(timers).toHaveLength(1);
    expect(timers[0]).toMatchObject({ delay: 28, loop: true });
    const n = Array.from(SENTENCE).length;
    for (let i = 1; i <= n; i++) {
      expect(box.typing).toBe(true);
      timers[0].callback();
      expect(box.text.shown.replace(/\n/g, '')).toBe(Array.from(SENTENCE).slice(0, i).join(''));
    }
    expect(box.typing).toBe(false);
    expect(timers[0].removed).toBe(true);
    const full = box.text.shown;
    expect(full.split('\n').length).toBeGreaterThan(2);
    for (const s of box.text.history) expect(full.startsWith(s), s).toBe(true);
    expect(box.text.text).toBe(SENTENCE); // 打完之後放的是原句
    expect(h.sfx.length).toBe(Math.ceil(43 / 3)); // 43 個字，每 3 個響一次，標點不算
  });
  it('快轉：直接是整句；計時器再多觸發一次也不變', () => {
    const box = open(SENTENCE);
    for (let i = 0; i < 5; i++) timers[0].callback();
    box.onConfirm();
    expect(box.text.text).toBe(SENTENCE);
    timers[0].callback();
    expect(box.text.text).toBe(SENTENCE);
    expect(box.typing).toBe(false);
  });
  it('換到下一句之後，上一句的計時器再補觸發：不會動到新的這一句，也不會多響一聲', () => {
    const box = open(SENTENCE);
    for (let i = 0; i < 5; i++) timers[0].callback();
    box.onConfirm(); // 快轉
    box.runner = { current: () => ({ text: '下一句，很短。', speaker: null, choices: null }) };
    box.show();
    expect(timers).toHaveLength(2);
    timers[1].callback();
    const heard = h.sfx.length;
    for (let i = 0; i < 3; i++) timers[0].callback();
    expect(box.shown).toBe(1);
    expect(box.text.text).toBe('下');
    expect(box.typing).toBe(true);
    expect(h.sfx.length).toBe(heard);
  });
});

describe('交談畫面（DOM）', () => {
  it('還沒露出的字先佔位但看不見，換行位置一開始就固定；打完後不留佔位', async () => {
    const el = () => ({ style: {}, children: [], textContent: '', className: '', append(...xs) { this.children.push(...xs); }, appendChild(x) { this.children.push(x); }, replaceChildren(...xs) { this.children = xs; } });
    globalThis.document = { createElement: el };
    const sc = new DreamChatScene();
    Object.assign(sc, fakeScene(), { guest: { name: '某' }, logEl: el(), typing: null, typingDone: null });
    const text = '一二三，四';
    const done = sc.showMessage({ role: 'guest', text });
    const body = sc.logEl.children[0].children.at(-1);
    expect(timers[0]).toMatchObject({ delay: 32, loop: true });
    for (let i = 0; i <= text.length; i++) {
      if (i > 0) timers[0].callback();
      if (i === text.length) break;
      const [seen, rest] = body.children;
      expect(seen.textContent).toBe(text.slice(0, i));
      expect(rest.textContent).toBe(text.slice(i));
      expect(rest.style.visibility).toBe('hidden');
    }
    await done;
    expect(body.textContent).toBe(text);
    expect(sc.typing).toBeNull();

    // 下一則開始之後，上一則的計時器再補觸發：不會停掉新的這一則
    sc.showMessage({ role: 'guest', text: '第二則' });
    const now = sc.typing;
    expect(now).toBe(timers[1]);
    timers[0].callback();
    expect(sc.typing).toBe(now);
    expect(now.removed).toBe(false);
  });
});

describe('會換行的文字都用同一套斷行', () => {
  const src = fileURLToPath(new URL('../../web/src/', import.meta.url));
  const files = (dir) => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? files(p) : p.endsWith('.js') ? [p] : []; });
  it('web/src 裡沒有直接寫 wordWrap 物件或 useAdvancedWrap', () => {
    const bad = files(src).flatMap((f) => readFileSync(f, 'utf8').split('\n')
      .map((l, i) => [`${f.slice(src.length)}:${i + 1}`, l]).filter(([, l]) => /useAdvancedWrap\s*:|wordWrap\s*:\s*\{/.test(l)).map(([at]) => at));
    expect(bad).toEqual([]);
  });
});
