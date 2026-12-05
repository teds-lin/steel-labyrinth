// 自動產生的檔案，不要直接修改。
import { runPart3Sim, designContext, ROUTES, p3c5BossOf, loadEngine } from '../lib/part3-replay.js';
import { test, beforeAll as before, afterAll as after, vi } from 'vitest';
vi.setConfig({ testTimeout: 900_000, hookTimeout: 900_000 });
const diag = (m) => { if (process.env.P3_BAL_LOG === '1') console.log(m); };
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const pub = here;
const LOG = process.env.P3_BAL_LOG === '1';

const RUNS = 80;
const RUNS_ACTUAL = 60;
const RUNS_LOG = 100;
const RUNS_BIND = 60;
const BOSS_WIN = 0.9; const BOSS_FELL = 0.33; const BOSS_NOOMEN = 0.6;
const MAX_BOUND_T = 0.7; const MAX_BOUND_ALL = 0.84; const MAX_BOUND_NOOMEN = 0.82; const MAX_BOUND_MASH = 0.86; const MIN_MASH_MID = 4;
const PAIRS = [['ada', 'nara'], ['ada', 'marlo'], ['ada', 'herb'], ['marlo', 'nara'], ['herb', 'nara'], ['marlo', 'herb'], ['ada', 'theo'], ['marlo', 'theo'], ['herb', 'theo'], ['nara', 'theo']];
const CASES = { 讀痕者: 'A_trace_cover_church', 入夢者: 'A_dream_cover_church', 算籌師: 'A_abacus_cover_tower' };
const swap = (st, p) => ({ ...st, party: [st.party[0], ...p.map((id) => ({ id, hp: null, sp: null }))] });
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const line = (by) => Object.entries(by).map(([n, v]) => `${n} ${pct(v.win)}／${pct(v.fell)}${v.bound !== undefined ? `（定住 ${pct(v.bound)}）` : ''}`).join('；');
const isBoss = (id) => /^ink_deacon_p3c5/.test(id);

export function numberProblems(d) {
  const out = [];
  const en = (id) => d.enemies.find((x) => x.id === id) ?? {};
  const st = (id) => en(id).stats ?? {};
  const range = (label, v, lo, hi) => { if (!(v >= lo && v <= hi)) out.push(`${label} ${v} 要在 ${lo}～${hi}`); };
  range('執事 hp', st('ink_deacon_p3c5').hp, 290, 310);
  range('執事 atk', st('ink_deacon_p3c5').atk, 14, 15);
  range('執事 def', st('ink_deacon_p3c5').def, 9, 11);
  range('執事 spd', st('ink_deacon_p3c5').spd, 9, 9);
  range('執事 will', st('ink_deacon_p3c5').will, 18, 26);
  range('_h 的執事 hp', st('ink_deacon_p3c5_h').hp, 220, 240);
  range('_h 的執事 atk', st('ink_deacon_p3c5_h').atk, 12, 13);
  range('_h 的執事 def', st('ink_deacon_p3c5_h').def, 8, 10);
  range('_h 的執事 spd', st('ink_deacon_p3c5_h').spd, 9, 10);
  range('_h 的執事 will', st('ink_deacon_p3c5_h').will, 18, 26);
  range('_t 的執事 hp', st('ink_deacon_p3c5_t').hp, 295, 310);
  range('_t 的執事 atk', st('ink_deacon_p3c5_t').atk, 14, 15);
  range('_t 的執事 def', st('ink_deacon_p3c5_t').def, 10, 12);
  range('_t 的執事 spd', st('ink_deacon_p3c5_t').spd, 9, 9);
  range('_t 的執事 will', st('ink_deacon_p3c5_t').will, 52, 60);
  for (const [id, sk] of [['ink_deacon_p3c5', 'splash_ink'], ['ink_deacon_p3c5_h', 'splash_ink_h'], ['ink_deacon_p3c5_t', 'splash_ink']]) {
    if (!(en(id).skills ?? []).includes(sk)) out.push(`${id} 的潑墨要是 ${sk}`);
  }

  const beck = (id) => JSON.stringify(en(id).phases?.[0]?.add_ai?.find((r) => r.skill === 'beckon')?.if ?? {}).match(/"allies_lte":(\d+)/)?.[1];
  for (const [id, n] of [['ink_deacon_p3c5', '2'], ['ink_deacon_p3c5_h', '1'], ['ink_deacon_p3c5_t', '1']]) if (beck(id) !== n) out.push(`${id} 招手的 allies_lte ${beck(id)} 要是 ${n}`);
  return out;
}

let out; let data; let states; let res; let engine;

before(async () => {
  out = join(here, 'web', 'data');
  states = {};
  await runPart3Sim(out, { ...designContext(), onBattle: (route, encId, st) => {
    if (/^enc_p3c5_/.test(encId)) { states[encId] ??= {}; states[encId][route] ??= structuredClone(st); }
  } });
  engine = await loadEngine(pub);
  ({ bundle: data } = engine.loadBundle(out));
  const smart = engine.makeSmartPolicy({ useItems: false, focusAdds: true });
  const hasS = (u, k) => (u.status?.[k] ?? 0) > 0;
  const binder = (fallback) => (b, cmds, d) => {
    const actor = b.units.find((u) => u.uid === cmds.actor);
    const boss = b.units.find((u) => u.side === 'enemy' && u.alive && isBoss(u.id));
    if (boss && !hasS(boss, 'bind') && (actor.id === 'hero' || actor.id === 'theo')) {
      for (const sk of ['shadow_bind', 'stop_hand']) if (cmds.skills.some((x) => x.id === sk && x.usable)) return { type: 'skill', skill: sk, target: boss.uid };
    }
    return fallback(b, cmds, d);
  };
  const pol = {
    smart,
    noItemNoOmen: engine.makeSmartPolicy({ useItems: false, useOmen: false, focusAdds: true }),
    basic: engine.basicPolicy, mash: engine.mashPolicy,
    bindAll: binder(smart),
    bindMash: binder(engine.mashPolicy),
  };
  const m = (enc, st, runs, names) => {
    const by = {};
    for (const name of names) {
      let win = 0; let fell = 0; let act = 0; let skip = 0;
      for (let seed = 1; seed <= runs; seed++) {
        const r = engine.simulate(enc, st, data, seed, pol[name]);
        if (r.outcome === 'victory') win++;
        if (r.battle.units.some((u) => u.side === 'party' && !u.alive)) fell++;
        const boss = r.battle.units.find((u) => isBoss(u.id));
        if (boss) for (const e of r.log) { if (e.uid !== boss.uid) continue; if (e.type === 'action') act++; else if (e.type === 'bind_skip') skip++; }
      }
      by[name] = { win: win / runs, fell: fell / runs, bound: skip / Math.max(1, skip + act) };
    }
    return by;
  };
  const bossPlan = ['smart', 'noItemNoOmen', ...(LOG ? ['basic', 'mash'] : [])];
  res = { actual: {}, boss: {}, bind: {} };
  for (const enc of ['enc_p3c5_boss', 'enc_p3c5_boss_h', 'enc_p3c5_boss_t']) {
    for (const [route, st] of Object.entries(states[enc] ?? {})) res.actual[`${enc}｜${route}`] = { enc, route, party: st.party.map((x) => x.id), collapse: st.collapse ?? 0, by: m(enc, st, RUNS_ACTUAL, bossPlan) };
  }
  const bossStates = { ...(states.enc_p3c5_boss ?? {}), ...(states.enc_p3c5_boss_h ?? {}), ...(states.enc_p3c5_boss_t ?? {}) };
  for (const [label, route] of Object.entries(CASES)) {
    const sb = bossStates[route];
    res.boss[label] = sb ? Object.fromEntries(PAIRS.map((p) => { const enc = p3c5BossOf(p.join('+')); return [p.join('+'), { enc, by: m(enc, swap(sb, p), RUNS, bossPlan) }]; })) : null;
    res.bind[label] = sb ? Object.fromEntries(PAIRS.filter((p) => p.includes('theo')).map((p) => { const enc = p3c5BossOf(p.join('+')); return [p.join('+'), { enc, by: m(enc, swap(sb, p), RUNS_BIND, ['smart', 'bindAll', 'mash', 'bindMash']) }]; })) : null;
  }
});

test('第五章：十條路線都打到 Boss（基準、_h、_t 依隊伍），隊伍是主角加兩名隊友、主角階 4；三條譜系、新玩家、路線 B、硬喝、含西奧（交出過）、含老賀伯都有', () => {
  const bosses = { ...(states.enc_p3c5_boss ?? {}), ...(states.enc_p3c5_boss_h ?? {}), ...(states.enc_p3c5_boss_t ?? {}) };
  assert.equal(Object.keys(bosses).length, ROUTES.length, '十條路線都要打到 Boss');
  for (const enc of ['enc_p3c5_boss', 'enc_p3c5_boss_h', 'enc_p3c5_boss_t']) {
    assert.ok(Object.keys(states[enc] ?? {}).length > 0, `${enc} 要有路線實際打到`);
    for (const [r, st] of Object.entries(states[enc])) {
      assert.equal(st.party.length, 3, r);
      assert.equal(st.lineage.rank, 4, `${r}：主角階 4`);
      assert.equal(p3c5BossOf(st.party.map((x) => x.id).filter((x) => x !== 'hero').join('+')), enc, `${r}：${enc} 和隊伍（${st.party.map((x) => x.id)}）不一致`);
      if (st.party.some((x) => x.id === 'theo')) assert.ok(st.flags.p3_theo_held, `${r}：theo 在隊伍裡時一定有 p3_theo_held`);
    }
  }
  assert.ok(Object.values(bosses).some((st) => st.party.some((x) => x.id === 'theo') && st.party.some((x) => x.id === 'herb')), '要有老賀伯和西奧都在（_t）的路線');
  const lins = new Set(Object.values(bosses).map((st) => st.lineage.id));
  for (const l of ['trace', 'dream', 'abacus']) assert.ok(lins.has(l), `沒有 ${l} 打到 Boss`);
  assert.ok(Object.keys(bosses).some((r) => r.startsWith('new_')) && Object.keys(bosses).some((r) => r.startsWith('B_')), '新玩家與路線 B 都要打到 Boss');
  assert.ok(Object.values(bosses).some((st) => st.flags.forced_rank4 && st.collapse >= 30), '要有硬喝（崩解 30 以上）的路線打到 Boss');
});

test(`第五章 Boss（第二次的墨衣執事）：實際存檔與三條譜系 × 10 種組合，smart 勝率 ≥ ${BOSS_WIN * 100}%、有人倒下 ≤ ${BOSS_FELL * 100}%，道具與預兆都不用 ≥ ${BOSS_NOOMEN * 100}%`, (t) => {
  let worst = null; let boundNoOmen = 0;
  const check = (label, enc, by) => {
    diag(`${label}（${enc}）：${line(by)}`);
    if (!worst || by.smart.fell > worst.fell) worst = { label, fell: by.smart.fell };
    boundNoOmen = Math.max(boundNoOmen, by.noItemNoOmen.bound);
    assert.ok(by.smart.win >= BOSS_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
    assert.ok(by.smart.fell <= BOSS_FELL, `${label} 有人倒下 ${pct(by.smart.fell)}`);
    assert.ok(by.noItemNoOmen.win >= BOSS_NOOMEN, `${label} 道具與預兆都不用的勝率 ${pct(by.noItemNoOmen.win)}`);
    assert.ok(by.noItemNoOmen.bound <= MAX_BOUND_NOOMEN, `${label} 道具與預兆都不用被定住 ${pct(by.noItemNoOmen.bound)}`);
  };
  for (const [k, v] of Object.entries(res.actual)) check(`實際 ${k}（${v.party.join('＋')}，崩解 ${v.collapse}）`, v.enc, v.by);
  for (const [label, row] of Object.entries(res.boss)) {
    assert.ok(row, `${label} 沒有打到 Boss`);
    assert.equal(Object.keys(row).length, 10, `${label} 要有 10 種組合`);
    for (const [pair, { enc, by }] of Object.entries(row)) {
      check(`${label}＋${pair}`, enc, by);
      if (pair.includes('theo')) assert.ok(by.smart.bound <= MAX_BOUND_T, `${label}＋${pair}（Boss 矩陣）被定住 ${pct(by.smart.bound)}`);
    }
  }
  diag(`倒下比例最高：${worst.label} ${pct(worst.fell)}；道具與預兆都不用被定住最多 ${pct(boundNoOmen)}`);
});

test(`第五章 Boss 的定身：有西奧在隊上的組合（一律 _t）smart 被定身的回合比例 ≤ ${MAX_BOUND_T * 100}%、定身全開 ≤ ${MAX_BOUND_ALL * 100}%、只會攻擊加上定身全開 ≤ ${MAX_BOUND_MASH * 100}%；只會攻擊加上定身，有人倒下不會變多`, (t) => {
  let mid = 0; const mx = { smart: 0, bindAll: 0, bindMash: 0 };
  for (const [label, row] of Object.entries(res.bind)) {
    assert.ok(row, `${label} 沒有打到 Boss`);
    for (const [pair, { enc, by }] of Object.entries(row)) {
      diag(`${label}＋${pair}（${enc}）：${line(by)}`);
      for (const k of Object.keys(mx)) mx[k] = Math.max(mx[k], by[k].bound);
      assert.equal(enc, 'enc_p3c5_boss_t', `${label}＋${pair}：有西奧一律開 _t`);
      assert.ok(by.smart.bound <= MAX_BOUND_T, `${label}＋${pair} 被定住 ${pct(by.smart.bound)}`);
      assert.ok(by.bindAll.bound <= MAX_BOUND_ALL, `${label}＋${pair} 定身全開被定住 ${pct(by.bindAll.bound)}`);
      assert.ok(by.bindMash.bound <= MAX_BOUND_MASH, `${label}＋${pair} 只會攻擊加上定身全開被定住 ${pct(by.bindMash.bound)}`);
      if (by.mash.fell >= 0.1 && by.mash.fell <= 0.9) {
        mid++;
        assert.ok(by.bindMash.fell <= by.mash.fell, `${label}＋${pair} 只會攻擊加上定身的有人倒下 ${pct(by.bindMash.fell)}（只會攻擊 ${pct(by.mash.fell)}）`);
      }
    }
  }
  diag(`被定住的最大值：smart ${pct(mx.smart)}、定身全開 ${pct(mx.bindAll)}、只會攻擊加上定身全開 ${pct(mx.bindMash)}；只會攻擊的有人倒下落在 10～90% 的組合：${mid} 個`);
  assert.ok(mid >= MIN_MASH_MID, `只會攻擊的有人倒下落在 10～90% 的組合只有 ${mid} 個，bindMash 與 mash 的比較快要沒有意義了`);
});

test('第二次的墨衣執事的技能與遭遇（結構斷言：數值改掉要重量平衡）：比第三章的執事強、_h 少一個手下、_t 數值加強不加人；同時最多 3 個敵人', () => {
  const en = (id) => data.enemies.find((x) => x.id === id);
  const enc = (id) => data.encounters.find((e) => e.id === id);
  assert.deepEqual(numberProblems(data), [], '第二次的墨衣執事的數值上下限（見 numberProblems）');
  const c3 = en('ink_deacon'); const base = en('ink_deacon_p3c5'); const h = en('ink_deacon_p3c5_h'); const tt = en('ink_deacon_p3c5_t');
  assert.ok(base.stats.hp > c3.stats.hp && base.stats.def > c3.stats.def && base.stats.will > c3.stats.will && base.stats.atk >= c3.stats.atk, '第五章的執事數值比第三章高（生命、防禦、意志高，攻擊不低於第三章）');
  for (const e of [base, h, tt]) {
    assert.equal(e.rank, 6, `${e.id} 的階位是 6`);
    assert.equal(e.sprite, 'ink_deacon', `${e.id} 的外觀`);
    assert.ok(e.skills.includes('high_tide') && e.skills.includes('beckon'), `${e.id} 沿用第三章的【漲潮】【招手】`);
    assert.equal(e.phases.length, 1);
    assert.equal(e.phases[0].hp_lte_pct, 50);
    assert.equal(e.phases[0].dialogue, 'dlg_p3c5_boss_phase2');
  }
  assert.deepEqual(data.skills.find((x) => x.id === 'beckon').effects, [{ type: 'summon', enemy: 'ink_acolyte', max: 2 }], '召喚 ink_acolyte 最多 2 個');
  assert.ok(h.stats.hp < base.stats.hp && h.stats.atk < base.stats.atk, '_h 的生命、攻擊比較低');
  assert.ok(tt.stats.hp >= base.stats.hp && tt.stats.atk >= base.stats.atk && tt.stats.def > base.stats.def && tt.stats.will > base.stats.will, '_t 的數值要比較強（防禦、意志更高，生命、攻擊不低於基準版）');
  assert.deepEqual(enc('enc_p3c5_boss').enemies, ['ink_deacon_p3c5', 'ink_acolyte']);
  assert.deepEqual(enc('enc_p3c5_boss_h').enemies, ['ink_deacon_p3c5_h'], '_h 少一個手下');
  assert.deepEqual(enc('enc_p3c5_boss_t').enemies, ['ink_deacon_p3c5_t'], '_t 只有 ink_deacon_p3c5_t');
  for (const id of ['enc_p3c5_boss', 'enc_p3c5_boss_h', 'enc_p3c5_boss_t']) {
    assert.equal(enc(id).can_flee, false);
    assert.ok(enc(id).enemies.length <= 3, `${id} 初始最多 3 人`);

    const aco = Math.max(enc(id).enemies.filter((x) => x === 'ink_acolyte').length, 2);
    assert.equal(enc(id).enemies.filter((x) => x !== 'ink_acolyte').length + aco, 3, `${id} 同時最多 3 個敵人（含 ink_acolyte 2）`);
    assert.equal(enc(id).on_win.dialogue, 'dlg_p3c5_boss_after');
  }
});

for (const [label, mutate, re] of [
  ['執事 hp 加到 330', (d) => { d.enemies.find((x) => x.id === 'ink_deacon_p3c5').stats.hp = 330; }, /執事 hp 330/],
  ['執事 atk 加到 17', (d) => { d.enemies.find((x) => x.id === 'ink_deacon_p3c5').stats.atk = 17; }, /執事 atk 17/],
  ['執事 spd 拉到 10', (d) => { d.enemies.find((x) => x.id === 'ink_deacon_p3c5').stats.spd = 10; }, /執事 spd 10/],
  ['_h 的執事改用一般的潑墨', (d) => { const e = d.enemies.find((x) => x.id === 'ink_deacon_p3c5_h'); e.skills = e.skills.map((s) => (s === 'splash_ink_h' ? 'splash_ink' : s)); }, /ink_deacon_p3c5_h 的潑墨要是 splash_ink_h/],
  ['_h 的執事 hp 加到 270', (d) => { d.enemies.find((x) => x.id === 'ink_deacon_p3c5_h').stats.hp = 270; }, /_h 的執事 hp 270/],
  ['_t 的執事意志壓到 46', (d) => { d.enemies.find((x) => x.id === 'ink_deacon_p3c5_t').stats.will = 46; }, /_t 的執事 will 46/],
  ['_t 的執事 spd 拉到 10', (d) => { d.enemies.find((x) => x.id === 'ink_deacon_p3c5_t').stats.spd = 10; }, /_t 的執事 spd 10/],
  ['基準版 _t 的招手改成身邊還有一個同伴也叫', (d) => { d.enemies.find((x) => x.id === 'ink_deacon_p3c5_t').phases[0].add_ai[0].if.allies_lte = 2; }, /ink_deacon_p3c5_t 招手的 allies_lte 2/],
]) {
  test(`破壞實驗（第五章平衡）：${label} → 數值的上下限擋得下`, () => {
    const d = structuredClone(data);
    mutate(d);
    assert.match(numberProblems(d).join('\n'), re);
  });
}
