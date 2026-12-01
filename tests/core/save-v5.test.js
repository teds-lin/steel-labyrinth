// 存檔 v5：lineage.learned（每一段譜系的階位範圍）、allies（隊友的階位）、playtime_base（計時起點）；v4→v5 遷移、讀檔驗證。
import { describe, it, expect } from 'vitest';
import { CURRENT_VERSION, serialize, deserialize, migrations, sanitizeLoadedState, createStorage } from '../../web/src/core/save.js';
import { newGame } from '../../web/src/core/state.js';
import { applyEffects } from '../../web/src/core/effects.js';

const manifest = { chapters: ['chapter1', 'chapter2'], start: { map: 'attic', spawn: 'default' } };
const maps = [{ id: 'attic', name: '閣樓', tiles: ['....', '....'], legend: { '.': 'floor' }, spawns: [{ id: 'default', x: 1, y: 1, dir: 'down' }] }];
const data = {
  manifest, maps, tiles: [{ id: 'floor', solid: false }],
  lineages: [
    { id: 'lin_a', source: 'src_x', ranks: [{ rank: 9, name: '甲' }, { rank: 8, name: '乙' }, { rank: 7, name: '丙' }, { rank: 6, name: '丁' }] },
    { id: 'lin_b', source: 'src_x', ranks: [{ rank: 9, name: '子' }, { rank: 8, name: '丑' }, { rank: 7, name: '寅' }, { rank: 6, name: '卯' }] },
    { id: 'lin_c', source: 'src_y', ranks: [{ rank: 9, name: '天' }, { rank: 8, name: '地' }, { rank: 7, name: '玄' }, { rank: 6, name: '黃' }] },
  ],
  characters: [
    { id: 'hero', name: '{name}', base: { hp: 60, sp: 20, atk: 10, def: 6, spd: 10, will: 10, eva: 5 }, skills: [] },
    { id: 'ally_a', name: '隊友甲', lineage: { id: 'lin_b', rank: 8 }, base: { hp: 50, sp: 30, atk: 7, def: 5, spd: 12, will: 14, eva: 5 }, skills: [] },
    { id: 'ally_b', name: '隊友乙', lineage: { id: 'lin_c', rank: 7 }, base: { hp: 70, sp: 20, atk: 9, def: 9, spd: 8, will: 10, eva: 3 }, skills: [] },
  ],
  story: [{ id: 'chapter1' }, { id: 'chapter2' }],
};
const game = (over = {}) => ({ ...newGame({ name: '艾琳', manifest, maps }), ...over });
const v4Save = (over = {}) => {
  const { allies, playtime_base: _p, ...rest } = game();
  return { ...rest, schema_version: 4, ...over };
};
const learnedOf = (id, rank) => [{ id, from: 9, to: rank }];

describe('存檔 v5：遷移', () => {
  it('目前版本是 5', () => {
    expect(CURRENT_VERSION).toBe(5);
  });

  it('migrations[4]：補 lineage.learned＝[{ id, from: 9, to: rank }]、allies＝{}、playtime_base＝0，不修改輸入', () => {
    const v4 = v4Save({ lineage: { id: 'lin_a', rank: 7 } });
    const snapshot = structuredClone(v4);
    const v5 = migrations[4](v4);
    expect(v5.schema_version).toBe(5);
    expect(v5.lineage).toEqual({ id: 'lin_a', rank: 7, learned: learnedOf('lin_a', 7) });
    expect(v5.allies).toEqual({});
    expect(v5.playtime_base).toBe(0);
    expect(v4).toEqual(snapshot);
  });

  it('還沒有譜系（lineage: null）的 v4 遷移後仍是 null；v4 誤帶的 allies／playtime_base 一律丟掉', () => {
    const v5 = deserialize(JSON.stringify(v4Save({ allies: 'x', playtime_base: -3 })));
    expect(v5.lineage).toBeNull();
    expect(v5.allies).toEqual({});
    expect(v5.playtime_base).toBe(0);
  });

  it('v4 的 lineage 一律改寫成單一段：誤帶的 learned 與多餘欄位都丟掉', () => {
    const v5 = deserialize(JSON.stringify(v4Save({ lineage: { id: 'lin_a', rank: 7, name: '甲七', learned: [{ id: 'lin_c', from: 9, to: 8 }, { id: 'lin_a', from: 7, to: 7 }] } })));
    expect(v5.lineage).toEqual({ id: 'lin_a', rank: 7, learned: learnedOf('lin_a', 7) });
  });

  it('v1（M1 格式）一路遷移到 v5', () => {
    const { party, ammo, pending, dream_return: _d, promotions, ending, allies, playtime_base: _p, ...v1 } = game();
    const loaded = deserialize(JSON.stringify({ ...v1, schema_version: 1 }));
    expect(loaded).toMatchObject({ schema_version: 5, allies: {}, playtime_base: 0 });
  });
});

describe('存檔 v5：新遊戲與 serialize', () => {
  it('newGame 帶 allies: {}、playtime_base: 0', () => {
    expect(game()).toMatchObject({ allies: {}, playtime_base: 0, lineage: null });
  });

  it('來回轉換保留 learned、allies、playtime_base', () => {
    const s = game({
      lineage: { id: 'lin_b', rank: 6, learned: [{ id: 'lin_a', from: 9, to: 7 }, { id: 'lin_b', from: 6, to: 6 }] },
      allies: { ally_a: { rank: 7 } }, playtime_s: 500, playtime_base: 120,
    });
    expect(deserialize(serialize(s))).toEqual({ ...s, schema_version: 5 });
  });

  it('serialize：舊程式建立的 state（沒有 allies／playtime_base／learned）補成預設值', () => {
    const { allies, playtime_base: _p, ...old } = game({ lineage: { id: 'lin_a', rank: 8 } });
    const out = JSON.parse(serialize(old));
    expect(out.allies).toEqual({});
    expect(out.playtime_base).toBe(0);
    expect(out.lineage.learned).toEqual(learnedOf('lin_a', 8));
  });
});

describe('存檔 v5：不合法的 learned 不會被悄悄改寫（程式錯誤要被讀檔擋下，不能把交織紀錄弄丟）', () => {
  it('serialize 照原樣寫出不合法的 learned，讀回來時被拒絕', () => {
    const s = game({ lineage: { id: 'lin_b', rank: 6, learned: [{ id: 'lin_a', from: 9, to: 7 }, { id: 'lin_b', from: 5, to: 5 }] } });
    const out = JSON.parse(serialize(s));
    expect(out.lineage.learned).toEqual(s.lineage.learned);
    expect(() => deserialize(JSON.stringify(out))).toThrow(expect.objectContaining({ code: 'corrupt' }));
  });
});

describe('存檔 v5：寫入前先確認讀得回來', () => {
  const memory = () => {
    const m = new Map();
    return { m, backend: { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) } };
  };
  const bad = () => game({ lineage: { id: 'lin_b', rank: 6, learned: [{ id: 'lin_a', from: 9, to: 7 }, { id: 'lin_b', from: 5, to: 5 }] } });

  it('壞的 state 存檔失敗（corrupt），原本正常的存檔不會被蓋掉', () => {
    const { m, backend } = memory();
    const st = createStorage(backend);
    expect(st.save(1, game()).ok).toBe(true);
    const before = [...m.values()][0];
    expect(st.save(1, bad())).toMatchObject({ ok: false, code: 'corrupt' });
    expect([...m.values()][0]).toBe(before);
  });

  it('自動存檔也一樣', () => {
    const { m, backend } = memory();
    const st = createStorage(backend);
    expect(st.saveAuto(bad(), { battle: 'enc' })).toMatchObject({ ok: false, code: 'corrupt' });
    expect(m.size).toBe(0);
  });
});

describe('存檔 v5：格式驗證（deserialize）', () => {
  const bad = (over) => () => deserialize(JSON.stringify({ ...game(), schema_version: 5, ...over }));
  it.each([
    ['learned 不是陣列', { lineage: { id: 'lin_a', rank: 9, learned: 'x' } }],
    ['learned 是空陣列', { lineage: { id: 'lin_a', rank: 9, learned: [] } }],
    ['缺 learned', { lineage: { id: 'lin_a', rank: 9 } }],
    ['段的 from < to', { lineage: { id: 'lin_a', rank: 9, learned: [{ id: 'lin_a', from: 8, to: 9 }] } }],
    ['段與段不相接', { lineage: { id: 'lin_b', rank: 6, learned: [{ id: 'lin_a', from: 9, to: 7 }, { id: 'lin_b', from: 5, to: 5 }] } }],
    ['最後一段和目前譜系不一致', { lineage: { id: 'lin_b', rank: 6, learned: [{ id: 'lin_a', from: 9, to: 6 }] } }],
    ['最後一段和目前階位不一致', { lineage: { id: 'lin_a', rank: 7, learned: [{ id: 'lin_a', from: 9, to: 8 }] } }],
    ['段有多餘的欄位', { lineage: { id: 'lin_a', rank: 9, learned: [{ id: 'lin_a', from: 9, to: 9, x: 1 }] } }],
    ['第一段不是從 9 開始', { lineage: { id: 'lin_a', rank: 7, learned: [{ id: 'lin_a', from: 8, to: 7 }] } }],
    ['相鄰兩段是同一條譜系', { lineage: { id: 'lin_a', rank: 6, learned: [{ id: 'lin_a', from: 9, to: 7 }, { id: 'lin_a', from: 6, to: 6 }] } }],
    ['段的 id 是空字串', { lineage: { id: '', rank: 9, learned: [{ id: '', from: 9, to: 9 }] } }],
    ['段的 id 超過 32 字', { lineage: { id: 'a'.repeat(33), rank: 9, learned: [{ id: 'a'.repeat(33), from: 9, to: 9 }] } }],
    ['lineage 有多餘的欄位', { lineage: { id: 'lin_a', rank: 9, learned: [{ id: 'lin_a', from: 9, to: 9 }], name: 'x' } }],
    ['超過 4 段', { lineage: { id: 'lin_a', rank: 5, learned: [{ id: 'lin_a', from: 9, to: 9 }, { id: 'lin_b', from: 8, to: 8 }, { id: 'lin_a', from: 7, to: 7 }, { id: 'lin_b', from: 6, to: 6 }, { id: 'lin_a', from: 5, to: 5 }] } }],
    ['allies 超過上限', { allies: Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`a${i}`, { rank: 7 }])) }],
    ['allies 不是物件', { allies: [] }],
    ['allies 的階位不是整數', { allies: { ally_a: { rank: 'x' } } }],
    ['allies 的值有多餘的欄位', { allies: { ally_a: { rank: 7, hp: 1 } } }],
    ['playtime_base 是負數', { playtime_base: -1 }],
    ['缺 playtime_base', { playtime_base: undefined }],
  ])('%s → 拒絕（corrupt）', (_name, over) => {
    expect(bad(over)).toThrow(expect.objectContaining({ code: 'corrupt' }));
  });
});

describe('存檔 v5：讀檔驗證（sanitizeLoadedState）', () => {
  it('learned 引用不存在的譜系、或沒有開放的階位 → 拒絕（unknown_lineage）', () => {
    const r1 = sanitizeLoadedState(game({ lineage: { id: 'lin_b', rank: 6, learned: [{ id: 'nope', from: 9, to: 7 }, { id: 'lin_b', from: 6, to: 6 }] } }), data);
    expect(r1).toMatchObject({ ok: false, code: 'unknown_lineage' });
    // lin_a 沒有開放階 5
    const r2 = sanitizeLoadedState(game({ lineage: { id: 'lin_a', rank: 5, learned: [{ id: 'lin_a', from: 9, to: 5 }] } }), data);
    expect(r2).toMatchObject({ ok: false, code: 'unknown_lineage' });
  });

  it('多段 learned（同一源流的交織）讀檔通過', () => {
    const lineage = { id: 'lin_b', rank: 6, learned: [{ id: 'lin_a', from: 9, to: 7 }, { id: 'lin_b', from: 6, to: 6 }] };
    const r = sanitizeLoadedState(game({ lineage }), data);
    expect(r.ok).toBe(true);
    expect(r.state.lineage).toEqual(lineage);
  });

  it('learned 跨源流（例如 src_x 接 src_y）→ 拒絕（unknown_lineage）', () => {
    const r = sanitizeLoadedState(game({ lineage: { id: 'lin_c', rank: 7, learned: [{ id: 'lin_a', from: 9, to: 8 }, { id: 'lin_c', from: 7, to: 7 }] } }), data);
    expect(r).toMatchObject({ ok: false, code: 'unknown_lineage' });
  });

  it('交織過（多段）而譜系資料沒有寫 source → 拒絕（不會被當成同一源流）', () => {
    const noSource = { ...data, lineages: data.lineages.map(({ source, ...l }) => l) };
    const multi = sanitizeLoadedState(game({ lineage: { id: 'lin_b', rank: 6, learned: [{ id: 'lin_a', from: 9, to: 7 }, { id: 'lin_b', from: 6, to: 6 }] } }), noSource);
    expect(multi).toMatchObject({ ok: false, code: 'unknown_lineage' });
    // 只走一條譜系時不需要 source
    expect(sanitizeLoadedState(game({ lineage: { id: 'lin_a', rank: 7, learned: [{ id: 'lin_a', from: 9, to: 7 }] } }), noSource).ok).toBe(true);
  });

  it('allies 的階位比預設還弱（階位不可倒退）→ 移除那一筆並警告', () => {
    const r = sanitizeLoadedState(game({ allies: { ally_b: { rank: 9 }, ally_a: { rank: 7 } } }), data);
    expect(r.state.allies).toEqual({ ally_a: { rank: 7 } });
    expect(r.warnings.map((w) => w.code)).toContain('allies_reset');
  });

  it('allies：不存在的隊友、或該隊友譜系沒有開放的階位 → 移除那一筆並警告（不拒絕）', () => {
    const r = sanitizeLoadedState(game({ allies: { ally_a: { rank: 7 }, ghost: { rank: 7 }, hero: { rank: 5 } } }), data);
    expect(r.ok).toBe(true);
    expect(r.state.allies).toEqual({ ally_a: { rank: 7 } });
    expect(r.warnings.map((w) => w.code)).toContain('allies_reset');
    const r2 = sanitizeLoadedState(game({ allies: { ally_a: { rank: 3 } } }), data); // lin_b 沒有開放階 3
    expect(r2.state.allies).toEqual({});
  });

  it('playtime_base 大於 playtime_s → 調成 playtime_s 並警告', () => {
    const r = sanitizeLoadedState(game({ playtime_s: 100, playtime_base: 300 }), data);
    expect(r.ok).toBe(true);
    expect(r.state.playtime_base).toBe(100);
    expect(r.warnings.map((w) => w.code)).toContain('playtime_base_clamped');
  });

  it('舊程式在記憶體中建立的 state（沒有 allies／playtime_base／learned）補成預設值', () => {
    const { allies, playtime_base: _p, ...old } = game({ lineage: { id: 'lin_a', rank: 8 } });
    const r = sanitizeLoadedState(old, data);
    expect(r.ok).toBe(true);
    expect(r.state).toMatchObject({ allies: {}, playtime_base: 0, lineage: { id: 'lin_a', rank: 8, learned: learnedOf('lin_a', 8) } });
  });
});

describe('存檔 v5：會改動譜系的效果維持 learned 一致', () => {
  it('set_lineage：learned 重設成 [{ id, from: 9, to: rank }]（不論原本有沒有其他段）', () => {
    const s0 = game({ lineage: { id: 'lin_b', rank: 6, learned: [{ id: 'lin_a', from: 9, to: 7 }, { id: 'lin_b', from: 6, to: 6 }] } });
    const s1 = applyEffects([{ set_lineage: { id: 'lin_a', rank: 7 } }], s0, data);
    expect(s1.lineage).toEqual({ id: 'lin_a', rank: 7, learned: learnedOf('lin_a', 7) });
    const s2 = applyEffects([{ set_lineage: { id: 'lin_a', rank: 9 } }], game(), data);
    expect(s2.lineage).toEqual({ id: 'lin_a', rank: 9, learned: learnedOf('lin_a', 9) });
  });
});

describe('存檔 v5：晉升維持 learned 一致', () => {
  const pdata = {
    ...data,
    items: [{ id: 'moss', name: '苔' }],
    lineages: [{ id: 'lin_a', ranks: [{ rank: 9, name: '甲' }, { rank: 8, name: '乙', potion: { materials: [{ item: 'moss', count: 1 }], resonance: 0, forced_collapse: 0 } }] }],
  };
  it('同譜系晉升：最後一段的 to 變成新階位', () => {
    const s0 = game({ items: { moss: 1 }, lineage: { id: 'lin_a', rank: 9, learned: learnedOf('lin_a', 9) } });
    const s1 = applyEffects([{ promote: { lineage: 'lin_a', rank: 8 } }], s0, pdata);
    expect(s1.lineage).toEqual({ id: 'lin_a', rank: 8, learned: learnedOf('lin_a', 8) });
  });
  it('交織之後的同譜系晉升：保留前面的段，只改最後一段的 to', () => {
    const wdata = { ...pdata, lineages: [...pdata.lineages, { id: 'lin_b', ranks: [{ rank: 6, name: '寅' }, { rank: 5, name: '卯', potion: { materials: [{ item: 'moss', count: 1 }], resonance: 0, forced_collapse: 0 } }] }] };
    const s0 = game({ items: { moss: 1 }, lineage: { id: 'lin_b', rank: 6, learned: [{ id: 'lin_a', from: 9, to: 7 }, { id: 'lin_b', from: 6, to: 6 }] } });
    const s1 = applyEffects([{ promote: { lineage: 'lin_b', rank: 5 } }], s0, wdata);
    expect(s1.lineage).toEqual({ id: 'lin_b', rank: 5, learned: [{ id: 'lin_a', from: 9, to: 7 }, { id: 'lin_b', from: 6, to: 5 }] });
  });

  it('learned 不合法時晉升丟錯（程式錯誤，不悄悄重設成單一段）', () => {
    const s0 = game({ items: { moss: 1 }, lineage: { id: 'lin_a', rank: 9, learned: [{ id: 'lin_a', from: 8, to: 9 }] } });
    expect(() => applyEffects([{ promote: { lineage: 'lin_a', rank: 8 } }], s0, pdata)).toThrow(/learned/);
  });

  it('舊程式的 state（lineage 沒有 learned）晉升後也補上 learned', () => {
    const s0 = game({ items: { moss: 1 }, lineage: { id: 'lin_a', rank: 9 } });
    const s1 = applyEffects([{ promote: { lineage: 'lin_a', rank: 8 } }], s0, pdata);
    expect(s1.lineage).toEqual({ id: 'lin_a', rank: 8, learned: learnedOf('lin_a', 8) });
  });
});
