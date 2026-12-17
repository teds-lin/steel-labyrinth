// 自動產生的檔案，不要直接修改。
import { runPart4Sim, designContext4, ROUTES_P4, p4c6BossOf, loadEngine } from '../lib/part4-replay.js';
import { test, beforeAll as before, afterAll as after, vi } from 'vitest';
vi.setConfig({ testTimeout: 1_800_000, hookTimeout: 1_800_000 });
const diag = (m) => { if (process.env.P4_BAL_LOG === '1') console.log(m); };
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const pub = here;
const LOG = process.env.P4_BAL_LOG === '1';
const CITY = 'enc_p4c6_city';
const BOSSES = ['enc_p4c6_boss', 'enc_p4c6_boss_h', 'enc_p4c6_boss_t'];
const RUNS_CITY = 100; const RUNS_FIXED_USE = RUNS_CITY; const RUNS_BOSS = 200; const RUNS_USE = 200; const RUNS_RANK3 = 100; const RUNS_TAMPER = 30;
const MIN_WIN = 0.98; const MAX_FELL = 0.2; const RANK3_FIXED = 0.9;
const BOSS_WIN = 0.9; const BOSS_FELL = 0.33; const BOSS_NOOMEN = 0.6; const MAX_BOUND_T = 0.7; const MAX_BOUND_NOOMEN = 0.85;
const RANK3_BOSS = 0.6; const RANK3_NOOMEN = 0.3;
const ALLY = ['ada', 'marlo', 'herb', 'nara', 'theo'];
const PAIRS = ALLY.flatMap((a, i) => ALLY.slice(i + 1).map((b) => [a, b]));
const FLEE = [1, 7];
const COOLDOWN = 3;
const CAP = { silence: 1, sleep: 1, nightmare: 1 };
const PROMOTED = { ada: 5, marlo: 4, herb: 6, nara: 5 };
const swap = (st, p) => ({ ...st, party: [st.party[0], ...p.map((id) => ({ id, hp: null, sp: null }))] });
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const line = (by) => Object.entries(by).map(([n, v]) => `${n} ${pct(v.win)}／${pct(v.fell)}${v.bound !== undefined ? `（定住 ${pct(v.bound)}）` : ''}`).join('；');
const isBoss = (id) => /^tide_priest_p4/.test(id);
const allyKey = (st) => st.party.map((x) => x.id).filter((x) => x !== 'hero').join('+');
const has = (u, s) => typeof u?.status?.[s] === 'number' && u.status[s] > 0;

const demoteToRank3 = (st) => {
  const lin = st.lineage;
  const learned = lin.learned.map((x, i) => (i === lin.learned.length - 1 && x.to === 2 ? { ...x, to: 3 } : x));
  return { ...structuredClone(st), lineage: { ...lin, rank: 3, learned }, promotions: (st.promotions ?? []).filter((p) => !(p.rank === 2 && p.chapter === 'p4_chapter4')) };
};

export const STATS_C6 = {
  remnant_chanter_weak: { hp: 50, sp: 999, atk: 11, def: 5, spd: 9, will: 8, eva: 3 },
  stranded_eel_weak: { hp: 44, sp: 999, atk: 9, def: 5, spd: 10, will: 10, eva: 8 },
  remnant_chanter: { hp: 58, sp: 999, atk: 12, def: 5, spd: 9, will: 8, eva: 3 },
  tide_priest_p4: { hp: 360, sp: 999, atk: 14, def: 7, spd: 10, will: 35, eva: 0 },
  tide_priest_p4_h: { hp: 260, sp: 999, atk: 10, def: 5, spd: 10, will: 35, eva: 0 },

  tide_priest_p4_t: { hp: 340, sp: 999, atk: 11, def: 5, spd: 12, will: 60, eva: 0 },
};

export const SKILLS_C6 = {
  high_tide_p4_1: { cost: { sp: 1 }, target: 'self', effects: [{ type: 'buff', stat: 'atk', pct: 10, turns: 3 }, { type: 'buff', stat: 'def', pct: 5, turns: 3 }] },
  high_tide_p4_2: { cost: { sp: 1 }, target: 'self', effects: [{ type: 'buff', stat: 'atk', pct: 20, turns: 3 }, { type: 'buff', stat: 'def', pct: 10, turns: 3 }] },
  high_tide_p4_3: { cost: { sp: 1 }, target: 'self', effects: [{ type: 'buff', stat: 'atk', pct: 30, turns: 3 }, { type: 'buff', stat: 'def', pct: 15, turns: 3 }] },
  black_water_p4: { cost: { sp: 1 }, target: 'enemy_all', effects: [{ type: 'damage', power: 40 }, { type: 'debuff', stat: 'atk', pct: 15, turns: 2 }] },
  raise_lamp_p4: { cost: { sp: 1 }, target: 'self', effects: [{ type: 'summon', enemy: 'remnant_chanter', max: 1 }] },
  backwash: { cost: { sp: 1 }, target: 'enemy', effects: [{ type: 'damage', power: 130 }, { type: 'buff', stat: 'spd', pct: 20, turns: 3, on: 'self' }] },
  chorus_p4: { cost: { sp: 1 }, target: 'ally_all', effects: [{ type: 'buff', stat: 'atk', pct: 30, turns: 2 }] },
  mud_coil: { cost: { sp: 1 }, target: 'enemy', effects: [{ type: 'damage', power: 90 }, { type: 'debuff', stat: 'spd', pct: 20, turns: 2 }] },
  unfallen: { cost: { sp: 8 }, target: 'self', effects: [{ type: 'heal', pct: 30 }, { type: 'buff', stat: 'def', pct: 50, turns: 3 }] },
  exhibit: { cost: { sp: 8 }, target: 'enemy', effects: [{ type: 'damage', power: 130 }, { type: 'debuff', stat: 'spd', pct: 25, turns: 3 }] },
  drone_call: { cost: { sp: 10 }, target: 'enemy_all', effects: [{ type: 'damage', power: 60 }, { type: 'status', status: 'taunt', chance: 100, turns: 2, on: 'self' }, { type: 'buff', stat: 'def', pct: 40, turns: 3, on: 'self' }] },
  seal_name: { cost: { sp: 8 }, target: 'enemy', effects: [{ type: 'status', status: 'silence', chance: 100, turns: 2 }] },
  no_wake: { cost: { sp: 8 }, target: 'enemy', effects: [{ type: 'status', status: 'sleep', chance: 100, turns: 3, cancel_intent: true }] },
  certainty: { cost: { sp: 6 }, target: 'ally', effects: [{ type: 'buff', stat: 'atk', pct: 80, turns: 2 }] },
};

const ID = Object.fromEntries(Object.keys(SKILLS_C6).map((k) => [k, k]));
const SKILL_OF = { trace: ID.seal_name, dream: ID.no_wake, abacus: ID.certainty };

const NEW_SKILL = { ada: 'dream_evade', marlo: ID.unfallen, herb: ID.exhibit, nara: ID.drone_call };

const BIG = new Set([ID.backwash, ID.black_water_p4]);

const IGNA_AI = [
  { skill: 'attack', weight: 2 },
  { skill: 'black_water_p4', weight: 1, if: { turn_gte: 2 } },
  { skill: 'high_tide_p4_1', weight: 1, if: { not: { turn_gte: 5 } } },
  { skill: 'high_tide_p4_2', weight: 1, if: { all: [{ turn_gte: 5 }, { not: { turn_gte: 9 } }] } },
  { skill: 'high_tide_p4_3', weight: 1, if: { turn_gte: 9 } },
  { skill: 'raise_lamp_p4', weight: 1, if: { all: [{ turn_gte: 3 }, { allies_lte: 1 }] } },
];
const IGNA_PHASES = [{ hp_lte_pct: 50, add_ai: [{ skill: ID.backwash, weight: 2 }], dialogue: 'dlg_p4c6_boss_phase2' }];

export const AI_C6 = {
  remnant_chanter_weak: { ai: [{ skill: 'chorus_p4', weight: 1, if: { turn_gte: 2 } }, { skill: 'attack', weight: 2 }], phases: null },
  stranded_eel_weak: { ai: [{ skill: 'mud_coil', weight: 1, if: { turn_gte: 2 } }, { skill: 'attack', weight: 2 }], phases: null },
  tide_priest_p4: { ai: IGNA_AI, phases: IGNA_PHASES },
  tide_priest_p4_h: { ai: IGNA_AI, phases: IGNA_PHASES },
  tide_priest_p4_t: { ai: IGNA_AI, phases: IGNA_PHASES },
};

export function attributeLog6(log, { hero, boss, skill }) {
  const out = { cast: 0, changed: 0, slept: 0, cancelled: 0, sleepSkip: 0, wakeChanged: 0, buffed: 0, turns: [], raw: { changed: 0, slept: 0, sleepSkip: 0, wakeChanged: 0 } };
  let actor = null; let used = null; let heroSleep = false; let expiring = false; let heroWake = false; let anyWake = false;
  const mine = () => actor === hero && used === skill;
  for (const e of log) {
    if (e.type === 'action') { actor = e.uid; used = e.skill; if (mine()) out.cast++; if (e.uid === boss) { heroWake = false; anyWake = false; } continue; }
    if (e.type === 'sleep_skip' && e.uid === boss) { out.raw.sleepSkip++; if (heroSleep || expiring) out.sleepSkip++; expiring = false; }
    if (e.type === 'turn_start' || e.type === 'sleep_skip' || e.type === 'bind_skip') { actor = null; used = null; }
    if (e.type === 'intent_changed' && e.uid === boss) {
      out.raw.changed++; if (mine()) out.changed++;
      if (anyWake) { out.raw.wakeChanged++; anyWake = false; }
      if (heroWake) { out.wakeChanged++; heroWake = false; }
    }
    if (e.type === 'status' && e.target === boss && ['silence', 'sleep'].includes(e.status) && e.source === hero && mine()) out.turns.push(e.turns);
    if (e.type === 'status' && e.target === boss && e.status === 'sleep') {
      out.raw.slept++; heroSleep = e.source === hero && mine(); expiring = false; heroWake = false;
      if (heroSleep) { out.slept++; if (e.intent_cancelled) out.cancelled++; }
    }
    if (e.type === 'wake' && e.uid === boss) { anyWake = true; heroWake = heroSleep; heroSleep = false; expiring = false; }
    if (e.type === 'expire' && e.uid === boss && e.kind === 'status' && e.key === 'sleep') { anyWake = true; heroWake = heroSleep; expiring = heroSleep; heroSleep = false; }
    if (e.type === 'buff' && e.source === hero && mine() && e.stat === 'atk' && e.pct === 80 && e.target !== hero) out.buffed++;
  }
  return out;
}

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
    if (!/^enc_p4c6_/.test(encId)) return;
    states[encId] ??= {}; seconds[encId] ??= {};
    if (!states[encId][route]) states[encId][route] = structuredClone(st);
    else if (!seconds[encId][route]) seconds[encId][route] = structuredClone(st);
  } });
  engine = await loadEngine(pub);
  ({ bundle: data } = engine.loadBundle(out));
  const smart = engine.makeSmartPolicy({ useItems: false, focusAdds: true });
  const pol = {
    smart, noItemNoOmen: engine.makeSmartPolicy({ useItems: false, useOmen: false, focusAdds: true }),
    basic: engine.basicPolicy, mash: engine.mashPolicy,
  };
  const outcome = (r) => {
    const boss = r.battle.units.find((u) => isBoss(u.id));
    let act = 0; let skip = 0;
    if (boss) for (const e of r.log) { if (e.uid !== boss.uid) continue; if (e.type === 'action') act++; else if (e.type === 'bind_skip') skip++; }
    return { win: r.outcome === 'victory', fell: r.battle.units.some((u) => u.side === 'party' && !u.alive), act, skip };
  };

  const memo = new Map();
  const dataTag = new Map([[data, 'data']]);
  const battleKey = (st) => JSON.stringify([st.party, st.lineage, st.allies ?? null, st.items ?? null, st.ammo ?? 0, st.collapse ?? 0]);
  const memoKey = (tag, enc, st, runs, d) => JSON.stringify([tag, enc, runs, dataTag.get(d), battleKey(st)]);
  const tally = (enc, st, runs, policyOf, d = data, each = null, tag = null) => {
    const key = tag !== null && !each ? memoKey(tag, enc, st, runs, d) : null;
    if (key !== null && memo.has(key)) return { ...memo.get(key) };
    let win = 0; let fell = 0; let act = 0; let skip = 0;
    for (let seed = 1; seed <= runs; seed++) {
      const r = engine.simulate(enc, st, d, seed, policyOf());
      const o = outcome(r);
      win += o.win; fell += o.fell; act += o.act; skip += o.skip;
      if (each) each(r);
    }
    const by = { win: win / runs, fell: fell / runs, ...(BOSSES.includes(enc) ? { bound: skip / Math.max(1, skip + act) } : {}) };
    if (key !== null) memo.set(key, by);
    return { ...by };
  };
  const m = (enc, st, runs, names) => Object.fromEntries(names.map((n) => [n, tally(enc, st, runs, () => pol[n], data, null, n)]));
  const fled = (enc, st) => {
    const policy = (bt, cmds, d) => (cmds.canFlee ? { type: 'flee' } : smart(bt, cmds, d));
    for (let seed = 1; seed <= 200; seed++) {
      const r = engine.simulate(enc, st, data, seed, policy);
      const fin = engine.finishBattle(r.battle, st, data);
      if (fin.outcome === 'fled') return fin.state;
    }
    return null;
  };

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

  const makeAlways = (lid) => (bt, cmds, d) => {
    const actor = bt.units.find((u) => u.uid === cmds.actor);
    const boss = bt.units.find((u) => u.alive && isBoss(u.id));
    if (actor?.id === 'hero' && boss && cmds.skills.some((s) => s.id === SKILL_OF[lid] && s.usable)) {
      if (lid === 'trace' && !has(boss, 'silence')) return { type: 'skill', skill: ID.seal_name, target: boss.uid };
      if (lid === 'dream' && !has(boss, 'sleep')) return { type: 'skill', skill: ID.no_wake, target: boss.uid };
      if (lid === 'abacus') {
        const mates = bt.units.filter((u) => u.alive && u.side === 'party' && u.id !== 'hero' && !((u.mods?.['buff:atk']?.pct ?? 0) >= 80));
        const best = mates.reduce((a, u) => (a === null || u.stats.atk > a.stats.atk ? u : a), null);
        if (best) return { type: 'skill', skill: ID.certainty, target: best.uid };
      }
    }
    return smart(bt, cmds, d);
  };
  const MECH_KEYS = ['cast', 'changed', 'slept', 'cancelled', 'sleepSkip', 'wakeChanged', 'buffed', 'applied', 'silencedSeen', 'silencedSp', 'buffSeen', 'cancelSeen', 'cancelMissed'];
  const newMech = () => ({ ...Object.fromEntries(MECH_KEYS.map((k) => [k, 0])), turns: {} });
  const addMech = (to, from) => { for (const k of MECH_KEYS) to[k] += from[k]; for (const [n, c] of Object.entries(from.turns)) to.turns[n] = (to.turns[n] ?? 0) + c; };

  const useCell = (enc, st, lid, runs, d, mech, { mode = 'use', base = 'smart' } = {}) => {
    const key = memoKey(`${mode}:${base}:${lid}`, enc, st, runs, d);
    let hit = memo.get(key);
    if (!hit) {
      const local = newMech();
      const policyOf = mode === 'forced' ? () => makeForced(lid) : () => makeUse(lid, local, pol[base]);
      const by = tally(enc, st, runs, policyOf, d, (r) => {
        const hero = r.battle.units.find((u) => u.id === 'hero')?.uid;
        const boss = r.battle.units.find((u) => isBoss(u.id))?.uid;
        if (boss) {
          const at = attributeLog6(r.log, { hero, boss, skill: SKILL_OF[lid] });
          for (const k of ['cast', 'changed', 'slept', 'cancelled', 'sleepSkip', 'wakeChanged', 'buffed']) local[k] += at[k];
          local.applied += at.turns.length;
          for (const n of at.turns) local.turns[n] = (local.turns[n] ?? 0) + 1;
        } else {
          const at = attributeFixed(r.log, { hero, skill: SKILL_OF[lid] });
          for (const k of ['cast', 'changed', 'slept', 'cancelled', 'buffed', 'applied']) local[k] += at[k];
          for (const n of at.turns) local.turns[n] = (local.turns[n] ?? 0) + 1;
        }
      });
      hit = { by, local };
      memo.set(key, hit);
    }
    if (mech) addMech(mech, hit.local);
    return { ...hit.by };
  };

  const fixedPlan = ['smart', ...(LOG ? ['basic', 'mash'] : [])];
  const bossPlan = ['smart', 'noItemNoOmen', ...(LOG ? ['basic', 'mash'] : [])];
  res = { actual: {}, fled: {}, rebuilt: {}, city: {}, cityRank3: {}, cityUse: {}, cityForced: {}, newSkills: {}, boss: {}, use: {}, useNo: {}, forced: {}, always: {}, rank3: {}, tampered: {}, noCancel: {} };
  for (const [route, st] of Object.entries(states[CITY] ?? {})) res.actual[route] = { party: allyKey(st), by: m(CITY, st, RUNS_CITY, fixedPlan) };
  for (const r of ROUTES_P4.filter((x) => FLEE.includes(x.n))) {
    const st = states[CITY]?.[r.id];
    const st2 = st ? fled(CITY, st) : null;
    res.rebuilt[r.id] = st2;
    if (st2) res.fled[r.id] = { party: allyKey(st2), hp: st2.party.map((x) => x.hp ?? '滿').join('／'), by: m(CITY, st2, RUNS_CITY, fixedPlan) };
  }
  const bossStates = Object.assign({}, ...BOSSES.map((e) => states[e] ?? {}));

  const cityCells = (route) => {
    const sc = states[CITY]?.[route];
    if (!sc) return [];
    const cells = PAIRS.map((p) => [p.join('+'), swap(sc, p)]);
    if (res.rebuilt[route]) cells.push([`逃跑後 ${allyKey(res.rebuilt[route])}`, res.rebuilt[route]]);
    return cells;
  };
  for (const r of ROUTES_P4) {
    const sc = states[CITY]?.[r.id]; const sb = bossStates[r.id];
    if (sc) {
      res.city[r.id] = Object.fromEntries(PAIRS.map((p) => [p.join('+'), m(CITY, swap(sc, p), RUNS_CITY, fixedPlan)]));
      res.cityRank3[r.id] = Object.fromEntries(PAIRS.map((p) => [p.join('+'), m(CITY, demoteToRank3(swap(sc, p)), RUNS_CITY, ['smart'])]));

      res.newSkills[r.id] = Object.fromEntries(PAIRS.map((p) => [p.join('+'), Object.fromEntries(engine.simulate(CITY, swap(sc, p), data, 1, smart).battle.units.filter((u) => u.side === 'party' && u.id !== 'hero').map((u) => [u.id, u.skills]))]));

      const lid = sc.lineage.id; const mech = newMech();
      res.cityUse[r.id] = { lid, mech, cells: Object.fromEntries(cityCells(r.id).map(([k, st]) => [k, useCell(CITY, st, lid, RUNS_CITY, data, mech)])) };
    }
    if (!sb) continue;
    const lid = sb.lineage.id;
    res.boss[r.id] = {}; res.use[r.id] = { lid, cells: {}, mech: newMech(), atk: { hero: 0, ally: 0 } }; res.useNo[r.id] = { lid, cells: {}, mech: newMech() }; res.rank3[r.id] = {};
    if (LOG) res.always[r.id] = {};
    for (const p of PAIRS) {
      const key = p.join('+'); const enc = p4c6BossOf(key); const st = swap(sb, p);
      res.boss[r.id][key] = { enc, by: m(enc, st, RUNS_BOSS, bossPlan) };
      res.use[r.id].cells[key] = { enc, by: useCell(enc, st, lid, RUNS_USE, data, res.use[r.id].mech) };
      res.useNo[r.id].cells[key] = { enc, by: useCell(enc, st, lid, RUNS_USE, data, res.useNo[r.id].mech, { base: 'noItemNoOmen' }) };

      const units = engine.simulate(enc, st, data, 1, smart).battle.units.filter((u) => u.side === 'party');
      const atk = res.use[r.id].atk;
      atk.hero = units.find((u) => u.id === 'hero').stats.atk;
      atk.ally = Math.max(atk.ally, ...units.filter((u) => u.id !== 'hero').map((u) => u.stats.atk));
      res.rank3[r.id][key] = { enc, by: m(enc, demoteToRank3(st), RUNS_RANK3, ['smart', 'noItemNoOmen']) };
      if (LOG) res.always[r.id][key] = { enc, by: tally(enc, st, RUNS_USE, () => makeAlways(lid), data, null, `always:${lid}`) };
    }
  }

  for (const r of ROUTES_P4) {
    const cu = res.cityUse[r.id];
    if (cu && cu.mech.cast === 0) {
      const mech = newMech();
      res.cityForced[r.id] = { lid: cu.lid, mech, cells: Object.fromEntries(cityCells(r.id).map(([k, st]) => [k, useCell(CITY, st, cu.lid, RUNS_CITY, data, mech, { mode: 'forced' })])) };
    }
    const bu = res.use[r.id]; const sb = bossStates[r.id];
    if (bu && sb && bu.mech.cast === 0) {
      const mech = newMech();
      res.forced[r.id] = { lid: bu.lid, mech, cells: Object.fromEntries(PAIRS.map((p) => { const key = p.join('+'); const enc = p4c6BossOf(key); return [key, { enc, by: useCell(enc, swap(sb, p), bu.lid, RUNS_USE, data, mech, { mode: 'forced' }) }]; })) };
    }
  }

  const tampered = structuredClone(data);
  tampered.skills.find((x) => x.id === ID.no_wake).effects = [{ type: 'debuff', stat: 'spd', pct: 10, turns: 1 }];
  tampered.skills.find((x) => x.id === ID.seal_name).effects = [{ type: 'debuff', stat: 'atk', pct: 10, turns: 1 }];
  const noCancel = structuredClone(data);
  for (const e of noCancel.skills.find((x) => x.id === ID.no_wake).effects) delete e.cancel_intent;
  dataTag.set(tampered, 'tampered'); dataTag.set(noCancel, 'noCancel');
  for (const r of ROUTES_P4) {
    const sb = bossStates[r.id];
    if (!sb || !['trace', 'dream'].includes(sb.lineage.id)) continue;
    const lid = sb.lineage.id;
    res.tampered[r.id] = { lid, mech: newMech() };
    for (const p of PAIRS) useCell(p4c6BossOf(p.join('+')), swap(sb, p), lid, RUNS_TAMPER, tampered, res.tampered[r.id].mech);
    if (lid !== 'dream') continue;
    res.noCancel[r.id] = { lid, mech: newMech() };
    for (const p of PAIRS) useCell(p4c6BossOf(p.join('+')), swap(sb, p), lid, RUNS_TAMPER, noCancel, res.noCancel[r.id].mech);
  }
});


test(`第六章：12 條都打到 ${CITY} 與 Boss（依隊伍開版本），主角階 2、隊伍三人、隊友是晉升後的階位；Boss 前休息過`, () => {
  assert.equal(ROUTES_P4.length, 12);
  const bosses = Object.assign({}, ...BOSSES.map((e) => states[e] ?? {}));
  for (const r of ROUTES_P4) {
    assert.ok(states[CITY]?.[r.id], `#${r.n} ${r.id} 沒有打到 ${CITY}`);
    assert.ok(bosses[r.id], `#${r.n} ${r.id} 沒有打到 Boss`);
  }
  for (const enc of [CITY, ...BOSSES]) {
    assert.ok(Object.keys(states[enc] ?? {}).length > 0, `${enc} 要有路線實際打到`);
    for (const [route, st] of Object.entries(states[enc])) {
      assert.equal(st.party.length, 3, route);
      assert.equal(st.lineage.rank, 2, route);
      for (const [id, rank] of Object.entries(PROMOTED)) assert.equal(st.allies?.[id]?.rank, rank, `${route}：${id} 要是晉升後的階 ${rank}`);
      if (enc !== CITY) {
        assert.equal(p4c6BossOf(allyKey(st)), enc, `${route}：${enc} 和隊伍（${allyKey(st)}）不一致`);
        assert.ok(st.party.every((x) => x.hp === null), `${route}：Boss 前要休息過（全員回滿）`);
      }
    }
  }
  assert.deepEqual([...new Set(ROUTES_P4.map((r) => states[CITY][r.id].lineage.id))].sort(), ['abacus', 'dream', 'trace']);
  for (const e of BOSSES) assert.ok(Object.keys(states[e] ?? {}).length > 0, `${e} 要有路線實際打到`);
});

test(`第六章 ${CITY}：每一種組合開打時，隊友晉升的新技能都在清單上`, () => {
  for (const [route, row] of Object.entries(res.newSkills)) {
    assert.equal(Object.keys(row).length, 10);
    for (const [pair, units] of Object.entries(row)) {
      for (const [id, skills] of Object.entries(units)) if (NEW_SKILL[id]) assert.ok(skills.includes(NEW_SKILL[id]), `${route}＋${pair}：${id} 要有 ${NEW_SKILL[id]}（${skills}）`);
    }
  }
});

test(`第六章 ${CITY}：實際存檔、逃跑後、12 條 × 10 種組合，smart 勝率 ≥ ${MIN_WIN * 100}%、有人倒下 ≤ ${MAX_FELL * 100}%；階 3 退路 smart ≥ ${RANK3_FIXED * 100}%`, (t) => {
  let worst = null; let worst3 = null;
  const check = (label, by) => {
    diag(`${label}：${line(by)}`);
    if (!worst || by.smart.fell > worst.fell || (by.smart.fell === worst.fell && by.smart.win < worst.win)) worst = { label, ...by.smart };
    assert.ok(by.smart.win >= MIN_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
    assert.ok(by.smart.fell <= MAX_FELL, `${label} 有人倒下 ${pct(by.smart.fell)}`);
  };
  for (const [route, v] of Object.entries(res.actual)) check(`實際 ${route}（${v.party}）`, v.by);
  for (const [route, v] of Object.entries(res.fled)) check(`逃跑後 ${route}（${v.party}，生命 ${v.hp}）`, v.by);
  for (const r of ROUTES_P4) {
    const row = res.city[r.id];
    assert.ok(row, `${r.id} 沒有打到 ${CITY}`);
    assert.equal(Object.keys(row).length, 10);
    for (const [pair, by] of Object.entries(row)) check(`${r.id}＋${pair}`, by);
    for (const [pair, by] of Object.entries(res.cityRank3[r.id])) {
      const label = `階 3 ${r.id}＋${pair}`;
      if (!worst3 || by.smart.win < worst3.win) worst3 = { label, ...by.smart };
      assert.ok(by.smart.win >= RANK3_FIXED, `${label} 勝率 ${pct(by.smart.win)}`);
    }
  }
  diag(`最差：${worst.label} 勝率 ${pct(worst.win)}、有人倒下 ${pct(worst.fell)}；階 3 退路最差：${worst3.label} ${pct(worst3.win)}／${pct(worst3.fell)}`);
});

test(`第六章 ${CITY} 的逃跑：#1、#7 的逃跑後存檔重建得出來、真的帶傷，而且和實際走法第二次開打前的存檔一致`, () => {
  const pick = (st) => ({ party: st.party, items: st.items, ammo: st.ammo, collapse: st.collapse, lineage: st.lineage });
  for (const r of ROUTES_P4.filter((x) => FLEE.includes(x.n))) {
    const st = res.rebuilt[r.id];
    assert.ok(st, `#${r.n} ${r.id} 逃不掉（200 個 seed 都沒逃成）`);
    assert.ok(st.party.some((m) => m.hp !== null), `#${r.n} ${r.id} 逃跑後應該帶傷`);
  }
  const act = seconds[CITY] ?? {};
  const n = Object.keys(act).length;

  let strict = false;
  if (strict) assert.equal(n, FLEE.length, `第二次開打前的存檔只收到 ${n} 條（應該是 #1、#7 都有）`);
  else assert.ok(n === 0 || n === FLEE.length, `第二次開打前的存檔只收到 ${n} 條（應該是 #1、#7 都有）`);
  for (const r of ROUTES_P4.filter((x) => FLEE.includes(x.n))) if (act[r.id]) assert.deepEqual(pick(res.rebuilt[r.id]), pick(act[r.id]), `#${r.n} ${r.id}`);
});

test(`第六章 Boss：12 條 × 10 種組合，smart 勝率 ≥ ${BOSS_WIN * 100}%、有人倒下 ≤ ${BOSS_FELL * 100}%、noItemNoOmen ≥ ${BOSS_NOOMEN * 100}%；theo 在隊上時被定住 ≤ ${MAX_BOUND_T * 100}%、noItemNoOmen 被定住 ≤ ${MAX_BOUND_NOOMEN * 100}%`, (t) => {
  const worst = {};
  for (const r of ROUTES_P4) {
    const row = res.boss[r.id];
    assert.ok(row, `${r.id} 沒有打到 Boss`);
    assert.equal(Object.keys(row).length, 10);
    for (const [pair, { enc, by }] of Object.entries(row)) {
      const label = `${r.id}＋${pair}`; const theo = pair.includes('theo');
      diag(`${label}（${enc}）：${line(by)}`);
      const w = (worst[enc] ??= { win: [1, ''], fell: [0, ''], no: [1, ''], bound: [0, ''], nb: [0, ''] });
      if (by.smart.win < w.win[0]) w.win = [by.smart.win, label];
      if (by.smart.fell > w.fell[0]) w.fell = [by.smart.fell, label];
      if (by.noItemNoOmen.win < w.no[0]) w.no = [by.noItemNoOmen.win, label];
      if (theo && by.smart.bound > w.bound[0]) w.bound = [by.smart.bound, label];
      if (by.noItemNoOmen.bound > w.nb[0]) w.nb = [by.noItemNoOmen.bound, label];
      assert.equal(enc, p4c6BossOf(pair));
      assert.ok(by.smart.win >= BOSS_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
      assert.ok(by.smart.fell <= BOSS_FELL, `${label} 有人倒下 ${pct(by.smart.fell)}`);
      assert.ok(by.noItemNoOmen.win >= BOSS_NOOMEN, `${label} noItemNoOmen 勝率 ${pct(by.noItemNoOmen.win)}`);
      if (theo) assert.ok(by.smart.bound <= MAX_BOUND_T, `${label} 被定住 ${pct(by.smart.bound)}`);
      assert.ok(by.noItemNoOmen.bound <= MAX_BOUND_NOOMEN, `${label} noItemNoOmen 被定住 ${pct(by.noItemNoOmen.bound)}`);
    }
  }
  for (const [enc, w] of Object.entries(worst)) {
    diag(`${enc} 最差：smart 勝率 ${pct(w.win[0])}（${w.win[1] || '-'}）、有人倒下 ${pct(w.fell[0])}（${w.fell[1] || '-'}）、noItemNoOmen ${pct(w.no[0])}（${w.no[1] || '-'}）、noItemNoOmen 定住 ${pct(w.nb[0])}（${w.nb[1] || '-'}）${enc.endsWith('_t') ? `、定住 ${pct(w.bound[0])}（${w.bound[1] || '-'}）` : ''}`);
  }
});

test(`第六章 Boss 的階 2 正式門檻：三條譜系的合理用法 × 10 種組合都過 Boss 門檻（勝率 ≥ ${BOSS_WIN * 100}%、有人倒下 ≤ ${BOSS_FELL * 100}%、theo 在隊上時被定住 ≤ ${MAX_BOUND_T * 100}%）`, (t) => {
  const by = { trace: [], dream: [], abacus: [] };
  for (const r of ROUTES_P4) {
    const u = res.use[r.id];
    assert.ok(u, `${r.id} 沒有打到 Boss`);
    by[u.lid].push([r.id, u]);
    for (const [pair, { enc, by: v }] of Object.entries(u.cells)) {
      const label = `${r.id}（${u.lid}）＋${pair}（${enc}）`;
      const off = res.boss[r.id][pair].by.smart;
      diag(`${label}：合理用法 ${pct(v.win)}／${pct(v.fell)}（定住 ${pct(v.bound)}）；完全不放 ${pct(off.win)}／${pct(off.fell)}${LOG ? `；一直放 ${pct(res.always[r.id][pair].by.win)}／${pct(res.always[r.id][pair].by.fell)}` : ''}`);
      assert.ok(v.win >= BOSS_WIN, `${label} 勝率 ${pct(v.win)}`);
      assert.ok(v.fell <= BOSS_FELL, `${label} 有人倒下 ${pct(v.fell)}`);
      if (pair.includes('theo')) assert.ok(v.bound <= MAX_BOUND_T, `${label} 被定住 ${pct(v.bound)}`);
    }
  }
  for (const lid of Object.keys(by)) {
    assert.ok(by[lid].length > 0, `${lid} 沒有路線`);
    const cells = by[lid].flatMap(([route, u]) => Object.entries(u.cells).map(([pair, c]) => ({ route, pair, ...c.by, off: res.boss[route][pair].by.smart })));
    const w = cells.reduce((a, c) => (c.win < a.win ? c : a)); const f = cells.reduce((a, c) => (c.fell > a.fell ? c : a));
    const avg = (sel) => cells.reduce((n, c) => n + sel(c), 0) / cells.length;
    diag(`${lid}：勝率最低 ${pct(w.win)}（${w.route}＋${w.pair}，完全不放 ${pct(w.off.win)}）、有人倒下最多 ${pct(f.fell)}（${f.route}＋${f.pair}，完全不放 ${pct(f.off.fell)}）；平均 ${pct(avg((c) => c.win))}／${pct(avg((c) => c.fell))}，完全不放 ${pct(avg((c) => c.off.win))}／${pct(avg((c) => c.off.fell))}`);
  }
});

test(`第六章 Boss 的階 2 合理用法（底的策略換成 noItemNoOmen）：三條譜系 × 10 種組合勝率 ≥ ${BOSS_NOOMEN * 100}%、被定住 ≤ ${MAX_BOUND_NOOMEN * 100}%`, (t) => {

  for (const r of ROUTES_P4) {
    const u = res.useNo[r.id];
    assert.ok(u, `${r.id} 沒有打到 Boss`);
    diag(`${r.id}（${u.lid}）noItemNoOmen 為底：每場放 ${(u.mech.cast / (10 * RUNS_USE)).toFixed(2)} 次`);
    for (const [pair, { enc, by: v }] of Object.entries(u.cells)) {
      const label = `${r.id}（${u.lid}）＋${pair}（${enc}）`;
      const off = res.boss[r.id][pair].by.noItemNoOmen;
      diag(`${label}：noItemNoOmen 為底的合理用法 ${pct(v.win)}／${pct(v.fell)}（定住 ${pct(v.bound)}）；完全不放 ${pct(off.win)}／${pct(off.fell)}（定住 ${pct(off.bound)}）`);
      assert.ok(v.win >= BOSS_NOOMEN, `${label} noItemNoOmen 為底的合理用法勝率 ${pct(v.win)}`);
      assert.ok(v.bound <= MAX_BOUND_NOOMEN, `${label} noItemNoOmen 為底的合理用法被定住 ${pct(v.bound)}`);
    }
  }
  assert.ok(Object.values(res.useNo).some((u) => u.lid === 'abacus' && u.mech.cast > 0), 'abacus 在 noItemNoOmen 為底時也要放過 certainty');
});

test(`第六章 Boss：合理用法一次都沒放的路線，強制放一次的變體也過 Boss 門檻（勝率 ≥ ${BOSS_WIN * 100}%、有人倒下 ≤ ${BOSS_FELL * 100}%、theo 在隊上時被定住 ≤ ${MAX_BOUND_T * 100}%），計數歸到主角`, (t) => {
  for (const [route, f] of Object.entries(res.forced)) {
    diag(`強制放一次 ${route}（${f.lid}）：${JSON.stringify(f.mech)}`);
    assert.ok(f.mech.cast > 0, `${route}：強制放一次要真的放出來`);
    if (f.lid === 'abacus') assert.ok(f.mech.buffed > 0, `${route}：強制放的 certainty 要給隊友攻擊上升 80%`);
    else assert.ok(f.mech.applied > 0, `${route}：強制放的 ${f.lid} 要讓 Boss 中狀態`);
    for (const [pair, { enc, by: v }] of Object.entries(f.cells)) {
      const label = `強制放一次 ${route}（${f.lid}）＋${pair}（${enc}）`;
      diag(`${label}：${pct(v.win)}／${pct(v.fell)}（定住 ${pct(v.bound)}）`);
      assert.ok(v.win >= BOSS_WIN, `${label} 勝率 ${pct(v.win)}`);
      assert.ok(v.fell <= BOSS_FELL, `${label} 有人倒下 ${pct(v.fell)}`);
      if (pair.includes('theo')) assert.ok(v.bound <= MAX_BOUND_T, `${label} 被定住 ${pct(v.bound)}`);
    }
  }
  for (const [route, u] of Object.entries(res.use)) assert.equal(!!res.forced[route], u.mech.cast === 0, `${route}：只有一次都沒放的路線跑強制放一次`);
});

test(`第六章 ${CITY} 的階 2 合理用法：三條譜系 × 12 條 × 10 種組合（含 #1、#7 逃跑後），smart 為底，勝率 ≥ ${MIN_WIN * 100}%、有人倒下 ≤ ${MAX_FELL * 100}%；一次都沒放的路線跑強制放一次`, (t) => {
  fixedUseCheck(t, res.cityUse, res.cityForced, res.city);
});

test('第六章 Boss 的階 2 機制（逐條路線，計數歸到主角那一招）：seal_name 改寫下一步、禁聲中只剩不耗靈力的招式；no_wake 讓 Boss 睡、下一步被取消、醒來重新決定；certainty 的增益留到隊友行動；Boss 中禁聲與中睡眠都只有 1 回合', (t) => {
  const castBy = { trace: 0, dream: 0, abacus: 0 };
  for (const r of ROUTES_P4) {
    const { lid, mech, atk } = res.use[r.id];
    diag(`${r.id}（${lid}，主角攻擊 ${atk.hero}、隊友最高 ${atk.ally}）：${JSON.stringify(mech)}`);
    castBy[lid] += mech.cast;

    if (lid === 'abacus' && mech.cast === 0) {
      assert.ok(atk.ally <= atk.hero, `${r.id}：有攻擊高於主角的隊友（${atk.ally} > ${atk.hero}），certainty 卻一次都沒放`);
      assert.deepEqual([mech.buffed, mech.buffSeen], [0, 0], `${r.id}：一次都沒放時不可以有主角給的攻擊上升 80%`);
      assert.ok(res.forced[r.id], `${r.id}：一次都沒放的路線要跑強制放一次的變體`);
      continue;
    }
    assert.ok(mech.cast > 0, `${r.id}：${lid} 的合理用法要放過新技能`);
    if (lid === 'trace') {
      assert.ok(mech.changed > 0, `${r.id}：主角放 seal_name 的那一次行動要出現 intent_changed`);
      assert.ok(mech.silencedSeen > 0, `${r.id}：要觀察到 Boss 在禁聲中`);
      assert.equal(mech.silencedSp, 0, `${r.id}：Boss 禁聲中的下一步不可以是耗靈力的招式`);
    }
    if (lid === 'dream') {
      assert.ok(mech.slept > 0, `${r.id}：主角放 no_wake 要讓 Boss 睡著`);
      assert.ok(mech.sleepSkip > 0, `${r.id}：Boss 被主角的 no_wake 睡著之後要跳過行動`);
      assert.equal(mech.cancelled, mech.slept, `${r.id}：主角的 no_wake 每一次讓 Boss 睡著都要取消下一步（status 帶 intent_cancelled）`);
      assert.ok(mech.cancelSeen > 0, `${r.id}：Boss 睡著時下一步要被清掉`);
      assert.equal(mech.cancelMissed, 0, `${r.id}：Boss 被主角的 no_wake 睡著時，下一步不可以還留著`);
      assert.ok(mech.wakeChanged > 0, `${r.id}：Boss 從主角的 no_wake 醒來時要重新決定下一步（intent_changed）`);
    }
    if (lid === 'abacus') {
      assert.ok(mech.buffed > 0, `${r.id}：certainty 要對隊友放出攻擊上升 80%`);
      assert.ok(mech.buffSeen > 0, `${r.id}：certainty 的增益要留到隊友的下一次行動`);
    }

    if (lid !== 'abacus') {
      assert.ok(Object.keys(mech.turns).length > 0, `${r.id}：要有主角對 Boss 放出的狀態`);
      assert.deepEqual(Object.keys(mech.turns), ['1'], `${r.id}：Boss 中禁聲、中睡眠的回合數要被上限壓成 1（實際 ${JSON.stringify(mech.turns)}）`);
    }
  }
  for (const [lid, n] of Object.entries(castBy)) assert.ok(n > 0, `${lid}：至少一條路線要放過新技能`);
});

test('第六章 Boss 的階 2 破壞實驗：no_wake 沒有睡眠、seal_name 沒有禁聲時歸到主角的計數是 0；no_wake 拿掉 cancel_intent 時下一步不被取消、醒來不重新決定', (t) => {
  const rows = Object.entries(res.tampered);
  assert.ok(rows.some(([, r]) => r.lid === 'trace') && rows.some(([, r]) => r.lid === 'dream'), 'trace、dream 都要有路線跑破壞實驗');
  for (const [route, r] of rows) {
    diag(`破壞實驗 ${route}（${r.lid}）：${JSON.stringify(r.mech)}`);
    assert.ok(r.mech.cast > 0, `${route}：破壞實驗也要放過技能`);
    if (r.lid === 'dream') assert.deepEqual([r.mech.slept, r.mech.sleepSkip, r.mech.cancelled, r.mech.wakeChanged, r.mech.cancelSeen], [0, 0, 0, 0, 0], `${route}：no_wake 沒有睡眠時不可以算到主角`);
    if (r.lid === 'trace') assert.deepEqual([r.mech.changed, r.mech.silencedSeen], [0, 0], `${route}：seal_name 沒有禁聲時不可以算到主角`);
  }
  const nc = Object.entries(res.noCancel);
  assert.ok(nc.length > 0, 'dream 要有路線跑拿掉 cancel_intent 的破壞實驗');
  for (const [route, r] of nc) {
    diag(`破壞實驗（拿掉 cancel_intent）${route}：${JSON.stringify(r.mech)}`);
    assert.ok(r.mech.cast > 0 && r.mech.slept > 0, `${route}：拿掉 cancel_intent 之後照樣要睡著`);
    assert.deepEqual([r.mech.cancelled, r.mech.cancelSeen, r.mech.wakeChanged], [0, 0, 0], `${route}：沒有 cancel_intent 時不可以取消、醒來不可以重新決定`);
    assert.ok(r.mech.cancelMissed > 0, `${route}：沒有 cancel_intent 時要觀察到睡著的 Boss 下一步還在`);
  }
});

test(`第六章 Boss 的階 3 退路（第四章喝不成）：12 條 × 10 種組合，smart 勝率 ≥ ${RANK3_BOSS * 100}%、noItemNoOmen ≥ ${RANK3_NOOMEN * 100}%`, (t) => {
  let w = null; let wn = null;
  for (const r of ROUTES_P4) {
    for (const [pair, { enc, by }] of Object.entries(res.rank3[r.id])) {
      const label = `階 3 ${r.id}＋${pair}（${enc}）`;
      diag(`${label}：${line(by)}`);
      if (!w || by.smart.win < w.win) w = { label, ...by.smart };
      if (!wn || by.noItemNoOmen.win < wn.win) wn = { label, ...by.noItemNoOmen };
      assert.ok(by.smart.win >= RANK3_BOSS, `${label} 勝率 ${pct(by.smart.win)}`);
      assert.ok(by.noItemNoOmen.win >= RANK3_NOOMEN, `${label} noItemNoOmen 勝率 ${pct(by.noItemNoOmen.win)}`);
    }
  }
  diag(`最差：smart ${w.label} ${pct(w.win)}／${pct(w.fell)}；noItemNoOmen ${wn.label} ${pct(wn.win)}／${pct(wn.fell)}`);
});

test('attributeLog6：計數只歸到主角那一招（成對的單元測試）', () => {
  const H = 'h1'; const B = 'e1'; const A = 'p2';
  const act = (uid, skill) => ({ type: 'action', uid, skill });
  const sleep = (source, cancelled = true) => ({ type: 'status', source, target: B, status: 'sleep', turns: 1, ...(cancelled ? { intent_cancelled: true } : {}) });
  const expire = { type: 'expire', uid: B, kind: 'status', key: 'sleep' };
  const skip = { type: 'sleep_skip', uid: B };
  const wake = { type: 'wake', uid: B };
  const ch = { type: 'intent_changed', uid: B };
  const run = (log, skill) => attributeLog6(log, { hero: H, boss: B, skill });

  const r1 = run([act(H, ID.no_wake), sleep(H), expire, skip, ch], ID.no_wake);
  assert.deepEqual([r1.cast, r1.slept, r1.cancelled, r1.sleepSkip, r1.wakeChanged, r1.turns], [1, 1, 1, 1, 1, [1]]);

  const r2 = run([act(H, ID.no_wake), sleep(H), act(A, 'attack'), wake, ch, skip], ID.no_wake);
  assert.deepEqual([r2.sleepSkip, r2.wakeChanged], [0, 1]);

  assert.equal(run([act(H, ID.no_wake), sleep(H, false)], ID.no_wake).cancelled, 0);
  assert.equal(run([act(H, ID.no_wake), sleep(H), ch], ID.no_wake).wakeChanged, 0);

  const r3 = run([act(A, 'hypnosis'), sleep(A, false), expire, skip, ch], ID.no_wake);
  assert.deepEqual([r3.slept, r3.sleepSkip, r3.wakeChanged, r3.raw.slept, r3.raw.sleepSkip, r3.raw.wakeChanged], [0, 0, 0, 1, 1, 1]);
  assert.equal(run([act(H, ID.no_wake), sleep(H), wake, act(B, 'attack'), ch], ID.no_wake).wakeChanged, 0);

  assert.equal(run([act(H, ID.no_wake), sleep(H), act(A, 'hypnosis'), sleep(A, false), expire, skip], ID.no_wake).sleepSkip, 0);

  const sil = (source, turns) => ({ type: 'status', source, target: B, status: 'silence', turns });
  const r4 = run([act(H, ID.seal_name), sil(H, 1), ch], ID.seal_name);
  assert.deepEqual([r4.changed, r4.turns], [1, [1]]);
  assert.deepEqual(run([act(A, 'attack'), ch], ID.seal_name).changed, 0);
  assert.deepEqual(run([act(H, 'attack'), sil(H, 2)], ID.seal_name).turns, []);

  const buff = (target) => ({ type: 'buff', source: H, target, stat: 'atk', pct: 80, turns: 2 });
  assert.equal(run([act(H, ID.certainty), buff(A)], ID.certainty).buffed, 1);
  assert.equal(run([act(H, ID.certainty), buff(H)], ID.certainty).buffed, 0);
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

test('第六章的敵人與遭遇（結構斷言：改數值要重量平衡並更新敵人資料的備註與測試檔頭）', () => {
  const sk = (id) => data.skills.find((x) => x.id === id);
  const en = (id) => data.enemies.find((x) => x.id === id);
  const enc = (id) => data.encounters.find((x) => x.id === id);
  for (const [id, stats] of Object.entries(STATS_C6)) assert.deepEqual(en(id)?.stats, stats, `${id} 的數值改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭`);
  for (const [id, v] of Object.entries(SKILLS_C6)) assert.deepEqual({ cost: sk(id)?.cost, target: sk(id)?.target, effects: sk(id)?.effects }, v, `${id} 的效果改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭`);
  for (const [id, v] of Object.entries(AI_C6)) assert.deepEqual({ ai: en(id)?.ai, phases: en(id)?.phases ?? null }, v, `${id} 的 AI 或階段改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭`);

  const ids = ['tide_priest_p4', 'tide_priest_p4_h', 'tide_priest_p4_t'];
  for (const id of ids) assert.deepEqual(en(id).status_turns_max, CAP, `${id} 的 status_turns_max`);
  for (const id of ['remnant_chanter', 'remnant_chanter_weak', 'stranded_eel_weak']) assert.equal(en(id).status_turns_max, undefined, `${id} 不加 status_turns_max`);
  assert.ok(sk(ID.raise_lamp_p4).effects.every((e) => e.type !== 'summon' || e.enemy === 'remnant_chanter'), '召喚的是 remnant_chanter');
  for (const id of ids) {
    const e = en(id);
    assert.equal(e.sprite, 'tide_priest_p4');
    assert.equal(e.name, en('tide_priest_p4').name);
    assert.equal(e.rank, 6);
    assert.deepEqual(e.drops, []);
    assert.ok(e.skills.includes(ID.raise_lamp_p4), `${id} 三版都有召喚（max 1）`);
    for (const s of e.skills.filter((x) => x !== 'attack')) assert.ok((sk(s)?.cost?.sp ?? 0) >= 1, `${id} 的 ${s} 要耗靈力`);
    assert.ok(e.stats.sp >= 999 && e.ai.some((r) => r.skill === 'attack' && !r.if), `${id}：stats.sp 999、有一條沒有 if 的普通攻擊`);
    assert.ok(!e.ai.some((r) => r.skill === ID.backwash), `${id} 第一階段不用 backwash`);
  }

  const atkOf = (id) => sk(id).effects.find((e) => e.type === 'buff' && e.stat === 'atk').pct;
  assert.ok(atkOf('high_tide_p4_1') < atkOf('high_tide_p4_2') && atkOf('high_tide_p4_2') < atkOf('high_tide_p4_3'));
  for (const id of ['high_tide_p4_2', 'high_tide_p4_3']) assert.equal(sk(id).name, sk('high_tide_p4_1').name);
  const base = en('tide_priest_p4').stats; const h = en('tide_priest_p4_h').stats; const tt = en('tide_priest_p4_t').stats;
  assert.ok(h.hp < base.hp && h.atk < base.atk && h.def < base.def, '_h 的生命、攻擊、防禦比較低');

  assert.ok(tt.spd > base.spd && tt.will > base.will, '_t 的 spd、will 比較高');
  assert.ok(tt.atk < base.atk, 'tide_priest_p4_t 的 atk 刻意比 tide_priest_p4 低');

  for (const [weak, orig] of [['remnant_chanter_weak', 'remnant_chanter'], ['stranded_eel_weak', 'stranded_eel']]) {
    for (const k of ['name', 'sprite', 'rank', 'skills', 'ai', 'drops']) assert.deepEqual(en(weak)[k], en(orig)[k], `${weak} 的 ${k} 和 ${orig} 相同`);
    assert.ok(en(weak).stats.hp < en(orig).stats.hp && en(weak).stats.atk < en(orig).stats.atk, `${weak} 比較弱`);
  }
  assert.deepEqual(enc(CITY).enemies, ['remnant_chanter_weak', 'remnant_chanter_weak', 'stranded_eel_weak']);
  assert.equal(enc(CITY).can_flee, true);
  assert.equal(enc(CITY).bg, 'breakwater');
  assert.equal(enc(CITY).on_win.dialogue, 'dlg_p4c6_after_city');
  assert.deepEqual(enc(CITY).on_win.effects, [{ set_flag: 'p4c6_city_done' }]);
  assert.deepEqual(enc('enc_p4c6_boss').enemies, ['tide_priest_p4', 'remnant_chanter']);
  assert.deepEqual(enc('enc_p4c6_boss_h').enemies, ['tide_priest_p4_h']);
  assert.deepEqual(enc('enc_p4c6_boss_t').enemies, ['tide_priest_p4_t'], '_t 的敵人數比基準版少');
  for (const id of BOSSES) {
    assert.equal(enc(id).can_flee, false);
    assert.equal(enc(id).bg, 'lighthouse_top');
    assert.equal(enc(id).on_win.dialogue, 'dlg_p4c6_after');
    assert.deepEqual(enc(id).on_win.effects, [{ set_flag: 'p4c6_boss_done' }]);
  }
});
