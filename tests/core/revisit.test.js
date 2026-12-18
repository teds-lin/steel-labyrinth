// 通關後從結局畫面再和夢客交談（重訪）：入口條件、要送出的章節與旗標、聊天紀錄與送出中請求的鍵。全部用假章節與假夢客。
import { describe, it, expect } from 'vitest';
import {
  revisitFor, revisitFlags, revisitContext, revisitGuests, normalizeChatContext, chatGuestState, chatLogKey, chatSendContext, REVISIT_MODE,
  MAX_REVISIT_GUESTS, flagsDigest,
} from '../../web/src/core/revisit.js';
import { flagsForDream, MAX_DREAM_FLAGS, MAX_DREAM_FLAGS_BYTES } from '../../web/src/cloud/dream.js';

const deepFreeze = (o) => { Object.values(o).forEach((v) => v && typeof v === 'object' && deepFreeze(v)); return Object.freeze(o); };

const SCRIPTED = (tag) => ({
  greeting: [`${tag}：你好。`], fallback: [`${tag}：嗯。`], quota: [`${tag}：明天見。`], filtered: [`${tag}：算了。`], not_open: [`${tag}：還不行。`],
});

function data() {
  return deepFreeze({
    manifest: { chapters: ['ch_a', 'ch_b'], start: { map: 'room', spawn: 'default' } },
    story: [
      { id: 'ch_a', title: '甲', guests: [
        { id: 'g_one', name: '一號', scripted: SCRIPTED('一') },
        { id: 'g_two', name: '二號', scripted: SCRIPTED('二') },
      ], dialogues: [] },
      {
        id: 'ch_b', title: '乙',
        guests: [{ id: 'g_one', name: '一號（後）', scripted: SCRIPTED('一後') }],
        endings: [{ id: 'e_good', title: '好', if: { flag: 'saw_y' }, dialogue: 'd1' }, { id: 'e_plain', title: '平', dialogue: 'd2' }],
        revisit: { chapter: 'ch_a', guests: ['g_one', 'g_two'], omit_flags: ['pick_x'], label: '重訪' },
        dialogues: [],
      },
    ],
  });
}
const cleared = (extra = {}) => deepFreeze({ chapter: 'ch_b', chapter_done: ['ch_a', 'ch_b'], ending: 'e_good', flags: { pick_x: true, saw_y: true }, ...extra });

describe('revisitFor：入口條件', () => {
  it('這一章有 revisit、state.ending 是這一章的結局、chapter_done 含這一章 → 回傳 revisit', () => {
    const r = revisitFor('ch_b', cleared(), data());
    expect(r).toEqual({ chapter: 'ch_a', guests: ['g_one', 'g_two'], omit_flags: ['pick_x'], label: '重訪' });
  });
  it('另一個結局也一樣', () => {
    expect(revisitFor('ch_b', cleared({ ending: 'e_plain' }), data())).not.toBeNull();
  });
  it('結局不是這一章的、沒有結局、chapter_done 沒有這一章 → null', () => {
    expect(revisitFor('ch_b', cleared({ ending: 'e_other' }), data())).toBeNull();
    expect(revisitFor('ch_b', cleared({ ending: null }), data())).toBeNull();
    expect(revisitFor('ch_b', cleared({ chapter_done: ['ch_a'] }), data())).toBeNull();
    expect(revisitFor('ch_b', cleared({ chapter_done: undefined }), data())).toBeNull();
  });
  it('章節沒有 revisit、找不到章節 → null', () => {
    expect(revisitFor('ch_a', cleared({ chapter_done: ['ch_a'] }), data())).toBeNull();
    expect(revisitFor('ch_x', cleared(), data())).toBeNull();
    expect(revisitFor(null, cleared(), data())).toBeNull();
  });
  it('資料或狀態壞掉 → null，不丟例外', () => {
    const bad = (patch) => {
      const d = structuredClone(data());
      patch(d.story[1]);
      return revisitFor('ch_b', cleared(), d);
    };
    expect(bad((s) => { s.revisit = 'x'; })).toBeNull();
    expect(bad((s) => { s.revisit = null; })).toBeNull();
    expect(bad((s) => { s.revisit.chapter = 5; })).toBeNull();
    expect(bad((s) => { s.revisit.guests = []; })).toBeNull();
    expect(bad((s) => { s.revisit.guests = 'g_one'; })).toBeNull();
    expect(bad((s) => { s.revisit.guests = ['g_one', 3]; })).toBeNull();
    expect(bad((s) => { s.revisit.label = ''; })).toBeNull();
    expect(bad((s) => { s.revisit.label = '  '; })).toBeNull();
    expect(bad((s) => { s.revisit.omit_flags = 'pick_x'; })).toBeNull();
    expect(bad((s) => { s.revisit.omit_flags = [1]; })).toBeNull();
    expect(bad((s) => { s.endings = 'x'; })).toBeNull();
    expect(revisitFor('ch_b', null, data())).toBeNull();
    expect(revisitFor('ch_b', cleared(), null)).toBeNull();
    expect(revisitFor('ch_b', { ending: 'e_good', chapter_done: 'ch_b' }, data())).toBeNull();
  });
  it('omit_flags 可以省略（當作空陣列）；回傳的是複本', () => {
    const d = structuredClone(data());
    delete d.story[1].revisit.omit_flags;
    const r = revisitFor('ch_b', cleared(), d);
    expect(r.omit_flags).toEqual([]);
    r.guests.push('g_x');
    expect(d.story[1].revisit.guests).toEqual(['g_one', 'g_two']);
  });
});

describe('revisitFlags：先拿掉 omit_flags 再交給 flagsForDream', () => {
  it('拿掉 omit_flags、不送結局 id、不修改輸入', () => {
    const s = cleared();
    const before = structuredClone(s);
    const out = revisitFlags(s, { omit_flags: ['pick_x'] });
    expect(out).toEqual(['saw_y']);
    expect(out).not.toContain('e_good');
    expect(s).toEqual(before);
  });
  it('沒有 omit_flags 時和 flagsForDream 相同', () => {
    const s = cleared();
    expect(revisitFlags(s, { omit_flags: [] })).toEqual(flagsForDream(s));
    expect(revisitFlags(s, {})).toEqual(flagsForDream(s));
  });
  it('先過濾再截斷：拿掉的旗標排在前面、數量剛好超過上限時，其他旗標一個都不會被截掉', () => {
    const omit = ['aa_0', 'aa_1', 'aa_2'];
    const others = Array.from({ length: MAX_DREAM_FLAGS }, (_, i) => `f${String(i).padStart(4, '0')}`);
    const flags = Object.fromEntries([...omit, ...others].map((k) => [k, true]));
    const out = revisitFlags({ flags }, { omit_flags: omit });
    expect(out).toEqual(others);
    // 對照：先截斷再過濾會少掉最後三個
    const wrong = flagsForDream({ flags }).filter((k) => !omit.includes(k));
    expect(wrong).toHaveLength(MAX_DREAM_FLAGS - omit.length);
  });
  it('位元組預算也是先過濾再算', () => {
    const omit = ['a'.repeat(60)];
    const others = Array.from({ length: 400 }, (_, i) => `${'x'.repeat(26)}${String(i).padStart(4, '0')}`); // 每個 30＋3 位元組
    const flags = Object.fromEntries([...omit, ...others].map((k) => [k, true]));
    const kept = revisitFlags({ flags }, { omit_flags: omit });
    expect(kept).not.toContain(omit[0]);
    expect(JSON.stringify(kept).length).toBeLessThanOrEqual(MAX_DREAM_FLAGS_BYTES);
    expect(kept).toEqual(flagsForDream({ flags: Object.fromEntries(others.map((k) => [k, true])) }));
  });
  it('帶上起始譜系與目前譜系的衍生旗標（排在最前面；omit_flags 拿不掉）', () => {
    const lineage = { id: 'abacus', rank: 3, learned: [{ id: 'trace', from: 9, to: 4 }, { id: 'abacus', from: 3, to: 3 }] };
    const s = cleared({ lineage });
    expect(revisitFlags(s, { omit_flags: ['pick_x', 'lin_now_abacus'] })).toEqual(['lin_start_trace', 'lin_now_abacus', 'saw_y']);
    expect(revisitFlags(s, {})).toEqual(flagsForDream(s));
    expect(revisitContext(revisitFor('ch_b', s, data()), s).flags).toEqual(['lin_start_trace', 'lin_now_abacus', 'saw_y']);
  });
  it('狀態壞掉 → 空陣列', () => {
    expect(revisitFlags(null, { omit_flags: ['x'] })).toEqual([]);
    expect(revisitFlags({ flags: 'x' }, null)).toEqual([]);
  });
});

describe('revisitContext 與 revisitGuests', () => {
  it('情境：章節固定是 revisit.chapter，旗標是 revisitFlags', () => {
    const ctx = revisitContext(revisitFor('ch_b', cleared(), data()), cleared());
    expect(ctx).toEqual({ mode: REVISIT_MODE, chapter: 'ch_a', flags: ['saw_y'] });
    expect(Object.isFrozen(ctx)).toBe(true);
    expect(Object.isFrozen(ctx.flags)).toBe(true);
  });
  it('夢客清單：照 guestFor 在 revisit.chapter 找（不是目前章節的定義）', () => {
    const list = revisitGuests(revisitFor('ch_b', cleared(), data()), data());
    expect(list.map((g) => [g.id, g.name])).toEqual([['g_one', '一號'], ['g_two', '二號']]);
  });
  it('找不到的夢客用 id 當名字', () => {
    const list = revisitGuests({ chapter: 'ch_a', guests: ['g_zzz'] }, data());
    expect(list).toEqual([{ id: 'g_zzz', name: 'g_zzz', guest: null }]);
  });
});

describe('聊天情境：一般模式與重訪模式', () => {
  const rctx = () => revisitContext(revisitFor('ch_b', cleared(), data()), cleared());

  it('normalizeChatContext：不傳、壞掉 → null（一般模式）；合法的重訪情境 → 凍結的複本', () => {
    expect(normalizeChatContext(undefined)).toBeNull();
    expect(normalizeChatContext(null)).toBeNull();
    expect(normalizeChatContext({ mode: 'other', chapter: 'ch_a', flags: [] })).toBeNull();
    expect(normalizeChatContext({ mode: REVISIT_MODE, chapter: '', flags: [] })).toBeNull();
    expect(normalizeChatContext({ mode: REVISIT_MODE, chapter: 'ch_a', flags: 'x' })).toBeNull();
    expect(normalizeChatContext({ mode: REVISIT_MODE, chapter: 'ch_a', flags: [1] })).toBeNull();
    const raw = { mode: REVISIT_MODE, chapter: 'ch_a', flags: ['saw_y'] };
    const n = normalizeChatContext(raw);
    expect(n).toEqual(raw);
    expect(n).not.toBe(raw);
    expect(Object.isFrozen(n.flags)).toBe(true);
  });

  it('找夢客定義用的狀態：一般模式是目前的 state（同一個物件），重訪模式是 { chapter: revisit.chapter }', () => {
    const s = cleared();
    expect(chatGuestState(null, s)).toBe(s);
    expect(chatGuestState(rctx(), s)).toEqual({ chapter: 'ch_a' });
  });

  it('紀錄與送出中請求的鍵：一般模式是夢客 id（和原本相同），重訪模式另外分開', () => {
    expect(chatLogKey(null, 'g_one')).toBe('g_one');
    expect(chatLogKey(rctx(), 'g_one')).toBe(`revisit:ch_a:${flagsDigest(['saw_y'])}:g_one`);
    expect(chatLogKey(rctx(), 'g_one')).toMatch(/^revisit:ch_a:[0-9a-f]{8}:g_one$/);
    expect(chatLogKey(rctx(), 'g_one')).not.toBe(chatLogKey(null, 'g_one'));
    expect(chatLogKey(rctx(), 'g_two')).not.toBe(chatLogKey(rctx(), 'g_one'));
  });

  it('重訪的鍵含旗標快照：同章同夢客、旗標不同（另一份通關存檔）→ 不同的鍵；旗標相同 → 同一個鍵', () => {
    const ctx = (flags) => normalizeChatContext({ mode: REVISIT_MODE, chapter: 'ch_a', flags });
    expect(chatLogKey(ctx(['saw_y']), 'g_one')).toBe(chatLogKey(ctx(['saw_y']), 'g_one'));
    expect(chatLogKey(ctx(['a_1', 'b_2']), 'g_one')).toBe(chatLogKey(ctx(['a_1', 'b_2']), 'g_one'));
    expect(chatLogKey(ctx(['saw_y']), 'g_one')).not.toBe(chatLogKey(ctx(['saw_z']), 'g_one'));
    expect(chatLogKey(ctx(['saw_y']), 'g_one')).not.toBe(chatLogKey(ctx(['saw_y', 'other_z']), 'g_one'));
    expect(chatLogKey(ctx([]), 'g_one')).not.toBe(chatLogKey(ctx(['saw_y']), 'g_one'));
    // 分隔不會混淆：["ab"] 和 ["a","b"] 不同
    expect(flagsDigest(['ab'])).not.toBe(flagsDigest(['a', 'b']));
    // 從兩份不同的通關存檔算出的情境
    const r = revisitFor('ch_b', cleared(), data());
    const other = cleared({ flags: { pick_x: true, saw_y: true, side_q: true } });
    expect(chatLogKey(revisitContext(r, other), 'g_one')).not.toBe(chatLogKey(revisitContext(r, cleared()), 'g_one'));
    // omit_flags 拿掉的旗標不影響鍵（不送出的旗標不算不同的狀況）
    const onlyOmitted = cleared({ flags: { saw_y: true } });
    expect(chatLogKey(revisitContext(r, onlyOmitted), 'g_one')).toBe(chatLogKey(revisitContext(r, cleared()), 'g_one'));
  });

  it('flagsDigest：8 位十六進位、穩定', () => {
    expect(flagsDigest([])).toMatch(/^[0-9a-f]{8}$/);
    expect(flagsDigest(['x_1', 'y_2'])).toBe(flagsDigest(['x_1', 'y_2']));
  });

  it('夢客最多 MAX_REVISIT_GUESTS 位', () => {
    expect(MAX_REVISIT_GUESTS).toBe(6);
  });

  it('送出的章節與旗標：一般模式讀送出當下的 state（和原本相同）', () => {
    const s = { chapter: 'ch_b', flags: { pick_x: true, saw_y: true } };
    expect(chatSendContext(null, s, data())).toEqual({ chapter: 'ch_b', flags: flagsForDream(s) });
    expect(chatSendContext(null, { flags: {} }, data())).toEqual({ chapter: 'ch_a', flags: [] }); // 沒有章節 → manifest 第一章
    expect(chatSendContext(null, null, null)).toEqual({ chapter: 'prologue', flags: [] });
  });

  it('送出的章節與旗標：重訪模式固定用情境，不看目前的 state', () => {
    const s = { chapter: 'ch_b', flags: { pick_x: true, saw_y: true, other_z: true } };
    expect(chatSendContext(rctx(), s, data())).toEqual({ chapter: 'ch_a', flags: ['saw_y'] });
  });
});
