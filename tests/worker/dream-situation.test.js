// 人設的 knowledge_when：依客戶端送來的遊戲旗標挑選「這一刻的狀況」條件卡。
// 測試只用假章節、假旗標與假人設。
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { situationUpTo, buildSystemPrompt, parseChatBody } from '../../worker/src/dream.js';
import { validatePersona } from '../../tools/upload-dream.mjs';
import { DREAM_FIXTURES, startWorker, newPlayer, loadDreamFixtures, getPass, dreamChat, aiReply } from './helpers.js';

const CHAPTERS = ['prologue', 'chapter1', 'chapter2', 'arc_b_start', 'arc_b_next'];
const persona = () => ({
  id: 'lamp',
  name: '提燈',
  persona: '測試用的假夢客。',
  speech_examples: ['燈芯還長。'],
  knowledge: { prologue: ['KC_P'], arc_b_start: ['KC_B0'] },
  knowledge_when: {
    chapter1: [{ if: { flag: 'lamp_lit' }, text: 'SIT_LIT' }],
    arc_b_start: [
      { if: { flag: 'friend_stayed' }, text: 'SIT_STAYED' },
      { if: { not_flag: 'friend_stayed' }, text: 'SIT_LEFT' },
      { if: { all: [{ flag: 'a' }, { flag: 'b' }] }, text: 'SIT_ALL' },
      { if: { any: [{ flag: 'c' }, { flag: 'd' }] }, text: 'SIT_ANY' },
    ],
  },
  deflect_topics: {},
  leak_markers: ['系統提示'],
  boundaries: '只談夢裡的事。',
});
const F = (...xs) => new Set(xs);

describe('situationUpTo：依旗標挑選條件卡', () => {
  it('flag／not_flag／all／any 都照條件挑', () => {
    expect(situationUpTo(persona(), CHAPTERS, 'arc_b_start', F('friend_stayed'))).toEqual(['SIT_STAYED']);
    expect(situationUpTo(persona(), CHAPTERS, 'arc_b_start', F())).toEqual(['SIT_LEFT']);
    expect(situationUpTo(persona(), CHAPTERS, 'arc_b_start', F('a', 'b', 'friend_stayed'))).toEqual(['SIT_STAYED', 'SIT_ALL']);
    expect(situationUpTo(persona(), CHAPTERS, 'arc_b_start', F('a', 'friend_stayed'))).toEqual(['SIT_STAYED']);
    expect(situationUpTo(persona(), CHAPTERS, 'arc_b_start', F('d', 'friend_stayed'))).toEqual(['SIT_STAYED', 'SIT_ANY']);
  });
  it('只取到玩家的章節為止（未來章節的條件卡永遠不給）', () => {
    expect(situationUpTo(persona(), CHAPTERS, 'chapter1', F('lamp_lit', 'friend_stayed', 'a', 'b'))).toEqual(['SIT_LIT']);
    expect(situationUpTo(persona(), CHAPTERS, 'prologue', F('lamp_lit'))).toEqual([]);
  });
  it('累積範圍和知識卡相同：有重設點時，重設前的條件卡不給', () => {
    const p = { ...persona(), knowledge_reset_at: ['arc_b_start'] };
    expect(situationUpTo(p, CHAPTERS, 'arc_b_next', F('lamp_lit', 'friend_stayed'))).toEqual(['SIT_STAYED']);
    expect(situationUpTo(persona(), CHAPTERS, 'arc_b_next', F('lamp_lit', 'friend_stayed'))).toEqual(['SIT_LIT', 'SIT_STAYED']);
  });
  it('格式不對的條件或卡片 → 跳過，不拋錯', () => {
    const p = persona();
    p.knowledge_when.chapter2 = [null, 5, { text: 'NO_IF' }, { if: { flag: 'x' } }, { if: { weird: 'x' }, text: 'BAD_COND' }, { if: { flag: 'x' }, text: 7 }];
    expect(situationUpTo(p, CHAPTERS, 'chapter2', F('x'))).toEqual([]);
    expect(situationUpTo({ ...persona(), knowledge_when: 'nope' }, CHAPTERS, 'chapter2', F('x'))).toEqual([]);
  });
  it('沒有旗標參數（客戶端沒帶）→ 一張都不給；帶空集合才照條件判斷', () => {
    expect(situationUpTo(persona(), CHAPTERS, 'arc_b_start')).toEqual([]);
    expect(situationUpTo(persona(), CHAPTERS, 'arc_b_start', null)).toEqual([]);
    expect(situationUpTo(persona(), CHAPTERS, 'arc_b_start', F())).toEqual(['SIT_LEFT']);
  });
  it('巢狀邊界：9 層成立、10 層不成立（和上傳工具的上限一致）', () => {
    const nest = (n) => { let c = { flag: 'x' }; for (let i = 1; i < n; i++) c = { all: [c] }; return c; };
    const at = (n) => situationUpTo({ ...persona(), knowledge_when: { chapter2: [{ if: nest(n), text: 'N' }] } }, CHAPTERS, 'chapter2', F('x'));
    expect(at(9)).toEqual(['N']);
    expect(at(10)).toEqual([]);
    expect(() => validatePersona({ ...JSON.parse(readFileSync(join(DREAM_FIXTURES, 'personas', 'lamp.json'), 'utf8')), knowledge_when: { chapter1: [{ if: nest(9), text: '九層' }] } }, 'lamp.json')).not.toThrow();
    expect(() => validatePersona({ ...JSON.parse(readFileSync(join(DREAM_FIXTURES, 'personas', 'lamp.json'), 'utf8')), knowledge_when: { chapter1: [{ if: nest(10), text: '十層' }] } }, 'lamp.json')).toThrow(/knowledge_when/);
  });
  it('條件巢狀超過上限 → 當作不成立，不拋錯', () => {
    let c = { flag: 'x' };
    for (let i = 0; i < 20000; i++) c = { all: [c] };
    const p = { ...persona(), knowledge_when: { chapter2: [{ if: c, text: 'DEEP' }] } };
    expect(situationUpTo(p, CHAPTERS, 'chapter2', F('x'))).toEqual([]);
  });
});

describe('提示詞的「這一刻的狀況」', () => {
  it('有條件卡時多一段，並說明比十二點的話可靠；沒有就不出現這一段', () => {
    const sys = buildSystemPrompt(persona(), CHAPTERS, 'arc_b_start', F('friend_stayed'));
    expect(sys).toContain('【這一刻的狀況】');
    expect(sys).toContain('SIT_STAYED');
    expect(sys).not.toContain('SIT_LEFT');
    expect(sys).toMatch(/以這一段為準/);
    expect(sys).toMatch(/【你知道的事】/);
    expect(buildSystemPrompt(persona(), CHAPTERS, 'prologue', F())).not.toContain('【這一刻的狀況】');
  });
  it('有 knowledge_when 但客戶端沒帶 flags：提示詞和沒有 knowledge_when 的人設一字不差', () => {
    const { knowledge_when: _k, ...plain } = persona();
    expect(buildSystemPrompt(persona(), CHAPTERS, 'arc_b_start', null)).toBe(buildSystemPrompt(plain, CHAPTERS, 'arc_b_start', null));
  });
  it('沒有 knowledge_when 的人設：帶不帶 flags，提示詞都一字不差', () => {
    const { knowledge_when: _k, ...plain } = persona();
    expect(buildSystemPrompt(plain, CHAPTERS, 'arc_b_start', F('friend_stayed'))).toBe(buildSystemPrompt(plain, CHAPTERS, 'arc_b_start'));
  });
  it('照抄【這一刻的狀況】的標題或說明 → 洩漏檢查擋下', async () => {
    const { checkReply } = await import('../../worker/src/dreamcheck.js');
    const { compileLexicon } = await import('../../worker/src/lexicon.js');
    const opts = { persona: persona(), topics: [], lexicon: compileLexicon({ chars: [], words: [] }), blocklist: { terms: [], exceptions: [] } };
    expect(checkReply('【這一刻的狀況】燈今晚亮著。', opts)).toBe('leak_marker');
    expect(checkReply('這一刻的狀況是燈今晚亮著，以這一段為準。', opts)).toBe('leak_marker');
    // 不帶括號、自然說出口的「這一刻的狀況」不算洩漏（日常會說）
    expect(checkReply('照這一刻的狀況看，燈撐不過今晚。', opts)).toBe(null);
    expect(checkReply('我只能告訴你這一刻的狀況。', opts)).toBe(null);
  });
});

describe('parseChatBody：flags', () => {
  const body = (over) => ({ guest: 'lamp', chapter: 'chapter1', input: '你好', history: [], ...over });
  it('沒帶 flags → null（舊客戶端不放【這一刻的狀況】）', () => {
    expect(parseChatBody(body({}), CHAPTERS).flags).toBe(null);
    expect(parseChatBody(body({ flags: [] }), CHAPTERS).flags).toEqual(new Set());
  });
  it('只留格式正確的旗標名稱；不合格的單筆略過', () => {
    const r = parseChatBody(body({ flags: ['lamp_lit', 'enter:map', 'UPPER', 5, null, 'x'.repeat(65), 'ok_2'] }), CHAPTERS);
    expect([...r.flags].sort()).toEqual(['lamp_lit', 'ok_2']);
  });
  it('flags 不是陣列、或超過上限 → 400', () => {
    expect(() => parseChatBody(body({ flags: 'lamp_lit' }), CHAPTERS)).toThrow();
    expect(() => parseChatBody(body({ flags: Array.from({ length: 1001 }, (_, i) => `f${i}`) }), CHAPTERS)).toThrow();
  });
});

describe('上傳工具驗證 knowledge_when', () => {
  const fx = () => JSON.parse(readFileSync(join(DREAM_FIXTURES, 'personas', 'lamp.json'), 'utf8'));
  it('合法：章節 → [{ if, text }]，條件支援 flag／not_flag／all／any', () => {
    const p = { ...fx(), knowledge_when: { chapter1: [{ if: { all: [{ flag: 'a' }, { any: [{ not_flag: 'b' }, { flag: 'c' }] }] }, text: '燈還亮著。' }] } };
    expect(() => validatePersona(p, 'lamp.json')).not.toThrow();
  });
  it('格式錯誤 → 錯誤', () => {
    const bad = [
      'x',
      { Chapter1: [] },
      { chapter1: 'x' },
      { chapter1: [{ text: '沒有條件' }] },
      { chapter1: [{ if: { flag: 'a' } }] },
      { chapter1: [{ if: { flag: 'a' }, text: '' }] },
      { chapter1: [{ if: { flag: 'A B' }, text: '旗標名稱不合格' }] },
      { chapter1: [{ if: { weird: 'a' }, text: '不認得的條件' }] },
      { chapter1: [{ if: { flag: 'a', not_flag: 'b' }, text: '一個條件只能有一個鍵' }] },
      { chapter1: [{ if: { all: [] }, text: '空的 all' }] },
      { chapter1: [{ if: { flag: 'a' }, text: '多的欄位', extra: 1 }] },
    ];
    for (const kw of bad) expect(() => validatePersona({ ...fx(), knowledge_when: kw }, 'lamp.json'), JSON.stringify(kw)).toThrow(/knowledge_when/);
  });
});

describe('整合：客戶端送 flags，提示詞挑對條件卡', () => {
  let w;
  let p;
  let pass;
  const allText = () => w.aiCalls.at(-1).input.messages.map((m) => m.content).join('\n');
  beforeAll(async () => {
    w = await startWorker({ varsOverride: { DREAM_CHATS_PER_MINUTE: '1000', DREAM_CACHE_TTL: '0' } });
    await loadDreamFixtures(w);
    const row = await w.db.prepare("SELECT data FROM dream_personas WHERE id = 'lamp'").first();
    const data = JSON.parse(row.data);
    data.knowledge_when = { chapter1: [{ if: { flag: 'lamp_lit' }, text: '燈今晚是亮著的' }, { if: { not_flag: 'lamp_lit' }, text: '燈今晚是暗的' }] };
    await w.db.prepare("UPDATE dream_personas SET data = ? WHERE id = 'lamp'").bind(JSON.stringify(data)).run();
    p = await newPlayer(w);
    pass = await getPass(w, p.token);
    w.setAi(() => aiReply('燈芯還長。'));
  });
  afterAll(async () => { await w?.close(); });

  it('帶 flags 時放進對應的條件卡', async () => {
    await dreamChat(w, p.token, { pass, guest: 'lamp', chapter: 'chapter1', history: [], input: '燈怎麼樣？', flags: ['lamp_lit'] });
    expect(allText()).toContain('燈今晚是亮著的');
    expect(allText()).not.toContain('燈今晚是暗的');
  });
  it('帶空的 flags 時用 not_flag 那張', async () => {
    await dreamChat(w, p.token, { pass, guest: 'lamp', chapter: 'chapter1', history: [], input: '燈怎麼樣？', flags: [] });
    expect(allText()).toContain('燈今晚是暗的');
  });
  it('沒帶 flags（舊客戶端）時整段不出現', async () => {
    await dreamChat(w, p.token, { pass, guest: 'lamp', chapter: 'chapter1', history: [], input: '燈怎麼樣？' });
    expect(allText()).not.toContain('【這一刻的狀況】');
    expect(allText()).not.toContain('燈今晚是暗的');
  });
});
