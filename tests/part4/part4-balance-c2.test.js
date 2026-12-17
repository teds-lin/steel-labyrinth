// 自動產生的檔案，不要直接修改。
import { runPart4Sim, designContext4, ROUTES_P4, p4c2bBossOf, loadEngine } from '../lib/part4-replay.js';
import { test, beforeAll as before, afterAll as after, vi } from 'vitest';
vi.setConfig({ testTimeout: 1_800_000, hookTimeout: 1_800_000 });
const diag = (m) => { if (process.env.P4_BAL_LOG === '1') console.log(m); };
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const pub = here;
const LOG = process.env.P4_BAL_LOG === '1';
const STREET = 'enc_p4c2_street';
const STREET_B = 'enc_p4c2_street_b';
const BOSSES = ['enc_p4c2_b_boss', 'enc_p4c2_b_boss_h'];
const RUNS_STREET = 100;
const RUNS_BOSS = 200;
const MIN_WIN = 0.98; const MAX_FELL = 0.2;
const BOSS_WIN = 0.9; const BOSS_FELL = 0.33; const BOSS_NOOMEN = 0.6;
const ALLY = ['ada', 'marlo', 'herb', 'nara', 'theo'];
const PAIRS = ALLY.flatMap((a, i) => ALLY.slice(i + 1).map((b) => [a, b]));
const PAIRS_B = PAIRS.filter((p) => !p.includes('theo'));
const isRouteB = (r) => r.start.kind.startsWith('nameless_');
const MAIN = ROUTES_P4.filter((r) => !isRouteB(r));
const ROUTE_B = ROUTES_P4.filter(isRouteB);
const FLEE = [2, 4];
const swap = (st, p) => ({ ...st, party: [st.party[0], ...p.map((id) => ({ id, hp: null, sp: null }))] });
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const line = (by) => Object.entries(by).map(([n, v]) => `${n} ${pct(v.win)}／${pct(v.fell)}`).join('；');
const allyKey = (st) => st.party.map((x) => x.id).filter((x) => x !== 'hero').join('+');

export const STATS_C2 = {
  stranded_eel_weak: { hp: 44, sp: 999, atk: 9, def: 5, spd: 10, will: 10, eva: 8 },
  remnant_chanter: { hp: 58, sp: 999, atk: 12, def: 5, spd: 9, will: 8, eva: 3 },
  lamp_setter: { hp: 320, sp: 999, atk: 17, def: 9, spd: 10, will: 20, eva: 0 },
  lamp_setter_h: { hp: 260, sp: 999, atk: 15, def: 8, spd: 10, will: 20, eva: 0 },
};

const PHASES_SETTER = [{ hp_lte_pct: 50, add_ai: [{ skill: 'turn_away', weight: 1 }], dialogue: 'dlg_p4c1_boss_phase2' }];
const aiSetter = (hush) => [{ skill: 'sink_hand', weight: 2 }, { skill: hush, weight: 1, if: { turn_gte: 2 } }, { skill: 'attack', weight: 2 }];
export const AI_C2 = {
  stranded_eel_weak: { ai: [{ skill: 'mud_coil', weight: 1, if: { turn_gte: 2 } }, { skill: 'attack', weight: 2 }], phases: null },
  remnant_chanter: { ai: [{ skill: 'chorus_p4', weight: 1, if: { turn_gte: 2 } }, { skill: 'attack', weight: 2 }], phases: null },
  lamp_setter: { ai: aiSetter('hush_touch'), phases: PHASES_SETTER },
  lamp_setter_h: { ai: aiSetter('hush_touch_h'), phases: PHASES_SETTER },
};

let out; let data; let engine; let res; const states = {}; const seconds = {};

before(async () => {
  out = join(here, 'web', 'data');
  await runPart4Sim(out, { ...designContext4(), onBattle: (route, encId, st) => {
    if (!/^enc_p4c2_/.test(encId)) return;
    states[encId] ??= {}; seconds[encId] ??= {};
    if (!states[encId][route]) states[encId][route] = structuredClone(st);
    else if (!seconds[encId][route]) seconds[encId][route] = structuredClone(st);
  } });
  engine = await loadEngine(pub);
  ({ bundle: data } = engine.loadBundle(out));
  const pol = {
    smart: engine.makeSmartPolicy({ useItems: false, focusAdds: true }),
    noItemNoOmen: engine.makeSmartPolicy({ useItems: false, useOmen: false, focusAdds: true }),
    basic: engine.basicPolicy, mash: engine.mashPolicy,
  };
  const m = (enc, st, runs, names) => {
    const by = {};
    for (const name of names) {
      let win = 0; let fell = 0;
      for (let seed = 1; seed <= runs; seed++) {
        const r = engine.simulate(enc, st, data, seed, pol[name]);
        if (r.outcome === 'victory') win++;
        if (r.battle.units.some((u) => u.side === 'party' && !u.alive)) fell++;
      }
      by[name] = { win: win / runs, fell: fell / runs };
    }
    return by;
  };
  const fled = (enc, st) => {
    const smartFlee = engine.makeSmartPolicy({ useItems: false, focusAdds: true });
    const policy = (bt, cmds, d) => (cmds.canFlee ? { type: 'flee' } : smartFlee(bt, cmds, d));
    for (let seed = 1; seed <= 200; seed++) {
      const r = engine.simulate(enc, st, data, seed, policy);
      const fin = engine.finishBattle(r.battle, st, data);
      if (fin.outcome === 'fled') return fin.state;
    }
    return null;
  };
  const fixedPlan = ['smart', ...(LOG ? ['basic', 'mash'] : [])];
  const bossPlan = ['smart', 'noItemNoOmen', ...(LOG ? ['basic', 'mash'] : [])];
  res = { actual: {}, fled: {}, rebuilt: {}, street: {}, streetB: {}, boss: {} };
  for (const enc of [STREET, STREET_B, ...BOSSES]) {
    const fixed = enc === STREET || enc === STREET_B;
    for (const [route, st] of Object.entries(states[enc] ?? {})) res.actual[`${enc}｜${route}`] = { enc, route, party: allyKey(st), by: m(enc, st, fixed ? RUNS_STREET : RUNS_BOSS, fixed ? fixedPlan : bossPlan) };
  }
  for (const r of MAIN.filter((x) => FLEE.includes(x.n))) {
    const st = states[STREET]?.[r.id];
    const st2 = st ? fled(STREET, st) : null;
    res.rebuilt[r.id] = st2;
    if (st2) res.fled[r.id] = { party: allyKey(st2), hp: st2.party.map((x) => x.hp ?? '滿').join('／'), by: m(STREET, st2, RUNS_STREET, fixedPlan) };
  }
  for (const r of MAIN) {
    const st = states[STREET]?.[r.id];
    res.street[r.id] = st ? Object.fromEntries(PAIRS.map((p) => [p.join('+'), m(STREET, swap(st, p), RUNS_STREET, fixedPlan)])) : null;
  }
  const bossStates = Object.assign({}, ...BOSSES.map((e) => states[e] ?? {}));
  for (const r of ROUTE_B) {
    const st = states[STREET_B]?.[r.id]; const sb = bossStates[r.id];
    res.streetB[r.id] = st ? Object.fromEntries(PAIRS_B.map((p) => [p.join('+'), m(STREET_B, swap(st, p), RUNS_STREET, fixedPlan)])) : null;
    res.boss[r.id] = sb ? Object.fromEntries(PAIRS_B.map((p) => { const enc = p4c2bBossOf(p.join('+')); return [p.join('+'), { enc, by: m(enc, swap(sb, p), RUNS_BOSS, bossPlan) }]; })) : null;
  }
});


test(`第二章：主線 8 條打 ${STREET}、路線 B 4 條打 ${STREET_B} 與二 B 的 Boss（依隊伍開版本），主角階 3、隊伍三人`, () => {
  assert.equal(MAIN.length, 8); assert.equal(ROUTE_B.length, 4);
  for (const r of MAIN) {
    assert.ok(states[STREET]?.[r.id], `#${r.n} ${r.id} 沒有打到 ${STREET}`);
    for (const e of [STREET_B, ...BOSSES]) assert.ok(!states[e]?.[r.id], `主線 ${r.id} 不應該打到 ${e}`);
  }
  const bosses = Object.assign({}, ...BOSSES.map((e) => states[e] ?? {}));
  for (const r of ROUTE_B) {
    assert.ok(states[STREET_B]?.[r.id], `#${r.n} ${r.id} 沒有打到 ${STREET_B}`);
    assert.ok(bosses[r.id], `#${r.n} ${r.id} 沒有打到二 B 的 Boss`);
    assert.ok(!states[STREET]?.[r.id], `路線 B ${r.id} 不應該打到 ${STREET}`);
  }
  for (const enc of [STREET, STREET_B, ...BOSSES]) {
    for (const [route, st] of Object.entries(states[enc] ?? {})) {
      assert.equal(st.party.length, 3, route);
      assert.equal(st.lineage.rank, 3, route);
      if (enc === STREET_B || BOSSES.includes(enc)) assert.ok(!st.party.some((x) => x.id === 'theo'), `${route}：路線 B 沒有 theo`);
    }
  }
  for (const enc of BOSSES) {
    assert.ok(Object.keys(states[enc] ?? {}).length > 0, `${enc} 要有路線實際打到`);
    for (const [route, st] of Object.entries(states[enc])) {
      assert.equal(p4c2bBossOf(allyKey(st)), enc, `${route}：${enc} 和隊伍（${allyKey(st)}）不一致`);
      assert.ok(st.party.every((x) => x.hp === null), `${route}：Boss 前要休息過（全員回滿）`);
    }
  }
  assert.deepEqual([...new Set(MAIN.map((r) => states[STREET][r.id].lineage.id))].sort(), ['abacus', 'dream', 'trace']);
  assert.deepEqual([...new Set(ROUTE_B.map((r) => states[STREET_B][r.id].lineage.id))].sort(), ['abacus', 'dream', 'trace']);
});

test(`第二章 ${STREET}／${STREET_B}：實際存檔、逃跑後、主線 8 條 × 10 種、路線 B 4 條 × 6 種，smart 勝率 ≥ ${MIN_WIN * 100}%、有人倒下 ≤ ${MAX_FELL * 100}%`, (t) => {
  const worst = {};
  const check = (label, enc, by) => {
    diag(`${label}（${enc}）：${line(by)}`);
    const w = worst[enc];
    if (!w || by.smart.fell > w.fell || (by.smart.fell === w.fell && by.smart.win < w.win)) worst[enc] = { label, ...by.smart };
    assert.ok(by.smart.win >= MIN_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
    assert.ok(by.smart.fell <= MAX_FELL, `${label} 有人倒下 ${pct(by.smart.fell)}`);
  };
  for (const [k, v] of Object.entries(res.actual).filter(([, v]) => v.enc === STREET || v.enc === STREET_B)) check(`實際 ${k}（${v.party}）`, v.enc, v.by);
  for (const [route, v] of Object.entries(res.fled)) check(`逃跑後 ${route}（${v.party}，生命 ${v.hp}）`, STREET, v.by);
  for (const [route, row] of Object.entries(res.street)) {
    assert.ok(row, `${route} 沒有打到 ${STREET}`);
    assert.equal(Object.keys(row).length, 10);
    for (const [pair, by] of Object.entries(row)) check(`${route}＋${pair}`, STREET, by);
  }
  for (const [route, row] of Object.entries(res.streetB)) {
    assert.ok(row, `${route} 沒有打到 ${STREET_B}`);
    assert.equal(Object.keys(row).length, 6);
    for (const [pair, by] of Object.entries(row)) check(`${route}＋${pair}`, STREET_B, by);
  }
  for (const [enc, w] of Object.entries(worst)) diag(`${enc} 最差：${w.label} 勝率 ${pct(w.win)}、有人倒下 ${pct(w.fell)}`);
});

test(`第二章 ${STREET} 的逃跑：#2、#4 的逃跑後存檔重建得出來、真的帶傷，而且和實際走法第二次開打前的存檔一致`, () => {
  const pick = (st) => ({ party: st.party, items: st.items, ammo: st.ammo, collapse: st.collapse, lineage: st.lineage });
  for (const r of MAIN.filter((x) => FLEE.includes(x.n))) {
    const st = res.rebuilt[r.id];
    assert.ok(st, `#${r.n} ${r.id} 逃不掉（200 個 seed 都沒逃成）`);
    assert.ok(st.party.some((m) => m.hp !== null), `#${r.n} ${r.id} 逃跑後應該帶傷`);
  }
  const act = seconds[STREET] ?? {};
  const n = Object.keys(act).length;
  assert.ok(n === 0 || n === FLEE.length, `第二次開打前的存檔只收到 ${n} 條（應該是 #2、#4 都有）`);
  for (const r of MAIN.filter((x) => FLEE.includes(x.n))) if (act[r.id]) assert.deepEqual(pick(res.rebuilt[r.id]), pick(act[r.id]), `#${r.n} ${r.id}`);
});

test(`第二章二 B 的 Boss：實際存檔與路線 B 4 條 × 6 種組合，smart 勝率 ≥ ${BOSS_WIN * 100}%、有人倒下 ≤ ${BOSS_FELL * 100}%、noItemNoOmen ≥ ${BOSS_NOOMEN * 100}%`, (t) => {
  const worst = {};
  const check = (label, enc, by) => {
    diag(`${label}（${enc}）：${line(by)}`);
    const w = (worst[enc] ??= { win: [1, ''], fell: [0, ''], no: [1, ''] });
    if (by.smart.win < w.win[0]) w.win = [by.smart.win, label];
    if (by.smart.fell > w.fell[0]) w.fell = [by.smart.fell, label];
    if (by.noItemNoOmen.win < w.no[0]) w.no = [by.noItemNoOmen.win, label];
    assert.ok(by.smart.win >= BOSS_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
    assert.ok(by.smart.fell <= BOSS_FELL, `${label} 有人倒下 ${pct(by.smart.fell)}`);
    assert.ok(by.noItemNoOmen.win >= BOSS_NOOMEN, `${label} noItemNoOmen 勝率 ${pct(by.noItemNoOmen.win)}`);
  };
  for (const [k, v] of Object.entries(res.actual).filter(([, v]) => BOSSES.includes(v.enc))) check(`實際 ${k}（${v.party}）`, v.enc, v.by);
  for (const [route, row] of Object.entries(res.boss)) {
    assert.ok(row, `${route} 沒有打到二 B 的 Boss`);
    assert.equal(Object.keys(row).length, 6);
    for (const [pair, { enc, by }] of Object.entries(row)) {
      assert.equal(enc, p4c2bBossOf(pair));
      check(`${route}＋${pair}`, enc, by);
    }
  }
  for (const [enc, w] of Object.entries(worst)) diag(`${enc} 最差：smart 勝率 ${pct(w.win[0])}（${w.win[1] || '-'}）、有人倒下 ${pct(w.fell[0])}（${w.fell[1] || '-'}）、noItemNoOmen ${pct(w.no[0])}（${w.no[1] || '-'}）`);
});

test('第二章的敵人與遭遇（結構斷言：改數值要重量平衡並更新敵人資料的備註與測試檔頭）', () => {
  const en = (id) => data.enemies.find((x) => x.id === id);
  const enc = (id) => data.encounters.find((x) => x.id === id);
  for (const [id, stats] of Object.entries(STATS_C2)) assert.deepEqual(en(id)?.stats, stats, `${id} 的數值改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭`);
  for (const [id, v] of Object.entries(AI_C2)) assert.deepEqual({ ai: en(id)?.ai, phases: en(id)?.phases ?? null }, v, `${id} 的 AI 或階段改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭`);
  assert.deepEqual(en('stranded_eel_weak').drops, [{ item: 'mud_shell', chance: 40 }]);
  const weak = en('stranded_eel_weak'); const eel = en('stranded_eel');
  for (const k of ['name', 'sprite', 'rank', 'skills', 'ai', 'drops']) assert.deepEqual(weak[k], eel[k], `stranded_eel_weak 的 ${k} 和 stranded_eel 相同`);
  assert.ok(weak.stats.hp < eel.stats.hp && weak.stats.atk < eel.stats.atk, 'stranded_eel_weak 比較弱');
  for (const id of [STREET, STREET_B]) {
    assert.deepEqual(enc(id).enemies, ['remnant_chanter', 'stranded_eel_weak', 'stranded_eel_weak']);
    assert.equal(enc(id).on_win.dialogue, 'dlg_p4c2_after_street');
    assert.deepEqual(enc(id).on_win.effects, [{ set_flag: 'p4c2_street_done' }]);
  }
  assert.equal(enc(STREET).can_flee, true);
  assert.equal(enc(STREET_B).can_flee, false);
  assert.deepEqual(enc('enc_p4c2_b_boss').enemies, ['lamp_setter', 'remnant_chanter']);
  assert.deepEqual(enc('enc_p4c2_b_boss_h').enemies, ['lamp_setter_h']);
  for (const id of BOSSES) {
    assert.equal(enc(id).can_flee, false);
    assert.equal(enc(id).on_win.dialogue, 'dlg_p4c2_b_boss_after');
    assert.deepEqual(enc(id).on_win.effects, [{ set_flag: 'p4c2_b_boss_done' }]);
  }
});
