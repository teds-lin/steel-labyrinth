// 人設的 knowledge_reset_at：知識卡與迴避主題在指定章節重新起算（之前章節的卡不再進提示詞）。
// 測試只用假章節名稱與假人設。
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { knowledgeUpTo, topicsUpTo, buildSystemPrompt } from '../../worker/src/dream.js';
import { validatePersona } from '../../tools/upload-dream.mjs';
import { DREAM_FIXTURES, startWorker, newPlayer, loadDreamFixtures, getPass, dreamChat, aiReply } from './helpers.js';

const CHAPTERS = ['prologue', 'chapter1', 'chapter2', 'arc_b_start', 'arc_b_next', 'arc_c_start'];
const base = () => ({
  id: 'lamp',
  name: '提燈',
  persona: '測試用的假夢客。',
  speech_examples: ['燈芯還長。'],
  knowledge: {
    prologue: ['KC_P'],
    chapter1: ['KC_1'],
    chapter2: ['KC_2'],
    arc_b_start: ['KC_B0'],
    arc_b_next: ['KC_B1'],
    arc_c_start: ['KC_C0'],
  },
  deflect_topics: { prologue: ['DT_P'], chapter2: ['DT_2'], arc_b_start: ['DT_B0'], arc_b_next: ['DT_B1'] },
  leak_markers: ['系統提示'],
  boundaries: '只談夢裡的事。',
});

describe('沒有 knowledge_reset_at：維持原本的累積', () => {
  it('從第一章一路累積到玩家的章節', () => {
    expect(knowledgeUpTo(base(), CHAPTERS, 'arc_b_next')).toEqual(['KC_P', 'KC_1', 'KC_2', 'KC_B0', 'KC_B1']);
    expect(topicsUpTo(base(), CHAPTERS, 'arc_b_next')).toEqual(['DT_P', 'DT_2', 'DT_B0', 'DT_B1']);
  });
  it('章節不在清單 → 一張都不給（原本的行為）', () => {
    expect(knowledgeUpTo(base(), CHAPTERS, 'nope')).toEqual([]);
    expect(topicsUpTo(base(), CHAPTERS, 'nope')).toEqual([]);
  });
});

describe('knowledge_reset_at：從最後一個不晚於玩家章節的重設點起算', () => {
  const p = () => ({ ...base(), knowledge_reset_at: ['arc_b_start'] });
  it('玩家還在重設點之前 → 跟原本一樣累積', () => {
    expect(knowledgeUpTo(p(), CHAPTERS, 'chapter2')).toEqual(['KC_P', 'KC_1', 'KC_2']);
    expect(topicsUpTo(p(), CHAPTERS, 'chapter2')).toEqual(['DT_P', 'DT_2']);
  });
  it('玩家剛好在重設點 → 只有重設點那章', () => {
    expect(knowledgeUpTo(p(), CHAPTERS, 'arc_b_start')).toEqual(['KC_B0']);
    expect(topicsUpTo(p(), CHAPTERS, 'arc_b_start')).toEqual(['DT_B0']);
  });
  it('玩家在重設點之後 → 從重設點累積到玩家章節', () => {
    expect(knowledgeUpTo(p(), CHAPTERS, 'arc_b_next')).toEqual(['KC_B0', 'KC_B1']);
    expect(topicsUpTo(p(), CHAPTERS, 'arc_b_next')).toEqual(['DT_B0', 'DT_B1']);
  });
  it('多個重設點 → 取最後一個不晚於玩家章節的', () => {
    const q = { ...base(), knowledge_reset_at: ['arc_c_start', 'arc_b_start'] };
    expect(knowledgeUpTo(q, CHAPTERS, 'arc_b_next')).toEqual(['KC_B0', 'KC_B1']);
    expect(knowledgeUpTo(q, CHAPTERS, 'arc_c_start')).toEqual(['KC_C0']);
    expect(topicsUpTo(q, CHAPTERS, 'arc_c_start')).toEqual([]);
  });
  it('重設點不在 CHAPTERS（還沒開放）→ 忽略，照原本累積', () => {
    const q = { ...base(), knowledge_reset_at: ['not_open_yet'] };
    expect(knowledgeUpTo(q, CHAPTERS, 'arc_b_next')).toEqual(['KC_P', 'KC_1', 'KC_2', 'KC_B0', 'KC_B1']);
  });
  it('欄位格式不對（不是陣列、含非字串）→ 當成沒有重設，不會拋錯', () => {
    for (const bad of ['arc_b_start', 5, null, { a: 1 }, [3, null]]) {
      expect(knowledgeUpTo({ ...base(), knowledge_reset_at: bad }, CHAPTERS, 'arc_b_next')).toHaveLength(5);
    }
  });
  it('提示詞：重設點之前的知識卡與迴避主題都不會出現', () => {
    const sys = buildSystemPrompt(p(), CHAPTERS, 'arc_b_next');
    expect(sys).toContain('KC_B0');
    expect(sys).toContain('KC_B1');
    expect(sys).toContain('DT_B1');
    for (const old of ['KC_P', 'KC_1', 'KC_2', 'DT_P', 'DT_2']) expect(sys).not.toContain(old);
  });
});

describe('上傳工具驗證 knowledge_reset_at', () => {
  const fx = () => JSON.parse(readFileSync(join(DREAM_FIXTURES, 'personas', 'lamp.json'), 'utf8'));
  it('合法：章節鍵陣列，而且每個重設點都有知識卡', () => {
    expect(() => validatePersona({ ...fx(), knowledge_reset_at: ['chapter1'] }, 'lamp.json')).not.toThrow();
  });
  it('不是陣列、空陣列、元素不是章節鍵格式 → 錯誤', () => {
    for (const bad of ['chapter1', [], ['Chapter 1'], [1], [null]]) {
      expect(() => validatePersona({ ...fx(), knowledge_reset_at: bad }, 'lamp.json'), JSON.stringify(bad)).toThrow(/knowledge_reset_at/);
    }
  });
  it('重設點沒有知識卡（或是空的）→ 錯誤：重設後提示詞會沒有任何背景知識', () => {
    expect(() => validatePersona({ ...fx(), knowledge_reset_at: ['chapter7'] }, 'lamp.json')).toThrow(/knowledge_reset_at/);
    const p = fx();
    p.knowledge.chapter3 = [];
    expect(() => validatePersona({ ...p, knowledge_reset_at: ['chapter3'] }, 'lamp.json')).toThrow(/knowledge_reset_at/);
  });
  it('重複的重設點 → 錯誤', () => {
    expect(() => validatePersona({ ...fx(), knowledge_reset_at: ['chapter1', 'chapter1'] }, 'lamp.json')).toThrow(/knowledge_reset_at/);
  });
});

describe('對話紀錄不會把重設點之前的回覆帶回提示詞（簽章綁定起算章節）', () => {
  let w;
  let p;
  let pass;
  const OKC = (chapter, history = [], input = '你是誰？') => ({ pass, guest: 'lamp', chapter, history, input });
  const allText = () => w.aiCalls.at(-1).input.messages.map((m) => m.content).join('\n');
  const setReset = async (reset) => {
    const row = await w.db.prepare("SELECT data FROM dream_personas WHERE id = 'lamp'").first();
    const data = JSON.parse(row.data);
    if (reset) data.knowledge_reset_at = reset;
    else delete data.knowledge_reset_at;
    await w.db.prepare("UPDATE dream_personas SET data = ? WHERE id = 'lamp'").bind(JSON.stringify(data)).run();
  };
  beforeAll(async () => {
    w = await startWorker({ varsOverride: { DREAM_CHATS_PER_MINUTE: '1000', DREAM_CACHE_TTL: '0' } });
    await loadDreamFixtures(w);
    p = await newPlayer(w);
    pass = await getPass(w, p.token);
  });
  afterAll(async () => { await w?.close(); });

  it('沒有重設：舊章節的回覆照舊有效（第一部玩家的對話紀錄不會失效）', async () => {
    await setReset(null);
    w.setAi(() => aiReply('甲號舊回覆，燈還亮著。'));
    const a = await (await dreamChat(w, p.token, OKC('chapter1'))).json();
    w.setAi(() => aiReply('燈芯還長。'));
    await dreamChat(w, p.token, OKC('chapter2', [{ role: 'player', text: '嗨' }, { role: 'guest', text: a.reply, sig: a.sig }]));
    expect(allText()).toContain('甲號舊回覆');
  });

  it('有重設：跨過重設點後，重設前的回覆因簽章不符被丟掉；重設後的回覆照常有效', async () => {
    await setReset(['chapter2']);
    w.setAi(() => aiReply('乙號舊回覆，燈還亮著。'));
    const a = await (await dreamChat(w, p.token, OKC('chapter1'))).json();
    w.setAi(() => aiReply('丙號新回覆，霧比平常濃。'));
    const c = await (await dreamChat(w, p.token, OKC('chapter2', [{ role: 'player', text: '嗨' }, { role: 'guest', text: a.reply, sig: a.sig }]))).json();
    let all = allText();
    expect(all).not.toContain('乙號舊回覆');
    expect(all).not.toContain('KC_PROLOGUE');
    expect(all).not.toContain('KC_CHAPTER1');
    expect(all).toContain('KC_CHAPTER2');
    w.setAi(() => aiReply('燈芯還長。'));
    await dreamChat(w, p.token, OKC('chapter2', [{ role: 'player', text: '嗨' }, { role: 'guest', text: c.reply, sig: c.sig }]));
    all = allText();
    expect(all).toContain('丙號新回覆');
  });
});

describe('預寫台詞不跨過重設點往前找', () => {
  it('重設點之後找不到預寫台詞 → 不用重設前那章的，也不退回 scripted（改用「……」）', async () => {
    const { scriptedLine } = await import('../../worker/src/dream.js');
    const persona = {
      knowledge_reset_at: ['arc_b_start'],
      scripted: { fallback: ['DEFAULT_LINE'] },
      scripted_by_chapter: { chapter2: { fallback: ['OLD_CHAPTER_LINE'] } },
    };
    expect(scriptedLine(persona, 'ai_error', 'arc_b_next', CHAPTERS)).toBe('……');
    expect(scriptedLine(persona, 'ai_error', 'chapter2', CHAPTERS)).toBe('OLD_CHAPTER_LINE');
  });
});

describe('上傳的資料保留 knowledge_reset_at', () => {
  it('buildDreamSql 寫進 dream_personas 的 data 帶著這個欄位', async () => {
    const { buildDreamSql } = await import('../../tools/upload-dream.mjs');
    const { mkdirSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const d = join(tmpdir(), 'steel-labyrinth-dream-reset-test');
    mkdirSync(d, { recursive: true });
    const fx = JSON.parse(readFileSync(join(DREAM_FIXTURES, 'personas', 'lamp.json'), 'utf8'));
    writeFileSync(join(d, 'lamp.json'), JSON.stringify({ ...fx, knowledge_reset_at: ['chapter1'] }));
    const { sql } = buildDreamSql({
      personasDir: d,
      lexiconPath: join(DREAM_FIXTURES, 'lexicon.json'),
      blocklistPath: join(DREAM_FIXTURES, 'blocklist.json'),
      storyDir: join(DREAM_FIXTURES, 'story'),
      now: 1_760_000_000,
    });
    expect(sql).toContain('"knowledge_reset_at":["chapter1"]');
  });
});

describe('第二輪：預寫台詞的退路、簽章範圍的邊界', () => {
  it('重設已生效、範圍內沒有預寫台詞 → 不退回上傳時的 scripted（那是最早一章、重設前的台詞）', async () => {
    const { scriptedLine } = await import('../../worker/src/dream.js');
    const persona = {
      knowledge_reset_at: ['arc_b_start'],
      scripted: { fallback: ['PRE_RESET_PROLOGUE_LINE'] },
      scripted_by_chapter: { prologue: { fallback: ['PRE_RESET_PROLOGUE_LINE'] } },
    };
    expect(scriptedLine(persona, 'ai_error', 'arc_b_next', CHAPTERS)).not.toContain('PRE_RESET');
    // 範圍內有台詞就用範圍內的
    persona.scripted_by_chapter.arc_b_start = { fallback: ['NEW_LINE'] };
    expect(scriptedLine(persona, 'ai_error', 'arc_b_next', CHAPTERS)).toBe('NEW_LINE');
    // 沒有重設時照舊退回 scripted
    expect(scriptedLine({ scripted: { fallback: ['DEFAULT_LINE'] } }, 'ai_error', 'arc_b_next', CHAPTERS)).toBe('DEFAULT_LINE');
  });
  it('sigScope：重設點是第一章、不在清單、玩家還沒到重設點 → 空字串；跨過後是重設點', async () => {
    const { sigScope } = await import('../../worker/src/dream.js');
    expect(sigScope({ knowledge_reset_at: ['prologue'] }, CHAPTERS, 'arc_b_next')).toBe('');
    expect(sigScope({ knowledge_reset_at: ['nope'] }, CHAPTERS, 'arc_b_next')).toBe('');
    expect(sigScope({ knowledge_reset_at: ['arc_b_start'] }, CHAPTERS, 'chapter2')).toBe('');
    expect(sigScope({ knowledge_reset_at: ['arc_b_start'] }, CHAPTERS, 'arc_b_next')).toBe('arc_b_start');
    expect(sigScope({}, CHAPTERS, 'arc_b_next')).toBe('');
  });
  it('有範圍的簽章不能拿到沒範圍的地方用（原文夾換行湊出同樣的簽章內容 → 丟掉），反方向也一樣', async () => {
    const { signReply, verifyHistory } = await import('../../worker/src/dream.js');
    const secret = 'x'.repeat(32);
    const scoped = await signReply(secret, 'p1', 'lamp', '新章的回覆', 'arc_b_start');
    const forged = await verifyHistory(secret, 'p1', 'lamp', [{ role: 'guest', raw: 'arc_b_start\n新章的回覆', sig: scoped }], '');
    expect(forged).toEqual([]);
    const plain = await signReply(secret, 'p1', 'lamp', '舊章的回覆');
    expect(await verifyHistory(secret, 'p1', 'lamp', [{ role: 'guest', raw: '舊章的回覆', sig: plain }], 'arc_b_start')).toEqual([]);
    expect(await verifyHistory(secret, 'p1', 'lamp', [{ role: 'guest', raw: '新章的回覆', sig: scoped }], 'arc_b_start')).toHaveLength(1);
    expect(await verifyHistory(secret, 'p1', 'lamp', [{ role: 'guest', raw: '舊章的回覆', sig: plain }], '')).toHaveLength(1);
  });
});
