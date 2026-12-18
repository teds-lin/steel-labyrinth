// 客戶端：聊天時把目前遊戲狀態的旗標一起送出（伺服器依人設的條件卡挑選「這一刻的狀況」）。
import { describe, it, expect } from 'vitest';
import { createCloudApi } from '../../web/src/cloud/api.js';
import { flagsForDream, createDreamClient, MAX_DREAM_FLAGS, MAX_DREAM_FLAGS_BYTES } from '../../web/src/cloud/dream.js';
import { buildHistory, MAX_HISTORY, MAX_HISTORY_CHARS, MAX_INPUT_CHARS } from '../../web/src/cloud/dream.js';
import { BODY_LIMIT } from '../../worker/src/http.js';

const BASE = 'https://api.example.test';

describe('flagsForDream：狀態 → 要送出的旗標名稱', () => {
  it('只送值為 true、名稱是小寫英數底線的旗標，排序後輸出', () => {
    const state = { flags: { lamp_lit: true, 'enter:map_a': true, off_flag: false, num: 1, Upper: true, b_2: true } };
    expect(flagsForDream(state)).toEqual(['b_2', 'lamp_lit']);
  });
  it('沒有狀態或旗標 → 空陣列', () => {
    expect(flagsForDream(null)).toEqual([]);
    expect(flagsForDream({})).toEqual([]);
    expect(flagsForDream({ flags: 'x' })).toEqual([]);
  });
  it('超過上限時截斷（伺服器的上限之內）', () => {
    const flags = Object.fromEntries(Array.from({ length: MAX_DREAM_FLAGS + 50 }, (_, i) => [`f${String(i).padStart(4, '0')}`, true]));
    expect(flagsForDream({ flags })).toHaveLength(MAX_DREAM_FLAGS);
    expect(MAX_DREAM_FLAGS).toBeLessThanOrEqual(1000);
  });
  it('名稱很長時依位元組預算截斷：最壞情況（長名稱旗標＋滿的 history＋最長輸入）仍在伺服器的請求上限內', () => {
    const flags = Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`${'x'.repeat(58)}${String(i).padStart(4, '0')}`, true]));
    const out = flagsForDream({ flags });
    expect(JSON.stringify(out).length).toBeLessThanOrEqual(MAX_DREAM_FLAGS_BYTES);
    // 4 bytes 的字（CJK 擴充 B）才是最壞情況
    const log = Array.from({ length: MAX_HISTORY }, (_, i) => ({ role: i % 2 ? 'guest' : 'player', text: '𠀀'.repeat(MAX_HISTORY_CHARS), sig: 'A'.repeat(43) }));
    const body = { pass: 'P'.repeat(512), guest: 'g'.repeat(32), chapter: 'c'.repeat(32), history: buildHistory(log), input: '𠀀'.repeat(MAX_INPUT_CHARS), flags: out };
    expect(new TextEncoder().encode(JSON.stringify(body)).length).toBeLessThan(BODY_LIMIT);
  });
});

describe('API 與夢境客戶端把 flags 帶到 /api/dream/chat', () => {
  it('api.dreamChat 的 body 帶 flags', async () => {
    const calls = [];
    const fetch = async (url, init = {}) => {
      calls.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ reply: '嗯。', source: 'ai', reason: null, remaining_today: 3 }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const api = createCloudApi({ baseUrl: BASE, fetch, getToken: () => 'tok' });
    await api.dreamChat({ pass: 'P', guest: 'g', chapter: 'c', history: [], input: 'x', flags: ['lamp_lit'] });
    expect(calls[0].flags).toEqual(['lamp_lit']);
  });
  it('createDreamClient.chat 把 flags 傳給 api', async () => {
    const seen = [];
    const api = {
      dreamPass: async () => ({ ok: true, status: 200, body: { pass: 'P1', expires_at: 2_000_000_000 } }),
      dreamChat: async (arg) => { seen.push(arg); return { ok: true, status: 200, body: { reply: '嗯。', source: 'ai', reason: null, remaining_today: 5 } }; },
    };
    const c = createDreamClient({ api, now: () => 1_700_000_000_000 });
    await c.obtainPass('ts');
    await c.chat({ guest: 'g', chapter: 'c', history: [], input: '你好', flags: ['a_b'] });
    expect(seen[0].flags).toEqual(['a_b']);
  });
});

describe('flagsForDream：送出時衍生起始譜系與目前譜系的旗標', () => {
  const L = (id, rank, learned) => (learned === undefined ? { id, rank } : { id, rank, learned });
  it('lin_start_<起點>、lin_now_<目前> 排在最前面，其餘照舊排序', () => {
    const s = { flags: { b_2: true, a_1: true }, lineage: L('dream', 6, [{ id: 'trace', from: 9, to: 7 }, { id: 'dream', from: 6, to: 6 }]) };
    expect(flagsForDream(s)).toEqual(['lin_start_trace', 'lin_now_dream', 'a_1', 'b_2']);
  });
  it('只走一條譜系：起點與目前相同，兩個旗標都送；沒有 learned 的舊狀態起點＝目前', () => {
    expect(flagsForDream({ flags: {}, lineage: L('trace', 9, [{ id: 'trace', from: 9, to: 9 }]) })).toEqual(['lin_start_trace', 'lin_now_trace']);
    expect(flagsForDream({ flags: { x: true }, lineage: L('trace', 7) })).toEqual(['lin_start_trace', 'lin_now_trace', 'x']);
  });
  it('還沒有譜系：不衍生；learned 是 null 時只送目前譜系', () => {
    expect(flagsForDream({ flags: { x: true }, lineage: null })).toEqual(['x']);
    expect(flagsForDream({ flags: { x: true }, lineage: L('trace', 9, null) })).toEqual(['lin_now_trace', 'x']);
  });
  it('同時只帶一個 lin_now_*：存檔旗標裡同名的一律不送（以衍生的為準）', () => {
    const s = { flags: { lin_now_abacus: true, lin_start_dream: true, lin_nowhere: true, z: true }, lineage: L('trace', 9, [{ id: 'trace', from: 9, to: 9 }]) };
    const out = flagsForDream(s);
    expect(out).toEqual(['lin_start_trace', 'lin_now_trace', 'lin_nowhere', 'z']);
    expect(out.filter((f) => f.startsWith('lin_now_'))).toEqual(['lin_now_trace']);
    expect(out.filter((f) => f.startsWith('lin_start_'))).toEqual(['lin_start_trace']);
  });
  it('超過上限時衍生的旗標不會被截掉；總數與位元組仍在上限內', () => {
    const flags = Object.fromEntries(Array.from({ length: MAX_DREAM_FLAGS + 50 }, (_, i) => [`f${String(i).padStart(4, '0')}`, true]));
    const out = flagsForDream({ flags, lineage: L('dream', 9, [{ id: 'dream', from: 9, to: 9 }]) });
    expect(out.slice(0, 2)).toEqual(['lin_start_dream', 'lin_now_dream']);
    expect(out).toHaveLength(MAX_DREAM_FLAGS);
    const long = Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`${'x'.repeat(58)}${String(i).padStart(4, '0')}`, true]));
    const out2 = flagsForDream({ flags: long, lineage: L('trace', 9) });
    expect(out2.slice(0, 2)).toEqual(['lin_start_trace', 'lin_now_trace']);
    expect(JSON.stringify(out2).length).toBeLessThanOrEqual(MAX_DREAM_FLAGS_BYTES);
  });
  it('名稱不合法的譜系 id 不送；不修改輸入', () => {
    expect(flagsForDream({ flags: {}, lineage: L('Bad-Id', 9) })).toEqual([]);
    const s = Object.freeze({ flags: Object.freeze({ a: true }), lineage: Object.freeze(L('trace', 9)) });
    expect(flagsForDream(s)).toEqual(['lin_start_trace', 'lin_now_trace', 'a']);
  });
});

describe('衍生旗標的保留名稱：validate 與 flagsForDream 共用同一份規則', () => {
  it('LINEAGE_FLAG_RE 只認 lin_start_、lin_now_ 開頭', async () => {
    const { LINEAGE_FLAG_RE } = await import('../../web/src/core/lineage.js');
    expect(['lin_start_trace', 'lin_now_x'].every((f) => LINEAGE_FLAG_RE.test(f))).toBe(true);
    expect(['lin_nowhere', 'berlin_now_x', 'lin_startx'].some((f) => LINEAGE_FLAG_RE.test(f))).toBe(false);
  });
});
