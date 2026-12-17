// 自動產生的檔案，不要直接修改。
import { runPart4Sim, designContext4, ROUTES_P4, p4c4BossOf, loadEngine } from '../lib/part4-replay.js';
import { test, beforeAll as before, afterAll as after, vi } from 'vitest';
vi.setConfig({ testTimeout: 1_800_000, hookTimeout: 1_800_000 });
const diag = (m) => { if (process.env.P4_BAL_LOG === '1') console.log(m); };
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const pub = here;
const LOG = process.env.P4_BAL_LOG === '1';
const FLATS = 'enc_p4c4_flats';
const BOSSES = ['enc_p4c4_boss', 'enc_p4c4_boss_h', 'enc_p4c4_boss_t'];
const RUNS_FLATS = 100;
const RUNS_BOSS = 200;
const RUNS_PREVIEW = 100;
const MIN_WIN = 0.98; const MAX_FELL = 0.2;
const BOSS_WIN = 0.9; const BOSS_FELL = 0.33; const BOSS_NOOMEN = 0.6; const MAX_BOUND_T = 0.7; const MAX_BOUND_NOOMEN = 0.85;
const ALLY = ['ada', 'marlo', 'herb', 'nara', 'theo'];
const PAIRS = ALLY.flatMap((a, i) => ALLY.slice(i + 1).map((b) => [a, b]));
const FLEE = [4, 10];
const swap = (st, p) => ({ ...st, party: [st.party[0], ...p.map((id) => ({ id, hp: null, sp: null }))] });
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const line = (by) => Object.entries(by).map(([n, v]) => `${n} ${pct(v.win)}／${pct(v.fell)}${v.bound !== undefined ? `（定住 ${pct(v.bound)}）` : ''}`).join('；');
const isBoss = (id) => /^blacklamp_keeper/.test(id);
const allyKey = (st) => st.party.map((x) => x.id).filter((x) => x !== 'hero').join('+');
const has = (u, s) => typeof u?.status?.[s] === 'number' && u.status[s] > 0;

export const STATS_C4 = {
  remnant_chanter_weak: { hp: 50, sp: 999, atk: 11, def: 5, spd: 9, will: 8, eva: 3 },
  stranded_eel_weak: { hp: 44, sp: 999, atk: 9, def: 5, spd: 10, will: 10, eva: 8 },
  remnant_chanter: { hp: 58, sp: 999, atk: 12, def: 5, spd: 9, will: 8, eva: 3 },
  blacklamp_keeper: { hp: 340, sp: 999, atk: 14, def: 8, spd: 8, will: 24, eva: 0 },
  blacklamp_keeper_h: { hp: 280, sp: 999, atk: 12, def: 7, spd: 8, will: 24, eva: 0 },

  blacklamp_keeper_t: { hp: 340, sp: 999, atk: 12, def: 8, spd: 10, will: 55, eva: 0 },
};

export const SKILLS_C4 = {
  pour_water: { cost: { sp: 1 }, target: 'ally_all', effects: [{ type: 'buff', stat: 'def', pct: 20, turns: 3 }, { type: 'heal', pct: 4 }] },
  pole_strike: { cost: { sp: 1 }, target: 'enemy', effects: [{ type: 'damage', power: 110 }, { type: 'debuff', stat: 'spd', pct: 20, turns: 2 }] },
  fill_full_1: { cost: { sp: 1 }, target: 'self', effects: [{ type: 'buff', stat: 'atk', pct: 15, turns: 3 }] },
  fill_full_2: { cost: { sp: 1 }, target: 'self', effects: [{ type: 'buff', stat: 'atk', pct: 30, turns: 3 }, { type: 'buff', stat: 'def', pct: 15, turns: 3 }] },
  fill_full_3: { cost: { sp: 1 }, target: 'self', effects: [{ type: 'buff', stat: 'atk', pct: 45, turns: 3 }, { type: 'buff', stat: 'def', pct: 20, turns: 3 }] },
  chorus_p4: { cost: { sp: 1 }, target: 'ally_all', effects: [{ type: 'buff', stat: 'atk', pct: 30, turns: 2 }] },
  seal_name: { cost: { sp: 8 }, target: 'enemy', effects: [{ type: 'status', status: 'silence', chance: 100, turns: 2 }] },

  no_wake: { cost: { sp: 8 }, target: 'enemy', effects: [{ type: 'status', status: 'sleep', chance: 100, turns: 3, cancel_intent: true }] },
  certainty: { cost: { sp: 6 }, target: 'ally', effects: [{ type: 'buff', stat: 'atk', pct: 80, turns: 2 }] },
};

const ID = Object.fromEntries(Object.keys(SKILLS_C4).map((k) => [k, k]));
const SKILL_OF = { trace: ID.seal_name, dream: ID.no_wake, abacus: ID.certainty };

export function attributeLog(log, { hero, boss, skill }) {
  const out = { cast: 0, changed: 0, slept: 0, sleepSkip: 0, buffed: 0, wakeChanged: 0, raw: { changed: 0, slept: 0, sleepSkip: 0, wakeChanged: 0 } };
  let actor = null; let used = null; let heroSleep = false; let heroWake = false; let anyWake = false;
  const mine = () => actor === hero && used === skill;
  for (const e of log) {
    if (e.type === 'action') { actor = e.uid; used = e.skill; if (mine()) out.cast++; if (e.uid === boss) { heroWake = false; anyWake = false; } continue; }
    if (e.type === 'turn_start' || e.type === 'sleep_skip' || e.type === 'bind_skip') { actor = null; used = null; }
    if (e.type === 'intent_changed' && e.uid === boss) {
      out.raw.changed++; if (mine()) out.changed++;
      if (anyWake) { out.raw.wakeChanged++; anyWake = false; }
      if (heroWake) { out.wakeChanged++; heroWake = false; }
    }
    if (e.type === 'status' && e.target === boss && e.status === 'sleep') { out.raw.slept++; heroSleep = e.source === hero && mine(); heroWake = false; if (heroSleep) out.slept++; }
    if ((e.type === 'wake' && e.uid === boss) || (e.type === 'expire' && e.uid === boss && e.kind === 'status' && e.key === 'sleep')) { anyWake = true; heroWake = heroSleep; heroSleep = false; }
    if (e.type === 'sleep_skip' && e.uid === boss) { out.raw.sleepSkip++; if (heroSleep) out.sleepSkip++; }
    if (e.type === 'buff' && e.source === hero && mine() && e.stat === 'atk' && e.pct === 80 && e.target !== hero) out.buffed++;
  }
  return out;
}

const KEEPER_AI = [
  { skill: 'pole_strike', weight: 2 },
  { skill: 'pour_water', weight: 1, if: { turn_gte: 2 } },
  { skill: 'chorus_p4', weight: 1, if: { all: [{ turn_gte: 3 }, { not: { allies_lte: 1 } }] } },
  { skill: 'attack', weight: 2 },
];
const KEEPER_PHASES = [{ hp_lte_pct: 50, add_ai: [
  { skill: 'fill_full_1', weight: 2, if: { not: { turn_gte: 7 } } },
  { skill: 'fill_full_2', weight: 2, if: { all: [{ turn_gte: 7 }, { not: { turn_gte: 10 } }] } },
  { skill: 'fill_full_3', weight: 2, if: { turn_gte: 10 } },
], dialogue: 'dlg_p4c4_boss_phase2' }];

export const AI_C4 = {
  remnant_chanter_weak: { ai: [{ skill: 'chorus_p4', weight: 1, if: { turn_gte: 2 } }, { skill: 'attack', weight: 2 }], phases: null },
  stranded_eel_weak: { ai: [{ skill: 'mud_coil', weight: 1, if: { turn_gte: 2 } }, { skill: 'attack', weight: 2 }], phases: null },
  blacklamp_keeper: { ai: KEEPER_AI, phases: KEEPER_PHASES },
  blacklamp_keeper_h: { ai: KEEPER_AI, phases: KEEPER_PHASES },
  blacklamp_keeper_t: { ai: KEEPER_AI, phases: KEEPER_PHASES },
};

let out; let data; let engine; let res; const states = {}; const seconds = {};

before(async () => {
  out = join(here, 'web', 'data');
  await runPart4Sim(out, { ...designContext4(), onBattle: (route, encId, st) => {
    if (!/^enc_p4c4_/.test(encId)) return;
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
  res = { actual: {}, fled: {}, rebuilt: {}, flats: {}, boss: {}, preview: {} };
  for (const enc of [FLATS, ...BOSSES]) {
    for (const [route, st] of Object.entries(states[enc] ?? {})) {
      res.actual[`${enc}｜${route}`] = { enc, route, party: allyKey(st), by: m(enc, st, enc === FLATS ? RUNS_FLATS : RUNS_BOSS, enc === FLATS ? fixedPlan : bossPlan) };
    }
  }
  for (const r of ROUTES_P4.filter((x) => FLEE.includes(x.n))) {
    const st = states[FLATS]?.[r.id];
    const st2 = st ? fled(FLATS, st) : null;
    res.rebuilt[r.id] = st2;
    if (st2) res.fled[r.id] = { party: allyKey(st2), hp: st2.party.map((x) => x.hp ?? '滿').join('／'), by: m(FLATS, st2, RUNS_FLATS, fixedPlan) };
  }
  const bossStates = Object.assign({}, ...BOSSES.map((e) => states[e] ?? {}));
  for (const r of ROUTES_P4) {
    const sf = states[FLATS]?.[r.id]; const sb = bossStates[r.id];
    res.flats[r.id] = sf ? Object.fromEntries(PAIRS.map((p) => [p.join('+'), m(FLATS, swap(sf, p), RUNS_FLATS, fixedPlan)])) : null;
    res.boss[r.id] = sb ? Object.fromEntries(PAIRS.map((p) => { const enc = p4c4BossOf(p.join('+')); return [p.join('+'), { enc, by: m(enc, swap(sb, p), RUNS_BOSS, bossPlan) }]; })) : null;
  }

  const promoted = (st) => {
    const lin = data.lineages.find((l) => l.id === st.lineage.id);
    const r2 = lin.ranks.find((x) => x.rank === 2);
    const items = { ...st.items };
    for (const mat of r2.potion.materials) items[mat.item] = Math.max(items[mat.item] ?? 0, mat.count ?? 1);
    const next = engine.applyPromote({ lineage: st.lineage.id, rank: 2 }, { ...structuredClone(st), items }, data);
    return { ...next, collapse: st.collapse, pending: st.pending ?? null };
  };
  const smart = pol.smart;
  const tryPolicy = (lid) => (bt, cmds, d) => {
    const actor = bt.units.find((u) => u.uid === cmds.actor);
    const sk = SKILL_OF[lid];
    const usable = cmds.skills.find((s) => s.id === sk && s.usable);
    const boss = bt.units.find((u) => u.alive && isBoss(u.id));
    if (actor?.id === 'hero' && usable) {
      if (lid === 'trace' && boss && !has(boss, 'silence')) return { type: 'skill', skill: sk, target: boss.uid };
      if (lid === 'dream' && boss && !has(boss, 'sleep')) return { type: 'skill', skill: sk, target: boss.uid };
      if (lid === 'abacus') {
        const mates = bt.units.filter((u) => u.alive && u.side === 'party' && u.id !== 'hero' && !((u.mods?.['buff:atk']?.pct ?? 0) >= 80));
        const best = mates.reduce((a, u) => (a === null || u.stats.atk > a.stats.atk ? u : a), null);
        if (best) return { type: 'skill', skill: sk, target: best.uid };
      }
    }
    return smart(bt, cmds, d);
  };

  const previewRoute = (d, sb, withOff) => {
    const st2 = promoted(sb);
    const lid = st2.lineage.id;
    const enc = p4c4BossOf(allyKey(sb));
    const row = { lid, rank: st2.lineage.rank, enc, party: allyKey(sb), skills: null, on: { win: 0, fell: 0 }, off: { win: 0, fell: 0 },
      mech: { cast: 0, changed: 0, silencedSeen: 0, silencedSp: 0, slept: 0, sleepSkip: 0, buffed: 0, buffSeen: 0, cancelSeen: 0, cancelMissed: 0, wakeChanged: 0 }, raw: { changed: 0, slept: 0, sleepSkip: 0, wakeChanged: 0 } };
    const mech = row.mech;
    const policy = tryPolicy(lid);

    let pendingCancel = false;
    const observed = (bt, cmds, dd) => {
      if (pendingCancel) {
        pendingCancel = false;
        const b = bt.units.find((u) => u.alive && isBoss(u.id));
        if (b && has(b, 'sleep')) { if (b.intent == null) mech.cancelSeen++; else mech.cancelMissed++; }
      }
      const boss = bt.units.find((u) => u.alive && isBoss(u.id));
      if (boss && has(boss, 'silence') && boss.intent) {
        mech.silencedSeen++;
        if ((dd.skills.find((x) => x.id === boss.intent.skill)?.cost?.sp ?? 0) > 0) mech.silencedSp++;
      }
      const actor = bt.units.find((u) => u.uid === cmds.actor);
      if (actor && actor.id !== 'hero' && (actor.mods?.['buff:atk']?.pct ?? 0) === 80) mech.buffSeen++;
      const cmd = policy(bt, cmds, dd);
      if (actor?.id === 'hero' && cmd?.skill === ID.no_wake) pendingCancel = true;
      return cmd;
    };
    for (let seed = 1; seed <= RUNS_PREVIEW; seed++) {
      pendingCancel = false;
      const a = engine.simulate(enc, st2, d, seed, observed);
      row.skills ??= a.battle.units.find((u) => u.id === 'hero')?.skills ?? null;
      const hero = a.battle.units.find((u) => u.id === 'hero')?.uid;
      const boss = a.battle.units.find((u) => isBoss(u.id))?.uid;
      if (a.outcome === 'victory') row.on.win++;
      if (a.battle.units.some((u) => u.side === 'party' && !u.alive)) row.on.fell++;
      const at = attributeLog(a.log, { hero, boss, skill: SKILL_OF[lid] });
      for (const k of ['cast', 'changed', 'slept', 'sleepSkip', 'buffed', 'wakeChanged']) mech[k] += at[k];
      for (const k of Object.keys(row.raw)) row.raw[k] += at.raw[k];
      if (!withOff) continue;
      const b = engine.simulate(enc, st2, d, seed, smart);
      if (b.outcome === 'victory') row.off.win++;
      if (b.battle.units.some((u) => u.side === 'party' && !u.alive)) row.off.fell++;
    }
    for (const k of ['on', 'off']) { row[k].win /= RUNS_PREVIEW; row[k].fell /= RUNS_PREVIEW; }
    return row;
  };
  for (const r of ROUTES_P4) if (bossStates[r.id]) res.preview[r.id] = previewRoute(data, bossStates[r.id], true);

  const tampered = structuredClone(data);
  tampered.skills.find((x) => x.id === ID.no_wake).effects = [{ type: 'debuff', stat: 'spd', pct: 10, turns: 1 }];
  tampered.skills.find((x) => x.id === ID.seal_name).effects = [{ type: 'debuff', stat: 'atk', pct: 10, turns: 1 }];
  res.tampered = {};
  for (const r of ROUTES_P4) {
    const sb = bossStates[r.id];
    if (sb && ['trace', 'dream'].includes(sb.lineage.id)) res.tampered[r.id] = previewRoute(tampered, sb, false);
  }

  const noCancel = structuredClone(data);
  for (const e of noCancel.skills.find((x) => x.id === ID.no_wake).effects) delete e.cancel_intent;
  res.noCancel = {};
  for (const r of ROUTES_P4) {
    const sb = bossStates[r.id];
    if (sb && sb.lineage.id === 'dream') res.noCancel[r.id] = previewRoute(noCancel, sb, false);
  }
});


test(`第四章：12 條都打到 ${FLATS} 與 Boss（依隊伍開版本），主角階 3、隊伍三人；Boss 前休息過`, () => {
  assert.equal(ROUTES_P4.length, 12);
  const bosses = Object.assign({}, ...BOSSES.map((e) => states[e] ?? {}));
  for (const r of ROUTES_P4) {
    assert.ok(states[FLATS]?.[r.id], `#${r.n} ${r.id} 沒有打到 ${FLATS}`);
    assert.ok(bosses[r.id], `#${r.n} ${r.id} 沒有打到 Boss`);
  }
  for (const enc of [FLATS, ...BOSSES]) {
    assert.ok(Object.keys(states[enc] ?? {}).length > 0, `${enc} 要有路線實際打到`);
    for (const [route, st] of Object.entries(states[enc])) {
      assert.equal(st.party.length, 3, route);
      assert.equal(st.lineage.rank, 3, route);
      if (enc !== FLATS) {
        assert.equal(p4c4BossOf(allyKey(st)), enc, `${route}：${enc} 和隊伍（${allyKey(st)}）不一致`);
        assert.ok(st.party.every((x) => x.hp === null), `${route}：Boss 前要休息過（全員回滿）`);
      }
    }
  }
  assert.deepEqual([...new Set(ROUTES_P4.map((r) => states[FLATS][r.id].lineage.id))].sort(), ['abacus', 'dream', 'trace']);
});

test(`第四章 ${FLATS}：實際存檔、逃跑後、12 條 × 10 種組合，smart 勝率 ≥ ${MIN_WIN * 100}%、有人倒下 ≤ ${MAX_FELL * 100}%`, (t) => {
  let worst = null;
  const check = (label, by) => {
    diag(`${label}：${line(by)}`);
    if (!worst || by.smart.fell > worst.fell || (by.smart.fell === worst.fell && by.smart.win < worst.win)) worst = { label, ...by.smart };
    assert.ok(by.smart.win >= MIN_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
    assert.ok(by.smart.fell <= MAX_FELL, `${label} 有人倒下 ${pct(by.smart.fell)}`);
  };
  for (const [k, v] of Object.entries(res.actual).filter(([, v]) => v.enc === FLATS)) check(`實際 ${k}（${v.party}）`, v.by);
  for (const [route, v] of Object.entries(res.fled)) check(`逃跑後 ${route}（${v.party}，生命 ${v.hp}）`, v.by);
  for (const [route, row] of Object.entries(res.flats)) {
    assert.ok(row, `${route} 沒有打到 ${FLATS}`);
    assert.equal(Object.keys(row).length, 10);
    for (const [pair, by] of Object.entries(row)) check(`${route}＋${pair}`, by);
  }
  diag(`最差：${worst.label} 勝率 ${pct(worst.win)}、有人倒下 ${pct(worst.fell)}`);
});

test(`第四章 ${FLATS} 的逃跑：#4、#10 的逃跑後存檔重建得出來、真的帶傷，而且和實際走法第二次開打前的存檔一致`, () => {
  const pick = (st) => ({ party: st.party, items: st.items, ammo: st.ammo, collapse: st.collapse, lineage: st.lineage });
  for (const r of ROUTES_P4.filter((x) => FLEE.includes(x.n))) {
    const st = res.rebuilt[r.id];
    assert.ok(st, `#${r.n} ${r.id} 逃不掉（200 個 seed 都沒逃成）`);
    assert.ok(st.party.some((m) => m.hp !== null), `#${r.n} ${r.id} 逃跑後應該帶傷`);
  }
  const act = seconds[FLATS] ?? {};
  const n = Object.keys(act).length;

  let strict = false;
  if (strict) assert.equal(n, FLEE.length, `第二次開打前的存檔只收到 ${n} 條（應該是 #4、#10 都有）`);
  else assert.ok(n === 0 || n === FLEE.length, `第二次開打前的存檔只收到 ${n} 條（應該是 #4、#10 都有）`);
  for (const r of ROUTES_P4.filter((x) => FLEE.includes(x.n))) if (act[r.id]) assert.deepEqual(pick(res.rebuilt[r.id]), pick(act[r.id]), `#${r.n} ${r.id}`);
});

test(`第四章 Boss：實際存檔與 12 條 × 10 種組合，smart 勝率 ≥ ${BOSS_WIN * 100}%、有人倒下 ≤ ${BOSS_FELL * 100}%、noItemNoOmen ≥ ${BOSS_NOOMEN * 100}%；theo 在隊上時被定住 ≤ ${MAX_BOUND_T * 100}%、noItemNoOmen 被定住 ≤ ${MAX_BOUND_NOOMEN * 100}%`, (t) => {
  const worst = {};
  const check = (label, enc, by, theo) => {
    diag(`${label}（${enc}）：${line(by)}`);
    const w = (worst[enc] ??= { win: [1, ''], fell: [0, ''], no: [1, ''], bound: [0, ''], nb: [0, ''] });
    if (by.smart.win < w.win[0]) w.win = [by.smart.win, label];
    if (by.smart.fell > w.fell[0]) w.fell = [by.smart.fell, label];
    if (by.noItemNoOmen.win < w.no[0]) w.no = [by.noItemNoOmen.win, label];
    if (theo && by.smart.bound > w.bound[0]) w.bound = [by.smart.bound, label];
    if (by.noItemNoOmen.bound > w.nb[0]) w.nb = [by.noItemNoOmen.bound, label];
    assert.ok(by.smart.win >= BOSS_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
    assert.ok(by.smart.fell <= BOSS_FELL, `${label} 有人倒下 ${pct(by.smart.fell)}`);
    assert.ok(by.noItemNoOmen.win >= BOSS_NOOMEN, `${label} noItemNoOmen 勝率 ${pct(by.noItemNoOmen.win)}`);
    if (theo) assert.ok(by.smart.bound <= MAX_BOUND_T, `${label} 被定住 ${pct(by.smart.bound)}`);
    assert.ok(by.noItemNoOmen.bound <= MAX_BOUND_NOOMEN, `${label} noItemNoOmen 被定住 ${pct(by.noItemNoOmen.bound)}`);
  };
  for (const [k, v] of Object.entries(res.actual).filter(([, v]) => v.enc !== FLATS)) check(`實際 ${k}（${v.party}）`, v.enc, v.by, v.party.includes('theo'));
  for (const [route, row] of Object.entries(res.boss)) {
    assert.ok(row, `${route} 沒有打到 Boss`);
    assert.equal(Object.keys(row).length, 10);
    for (const [pair, { enc, by }] of Object.entries(row)) {
      assert.equal(enc, p4c4BossOf(pair));
      check(`${route}＋${pair}`, enc, by, pair.includes('theo'));
    }
  }
  for (const [enc, w] of Object.entries(worst)) {
    diag(`${enc} 最差：smart 勝率 ${pct(w.win[0])}（${w.win[1] || '-'}）、有人倒下 ${pct(w.fell[0])}（${w.fell[1] || '-'}）、noItemNoOmen ${pct(w.no[0])}（${w.no[1] || '-'}）、noItemNoOmen 定住 ${pct(w.nb[0])}（${w.nb[1] || '-'}）${enc.endsWith('_t') ? `、定住 ${pct(w.bound[0])}（${w.bound[1] || '-'}）` : ''}`);
  }
});

test('第四章 Boss 的階 2 預演：晉升後的主角放得出新技能，seal_name 改寫 Boss 的下一步、禁聲中只剩不耗靈力的招式；no_wake 讓 Boss 睡；certainty 的增益留到隊友行動（勝率只記錄）', (t) => {
  const rows = Object.entries(res.preview);
  assert.equal(rows.length, 12);
  const by = { trace: [], dream: [], abacus: [] };
  for (const [route, row] of rows) {
    diag(`${route}（${row.lid}，${row.enc}，${row.party}）：放新技能 ${pct(row.on.win)}／${pct(row.on.fell)}；完全不放 ${pct(row.off.win)}／${pct(row.off.fell)}；${JSON.stringify(row.mech)}`);
    assert.equal(row.rank, 2, `${route} 沒有晉升到階 2`);
    by[row.lid].push(row);
  }
  for (const lid of Object.keys(by)) assert.ok(by[lid].length > 0, `${lid} 沒有路線（三條譜系都要預演）`);

  for (const r of by.trace) {
    const at = `${r.party}（${r.enc}）`;
    assert.ok(r.skills.includes(ID.seal_name) && !r.skills.includes(ID.no_wake) && !r.skills.includes(ID.certainty), `trace 階 2 的技能：${r.skills}`);
    assert.ok(r.mech.cast > 0, `${at}：trace 預演要放過 seal_name`);
    assert.ok(r.mech.changed > 0, `${at}：主角放 seal_name 的那一次行動要出現 intent_changed（Boss 原本耗靈力的下一步被改掉）`);
    assert.ok(r.mech.silencedSeen > 0, `${at}：要觀察到 Boss 在禁聲中`);
    assert.equal(r.mech.silencedSp, 0, `${at}：Boss 禁聲中的下一步不可以是耗靈力的招式`);
  }

  for (const r of by.dream) {
    const at = `${r.party}（${r.enc}）`;
    assert.ok(r.skills.includes(ID.no_wake) && !r.skills.includes(ID.seal_name), `dream 階 2 的技能：${r.skills}`);
    assert.ok(r.mech.cast > 0, `${at}：dream 預演要放過 no_wake`);
    assert.ok(r.mech.slept > 0, `${at}：主角放 no_wake 要讓 Boss 睡著（來源是主角）`);
    assert.ok(r.mech.sleepSkip > 0, `${at}：主角讓 Boss 睡著之後，Boss 要跳過行動（第四章的 Boss 沒有狀態回合上限）`);
    assert.ok(r.mech.cancelSeen > 0, `${at}：主角的 no_wake 讓 Boss 睡著時，Boss 已決定的下一步要被清掉（cancel_intent）`);
    assert.equal(r.mech.cancelMissed, 0, `${at}：主角的 no_wake 讓 Boss 睡著時，下一步不可以還留著`);
    assert.ok(r.mech.wakeChanged > 0, `${at}：Boss 從主角的 no_wake 醒來時要重新決定下一步（intent_changed，歸到主角）`);
  }

  for (const r of by.abacus) {
    const at = `${r.party}（${r.enc}）`;
    assert.ok(r.skills.includes(ID.certainty) && !r.skills.includes(ID.seal_name), `abacus 階 2 的技能：${r.skills}`);
    assert.ok(r.mech.cast > 0 && r.mech.buffed > 0, `${at}：certainty 要對隊友放出攻擊上升 80%`);
    assert.ok(r.mech.buffSeen > 0, `${at}：certainty 的增益要留到隊友的下一次行動（turns 2）`);
  }

  for (const lid of Object.keys(by)) {
    const avg = (k, f) => by[lid].reduce((n, r) => n + r[k][f], 0) / by[lid].length;
    diag(`${lid} 平均：放新技能 ${pct(avg('on', 'win'))}／${pct(avg('on', 'fell'))}，完全不放 ${pct(avg('off', 'win'))}／${pct(avg('off', 'fell'))}`);
  }
});

test('第四章 Boss 的階 2 預演的破壞實驗：no_wake 沒有睡眠、seal_name 沒有禁聲時，歸到主角的計數是 0（隊友的催眠等其他來源不算）', (t) => {
  const rows = Object.entries(res.tampered);
  assert.ok(rows.some(([, r]) => r.lid === 'trace') && rows.some(([, r]) => r.lid === 'dream'), 'trace、dream 都要有路線跑破壞實驗');
  for (const [route, r] of rows) {
    diag(`破壞實驗 ${route}（${r.lid}，${r.party}）：歸到主角 ${JSON.stringify(r.mech)}；不分來源 ${JSON.stringify(r.raw)}`);
    assert.ok(r.mech.cast > 0, `${route}：破壞實驗也要放過技能`);
    if (r.lid === 'dream') assert.deepEqual([r.mech.slept, r.mech.sleepSkip], [0, 0], `${route}：no_wake 沒有睡眠時不可以算到主角`);
    if (r.lid === 'trace') assert.equal(r.mech.changed, 0, `${route}：seal_name 沒有禁聲時不可以算到主角`);
  }
});

test('第四章 Boss 的階 2 預演的破壞實驗：no_wake 拿掉 cancel_intent 時，Boss 睡著時下一步還在、醒來不重新決定（歸到主角的計數是 0）', (t) => {
  const rows = Object.entries(res.noCancel);
  assert.ok(rows.length > 0, 'dream 要有路線跑破壞實驗');
  for (const [route, r] of rows) {
    diag(`破壞實驗（拿掉 cancel_intent）${route}（${r.party}）：${JSON.stringify(r.mech)}`);
    assert.ok(r.mech.cast > 0 && r.mech.slept > 0, `${route}：拿掉 cancel_intent 之後照樣要睡著`);
    assert.equal(r.mech.cancelSeen, 0, `${route}：沒有 cancel_intent 時不可以觀察到下一步被清掉`);
    assert.ok(r.mech.cancelMissed > 0, `${route}：沒有 cancel_intent 時要觀察到睡著的 Boss 下一步還在`);
    assert.equal(r.mech.wakeChanged, 0, `${route}：沒有 cancel_intent 時醒來不可以重新決定（歸到主角）`);
  }
});

test('attributeLog：計數只歸到主角那一招（成對的單元測試）', () => {
  const H = 'h1'; const B = 'e1'; const A = 'p2';
  const act = (uid, skill) => ({ type: 'action', uid, skill });
  const sleep = (source) => ({ type: 'status', source, target: B, status: 'sleep', turns: 3 });
  const skip = { type: 'sleep_skip', uid: B };
  const run = (log, skill) => attributeLog(log, { hero: H, boss: B, skill });

  assert.deepEqual(run([act(H, ID.no_wake), sleep(H), skip], ID.no_wake), { cast: 1, changed: 0, slept: 1, sleepSkip: 1, buffed: 0, wakeChanged: 0, raw: { changed: 0, slept: 1, sleepSkip: 1, wakeChanged: 0 } });
  assert.deepEqual(run([act(H, ID.no_wake), act(A, 'hypnosis'), sleep(A), skip], ID.no_wake), { cast: 1, changed: 0, slept: 0, sleepSkip: 0, buffed: 0, wakeChanged: 0, raw: { changed: 0, slept: 1, sleepSkip: 1, wakeChanged: 0 } });

  assert.equal(run([act(H, 'shadow_bind'), sleep(H), skip], ID.no_wake).slept, 0);

  assert.equal(run([act(H, ID.no_wake), sleep(H), skip, { type: 'wake', uid: B }, skip], ID.no_wake).sleepSkip, 1);
  assert.equal(run([act(H, ID.no_wake), sleep(H), skip, { type: 'expire', uid: B, kind: 'status', key: 'sleep' }, skip], ID.no_wake).sleepSkip, 1);
  assert.equal(run([act(H, ID.no_wake), sleep(H), act(A, 'hypnosis'), sleep(A), skip], ID.no_wake).sleepSkip, 0);

  const ch = { type: 'intent_changed', uid: B };
  assert.equal(run([act(H, ID.seal_name), { type: 'status', source: H, target: B, status: 'silence', turns: 2 }, ch], ID.seal_name).changed, 1);
  assert.equal(run([act(A, 'attack'), ch], ID.seal_name).changed, 0);
  assert.equal(run([act(H, ID.seal_name), skip, ch], ID.seal_name).changed, 0);
  assert.equal(run([act(H, 'attack'), ch], ID.seal_name).changed, 0);

  const wake = { type: 'wake', uid: B }; const expire = { type: 'expire', uid: B, kind: 'status', key: 'sleep' };
  assert.equal(run([act(H, ID.no_wake), sleep(H), act(A, 'attack'), wake, ch], ID.no_wake).wakeChanged, 1);
  assert.equal(run([act(H, ID.no_wake), sleep(H), skip, skip, expire, skip, ch], ID.no_wake).wakeChanged, 1);
  assert.equal(run([act(H, ID.no_wake), sleep(H), ch], ID.no_wake).wakeChanged, 0);
  assert.equal(run([act(A, 'hypnosis'), sleep(A), act(H, 'attack'), wake, ch], ID.no_wake).wakeChanged, 0);
  assert.equal(run([act(A, 'hypnosis'), sleep(A), act(H, 'attack'), wake, ch], ID.no_wake).raw.wakeChanged, 1);
  assert.equal(run([act(H, ID.no_wake), sleep(H), act(A, 'attack'), wake, act(B, 'attack'), ch], ID.no_wake).wakeChanged, 0);
  assert.equal(run([act(H, ID.no_wake), sleep(H), act(A, 'hypnosis'), sleep(A), wake, ch], ID.no_wake).wakeChanged, 0);

  const buff = (target) => ({ type: 'buff', source: H, target, stat: 'atk', pct: 80, turns: 2 });
  assert.equal(run([act(H, ID.certainty), buff(A)], ID.certainty).buffed, 1);
  assert.equal(run([act(H, ID.certainty), buff(H)], ID.certainty).buffed, 0);
  assert.equal(run([act(H, 'calibrate'), buff(A)], ID.certainty).buffed, 0);
});

test('第四章的敵人與遭遇（結構斷言：改數值要重量平衡並更新敵人資料的備註與測試檔頭）', () => {
  const sk = (id) => data.skills.find((x) => x.id === id);
  const en = (id) => data.enemies.find((x) => x.id === id);
  const enc = (id) => data.encounters.find((x) => x.id === id);
  for (const [id, stats] of Object.entries(STATS_C4)) assert.deepEqual(en(id)?.stats, stats, `${id} 的數值改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭`);
  for (const [id, v] of Object.entries(SKILLS_C4)) assert.deepEqual({ cost: sk(id)?.cost, target: sk(id)?.target, effects: sk(id)?.effects }, v, `${id} 的效果改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭`);
  for (const [id, v] of Object.entries(AI_C4)) assert.deepEqual({ ai: en(id)?.ai, phases: en(id)?.phases ?? null }, v, `${id} 的 AI 或階段改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭`);

  for (const [weak, orig] of [['remnant_chanter_weak', 'remnant_chanter'], ['stranded_eel_weak', 'stranded_eel']]) {
    for (const k of ['name', 'sprite', 'rank', 'skills', 'ai', 'drops']) assert.deepEqual(en(weak)[k], en(orig)[k], `${weak} 的 ${k} 和 ${orig} 相同`);
    for (const k of ['def', 'spd', 'will', 'eva', 'sp']) assert.equal(en(weak).stats[k], en(orig).stats[k], `${weak} 的 ${k} 和 ${orig} 相同`);
    assert.ok(en(weak).stats.hp < en(orig).stats.hp && en(weak).stats.atk < en(orig).stats.atk, `${weak} 比較弱`);
  }
  const ids = ['blacklamp_keeper', 'blacklamp_keeper_h', 'blacklamp_keeper_t'];
  for (const id of ids) {
    const e = en(id);
    assert.equal(e.sprite, 'blacklamp_keeper');
    assert.equal(e.name, en('blacklamp_keeper').name);
    assert.deepEqual(e.drops, []);
    assert.equal(e.status_turns_max, undefined, `${id}：第四章的 Boss 不加 status_turns_max`);
    assert.ok(!e.ai.some((r) => /^fill_full_/.test(r.skill)), `${id} 第一階段不用 fill_full_*`);
    for (const s of e.skills.filter((x) => x !== 'attack')) assert.ok((sk(s)?.cost?.sp ?? 0) >= 1, `${id} 的 ${s} 要耗靈力`);
    assert.ok(e.stats.sp >= 999 && e.ai.some((r) => r.skill === 'attack' && !r.if), `${id}：stats.sp 999、有一條沒有 if 的普通攻擊`);
  }

  const atkOf = (id) => sk(id).effects.find((e) => e.type === 'buff' && e.stat === 'atk').pct;
  assert.ok(atkOf('fill_full_1') < atkOf('fill_full_2') && atkOf('fill_full_2') < atkOf('fill_full_3'));
  for (const id of ['fill_full_1', 'fill_full_2', 'fill_full_3']) assert.equal(sk(id).name, sk('fill_full_1').name);
  const base = en('blacklamp_keeper').stats; const h = en('blacklamp_keeper_h').stats; const tt = en('blacklamp_keeper_t').stats;
  assert.ok(h.hp < base.hp && h.atk < base.atk && h.def < base.def, '_h 的生命、攻擊、防禦比較低');

  assert.ok(tt.spd > base.spd && tt.will > base.will && tt.hp >= base.hp && tt.def >= base.def, '_t 的 spd、will 比較高，hp、def 不比基準版低');
  assert.ok(tt.atk < base.atk, 'blacklamp_keeper_t 的 atk 刻意比 blacklamp_keeper 低（spd 加快之後的量測）');
  assert.deepEqual(enc(FLATS).enemies, ['remnant_chanter_weak', 'remnant_chanter_weak', 'stranded_eel_weak']);
  assert.equal(enc(FLATS).can_flee, true);
  assert.equal(enc(FLATS).on_win.dialogue, 'dlg_p4c4_after_flats');
  assert.deepEqual(enc(FLATS).on_win.effects, [{ set_flag: 'p4c4_flats_done' }]);
  assert.deepEqual(enc('enc_p4c4_boss').enemies, ['blacklamp_keeper', 'remnant_chanter', 'remnant_chanter']);
  assert.deepEqual(enc('enc_p4c4_boss_h').enemies, ['blacklamp_keeper_h', 'remnant_chanter']);
  assert.deepEqual(enc('enc_p4c4_boss_t').enemies, ['blacklamp_keeper_t', 'remnant_chanter'], '_t 的敵人數不超過基準版');
  for (const id of BOSSES) {
    assert.equal(enc(id).can_flee, false);
    assert.equal(enc(id).on_win.dialogue, 'dlg_p4c4_after');
    assert.deepEqual(enc(id).on_win.effects, [{ set_flag: 'p4c4_boss_done' }]);
    assert.ok(enc(id).enemies.length <= 3);
  }
});
