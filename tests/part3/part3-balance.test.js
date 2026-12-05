// 自動產生的檔案，不要直接修改。
import { runPart3Sim, designContext, loadEngine } from '../lib/part3-replay.js';
import { test, beforeAll as before, afterAll as after, vi } from 'vitest';
vi.setConfig({ testTimeout: 900_000, hookTimeout: 900_000 });
const diag = (m) => { if (process.env.P3_BAL_LOG === '1') console.log(m); };
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const pub = here;
const ENC = 'enc_p3p_marsh';
const ENC1 = 'enc_p3c1_street';
const RUNS = 400;

const CASES = { 讀痕者: 'A_trace_cover_church', 入夢者: 'A_dream_hand_tower', 算籌師: 'A_abacus_cover_tower', 新玩家: 'new_church' };
const MIN_WIN = 0.98;
const MAX_FELL = 0.2;

let out; let stats; let engineRef; let seen1; let matrix1; let st2;
const LOG = process.env.P3_BAL_LOG === '1';

const RUNS1 = 400;
const PAIRS = [['ada', 'nara'], ['ada', 'marlo'], ['ada', 'herb'], ['marlo', 'nara'], ['herb', 'nara'], ['marlo', 'herb']];
const WEAKEST = 'ada+herb';
const ROUTES_A = ['A_trace_cover_church', 'A_dream_hand_tower', 'A_abacus_cover_tower', 'A_abacus_hand_church', 'new_church', 'new_tower'];

before(async () => {
  out = join(here, 'web', 'data');
  const states = {}; const states1 = {}; const states2 = {};
  await runPart3Sim(out, { ...designContext(), onBattle: (route, encId, st) => {
    if (encId === ENC && !states[route]) states[route] = structuredClone(st);
    if (encId === ENC1 && !states1[route]) states1[route] = structuredClone(st);
    if (/^enc_p3c2_/.test(encId)) { states2[encId] ??= {}; states2[encId][route] ??= structuredClone(st); }
  } });
  const engine = await loadEngine(pub);
  engineRef = engine;
  const { bundle: data } = engine.loadBundle(out);
  const smart = engine.makeSmartPolicy({ useItems: false, focusAdds: true });

  const policies = LOG ? { smart, basic: engine.basicPolicy, mash: engine.mashPolicy } : { smart };
  stats = {};
  for (const [label, route] of Object.entries(CASES)) {
    const st = states[route];
    if (!st) { stats[label] = null; continue; }
    const by = {};
    for (const [name, policy] of Object.entries(policies)) {
      let win = 0; let fell = 0;
      for (let seed = 1; seed <= RUNS; seed++) {
        const r = engine.simulate(ENC, st, data, seed, policy);
        if (r.outcome === 'victory') win++;
        if (r.battle.units.some((u) => u.side === 'party' && !u.alive)) fell++;
      }
      by[name] = { win: win / RUNS, fell: fell / RUNS };
    }
    stats[label] = { route, lineage: st.lineage?.id, party: st.party.map((m) => m.id).join('＋'), ...by.smart, by };
  }
  const measure = (enc, st, runs) => {
    const by = {};
    for (const [name, policy] of Object.entries(policies)) {
      let win = 0; let fell = 0;
      for (let seed = 1; seed <= runs; seed++) {
        const r = engine.simulate(enc, st, data, seed, policy);
        if (r.outcome === 'victory') win++;
        if (r.battle.units.some((u) => u.side === 'party' && !u.alive)) fell++;
      }
      by[name] = { win: win / runs, fell: fell / runs };
    }
    return by;
  };
  seen1 = Object.fromEntries(ROUTES_A.map((route) => [route, states1[route] ? { lineage: states1[route].lineage?.id, party: states1[route].party.map((m) => m.id) } : null]));
  matrix1 = {};
  for (const [label, route] of Object.entries(CASES)) {
    const st = states1[route];
    if (!st) { matrix1[label] = null; continue; }
    matrix1[label] = {};
    for (const p of PAIRS) matrix1[label][p.join('+')] = measure(ENC1, { ...st, party: [st.party[0], ...p.map((id) => ({ id, hp: null, sp: null }))] }, RUNS1);
  }
  st2 = measureCh2(engine, data, states2, policies);
});

test(`序章回程的霧魂（${ENC}）：四種存檔都打得到，隊伍是主角＋艾妲`, () => {
  for (const [label, s] of Object.entries(stats)) {
    assert.ok(s, `${label}（${CASES[label]}）沒有打到 ${ENC}`);
    assert.equal(s.party, 'hero＋ada', label);
  }
  assert.deepEqual(Object.values(stats).map((s) => s.lineage), ['trace', 'dream', 'abacus', 'trace']);
});

test(`序章回程的霧魂：勝率 ≥ ${MIN_WIN * 100}%、有人倒下 ≤ ${MAX_FELL * 100}%（smart 策略，各 ${RUNS} 場）`, (t) => {
  const pct = (x) => `${(x * 100).toFixed(1)}%`;
  for (const [label, s] of Object.entries(stats)) diag(`${label}：${Object.entries(s.by).map(([n, v]) => `${n} 勝率 ${pct(v.win)}、有人倒下 ${pct(v.fell)}`).join('；')}（只斷言 smart）`);
  for (const [label, s] of Object.entries(stats)) {
    assert.ok(s.win >= MIN_WIN, `${label} 勝率 ${(s.win * 100).toFixed(1)}%`);
    assert.ok(s.fell <= MAX_FELL, `${label} 有人倒下 ${(s.fell * 100).toFixed(1)}%`);
  }
});

const loadBundleSync = () => engineRef.loadBundle(out);
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const line = (by) => Object.entries(by).map(([n, v]) => `${n} ${pct(v.win)}／${pct(v.fell)}`).join('；');

test(`第一章燈街的紙屑魂（${ENC1}）：六條路線 A 都打得到，主角階 5、隊伍是值班表選的兩人，涵蓋 6 種組合`, () => {
  const seen = new Set();
  for (const route of ROUTES_A) {
    const s = seen1[route];
    assert.ok(s, `${route} 沒有打到 ${ENC1}`);
    assert.equal(s.party.length, 3, route);
    assert.equal(s.party[0], 'hero', route);
    seen.add([...s.party.slice(1)].sort().join('+'));
  }
  assert.equal(seen.size, 6, [...seen].join('、'));
  assert.deepEqual(['A_trace_cover_church', 'A_dream_hand_tower', 'A_abacus_cover_tower', 'new_church'].map((r) => seen1[r].lineage), ['trace', 'dream', 'abacus', 'trace']);
});

test(`第一章燈街的紙屑魂：四種存檔 × 6 種隊友組合（含最弱的${WEAKEST}），勝率 ≥ ${MIN_WIN * 100}%、有人倒下 ≤ ${MAX_FELL * 100}%（smart，各 ${RUNS1} 場）`, (t) => {
  let worst = null;
  for (const [label, row] of Object.entries(matrix1)) {
    assert.ok(row, `${label} 沒有打到 ${ENC1}`);
    assert.ok(row[WEAKEST], `${label} 少了最弱的組合 ${WEAKEST}`);
    for (const [pair, by] of Object.entries(row)) {
      diag(`${label}＋${pair}：${line(by)}`);
      if (!worst || by.smart.fell > worst.fell) worst = { label, pair, fell: by.smart.fell };
      assert.ok(by.smart.win >= MIN_WIN, `${label}＋${pair} 勝率 ${pct(by.smart.win)}`);
      assert.ok(by.smart.fell <= MAX_FELL, `${label}＋${pair} 有人倒下 ${pct(by.smart.fell)}`);
    }
  }
  diag(`倒下比例最高：${worst.label}＋${worst.pair} ${pct(worst.fell)}`);
});

test('紙屑魂的【紙刃】一直帶著防禦下降、AI 會用它（結構斷言：數值改掉要重量平衡）', () => {
  const { bundle: data } = loadBundleSync();
  const blade = data.skills.find((x) => x.id === 'paper_blade');
  assert.ok(blade, '找不到 paper_blade');
  assert.ok(blade.effects.some((e) => e.type === 'damage' && e.power >= 100), '紙刃的傷害 power 要 ≥ 100（不比普攻弱）');
  assert.ok(blade.effects.some((e) => e.type === 'debuff' && e.stat === 'def' && (e.pct ?? 0) > 0 && (e.turns ?? 0) > 0), '紙刃要附帶防禦下降');
  const wisp = data.enemies.find((x) => x.id === 'paper_wisp');
  assert.ok(wisp.skills.includes('paper_blade') && wisp.ai.some((r) => r.skill === 'paper_blade'), '紙屑魂的 AI 要會用紙刃');
});

const RUNS2 = 200;
const RUNS2_LOG = 100;
const C2_A = { 讀痕者: 'A_trace_cover_church', 入夢者: 'A_dream_hand_tower', 算籌師: 'A_abacus_cover_tower', 新玩家: 'new_church' };
const C2_B = { 讀痕者: 'B_trace_tea_hand_church', 算籌師: 'B_abacus_forced_cover_tower', 入夢者: 'B_dream_tea_cover_church' };
const BOSS_WIN = 0.9; const BOSS_FELL = 0.33; const BOSS_NOOMEN = 0.6;
const swap = (st, p) => ({ ...st, party: [st.party[0], ...p.map((id) => ({ id, hp: null, sp: null }))] });
const bossOf = (pair) => (pair.includes('herb') ? 'enc_p3c2_boss_h' : 'enc_p3c2_boss');

function measureCh2(engine, data, states2, policies) {
  const all = { ...policies, noItemNoOmen: engine.makeSmartPolicy({ useItems: false, useOmen: false, focusAdds: true }) };

  const m = (enc, st, { boss = false, log = true } = {}) => {
    const by = {};
    const plan = { smart: RUNS2, ...(boss ? { noItemNoOmen: RUNS2 } : {}), ...(log && LOG ? { basic: RUNS2_LOG, mash: RUNS2_LOG } : {}) };
    for (const [name, runs] of Object.entries(plan)) {
      let win = 0; let fell = 0;
      for (let seed = 1; seed <= runs; seed++) {
        const r = engine.simulate(enc, st, data, seed, all[name]);
        if (r.outcome === 'victory') win++;
        if (r.battle.units.some((u) => u.side === 'party' && !u.alive)) fell++;
      }
      by[name] = { win: win / runs, fell: fell / runs };
    }
    return by;
  };
  const any = (route) => states2.enc_p3c2_boss?.[route] ?? states2.enc_p3c2_boss_h?.[route];
  const res = { actual: {}, cellar: {}, cellarB: {}, boss: {}, states2 };
  for (const enc of ['enc_p3c2_cellar', 'enc_p3c2_cellar_b', 'enc_p3c2_boss', 'enc_p3c2_boss_h']) {
    for (const [route, st] of Object.entries(states2[enc] ?? {})) res.actual[`${enc}｜${route}`] = { enc, route, party: st.party.map((x) => x.id), by: m(enc, st, { boss: /boss/.test(enc), log: false }) };
  }
  for (const [label, route] of Object.entries(C2_A)) {
    const st = states2.enc_p3c2_cellar?.[route]; const sb = any(route);
    res.cellar[label] = st ? Object.fromEntries(PAIRS.map((p) => [p.join('+'), m('enc_p3c2_cellar', swap(st, p))])) : null;
    res.boss[label] = sb ? Object.fromEntries(PAIRS.map((p) => [p.join('+'), { enc: bossOf(p), by: m(bossOf(p), swap(sb, p), { boss: true }) }])) : null;
  }

  for (const [label, route] of Object.entries(C2_B)) {
    const st = states2.enc_p3c2_cellar_b?.[route];
    res.cellarB[label] = st ? Object.fromEntries(PAIRS.map((p) => [p.join('+'), m('enc_p3c2_cellar_b', swap(st, p))])) : null;
  }
  return res;
}

test('第二章：每條路線都打到樓梯口（路線 A enc_p3c2_cellar、路線 B 的 enc_p3c2_cellar_b）與 Boss（有老賀伯開 _h），隊伍是主角加兩名隊友', () => {
  const s = st2.states2;
  for (const r of ['A_trace_cover_church', 'A_dream_cover_church', 'A_dream_hand_tower', 'A_abacus_cover_tower', 'A_abacus_hand_church', 'new_church', 'new_tower']) assert.ok(s.enc_p3c2_cellar?.[r], `${r} 沒有打到 enc_p3c2_cellar`);
  for (const r of Object.values(C2_B)) assert.ok(s.enc_p3c2_cellar_b?.[r], `${r} 沒有打到 enc_p3c2_cellar_b`);
  const bosses = { ...(s.enc_p3c2_boss ?? {}), ...(s.enc_p3c2_boss_h ?? {}) };
  assert.equal(Object.keys(bosses).length, 10, '十條路線都要打到 Boss');
  for (const [enc, by] of Object.entries({ enc_p3c2_boss: s.enc_p3c2_boss ?? {}, enc_p3c2_boss_h: s.enc_p3c2_boss_h ?? {} })) {
    for (const [r, st] of Object.entries(by)) {
      assert.equal(st.party.length, 3, r);
      assert.equal(st.party.some((m) => m.id === 'herb'), enc === 'enc_p3c2_boss_h', `${r}：${enc} 和隊伍（${st.party.map((m) => m.id)}）不一致`);
    }
  }
  assert.ok(Object.keys(s.enc_p3c2_boss_h ?? {}).length > 0 && Object.keys(s.enc_p3c2_boss ?? {}).length > 0, '兩種 Boss 版本都要有路線實際打到');
  const { bundle: data } = loadBundleSync();
  const enc = (id) => data.encounters.find((e) => e.id === id);
  assert.equal(enc('enc_p3c2_cellar').can_flee, true);
  assert.equal(enc('enc_p3c2_cellar_b').can_flee, false, '路線 B 的暖身戰 can_flee 要是 false');
  assert.deepEqual(enc('enc_p3c2_cellar_b').enemies, enc('enc_p3c2_cellar').enemies);
});

test(`第二章地窖樓梯口：實際存檔與四種存檔 × 6 種隊友組合，勝率 ≥ ${MIN_WIN * 100}%、有人倒下 ≤ ${MAX_FELL * 100}%（smart，各 ${RUNS2} 場）`, (t) => {
  for (const [k, v] of Object.entries(st2.actual).filter(([, v]) => v.enc === 'enc_p3c2_cellar')) {
    diag(`實際 ${k}（${v.party.join('＋')}）：${line(v.by)}`);
    assert.ok(v.by.smart.win >= MIN_WIN && v.by.smart.fell <= MAX_FELL, `${k}：${line(v.by)}`);
  }
  for (const [label, row] of Object.entries(st2.cellar)) {
    assert.ok(row, `${label} 沒有打到樓梯口`);
    for (const [pair, by] of Object.entries(row)) {
      diag(`${label}＋${pair}：${line(by)}`);
      assert.ok(by.smart.win >= MIN_WIN, `${label}＋${pair} 勝率 ${pct(by.smart.win)}`);
      assert.ok(by.smart.fell <= MAX_FELL, `${label}＋${pair} 有人倒下 ${pct(by.smart.fell)}`);
    }
  }
});

test(`第二章路線 B 的暖身戰（can_flee: false）：三條路線 B × 6 種組合，勝率 ≥ ${MIN_WIN * 100}%、有人倒下 ≤ ${MAX_FELL * 100}%（smart，各 ${RUNS2} 場）`, (t) => {
  for (const [label, row] of Object.entries(st2.cellarB)) {
    assert.ok(row, `${label}（路線 B）沒有打到暖身戰`);
    for (const [pair, by] of Object.entries(row)) {
      diag(`${label}（路線 B）＋${pair}：${line(by)}`);
      assert.ok(by.smart.win >= MIN_WIN, `${label}＋${pair} 勝率 ${pct(by.smart.win)}`);
      assert.ok(by.smart.fell <= MAX_FELL, `${label}＋${pair} 有人倒下 ${pct(by.smart.fell)}`);
    }
  }
});

test(`第二章 Boss（簽契人）：十條路線的實際存檔與四種存檔 × 6 種隊友組合（有老賀伯開 _h），smart 勝率 ≥ ${BOSS_WIN * 100}%、有人倒下 ≤ ${BOSS_FELL * 100}%，道具與預兆都不用 ≥ ${BOSS_NOOMEN * 100}%（各 ${RUNS2} 場）`, (t) => {
  let worst = null;
  const check = (label, enc, by) => {
    diag(`${label}（${enc}）：${line(by)}`);
    if (!worst || by.smart.fell > worst.fell) worst = { label, fell: by.smart.fell };
    assert.ok(by.smart.win >= BOSS_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
    assert.ok(by.smart.fell <= BOSS_FELL, `${label} 有人倒下 ${pct(by.smart.fell)}`);
    assert.ok(by.noItemNoOmen.win >= BOSS_NOOMEN, `${label} 道具與預兆都不用的勝率 ${pct(by.noItemNoOmen.win)}`);
  };
  for (const [k, v] of Object.entries(st2.actual).filter(([, v]) => /boss/.test(v.enc))) check(`實際 ${k}（${v.party.join('＋')}）`, v.enc, v.by);
  for (const [label, row] of Object.entries(st2.boss)) {
    assert.ok(row, `${label} 沒有打到 Boss`);
    assert.ok(row['ada+nara'], `${label} 少了 ada+nara 組合`);
    for (const [pair, { enc, by }] of Object.entries(row)) check(`${label}＋${pair}`, enc, by);
  }
  diag(`倒下比例最高：${worst.label} ${pct(worst.fell)}`);
});

test('簽契人的技能（結構斷言：數值改掉要重量平衡）：【簽字】傷害＋速度下降、【按手】禁聲、【撒紙】召喚紙屑魂最多 2 隻；_h 比較弱；AI 都會用', () => {
  const { bundle: data } = loadBundleSync();
  const sk = (id) => data.skills.find((x) => x.id === id);
  const en = (id) => data.enemies.find((x) => x.id === id);
  const sign = sk('sign_name');
  assert.ok(sign.effects.some((e) => e.type === 'damage' && e.power >= 100), '簽字要有單體傷害');
  assert.ok(sign.effects.some((e) => e.type === 'debuff' && e.stat === 'spd' && e.pct > 0 && e.turns > 0), '簽字要附帶速度下降');
  assert.equal(sign.target, 'enemy');
  for (const id of ['press_hand', 'press_hand_h']) {
    const s = sk(id);
    assert.equal(s.target, 'enemy', `${id} 是單體`);
    assert.ok(s.effects.some((e) => e.type === 'status' && e.status === 'silence' && e.chance > 0 && e.turns > 0), `${id} 要有禁聲機率`);
  }
  const ch = (id) => sk(id).effects.find((e) => e.status === 'silence').chance;
  assert.ok(ch('press_hand_h') < ch('press_hand'), '_h 的禁聲機率要比較低');

  assert.ok(ch('press_hand') >= 60 && ch('press_hand') <= 80, `按手的禁聲機率 ${ch('press_hand')} 要在 60～80`);
  assert.ok(ch('press_hand_h') >= 30 && ch('press_hand_h') <= 50, `_h 按手的禁聲機率 ${ch('press_hand_h')} 要在 30～50`);
  for (const id of ['press_hand', 'press_hand_h']) assert.equal(sk(id).effects.find((e) => e.status === 'silence').turns, 2, `${id} 的禁聲 2 回合`);
  const sc = sk('scatter_slips');
  assert.deepEqual(sc.effects, [{ type: 'summon', enemy: 'paper_wisp', max: 2 }]);
  const clerk = en('ledger_clerk'); const h = en('ledger_clerk_h');
  assert.ok(h.stats.hp < clerk.stats.hp && h.stats.atk < clerk.stats.atk, '_h 的生命、攻擊要比較低');
  for (const [e, press] of [[clerk, 'press_hand'], [h, 'press_hand_h']]) {
    assert.ok(e.ai.some((r) => r.skill === 'sign_name') && e.ai.some((r) => r.skill === press), `${e.id} 的 AI 要會簽字、按手`);
    const summon = (e.phases ?? []).flatMap((p) => p.add_ai).find((r) => r.skill === 'scatter_slips');
    assert.ok(summon, `${e.id} 第二階段要會撒紙`);
    assert.equal(summon.if?.allies_lte, 1, `${e.id} 撒紙的條件要是 allies_lte 1（含自己；0 永遠不成立，2 以上會讓紙屑魂一直補）`);
    assert.ok(e.skills.includes('scatter_slips') && e.skills.includes(press) && e.skills.includes('sign_name'));
  }
  const enc = (id) => data.encounters.find((e) => e.id === id);
  assert.deepEqual(enc('enc_p3c2_boss').enemies, ['ledger_clerk', 'ink_acolyte']);
  assert.deepEqual(enc('enc_p3c2_boss_h').enemies, ['ledger_clerk_h']);
  for (const id of ['enc_p3c2_boss', 'enc_p3c2_boss_h']) assert.equal(enc(id).can_flee, false);
  const acolyte = en('ink_acolyte');
  assert.deepEqual(acolyte.drops, [{ item: 'ink_drop', chance: 30 }]);
  assert.ok(acolyte.ai.some((r) => r.skill === 'chorus'), '墨衣信徒要會【齊聲】');
});
