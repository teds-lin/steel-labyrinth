// 自動產生的檔案，不要直接修改。
import { runPart3Sim, designContext, ROUTES, p3c6BossOf, loadEngine } from '../lib/part3-replay.js';
import { test, beforeAll as before, afterAll as after, vi } from 'vitest';
vi.setConfig({ testTimeout: 900_000, hookTimeout: 900_000 });
const diag = (m) => { if (process.env.P3_BAL_LOG === '1') console.log(m); };
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const pub = here;
const LOG = process.env.P3_BAL_LOG === '1';
const RUNS = 40;
const RUNS_ACTUAL = 40;
const RUNS_LOG = 100;
const RUNS_BIND = 30;
const BOSS_WIN = 0.9; const BOSS_FELL = 0.33; const BOSS_NOOMEN = 0.6;
const ENC_WIN = 0.98; const ENC_FELL = 0.2;
export const LIMITS = { MAX_BOUND_T: 0.7, MAX_BOUND_ALL: 0.82, MAX_BOUND_NEW: 0.74, MAX_BOUND_NOOMEN: 0.78, MAX_BOUND_MASH: 0.82, NEW_WIN: 0.95, NEW_FELL: 0.15 };
const PAIRS = [['ada', 'nara'], ['ada', 'marlo'], ['ada', 'herb'], ['marlo', 'nara'], ['herb', 'nara'], ['marlo', 'herb'], ['ada', 'theo'], ['marlo', 'theo'], ['herb', 'theo'], ['nara', 'theo']];
const CASES = { 讀痕者: 'A_trace_cover_church', 入夢者: 'A_dream_hand_tower', 算籌師: 'A_abacus_cover_tower' };
const swap = (st, p) => ({ ...st, party: [st.party[0], ...p.map((id) => ({ id, hp: null, sp: null }))] });
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const line = (by) => Object.entries(by).map(([n, v]) => `${n} ${pct(v.win)}／${pct(v.fell)}${v.bound !== undefined ? `（定住 ${pct(v.bound)}${v.slept ? `、睡著 ${pct(v.slept)}` : ''}）` : ''}`).join('；');
const isBoss = (id) => /^grey_captain/.test(id);

export function numberProblems(d) {
  const out = [];
  const en = (id) => d.enemies.find((x) => x.id === id) ?? {};
  const st = (id) => en(id).stats ?? {};
  const skill = (id) => (Array.isArray(d.skills) ? d.skills.find((x) => x.id === id) : d.skills?.[id]);
  const range = (label, v, lo, hi) => { if (!(v >= lo && v <= hi)) out.push(`${label} ${v} 要在 ${lo}～${hi}`); };
  for (const [id, label, b] of [['grey_captain', '隊長', NUM.base], ['grey_captain_h', '_h 的隊長', NUM.h], ['grey_captain_t', '_t 的隊長', NUM.t]]) {
    for (const k of ['hp', 'atk', 'def', 'spd', 'will']) range(`${label} ${k}`, st(id)[k], b[k][0], b[k][1]);
    if (en(id).rank !== 5) out.push(`${id} 要是階 5`);
    for (const s of ['shield_bash', 'suppress', 'unmoving_foe']) if (!(en(id).skills ?? []).includes(s)) out.push(`${id} 要有 ${s}`);

    for (const r of [...(en(id).ai ?? []), ...(en(id).phases ?? []).flatMap((p) => p.add_ai ?? [])]) {
      if ((skill(r.skill)?.cost?.sp ?? 0) > 0) out.push(`${id} 的 AI 規則 ${r.skill} 耗靈力 ${skill(r.skill).cost.sp}（隊長沒有靈力，永遠用不到）`);
    }
  }

  const uf = skill('unmoving_foe');
  if (!uf) out.push('沒有 unmoving_foe');
  else {
    if (uf.name !== '不動' || uf.target !== 'self') out.push(`unmoving_foe 要是自己用的「不動」（${uf.name}／${uf.target}）`);
    if (uf.cost !== undefined) out.push(`unmoving_foe 不可以有 cost（${JSON.stringify(uf.cost)}）`);
    if ((uf.effects ?? []).length !== 1 || uf.effects[0].type !== 'buff' || uf.effects[0].stat !== 'def') out.push(`unmoving_foe 只能有防禦增益（${JSON.stringify(uf.effects)}）`);
  }
  const mu = skill('unmoving');
  if (mu?.cost?.sp !== 5 || !(mu.effects ?? []).some((e) => e.status === 'taunt')) out.push('馬洛的 unmoving 要照舊（靈力 5、有嘲諷）');
  const w = st('lamp_warden');
  if (w.hp !== 60 || w.atk !== 12) out.push(`lamp_warden 的數值要是 hp 60、atk 12，實際 ${w.hp}／${w.atk}`);
  return out;
}
const NUM = {
  base: { hp: [250, 270], atk: [9, 10], def: [11, 13], spd: [8, 8], will: [18, 26] },
  h: { hp: [230, 250], atk: [7, 8], def: [10, 12], spd: [8, 8], will: [46, 52] },
  t: { hp: [290, 300], atk: [10, 10], def: [12, 14], spd: [9, 9], will: [54, 60] },
};

let out; let data; let states; let res; let engine;

before(async () => {
  out = join(here, 'web', 'data');
  states = {};
  await runPart3Sim(out, { ...designContext(), onBattle: (route, encId, st) => {
    if (/^enc_p3c6_/.test(encId)) { states[encId] ??= {}; states[encId][route] ??= structuredClone(st); }
  } });
  engine = await loadEngine(pub);
  ({ bundle: data } = engine.loadBundle(out));
  const smart = engine.makeSmartPolicy({ useItems: false, focusAdds: true });
  const hasS = (u, k) => (u.status?.[k] ?? 0) > 0;
  const bossOf = (b) => b.units.find((u) => u.side === 'enemy' && u.alive && isBoss(u.id));
  const use = (cmds, sk, target) => (cmds.skills.some((x) => x.id === sk && x.usable) ? { type: 'skill', skill: sk, target } : null);
  const binder = (fallback) => (b, cmds, d) => {
    const actor = b.units.find((u) => u.uid === cmds.actor);
    const boss = bossOf(b);
    if (boss && !hasS(boss, 'bind') && ['hero', 'theo', 'herb'].includes(actor.id)) {
      for (const sk of ['shadow_bind', 'stop_hand', 'freeze_frame']) { const c = use(cmds, sk, boss.uid); if (c) return c; }
    }
    return fallback(b, cmds, d);
  };

  const newSkills = (b, cmds, d) => {
    const actor = b.units.find((u) => u.uid === cmds.actor);
    const boss = bossOf(b);
    const foes = b.units.filter((u) => u.side === 'enemy' && u.alive);
    let c = null;
    if (boss && actor.id === 'ada' && !hasS(boss, 'sleep')) c = use(cmds, 'nightmare', boss.uid);
    if (actor.id === 'marlo' && !b.units.some((u) => u.side === 'party' && u.alive && u.mods?.['buff:def'])) c = use(cmds, 'guard_ward');
    if (boss && actor.id === 'herb' && !hasS(boss, 'bind')) c = use(cmds, 'freeze_frame', boss.uid);
    if (actor.id === 'nara' && foes.length >= 2) c = use(cmds, 'steam_burst');
    return c ?? smart(b, cmds, d);
  };
  const pol = {
    smart, noItemNoOmen: engine.makeSmartPolicy({ useItems: false, useOmen: false, focusAdds: true }),
    basic: engine.basicPolicy, mash: engine.mashPolicy,
    bindAll: binder(smart), bindMash: binder(engine.mashPolicy), newSkills,

    smartFreeze: (b, cmds, d) => { const a = b.units.find((u) => u.uid === cmds.actor); const boss = bossOf(b); if (boss && a.id === 'herb' && !hasS(boss, 'bind')) { const c = use(cmds, 'freeze_frame', boss.uid); if (c) return c; } return smart(b, cmds, d); },
  };
  const m = (enc, st, runs, names) => {
    const by = {};
    for (const name of names) {
      let win = 0; let fell = 0; let act = 0; let skip = 0; let sleep = 0;
      for (let seed = 1; seed <= runs; seed++) {
        const r = engine.simulate(enc, st, data, seed, pol[name]);
        if (r.outcome === 'victory') win++;
        if (r.battle.units.some((u) => u.side === 'party' && !u.alive)) fell++;
        const boss = r.battle.units.find((u) => isBoss(u.id));
        if (boss) for (const e of r.log) { if (e.uid !== boss.uid) continue; if (e.type === 'action') act++; else if (e.type === 'bind_skip') skip++; else if (e.type === 'sleep_skip') sleep++; }
      }
      const tot = Math.max(1, skip + sleep + act);
      by[name] = { win: win / runs, fell: fell / runs, bound: skip / tot, slept: sleep / tot };
    }
    return by;
  };
  const bossPlan = ['smart', 'noItemNoOmen', ...(LOG ? ['basic', 'mash'] : [])];
  const planOf = (party) => (party.includes('herb') ? [...bossPlan, 'smartFreeze'] : bossPlan);
  res = { actual: {}, boss: {}, bind: {}, patrol: {} };
  for (const [route, st] of Object.entries(states.enc_p3c6_tw_patrol ?? {})) res.patrol[route] = { party: st.party.map((x) => x.id), by: m('enc_p3c6_tw_patrol', st, RUNS_ACTUAL, ['smart', ...(LOG ? ['basic', 'mash'] : [])]) };
  for (const enc of ['enc_p3c6_boss', 'enc_p3c6_boss_h', 'enc_p3c6_boss_t']) {
    for (const [route, st] of Object.entries(states[enc] ?? {})) res.actual[`${enc}｜${route}`] = { enc, route, party: st.party.map((x) => x.id), collapse: st.collapse ?? 0, by: m(enc, st, RUNS_ACTUAL, planOf(st.party.map((x) => x.id))) };
  }
  const bossStates = { ...(states.enc_p3c6_boss ?? {}), ...(states.enc_p3c6_boss_h ?? {}), ...(states.enc_p3c6_boss_t ?? {}) };
  for (const [label, route] of Object.entries(CASES)) {
    const sb = bossStates[route];
    res.boss[label] = sb ? Object.fromEntries(PAIRS.map((p) => { const enc = p3c6BossOf(p.join('+')); return [p.join('+'), { enc, by: m(enc, swap(sb, p), RUNS, planOf(p)) }]; })) : null;
    res.bind[label] = sb ? Object.fromEntries(PAIRS.map((p) => { const enc = p3c6BossOf(p.join('+')); return [p.join('+'), { enc, by: m(enc, swap(sb, p), RUNS_BIND, ['bindAll', 'newSkills', 'bindMash', ...(LOG ? ['smart', 'mash'] : [])]) }]; })) : null;
  }
});

test('第六章：十條路線都打到 Boss（基準、_h、_t 依隊伍），主角階 4、隊友階位 6／5／7／6；走鐘塔的路線打到巡邏戰；兩個陣營 × theo 兩種狀態、三條譜系、新玩家、路線 B、硬喝都有', () => {
  const bosses = { ...(states.enc_p3c6_boss ?? {}), ...(states.enc_p3c6_boss_h ?? {}), ...(states.enc_p3c6_boss_t ?? {}) };
  assert.equal(Object.keys(bosses).length, ROUTES.length, '十條路線都要打到 Boss');
  for (const enc of ['enc_p3c6_boss', 'enc_p3c6_boss_h', 'enc_p3c6_boss_t']) {
    assert.ok(Object.keys(states[enc] ?? {}).length > 0, `${enc} 要有路線實際打到`);
    for (const [r, st] of Object.entries(states[enc])) {
      assert.equal(st.party.length, 3, r);
      assert.equal(st.lineage.rank, 4, `${r}：主角階 4`);
      assert.deepEqual([st.allies.ada.rank, st.allies.marlo.rank, st.allies.herb.rank, st.allies.nara.rank], [6, 5, 7, 6], `${r}：隊友階位 6／5／7／6`);
      assert.equal(p3c6BossOf(st.party.map((x) => x.id).filter((x) => x !== 'hero').join('+')), enc, `${r}：${enc} 和隊伍不一致`);
    }
  }
  const combos = new Set(Object.values(bosses).filter((st) => st.party.some((x) => x.id === 'theo')).map((st) => `${st.flags.p3_side_church ? 'church' : 'tower'}:${st.flags.p3_theo_held ? 'held' : 'free'}`));
  for (const k of ['church:held', 'church:free', 'tower:held', 'tower:free']) assert.ok(combos.has(k), `西奧在隊上打 Boss 的組合沒有走到 ${k}`);
  const lins = new Set(Object.values(bosses).map((st) => st.lineage.id));
  for (const l of ['trace', 'dream', 'abacus']) assert.ok(lins.has(l), `沒有 ${l} 打到 Boss`);
  assert.ok(Object.keys(bosses).some((r) => r.startsWith('new_')) && Object.keys(bosses).some((r) => r.startsWith('B_')));
  assert.ok(Object.values(bosses).some((st) => (st.collapse ?? 0) >= 30), '要有硬喝（崩解 30 以上）的路線打到 Boss');
  const patrol = states.enc_p3c6_tw_patrol ?? {};
  assert.deepEqual(Object.keys(patrol).sort(), ROUTES.filter((r) => r.p3.side === 'tower').map((r) => r.id).sort(), '巡邏戰只有 side tower 的四條路線打到，而且都打到');
});

test(`第六章巡邏戰（可逃）：smart 勝率 ≥ ${ENC_WIN * 100}%、有人倒下 ≤ ${ENC_FELL * 100}%`, (t) => {
  for (const [r, v] of Object.entries(res.patrol)) {
    diag(`${r}（${v.party.join('＋')}）：${line(v.by)}`);
    assert.ok(v.by.smart.win >= ENC_WIN, `${r} 勝率 ${pct(v.by.smart.win)}`);
    assert.ok(v.by.smart.fell <= ENC_FELL, `${r} 有人倒下 ${pct(v.by.smart.fell)}`);
  }
});

test(`第六章 Boss（灰衣隊長）：實際存檔與三條譜系 × 10 種組合，smart 勝率 ≥ ${BOSS_WIN * 100}%、有人倒下 ≤ ${BOSS_FELL * 100}%、被定住 ≤ ${LIMITS.MAX_BOUND_T * 100}%，道具與預兆都不用 ≥ ${BOSS_NOOMEN * 100}%`, (t) => {
  let worst = null; let mx = 0; let mxN = 0; let mxF = 0; const bad = [];
  const ok = (c, msg) => { if (!c) bad.push(msg); };
  const check = (label, enc, by) => {
    diag(`${label}（${enc}）：${line(by)}`);
    if (!worst || by.smart.fell > worst.fell) worst = { label, fell: by.smart.fell };
    mx = Math.max(mx, by.smart.bound); mxN = Math.max(mxN, by.noItemNoOmen.bound);
    ok(by.smart.win >= BOSS_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
    ok(by.smart.fell <= BOSS_FELL, `${label} 有人倒下 ${pct(by.smart.fell)}`);
    ok(by.smart.bound <= LIMITS.MAX_BOUND_T, `${label} 被定住 ${pct(by.smart.bound)}`);
    ok(by.noItemNoOmen.win >= BOSS_NOOMEN, `${label} 道具與預兆都不用的勝率 ${pct(by.noItemNoOmen.win)}`);
    ok(by.noItemNoOmen.bound <= LIMITS.MAX_BOUND_NOOMEN, `${label} 道具與預兆都不用被定住 ${pct(by.noItemNoOmen.bound)}`);
    if (by.smartFreeze) {
      mxF = Math.max(mxF, by.smartFreeze.bound);
      ok(by.smartFreeze.win >= BOSS_WIN && by.smartFreeze.fell <= BOSS_FELL, `${label} smart＋【定格】 ${pct(by.smartFreeze.win)}／${pct(by.smartFreeze.fell)}`);
      ok(by.smartFreeze.bound <= LIMITS.MAX_BOUND_T, `${label} smart＋【定格】被定住 ${pct(by.smartFreeze.bound)}`);
    }
  };
  for (const [k, v] of Object.entries(res.actual)) check(`實際 ${k}（${v.party.join('＋')}，崩解 ${v.collapse}）`, v.enc, v.by);
  for (const [label, row] of Object.entries(res.boss)) {
    assert.ok(row, `${label} 沒有打到 Boss`);
    assert.equal(Object.keys(row).length, 10);
    for (const [pair, { enc, by }] of Object.entries(row)) check(`${label}＋${pair}`, enc, by);
  }
  diag(`倒下比例最高：${worst.label} ${pct(worst.fell)}；smart 被定住最多 ${pct(mx)}、smart＋【定格】最多 ${pct(mxF)}、noItemNoOmen 最高 ${pct(mxN)}`);
  assert.deepEqual(bad, []);
});

test('第六章 Boss 的定身與隊友的新技能：定身全開、新技能全開、只會攻擊加上定身全開的被定住（新技能另外算睡著）在上限內；新技能全開的勝率與有人倒下在門檻內', (t) => {
  const mx = { bindAll: 0, newSkills: 0, bindMash: 0 }; const bad = [];
  const ok = (c, msg) => { if (!c) bad.push(msg); };
  for (const [label, row] of Object.entries(res.bind)) {
    assert.ok(row, `${label} 沒有打到 Boss`);
    for (const [pair, { enc, by }] of Object.entries(row)) {
      diag(`${label}＋${pair}（${enc}）：${line(by)}`);
      mx.bindAll = Math.max(mx.bindAll, by.bindAll.bound); mx.bindMash = Math.max(mx.bindMash, by.bindMash.bound); mx.newSkills = Math.max(mx.newSkills, by.newSkills.bound + by.newSkills.slept);
      if (pair.includes('theo')) assert.equal(enc, 'enc_p3c6_boss_t', `${label}＋${pair}：有西奧一律開 _t`);
      ok(by.bindAll.bound <= LIMITS.MAX_BOUND_ALL, `${label}＋${pair} 定身全開被定住 ${pct(by.bindAll.bound)}`);
      ok(by.bindMash.bound <= LIMITS.MAX_BOUND_MASH, `${label}＋${pair} 只會攻擊加上定身全開被定住 ${pct(by.bindMash.bound)}`);
      ok(by.newSkills.bound + by.newSkills.slept <= LIMITS.MAX_BOUND_NEW, `${label}＋${pair} 新技能全開被定住或睡著 ${pct(by.newSkills.bound + by.newSkills.slept)}`);
      ok(by.newSkills.win >= LIMITS.NEW_WIN && by.newSkills.fell <= LIMITS.NEW_FELL, `${label}＋${pair} 新技能全開 ${pct(by.newSkills.win)}／${pct(by.newSkills.fell)}`);
    }
  }
  diag(`最大值：定身全開 ${pct(mx.bindAll)}、新技能全開（定住＋睡著）${pct(mx.newSkills)}、只會攻擊加上定身全開 ${pct(mx.bindMash)}`);
  assert.deepEqual(bad, []);
});

test('灰衣隊長的技能與遭遇（結構斷言）：階 5、_h 少一個手下、_t 數值加強不加人；同時最多 3 個敵人', () => {
  assert.deepEqual(numberProblems(data), []);
  const en = (id) => data.enemies.find((x) => x.id === id);
  const enc = (id) => data.encounters.find((e) => e.id === id);
  const base = en('grey_captain'); const h = en('grey_captain_h'); const tt = en('grey_captain_t');
  for (const e of [base, h, tt]) { assert.equal(e.sprite, 'grey_captain'); assert.equal(e.phases[0].hp_lte_pct, 50); assert.equal(e.phases[0].dialogue, 'dlg_p3c6_boss_phase2'); }
  assert.ok(h.stats.hp < base.stats.hp && h.stats.atk < base.stats.atk, '_h 比較弱');
  assert.ok(tt.stats.hp >= base.stats.hp && tt.stats.def > base.stats.def && tt.stats.will > base.stats.will, '_t 比較強');
  assert.deepEqual(enc('enc_p3c6_boss').enemies, ['grey_captain', 'lamp_warden', 'lamp_warden']);
  assert.deepEqual(enc('enc_p3c6_boss_h').enemies, ['grey_captain_h', 'lamp_warden'], '_h 少一個手下');
  assert.deepEqual(enc('enc_p3c6_boss_t').enemies, ['grey_captain_t', 'lamp_warden'], '_t 是 grey_captain_t＋lamp_warden');
  for (const id of ['enc_p3c6_boss', 'enc_p3c6_boss_h', 'enc_p3c6_boss_t']) { assert.equal(enc(id).can_flee, false); assert.ok(enc(id).enemies.length <= 3); assert.equal(enc(id).on_win.dialogue, 'dlg_p3c6_boss_after'); }
  assert.equal(enc('enc_p3c6_tw_patrol').can_flee, true);
});

for (const [label, mutate, re] of [
  ['隊長 hp 加到 380', (d) => { d.enemies.find((x) => x.id === 'grey_captain').stats.hp = 380; }, /隊長 hp 380/],
  ['隊長 atk 加到 19', (d) => { d.enemies.find((x) => x.id === 'grey_captain').stats.atk = 19; }, /隊長 atk 19/],
  ['_t 的隊長意志壓到 30', (d) => { d.enemies.find((x) => x.id === 'grey_captain_t').stats.will = 30; }, /_t 的隊長 will 30/],
  ['_h 的隊長 hp 加到 330', (d) => { d.enemies.find((x) => x.id === 'grey_captain_h').stats.hp = 330; }, /_h 的隊長 hp 330/],
  ['_h 的隊長意志壓回 22（老賀伯【定格】會讓 Boss 被定住超過 70%）', (d) => { d.enemies.find((x) => x.id === 'grey_captain_h').stats.will = 22; }, /_h 的隊長 will 22/],
  ['隊長拿掉【不動】', (d) => { const e = d.enemies.find((x) => x.id === 'grey_captain'); e.skills = e.skills.filter((s) => s !== 'unmoving_foe'); }, /要有 unmoving_foe/],
  ['unmoving_foe 加回靈力 5', (d) => { (Array.isArray(d.skills) ? d.skills.find((x) => x.id === 'unmoving_foe') : d.skills.unmoving_foe).cost = { sp: 5 }; }, /AI 規則 unmoving_foe 耗靈力 5/],
  ['_t 的隊長第二階段改回馬洛的 unmoving', (d) => { d.enemies.find((x) => x.id === 'grey_captain_t').phases[0].add_ai[0].skill = 'unmoving'; }, /grey_captain_t 的 AI 規則 unmoving 耗靈力 5/],
  ['unmoving_foe 加回嘲諷', (d) => { (Array.isArray(d.skills) ? d.skills.find((x) => x.id === 'unmoving_foe') : d.skills.unmoving_foe).effects.push({ type: 'status', status: 'taunt', chance: 100, turns: 2 }); }, /只能有防禦增益/],
]) {
  test(`破壞實驗（第六章平衡）：${label} → 數值的上下限擋得下`, () => {
    const d = structuredClone(data);
    mutate(d);
    assert.match(numberProblems(d).join('\n'), re);
  });
}
