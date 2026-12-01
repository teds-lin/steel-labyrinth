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
