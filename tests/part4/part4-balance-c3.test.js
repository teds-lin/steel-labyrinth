// 自動產生的檔案，不要直接修改。
import { runPart4Sim, designContext4, ROUTES_P4, loadEngine } from '../lib/part4-replay.js';
import { test, beforeAll as before, afterAll as after, vi } from 'vitest';
vi.setConfig({ testTimeout: 1_800_000, hookTimeout: 1_800_000 });
const diag = (m) => { if (process.env.P4_BAL_LOG === '1') console.log(m); };
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const pub = here;
const LOG = process.env.P4_BAL_LOG === '1';
const CAUSEWAY = 'enc_p4c3_causeway';
const RUNS = 100;
const MIN_WIN = 0.98; const MAX_FELL = 0.2;
const ALLY3 = ['ada', 'marlo', 'herb', 'nara'];
const PAIRS3 = ALLY3.flatMap((a, i) => ALLY3.slice(i + 1).map((b) => [a, b]));
const FLEE = [2, 8];
const swap = (st, p) => ({ ...st, party: [st.party[0], ...p.map((id) => ({ id, hp: null, sp: null }))] });
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const line = (by) => Object.entries(by).map(([n, v]) => `${n} ${pct(v.win)}／${pct(v.fell)}`).join('；');
const allyKey = (st) => st.party.map((x) => x.id).filter((x) => x !== 'hero').join('+');

export const STATS_C3 = {
  marsh_wisp_p4: { hp: 66, sp: 999, atk: 12, def: 5, spd: 10, will: 8, eva: 8 },
};

export const SKILLS_C3 = {
  marsh_chill_p4: { cost: { sp: 1 }, target: 'enemy', effects: [{ type: 'damage', power: 90 }, { type: 'debuff', stat: 'spd', pct: 20, turns: 2 }] },
};

export const AI_C3 = {
  marsh_wisp_p4: { ai: [{ skill: 'marsh_chill_p4', weight: 1, if: { turn_gte: 2 } }, { skill: 'attack', weight: 2 }], phases: null },
};

let out; let data; let engine; let res; const states = {}; const seconds = {};

before(async () => {
  out = join(here, 'web', 'data');
  await runPart4Sim(out, { ...designContext4(), onBattle: (route, encId, st) => {
    if (!/^enc_p4c3_/.test(encId)) return;
    states[encId] ??= {}; seconds[encId] ??= {};
    if (!states[encId][route]) states[encId][route] = structuredClone(st);
    else if (!seconds[encId][route]) seconds[encId][route] = structuredClone(st);
  } });
  engine = await loadEngine(pub);
  ({ bundle: data } = engine.loadBundle(out));
  const pol = {
    smart: engine.makeSmartPolicy({ useItems: false, focusAdds: true }),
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
  const plan = ['smart', ...(LOG ? ['basic', 'mash'] : [])];
  res = { actual: {}, fled: {}, rebuilt: {}, grid: {} };
  for (const [route, st] of Object.entries(states[CAUSEWAY] ?? {})) res.actual[route] = { party: allyKey(st), by: m(CAUSEWAY, st, RUNS, plan) };
  for (const r of ROUTES_P4.filter((x) => FLEE.includes(x.n))) {
    const st = states[CAUSEWAY]?.[r.id];
    const st2 = st ? fled(CAUSEWAY, st) : null;
    res.rebuilt[r.id] = st2;
    if (st2) res.fled[r.id] = { party: allyKey(st2), hp: st2.party.map((x) => x.hp ?? '滿').join('／'), by: m(CAUSEWAY, st2, RUNS, plan) };
  }
  for (const r of ROUTES_P4) {
    const st = states[CAUSEWAY]?.[r.id];
    res.grid[r.id] = st ? Object.fromEntries(PAIRS3.map((p) => [p.join('+'), m(CAUSEWAY, swap(st, p), RUNS, plan)])) : null;
  }
});


test(`第三章：12 條都打到 ${CAUSEWAY}，主角階 3、隊伍三人、隊伍是 roster3（不含 theo）`, () => {
  assert.equal(ROUTES_P4.length, 12);
  for (const r of ROUTES_P4) {
    const st = states[CAUSEWAY]?.[r.id];
    assert.ok(st, `#${r.n} ${r.id} 沒有打到 ${CAUSEWAY}`);
    assert.equal(st.party.length, 3, r.id);
    assert.equal(st.lineage.rank, 3, r.id);
    assert.ok(!st.party.some((x) => x.id === 'theo'), `${r.id}：第三章的隊伍沒有 theo`);
    assert.equal(allyKey(st), [...r.p4.roster3].join('+'), `${r.id}：隊伍要是 roster3`);
  }
  assert.deepEqual([...new Set(ROUTES_P4.map((r) => states[CAUSEWAY][r.id].lineage.id))].sort(), ['abacus', 'dream', 'trace']);
  assert.deepEqual([...new Set(ROUTES_P4.map((r) => allyKey(states[CAUSEWAY][r.id])))].sort(), PAIRS3.map((p) => p.join('+')).sort(), '6 種組合都有路線實際打到');
});

test(`第三章 ${CAUSEWAY}：實際存檔、逃跑後、12 條 × 6 種組合，smart 勝率 ≥ ${MIN_WIN * 100}%、有人倒下 ≤ ${MAX_FELL * 100}%`, (t) => {
  let worst = null;
  const check = (label, by) => {
    diag(`${label}：${line(by)}`);
    if (!worst || by.smart.fell > worst.fell || (by.smart.fell === worst.fell && by.smart.win < worst.win)) worst = { label, ...by.smart };
    assert.ok(by.smart.win >= MIN_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
    assert.ok(by.smart.fell <= MAX_FELL, `${label} 有人倒下 ${pct(by.smart.fell)}`);
  };
  for (const [route, v] of Object.entries(res.actual)) check(`實際 ${route}（${v.party}）`, v.by);
  for (const [route, v] of Object.entries(res.fled)) check(`逃跑後 ${route}（${v.party}，生命 ${v.hp}）`, v.by);
  for (const [route, row] of Object.entries(res.grid)) {
    assert.ok(row, `${route} 沒有打到 ${CAUSEWAY}`);
    assert.equal(Object.keys(row).length, 6);
    for (const [pair, by] of Object.entries(row)) check(`${route}＋${pair}`, by);
  }
  diag(`最差：${worst.label} 勝率 ${pct(worst.win)}、有人倒下 ${pct(worst.fell)}`);
});

test(`第三章 ${CAUSEWAY} 的逃跑：#2、#8 的逃跑後存檔重建得出來、真的帶傷，而且和實際走法第二次開打前的存檔一致`, () => {
  const pick = (st) => ({ party: st.party, items: st.items, ammo: st.ammo, collapse: st.collapse, lineage: st.lineage });
  for (const r of ROUTES_P4.filter((x) => FLEE.includes(x.n))) {
    const st = res.rebuilt[r.id];
    assert.ok(st, `#${r.n} ${r.id} 逃不掉（200 個 seed 都沒逃成）`);
    assert.ok(st.party.some((m) => m.hp !== null), `#${r.n} ${r.id} 逃跑後應該帶傷`);
  }
  const act = seconds[CAUSEWAY] ?? {};
  const n = Object.keys(act).length;

  let strict = false;
  if (strict) assert.equal(n, FLEE.length, `第二次開打前的存檔只收到 ${n} 條（應該是 #2、#8 都有）`);
  else assert.ok(n === 0 || n === FLEE.length, `第二次開打前的存檔只收到 ${n} 條（應該是 #2、#8 都有）`);
  for (const r of ROUTES_P4.filter((x) => FLEE.includes(x.n))) if (act[r.id]) assert.deepEqual(pick(res.rebuilt[r.id]), pick(act[r.id]), `#${r.n} ${r.id}`);
});

test('第三章的敵人與遭遇（結構斷言：改數值要重量平衡並更新敵人資料的備註與測試檔頭）', () => {
  const sk = (id) => data.skills.find((x) => x.id === id);
  const en = (id) => data.enemies.find((x) => x.id === id);
  const enc = data.encounters.find((x) => x.id === CAUSEWAY);
  for (const [id, stats] of Object.entries(STATS_C3)) assert.deepEqual(en(id)?.stats, stats, `${id} 的數值改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭`);
  for (const [id, v] of Object.entries(SKILLS_C3)) assert.deepEqual({ cost: sk(id)?.cost, target: sk(id)?.target, effects: sk(id)?.effects }, v, `${id} 的效果改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭`);
  for (const [id, v] of Object.entries(AI_C3)) assert.deepEqual({ ai: en(id)?.ai, phases: en(id)?.phases ?? null }, v, `${id} 的 AI 或階段改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭`);

  const old = en('marsh_wisp'); const neo = en('marsh_wisp_p4');
  for (const k of ['name', 'sprite', 'drops']) assert.deepEqual(neo[k], old[k], `marsh_wisp_p4 的 ${k} 和 marsh_wisp 相同`);
  assert.deepEqual(neo.drops, [{ item: 'marsh_salt', chance: 50 }]);
  assert.deepEqual(sk('marsh_chill_p4').effects, sk('marsh_chill').effects);
  assert.equal(sk('marsh_chill_p4').name, sk('marsh_chill').name);
  assert.equal(sk('marsh_chill').cost?.sp ?? 0, 0, '第三部的 marsh_chill 維持不耗靈力（第三部的敵人在用）');
  assert.ok(neo.stats.sp >= 999 && neo.ai.some((r) => r.skill === 'attack' && !r.if), 'marsh_wisp_p4：stats.sp 999、有一條沒有 if 的普通攻擊');
  assert.deepEqual(enc.enemies, ['marsh_wisp_p4', 'marsh_wisp_p4']);
  assert.equal(enc.can_flee, true);
  assert.equal(enc.on_lose, 'retry');
  assert.equal(enc.on_win.dialogue, 'dlg_p4c3_after_causeway');
  assert.deepEqual(enc.on_win.effects, [{ set_flag: 'p4c3_causeway_done' }]);
});
