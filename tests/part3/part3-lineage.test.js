// 自動產生的檔案，不要直接修改。
import { test, beforeAll as before, afterAll as after, vi } from 'vitest';
vi.setConfig({ testTimeout: 900_000, hookTimeout: 900_000 });
const diag = (m) => { if (process.env.P3_BAL_LOG === '1') console.log(m); };
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const pub = here;
const imp = (p) => import(pathToFileURL(join(pub, p)).href);
let out; let data; let core;

before(async () => {
  out = join(here, 'web', 'data');
  const { loadBundle } = await imp('tools/lib/bundle.mjs');
  const r = loadBundle(out);
  assert.deepEqual(r.errors, []);
  data = r.bundle;
  core = { ...(await imp('web/src/core/stats.js')), ...(await imp('web/src/core/effects.js')), ...(await imp('web/src/core/state.js')), ...(await imp('web/src/core/conditions.js')), ...(await imp('web/src/core/lineage.js')) };
});

const R4 = ['blank_draft', 'lamp_wick', 'dawn_oath'];
const KEY4 = { trace: 'stand_in_badge', dream: 'shared_pillow', abacus: 'glass_lens' };
const R3 = ['stone_dust', 'bell_rope_fiber', 'night_oath'];
const KEY3 = { trace: 'maze_thread', dream: 'sleep_seal', abacus: 'ledger_page' };

const p2End = (p2) => (p2 === 'trace'
  ? { id: 'trace', rank: 5, learned: [{ id: 'trace', from: 9, to: 5 }] }
  : { id: p2, rank: 5, learned: [{ id: 'trace', from: 9, to: 7 }, { id: p2, from: 6, to: 5 }] });

function drink(p2, p3, { r4 = {}, r3 = {} } = {}) {
  let s = { flags: {}, items: {}, resonance: r4, collapse: 0, promotions: [], chapter: 'p3_chapter4', lineage: p2End(p2) };
  s = { ...s, items: Object.fromEntries([...R4, KEY4[p2]].map((x) => [x, 1])) };
  s = core.applyEffect({ promote: { lineage: p2, rank: 4 } }, s, data);
  assert.equal(s.lineage.rank, 4, `${p2} 階 4 沒喝成：${JSON.stringify(s.pending)}`);
  s = { ...s, chapter: 'p3_chapter7', pending: [], resonance: r3, items: Object.fromEntries([...R3, KEY3[p3]].map((x) => [x, 1])) };
  s = core.applyEffect({ promote: { lineage: p3, rank: 3, ...(p3 === p2 ? {} : { weave: true }) } }, s, data);
  assert.equal(s.lineage.rank, 3, `${p2}→${p3} 階 3 沒喝成：${JSON.stringify(s.pending)}`);
  assert.equal(s.lineage.id, p3);
  return s;
}

const EXPECTED = {
  'trace→trace': ['alias', 'falsify', 'maze', 'mirror', 'shadow', 'trace', 'voice'],
  'trace→dream': ['alias', 'falsify', 'mirror', 'shadow', 'trace', 'voice'],
  'trace→abacus': ['alias', 'falsify', 'mirror', 'shadow', 'trace', 'voice'],
  'dream→trace': ['dreamcraft', 'dreamroad', 'mass_sleep', 'maze', 'shadow', 'trace', 'voice'],
  'dream→dream': ['dreamcraft', 'dreamroad', 'mass_sleep', 'shadow', 'trace', 'voice'],
  'dream→abacus': ['dreamcraft', 'dreamroad', 'mass_sleep', 'shadow', 'trace', 'voice'],
  'abacus→trace': ['engine', 'maze', 'shadow', 'trace', 'voice'],
  'abacus→dream': ['engine', 'shadow', 'trace', 'voice'],
  'abacus→abacus': ['engine', 'shadow', 'trace', 'voice'],
};

test('9 種交織組合的探索標籤（手寫預期）', () => {
  for (const [k, want] of Object.entries(EXPECTED)) {
    const [p2, p3] = k.split('→');
    const s = drink(p2, p3);
    assert.deepEqual(core.lineageFieldTags(s, data), want, k);
  }
});

test('階 3 交織成算籌師沒有 engine；階 3 交織成入夢者沒有 dreamroad、mass_sleep', () => {
  for (const p2 of ['trace', 'dream']) assert.ok(!core.lineageFieldTags(drink(p2, 'abacus'), data).includes('engine'), `${p2}→abacus`);
  for (const p2 of ['trace', 'abacus']) {
    const tags = core.lineageFieldTags(drink(p2, 'dream'), data);
    assert.ok(!tags.includes('dreamroad') && !tags.includes('mass_sleep'), `${p2}→dream：${tags}`);
  }
});

test('learned 合法；交織保留前面的段、新譜系從階 3 起算', () => {
  const s = drink('dream', 'trace');
  assert.deepEqual(s.lineage.learned, [{ id: 'trace', from: 9, to: 7 }, { id: 'dream', from: 6, to: 4 }, { id: 'trace', from: 3, to: 3 }]);
  assert.ok(core.isLearnedValid(s.lineage));
  assert.deepEqual(drink('abacus', 'abacus').lineage.learned, [{ id: 'trace', from: 9, to: 7 }, { id: 'abacus', from: 6, to: 3 }]);
});

test('promoted_forced: 4／3 交織以後只看階位；兩次硬喝的崩解合計 85', () => {
  for (const [p2, p3] of [['trace', 'dream'], ['abacus', 'trace'], ['dream', 'dream']]) {
    const s = drink(p2, p3);
    assert.equal(core.evalCondition({ promoted_forced: 4 }, s, data), true, `${p2}→${p3}`);
    assert.equal(core.evalCondition({ promoted_forced: 3 }, s, data), true, `${p2}→${p3}`);
    assert.equal(s.collapse, 85);
    assert.deepEqual(s.promotions.map((p) => [p.lineage, p.rank, p.forced]), [[p2, 4, true], [p3, 3, true]]);
  }
});

test('階 4 不能交織（weave_at 只有讀痕者的 6 和三條的 3）', () => {
  const s0 = { flags: {}, items: Object.fromEntries([...R4, KEY4.dream].map((x) => [x, 1])), resonance: {}, collapse: 0, promotions: [], lineage: p2End('trace') };
  const s = core.applyEffect({ promote: { lineage: 'dream', rank: 4, weave: true } }, s0, data);
  assert.equal(s.lineage.id, 'trace');
  assert.equal(s.pending.at(-1)?.type, 'promote_failed');
});

test('第六章隊友的階位、西奧的資料', () => {
  const lin = (id) => data.lineages.find((l) => l.id === id);
  assert.ok(lin('watch').ranks.some((r) => r.rank === 5 && r.name === '城牆'));
  assert.ok(lin('archive').ranks.some((r) => r.rank === 7 && r.name === '標本師'));
  assert.ok(lin('forge').ranks.some((r) => r.rank === 6 && r.name === '蒸汽術士'));
  const theo = data.characters.find((c) => c.id === 'theo');
  assert.deepEqual(theo.lineage, { id: 'trace', rank: 5 });
  for (const sk of ['stop_hand', 'retime']) assert.ok(theo.skills.includes(sk));
  const defs = theo.skills.map((id) => data.skills.find((x) => x.id === id));
  defs.forEach((x, i) => assert.ok(x, `西奧的技能「${theo.skills[i]}」不存在`));
  const free = defs.filter((x) => !x.cost || Object.values(x.cost).every((v) => !v));
  assert.ok(free.length >= 1, '西奧至少要有一招不花資源的技能');
});

const TR = (n) => ({ clue_found: n });
test('共鳴門檻（手寫：階 4 是 16、階 3 是 13）與硬喝崩解（階 4 +40、階 3 +45）分別實際走過', () => {
  const calm = drink('trace', 'trace', { r4: TR(16), r3: TR(13) });
  assert.deepEqual(calm.promotions.map((p) => p.forced), [false, false]);
  assert.equal(calm.collapse, 0);
  const edge = drink('trace', 'trace', { r4: TR(15), r3: TR(12) });
  assert.deepEqual(edge.promotions.map((p) => p.forced), [true, true]);
  const only4 = drink('trace', 'trace', { r3: TR(13) });
  assert.equal(only4.collapse, 40, '只有階 4 硬喝：+40');
  const only3 = drink('trace', 'trace', { r4: TR(16) });
  assert.equal(only3.collapse, 45, '只有階 3 硬喝：+45');

  const mixed = drink('trace', 'abacus', { r4: TR(16) });
  assert.equal(core.evalCondition({ promoted_forced: 4 }, mixed, data), false);
  assert.equal(core.evalCondition({ promoted_forced: 3 }, mixed, data), true);
});

test('少了 dawn_oath／night_oath喝不成', () => {
  const base = { flags: {}, resonance: {}, collapse: 0, promotions: [], lineage: p2End('trace') };
  const s4 = core.applyEffect({ promote: { lineage: 'trace', rank: 4 } }, { ...base, items: Object.fromEntries(['blank_draft', 'lamp_wick', KEY4.trace].map((x) => [x, 1])) }, data);
  assert.equal(s4.lineage.rank, 5);
  const at4 = drink('trace', 'trace');
  const s3 = core.applyEffect({ promote: { lineage: 'trace', rank: 3 } }, { ...at4, lineage: { id: 'trace', rank: 4, learned: [{ id: 'trace', from: 9, to: 4 }] }, items: Object.fromEntries(['stone_dust', 'bell_rope_fiber', KEY3.trace].map((x) => [x, 1])) }, data);
  assert.equal(s3.lineage.rank, 4);
});

const RANKS = {
  trace: { 4: ['頂替者', ['alias'], ['stand_in'], 16, 40, [...R4, 'stand_in_badge']], 3: ['引路人', ['maze'], ['astray'], 13, 45, [...R3, 'maze_thread']] },
  dream: { 4: ['共夢者', ['mass_sleep'], ['shared_dream'], 16, 40, [...R4, 'shared_pillow']], 3: ['護眠人', [], ['dream_ward'], 13, 45, [...R3, 'sleep_seal']] },
  abacus: { 4: ['演算之眼', [], ['omniscience'], 16, 40, [...R4, 'glass_lens']], 3: ['因果簿記官', [], ['ledger'], 13, 45, [...R3, 'ledger_page']] },
};
test('新階位的名稱、探索標籤、技能、共鳴門檻、硬喝崩解、材料（手寫預期）', () => {
  for (const [lid, ranks] of Object.entries(RANKS)) {
    for (const [rank, [name, field, skills, res, fc, mats]] of Object.entries(ranks)) {
      const r = data.lineages.find((l) => l.id === lid).ranks.find((x) => x.rank === Number(rank));
      assert.equal(r.name, name, `${lid} ${rank}`);
      assert.deepEqual(r.field, field, `${lid} ${rank}`);
      assert.deepEqual(r.skills, skills, `${lid} ${rank}`);
      assert.equal(r.potion.resonance, res, `${lid} ${rank}`);
      assert.equal(r.potion.forced_collapse, fc, `${lid} ${rank}`);
      assert.deepEqual(r.potion.materials.map((m) => [m.item, m.count]).sort(), mats.map((m) => [m, 1]).sort(), `${lid} ${rank}`);
    }
  }
  for (const [lid, rank, name, skill] of [['watch', 5, '城牆', 'guard_ward'], ['archive', 7, '標本師', 'freeze_frame'], ['forge', 6, '蒸汽術士', 'steam_burst']]) {
    const r = data.lineages.find((l) => l.id === lid).ranks.find((x) => x.rank === rank);
    assert.equal(r.name, name); assert.deepEqual(r.skills, [skill]);
  }
});

test('新技能的目標與關鍵積木（手寫預期）', () => {
  const sk = (id) => data.skills.find((x) => x.id === id);
  const has = (id, pred) => sk(id).effects.some(pred);
  assert.equal(sk('stand_in').target, 'ally_other');
  assert.ok(has('stand_in', (e) => e.type === 'status' && e.status === 'guard' && !e.on && e.turns >= 2), '【頂名】給隊友防禦中至少 2 回合');
  assert.ok(has('stand_in', (e) => e.type === 'status' && e.status === 'taunt' && e.on === 'self'), '【頂名】自己嘲諷');
  assert.equal(sk('astray').target, 'enemy_all');
  assert.ok(has('astray', (e) => e.type === 'debuff' && e.stat === 'spd') && has('astray', (e) => e.status === 'confuse'));
  assert.equal(sk('shared_dream').target, 'ally_all');
  assert.equal(sk('dream_ward').target, 'enemy_all');
  assert.ok(has('dream_ward', (e) => e.type === 'debuff') && has('dream_ward', (e) => e.type === 'buff' && e.on === 'self'));
  assert.equal(sk('omniscience').target, 'enemy');
  assert.ok(has('omniscience', (e) => e.type === 'reveal_intent'));
  assert.equal(sk('ledger').target, 'enemy');
  assert.ok(has('ledger', (e) => e.type === 'delayed_damage'), '【記帳】延後結算傷害');
  assert.equal(sk('guard_ward').target, 'ally_all');
  assert.ok(has('freeze_frame', (e) => e.status === 'bind'));
  assert.equal(sk('steam_burst').target, 'enemy_all');
  assert.ok(has('stop_hand', (e) => e.status === 'bind' && e.turns === 1));
  assert.equal(sk('retime').target, 'ally');
  assert.ok(has('retime', (e) => e.type === 'buff' && e.stat === 'spd'));
});

test('階 4 不能交織、拿別條譜系的關鍵材料喝不成（三種起點）', () => {
  for (const p2 of ['trace', 'dream', 'abacus']) {
    for (const other of ['trace', 'dream', 'abacus'].filter((x) => x !== p2)) {
      const base = { flags: {}, resonance: {}, collapse: 0, promotions: [], lineage: p2End(p2) };
      const w = core.applyEffect({ promote: { lineage: other, rank: 4, weave: true } }, { ...base, items: Object.fromEntries([...R4, KEY4[other]].map((x) => [x, 1])) }, data);
      assert.equal(w.lineage.id, p2, `${p2} 不能在階 4 交織成 ${other}`);
      const m = core.applyEffect({ promote: { lineage: p2, rank: 4 } }, { ...base, items: Object.fromEntries([...R4, KEY4[other]].map((x) => [x, 1])) }, data);
      assert.equal(m.lineage.rank, 5, `${p2} 拿 ${other} 的關鍵材料不能喝階 4`);
      assert.equal(m.pending.at(-1)?.type, 'promote_failed');
    }
  }
});

test('主角的技能（手寫預期）：交織後新譜系只算階 3 以下', () => {
  const sk = (p2, p3) => core.availableSkills('hero', drink(p2, p3), data).filter((x) => !['attack', 'guard', 'shoot'].includes(x));
  assert.deepEqual(sk('trace', 'trace').sort(), ['astray', 'false_word', 'mirror_double', 'omen', 'shadow_bind', 'shadow_swap', 'stand_in', 'whisper'].sort());
  assert.deepEqual(sk('abacus', 'dream').sort(), ['calibrate', 'dream_ward', 'form', 'omen', 'omniscience', 'shadow_bind', 'shadow_swap', 'whisper'].sort());
});

test('隊友與西奧不受主角的階 4、3 影響（手寫預期）', () => {
  const st = { ...drink('trace', 'trace'), allies: { ada: { rank: 6 } }, party: [] };
  const no = ['stand_in', 'astray', 'shared_dream', 'dream_ward', 'omniscience', 'ledger'];
  const ada = core.availableSkills('ada', st, data);
  for (const x of ['hypnosis', 'requiem', 'dream_mend', 'nightmare']) assert.ok(ada.includes(x), `艾妲 6 要有 ${x}`);
  for (const x of no) assert.ok(!ada.includes(x), `艾妲不該有 ${x}`);
  const theo = core.availableSkills('theo', st, data);
  assert.deepEqual([...theo].sort(), ['attack', 'guard', 'stop_hand', 'retime', 'omen', 'whisper', 'shadow_swap', 'shadow_bind', 'false_word', 'mirror_double'].sort());
});

const SKILLS = {
  stop_hand: {'target': 'enemy', 'cost': {'sp': 4}, 'effects': [{'type': 'status', 'status': 'bind', 'chance': 50, 'turns': 1}, {'type': 'debuff', 'stat': 'spd', 'pct': 20, 'turns': 3}]},
  retime: {'target': 'ally', 'cost': {'sp': 5}, 'effects': [{'type': 'buff', 'stat': 'spd', 'pct': 40, 'turns': 3}]},
  stand_in: {'target': 'ally_other', 'cost': {'sp': 6}, 'effects': [{'type': 'status', 'status': 'guard', 'chance': 100, 'turns': 2}, {'type': 'status', 'status': 'taunt', 'chance': 100, 'turns': 2, 'on': 'self'}, {'type': 'buff', 'stat': 'def', 'pct': 40, 'turns': 2, 'on': 'self'}]},
  shared_dream: {'target': 'ally_all', 'cost': {'sp': 12}, 'effects': [{'type': 'buff', 'stat': 'atk', 'pct': 20, 'turns': 3}, {'type': 'buff', 'stat': 'def', 'pct': 20, 'turns': 3}]},
  omniscience: {'target': 'enemy', 'cost': {'sp': 6}, 'effects': [{'type': 'reveal_intent'}, {'type': 'debuff', 'stat': 'def', 'pct': 30, 'turns': 3}, {'type': 'buff', 'stat': 'atk', 'pct': 30, 'turns': 3, 'on': 'self'}, {'type': 'buff', 'stat': 'eva', 'amount': 30, 'turns': 3, 'on': 'self'}]},
  guard_ward: {'target': 'ally_all', 'cost': {'sp': 8}, 'effects': [{'type': 'buff', 'stat': 'def', 'amount': 8, 'turns': 3}]},
  freeze_frame: {'target': 'enemy', 'cost': {'sp': 6}, 'effects': [{'type': 'status', 'status': 'bind', 'chance': 70, 'turns': 2}, {'type': 'debuff', 'stat': 'atk', 'pct': 20, 'turns': 4}, {'type': 'debuff', 'stat': 'def', 'pct': 20, 'turns': 4}]},
  steam_burst: {'target': 'enemy_all', 'cost': {'sp': 9}, 'effects': [{'type': 'damage', 'power': 75}, {'type': 'debuff', 'stat': 'def', 'pct': 15, 'turns': 2}]},
  astray: {'target': 'enemy_all', 'cost': {'sp': 12}, 'effects': [{'type': 'debuff', 'stat': 'spd', 'pct': 30, 'turns': 3}, {'type': 'status', 'status': 'confuse', 'chance': 35, 'turns': 2}]},
  dream_ward: {'target': 'enemy_all', 'cost': {'sp': 14}, 'effects': [{'type': 'debuff', 'stat': 'atk', 'pct': 25, 'turns': 3}, {'type': 'buff', 'stat': 'def', 'pct': 30, 'turns': 3, 'on': 'self'}]},
  ledger: {'target': 'enemy', 'cost': {'sp': 8}, 'effects': [{'type': 'delayed_damage', 'power': 200, 'turns': 2}]},
};
const RANK_DATA = {
  'abacus:4': {'stats': {'hp': 10, 'sp': 6, 'atk': 2, 'will': 2}, 'field_labels': {}},
  'dream:4': {'stats': {'hp': 8, 'sp': 8, 'will': 4}, 'field_labels': {'mass_sleep': '群夢'}},
  'trace:4': {'stats': {'hp': 10, 'sp': 6, 'atk': 1, 'will': 3}, 'field_labels': {'alias': '冒名'}},
  'archive:7': {'stats': {'hp': 4, 'sp': 6, 'will': 3}, 'field_labels': {'preserve': '保存'}},
  'forge:6': {'stats': {'hp': 8, 'atk': 3, 'def': 1, 'sp': 4}, 'field_labels': {'steam': '調壓'}},
  'watch:5': {'stats': {'hp': 14, 'def': 3, 'will': 2}, 'field_labels': {}},
  'abacus:3': {'stats': {'hp': 12, 'sp': 6, 'atk': 3, 'spd': 1}, 'field_labels': {}},
  'dream:3': {'stats': {'hp': 10, 'sp': 10, 'will': 4}, 'field_labels': {}},
  'trace:3': {'stats': {'hp': 12, 'sp': 8, 'spd': 1, 'will': 4}, 'field_labels': {'maze': '改道'}},
};
const THEO_BASE = {'hp': 58, 'sp': 30, 'atk': 10, 'def': 6, 'spd': 12, 'will': 14, 'eva': 6};

test('新技能的完整寫法（目標、花費、每個積木的方向、on、數值）', () => {
  for (const [id, want] of Object.entries(SKILLS)) {
    const s = data.skills.find((x) => x.id === id);
    assert.ok(s, `技能「${id}」不存在`);
    assert.deepEqual({ target: s.target, cost: s.cost, effects: s.effects }, want, id);
  }
});

test('新階位的能力值與探索標籤名稱；西奧的基礎值', () => {
  for (const [k, want] of Object.entries(RANK_DATA)) {
    const [lid, rank] = k.split(':');
    const r = data.lineages.find((l) => l.id === lid).ranks.find((x) => x.rank === Number(rank));
    assert.deepEqual({ stats: r.stats, field_labels: r.field_labels ?? {} }, want, k);
    for (const f of r.field) assert.ok(r.field_labels?.[f], `${k} 的探索標籤「${f}」沒有名稱（畫面會直接顯示 id）`);
  }
  assert.deepEqual(data.characters.find((c) => c.id === 'theo').base, THEO_BASE);
});

test('主角的能力值（手算：第二部交織成入夢者、階 3 換回讀痕者）', () => {
  const s = drink('dream', 'trace');
  const st = core.deriveStats(s, data);
  assert.deepEqual({ hp: st.hp, sp: st.sp, atk: st.atk, spd: st.spd, will: st.will }, { hp: 120, sp: 72, atk: 11, spd: 12, will: 35 });
});

test('三種定身技能的差別：【影縛】機率最高、【停擺】最便宜而且機率最低並附帶降速、【定格】2 回合，另有降攻與降防', () => {
  const sk = (id) => data.skills.find((x) => x.id === id);
  const b = (id) => sk(id).effects.find((x) => x.status === 'bind');
  assert.ok(b('shadow_bind').chance > b('freeze_frame').chance && b('freeze_frame').chance > b('stop_hand').chance, '機率：影縛 > 定格 > 停擺');
  assert.ok(sk('stop_hand').cost.sp < sk('freeze_frame').cost.sp && sk('stop_hand').cost.sp < sk('shadow_bind').cost.sp, '停擺最便宜');
  assert.ok(sk('stop_hand').effects.some((e) => e.type === 'debuff' && e.stat === 'spd'), '停擺附帶降速');
  assert.equal(b('freeze_frame').turns, 2);
  for (const stat of ['atk', 'def']) {
    const d = sk('freeze_frame').effects.find((e) => e.type === 'debuff' && e.stat === stat);
    assert.ok(d && d.turns > b('freeze_frame').turns + 1, `定格的降${stat}要比定身多撐到醒來後的第一次行動`);
  }
});
