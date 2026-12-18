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
let out; let data; let E;

before(async () => {
  out = join(here, 'web', 'data');
  const { loadBundle } = await imp('tools/lib/bundle.mjs');
  const r = loadBundle(out);
  assert.deepEqual(r.errors, []);
  data = r.bundle;
  E = {
    ...(await imp('web/src/core/battle/engine.js')), ...(await imp('web/src/core/battle/ai.js')), ...(await imp('web/src/core/battle/effects.js')),
    ...(await imp('web/src/core/rng.js')), ...(await imp('web/src/core/chapter.js')), ...(await imp('web/src/core/promotion.js')), ...(await imp('tests/lib/policies.js')),
  };
});

const ENC = { chorus_misplaced: 'enc_p4c7_final', chorus_misplaced_h: 'enc_p4c7_final_h', chorus_waned: 'enc_p4c7_final_waned' };
const FULL = ['chorus_misplaced', 'chorus_misplaced_h'];
const BOSSES = [...FULL, 'chorus_waned'];
const BEATS = ['give_up_p4', 'unlit_lamp', 'come_back_p4', 'gap_beat'];
const BEATS_W = ['give_up_p4', 'attack', 'come_back_p4', 'gap_beat'];
const beatsOf = (id) => (id === 'chorus_waned' ? BEATS_W : BEATS);
const CALL = 'tide_sound'; const PULL = 'pull_to_end'; const ADD = 'lured_one';
const CHORUS_SKILLS = [...BEATS, CALL, PULL];
const CAP = { silence: 1, sleep: 1, nightmare: 1, bind: 0 };
const N = 40;
const PARTY = { chorus_misplaced: ['ada', 'nara'], chorus_misplaced_h: ['ada', 'herb'], chorus_waned: ['herb', 'nara'] };
const PAIRS = [['ada', 'herb'], ['ada', 'nara'], ['herb', 'nara']];
const PROMOTED = { ada: { rank: 5 }, marlo: { rank: 4 }, herb: { rank: 6 }, nara: { rank: 5 } };

const winIf = (n) => ({ all: [{ turn_gte: n }, { not: { turn_gte: n + 1 } }] });
const callIf = (n) => ({ all: [{ turn_gte: n }, { not: { turn_gte: n + 1 } }, { allies_lte: 1 }] });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const range = (a, b, step = 1) => { const xs = []; for (let i = a; i <= b; i += step) xs.push(i); return xs; };
const costSp = (d, id) => d.skills.find((s) => s.id === id)?.cost?.sp ?? 0;
const effectsOf = (d, id) => d.skills.find((s) => s.id === id)?.effects ?? [];
const enemy = (d, id) => d.enemies.find((e) => e.id === id);

function staticProblems(d) {
  const out = [];
  for (const id of BOSSES) {
    const e = enemy(d, id);
    if (!e) { out.push(`${id} missing`); continue; }
    const beats = beatsOf(id);
    const ai = e.ai ?? [];
    const free = ai.filter((r) => r.if === undefined);
    if (free.length !== 1 || free[0].skill !== 'attack' || !(free[0].weight > 0 && free[0].weight <= 0.01)) out.push(`${id} free rule ${JSON.stringify(free)}`);
    const cond = ai.filter((r) => r.if !== undefined);
    if (cond.length !== N) out.push(`${id} window rules ${cond.length}`);
    for (const n of range(1, N)) {
      const hit = cond.filter((r) => same(r.if, winIf(n)));
      if (hit.length !== 1 || hit[0].weight !== 100 || hit[0].skill !== beats[(n - 1) % 4]) out.push(`${id} n=${n} ${JSON.stringify(hit)}`);
    }
    if (!same(e.status_turns_max, CAP)) out.push(`${id} status_turns_max ${JSON.stringify(e.status_turns_max)}`);
    if (!((e.stats?.sp ?? 0) >= 999)) out.push(`${id} sp ${e.stats?.sp}`);
    const own = [...new Set([...(e.skills ?? []), ...ai.map((r) => r.skill), ...(e.phases ?? []).flatMap((p) => (p.add_ai ?? []).map((r) => r.skill))])];
    for (const s of own) if (s !== 'attack' && costSp(d, s) !== 1) out.push(`${id} ${s} cost ${costSp(d, s)}`);
    const phases = e.phases ?? [];
    const p25 = phases.filter((p) => p.hp_lte_pct === 25);
    if (p25.length !== 1 || p25[0].on_kill !== true || (p25[0].add_ai ?? []).length) out.push(`${id} p25 ${JSON.stringify(p25)}`);
    if (id === 'chorus_waned') {
      if (phases.some((p) => (p.add_ai ?? []).length)) out.push(`${id} add_ai`);
      if (phases.some((p) => typeof p.dialogue !== 'string')) out.push(`${id} phase without dialogue`);
      if (own.some((s) => effectsOf(d, s).some((x) => x.type === 'summon'))) out.push(`${id} summon`);
      continue;
    }
    const p75 = phases.filter((p) => p.hp_lte_pct === 75); const p50 = phases.filter((p) => p.hp_lte_pct === 50);
    if (p75.length !== 1 || p50.length !== 1 || phases.length !== 3) { out.push(`${id} phases ${phases.map((p) => p.hp_lte_pct)}`); continue; }
    const calls = p75[0].add_ai ?? []; const pulls = p50[0].add_ai ?? [];
    const callNs = calls.map((r) => range(1, N).find((n) => same(r.if, callIf(n))));
    if (calls.some((r, i) => r.skill !== CALL || r.weight !== 1000 || callNs[i] === undefined || callNs[i] % 4 !== 1) || !same([...callNs].sort((a, b) => a - b), range(1, N, 4))) out.push(`${id} p75 add_ai`);
    const pullNs = pulls.map((r) => range(1, N).find((n) => same(r.if, winIf(n))));
    if (pulls.some((r, i) => r.skill !== PULL || r.weight !== 1000 || pullNs[i] === undefined || pullNs[i] % 4 !== 2) || !same([...pullNs].sort((a, b) => a - b), range(2, N, 4))) out.push(`${id} p50 add_ai`);
    if (phases.some((p) => typeof p.dialogue !== 'string')) out.push(`${id} phase without dialogue`);
  }

  const sk = (id) => d.skills.find((s) => s.id === id);
  for (const s of CHORUS_SKILLS) if (costSp(d, s) !== 1) out.push(`${s} cost`);
  const conf = effectsOf(d, 'unlit_lamp').find((x) => x.type === 'status' && x.status === 'confuse');
  if (sk('unlit_lamp')?.target !== 'enemy' || !(conf?.turns >= 2)) out.push(`unlit_lamp confuse ${JSON.stringify(conf)}`);
  const call = effectsOf(d, CALL).filter((x) => x.type === 'summon');
  if (call.length !== 1 || call[0].enemy !== ADD || call[0].max !== 1) out.push(`${CALL} summon ${JSON.stringify(call)}`);
  const pull = effectsOf(d, PULL).filter((x) => x.type === 'delayed_damage');
  if (sk(PULL)?.target !== 'enemy' || pull.length !== 1 || pull[0].turns !== 2) out.push(`${PULL} ${JSON.stringify(pull)}`);
  if (sk('gap_beat')?.target !== 'self' || !effectsOf(d, 'gap_beat').some((x) => x.type === 'debuff' && x.stat === 'def')) out.push('gap_beat');
  if (sk('come_back_p4')?.target !== 'enemy_all' || !effectsOf(d, 'come_back_p4').some((x) => x.type === 'damage') || !effectsOf(d, 'come_back_p4').some((x) => x.type === 'collapse' && x.amount > 0)) out.push('come_back_p4');
  if (sk('give_up_p4')?.target !== 'enemy_all' || !effectsOf(d, 'give_up_p4').some((x) => x.type === 'debuff' && x.stat === 'will')) out.push('give_up_p4');

  const a = enemy(d, ADD);
  if (!a) out.push(`${ADD} missing`);
  else {
    if (Object.hasOwn(a, 'status_turns_max')) out.push(`${ADD} status_turns_max`);
    const own = [...new Set([...(a.skills ?? []), ...(a.ai ?? []).map((r) => r.skill)])];
    if (own.some((s) => effectsOf(d, s).some((x) => x.type === 'damage' || x.type === 'delayed_damage' || x.type === 'dot' || x.type === 'collapse' || x.type === 'summon'))) out.push(`${ADD} hurts`);
    if (!(a.ai ?? []).some((r) => r.if === undefined && r.skill === 'guard')) out.push(`${ADD} free guard`);
    if ((a.ai ?? []).some((r) => r.skill === 'attack')) out.push(`${ADD} attack`);
  }

  for (const [id, enc] of Object.entries(ENC)) {
    const x = d.encounters.find((y) => y.id === enc);
    if (!x || !same(x.enemies, [id]) || x.can_flee !== false) out.push(`${enc} ${JSON.stringify(x?.enemies)}`);
  }
  return out;
}

function baseState(d, pair) {
  const st = E.newGameAt('start_part4', { name: 'x', data: d });
  return { ...st, party: [{ id: 'hero', hp: null, sp: null }, ...pair.map((id) => ({ id, hp: null, sp: null }))], allies: structuredClone(PROMOTED) };
}

function rank1State(d, pair) {
  let st = baseState(d, pair);
  for (const rank of [2, 1]) {
    const lin = d.lineages.find((l) => l.id === st.lineage.id);
    const r = lin.ranks.find((x) => x.rank === rank);
    const items = { ...st.items };
    for (const m of r.potion.materials) items[m.item] = Math.max(items[m.item] ?? 0, m.count ?? 1);
    st = { ...E.applyPromote({ lineage: st.lineage.id, rank }, { ...st, items }, d), collapse: 0, pending: null };
  }
  return st;
}
const bossOf = (b, id) => b.units.find((u) => u.id === id);
const unitOf = (b, uid) => b.units.find((u) => u.uid === uid);
const edit = (b, uid, f) => { const c = structuredClone(b); f(unitOf(c, uid)); return c; };

const start = (d, id) => E.startBattle(ENC[id], baseState(d, PARTY[id]), d, 1);

function hpTo(d, b, id, pct) {
  const u = bossOf(b, id);
  const r = E.applyBattleEffect(b, { type: 'damage', fixed: u.hp - Math.floor((u.stats.hp * pct) / 100) }, 'p0', u.uid, d);
  return r.battle;
}
const atN = (b, id, n) => edit(b, bossOf(b, id).uid, (u) => { u.acted = n - 1; });
const pick = (d, b, id, seed) => E.decideIntent({ ...b, rng: E.createRng(seed) }, bossOf(b, id).uid, d).intent.skill;
const tally = (d, b, id, seeds) => { const c = {}; for (let s = 1; s <= seeds; s++) { const k = pick(d, b, id, s); c[k] = (c[k] ?? 0) + 1; } return c; };

function beatProblems(d, id, { seeds = 2000, late = 10000 } = {}) {
  const out = [];
  const b0 = start(d, id);
  const beats = beatsOf(id);
  for (const n of range(1, N)) {
    const c = tally(d, atN(b0, id, n), id, seeds);
    const want = beats[(n - 1) % 4];
    const off = Object.entries(c).filter(([k]) => k !== want);
    if (off.some(([k]) => k !== 'attack') || off.reduce((x, [, v]) => x + v, 0) > 2) out.push(`${id} n=${n} ${JSON.stringify(c)}`);
  }
  for (const n of range(N + 1, N + 5)) {
    const c = tally(d, atN(b0, id, n), id, late);
    if (c.attack !== late) out.push(`${id} n=${n} ${JSON.stringify(c)}`);
  }
  return out;
}
const LO = 0.895; const HI = 0.923;

function phaseProblems(d, id, { seeds = 10000 } = {}) {
  const out = [];
  const b0 = start(d, id);

  const b50 = hpTo(d, b0, id, 45);
  const c6 = tally(d, atN(b50, id, 6), id, seeds);
  const r6 = (c6[PULL] ?? 0) / seeds;
  if (!(r6 >= LO && r6 <= HI) || Object.keys(c6).some((k) => ![PULL, 'unlit_lamp', 'attack'].includes(k))) out.push(`${id} p50 n=6 ${JSON.stringify(c6)}`);

  const b75 = hpTo(d, b0, id, 70);
  if (bossOf(b75, id).extraAi.length === 0) out.push(`${id} p75 not entered`);
  const c5 = tally(d, atN(b75, id, 5), id, seeds);
  const r5 = (c5[CALL] ?? 0) / seeds;
  if (!(r5 >= LO && r5 <= HI) || Object.keys(c5).some((k) => ![CALL, 'give_up_p4', 'attack'].includes(k))) out.push(`${id} p75 n=5 ${JSON.stringify(c5)}`);
  const called = E.applyBattleEffect(atN(b75, id, 5), { type: 'summon', enemy: ADD, max: 1 }, bossOf(b75, id).uid, null, d).battle;
  if (called.units.filter((u) => u.alive && u.id === ADD).length !== 1) out.push(`${id} summon failed`);
  const cw = tally(d, called, id, seeds);
  if ((cw[CALL] ?? 0) !== 0 || (cw.give_up_p4 ?? 0) / seeds < 0.999) out.push(`${id} p75 with add ${JSON.stringify(cw)}`);

  for (const n of [4, 8]) {
    const c = tally(d, atN(b50, id, n), id, seeds);
    if (Object.keys(c).some((k) => !['gap_beat', 'attack'].includes(k)) || (c.attack ?? 0) > 10) out.push(`${id} p50 n=${n} ${JSON.stringify(c)}`);
  }
  return out;
}

function step(d, b, eng = E) {
  if (eng.isPlayerTurn(b)) {
    const a = unitOf(b, b.actor);
    return eng.act(b, a.skills.includes('guard') ? { type: 'skill', skill: 'guard' } : { type: 'skill', skill: 'attack', target: b.units.find((u) => u.alive && u.side === 'enemy' && u.id === ADD)?.uid ?? b.units.find((u) => u.alive && u.side === 'enemy').uid }, d);
  }
  return eng.advanceEnemy(b, d);
}

function runActions(d, b, uid, k, eng = E) {
  const actions = []; const log = [];
  for (let g = 0; actions.length < k; g++) {
    if (g > 300 || b.outcome !== null) throw new Error(`run ${uid} ${actions.length}/${k}`);
    const r = step(d, b, eng);
    b = r.battle; log.push(...r.log);
    actions.push(...r.log.filter((e) => e.type === 'action' && e.uid === uid).map((e) => e.skill));
  }
  return { battle: b, actions, log };
}

const poised = (b, id, n, skill) => ({ ...edit(b, bossOf(b, id).uid, (u) => { u.acted = n - 1; u.intent = { skill, target: 'p0' }; u.revealed = false; u.stats.will = 0; }), actor: 'p0' });

function silenceProblems(d, id) {
  const out = [];
  const b0 = start(d, id);
  const beats = beatsOf(id);
  const cases = beats.map((s, i) => [b0, i + 1, s]);
  if (FULL.includes(id)) cases.push([hpTo(d, b0, id, 70), 5, CALL], [hpTo(d, b0, id, 45), 6, PULL]);
  for (const [base, n, s] of cases) {
    const b = poised(base, id, n, s);
    const r = E.applyBattleEffect(b, { type: 'status', status: 'silence', chance: 100, turns: 2 }, 'p0', bossOf(b, id).uid, d);
    const st = r.log.find((e) => e.type === 'status' && e.status === 'silence');
    const changed = r.log.filter((e) => e.type === 'intent_changed');
    const paid = costSp(d, s) > 0;
    if (st?.turns !== 1) out.push(`${id} ${s} silence turns ${st?.turns}`);
    if (paid ? !(changed.length === 1 && changed[0].skill === 'attack') : changed.length !== 0) out.push(`${id} ${s} intent_changed ${JSON.stringify(changed)}`);
    const want = paid ? 'attack' : s;
    if (bossOf(r.battle, id).intent.skill !== want) out.push(`${id} ${s} intent ${bossOf(r.battle, id).intent.skill}`);
    const run = runActions(d, r.battle, bossOf(b, id).uid, 1);
    const after = bossOf(run.battle, id);
    if (run.actions[0] !== want || after.acted !== n || after.intent?.skill !== beats[n % 4]) out.push(`${id} ${s} after ${run.actions[0]} acted=${after.acted} next=${after.intent?.skill}`);
  }
  return out;
}

function skipProblems(d, id, eng = E) {
  const out = [];
  const beats = beatsOf(id);

  const noBindCap = structuredClone(d);
  delete enemy(noBindCap, id).status_turns_max?.bind;
  for (const [st, dd] of [['sleep', d], ['bind', noBindCap]]) {
    const b = poised(start(dd, id), id, 1, beats[0]);
    const uid = bossOf(b, id).uid;
    const r = E.applyBattleEffect(b, { type: 'status', status: st, chance: 100, turns: 1 }, 'p0', uid, dd);
    const run = runActions(dd, r.battle, uid, 2, eng);
    const skips = run.log.filter((e) => e.type === `${st}_skip` && e.uid === uid).length;
    if (skips !== 1 || !same(run.actions, [beats[0], beats[1]])) out.push(`${id} ${st} skips=${skips} ${run.actions}`);
  }
  {
    const b = poised(start(d, id), id, 1, beats[0]);
    const uid = bossOf(b, id).uid;
    const r = E.applyBattleEffect(b, { type: 'status', status: 'bind', chance: 100, turns: 1 }, 'p0', uid, d);
    if (!same(r.log, [{ type: 'status_immune', source: 'p0', target: uid, status: 'bind' }])) out.push(`${id} 定身（實際資料）應該沒有效果：${JSON.stringify(r.log)}`);
    const run = runActions(d, r.battle, uid, 2, eng);
    const skips = run.log.filter((e) => e.type === 'bind_skip' && e.uid === uid).length;
    if (skips !== 0 || !same(run.actions, [beats[0], beats[1]])) out.push(`${id} 定身（實際資料）skips=${skips} ${run.actions}`);
  }
  return out;
}

const RUNS = 300;

function fightProblems(d, id, log, tallies) {
  const out = [];
  const e = enemy(d, id);
  const bossUid = 'e0';
  const beats = beatsOf(id);
  const p75 = (e.phases ?? []).findIndex((p) => p.hp_lte_pct === 75);
  const p50 = (e.phases ?? []).findIndex((p) => p.hp_lte_pct === 50);
  let k = 0; let in75 = false; let in50 = false; let firstPull = true; let adds = 0;
  const pending = [];
  const confusePend = new Set();
  const sawConfused = new Map();
  for (const ev of log) {
    if (ev.type === 'phase' && ev.uid === bossUid) { if (ev.index === p75) in75 = true; if (ev.index === p50) in50 = true; }
    if (ev.type === 'action' && ev.uid === bossUid) {
      k++;
      if (k <= N) {
        const beat = beats[(k - 1) % 4];
        const ok = new Set([beat, 'attack']);
        if (in75 && k % 4 === 1 && FULL.includes(id)) ok.add(CALL);
        if (in50 && k % 4 === 2 && FULL.includes(id)) ok.add(PULL);
        if (!ok.has(ev.skill)) out.push(`${id} action ${k} ${ev.skill}`);
        if (in50 && k % 4 === 2 && FULL.includes(id)) { if (firstPull) firstPull = false; else { tallies.beat2++; if (ev.skill === PULL) tallies.pull++; } }
      }
    }

    if (ev.type === 'delayed_set' && ev.source === bossUid) {
      if (ev.turns !== 2 || !/^p/.test(ev.target)) out.push(`${id} delayed_set ${JSON.stringify(ev)}`);
      pending.push({ target: ev.target, amount: ev.amount, seen: 0, hit: false });
      tallies.pulls++;
    }
    if (ev.type === 'delayed_hit' && ev.source === bossUid) {
      const p = pending.find((x) => !x.hit && x.target === ev.uid && x.amount === ev.amount);
      if (!p || p.seen !== 1) out.push(`${id} delayed_hit ${JSON.stringify(ev)} seen=${p?.seen}`);
      if (p) p.hit = true;
      tallies.hits++;
    }
    if (['turn_start', 'sleep_skip', 'bind_skip'].includes(ev.type)) {
      for (const p of pending) if (!p.hit && p.target === ev.uid) { p.seen++; if (p.seen >= 2) out.push(`${id} delayed not settled on ${p.target}`); }
    }
    if (ev.type === 'defeated') for (const p of pending) if (p.target === ev.uid) p.hit = true;

    if (ev.type === 'status' && ev.status === 'confuse' && ev.source === bossUid && /^p/.test(ev.target)) { confusePend.add(ev.target); tallies.confused++; }
    if (ev.type === 'expire' && ev.kind === 'status' && ev.key === 'confuse') confusePend.delete(ev.uid);
    if (ev.type === 'cure' && ev.status === 'confuse') confusePend.delete(ev.target);
    if (ev.type === 'defeated') confusePend.delete(ev.uid);
    if (ev.type === 'turn_start') sawConfused.set(ev.uid, false);
    if (ev.type === 'confused') sawConfused.set(ev.uid, true);
    if (ev.type === 'action' && confusePend.has(ev.uid)) {
      if (ev.target !== null && ev.target !== undefined) { if (sawConfused.get(ev.uid) === true) tallies.misfire++; else out.push(`${id} confused missing for ${ev.uid} ${ev.skill}`); }
      confusePend.delete(ev.uid);
    }
    if (ev.type === 'collapse' && ev.source === bossUid) tallies.collapse++;

    if (ev.type === 'summon') { adds++; if (adds > 1) out.push(`${id} adds ${adds}`); tallies.summons++; }
    if (ev.type === 'summon_failed') { if (adds !== 1) out.push(`${id} summon_failed with ${adds}`); tallies.failed++; }
    if (ev.type === 'defeated' && /^e/.test(ev.uid) && ev.uid !== bossUid) adds--;
    if (ev.type === 'sleep_skip' && ev.uid === bossUid) tallies.skips++;
    if (ev.type === 'bind_skip' && ev.uid === bossUid) tallies.skips++;
  }
  for (const p of pending) if (!p.hit && p.seen >= 2) out.push(`${id} pending on ${p.target}`);
  return out;
}
function wholeFight(d, { runs = RUNS, bosses = BOSSES } = {}) {
  const smart = E.makeSmartPolicy({ useItems: false, focusAdds: true });
  const problems = []; const tallies = {};
  for (const id of bosses) {
    const t = { beat2: 0, pull: 0, pulls: 0, hits: 0, confused: 0, misfire: 0, collapse: 0, summons: 0, failed: 0, skips: 0, fights: 0 };
    for (const pair of PAIRS) {
      const st = rank1State(d, pair);
      for (let seed = 1; seed <= runs; seed++) {
        const r = E.simulate(ENC[id], st, d, seed, smart);
        problems.push(...fightProblems(d, id, r.log, t));
        t.fights++;
      }
    }
    tallies[id] = t;
  }
  return { problems, tallies };
}

test('靜態：正式資料沒有問題', () => {
  assert.deepEqual(staticProblems(data), []);
});

test('靜態的破壞實驗：每一種改壞都抓得到', () => {
  const muts = {
    swapBeat: (d) => { const r = enemy(d, 'chorus_misplaced').ai.find((x) => same(x.if, winIf(3))); r.skill = 'give_up_p4'; },
    weight: (d) => { enemy(d, 'chorus_misplaced_h').ai.find((x) => same(x.if, winIf(7))).weight = 50; },
    dropWindow: (d) => { const e = enemy(d, 'chorus_waned'); e.ai = e.ai.filter((x) => !same(x.if, winIf(40))); },
    extraWindow: (d) => { enemy(d, 'chorus_misplaced').ai.push({ skill: 'gap_beat', weight: 100, if: winIf(41) }); },
    freeWeight: (d) => { enemy(d, 'chorus_misplaced').ai.find((x) => x.if === undefined).weight = 1; },
    noAlliesLte: (d) => { const r = enemy(d, 'chorus_misplaced').phases.find((p) => p.hp_lte_pct === 75).add_ai[2]; r.if = winIf(9); },
    pullOnBeat3: (d) => { enemy(d, 'chorus_misplaced_h').phases.find((p) => p.hp_lte_pct === 50).add_ai[0].if = winIf(3); },
    pullWeight: (d) => { enemy(d, 'chorus_misplaced').phases.find((p) => p.hp_lte_pct === 50).add_ai[1].weight = 100; },
    wanedAddAi: (d) => { enemy(d, 'chorus_waned').phases[0].add_ai = [{ skill: 'gap_beat', weight: 1 }]; },
    wanedBeat2: (d) => { enemy(d, 'chorus_waned').ai.find((x) => same(x.if, winIf(2))).skill = 'give_up_p4'; },
    p25NoKill: (d) => { delete enemy(d, 'chorus_misplaced').phases.find((p) => p.hp_lte_pct === 25).on_kill; },
    noCap: (d) => { delete enemy(d, 'chorus_misplaced_h').status_turns_max; },
    capOnAdd: (d) => { enemy(d, ADD).status_turns_max = { sleep: 1 }; },
    freeSkill: (d) => { d.skills.find((s) => s.id === 'gap_beat').cost = { sp: 0 }; },
    confuse1: (d) => { d.skills.find((s) => s.id === 'unlit_lamp').effects.find((x) => x.status === 'confuse').turns = 1; },
    max2: (d) => { d.skills.find((s) => s.id === CALL).effects.find((x) => x.type === 'summon').max = 2; },
    pullTurns: (d) => { d.skills.find((s) => s.id === PULL).effects.find((x) => x.type === 'delayed_damage').turns = 3; },
    addHurts: (d) => { const s = d.skills.find((x) => x.id === 'pull_to_water'); s.effects = [...s.effects, { type: 'damage', power: 10 }]; },
    addNoGuard: (d) => { const e = enemy(d, ADD); e.ai = e.ai.filter((r) => r.skill !== 'guard'); },
    encFlee: (d) => { d.encounters.find((x) => x.id === 'enc_p4c7_final_waned').can_flee = true; },
    encSwap: (d) => { d.encounters.find((x) => x.id === 'enc_p4c7_final_h').enemies = ['chorus_misplaced']; },
  };
  for (const [name, f] of Object.entries(muts)) {
    const d = structuredClone(data);
    f(d);
    assert.ok(staticProblems(d).length > 0, name);
  }
});

for (const id of BOSSES) {
  test(`決策層：${id} 照拍子（每個 n 最多 2 次例外、只會是普通攻擊）；n＝41～45 全是普通攻擊`, () => {
    assert.deepEqual(beatProblems(data, id), []);
  });
}
for (const id of FULL) {
  test(`決策層：${id} 的階段規則（≤50% 第二拍、≤75% 只剩自己時第一拍、第四拍不被取代）`, () => {
    assert.deepEqual(phaseProblems(data, id), []);
  });
}
for (const id of BOSSES) {
  test(`決策層：${id} 中禁聲換掉耗靈力的那一拍、下一個意圖是下一拍；睡眠、定身被跳過的回合不推進（定身用拿掉上限的複本）；實際資料定身沒有效果`, () => {
    assert.deepEqual(silenceProblems(data, id), []);
    assert.deepEqual(skipProblems(data, id), []);
  });
}

test('決策層的破壞實驗：權重、召喚條件、拍子、靈力改壞都抓得到', () => {
  const run = (f, check) => { const d = structuredClone(data); f(d); return check(d); };

  assert.ok(run((d) => { enemy(d, 'chorus_misplaced').ai.find((x) => same(x.if, winIf(5))).skill = 'gap_beat'; }, (d) => beatProblems(d, 'chorus_misplaced', { seeds: 300, late: 300 })).length > 0);

  assert.ok(run((d) => { enemy(d, 'chorus_waned').ai.find((x) => x.if === undefined).weight = 1; }, (d) => beatProblems(d, 'chorus_waned', { seeds: 2000, late: 300 })).length > 0);

  assert.ok(run((d) => { for (const r of enemy(d, 'chorus_misplaced').phases.find((p) => p.hp_lte_pct === 50).add_ai) r.weight = 100; }, (d) => phaseProblems(d, 'chorus_misplaced', { seeds: 2000 })).length > 0);

  assert.ok(run((d) => { for (const r of enemy(d, 'chorus_misplaced_h').phases.find((p) => p.hp_lte_pct === 75).add_ai) r.if = { all: r.if.all.slice(0, 2) }; }, (d) => phaseProblems(d, 'chorus_misplaced_h', { seeds: 2000 })).length > 0);

  assert.ok(run((d) => { enemy(d, 'chorus_misplaced').phases.find((p) => p.hp_lte_pct === 50).add_ai.push({ skill: PULL, weight: 1000, if: winIf(8) }); }, (d) => phaseProblems(d, 'chorus_misplaced', { seeds: 2000 })).length > 0);

  assert.ok(run((d) => { d.skills.find((s) => s.id === 'give_up_p4').cost = { sp: 0 }; }, (d) => [...staticProblems(d)]).length > 0);

  const noCap = run((d) => { delete enemy(d, 'chorus_misplaced').status_turns_max; }, (d) => silenceProblems(d, 'chorus_misplaced'));
  assert.ok(noCap.some((p) => / after attack acted=\d+ next=attack/.test(p)), noCap.join('\n'));

  const skipBug = (r) => {
    const c = structuredClone(r.battle);
    for (const e of r.log) if (e.type === 'sleep_skip' || e.type === 'bind_skip') { const u = c.units.find((x) => x.uid === e.uid); if (u?.side === 'enemy') u.acted += 1; }
    return { battle: c, log: r.log };
  };
  const buggy = { ...E, act: (b, c, d) => skipBug(E.act(b, c, d)), advanceEnemy: (b, d) => skipBug(E.advanceEnemy(b, d)) };
  for (const id of BOSSES) {
    const p = skipProblems(data, id, buggy);
    assert.ok(p.some((x) => / sleep /.test(x)) && p.some((x) => / bind /.test(x)), `${id} ${p.join('；')}`);
  }
});

test('拉長與第三拍（9、10 的決定版）：揭露與否記下的數值相同；崩解照主角意志縮放、被揭露時減半；混亂 ≥ 2 回合擋得到下一次單體行動', () => {
  const id = 'chorus_misplaced';
  const b50 = hpTo(data, start(data, id), id, 45);
  const uid = bossOf(b50, id).uid;

  const pulled = (revealed) => {
    const b = { ...edit(b50, uid, (u) => { u.intent = { skill: PULL, target: 'p0' }; u.revealed = revealed; }), actor: uid };
    return E.advanceEnemy(b, data).log.find((e) => e.type === 'delayed_set');
  };
  const [a, r] = [pulled(false), pulled(true)];
  assert.equal(a.turns, 2);
  assert.equal(a.amount, r.amount);

  const amt = effectsOf(data, 'come_back_p4').find((x) => x.type === 'collapse').amount;
  const back = (revealed, will) => {
    const b = { ...edit(edit(b50, uid, (u) => { u.intent = { skill: 'come_back_p4', target: null }; u.revealed = revealed; }), 'p0', (h) => { h.stats.will = will; h.mods = {}; }), actor: uid };
    return E.advanceEnemy(b, data).log.find((e) => e.type === 'collapse');
  };
  assert.equal(back(false, 0).amount, amt);
  assert.equal(back(true, 0).amount, Math.max(1, Math.round(amt * 0.5)));
  for (const w of [20, 40]) assert.equal(back(false, w).amount, E.collapseAmount(amt, w));

  const conf = effectsOf(data, 'unlit_lamp').find((x) => x.status === 'confuse');
  let b = { ...edit(start(data, id), 'p1', (p) => { p.stats.will = 0; }), actor: 'p0' };
  b = E.applyBattleEffect(b, { ...conf, chance: 100 }, uid, 'p1', data).battle;
  let saw = null;
  for (let g = 0; g < 50 && saw === null; g++) {
    if (E.isPlayerTurn(b) && b.actor === 'p1') {
      const res = E.act(b, { type: 'skill', skill: 'attack', target: uid }, data);
      saw = res.log.some((e) => e.type === 'confused' && e.uid === 'p1');
      break;
    }
    b = step(data, b).battle;
  }
  assert.equal(saw, true);
});

test(`整場：Boss 的第 k 次行動照拍子、拉長的比例與結算、召喚上限（三種隊伍 × 三個 id，各 ${RUNS} 場）`, (t) => {
  const { problems, tallies } = wholeFight(data);
  diag(JSON.stringify(tallies));
  assert.deepEqual(problems.slice(0, 20), []);

  const beat2 = FULL.reduce((n, id) => n + tallies[id].beat2, 0); const pull = FULL.reduce((n, id) => n + tallies[id].pull, 0);
  assert.ok(beat2 >= 300, `beat2 ${beat2}`);
  assert.ok(pull / beat2 >= 0.88 && pull / beat2 <= 0.94, `pull ratio ${pull / beat2}（${pull}／${beat2}）`);
  for (const id of FULL) {
    const t = tallies[id];
    assert.ok(t.beat2 > 0 && t.pulls > 0 && t.hits > 0, `${id} beat2 ${t.beat2} pulls ${t.pulls} hits ${t.hits}`);
    assert.ok(t.summons > 0, `${id} summons ${t.summons}`);
    assert.ok(t.confused > 0 && t.misfire > 0, `${id} confused ${t.confused} misfire ${t.misfire}`);
  }
  const w = tallies.chorus_waned;
  assert.equal(w.summons + w.pulls + w.confused, 0);
  for (const id of BOSSES) assert.ok(tallies[id].collapse > 0, `${id} collapse`);
});

test('整場的破壞實驗：拍子錯位、拉長變成 3 回合、召喚上限 2、混亂沒有打錯人都抓得到', () => {
  const run = (f, bosses) => { const d = structuredClone(data); f(d); return wholeFight(d, { runs: 20, bosses }).problems; };

  const t0 = () => ({ beat2: 0, pull: 0, pulls: 0, hits: 0, confused: 0, misfire: 0, collapse: 0, summons: 0, failed: 0, skips: 0, fights: 0 });
  const conf = { type: 'status', status: 'confuse', source: 'e0', target: 'p1', turns: 2 };
  const hit = { type: 'action', uid: 'p1', skill: 'attack', target: 'e0' };
  assert.ok(fightProblems(data, 'chorus_misplaced', [conf, { type: 'turn_start', uid: 'p1' }, hit], t0()).some((p) => /confused missing/.test(p)));
  assert.deepEqual(fightProblems(data, 'chorus_misplaced', [conf, { type: 'turn_start', uid: 'p1' }, { type: 'confused', uid: 'p1', target: 'p2' }, hit], t0()), []);
  assert.deepEqual(fightProblems(data, 'chorus_misplaced', [conf, { type: 'expire', uid: 'p1', kind: 'status', key: 'confuse' }, { type: 'turn_start', uid: 'p1' }, hit], t0()), []);
  assert.ok(run((d) => { enemy(d, 'chorus_misplaced').ai.find((x) => same(x.if, winIf(3))).skill = 'gap_beat'; }, ['chorus_misplaced']).length > 0);
  assert.ok(run((d) => { d.skills.find((s) => s.id === PULL).effects.find((x) => x.type === 'delayed_damage').turns = 3; }, ['chorus_misplaced']).length > 0);

  assert.ok(run((d) => {
    d.skills.find((s) => s.id === CALL).effects.find((x) => x.type === 'summon').max = 2;
    enemy(d, 'chorus_misplaced').phases.find((p) => p.hp_lte_pct === 75).add_ai = [{ skill: CALL, weight: 1000, if: { allies_lte: 2 } }];
  }, ['chorus_misplaced']).some((p) => / adds /.test(p)));
});
