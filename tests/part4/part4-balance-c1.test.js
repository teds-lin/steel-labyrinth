// 自動產生的檔案，不要直接修改。
import { runPart4Sim, designContext4, ROUTES_P4, p4c1BossOf, loadEngine } from '../lib/part4-replay.js';
import { test, beforeAll as before, afterAll as after, vi } from 'vitest';
vi.setConfig({ testTimeout: 1_800_000, hookTimeout: 1_800_000 });
const diag = (m) => { if (process.env.P4_BAL_LOG === '1') console.log(m); };
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const pub = here;
const LOG = process.env.P4_BAL_LOG === '1';
const STAIRS = 'enc_p4c1_stairs';
const BOSSES = ['enc_p4c1_boss', 'enc_p4c1_boss_h', 'enc_p4c1_boss_t'];
const RUNS_STAIRS = 100;
const RUNS_BOSS = 200;
const RUNS_LOG = 100;
const MIN_WIN = 0.98; const MAX_FELL = 0.2;
const BOSS_WIN = 0.9; const BOSS_FELL = 0.33; const BOSS_NOOMEN = 0.6; const MAX_BOUND_T = 0.7; const MAX_BOUND_NOOMEN = 0.85;
const ALLY = ['ada', 'marlo', 'herb', 'nara', 'theo'];
const PAIRS = ALLY.flatMap((a, i) => ALLY.slice(i + 1).map((b) => [a, b]));
const isRouteB = (r) => r.start.kind.startsWith('nameless_');
const MAIN = ROUTES_P4.filter((r) => !isRouteB(r));
const FLEE = [2, 4];
const swap = (st, p) => ({ ...st, party: [st.party[0], ...p.map((id) => ({ id, hp: null, sp: null }))] });
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const line = (by) => Object.entries(by).map(([n, v]) => `${n} ${pct(v.win)}／${pct(v.fell)}${v.bound !== undefined ? `（定住 ${pct(v.bound)}）` : ''}`).join('；');
const isBoss = (id) => /^lamp_setter/.test(id);
const allyKey = (st) => st.party.map((x) => x.id).filter((x) => x !== 'hero').join('+');

export const STATS_C1 = {
  remnant_chanter: { hp: 58, sp: 999, atk: 12, def: 5, spd: 9, will: 8, eva: 3 },
  lamp_setter: { hp: 320, sp: 999, atk: 17, def: 9, spd: 10, will: 20, eva: 0 },
  lamp_setter_h: { hp: 260, sp: 999, atk: 15, def: 8, spd: 10, will: 20, eva: 0 },
  lamp_setter_t: { hp: 340, sp: 999, atk: 15, def: 10, spd: 10, will: 55, eva: 0 },
};

export const SKILLS_C1 = {
  chorus_p4: { cost: { sp: 1 }, target: 'ally_all', effects: [{ type: 'buff', stat: 'atk', pct: 30, turns: 2 }] },
  hush_touch: { cost: { sp: 1 }, target: 'enemy', effects: [{ type: 'status', status: 'silence', chance: 75, turns: 2 }] },
  hush_touch_h: { cost: { sp: 1 }, target: 'enemy', effects: [{ type: 'status', status: 'silence', chance: 45, turns: 2 }] },
  sink_hand: { cost: { sp: 1 }, target: 'enemy', effects: [{ type: 'damage', power: 115 }, { type: 'debuff', stat: 'spd', pct: 25, turns: 2 }] },
  turn_away: { cost: { sp: 1 }, target: 'self', effects: [{ type: 'buff', stat: 'will', pct: 50, turns: 3 }, { type: 'buff', stat: 'def', pct: 30, turns: 3 }] },
};
const PHASES_SETTER = [{ hp_lte_pct: 50, add_ai: [{ skill: 'turn_away', weight: 1 }], dialogue: 'dlg_p4c1_boss_phase2' }];
const aiSetter = (hush) => [{ skill: 'sink_hand', weight: 2 }, { skill: hush, weight: 1, if: { turn_gte: 2 } }, { skill: 'attack', weight: 2 }];

export const AI_C1 = {
  remnant_chanter: { ai: [{ skill: 'chorus_p4', weight: 1, if: { turn_gte: 2 } }, { skill: 'attack', weight: 2 }], phases: null },
  lamp_setter: { ai: aiSetter('hush_touch'), phases: PHASES_SETTER },
  lamp_setter_h: { ai: aiSetter('hush_touch_h'), phases: PHASES_SETTER },
  lamp_setter_t: { ai: aiSetter('hush_touch'), phases: PHASES_SETTER },
};

let out; let data; let engine; let res; const states = {}; const seconds = {};

before(async () => {
  out = join(here, 'web', 'data');
  await runPart4Sim(out, { ...designContext4(), onBattle: (route, encId, st) => {
    if (!/^enc_p4c1_/.test(encId)) return;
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
      let win = 0; let fell = 0; let act = 0; let skip = 0;
      for (let seed = 1; seed <= runs; seed++) {
        const r = engine.simulate(enc, st, data, seed, pol[name]);
        if (r.outcome === 'victory') win++;
        if (r.battle.units.some((u) => u.side === 'party' && !u.alive)) fell++;
        const boss = r.battle.units.find((u) => isBoss(u.id));
        if (boss) for (const e of r.log) { if (e.uid !== boss.uid) continue; if (e.type === 'action') act++; else if (e.type === 'bind_skip') skip++; }
      }
      by[name] = { win: win / runs, fell: fell / runs, ...(BOSSES.includes(enc) ? { bound: skip / Math.max(1, skip + act) } : {}) };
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
  res = { actual: {}, fled: {}, rebuilt: {}, stairs: {}, boss: {} };
  for (const enc of [STAIRS, ...BOSSES]) {
    for (const [route, st] of Object.entries(states[enc] ?? {})) {
      res.actual[`${enc}｜${route}`] = { enc, route, party: allyKey(st), by: m(enc, st, enc === STAIRS ? RUNS_STAIRS : RUNS_BOSS, enc === STAIRS ? fixedPlan : bossPlan) };
    }
  }
  for (const r of MAIN.filter((x) => FLEE.includes(x.n))) {
    const st = states[STAIRS]?.[r.id];
    const st2 = st ? fled(STAIRS, st) : null;
    res.rebuilt[r.id] = st2;
    if (st2) res.fled[r.id] = { party: allyKey(st2), hp: st2.party.map((x) => x.hp ?? '滿').join('／'), by: m(STAIRS, st2, RUNS_STAIRS, fixedPlan) };
  }
  const bossStates = Object.assign({}, ...BOSSES.map((e) => states[e] ?? {}));
  for (const r of MAIN) {
    const ss = states[STAIRS]?.[r.id]; const sb = bossStates[r.id];
    res.stairs[r.id] = ss ? Object.fromEntries(PAIRS.map((p) => [p.join('+'), m(STAIRS, swap(ss, p), RUNS_STAIRS, fixedPlan)])) : null;
    res.boss[r.id] = sb ? Object.fromEntries(PAIRS.map((p) => { const enc = p4c1BossOf(p.join('+')); return [p.join('+'), { enc, by: m(enc, swap(sb, p), RUNS_BOSS, bossPlan) }]; })) : null;
  }
});


test(`第一章：主線 8 條都打到 ${STAIRS} 與 Boss（依隊伍開版本），主角階 3、隊伍三人；路線 B 不打第一章的戰鬥`, () => {
  assert.equal(MAIN.length, 8);
  for (const r of MAIN) assert.ok(states[STAIRS]?.[r.id], `#${r.n} ${r.id} 沒有打到 ${STAIRS}`);
  const bosses = Object.assign({}, ...BOSSES.map((e) => states[e] ?? {}));
  for (const r of MAIN) assert.ok(bosses[r.id], `#${r.n} ${r.id} 沒有打到 Boss`);
  for (const r of ROUTES_P4.filter(isRouteB)) {
    for (const e of [STAIRS, ...BOSSES]) assert.ok(!states[e]?.[r.id], `路線 B ${r.id} 不應該打到 ${e}`);
  }
  for (const enc of BOSSES) {
    assert.ok(Object.keys(states[enc] ?? {}).length > 0, `${enc} 要有路線實際打到`);
    for (const [route, st] of Object.entries(states[enc])) {
      assert.equal(st.party.length, 3, route);
      assert.equal(st.lineage.rank, 3, route);
      assert.equal(p4c1BossOf(allyKey(st)), enc, `${route}：${enc} 和隊伍（${allyKey(st)}）不一致`);
      assert.ok(st.party.every((x) => x.hp === null), `${route}：Boss 前要休息過（全員回滿）`);
    }
  }
  assert.deepEqual([...new Set(MAIN.map((r) => states[STAIRS][r.id].lineage.id))].sort(), ['abacus', 'dream', 'trace']);
});

test(`第一章 ${STAIRS}：實際存檔、逃跑後、主線 8 條 × 10 種組合，smart 勝率 ≥ ${MIN_WIN * 100}%、有人倒下 ≤ ${MAX_FELL * 100}%`, (t) => {
  let worst = null;
  const check = (label, by) => {
    diag(`${label}：${line(by)}`);
    if (!worst || by.smart.fell > worst.fell || (by.smart.fell === worst.fell && by.smart.win < worst.win)) worst = { label, ...by.smart };
    assert.ok(by.smart.win >= MIN_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
    assert.ok(by.smart.fell <= MAX_FELL, `${label} 有人倒下 ${pct(by.smart.fell)}`);
  };
  for (const [k, v] of Object.entries(res.actual).filter(([, v]) => v.enc === STAIRS)) check(`實際 ${k}（${v.party}）`, v.by);
  for (const [route, v] of Object.entries(res.fled)) check(`逃跑後 ${route}（${v.party}，生命 ${v.hp}）`, v.by);
  for (const [route, row] of Object.entries(res.stairs)) {
    assert.ok(row, `${route} 沒有打到 ${STAIRS}`);
    assert.equal(Object.keys(row).length, 10);
    for (const [pair, by] of Object.entries(row)) check(`${route}＋${pair}`, by);
  }
  diag(`最差：${worst.label} 勝率 ${pct(worst.win)}、有人倒下 ${pct(worst.fell)}`);
});

test(`第一章 ${STAIRS} 的逃跑：#2、#4 的逃跑後存檔重建得出來、真的帶傷，而且和實際走法第二次開打前的存檔一致`, () => {
  const pick = (st) => ({ party: st.party, items: st.items, ammo: st.ammo, collapse: st.collapse, lineage: st.lineage });
  for (const r of MAIN.filter((x) => FLEE.includes(x.n))) {
    const st = res.rebuilt[r.id];
    assert.ok(st, `#${r.n} ${r.id} 逃不掉（200 個 seed 都沒逃成）`);
    assert.ok(st.party.some((m) => m.hp !== null), `#${r.n} ${r.id} 逃跑後應該帶傷`);
  }
  const act = seconds[STAIRS] ?? {};
  const n = Object.keys(act).length;
  assert.ok(n === 0 || n === FLEE.length, `第二次開打前的存檔只收到 ${n} 條（應該是 #2、#4 都有）`);
  for (const r of MAIN.filter((x) => FLEE.includes(x.n))) if (act[r.id]) assert.deepEqual(pick(res.rebuilt[r.id]), pick(act[r.id]), `#${r.n} ${r.id}`);
});

test(`第一章 Boss：實際存檔與主線 8 條 × 10 種組合，smart 勝率 ≥ ${BOSS_WIN * 100}%、有人倒下 ≤ ${BOSS_FELL * 100}%、noItemNoOmen ≥ ${BOSS_NOOMEN * 100}%；theo 在隊上時被定住 ≤ ${MAX_BOUND_T * 100}%、noItemNoOmen 被定住 ≤ ${MAX_BOUND_NOOMEN * 100}%`, (t) => {
  const worst = {};
  const check = (label, enc, by, theo) => {
    diag(`${label}（${enc}）：${line(by)}`);
    const w = (worst[enc] ??= { win: [1, ''], fell: [0, ''], no: [1, ''], bound: [0, ''] });
    if (by.smart.win < w.win[0]) w.win = [by.smart.win, label];
    if (by.smart.fell > w.fell[0]) w.fell = [by.smart.fell, label];
    if (by.noItemNoOmen.win < w.no[0]) w.no = [by.noItemNoOmen.win, label];
    if (theo && by.smart.bound > w.bound[0]) w.bound = [by.smart.bound, label];
    assert.ok(by.smart.win >= BOSS_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
    assert.ok(by.smart.fell <= BOSS_FELL, `${label} 有人倒下 ${pct(by.smart.fell)}`);
    assert.ok(by.noItemNoOmen.win >= BOSS_NOOMEN, `${label} noItemNoOmen 勝率 ${pct(by.noItemNoOmen.win)}`);
    if (theo) assert.ok(by.smart.bound <= MAX_BOUND_T, `${label} 被定住 ${pct(by.smart.bound)}`);
    assert.ok(by.noItemNoOmen.bound <= MAX_BOUND_NOOMEN, `${label} noItemNoOmen 被定住 ${pct(by.noItemNoOmen.bound)}`);
  };
  for (const [k, v] of Object.entries(res.actual).filter(([, v]) => v.enc !== STAIRS)) check(`實際 ${k}（${v.party}）`, v.enc, v.by, v.party.includes('theo'));
  for (const [route, row] of Object.entries(res.boss)) {
    assert.ok(row, `${route} 沒有打到 Boss`);
    assert.equal(Object.keys(row).length, 10);
    for (const [pair, { enc, by }] of Object.entries(row)) {
      assert.equal(enc, p4c1BossOf(pair));
      check(`${route}＋${pair}`, enc, by, pair.includes('theo'));
    }
  }
  for (const [enc, w] of Object.entries(worst)) {
    diag(`${enc} 最差：smart 勝率 ${pct(w.win[0])}（${w.win[1] || '-'}）、有人倒下 ${pct(w.fell[0])}（${w.fell[1] || '-'}）、noItemNoOmen ${pct(w.no[0])}（${w.no[1] || '-'}）${enc.endsWith('_t') ? `、定住 ${pct(w.bound[0])}（${w.bound[1] || '-'}）` : ''}`);
  }
});

const BASIC_ALWAYS = ['attack']; const BASIC_HARMLESS = ['guard'];
const HURTS = new Set(['damage', 'delayed_damage', 'dot']);

function enemySpIssues(d) {
  const out = [];
  const skill = (s) => d.skills.find((x) => x.id === s);
  const ids = new Set(d.encounters.filter((e) => /^enc_p4/.test(e.id)).flatMap((e) => e.enemies));
  for (const id of [...ids]) {
    const e = d.enemies.find((x) => x.id === id);
    for (const s of e?.skills ?? []) for (const ef of skill(s)?.effects ?? []) if (ef.type === 'summon') ids.add(ef.enemy);
  }
  if (!ids.size) out.push('沒有終部遭遇的敵人');
  for (const id of ids) {
    const e = d.enemies.find((x) => x.id === id);
    if (!e) { out.push(`找不到 ${id}`); continue; }

    const used = [...new Set([...(e.skills ?? []), ...(e.ai ?? []).map((r) => r?.skill), ...(e.phases ?? []).flatMap((p) => (p?.add_ai ?? []).map((r) => r?.skill))].filter((x) => typeof x === 'string'))];
    const harmless = !used.some((s) => (skill(s)?.effects ?? []).some((ef) => HURTS.has(ef.type)));
    const basic = new Set([...BASIC_ALWAYS, ...(harmless ? BASIC_HARMLESS : [])]);
    if (!(e.stats.sp >= 999)) out.push(`${id} 的 stats.sp ${e.stats.sp}`);
    for (const s of used.filter((x) => !basic.has(x))) if (!((skill(s)?.cost?.sp ?? 0) >= 1)) out.push(`${id} 的 ${s} 要耗靈力`);
    if (!(e.ai ?? []).some((r) => basic.has(r.skill) && !r.if)) out.push(`${id} 要有一條沒有 if 的普通攻擊（${[...basic].join('／')}）`);
  }
  return out;
}
test('終部敵人的靈力：enc_p4* 遭遇出現的敵人（含召喚），普通攻擊（攻擊；不傷人的敵人另外認防禦）以外的技能都要 cost.sp ≥ 1、stats.sp ≥ 999，AI 有一條沒有 if 的普通攻擊', () => {
  assert.deepEqual(enemySpIssues(data), []);
});
test('終部敵人的靈力（成對）：【防禦】只算不傷人的敵人的普通攻擊——會傷人的敵人只靠沒有 if 的【防禦】要抓到、不耗靈力的【防禦】也要抓到；不傷人的敵人照樣通過', () => {
  const sk = [{ id: 'attack', effects: [{ type: 'damage' }] }, { id: 'guard', effects: [{ type: 'buff' }] }, { id: 'hit_x', cost: { sp: 1 }, effects: [{ type: 'damage' }] }, { id: 'calm_x', cost: { sp: 1 }, effects: [{ type: 'debuff' }] }];
  const foe = (id, skills, ai) => ({ id, stats: { sp: 999 }, skills, ai });
  const mk = (enemies) => ({ skills: sk, enemies, encounters: [{ id: 'enc_p4x', enemies: enemies.map((e) => e.id) }] });
  assert.deepEqual(enemySpIssues(mk([foe('soft_x', ['guard', 'calm_x'], [{ skill: 'guard', weight: 1 }, { skill: 'calm_x', weight: 2 }])])), [], '不傷人：沒有 if 的【防禦】通過');
  assert.match(enemySpIssues(mk([foe('hard_x', ['guard', 'hit_x'], [{ skill: 'guard', weight: 1 }, { skill: 'hit_x', weight: 2 }])])).join('\n'), /hard_x 的 guard 要耗靈力[\s\S]*hard_x 要有一條沒有 if 的普通攻擊/, '會傷人：【防禦】不算普通攻擊');
  assert.deepEqual(enemySpIssues(mk([foe('hard_y', ['attack', 'hit_x'], [{ skill: 'attack', weight: 1 }, { skill: 'hit_x', weight: 2 }])])), [], '會傷人、有沒有 if 的攻擊：通過');

  assert.match(enemySpIssues(mk([foe('hard_ai', ['guard'], [{ skill: 'guard', weight: 1 }, { skill: 'hit_x', weight: 2, if: { turn_gte: 2 } }])])).join('\n'), /hard_ai 要有一條沒有 if 的普通攻擊/, '傷害招只在 ai');
  assert.match(enemySpIssues(mk([{ ...foe('hard_ph', ['guard'], [{ skill: 'guard', weight: 1 }]), phases: [{ hp_lte_pct: 50, add_ai: [{ skill: 'hit_x', weight: 1 }] }] }])).join('\n'), /hard_ph 要有一條沒有 if 的普通攻擊/, '傷害招只在 add_ai');
  assert.deepEqual(enemySpIssues(mk([{ ...foe('soft_ph', ['guard'], [{ skill: 'guard', weight: 1 }]), phases: [{ hp_lte_pct: 50, add_ai: [{ skill: 'calm_x', weight: 1 }] }] }])), [], '不傷人的階段招式照樣通過');
});

test('第一章的敵人與遭遇（結構斷言：改數值要重量平衡並更新敵人資料的備註與測試檔頭）', () => {
  const sk = (id) => data.skills.find((x) => x.id === id);
  const en = (id) => data.enemies.find((x) => x.id === id);
  const enc = (id) => data.encounters.find((x) => x.id === id);
  for (const [id, stats] of Object.entries(STATS_C1)) assert.deepEqual(en(id)?.stats, stats, `${id} 的數值改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭`);
  for (const [id, v] of Object.entries(SKILLS_C1)) assert.deepEqual({ cost: sk(id)?.cost, target: sk(id)?.target, effects: sk(id)?.effects }, v, `${id} 的效果改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭`);
  for (const [id, v] of Object.entries(AI_C1)) assert.deepEqual({ ai: en(id)?.ai, phases: en(id)?.phases ?? null }, v, `${id} 的 AI 或階段改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭`);
  assert.deepEqual(sk('chorus_p4').effects, [{ type: 'buff', stat: 'atk', pct: 30, turns: 2 }]);
  assert.equal(sk('chorus_p4').target, 'ally_all');
  for (const id of ['hush_touch', 'hush_touch_h']) {
    assert.equal(sk(id).target, 'enemy');
    assert.ok(sk(id).effects.some((e) => e.type === 'status' && e.status === 'silence' && e.chance > 0 && e.chance < 100), `${id} 是禁聲機率`);
  }
  assert.ok(sk('hush_touch_h').effects[0].chance < sk('hush_touch').effects[0].chance, '_h 的禁聲機率比較低');
  assert.ok(sk('sink_hand').effects.some((e) => e.type === 'damage') && sk('sink_hand').effects.some((e) => e.type === 'debuff' && e.stat === 'spd'), 'sink_hand：傷害＋速度下降');
  assert.equal(sk('turn_away').target, 'self');
  assert.deepEqual(sk('turn_away').effects.map((e) => `${e.type}:${e.stat}`).sort(), ['buff:def', 'buff:will']);
  for (const id of ['lamp_setter', 'lamp_setter_h', 'lamp_setter_t']) {
    const e = en(id);
    assert.equal(e.sprite, 'lamp_setter');
    assert.equal(e.phases.length, 1);
    assert.equal(e.phases[0].hp_lte_pct, 50);
    assert.equal(e.phases[0].dialogue, 'dlg_p4c1_boss_phase2');
    assert.deepEqual(e.phases[0].add_ai.map((r) => r.skill), ['turn_away']);
    assert.ok(!e.ai.some((r) => r.skill === 'turn_away'), `${id} 第一階段不用 turn_away`);
    assert.deepEqual(e.drops, []);
  }
  const base = en('lamp_setter').stats; const h = en('lamp_setter_h').stats; const tt = en('lamp_setter_t').stats;
  assert.ok(h.hp < base.hp && h.atk < base.atk, '_h 的生命、攻擊比較低');

  assert.ok(tt.hp > base.hp && tt.def >= base.def && tt.will > base.will, '_t 的 hp、def、will 比較高');
  assert.ok(tt.atk < base.atk, 'lamp_setter_t 的 atk 刻意比 lamp_setter 低（拿掉 remnant_chanter 之後的量測）');
  assert.deepEqual(enc(STAIRS).enemies, ['remnant_chanter', 'remnant_chanter']);
  assert.equal(enc(STAIRS).can_flee, true);
  assert.deepEqual(enc('enc_p4c1_boss').enemies, ['lamp_setter', 'remnant_chanter']);
  assert.deepEqual(enc('enc_p4c1_boss_h').enemies, ['lamp_setter_h']);
  assert.deepEqual(enc('enc_p4c1_boss_t').enemies, ['lamp_setter_t'], 'enc_p4c1_boss_t 只有 lamp_setter_t');
  for (const id of BOSSES) {
    assert.equal(enc(id).can_flee, false);
    assert.equal(enc(id).on_win.dialogue, 'dlg_p4c1_boss_after');
    assert.ok(enc(id).enemies.length <= 3);
  }
});
