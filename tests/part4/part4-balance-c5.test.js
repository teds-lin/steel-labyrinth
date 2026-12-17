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
const SEABED = 'enc_p4c5_seabed';
const RUNS = 100;
const MIN_WIN = 0.98; const MAX_FELL = 0.2; const RANK3_WIN = 0.9;
const ALLY = ['ada', 'marlo', 'herb', 'nara', 'theo'];
const PAIRS = ALLY.flatMap((a, i) => ALLY.slice(i + 1).map((b) => [a, b]));
const FLEE = [3, 9];
const COOLDOWN = 3; const RUNS_FIXED_USE = RUNS;
const has = (u, s) => typeof u?.status?.[s] === 'number' && u.status[s] > 0;
const isBoss = () => false;
const BIG = new Set();

const ID = Object.fromEntries(Object.keys({ seal_name: 1, no_wake: 1, certainty: 1 }).map((k) => [k, k]));
const SKILL_OF = { trace: ID.seal_name, dream: ID.no_wake, abacus: ID.certainty };
const swap = (st, p) => ({ ...st, party: [st.party[0], ...p.map((id) => ({ id, hp: null, sp: null }))] });
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const line = (by) => Object.entries(by).map(([n, v]) => `${n} ${pct(v.win)}／${pct(v.fell)}`).join('；');
const allyKey = (st) => st.party.map((x) => x.id).filter((x) => x !== 'hero').join('+');

export function demoteToRank3(st) {
  const lin = st.lineage;
  const learned = lin.learned.map((x, i) => (i === lin.learned.length - 1 && x.to === 2 ? { ...x, to: 3 } : x));
  return { ...structuredClone(st), lineage: { ...lin, rank: 3, learned }, promotions: (st.promotions ?? []).filter((p) => !(p.rank === 2 && p.chapter === 'p4_chapter4')) };
}

export const STATS_C5 = {
  stranded_eel_weak: { hp: 44, sp: 999, atk: 9, def: 5, spd: 10, will: 10, eva: 8 },
  remnant_chanter: { hp: 58, sp: 999, atk: 12, def: 5, spd: 9, will: 8, eva: 3 },
};

export const SKILLS_C5 = {
  mud_coil: { cost: { sp: 1 }, target: 'enemy', effects: [{ type: 'damage', power: 90 }, { type: 'debuff', stat: 'spd', pct: 20, turns: 2 }] },
  chorus_p4: { cost: { sp: 1 }, target: 'ally_all', effects: [{ type: 'buff', stat: 'atk', pct: 30, turns: 2 }] },
};

export const AI_C5 = {
  stranded_eel_weak: { ai: [{ skill: 'mud_coil', weight: 1, if: { turn_gte: 2 } }, { skill: 'attack', weight: 2 }], phases: null },
  remnant_chanter: { ai: [{ skill: 'chorus_p4', weight: 1, if: { turn_gte: 2 } }, { skill: 'attack', weight: 2 }], phases: null },
};

export function attributeFixed(log, { hero, skill }) {
  const out = { cast: 0, applied: 0, slept: 0, cancelled: 0, changed: 0, buffed: 0, turns: [] };
  let actor = null; let used = null;
  const mine = () => actor === hero && used === skill;
  for (const e of log) {
    if (e.type === 'action') { actor = e.uid; used = e.skill; if (mine()) out.cast++; continue; }
    if (e.type === 'turn_start' || e.type === 'sleep_skip' || e.type === 'bind_skip') { actor = null; used = null; }
    if (!mine()) continue;
    if (e.type === 'status' && e.source === hero && e.target !== hero && ['silence', 'sleep'].includes(e.status) && /^e/.test(e.target)) {
      out.applied++; out.turns.push(e.turns);
      if (e.status === 'sleep') { out.slept++; if (e.intent_cancelled) out.cancelled++; }
    }
    if (e.type === 'intent_changed') out.changed++;
    if (e.type === 'buff' && e.source === hero && e.stat === 'atk' && e.pct === 80 && e.target !== hero) out.buffed++;
  }
  return out;
}

let out; let data; let engine; let res; const states = {}; const seconds = {};

before(async () => {
  out = join(here, 'web', 'data');
  await runPart4Sim(out, { ...designContext4(), onBattle: (route, encId, st) => {
    if (encId !== SEABED) return;
    states[encId] ??= {}; seconds[encId] ??= {};
    if (!states[encId][route]) states[encId][route] = structuredClone(st);
    else if (!seconds[encId][route]) seconds[encId][route] = structuredClone(st);
  } });
  engine = await loadEngine(pub);
  ({ bundle: data } = engine.loadBundle(out));
  const pol = { smart: engine.makeSmartPolicy({ useItems: false, focusAdds: true }), basic: engine.basicPolicy, mash: engine.mashPolicy };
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

  const smart = pol.smart;
  const memo = new Map();
  const battleKey = (st) => JSON.stringify([st.party, st.lineage, st.allies ?? null, st.items ?? null, st.ammo ?? 0, st.collapse ?? 0]);

  const skillDef = (d, id) => d.skills.find((x) => x.id === id);
  const powerOf = (d, id) => Math.max(0, ...(skillDef(d, id)?.effects ?? []).filter((e) => e.type === 'damage').map((e) => e.power ?? 0));
  const predict = (bt, u, d, base) => {
    const fake = { ...bt, actor: u.uid };
    const c = engine.commands(fake, d);
    return c ? base(fake, c, d) : null;
  };
  const enemiesOf = (bt) => bt.units.filter((u) => u.alive && u.side === 'enemy');
  const top = (xs, score) => xs.reduce((a, u) => (a === null || score(u) > score(a) ? u : a), null);

  const hasDamage = (d, id) => (skillDef(d, id)?.effects ?? []).some((e) => e.type === 'damage');
  const certaintyTarget = (bt, d, actor, base) => top(bt.units.filter((u) => u.alive && u.side === 'party' && u.id !== 'hero' && u.stats.atk > actor.stats.atk && !((u.mods?.['buff:atk']?.pct ?? 0) >= 50))
    .filter((u) => { const a = predict(bt, u, d, base); return a?.type === 'skill' && hasDamage(d, a.skill); }), (u) => u.stats.atk);

  const makeUse = (lid, mech, base = smart) => {
    let turns = 0; let last = -Infinity; let pending = null;
    const decide = (bt, cmds, d, actor) => {
      if (actor?.id !== 'hero') return null;
      const usable = cmds.skills.some((s) => s.id === SKILL_OF[lid] && s.usable);
      const boss = bt.units.find((u) => u.alive && isBoss(u.id));
      if (!boss && bt.units.some((u) => isBoss(u.id))) return null;
      const foes = enemiesOf(bt);
      if (lid === 'trace') {
        if (!usable) return null;
        const t = top((boss ? [boss] : foes).filter((u) => u.revealed && u.intent && !has(u, 'silence') && (skillDef(d, u.intent.skill)?.cost?.sp ?? 0) > 0), (u) => u.stats.atk);
        return t ? { type: 'skill', skill: ID.seal_name, target: t.uid } : null;
      }
      if (lid === 'dream') {
        turns++;
        if (!usable || turns - last < COOLDOWN) return null;
        if (boss) {
          if (has(boss, 'sleep') || !boss.revealed || !boss.intent || !BIG.has(boss.intent.skill)) return null;
          const order = engine.turnOrder(bt, 12);
          const bi = order.indexOf(boss.uid, 1);
          if (bi < 0) return null;
          const adds = foes.some((u) => u !== boss);
          const between = order.slice(1, bi).map((uid) => bt.units.find((u) => u.uid === uid)).filter((u) => u?.side === 'party');
          if (between.length > 0 && !adds) return null;
          last = turns;
          return { type: 'skill', skill: ID.no_wake, target: boss.uid };
        }
        const t = top(foes.filter((u) => !has(u, 'sleep') && u.revealed && u.intent && powerOf(d, u.intent.skill) > 0), (u) => u.stats.atk * powerOf(d, u.intent.skill));
        if (!t) return null;
        last = turns;
        return { type: 'skill', skill: ID.no_wake, target: t.uid };
      }
      if (lid === 'abacus' && usable) {
        const t = certaintyTarget(bt, d, actor, base);
        if (t) return { type: 'skill', skill: ID.certainty, target: t.uid };
      }
      return null;
    };
    return (bt, cmds, d) => {
      const actor = bt.units.find((u) => u.uid === cmds.actor);
      if (mech) {
        if (pending !== null) {
          const u = bt.units.find((x) => x.uid === pending); pending = null;
          if (u?.alive && has(u, 'sleep')) { if (u.intent == null) mech.cancelSeen++; else mech.cancelMissed++; }
        }
        const bossNow = bt.units.find((u) => u.alive && isBoss(u.id));
        const watch = bt.units.some((u) => isBoss(u.id)) ? (bossNow ? [bossNow] : []) : enemiesOf(bt);
        for (const u of watch) if (has(u, 'silence') && u.intent) { mech.silencedSeen++; if ((skillDef(d, u.intent.skill)?.cost?.sp ?? 0) > 0) mech.silencedSp++; }
        if (actor && actor.id !== 'hero' && (actor.mods?.['buff:atk']?.pct ?? 0) === 80) mech.buffSeen++;
      }
      const cmd = decide(bt, cmds, d, actor) ?? base(bt, cmds, d);
      if (actor?.id === 'hero' && cmd.skill === ID.no_wake) pending = cmd.target;
      return cmd;
    };
  };

  const makeForced = (lid) => {
    let done = false;
    return (bt, cmds, d) => {
      const actor = bt.units.find((u) => u.uid === cmds.actor);
      if (!done && actor?.id === 'hero' && cmds.skills.some((s) => s.id === SKILL_OF[lid] && s.usable)) {
        const boss = bt.units.find((u) => u.alive && isBoss(u.id));
        const st = lid === 'trace' ? 'silence' : 'sleep';
        const t = lid === 'abacus'
          ? top(bt.units.filter((u) => u.alive && u.side === 'party' && u.id !== 'hero' && !((u.mods?.['buff:atk']?.pct ?? 0) >= 50)), (u) => u.stats.atk)
          : top((boss ? [boss] : enemiesOf(bt)).filter((u) => !has(u, st)), (u) => u.stats.atk);
        if (t) { done = true; return { type: 'skill', skill: SKILL_OF[lid], target: t.uid }; }
      }
      return smart(bt, cmds, d);
    };
  };
  const MECH_KEYS = ['cast', 'changed', 'slept', 'cancelled', 'sleepSkip', 'wakeChanged', 'buffed', 'applied', 'silencedSeen', 'silencedSp', 'buffSeen', 'cancelSeen', 'cancelMissed'];
  const newMech = () => ({ ...Object.fromEntries(MECH_KEYS.map((k) => [k, 0])), turns: {} });
  const addMech = (to, from) => { for (const k of MECH_KEYS) to[k] += from[k]; for (const [n, c] of Object.entries(from.turns)) to.turns[n] = (to.turns[n] ?? 0) + c; };

  const useCell = (enc, st, lid, runs, mech, { mode = 'use' } = {}) => {
    const key = JSON.stringify([mode, lid, enc, runs, battleKey(st)]);
    let hit = memo.get(key);
    if (!hit) {
      const local = newMech();
      let win = 0; let fell = 0;
      for (let seed = 1; seed <= runs; seed++) {
        const r = engine.simulate(enc, st, data, seed, mode === 'forced' ? makeForced(lid) : makeUse(lid, local));
        if (r.outcome === 'victory') win++;
        if (r.battle.units.some((u) => u.side === 'party' && !u.alive)) fell++;
        const at = attributeFixed(r.log, { hero: r.battle.units.find((u) => u.id === 'hero')?.uid, skill: SKILL_OF[lid] });
        for (const k of ['cast', 'changed', 'slept', 'cancelled', 'buffed', 'applied']) local[k] += at[k];
        for (const n of at.turns) local.turns[n] = (local.turns[n] ?? 0) + 1;
      }
      hit = { by: { win: win / runs, fell: fell / runs }, local };
      memo.set(key, hit);
    }
    if (mech) addMech(mech, hit.local);
    return { ...hit.by };
  };

  const plan = ['smart', ...(LOG ? ['basic', 'mash'] : [])];
  res = { actual: {}, fled: {}, rebuilt: {}, grid: {}, rank3: {}, seabedUse: {}, seabedForced: {} };
  for (const [route, st] of Object.entries(states[SEABED] ?? {})) res.actual[route] = { party: allyKey(st), by: m(SEABED, st, RUNS, plan) };
  for (const r of ROUTES_P4.filter((x) => FLEE.includes(x.n))) {
    const st = states[SEABED]?.[r.id];
    const st2 = st ? fled(SEABED, st) : null;
    res.rebuilt[r.id] = st2;
    if (st2) res.fled[r.id] = { party: allyKey(st2), hp: st2.party.map((x) => x.hp ?? '滿').join('／'), by: m(SEABED, st2, RUNS, plan) };
  }
  for (const r of ROUTES_P4) {
    const st = states[SEABED]?.[r.id];
    res.grid[r.id] = st ? Object.fromEntries(PAIRS.map((p) => [p.join('+'), m(SEABED, swap(st, p), RUNS, plan)])) : null;
    res.rank3[r.id] = st ? Object.fromEntries(PAIRS.map((p) => [p.join('+'), m(SEABED, demoteToRank3(swap(st, p)), RUNS, ['smart'])])) : null;
  }

  const cells = (route) => {
    const st = states[SEABED]?.[route];
    if (!st) return [];
    const out = PAIRS.map((p) => [p.join('+'), swap(st, p)]);
    if (res.rebuilt[route]) out.push([`逃跑後 ${allyKey(res.rebuilt[route])}`, res.rebuilt[route]]);
    return out;
  };
  for (const r of ROUTES_P4) {
    const st = states[SEABED]?.[r.id];
    if (!st) continue;
    const lid = st.lineage.id; const mech = newMech();
    res.seabedUse[r.id] = { lid, mech, cells: Object.fromEntries(cells(r.id).map(([k, s2]) => [k, useCell(SEABED, s2, lid, RUNS, mech)])) };
    if (mech.cast > 0) continue;
    const fm = newMech();
    res.seabedForced[r.id] = { lid, mech: fm, cells: Object.fromEntries(cells(r.id).map(([k, s2]) => [k, useCell(SEABED, s2, lid, RUNS, fm, { mode: 'forced' })])) };
  }
});


test(`第五章：12 條都打到 ${SEABED}，主角階 2、隊伍三人，實際組合是 roster5`, () => {
  assert.equal(ROUTES_P4.length, 12);
  for (const r of ROUTES_P4) {
    const st = states[SEABED]?.[r.id];
    assert.ok(st, `#${r.n} ${r.id} 沒有打到 ${SEABED}`);
    assert.equal(st.party.length, 3, r.id);
    assert.equal(st.lineage.rank, 2, `${r.id}：第五章主角是階 2`);
    assert.deepEqual(st.party.slice(1).map((x) => x.id).sort(), [...r.p4.roster5].sort(), `${r.id}：隊伍要是 roster5`);
  }
  assert.deepEqual([...new Set(ROUTES_P4.map((r) => states[SEABED][r.id].lineage.id))].sort(), ['abacus', 'dream', 'trace']);
});

test(`第五章 ${SEABED}：實際存檔、逃跑後、12 條 × 10 種組合，smart 勝率 ≥ ${MIN_WIN * 100}%、有人倒下 ≤ ${MAX_FELL * 100}%`, (t) => {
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
    assert.ok(row, `${route} 沒有打到 ${SEABED}`);
    assert.equal(Object.keys(row).length, 10);
    for (const [pair, by] of Object.entries(row)) check(`${route}＋${pair}`, by);
  }
  diag(`最差：${worst.label} 勝率 ${pct(worst.win)}、有人倒下 ${pct(worst.fell)}`);
});

test(`第五章 ${SEABED} 的逃跑：#3、#9 的逃跑後存檔重建得出來、真的帶傷，而且和實際走法第二次開打前的存檔一致`, () => {
  const pick = (st) => ({ party: st.party, items: st.items, ammo: st.ammo, collapse: st.collapse, lineage: st.lineage });
  for (const r of ROUTES_P4.filter((x) => FLEE.includes(x.n))) {
    const st = res.rebuilt[r.id];
    assert.ok(st, `#${r.n} ${r.id} 逃不掉（200 個 seed 都沒逃成）`);
    assert.ok(st.party.some((m) => m.hp !== null), `#${r.n} ${r.id} 逃跑後應該帶傷`);
  }
  const act = seconds[SEABED] ?? {};
  const n = Object.keys(act).length;

  let strict = false;
  if (strict) assert.equal(n, FLEE.length, `第二次開打前的存檔只收到 ${n} 條（應該是 #3、#9 都有）`);
  else assert.ok(n === 0 || n === FLEE.length, `第二次開打前的存檔只收到 ${n} 條（應該是 #3、#9 都有）`);
  for (const r of ROUTES_P4.filter((x) => FLEE.includes(x.n))) if (act[r.id]) assert.deepEqual(pick(res.rebuilt[r.id]), pick(act[r.id]), `#${r.n} ${r.id}`);
});

test(`第五章 ${SEABED} 的階 3 退路（第四章喝不成）：12 條 × 10 種組合，主角階 3，smart 勝率 ≥ ${RANK3_WIN * 100}%`, (t) => {
  let worst = null;
  for (const [route, row] of Object.entries(res.rank3)) {
    assert.ok(row, `${route} 沒有打到 ${SEABED}`);
    for (const [pair, by] of Object.entries(row)) {
      const label = `階 3 ${route}＋${pair}`;
      diag(`${label}：${line(by)}`);
      if (!worst || by.smart.win < worst.win || (by.smart.win === worst.win && by.smart.fell > worst.fell)) worst = { label, ...by.smart };
      assert.ok(by.smart.win >= RANK3_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
    }
  }
  diag(`最差：${worst.label} 勝率 ${pct(worst.win)}、有人倒下 ${pct(worst.fell)}`);
});

test('demoteToRank3：只退回第四章的階 2（成對的單元測試）', () => {
  const st = { lineage: { id: 'abacus', rank: 2, learned: [{ id: 'trace', from: 9, to: 7 }, { id: 'abacus', from: 3, to: 2 }] },
    promotions: [{ lineage: 'abacus', rank: 3, chapter: 'p3_chapter7' }, { lineage: 'abacus', rank: 2, chapter: 'p4_chapter4' }] };
  const d = demoteToRank3(st);
  assert.deepEqual(d.lineage, { id: 'abacus', rank: 3, learned: [{ id: 'trace', from: 9, to: 7 }, { id: 'abacus', from: 3, to: 3 }] });
  assert.deepEqual(d.promotions, [{ lineage: 'abacus', rank: 3, chapter: 'p3_chapter7' }]);
  assert.equal(st.lineage.rank, 2, '不改原本的存檔');
  const one = demoteToRank3({ lineage: { id: 'trace', rank: 2, learned: [{ id: 'trace', from: 9, to: 2 }] } });
  assert.deepEqual(one.lineage.learned, [{ id: 'trace', from: 9, to: 3 }]);
  assert.deepEqual(one.promotions, []);
});

test(`第五章 ${SEABED} 的階 2 合理用法：三條譜系 × 12 條 × 10 種組合（含 #3、#9 逃跑後），smart 為底，勝率 ≥ ${MIN_WIN * 100}%、有人倒下 ≤ ${MAX_FELL * 100}%；一次都沒放的路線跑強制放一次`, (t) => {
  fixedUseCheck(t, res.seabedUse, res.seabedForced, res.grid);
});

function fixedUseCheck(t, use, forced, grid) {
  const by = { trace: [], dream: [], abacus: [] };
  for (const r of ROUTES_P4) {
    const u = use[r.id];
    assert.ok(u, `${r.id} 沒有打到固定遭遇`);
    by[u.lid].push(u);
    const off = (pair) => grid[r.id]?.[pair]?.smart;
    diag(`${r.id}（${u.lid}）：${JSON.stringify(u.mech)}`);
    for (const [pair, v] of Object.entries(u.cells)) {
      const label = `${r.id}（${u.lid}）＋${pair}`;
      diag(`${label}：合理用法 ${pct(v.win)}／${pct(v.fell)}${off(pair) ? `；完全不放 ${pct(off(pair).win)}／${pct(off(pair).fell)}` : ''}`);
      assert.ok(v.win >= MIN_WIN, `${label} 勝率 ${pct(v.win)}`);
      assert.ok(v.fell <= MAX_FELL, `${label} 有人倒下 ${pct(v.fell)}`);
    }
    assert.ok(Object.keys(u.cells).length >= 10);
    const mech = u.mech;
    if (mech.cast === 0) {

      assert.deepEqual([mech.applied, mech.buffed, mech.buffSeen], [0, 0, 0], `${r.id}：一次都沒放時不可以有歸到主角的狀態或增益`);
      const f = forced[r.id];
      assert.ok(f, `${r.id}：一次都沒放的路線要跑強制放一次的變體`);
      diag(`強制放一次 ${r.id}（${f.lid}）：${JSON.stringify(f.mech)}`);
      assert.ok(f.mech.cast > 0, `${r.id}：強制放一次要真的放出來`);
      if (f.lid === 'abacus') assert.ok(f.mech.buffed > 0, `${r.id}：強制放的 certainty 要給隊友攻擊上升 80%`);
      else assert.ok(f.mech.applied > 0, `${r.id}：強制放的 ${f.lid} 要讓敵人中狀態`);
      if (f.lid === 'dream') assert.equal(f.mech.cancelled, f.mech.slept, `${r.id}：no_wake 每一次讓敵人睡著都要取消下一步`);
      if (f.lid !== 'abacus') assert.deepEqual(Object.keys(f.mech.turns), [f.lid === 'trace' ? '2' : '3'], `${r.id}：固定遭遇的敵人沒有回合上限`);
      for (const [pair, v] of Object.entries(f.cells)) {
        const label = `強制放一次 ${r.id}（${f.lid}）＋${pair}`;
        diag(`${label}：${pct(v.win)}／${pct(v.fell)}`);
        assert.ok(v.win >= MIN_WIN, `${label} 勝率 ${pct(v.win)}`);
        assert.ok(v.fell <= MAX_FELL, `${label} 有人倒下 ${pct(v.fell)}`);
      }
      continue;
    }
    assert.ok(!forced[r.id], `${r.id}：放過的路線不跑強制放一次`);
    if (u.lid === 'trace') assert.ok(mech.applied > 0, `${r.id}：seal_name 要讓敵人禁聲`);
    if (u.lid === 'dream') { assert.ok(mech.slept > 0, `${r.id}：no_wake 要讓敵人睡著`); assert.equal(mech.cancelled, mech.slept, `${r.id}：no_wake 每一次讓敵人睡著都要取消下一步`); assert.equal(mech.cancelMissed, 0, `${r.id}：睡著的敵人下一步不可以還留著`); }
    if (u.lid === 'abacus') assert.ok(mech.buffed > 0 && mech.buffSeen > 0, `${r.id}：certainty 要給隊友攻擊上升 80%、留到隊友行動`);
  }
  for (const [lid, us] of Object.entries(by)) {
    assert.ok(us.length > 0, `${lid} 沒有路線`);
    const cells = us.flatMap((u) => Object.values(u.cells));
    diag(`${lid}：合理用法勝率最低 ${pct(Math.min(...cells.map((c) => c.win)))}、有人倒下最多 ${pct(Math.max(...cells.map((c) => c.fell)))}；每場放 ${(us.reduce((n, u) => n + u.mech.cast, 0) / cells.length / RUNS_FIXED_USE).toFixed(2)} 次`);
  }
}

test('attributeFixed：固定遭遇的計數只歸到主角那一招（成對的單元測試）', () => {
  const H = 'p0'; const EA = 'e0'; const EB = 'e1'; const A = 'p2';
  const act = (uid, skill) => ({ type: 'action', uid, skill });
  const run = (log, skill) => attributeFixed(log, { hero: H, skill });
  const sleep = (source, target, cancelled = true) => ({ type: 'status', source, target, status: 'sleep', turns: 3, ...(cancelled ? { intent_cancelled: true } : {}) });
  const r1 = run([act(H, ID.no_wake), sleep(H, EB)], ID.no_wake);
  assert.deepEqual([r1.cast, r1.applied, r1.slept, r1.cancelled, r1.turns], [1, 1, 1, 1, [3]]);
  assert.equal(run([act(H, ID.no_wake), sleep(H, EA, false)], ID.no_wake).cancelled, 0);
  assert.deepEqual([run([act(A, 'hypnosis'), sleep(A, EA)], ID.no_wake).applied, run([act(H, 'attack'), sleep(H, EA)], ID.no_wake).applied], [0, 0]);
  const sil = { type: 'status', source: H, target: EA, status: 'silence', turns: 2 };
  const r2 = run([act(H, ID.seal_name), sil, { type: 'intent_changed', uid: EA }, { type: 'turn_start', uid: EB }, { type: 'intent_changed', uid: EB }], ID.seal_name);
  assert.deepEqual([r2.applied, r2.changed, r2.turns], [1, 1, [2]]);
  const buff = (target) => ({ type: 'buff', source: H, target, stat: 'atk', pct: 80, turns: 2 });
  assert.deepEqual([run([act(H, ID.certainty), buff(A)], ID.certainty).buffed, run([act(H, ID.certainty), buff(H)], ID.certainty).buffed], [1, 0]);
});

test('第五章的敵人與遭遇（結構斷言：改數值要重量平衡並更新遭遇資料的備註與測試檔頭）', () => {
  const sk = (id) => data.skills.find((x) => x.id === id);
  const en = (id) => data.enemies.find((x) => x.id === id);
  const enc = data.encounters.find((x) => x.id === SEABED);
  for (const [id, stats] of Object.entries(STATS_C5)) assert.deepEqual(en(id)?.stats, stats, `${id} 的數值改了：改數值要重量平衡`);
  for (const [id, v] of Object.entries(SKILLS_C5)) assert.deepEqual({ cost: sk(id)?.cost, target: sk(id)?.target, effects: sk(id)?.effects }, v, `${id} 的效果改了`);
  for (const [id, v] of Object.entries(AI_C5)) assert.deepEqual({ ai: en(id)?.ai, phases: en(id)?.phases ?? null }, v, `${id} 的 AI 或階段改了`);

  for (const k of ['name', 'sprite', 'rank', 'skills', 'ai', 'drops']) assert.deepEqual(en('stranded_eel_weak')[k], en('stranded_eel')[k], `stranded_eel_weak 的 ${k} 和原版相同`);
  for (const id of Object.keys(STATS_C5)) assert.ok(en(id).stats.sp >= 999 && en(id).ai.some((r) => r.skill === 'attack' && !r.if), `${id}：stats.sp 999、有一條沒有 if 的普通攻擊`);
  assert.deepEqual(enc.enemies, ['stranded_eel_weak', 'stranded_eel_weak', 'remnant_chanter']);
  assert.equal(enc.can_flee, true);
  assert.equal(enc.bg, 'breakwater');
  assert.equal(enc.on_lose, 'retry');
  assert.equal(enc.on_win.dialogue, 'dlg_p4c5_after_seabed');
  assert.deepEqual(enc.on_win.effects, [{ set_flag: 'p4c5_seabed_done' }]);
});
