// 自動產生的檔案，不要直接修改。
import { test, beforeAll as before, afterAll as after, vi } from 'vitest';
vi.setConfig({ testTimeout: 1_800_000, hookTimeout: 1_800_000 });
const diag = (m) => { if (process.env.P4_BAL_LOG === '1') console.log(m); };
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

const SKILLS = {
  seal_name: { target: 'enemy', cost: { sp: 8 }, effects: [{ type: 'status', status: 'silence', chance: 100, turns: 2 }] },
  mirror_back: { target: 'enemy', cost: { sp: 12 }, effects: [{ type: 'damage', power: 220 }, { type: 'debuff', stat: 'atk', pct: 30, turns: 2 }] },
  no_wake: { target: 'enemy', cost: { sp: 8 }, effects: [{ type: 'status', status: 'sleep', chance: 100, turns: 3, cancel_intent: true }] },
  last_dream: { target: 'enemy_all', cost: { sp: 16 }, effects: [{ type: 'status', status: 'sleep', chance: 60, turns: 2 }, { type: 'heal', pct: 25, on: 'self' }] },
  certainty: { target: 'ally', cost: { sp: 6 }, effects: [{ type: 'buff', stat: 'atk', pct: 80, turns: 2 }] },
  settle_ledger: { target: 'enemy', cost: { sp: 10 }, effects: [{ type: 'settle_delayed' }, { type: 'damage', fixed: 40 }] },
  unfallen: { target: 'self', cost: { sp: 8 }, effects: [{ type: 'heal', pct: 30 }, { type: 'buff', stat: 'def', pct: 50, turns: 3 }] },
  exhibit: { target: 'enemy', cost: { sp: 8 }, effects: [{ type: 'damage', power: 130 }, { type: 'debuff', stat: 'spd', pct: 25, turns: 3 }] },
  drone_call: { target: 'enemy_all', cost: { sp: 10 }, effects: [{ type: 'damage', power: 60 }, { type: 'status', status: 'taunt', chance: 100, turns: 2, on: 'self' }, { type: 'buff', stat: 'def', pct: 40, turns: 3, on: 'self' }] },
};
const ID = Object.fromEntries(Object.keys(SKILLS).map((k) => [k, k]));
const HERO_NEW = [ID.seal_name, ID.mirror_back, ID.no_wake, ID.last_dream, ID.certainty, ID.settle_ledger];

const LINS = ['trace', 'dream', 'abacus'];

const R2 = ['black_lamp_dregs', 'drowned_doorplate', 'waterline_salt'];
const KEY2 = { trace: 'worn_nameplate', dream: 'soaked_blanket', abacus: 'tide_knot_cord' };
const R1 = ['hook_rust', 'beacon_chip', 'unfinished_oath'];
const KEY1 = { trace: 'stern_splinter', dream: 'cradle_ribbon', abacus: 'stopped_tide_gauge' };
const bag = (list) => Object.fromEntries(list.map((x) => [x, 1]));

const P3_END = {
  'trace→trace': [{ id: 'trace', from: 9, to: 3 }],
  'trace→dream': [{ id: 'trace', from: 9, to: 4 }, { id: 'dream', from: 3, to: 3 }],
  'trace→abacus': [{ id: 'trace', from: 9, to: 4 }, { id: 'abacus', from: 3, to: 3 }],
  'dream→trace': [{ id: 'trace', from: 9, to: 7 }, { id: 'dream', from: 6, to: 4 }, { id: 'trace', from: 3, to: 3 }],
  'dream→dream': [{ id: 'trace', from: 9, to: 7 }, { id: 'dream', from: 6, to: 3 }],
  'dream→abacus': [{ id: 'trace', from: 9, to: 7 }, { id: 'dream', from: 6, to: 4 }, { id: 'abacus', from: 3, to: 3 }],
  'abacus→trace': [{ id: 'trace', from: 9, to: 7 }, { id: 'abacus', from: 6, to: 4 }, { id: 'trace', from: 3, to: 3 }],
  'abacus→dream': [{ id: 'trace', from: 9, to: 7 }, { id: 'abacus', from: 6, to: 4 }, { id: 'dream', from: 3, to: 3 }],
  'abacus→abacus': [{ id: 'trace', from: 9, to: 7 }, { id: 'abacus', from: 6, to: 3 }],
};
const curOf = (k) => k.split('→')[1];

const TAGS3 = {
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

const TAGS2 = {
  'trace→trace': ['alias', 'falsify', 'maze', 'mirror', 'shadow', 'trace', 'truename', 'voice'],
  'trace→dream': ['alias', 'falsify', 'mirror', 'shadow', 'trace', 'voice'],
  'trace→abacus': ['alias', 'falsify', 'mirror', 'shadow', 'trace', 'voice'],
  'dream→trace': ['dreamcraft', 'dreamroad', 'mass_sleep', 'maze', 'shadow', 'trace', 'truename', 'voice'],
  'dream→dream': ['dreamcraft', 'dreamroad', 'mass_sleep', 'shadow', 'trace', 'voice'],
  'dream→abacus': ['dreamcraft', 'dreamroad', 'mass_sleep', 'shadow', 'trace', 'voice'],
  'abacus→trace': ['engine', 'maze', 'shadow', 'trace', 'truename', 'voice'],
  'abacus→dream': ['engine', 'shadow', 'trace', 'voice'],
  'abacus→abacus': ['engine', 'shadow', 'trace', 'voice'],
};

const TAGS1 = {
  'trace→trace': ['alias', 'falsify', 'maze', 'mirror', 'shadow', 'trace', 'truename', 'voice'],
  'trace→dream': ['alias', 'falsify', 'mirror', 'shadow', 'trace', 'voice'],
  'trace→abacus': ['alias', 'falsify', 'mirror', 'shadow', 'trace', 'voice'],
  'dream→trace': ['dreamcraft', 'dreamroad', 'mass_sleep', 'maze', 'shadow', 'trace', 'truename', 'voice'],
  'dream→dream': ['dreamcraft', 'dreamroad', 'mass_sleep', 'shadow', 'trace', 'voice'],
  'dream→abacus': ['dreamcraft', 'dreamroad', 'mass_sleep', 'shadow', 'trace', 'voice'],
  'abacus→trace': ['engine', 'maze', 'shadow', 'trace', 'truename', 'voice'],
  'abacus→dream': ['engine', 'shadow', 'trace', 'voice'],
  'abacus→abacus': ['engine', 'shadow', 'trace', 'voice'],
};

function p3End(k, { p3Forced = [false, false] } = {}) {
  const learned = structuredClone(P3_END[k]);
  const cur = curOf(k);
  const p3Lin4 = learned.length >= 2 && learned.at(-1).from === 3 ? learned.at(-2).id : cur;
  return {
    flags: {}, items: {}, resonance: {}, collapse: 0, chapter: 'p4_prologue', allies: {}, party: [],
    lineage: { id: cur, rank: 3, learned },
    promotions: [{ lineage: p3Lin4, rank: 4, forced: p3Forced[0], chapter: 'p3_chapter4' }, { lineage: cur, rank: 3, forced: p3Forced[1], chapter: 'p3_chapter7' }],
  };
}

function drink(k, { r2 = {}, r1 = {}, upTo = 1, p3Forced } = {}) {
  const cur = curOf(k);
  let s = { ...p3End(k, { p3Forced }), chapter: 'p4_chapter4', resonance: r2, items: bag([...R2, KEY2[cur]]) };
  s = core.applyEffect({ promote: { lineage: cur, rank: 2 } }, s, data);
  assert.equal(s.lineage.rank, 2, `${k} 階 2 沒喝成：${JSON.stringify(s.pending)}`);
  assert.deepEqual(s.items, {}, `${k} 階 2 的材料要全部用掉`);
  if (upTo === 2) return s;
  s = { ...s, chapter: 'p4_chapter7', pending: [], resonance: r1, items: bag([...R1, KEY1[cur]]) };
  s = core.applyEffect({ promote: { lineage: cur, rank: 1 } }, s, data);
  assert.equal(s.lineage.rank, 1, `${k} 階 1 沒喝成：${JSON.stringify(s.pending)}`);
  assert.equal(s.lineage.id, cur);
  return s;
}
const rankOf = (lid, rank) => data.lineages.find((l) => l.id === lid).ranks.find((x) => x.rank === rank);

test('九種交織紀錄的探索標籤：階 3、階 2、階 1（手寫預期；lineageFieldTags 與 availableFieldTags 都比）', () => {
  for (const k of Object.keys(P3_END)) {
    const s3 = p3End(k);
    assert.ok(core.isLearnedValid(s3.lineage), `${k} 的第三部紀錄不合法`);
    assert.deepEqual(core.lineageFieldTags(s3, data), TAGS3[k], `${k} 階 3`);
    const s2 = drink(k, { upTo: 2 });
    assert.deepEqual(core.lineageFieldTags(s2, data), TAGS2[k], `${k} 階 2`);
    assert.deepEqual(core.availableFieldTags(s2, data), TAGS2[k], `${k} 階 2（availableFieldTags）`);
    const s1 = drink(k);
    assert.deepEqual(core.lineageFieldTags(s1, data), TAGS1[k], `${k} 階 1`);
    assert.deepEqual(core.availableFieldTags(s1, data), TAGS1[k], `${k} 階 1（availableFieldTags）`);
  }
});

test('truename：只有階 3 以後是讀痕者的人有（階 2 起）；第三部交織出去的讀痕者、入夢者、算籌師都沒有', () => {
  const withTn = ['trace→trace', 'dream→trace', 'abacus→trace'];
  for (const k of Object.keys(P3_END)) {
    assert.ok(!core.availableFieldTags(p3End(k), data).includes('truename'), `${k} 階 3 不該有 truename`);
    for (const upTo of [2, 1]) {
      const has = core.availableFieldTags(drink(k, { upTo }), data).includes('truename');
      assert.equal(has, withTn.includes(k), `${k} 階 ${upTo}：truename ${withTn.includes(k) ? '應該有' : '不該有'}`);
    }
  }
});

test('入夢者、算籌師的階 2、1 與讀痕者的階 1 不多標籤；讀痕者階 2 只有 truename', () => {
  for (const lid of ['dream', 'abacus']) for (const rank of [2, 1]) {
    assert.deepEqual(rankOf(lid, rank).field, [], `${lid} ${rank}`);
    assert.equal(rankOf(lid, rank).field_labels, undefined, `${lid} ${rank} 不該有 field_labels`);
  }
  assert.deepEqual(rankOf('trace', 1).field, []);
  assert.deepEqual(rankOf('trace', 2).field, ['truename']);
  assert.deepEqual(Object.keys(rankOf('trace', 2).field_labels ?? {}), ['truename'], '讀痕者階 2 的標籤要有顯示名稱');
  for (const k of ['dream→dream', 'trace→abacus']) assert.deepEqual(core.lineageFieldTags(drink(k), data), TAGS3[k], k);
});

test('階 2、1 不能交織：合併後的 weave_at 沒有 2、1', () => {
  const w = (lid) => [...(data.lineages.find((l) => l.id === lid).weave_at ?? [])].sort((a, b) => a - b);
  assert.deepEqual(w('trace'), [3, 6]);
  assert.deepEqual(w('dream'), [3, 6]);
  assert.deepEqual(w('abacus'), [3, 6]);
});

test('階 2、1 不能交織：九種紀錄在階 3→2、階 2→1 都換不了譜系（材料備齊也一樣）', () => {
  for (const k of Object.keys(P3_END)) {
    const cur = curOf(k);
    for (const other of LINS.filter((x) => x !== cur)) {
      const s3 = { ...p3End(k), chapter: 'p4_chapter4', items: bag([...R2, KEY2[other]]) };
      const w2 = core.applyEffect({ promote: { lineage: other, rank: 2, weave: true } }, s3, data);
      assert.equal(w2.lineage.id, cur, `${k} 不能在階 2 交織成 ${other}`);
      assert.equal(w2.lineage.rank, 3);
      assert.equal(w2.pending.at(-1)?.type, 'promote_failed');
      assert.equal(core.evalCondition({ can_promote: { lineage: other, rank: 2 } }, s3, data), false, `${k}：can_promote ${other} 2`);
      const s2 = { ...drink(k, { upTo: 2 }), chapter: 'p4_chapter7', pending: [], items: bag([...R1, KEY1[other]]) };
      const w1 = core.applyEffect({ promote: { lineage: other, rank: 1, weave: true } }, s2, data);
      assert.equal(w1.lineage.id, cur, `${k} 不能在階 1 交織成 ${other}`);
      assert.equal(w1.lineage.rank, 2);
      assert.equal(w1.pending.at(-1)?.type, 'promote_failed');
    }
  }
});

test('交織紀錄：終部只改最後一段的 to（不多出新段）', () => {
  for (const k of Object.keys(P3_END)) {
    const s = drink(k);
    const want = structuredClone(P3_END[k]);
    want.at(-1).to = 1;
    assert.deepEqual(s.lineage.learned, want, k);
    assert.ok(core.isLearnedValid(s.lineage), k);
  }
});

const EV = { trace: 'clue_found', dream: 'fear_soothed', abacus: 'pattern_solved' };
const R = (lid, n) => ({ [EV[lid]]: n });

test('promoted_forced: 2／1 讀得到；門檻（手寫：階 2 是 16、階 1 是 13）與硬喝崩解（+40、+45）', () => {
  for (const k of Object.keys(P3_END)) {
    const cur = curOf(k);
    const both = drink(k);
    assert.equal(core.evalCondition({ promoted_forced: 2 }, both, data), true, k);
    assert.equal(core.evalCondition({ promoted_forced: 1 }, both, data), true, k);
    assert.equal(core.evalCondition({ all: [{ promoted_forced: 2 }, { promoted_forced: 1 }] }, both, data), true, `${k}：兩劑都硬喝`);
    assert.equal(both.collapse, 85, k);
    assert.deepEqual(both.promotions.slice(2).map((p) => [p.lineage, p.rank, p.forced, p.chapter]), [[cur, 2, true, 'p4_chapter4'], [cur, 1, true, 'p4_chapter7']], k);
    const calm = drink(k, { r2: R(cur, 16), r1: R(cur, 13) });
    assert.equal(core.evalCondition({ promoted_forced: 2 }, calm, data), false, k);
    assert.equal(core.evalCondition({ promoted_forced: 1 }, calm, data), false, k);
    assert.equal(calm.collapse, 0, k);
    const edge = drink(k, { r2: R(cur, 15), r1: R(cur, 12) });
    assert.deepEqual(edge.promotions.slice(2).map((p) => p.forced), [true, true], `${k}：差一點也是硬喝`);
    const only2 = drink(k, { r1: R(cur, 13) });
    assert.equal(only2.collapse, 40, `${k}：只有階 2 硬喝 +40`);
    assert.equal(core.evalCondition({ promoted_forced: 1 }, only2, data), false);
    const only1 = drink(k, { r2: R(cur, 16) });
    assert.equal(only1.collapse, 45, `${k}：只有階 1 硬喝 +45`);
    assert.equal(core.evalCondition({ promoted_forced: 2 }, only1, data), false);
    const other = LINS.find((x) => x !== cur);
    const wrongEv = drink(k, { r2: R(other, 16), r1: R(other, 13) });
    assert.deepEqual(wrongEv.promotions.slice(2).map((p) => p.forced), [true, true], `${k}：${other} 的事件不算共鳴`);
  }

  const p3f = drink('trace→trace', { r2: R('trace', 16), r1: R('trace', 13), p3Forced: [true, true] });
  assert.equal(core.evalCondition({ promoted_forced: 4 }, p3f, data), true);
  assert.equal(core.evalCondition({ promoted_forced: 2 }, p3f, data), false);
  assert.equal(core.evalCondition({ promoted_forced: 1 }, p3f, data), false);
});

test('少了信物、共用材料或拿別條譜系的關鍵材料喝不成', () => {
  for (const k of Object.keys(P3_END)) {
    const cur = curOf(k);
    const s3 = { ...p3End(k), chapter: 'p4_chapter4' };
    for (const drop of [...R2, KEY2[cur]]) {
      const s = core.applyEffect({ promote: { lineage: cur, rank: 2 } }, { ...s3, items: bag([...R2, KEY2[cur]].filter((x) => x !== drop)) }, data);
      assert.equal(s.lineage.rank, 3, `${k} 少了 ${drop} 不能喝階 2`);
      assert.equal(s.pending.at(-1)?.promote_failed, 'materials');
    }
    for (const other of LINS.filter((x) => x !== cur)) {
      const s = core.applyEffect({ promote: { lineage: cur, rank: 2 } }, { ...s3, items: bag([...R2, KEY2[other]]) }, data);
      assert.equal(s.lineage.rank, 3, `${k} 拿 ${other} 的關鍵材料不能喝階 2`);
    }
    const s2 = { ...drink(k, { upTo: 2 }), chapter: 'p4_chapter7', pending: [] };
    for (const drop of [...R1, KEY1[cur]]) {
      const s = core.applyEffect({ promote: { lineage: cur, rank: 1 } }, { ...s2, items: bag([...R1, KEY1[cur]].filter((x) => x !== drop)) }, data);
      assert.equal(s.lineage.rank, 2, `${k} 少了 ${drop} 不能喝階 1`);
    }
    const skip = core.applyEffect({ promote: { lineage: cur, rank: 1 } }, { ...s3, items: bag([...R1, KEY1[cur]]) }, data);
    assert.equal(skip.lineage.rank, 3, `${k} 階 3 不能直接喝階 1`);
  }
});

const RANKS = {
  trace: { 2: [['truename'], [ID.seal_name], 16, 40, [...R2, 'worn_nameplate']], 1: [[], [ID.mirror_back], 13, 45, [...R1, 'stern_splinter']] },
  dream: { 2: [[], [ID.no_wake], 16, 40, [...R2, 'soaked_blanket']], 1: [[], [ID.last_dream], 13, 45, [...R1, 'cradle_ribbon']] },
  abacus: { 2: [[], [ID.certainty], 16, 40, [...R2, 'tide_knot_cord']], 1: [[], [ID.settle_ledger], 13, 45, [...R1, 'stopped_tide_gauge']] },
};
test('階 2、1 的探索標籤、技能、共鳴門檻、硬喝崩解、材料（手寫預期）', () => {
  for (const [lid, ranks] of Object.entries(RANKS)) {
    for (const [rank, [field, skills, res, fc, mats]] of Object.entries(ranks)) {
      const r = rankOf(lid, Number(rank));
      assert.ok(r, `${lid} 沒有階 ${rank}`);
      assert.ok(typeof r.name === 'string' && r.name.length > 0, `${lid} ${rank} 要有名稱`);
      assert.deepEqual(r.field, field, `${lid} ${rank}`);
      assert.deepEqual(r.skills, skills, `${lid} ${rank}`);
      assert.equal(r.potion.resonance, res, `${lid} ${rank}`);
      assert.equal(r.potion.forced_collapse, fc, `${lid} ${rank}`);
      assert.deepEqual(r.potion.materials.map((m) => [m.item, m.count]).sort(), mats.map((m) => [m, 1]).sort(), `${lid} ${rank}`);
    }
  }
  for (const it of [...R2, ...R1, ...Object.values(KEY2), ...Object.values(KEY1)]) assert.ok(data.items.some((x) => x.id === it), `道具「${it}」不存在`);
});

const ALLY_RANKS = { watch: [4, [ID.unfallen]], archive: [6, [ID.exhibit]], forge: [5, [ID.drone_call]], dream: [5, ['dream_evade']] };
const P3_ALLIES = { ada: { rank: 6 }, marlo: { rank: 5 }, herb: { rank: 7 }, nara: { rank: 6 } };
const ALLY_UP = { ada: 5, marlo: 4, herb: 6, nara: 5 };

const ALLY_POTION = { watch: { materials: [['blank_draft', 1], ['lamp_wick', 1], ['dawn_oath', 1], ['door_bar', 1]], resonance: 16, forced_collapse: 40 }, archive: { materials: [['quench_oil', 1], ['signal_glass', 1], ['pigeon_band', 1]], resonance: 16, forced_collapse: 40 }, forge: { materials: [['bell_shard', 1], ['night_wax', 1], ['wound_mainspring', 1]], resonance: 13, forced_collapse: 45 } };
test('隊友譜系的新階位（手寫預期）', () => {
  for (const [lid, [rank, skills]] of Object.entries(ALLY_RANKS)) {
    const r = rankOf(lid, rank);
    assert.ok(r, `${lid} 沒有階 ${rank}`);
    assert.deepEqual(r.skills, skills, `${lid} ${rank}`);
    if (lid === 'dream') continue;
    const p = r.potion && { ...r.potion, materials: r.potion.materials.map((m) => [m.item, m.count]) };
    assert.deepEqual(p, ALLY_POTION[lid], `${lid} ${rank}：靈劑（還沒開放的要是 undefined）`);
  }
});

test('promote_ally：四人各升一階，重播、拿舊階位再升都不倒退；主角的新技能不會到隊友身上', () => {
  let s = { ...drink('trace→trace'), allies: structuredClone(P3_ALLIES), party: [] };
  const theoBefore = core.availableSkills('theo', s, data);
  for (const [id, rank] of Object.entries(ALLY_UP)) s = core.applyEffect({ promote_ally: { id, rank } }, s, data);
  assert.deepEqual(s.allies, { ada: { rank: 5 }, marlo: { rank: 4 }, herb: { rank: 6 }, nara: { rank: 5 } });
  const once = structuredClone(s.allies);
  for (const [id, rank] of Object.entries(ALLY_UP)) s = core.applyEffect({ promote_ally: { id, rank } }, s, data);
  assert.deepEqual(s.allies, once, '重播同一段對話不變');
  for (const [id, { rank }] of Object.entries(P3_ALLIES)) s = core.applyEffect({ promote_ally: { id, rank } }, s, data);
  assert.deepEqual(s.allies, once, '拿第三部的階位再晉升一次不倒退');
  const has = (id, sk) => core.availableSkills(id, s, data).includes(sk);
  assert.ok(has('ada', 'dream_evade') && has('ada', 'nightmare'), 'ada 5 有 dream_evade，也保留 6 的 nightmare');
  assert.ok(has('marlo', ID.unfallen) && has('marlo', 'guard_ward'), 'marlo 4');
  assert.ok(has('herb', ID.exhibit) && has('herb', 'freeze_frame'), 'herb 6');
  assert.ok(has('nara', ID.drone_call) && has('nara', 'steam_burst'), 'nara 5');
  for (const id of ['ada', 'marlo', 'herb', 'nara', 'theo']) for (const sk of HERO_NEW) assert.ok(!has(id, sk), `${id} 不該有 ${sk}`);
  assert.deepEqual(core.availableSkills('theo', s, data), theoBefore);
  assert.equal(s.allies.theo, undefined);
  let fresh = { ...p3End('trace→trace'), allies: {} };
  for (const [id, rank] of Object.entries(ALLY_UP)) fresh = core.applyEffect({ promote_ally: { id, rank } }, fresh, data);
  assert.deepEqual(fresh.allies, once, '隊友還是預設階位時也升得上去');
});

test('隊友的能力值（手算：預設 + 該譜系階位 ≥ 目前階位的加總）', () => {
  const s = { ...p3End('trace→trace'), allies: { ada: { rank: 5 }, marlo: { rank: 4 }, herb: { rank: 6 }, nara: { rank: 5 } } };
  const pick = (id) => { const x = core.deriveStats(id, s, data); return { hp: x.hp, sp: x.sp, atk: x.atk, def: x.def, will: x.will }; };

  assert.deepEqual(pick('marlo'), { hp: 136, sp: 18, atk: 14, def: 22, will: 16 });

  assert.deepEqual(pick('herb'), { hp: 60, sp: 46, atk: 7, def: 6, will: 26 });

  assert.deepEqual(pick('nara'), { hp: 102, sp: 28, atk: 21, def: 15, will: 8 });
});

test('主角的技能（手寫預期）：只算目前譜系的階 2、1，交織紀錄照舊', () => {
  const sk = (k) => core.availableSkills('hero', drink(k), data).filter((x) => !['attack', 'guard', 'shoot'].includes(x)).sort();
  assert.deepEqual(sk('trace→trace'), ['astray', 'false_word', ID.mirror_back, 'mirror_double', 'omen', ID.seal_name, 'shadow_bind', 'shadow_swap', 'stand_in', 'whisper'].sort());
  assert.deepEqual(sk('abacus→dream'), ['calibrate', 'dream_ward', 'form', ID.last_dream, ID.no_wake, 'omen', 'omniscience', 'shadow_bind', 'shadow_swap', 'whisper'].sort());
  assert.deepEqual(sk('trace→abacus'), [ID.certainty, 'false_word', 'ledger', 'mirror_double', 'omen', ID.settle_ledger, 'shadow_bind', 'shadow_swap', 'stand_in', 'whisper'].sort());
});

test('技能的完整寫法（目標、花費、每個積木的方向、on、數值；階 2、1 各三個是正式寫法）；不用 summon，只有 settle_ledger 用 settle_delayed', () => {
  for (const [id, want] of Object.entries(SKILLS)) {
    const s = data.skills.find((x) => x.id === id);
    assert.ok(s, `技能「${id}」不存在`);
    assert.ok(typeof s.name === 'string' && s.name.length > 0 && typeof s.desc === 'string' && s.desc.length > 0, `${id} 要有名稱與說明`);
    assert.deepEqual({ target: s.target, cost: s.cost, effects: s.effects }, want, id);
    for (const e of s.effects) assert.ok(!['summon', ...(id === ID.settle_ledger ? [] : ['settle_delayed'])].includes(e.type), `${id} 不可以用 ${e.type}`);
  }
});

const RANK_STATS = {
  'trace:2': { hp: 12, sp: 8, atk: 1, will: 4 },
  'trace:1': { hp: 14, sp: 8, spd: 1, will: 5 },
  'dream:2': { hp: 10, sp: 10, will: 5 },
  'dream:1': { hp: 12, sp: 12, will: 5 },
  'abacus:2': { hp: 12, sp: 6, atk: 3, will: 2 },
  'abacus:1': { hp: 14, sp: 8, atk: 3, spd: 1 },
  'watch:4': { hp: 16, def: 3, will: 2 },
  'archive:6': { hp: 6, sp: 6, will: 3 },
  'forge:5': { hp: 10, atk: 3, def: 2, sp: 4 },
};
test('新階位的能力值；每個探索標籤都有顯示名稱', () => {
  for (const [k, want] of Object.entries(RANK_STATS)) {
    const [lid, rank] = k.split(':');
    const r = rankOf(lid, Number(rank));
    assert.deepEqual(r.stats, want, k);
    for (const f of r.field) assert.ok(r.field_labels?.[f], `${k} 的探索標籤「${f}」沒有顯示名稱`);
  }
});
