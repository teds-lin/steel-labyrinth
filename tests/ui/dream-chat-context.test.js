// 交談畫面（DreamChatScene）的情境：一般模式照目前的存檔（送出當下讀 session.state，和原本相同）；
// 重訪模式用啟動時傳進來的情境（章節、旗標、夢客定義），聊天紀錄與送出中的請求和一般模式分開。
// 場景直接載入，Phaser、session、雲端、介面元件換成替身。假章節、假夢客。
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ session: {}, chats: [], replies: [] }));

vi.mock('../../web/src/session.js', () => ({ session: h.session }));
vi.mock('../../web/src/cloud-client.js', () => ({
  cloud: { invalidate: () => {} },
  dream: {
    hasPass: () => true,
    remaining: () => 10,
    quotaHit: () => false,
    chat: (body) => {
      h.chats.push(body);
      return new Promise((res) => { h.replies.push(res); });
    },
  },
}));
vi.mock('../../web/src/audio/index.js', () => ({ audio: { sfx: () => {} } }));
vi.mock('../../web/src/textures.js', () => ({ spriteKey: (k) => k }));
vi.mock('../../web/src/ui/turnstile-panel.js', () => ({ mountTurnstile: () => ({ cancel() {} }) }));
vi.mock('../../web/src/ui/widgets.js', () => ({ addText: () => ({}), Button: class {}, fitText: () => {}, addPixelText: () => ({}) }));

const SCRIPTED = (tag) => ({
  greeting: [`${tag}：你好。`], fallback: [`${tag}：嗯。`], quota: [`${tag}：明天見。`], filtered: [`${tag}：算了。`], not_open: [`${tag}：還不行。`],
});
const DATA = {
  manifest: { chapters: ['ch_a', 'ch_b'] },
  story: [
    { id: 'ch_a', guests: [{ id: 'g_one', name: '一號', scripted: SCRIPTED('一') }] },
    { id: 'ch_b', guests: [{ id: 'g_one', name: '一號（後）', scripted: SCRIPTED('一後') }] },
  ],
};
const REVISIT = { mode: 'revisit', chapter: 'ch_a', flags: ['saw_y'] };

let DreamChatScene;
let DREAM_MSG;
beforeAll(async () => {
  ({ DREAM_MSG } = await import('../../web/src/cloud/dream.js'));
  globalThis.Phaser = { Scene: class { constructor(key) { this.sceneKey = key; } } };
  ({ DreamChatScene } = await import('../../web/src/scenes/DreamChatScene.js'));
});
beforeEach(() => {
  h.chats.length = 0;
  h.replies.length = 0;
  Object.assign(h.session, { data: DATA, state: { chapter: 'ch_b', flags: { pick_x: true, saw_y: true } } });
});

let seq = 0;
/** 不經 create（需要 DOM）：init → 找夢客與紀錄（bindGuest），再把畫面更新換成空函式。 */
function open(guest, context) {
  const sc = new DreamChatScene();
  sc.init({ guest, ...(context !== undefined ? { context } : {}) });
  sc.sid = ++seq;
  sc.closed = false;
  sc.busy = false;
  sc.verifying = false;
  sc.verifyError = null;
  sc.locked = false;
  sc.bindGuest();
  Object.assign(sc, {
    refresh() {}, setStatus() {}, showWaiting() {}, showMessage: async () => {},
    sys: { game: { device: { input: { touch: true } } } },
    inputEl: { focus() {} },
  });
  return sc;
}
const say = (sc, text) => { sc.log.push({ role: 'player', text }); return sc.ask(text); };
const reply = (i, text) => h.replies[i]({ type: 'reply', text, source: 'ai', sig: null, reason: null, remaining: 9 });

describe('交談畫面：一般模式（不傳情境）和原本相同', () => {
  it('夢客定義、送出的章節與旗標都照 session.state，而且是送出當下讀', async () => {
    const sc = open('g_one');
    expect(sc.context).toBeNull();
    expect(sc.guest.name).toBe('一號（後）');
    expect(sc.logKey).toBe('g_one');
    h.session.state = { chapter: 'ch_a', flags: { late_z: true } }; // 送出前 state 換了：用送出當下的
    const p = say(sc, '你好');
    expect(h.chats).toHaveLength(1);
    expect(h.chats[0]).toMatchObject({ guest: 'g_one', chapter: 'ch_a', flags: ['late_z'], input: '你好' });
    reply(0, '嗯');
    await p;
  });
  it('沒有章節時送 manifest 的第一章', async () => {
    h.session.state = { flags: {} };
    const sc = open('g_one');
    const p = say(sc, '在嗎');
    expect(h.chats[0]).toMatchObject({ chapter: 'ch_a', flags: [] });
    reply(0, '在');
    await p;
  });
});

describe('交談畫面：重訪模式', () => {
  it('夢客定義用情境的章節；送出的章節與旗標固定用情境，不看 session.state', async () => {
    const sc = open('g_one', REVISIT);
    expect(sc.context).toEqual(REVISIT);
    expect(sc.guest.name).toBe('一號');
    expect(sc.logKey).toMatch(/^revisit:ch_a:[0-9a-f]{8}:g_one$/);
    const p = say(sc, '又見面了');
    expect(h.chats[0]).toMatchObject({ guest: 'g_one', chapter: 'ch_a', flags: ['saw_y'] });
    reply(0, '是啊');
    await p;
  });

  it.each([
    ['章節不是字串', { mode: 'revisit', chapter: 5, flags: [] }],
    ['旗標不是陣列', { mode: 'revisit', chapter: 'ch_a', flags: 'x' }],
    ['不認得的模式', { mode: 'other', chapter: 'ch_a', flags: [] }],
    ['null', null],
  ])('傳了情境但不合法（%s）：不退回一般模式，鎖住不能送出，狀態列顯示無法連線', async (_, bad) => {
    const normalLog = open('g_one').log;
    const sc = open('g_one', bad);
    expect(sc.context).toBeNull();
    expect(sc.contextInvalid).toBe(true);
    expect(sc.log).not.toBe(normalLog); // 不接上一般模式的紀錄
    expect(sc.pendingRequest()).toBeNull();
    let status = '';
    sc.setStatus = (m) => { status = m ?? ''; };
    expect(sc.lockIfInvalidContext()).toBe(true);
    expect(sc.locked).toBe(true);
    expect(sc.canSend).toBe(false);
    expect(status).toBe(DREAM_MSG.unavailable);
    sc.inputEl = { value: '你好', focus() {} };
    sc.submit();
    await say(sc, '直接送');
    expect(h.chats).toEqual([]);
  });

  it('沒有傳情境（一般模式）、合法的重訪情境：不鎖', () => {
    expect(open('g_one').lockIfInvalidContext()).toBe(false);
    expect(open('g_one', REVISIT).lockIfInvalidContext()).toBe(false);
    expect(open('g_one').contextInvalid).toBe(false);
  });

  it('聊天紀錄與送出中的請求和一般模式分開：一般模式還在路上的回覆不會寫進重訪的紀錄', async () => {
    const normal = open('g_one');
    const p = say(normal, '一般模式的話');
    expect(normal.pendingRequest()).not.toBeNull();

    const rv = open('g_one', REVISIT);
    expect(rv.pendingRequest()).toBeNull(); // 重訪畫面不會被一般模式的請求鎖住
    expect(rv.log).not.toBe(normal.log);
    expect(rv.log.some((m) => m.text === '一般模式的話')).toBe(false);
    expect(open('g_one').pendingRequest()).not.toBeNull(); // 一般模式重進仍看得到自己的請求

    reply(0, '一般模式的回覆');
    await p;
    expect(normal.log.some((m) => m.text === '一般模式的回覆')).toBe(true);
    expect(rv.log.some((m) => m.text === '一般模式的回覆')).toBe(false);
    expect(open('g_one').pendingRequest()).toBeNull();
  });

  it('重訪模式送出中的請求也不會鎖住一般模式', async () => {
    const rv = open('g_one', REVISIT);
    const p = say(rv, '重訪的話');
    expect(open('g_one', REVISIT).pendingRequest()).not.toBeNull();
    expect(open('g_one').pendingRequest()).toBeNull();
    reply(0, '重訪的回覆');
    await p;
    expect(open('g_one', REVISIT).log.some((m) => m.text === '重訪的回覆')).toBe(true);
    expect(open('g_one').log.some((m) => m.text === '重訪的回覆')).toBe(false);
  });
});
