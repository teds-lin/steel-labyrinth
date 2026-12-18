// 自動產生的檔案，不要直接修改。
import { runPart4Sim, designContext4, ROUTES_P4, p4c7FinalOf, loadEngine } from '../lib/part4-replay.js';
import { test, beforeAll as before, afterAll as after, vi } from 'vitest';
vi.setConfig({ testTimeout: 1_800_000, hookTimeout: 1_800_000 });
const diag = (m) => { if (process.env.P4_BAL_LOG === '1') console.log(m); };
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const pub = here;
const LOG = process.env.P4_BAL_LOG === '1';
const TRIAL = 'enc_p4c7_trial';
const NORMAL = ['enc_p4c7_final', 'enc_p4c7_final_h'];
const WEAK = 'enc_p4c7_final_waned';
const RUNS_TRIAL = 100; const RUNS_FINAL = 200; const RUNS_EDGE = 100; const RUNS_USE = 200; const RUNS_TIGHT = 1000; const RUNS_TAMPER = 30;

const TIGHT_MARGIN = 0.02;
const TRIAL_WIN = 0.98; const TRIAL_FELL = 0.2; const RANK2_TRIAL = 0.9;
const FINAL_WIN = 0.95; const FINAL_FELL = 0.33; const FINAL_NOOMEN = 0.6;
const WEAK_WIN = 0.98; const WEAK_FELL = 0.2;
const EDGE_WIN = 0.6; const RANK2_NOOMEN = 0.3;
const PAIRS = [['ada', 'herb'], ['ada', 'nara'], ['herb', 'nara']];
const COOLDOWN = 3;
const CAP = { silence: 1, sleep: 1, nightmare: 1, bind: 0 };
const PROMOTED = { ada: 5, marlo: 4, herb: 6, nara: 5 };
const swap = (st, p) => ({ ...st, party: [st.party[0], ...p.map((id) => ({ id, hp: null, sp: null }))] });
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const isBoss = (id) => /^chorus_/.test(id);
const allyKey = (st) => st.party.map((x) => x.id).filter((x) => x !== 'hero').join('+');
const has = (u, s) => typeof u?.status?.[s] === 'number' && u.status[s] > 0;
const line = (by) => Object.entries(by).map(([n, v]) => `${n} ${pct(v.win)}／${pct(v.fell)}${v.bound !== undefined ? `（定住 ${pct(v.bound)}、睡著 ${pct(v.slept)}、Boss 行動最多 ${v.maxAct}）` : ''}`).join('；');

const demoteToRank2 = (st) => {
  const lin = st.lineage;
  const learned = lin.learned.map((x, i) => (i === lin.learned.length - 1 && x.to === 1 ? { ...x, to: 2 } : x));
  return { ...structuredClone(st), lineage: { ...lin, rank: 2, learned }, promotions: (st.promotions ?? []).filter((p) => !(p.rank === 1 && p.chapter === 'p4_chapter7')) };
};

export const STATS_C7 = {
  chorus_misplaced: { hp: 480, sp: 999, atk: 14, def: 7, spd: 9, will: 40, eva: 0 },
  chorus_misplaced_h: { hp: 340, sp: 999, atk: 11, def: 5, spd: 9, will: 40, eva: 0 },
  chorus_waned: { hp: 280, sp: 999, atk: 10, def: 4, spd: 9, will: 40, eva: 0 },
  lured_one: { hp: 50, sp: 999, atk: 1, def: 4, spd: 8, will: 10, eva: 0 },
  remnant_chanter: { hp: 58, sp: 999, atk: 12, def: 5, spd: 9, will: 8, eva: 3 },
  stranded_eel: { hp: 64, sp: 999, atk: 11, def: 5, spd: 10, will: 10, eva: 8 },
};

export const SKILLS_C7 = {
  mirror_back: { cost: { sp: 12 }, target: 'enemy', effects: [{ type: 'damage', power: 220 }, { type: 'debuff', stat: 'atk', pct: 30, turns: 2 }] },
  last_dream: { cost: { sp: 16 }, target: 'enemy_all', effects: [{ type: 'status', status: 'sleep', chance: 60, turns: 2 }, { type: 'heal', pct: 25, on: 'self' }] },
  settle_ledger: { cost: { sp: 10 }, target: 'enemy', effects: [{ type: 'settle_delayed' }, { type: 'damage', fixed: 40 }] },
  give_up_p4: { cost: { sp: 1 }, target: 'enemy_all', effects: [{ type: 'debuff', stat: 'will', pct: 30, turns: 3 }] },
  unlit_lamp: { cost: { sp: 1 }, target: 'enemy', effects: [{ type: 'status', status: 'confuse', chance: 100, turns: 2 }] },
  come_back_p4: { cost: { sp: 1 }, target: 'enemy_all', effects: [{ type: 'damage', power: 100 }, { type: 'collapse', amount: 2 }] },
  gap_beat: { cost: { sp: 1 }, target: 'self', effects: [{ type: 'debuff', stat: 'def', pct: 60, turns: 1 }] },
  pull_to_end: { cost: { sp: 1 }, target: 'enemy', effects: [{ type: 'delayed_damage', power: 130, turns: 2 }] },
  tide_sound: { cost: { sp: 1 }, target: 'self', effects: [{ type: 'summon', enemy: 'lured_one', max: 1 }] },
  block_way: { cost: { sp: 1 }, target: 'self', effects: [{ type: 'buff', stat: 'def', pct: 50, turns: 3 }] },
  pull_to_water: { cost: { sp: 1 }, target: 'enemy', effects: [{ type: 'debuff', stat: 'spd', pct: 20, turns: 2 }] },
  chorus_p4: { cost: { sp: 1 }, target: 'ally_all', effects: [{ type: 'buff', stat: 'atk', pct: 30, turns: 2 }] },
  mud_coil: { cost: { sp: 1 }, target: 'enemy', effects: [{ type: 'damage', power: 90 }, { type: 'debuff', stat: 'spd', pct: 20, turns: 2 }] },
};

const ID = Object.fromEntries([...Object.keys(SKILLS_C7), ...Object.keys({ seal_name: 0, no_wake: 0, certainty: 0, ledger: 0 })].map((k) => [k, k]));
const SKILLS_OF = { trace: [ID.seal_name, ID.mirror_back], dream: [ID.no_wake, ID.last_dream], abacus: [ID.settle_ledger, ID.certainty] };

const BIG = new Set([ID.come_back_p4, ID.pull_to_end]);

const win = (n) => [{ turn_gte: n }, { not: { turn_gte: n + 1 } }];
const beats = (b) => [...Array.from({ length: 40 }, (_, i) => ({ skill: b[i % 4], weight: 100, if: { all: win(i + 1) } })), { skill: 'attack', weight: 0.01 }];
const FULL_AI = beats([ID.give_up_p4, ID.unlit_lamp, ID.come_back_p4, ID.gap_beat]);
const FULL_PHASES = [
  { hp_lte_pct: 75, add_ai: Array.from({ length: 10 }, (_, i) => ({ skill: ID.tide_sound, weight: 1000, if: { all: [...win(4 * i + 1), { allies_lte: 1 }] } })), dialogue: 'dlg_p4c7_final_p75' },
  { hp_lte_pct: 50, add_ai: Array.from({ length: 10 }, (_, i) => ({ skill: ID.pull_to_end, weight: 1000, if: { all: win(4 * i + 2) } })), dialogue: 'dlg_p4c7_final_p50' },
  { hp_lte_pct: 25, on_kill: true, dialogue: 'dlg_p4c7_final_p25' },
];

export const AI_C7 = {
  chorus_misplaced: { ai: FULL_AI, phases: FULL_PHASES },
  chorus_misplaced_h: { ai: FULL_AI, phases: FULL_PHASES },
  chorus_waned: { ai: beats([ID.give_up_p4, 'attack', ID.come_back_p4, ID.gap_beat]), phases: [{ hp_lte_pct: 50, dialogue: 'dlg_p4c7_waned_p50' }, { hp_lte_pct: 25, on_kill: true, dialogue: 'dlg_p4c7_waned_p25' }] },
  lured_one: { ai: [{ skill: 'guard', weight: 1 }, { skill: ID.block_way, weight: 2 }, { skill: ID.pull_to_water, weight: 2 }], phases: null },
  remnant_chanter: { ai: [{ skill: ID.chorus_p4, weight: 1, if: { turn_gte: 2 } }, { skill: 'attack', weight: 2 }], phases: null },
  stranded_eel: { ai: [{ skill: ID.mud_coil, weight: 1, if: { turn_gte: 2 } }, { skill: 'attack', weight: 2 }], phases: null },
};

const MECH_KEYS = ['cast', 'changed', 'statusBoss', 'cancelled', 'atkDown', 'settled', 'none', 'buffed', 'silencedSeen', 'silencedSp'];
const newMech = () => Object.fromEntries([...SKILLS_OF.trace, ...SKILLS_OF.dream, ...SKILLS_OF.abacus].map((s) => [s, { ...Object.fromEntries(MECH_KEYS.map((k) => [k, 0])), turnsBoss: {}, turnsAdd: {} }]));
const addMech = (to, from) => {
  for (const [s, m] of Object.entries(from)) {
    for (const k of MECH_KEYS) to[s][k] += m[k];
    for (const t of ['turnsBoss', 'turnsAdd']) for (const [n, c] of Object.entries(m[t])) to[s][t][n] = (to[s][t][n] ?? 0) + c;
  }
};

export function attributeHero(log, { hero, boss }) {
  const out = newMech();
  let actor = null; let used = null;
  for (const e of log) {
    if (e.type === 'action') { actor = e.uid; used = e.skill; if (actor === hero && out[used]) out[used].cast++; continue; }
    if (e.type === 'turn_start' || e.type === 'sleep_skip' || e.type === 'bind_skip') { actor = null; used = null; continue; }
    if (actor !== hero || !out[used]) continue;
    const m = out[used];
    if (e.type === 'intent_changed' && e.uid === boss) m.changed++;
    if (e.type === 'status' && e.source === hero && ['silence', 'sleep'].includes(e.status)) {
      if (e.target === boss) { m.statusBoss++; m.turnsBoss[e.turns] = (m.turnsBoss[e.turns] ?? 0) + 1; } else if (/^e/.test(e.target)) m.turnsAdd[e.turns] = (m.turnsAdd[e.turns] ?? 0) + 1;
      if (e.intent_cancelled) m.cancelled++;
    }
    if (e.type === 'debuff' && e.source === hero && e.target === boss && e.stat === 'atk') m.atkDown++;
    if (e.type === 'delayed_settled' && e.uid === boss) m.settled++;
    if (e.type === 'delayed_none' && e.target === boss) m.none++;
    if (e.type === 'buff' && e.source === hero && e.stat === 'atk' && e.pct === 80 && e.target !== hero) m.buffed++;
  }
  return out;
}

let out; let data; let engine; let res; const states = {};

before(async () => {
  out = join(here, 'web', 'data');
  await runPart4Sim(out, { ...designContext4(), onBattle: (route, encId, st) => {
    if (!/^enc_p4c7_/.test(encId)) return;
    states[encId] ??= {};
    if (!states[encId][route]) states[encId][route] = structuredClone(st);
  } });
  engine = await loadEngine(pub);
  ({ bundle: data } = engine.loadBundle(out));
  const smart = engine.makeSmartPolicy({ useItems: false, focusAdds: true });
  const pol = {
    smart, noItemNoOmen: engine.makeSmartPolicy({ useItems: false, useOmen: false, focusAdds: true }),
    basic: engine.basicPolicy, mash: engine.mashPolicy,
  };

  const outcome = (r, st) => {
    const boss = r.battle.units.find((u) => isBoss(u.id));
    let act = 0; let bound = 0; let slept = 0; let col = Number.isInteger(st.collapse) ? st.collapse : 0;
    for (const e of r.log) {
      if (e.type === 'collapse') col = Math.max(col, e.total);
      if (!boss || e.uid !== boss.uid) continue;
      if (e.type === 'action') act++; else if (e.type === 'bind_skip') bound++; else if (e.type === 'sleep_skip') slept++;
    }
    return { win: r.outcome === 'victory', fell: r.battle.units.some((u) => u.side === 'party' && !u.alive), act, bound, slept, lost: r.outcome === 'lost_control', col, openLost: r.log[0]?.type === 'lost_control', long19: act >= 19 };
  };

  const memo = new Map();
  const dataTag = new Map([[data, 'data']]);
  const battleKey = (st) => JSON.stringify([st.party, st.lineage, st.allies ?? null, st.items ?? null, st.ammo ?? 0, st.collapse ?? 0]);
  const memoKey = (tag, enc, st, runs, d) => JSON.stringify([tag, enc, runs, dataTag.get(d), battleKey(st)]);
  const tally = (enc, st, runs, policyOf, d = data, each = null, tag = null) => {
    const key = tag !== null && !each ? memoKey(tag, enc, st, runs, d) : null;
    if (key !== null && memo.has(key)) return { ...memo.get(key) };
    let w = 0; let f = 0; let act = 0; let bound = 0; let slept = 0; let lost = 0; let col = 0; let maxAct = 0; let openLost = 0; let long19 = 0;
    for (let seed = 1; seed <= runs; seed++) {
      const r = engine.simulate(enc, st, d, seed, policyOf());
      const o = outcome(r, st);
      w += o.win; f += o.fell; act += o.act; bound += o.bound; slept += o.slept; lost += o.lost; col = Math.max(col, o.col); maxAct = Math.max(maxAct, o.act); openLost += o.openLost; long19 += o.long19;
      if (each) each(r);
    }
    const skip = Math.max(1, act + bound + slept);
    const by = { win: w / runs, fell: f / runs, lost, col, openLost, ...(enc === TRIAL ? {} : { bound: bound / skip, slept: slept / skip, maxAct, long19 }) };
    if (key !== null) memo.set(key, by);
    return { ...by };
  };
  const m = (enc, st, runs, names) => Object.fromEntries(names.map((n) => [n, tally(enc, st, runs, () => pol[n], data, null, n)]));

  const skillDef = (d, id) => d.skills.find((x) => x.id === id);
  const hurts = (d, id) => (skillDef(d, id)?.effects ?? []).some((e) => e.type === 'damage' || e.type === 'delayed_damage' || e.type === 'dot');
  const hasDamage = (d, id) => (skillDef(d, id)?.effects ?? []).some((e) => e.type === 'damage');
  const predict = (bt, u, d, base) => { const fake = { ...bt, actor: u.uid }; const c = engine.commands(fake, d); return c ? base(fake, c, d) : null; };
  const top = (xs, score) => xs.reduce((a, u) => (a === null || score(u) > score(a) ? u : a), null);
  const certaintyTarget = (bt, d, actor, base) => top(bt.units.filter((u) => u.alive && u.side === 'party' && u.id !== 'hero' && u.stats.atk > actor.stats.atk && !((u.mods?.['buff:atk']?.pct ?? 0) >= 50))
    .filter((u) => { const a = predict(bt, u, d, base); return a?.type === 'skill' && hasDamage(d, a.skill); }), (u) => u.stats.atk);

  const makeUse = (lid, base = smart) => {
    let turns = 0; let last = -Infinity;
    const decide = (bt, cmds, d, actor) => {
      if (actor?.id !== 'hero') return null;
      turns++;
      const ok = (id) => cmds.skills.some((s) => s.id === id && s.usable);
      const boss = bt.units.find((u) => u.alive && isBoss(u.id));
      if (!boss) return null;
      const rev = boss.revealed && boss.intent ? boss.intent.skill : null;
      if (lid === 'trace') {
        if (ok(ID.seal_name) && rev && BIG.has(rev) && !has(boss, 'silence')) return { type: 'skill', skill: ID.seal_name, target: boss.uid };
        if (ok(ID.mirror_back) && rev && hurts(d, rev) && !boss.mods?.['debuff:atk']) return { type: 'skill', skill: ID.mirror_back, target: boss.uid };
      }
      if (lid === 'dream' && turns - last >= COOLDOWN && !has(boss, 'sleep')) {
        const adds = bt.units.some((u) => u.alive && u.side === 'enemy' && u !== boss);
        if (ok(ID.no_wake) && rev && BIG.has(rev)) { last = turns; return { type: 'skill', skill: ID.no_wake, target: boss.uid }; }
        if (ok(ID.last_dream) && (adds || (rev && BIG.has(rev)))) { last = turns; return { type: 'skill', skill: ID.last_dream }; }
      }
      if (lid === 'abacus') {
        if (ok(ID.settle_ledger) && (boss.delayed?.length ?? 0) > 0) return { type: 'skill', skill: ID.settle_ledger, target: boss.uid };
        if (ok(ID.certainty)) { const t = certaintyTarget(bt, d, actor, base); if (t) return { type: 'skill', skill: ID.certainty, target: t.uid }; }
      }
      return null;
    };
    return (bt, cmds, d) => {
      const mine = decide(bt, cmds, d, bt.units.find((u) => u.uid === cmds.actor));
      if (mine) return mine;
      const b0 = base(bt, cmds, d);

      if (lid === 'abacus' && b0?.type === 'skill' && b0.skill === 'attack' && bt.units.find((u) => u.uid === cmds.actor)?.id === 'hero') {
        const boss = bt.units.find((u) => u.alive && isBoss(u.id));
        if (boss && !(boss.delayed?.length) && cmds.skills.some((x) => x.id === ID.ledger && x.usable)) return { type: 'skill', skill: ID.ledger, target: boss.uid };
      }
      return b0;
    };
  };

  const observed = (policy, obs) => (bt, cmds, d) => {
    const boss = bt.units.find((u) => u.alive && isBoss(u.id));
    if (boss && has(boss, 'silence') && boss.intent) { obs.silencedSeen++; if ((skillDef(d, boss.intent.skill)?.cost?.sp ?? 0) > 0) obs.silencedSp++; }
    return policy(bt, cmds, d);
  };

  const makeForced = (skill) => {
    let done = false;
    return (bt, cmds, d) => {
      const actor = bt.units.find((u) => u.uid === cmds.actor);
      if (!done && actor?.id === 'hero' && cmds.skills.some((s) => s.id === skill && s.usable)) {
        const boss = bt.units.find((u) => u.alive && isBoss(u.id));
        if (skill === ID.last_dream) { done = true; return { type: 'skill', skill }; }

        if (skill === ID.settle_ledger && boss && !(boss.delayed?.length)) {
          if (cmds.skills.some((x) => x.id === ID.ledger && x.usable)) return { type: 'skill', skill: ID.ledger, target: boss.uid };
          return smart(bt, cmds, d);
        }
        if (skill === ID.certainty) {
          const t = top(bt.units.filter((u) => u.alive && u.side === 'party' && u.id !== 'hero'), (u) => u.stats.atk);
          if (t) { done = true; return { type: 'skill', skill, target: t.uid }; }
        } else if (boss) { done = true; return { type: 'skill', skill, target: boss.uid }; }
      }
      return smart(bt, cmds, d);
    };
  };

  const makeAlways = (lid) => (bt, cmds, d) => {
    const actor = bt.units.find((u) => u.uid === cmds.actor);
    const boss = bt.units.find((u) => u.alive && isBoss(u.id));
    if (actor?.id === 'hero' && boss) {
      for (const s of SKILLS_OF[lid]) {
        if (!cmds.skills.some((x) => x.id === s && x.usable)) continue;
        if (s === ID.last_dream) return { type: 'skill', skill: s };
        if (s === ID.certainty) { const t = top(bt.units.filter((u) => u.alive && u.side === 'party' && u.id !== 'hero'), (u) => u.stats.atk); if (t) return { type: 'skill', skill: s, target: t.uid }; continue; }
        return { type: 'skill', skill: s, target: boss.uid };
      }
    }
    return smart(bt, cmds, d);
  };

  const useCell = (enc, st, lid, runs, d, mech, { mode = 'use', skill = null } = {}) => {
    const key = memoKey(`${mode}:${lid}:${skill}`, enc, st, runs, d);
    let hit = memo.get(key);
    if (!hit) {
      const local = newMech(); const obs = { silencedSeen: 0, silencedSp: 0 };
      const by = tally(enc, st, runs, () => observed(mode === 'forced' ? makeForced(skill) : makeUse(lid), obs), d, (r) => {
        const hero = r.battle.units.find((u) => u.id === 'hero')?.uid;
        const boss = r.battle.units.find((u) => isBoss(u.id))?.uid;
        addMech(local, attributeHero(r.log, { hero, boss }));
      });
      local[ID.seal_name].silencedSeen += obs.silencedSeen; local[ID.seal_name].silencedSp += obs.silencedSp;
      hit = { by, local };
      memo.set(key, hit);
    }
    if (mech) addMech(mech, hit.local);
    return { ...hit.by };
  };

  const plan = (extra) => ['smart', ...extra, ...(LOG ? ['basic', 'mash'] : [])];
  res = { trial: {}, trialRank2: {}, trialUse: {}, final: {}, weak: {}, edge85: {}, edge95: {}, rank2: {}, use: {}, useWeak: {}, forced: {}, always: {}, tampered: {} };
  const finals = Object.assign({}, ...NORMAL.map((e) => states[e] ?? {}));
  for (const r of ROUTES_P4) {
    const st = states[TRIAL]?.[r.id]; const sf = finals[r.id]; const sw = states[WEAK]?.[r.id];
    if (st) {
      res.trial[r.id] = Object.fromEntries(PAIRS.map((p) => [p.join('+'), m(TRIAL, swap(st, p), RUNS_TRIAL, plan([]))]));
      res.trialRank2[r.id] = Object.fromEntries(PAIRS.map((p) => [p.join('+'), m(TRIAL, demoteToRank2(swap(st, p)), RUNS_TRIAL, ['smart'])]));
    }
    if (!sf || !sw) continue;
    const lid = sf.lineage.id;
    res.final[r.id] = {}; res.weak[r.id] = {}; res.edge85[r.id] = {}; res.edge95[r.id] = {}; res.rank2[r.id] = {};
    res.use[r.id] = { lid, cells: {}, mech: newMech() }; res.useWeak[r.id] = { lid, cells: {}, mech: newMech() };
    if (LOG) res.always[r.id] = {};
    for (const p of PAIRS) {
      const key = p.join('+'); const enc = p4c7FinalOf(key, false);
      const s1 = swap(sf, p); const s2 = swap(sw, p);
      res.final[r.id][key] = { enc, by: m(enc, s1, RUNS_FINAL, plan(['noItemNoOmen'])) };
      res.weak[r.id][key] = { enc: p4c7FinalOf(key, true), by: m(WEAK, s2, RUNS_FINAL, plan(['noItemNoOmen'])) };
      const s85 = { ...s1, collapse: 85 }; const s95 = { ...s2, collapse: 95 };
      res.edge85[r.id][key] = { enc, by: m(enc, s85, RUNS_EDGE, ['smart']) };
      res.edge95[r.id][key] = { enc: WEAK, by: m(WEAK, s95, RUNS_EDGE, ['smart', 'noItemNoOmen']) };
      res.rank2[r.id][key] = { enc, by: m(enc, demoteToRank2(s1), RUNS_EDGE, ['smart', 'noItemNoOmen']) };
      for (const [grid, e, st, fell] of [[res.use, enc, s1, FINAL_FELL], [res.useWeak, WEAK, s2, WEAK_FELL]]) {
        const by = useCell(e, st, lid, RUNS_USE, data, grid[r.id].mech);

        grid[r.id].cells[key] = by.fell >= fell - TIGHT_MARGIN ? { enc: e, by: useCell(e, st, lid, RUNS_TIGHT, data, null), first: by } : { enc: e, by };
      }
      if (LOG) res.always[r.id][key] = { enc, by: tally(enc, s1, RUNS_USE, () => makeAlways(lid), data, null, `always:${lid}`), weak: tally(WEAK, s2, RUNS_USE, () => makeAlways(lid), data, null, `always:${lid}`) };
    }

    if (st) res.trialUse[r.id] = Object.fromEntries(PAIRS.map((p) => [p.join('+'), useCell(TRIAL, swap(st, p), lid, RUNS_TRIAL, data, null)]));
  }

  for (const r of ROUTES_P4) {
    const u = res.use[r.id]; const sf = finals[r.id];
    if (!u || !sf) continue;
    for (const s of SKILLS_OF[u.lid]) {
      if (u.mech[s].cast > 0) continue;
      const mech = newMech();
      res.forced[`${r.id}:${s}`] = { route: r.id, lid: u.lid, skill: s, mech, cells: Object.fromEntries(PAIRS.map((p) => { const key = p.join('+'); const enc = p4c7FinalOf(key, false); return [key, { enc, by: useCell(enc, swap(sf, p), u.lid, RUNS_USE, data, mech, { mode: 'forced', skill: s }) }]; })) };
    }
  }

  res.probe = {};
  for (const lid of Object.keys(SKILLS_OF)) {
    const r = ROUTES_P4.find((x) => finals[x.id]?.lineage.id === lid);
    if (!r) continue;
    const mech = newMech();
    for (const s of SKILLS_OF[lid]) for (const p of PAIRS) useCell(p4c7FinalOf(p.join('+'), false), swap(finals[r.id], p), lid, RUNS_TAMPER, data, mech, { mode: 'forced', skill: s });
    res.probe[r.id] = { lid, mech };
  }

  const tampered = structuredClone(data);
  const set = (id, effects) => { tampered.skills.find((x) => x.id === id).effects = effects; };
  set(ID.seal_name, [{ type: 'debuff', stat: 'spd', pct: 10, turns: 1 }]);
  set(ID.mirror_back, [{ type: 'damage', power: 220 }]);
  set(ID.no_wake, [{ type: 'debuff', stat: 'spd', pct: 10, turns: 1 }]);
  set(ID.last_dream, [{ type: 'status', status: 'sleep', chance: 60, turns: 2, cancel_intent: true }, { type: 'heal', pct: 25, on: 'self' }]);
  set(ID.settle_ledger, [{ type: 'damage', fixed: 40 }]);
  set(ID.certainty, [{ type: 'buff', stat: 'def', pct: 80, turns: 2 }]);
  dataTag.set(tampered, 'tampered');
  for (const r of ROUTES_P4) {
    const sf = finals[r.id];
    if (!sf) continue;
    const mech = newMech();
    for (const p of PAIRS) {
      const key = p.join('+');
      useCell(p4c7FinalOf(key, false), swap(sf, p), sf.lineage.id, RUNS_TAMPER, tampered, mech);
      for (const s of SKILLS_OF[sf.lineage.id]) useCell(p4c7FinalOf(key, false), swap(sf, p), sf.lineage.id, RUNS_TAMPER, tampered, mech, { mode: 'forced', skill: s });
    }
    res.tampered[r.id] = { lid: sf.lineage.id, mech };
  }
});


test('第七章：12 條都打到試新能力那場與最終戰（拒絕字條打拒絕字條那一場、接過打 enc_p4c7_final_waned），主角階 1、隊伍三人、隊友是晉升後的階位；最終戰前休息過', () => {
  assert.equal(ROUTES_P4.length, 12);
  const finals = Object.assign({}, ...NORMAL.map((e) => states[e] ?? {}));
  for (const r of ROUTES_P4) {
    assert.ok(states[TRIAL]?.[r.id], `#${r.n} ${r.id} 沒有打到 ${TRIAL}`);
    assert.ok(finals[r.id], `#${r.n} ${r.id} 沒有打到拒絕字條那一場`);
    assert.ok(states[WEAK]?.[r.id], `#${r.n} ${r.id} 沒有打到 ${WEAK}`);
  }
  for (const enc of [TRIAL, ...NORMAL, WEAK]) {
    for (const [route, st] of Object.entries(states[enc] ?? {})) {
      assert.equal(st.party.length, 3, route);
      assert.equal(st.lineage.rank, 1, `${route}：${enc} 時主角要是階 1`);
      for (const [id, rank] of Object.entries(PROMOTED)) assert.equal(st.allies?.[id]?.rank, rank, `${route}：${id} 要是晉升後的階 ${rank}`);
      assert.ok(PAIRS.some((p) => p.join('+') === allyKey(st)), `${route}：${enc} 的隊伍 ${allyKey(st)} 不是第七章三種組合的組合`);
      if (enc !== TRIAL) {
        assert.equal(p4c7FinalOf(allyKey(st), enc === WEAK), enc, `${route}：${enc} 和隊伍（${allyKey(st)}）不一致`);
        assert.ok(st.party.every((x) => x.hp === null), `${route}：最終戰前要休息過（全員回滿）`);
      }
    }
  }
  assert.deepEqual([...new Set(ROUTES_P4.map((r) => finals[r.id].lineage.id))].sort(), ['abacus', 'dream', 'trace']);
});

test(`第七章 ${TRIAL}：12 條 × 3 種組合，smart 勝率 ≥ ${TRIAL_WIN * 100}%、有人倒下 ≤ ${TRIAL_FELL * 100}%；階 2 退路 smart ≥ ${RANK2_TRIAL * 100}%；合理用法只記錄`, (t) => {
  let worst = null; let worst2 = null;
  for (const r of ROUTES_P4) {
    const row = res.trial[r.id];
    assert.equal(Object.keys(row).length, 3);
    for (const [pair, by] of Object.entries(row)) {
      const label = `${r.id}＋${pair}`;
      diag(`${label}：${line(by)}；階 2 ${line(res.trialRank2[r.id][pair])}；合理用法 ${pct(res.trialUse[r.id][pair].win)}／${pct(res.trialUse[r.id][pair].fell)}`);
      if (!worst || by.smart.fell > worst.fell || (by.smart.fell === worst.fell && by.smart.win < worst.win)) worst = { label, ...by.smart };
      assert.ok(by.smart.win >= TRIAL_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
      assert.ok(by.smart.fell <= TRIAL_FELL, `${label} 有人倒下 ${pct(by.smart.fell)}`);
      const r2 = res.trialRank2[r.id][pair].smart;
      if (!worst2 || r2.win < worst2.win || (r2.win === worst2.win && r2.fell > worst2.fell)) worst2 = { label, ...r2 };
      assert.ok(r2.win >= RANK2_TRIAL, `階 2 ${label} 勝率 ${pct(r2.win)}`);
    }
  }
  diag(`最差：${worst.label} ${pct(worst.win)}／${pct(worst.fell)}；階 2 退路最差：${worst2.label} ${pct(worst2.win)}／${pct(worst2.fell)}`);
});

test(`第七章最終戰（拒絕字條那一場）：12 條 × 3 種組合，smart 勝率 ≥ ${FINAL_WIN * 100}%、有人倒下 ≤ ${FINAL_FELL * 100}%、noItemNoOmen ≥ ${FINAL_NOOMEN * 100}%；Boss 被定住、睡著只記錄`, (t) => {
  const worst = {};
  for (const r of ROUTES_P4) {
    for (const [pair, { enc, by }] of Object.entries(res.final[r.id])) {
      const label = `${r.id}＋${pair}`;
      diag(`${label}（${enc}）：${line(by)}`);
      const w = (worst[enc] ??= { win: [2, ''], fell: [-1, ''], no: [2, ''], nf: [-1, ''], bound: [0, ''], slept: [0, ''], act: 0 });
      if (by.smart.win < w.win[0]) w.win = [by.smart.win, label];
      if (by.smart.fell > w.fell[0]) w.fell = [by.smart.fell, label];
      if (by.noItemNoOmen.win < w.no[0]) w.no = [by.noItemNoOmen.win, label];
      if (by.noItemNoOmen.fell > w.nf[0]) w.nf = [by.noItemNoOmen.fell, label];
      for (const p of ['smart', 'noItemNoOmen']) { if (by[p].bound > w.bound[0]) w.bound = [by[p].bound, `${label} ${p}`]; if (by[p].slept > w.slept[0]) w.slept = [by[p].slept, `${label} ${p}`]; w.act = Math.max(w.act, by[p].maxAct); }
      assert.equal(enc, p4c7FinalOf(pair, false));
      for (const [p, v] of Object.entries(by)) assert.equal(v.openLost, 0, `${label} ${p}：開戰的第一筆事件就是 lost_control`);
      assert.ok(by.smart.win >= FINAL_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
      assert.ok(by.smart.fell <= FINAL_FELL, `${label} 有人倒下 ${pct(by.smart.fell)}`);
      assert.ok(by.noItemNoOmen.win >= FINAL_NOOMEN, `${label} noItemNoOmen 勝率 ${pct(by.noItemNoOmen.win)}`);
    }
  }
  for (const [enc, w] of Object.entries(worst)) diag(`${enc} 最差：smart 勝率 ${pct(w.win[0])}（${w.win[1]}）、有人倒下 ${pct(w.fell[0])}（${w.fell[1]}）；noItemNoOmen ${pct(w.no[0])}（${w.no[1]}）、有人倒下 ${pct(w.nf[0])}（${w.nf[1]}）；只記錄：被定住最多 ${pct(w.bound[0])}（${w.bound[1]}）、睡著最多 ${pct(w.slept[0])}（${w.slept[1]}）、Boss 行動最多 ${w.act} 次`);
});

test(`第七章最終戰（接過字條）：12 條 × 3 種組合打 ${WEAK}，smart 勝率 ≥ ${WEAK_WIN * 100}%、有人倒下 ≤ ${WEAK_FELL * 100}%；noItemNoOmen 只記錄`, (t) => {
  let w = null;
  for (const r of ROUTES_P4) {
    for (const [pair, { by }] of Object.entries(res.weak[r.id])) {
      const label = `${r.id}＋${pair}`;
      diag(`${label}：${line(by)}`);
      if (!w || by.smart.fell > w.fell || (by.smart.fell === w.fell && by.smart.win < w.win)) w = { label, ...by.smart };
      for (const [p, v] of Object.entries(by)) assert.equal(v.openLost, 0, `${label} ${p}：開戰的第一筆事件就是 lost_control`);
      assert.ok(by.smart.win >= WEAK_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
      assert.ok(by.smart.fell <= WEAK_FELL, `${label} 有人倒下 ${pct(by.smart.fell)}`);
    }
  }
  diag(`最差：${w.label} ${pct(w.win)}／${pct(w.fell)}（Boss 行動最多 ${w.maxAct} 次）`);
});

test(`第七章最終戰的極端情況：崩解 85 打拒絕字條那一場、崩解 95 打 ${WEAK}（smart 與 noItemNoOmen）、階 2 打拒絕字條那一場，每一場開戰的第一筆事件不是 lost_control、smart ≥ ${EDGE_WIN * 100}%（階 2 另加 noItemNoOmen ≥ ${RANK2_NOOMEN * 100}%）；崩解 95 一場都不 lost_control；崩解峰值與 Boss 行動 ≥ 19 次的場數記錄`, (t) => {
  const sum = {};
  for (const [name, grid] of [['崩解 85', res.edge85], ['崩解 95', res.edge95], ['階 2', res.rank2]]) {
    const s = (sum[name] ??= {});
    for (const r of ROUTES_P4) {
      for (const [pair, { enc, by }] of Object.entries(grid[r.id])) {
        const label = `${name} ${r.id}＋${pair}（${enc}）`;
        diag(`${label}：${line(by)}；${Object.entries(by).map(([p, v]) => `${p} 崩解峰值 ${v.col}、lost_control ${v.lost} 場、Boss 行動 ≥ 19 次 ${v.long19} 場`).join('；')}`);
        for (const [p, v] of Object.entries(by)) {
          const x = (s[p] ??= { win: [2, ''], col: 0, lost: 0, act: 0, long19: 0 });
          if (v.win < x.win[0]) x.win = [v.win, label];
          x.col = Math.max(x.col, v.col); x.lost += v.lost; x.act = Math.max(x.act, v.maxAct); x.long19 += v.long19;
          assert.equal(v.openLost, 0, `${label} ${p}：開戰的第一筆事件就是 lost_control`);
          if (name === '崩解 95') assert.equal(v.lost, 0, `${label} ${p}：崩解 95 打這一場 lost_control ${v.lost} 場`);
        }
        assert.ok(by.smart.win >= EDGE_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
        if (name === '階 2') assert.ok(by.noItemNoOmen.win >= RANK2_NOOMEN, `${label} noItemNoOmen 勝率 ${pct(by.noItemNoOmen.win)}`);
      }
    }
    for (const [p, x] of Object.entries(s)) diag(`${name} ${p}：勝率最低 ${pct(x.win[0])}（${x.win[1]}）、崩解峰值 ${x.col}、lost_control 合計 ${x.lost} 場、Boss 行動最多 ${x.act} 次、≥ 19 次的場數合計 ${x.long19}`);
  }
});

function useCheck(t, use, label0, minWin, maxFell) {
  const by = { trace: [], dream: [], abacus: [] };
  for (const r of ROUTES_P4) {
    const u = use[r.id];
    assert.ok(u, `${r.id} 沒有打到最終戰`);
    by[u.lid].push([r.id, u]);
    for (const [pair, { enc, by: v, first }] of Object.entries(u.cells)) {
      const label = `${label0} ${r.id}（${u.lid}）＋${pair}（${enc}）`;
      diag(`${label}：合理用法 ${pct(v.win)}／${pct(v.fell)}（定住 ${pct(v.bound)}、睡著 ${pct(v.slept)}）${first ? `（離上限太近：${RUNS_USE} 場 ${pct(first.win)}／${pct(first.fell)}，重量 ${RUNS_TIGHT} 場）` : ''}${LOG && res.always[r.id] ? `；一直放 ${pct(res.always[r.id][pair][label0 === '拒絕字條那一場' ? 'by' : 'weak'].win)}／${pct(res.always[r.id][pair][label0 === '拒絕字條那一場' ? 'by' : 'weak'].fell)}` : ''}`);
      assert.ok(v.win >= minWin, `${label} 勝率 ${pct(v.win)}`);
      assert.ok(v.fell <= maxFell, `${label} 有人倒下 ${pct(v.fell)}`);
    }
  }
  for (const [lid, rows] of Object.entries(by)) {
    assert.ok(rows.length > 0, `${lid} 沒有路線`);
    const cells = rows.flatMap(([route, u]) => Object.entries(u.cells).map(([pair, c]) => ({ route, pair, ...c.by })));
    const w = cells.reduce((a, c) => (c.win < a.win ? c : a)); const f = cells.reduce((a, c) => (c.fell > a.fell ? c : a));
    const casts = Object.fromEntries(SKILLS_OF[lid].map((s) => [s, rows.reduce((n, [, u]) => n + u.mech[s].cast, 0) / cells.length / RUNS_USE]));
    diag(`${label0} ${lid}：勝率最低 ${pct(w.win)}（${w.route}＋${w.pair}）、有人倒下最多 ${pct(f.fell)}（${f.route}＋${f.pair}）；每場平均放 ${Object.entries(casts).map(([s, n]) => `${s} ${n.toFixed(2)}`).join('、')}`);
  }
}

test(`第七章最終戰的階 1 合理用法（拒絕字條那一場）：三條譜系 × 3 種組合，勝率 ≥ ${FINAL_WIN * 100}%、有人倒下 ≤ ${FINAL_FELL * 100}%`, (t) => {
  useCheck(t, res.use, '拒絕字條那一場', FINAL_WIN, FINAL_FELL);
});

test(`第七章最終戰的階 1 合理用法（接過字條）：三條譜系 × 3 種組合打 ${WEAK}，勝率 ≥ ${WEAK_WIN * 100}%、有人倒下 ≤ ${WEAK_FELL * 100}%`, (t) => {
  useCheck(t, res.useWeak, '接過字條', WEAK_WIN, WEAK_FELL);
});

test(`第七章最終戰：合理用法一次都沒放的招式，強制放一次的變體也過拒絕字條那一場門檻（勝率 ≥ ${FINAL_WIN * 100}%、有人倒下 ≤ ${FINAL_FELL * 100}%）`, (t) => {
  for (const [k, f] of Object.entries(res.forced)) {
    diag(`強制放一次 ${k}：${JSON.stringify(f.mech[f.skill])}`);
    assert.ok(f.mech[f.skill].cast > 0, `${k}：強制放一次要真的放出來`);
    for (const [pair, { enc, by: v }] of Object.entries(f.cells)) {
      const label = `強制放一次 ${k}＋${pair}（${enc}）`;
      diag(`${label}：${pct(v.win)}／${pct(v.fell)}`);
      assert.ok(v.win >= FINAL_WIN, `${label} 勝率 ${pct(v.win)}`);
      assert.ok(v.fell <= FINAL_FELL, `${label} 有人倒下 ${pct(v.fell)}`);
    }
  }
  for (const [route, u] of Object.entries(res.use)) for (const s of SKILLS_OF[u.lid]) assert.equal(!!res.forced[`${route}:${s}`], u.mech[s].cast === 0, `${route}：只有一次都沒放的 ${s} 跑強制放一次`);

  assert.deepEqual(Object.values(res.probe).map((x) => x.lid).sort(), ['abacus', 'dream', 'trace']);
  for (const [route, x] of Object.entries(res.probe)) {
    diag(`強制放一次的路徑 ${route}（${x.lid}）：${SKILLS_OF[x.lid].map((s) => `${s} ${JSON.stringify(x.mech[s])}`).join('；')}`);
    assert.deepEqual(mechProblems(route, x.lid, x.mech), []);
  }
});

function mechProblems(route, lid, mech) {
  const out = [];
  for (const s of SKILLS_OF[lid]) {
    const x = mech[s];
    if (x.cast === 0) { out.push(`${route}：${s} 一次都沒放（強制放一次也沒有）`); continue; }
    if (s === ID.seal_name) {
      if (!(x.changed > 0)) out.push(`${route}：${s} 的那一次行動沒有 intent_changed`);
      if (!(x.silencedSeen > 0) || x.silencedSp !== 0) out.push(`${route}：Boss 禁聲中的下一步要不耗靈力（看到 ${x.silencedSeen} 次、耗靈力 ${x.silencedSp} 次）`);
      if (JSON.stringify(Object.keys(x.turnsBoss)) !== '["1"]') out.push(`${route}：${s} 給 Boss 的禁聲回合 ${JSON.stringify(x.turnsBoss)}（要被上限壓成 1）`);
    }
    if (s === ID.mirror_back && !(x.atkDown > 0)) out.push(`${route}：${s} 沒有讓 Boss 攻擊下降`);
    if (s === ID.no_wake) {
      if (!(x.statusBoss > 0) || x.cancelled !== x.statusBoss) out.push(`${route}：${s} 讓 Boss 睡著 ${x.statusBoss} 次、取消下一步 ${x.cancelled} 次（要相同且 > 0）`);
      if (JSON.stringify(Object.keys(x.turnsBoss)) !== '["1"]') out.push(`${route}：${s} 給 Boss 的睡眠回合 ${JSON.stringify(x.turnsBoss)}（要被上限壓成 1）`);
    }
    if (s === ID.last_dream) {
      if (!(x.statusBoss + Object.values(x.turnsAdd).reduce((a, b) => a + b, 0) > 0)) out.push(`${route}：${s} 一次都沒讓敵人睡著`);
      if (x.cancelled !== 0) out.push(`${route}：${s} 沒有 cancel_intent，卻取消了 ${x.cancelled} 次下一步`);
      if (Object.keys(x.turnsBoss).some((n) => n !== '1')) out.push(`${route}：${s} 給 Boss 的睡眠回合 ${JSON.stringify(x.turnsBoss)}（要被上限壓成 1）`);
    }
    if (s === ID.settle_ledger && !(x.settled > 0)) out.push(`${route}：${s} 沒有結算過待結算（delayed_settled ${x.settled}、delayed_none ${x.none}）`);
    if (s === ID.certainty && !(x.buffed > 0)) out.push(`${route}：${s} 沒有給隊友攻擊上升 80%`);
  }
  return out;
}

test('第七章最終戰的階 1 機制（逐條路線，計數歸到主角那一招）：seal_name 改寫下一步、禁聲中只剩不耗靈力的招式；mirror_back 讓 Boss 攻擊下降；no_wake 讓 Boss 睡、下一步被取消；last_dream 不取消下一步；settle_ledger 結算；certainty 給隊友增益；Boss 中禁聲、中睡眠都只有 1 回合', (t) => {
  for (const r of ROUTES_P4) {
    const u = res.use[r.id];
    const mech = newMech(); addMech(mech, u.mech); addMech(mech, res.useWeak[r.id].mech);
    for (const s of SKILLS_OF[u.lid]) if (res.forced[`${r.id}:${s}`]) addMech(mech, res.forced[`${r.id}:${s}`].mech);
    diag(`${r.id}（${u.lid}）：${SKILLS_OF[u.lid].map((s) => `${s} ${JSON.stringify(mech[s])}`).join('；')}`);
    assert.deepEqual(mechProblems(r.id, u.lid, mech), []);
  }
});

test('第七章最終戰的階 1 破壞實驗：關鍵積木拿掉時歸到主角的計數變 0，last_dream 加上 cancel_intent 時機制斷言抓得到', (t) => {
  const lids = new Set();
  for (const [route, r] of Object.entries(res.tampered)) {
    lids.add(r.lid);
    diag(`破壞實驗 ${route}（${r.lid}）：${SKILLS_OF[r.lid].map((s) => `${s} ${JSON.stringify(r.mech[s])}`).join('；')}`);
    const m = r.mech;
    for (const s of SKILLS_OF[r.lid]) assert.ok(m[s].cast > 0, `${route}：破壞實驗也要放過 ${s}`);
    if (r.lid === 'trace') assert.deepEqual([m[ID.seal_name].changed, m[ID.seal_name].statusBoss, m[ID.mirror_back].atkDown], [0, 0, 0], route);
    if (r.lid === 'dream') { assert.deepEqual([m[ID.no_wake].statusBoss, m[ID.no_wake].cancelled], [0, 0], route); assert.ok(m[ID.last_dream].cancelled > 0, `${route}：加上 cancel_intent 的 last_dream 要取消下一步`); }
    if (r.lid === 'abacus') assert.deepEqual([m[ID.settle_ledger].settled, m[ID.certainty].buffed], [0, 0], route);
    assert.ok(mechProblems(route, r.lid, m).length > 0, `${route}：機制斷言要抓得到改壞的資料`);
  }
  assert.deepEqual([...lids].sort(), ['abacus', 'dream', 'trace']);
});

test('attributeHero：計數只歸到主角那一招（成對的單元測試）', () => {
  const H = 'p0'; const B = 'e0'; const A = 'p2'; const L = 'e1';
  const act = (uid, skill) => ({ type: 'action', uid, skill });
  const st = (source, target, status, turns, cancelled = false) => ({ type: 'status', source, target, status, turns, ...(cancelled ? { intent_cancelled: true } : {}) });
  const run = (log) => attributeHero(log, { hero: H, boss: B });
  const r1 = run([act(H, ID.no_wake), st(H, B, 'sleep', 1, true), { type: 'turn_start', uid: B }, { type: 'intent_changed', uid: B }]);
  assert.deepEqual([r1[ID.no_wake].cast, r1[ID.no_wake].statusBoss, r1[ID.no_wake].cancelled, r1[ID.no_wake].turnsBoss, r1[ID.no_wake].changed], [1, 1, 1, { 1: 1 }, 0]);
  const r2 = run([act(H, ID.last_dream), st(H, B, 'sleep', 1), st(H, L, 'sleep', 2)]);
  assert.deepEqual([r2[ID.last_dream].statusBoss, r2[ID.last_dream].cancelled, r2[ID.last_dream].turnsAdd], [1, 0, { 2: 1 }]);
  const r3 = run([act(A, 'hypnosis'), st(A, B, 'sleep', 1, true), act(H, 'attack'), st(H, B, 'sleep', 1)]);
  assert.deepEqual([r3[ID.no_wake].statusBoss, r3[ID.last_dream].statusBoss], [0, 0]);
  const r4 = run([act(H, ID.seal_name), st(H, B, 'silence', 1), { type: 'intent_changed', uid: B }]);
  assert.deepEqual([r4[ID.seal_name].changed, r4[ID.seal_name].turnsBoss], [1, { 1: 1 }]);
  const r5 = run([act(H, ID.mirror_back), { type: 'debuff', source: H, target: B, stat: 'atk', pct: 30 }, act(A, ID.mirror_back), { type: 'debuff', source: A, target: B, stat: 'atk', pct: 30 }]);
  assert.equal(r5[ID.mirror_back].atkDown, 1);
  const r6 = run([act(H, ID.settle_ledger), { type: 'delayed_settled', uid: B, source: H, amount: 30, hp: 100 }, act(H, ID.settle_ledger), { type: 'delayed_none', source: H, target: B }]);
  assert.deepEqual([r6[ID.settle_ledger].cast, r6[ID.settle_ledger].settled, r6[ID.settle_ledger].none], [2, 1, 1]);
  const buff = (target) => ({ type: 'buff', source: H, target, stat: 'atk', pct: 80, turns: 2 });
  assert.deepEqual([run([act(H, ID.certainty), buff(A)])[ID.certainty].buffed, run([act(H, ID.certainty), buff(H)])[ID.certainty].buffed], [1, 0]);
});

test('第七章的敵人與遭遇（結構斷言：改數值要重量平衡並更新敵人資料的備註與測試檔頭）', () => {
  const sk = (id) => data.skills.find((x) => x.id === id);
  const en = (id) => data.enemies.find((x) => x.id === id);
  const enc = (id) => data.encounters.find((x) => x.id === id);
  for (const [id, stats] of Object.entries(STATS_C7)) assert.deepEqual(en(id)?.stats, stats, `${id} 的數值改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭`);
  for (const [id, v] of Object.entries(SKILLS_C7)) assert.deepEqual({ cost: sk(id)?.cost, target: sk(id)?.target, effects: sk(id)?.effects }, v, `${id} 的效果改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭`);
  for (const [id, v] of Object.entries(AI_C7)) assert.deepEqual({ ai: en(id)?.ai, phases: en(id)?.phases ?? null }, v, `${id} 的 AI 或階段改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭`);
  for (const id of ['chorus_misplaced', 'chorus_misplaced_h', 'chorus_waned']) {
    assert.deepEqual(en(id).status_turns_max, CAP, `${id} 的 status_turns_max`);
    assert.equal(en(id).sprite, 'chorus_misplaced');
    assert.equal(en(id).name, en('chorus_misplaced').name);
    assert.deepEqual(en(id).drops, []);
  }
  for (const id of ['lured_one', 'remnant_chanter', 'stranded_eel']) assert.equal(en(id).status_turns_max, undefined, `${id} 不加 status_turns_max`);
  assert.ok(!(en('chorus_waned').skills ?? []).some((s) => (sk(s)?.effects ?? []).some((e) => e.type === 'summon')), 'chorus_waned 沒有召喚');
  const base = en('chorus_misplaced').stats; const h = en('chorus_misplaced_h').stats; const w = en('chorus_waned').stats;
  assert.ok(h.hp < base.hp && h.atk < base.atk && h.def < base.def, '_h 的生命、攻擊、防禦比較低');
  assert.ok(w.hp < h.hp && w.atk < h.atk && w.def < h.def, 'chorus_waned 的數值最低');
  assert.deepEqual(enc(TRIAL).enemies, ['remnant_chanter', 'remnant_chanter', 'stranded_eel']);
  assert.equal(enc(TRIAL).can_flee, false);
  assert.deepEqual(enc(TRIAL).on_win, { effects: [{ set_flag: 'p4c7_trial_done' }], dialogue: 'dlg_p4c7_after_trial' });
  for (const [id, boss] of [['enc_p4c7_final', 'chorus_misplaced'], ['enc_p4c7_final_h', 'chorus_misplaced_h'], [WEAK, 'chorus_waned']]) {
    assert.deepEqual(enc(id).enemies, [boss]);
    assert.equal(enc(id).can_flee, false);
    assert.equal(enc(id).bg, 'seabed_deep');
    assert.deepEqual(enc(id).on_win, { dialogue: 'dlg_p4c7_final_after' });
  }
  assert.equal(enc(TRIAL).bg, 'seabed_deep');
});
