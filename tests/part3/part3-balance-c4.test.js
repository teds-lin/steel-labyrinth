// 自動產生的檔案，不要直接修改。
import { runPart3Sim, designContext, ROUTES, p3c4BossOf, loadEngine } from '../lib/part3-replay.js';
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
const RUNS_STACKS = 50;
const RUNS_ACTUAL = 60;
const RUNS_LOG = 100;
const RUNS_BIND = 60;
const MIN_WIN = 0.98; const MAX_FELL = 0.2;
const BOSS_WIN = 0.9; const BOSS_FELL = 0.33; const BOSS_NOOMEN = 0.6; const RANK5_WIN = 0.6;
const MAX_BOUND_T = 0.7; const MAX_BOUND_ALL = 0.82; const MAX_BOUND_NOOMEN = 0.85; const MAX_BOUND_MASH = 0.85; const MIN_MASH_MID = 4;
const PAIRS = [['ada', 'nara'], ['ada', 'marlo'], ['ada', 'herb'], ['marlo', 'nara'], ['herb', 'nara'], ['marlo', 'herb'], ['ada', 'theo'], ['marlo', 'theo'], ['herb', 'theo'], ['nara', 'theo']];
const CASES = { 讀痕者: 'A_trace_cover_church', 入夢者: 'A_dream_cover_church', 算籌師: 'A_abacus_cover_tower' };
const swap = (st, p) => ({ ...st, party: [st.party[0], ...p.map((id) => ({ id, hp: null, sp: null }))] });
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const line = (by) => Object.entries(by).map(([n, v]) => `${n} ${pct(v.win)}／${pct(v.fell)}${v.bound !== undefined ? `（定住 ${pct(v.bound)}）` : ''}`).join('；');
const isBoss = (id) => /^name_eraser/.test(id);

export function numberProblems(d) {
  const out = [];
  const en = (id) => d.enemies.find((x) => x.id === id)?.stats ?? {};
  const eff = (id, pred) => d.skills.find((x) => x.id === id)?.effects.find(pred);
  const range = (label, v, lo, hi) => { if (!(v >= lo && v <= hi)) out.push(`${label} ${v} 要在 ${lo}～${hi}`); };
  range('褪名人 hp', en('name_eraser').hp, 260, 300);
  range('褪名人 atk', en('name_eraser').atk, 11, 13);
  range('褪名人 will', en('name_eraser').will, 18, 26);
  range('褪名人 def', en('name_eraser').def, 8, 10);
  range('_h 的褪名人 hp', en('name_eraser_h').hp, 190, 230);
  range('_h 的褪名人 atk', en('name_eraser_h').atk, 9, 11);
  range('_h 的褪名人 will', en('name_eraser_h').will, 18, 26);
  range('_h 的褪名人 def', en('name_eraser_h').def, 7, 9);
  range('_t 的褪名人 hp', en('name_eraser_t').hp, 282, 300);
  range('_t 的褪名人 atk', en('name_eraser_t').atk, 11, 13);
  range('_t 的褪名人 will', en('name_eraser_t').will, 44, 50);
  range('_t 的褪名人 def', en('name_eraser_t').def, 9, 11);

  const sumTurn = (id) => JSON.stringify(d.enemies.find((x) => x.id === id)?.ai.find((r) => r.skill === 'scatter_slips')?.if ?? {}).match(/"turn_gte":(\d+)/)?.[1];
  for (const [id, t] of [['name_eraser', '3'], ['name_eraser_h', '4'], ['name_eraser_t', '4']]) if (sumTurn(id) !== t) out.push(`${id} 撒紙的 turn_gte ${sumTurn(id)} 要是 ${t}`);
  range('【劃名】power', eff('strike_name', (e) => e.type === 'damage')?.power, 80, 100);
  range('【劃名】的禁聲機率', eff('strike_name', (e) => e.type === 'status' && e.status === 'silence')?.chance, 30, 50);
  range('【吞字】的攻擊下降', eff('swallow_words', (e) => e.type === 'debuff' && e.stat === 'atk')?.pct, 15, 25);
  range('【異變】的攻擊上升', eff('ink_change', (e) => e.type === 'buff' && e.stat === 'atk')?.pct, 20, 30);
  range('【異變】的防禦上升', eff('ink_change', (e) => e.type === 'buff' && e.stat === 'def')?.pct, 15, 25);
  return out;
}

let out; let data; let states; let res; let engine;

before(async () => {
  out = join(here, 'web', 'data');
  states = {};
  await runPart3Sim(out, { ...designContext(), onBattle: (route, encId, st) => {
    if (/^enc_p3c4_/.test(encId)) { states[encId] ??= {}; states[encId][route] ??= structuredClone(st); }
  } });
  engine = await loadEngine(pub);
  ({ bundle: data } = engine.loadBundle(out));
  const smart = engine.makeSmartPolicy({ useItems: false, focusAdds: true });
  const hasS = (u, k) => (u.status?.[k] ?? 0) > 0;
  const pol = {
    smart,
    noItemNoOmen: engine.makeSmartPolicy({ useItems: false, useOmen: false, focusAdds: true }),
    basic: engine.basicPolicy, mash: engine.mashPolicy,

    bindAll: (b, cmds, d) => {
      const actor = b.units.find((u) => u.uid === cmds.actor);
      const boss = b.units.find((u) => u.side === 'enemy' && u.alive && isBoss(u.id));
      if (boss && !hasS(boss, 'bind') && (actor.id === 'hero' || actor.id === 'theo')) {
        for (const sk of ['shadow_bind', 'stop_hand']) if (cmds.skills.some((x) => x.id === sk && x.usable)) return { type: 'skill', skill: sk, target: boss.uid };
      }
      return smart(b, cmds, d);
    },

    bindMash: (b, cmds, d) => {
      const actor = b.units.find((u) => u.uid === cmds.actor);
      const boss = b.units.find((u) => u.side === 'enemy' && u.alive && isBoss(u.id));
      if (boss && !hasS(boss, 'bind') && (actor.id === 'hero' || actor.id === 'theo')) {
        for (const sk of ['shadow_bind', 'stop_hand']) if (cmds.skills.some((x) => x.id === sk && x.usable)) return { type: 'skill', skill: sk, target: boss.uid };
      }
      return engine.mashPolicy(b, cmds, d);
    },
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
      by[name] = { win: win / runs, fell: fell / runs, ...(isBoss(data.encounters.find((e) => e.id === enc).enemies[0]) ? { bound: skip / Math.max(1, skip + act) } : {}) };
    }
    return by;
  };
  const bossPlan = ['smart', 'noItemNoOmen', ...(LOG ? ['basic', 'mash'] : [])];
  res = { actual: {}, stacks: {}, boss: {}, bind: {}, rank5: {} };
  for (const enc of ['enc_p3c4_stacks', 'enc_p3c4_boss', 'enc_p3c4_boss_h', 'enc_p3c4_boss_t']) {
    for (const [route, st] of Object.entries(states[enc] ?? {})) res.actual[`${enc}｜${route}`] = { enc, route, party: st.party.map((x) => x.id), collapse: st.collapse ?? 0, by: m(enc, st, RUNS_ACTUAL, enc === 'enc_p3c4_stacks' ? ['smart', ...(LOG ? ['basic', 'mash'] : [])] : bossPlan) };
  }
  const bossStates = { ...(states.enc_p3c4_boss ?? {}), ...(states.enc_p3c4_boss_h ?? {}), ...(states.enc_p3c4_boss_t ?? {}) };
  for (const [label, route] of Object.entries(CASES)) {
    const ss = states.enc_p3c4_stacks?.[route]; const sb = bossStates[route];
    res.stacks[label] = ss ? Object.fromEntries(PAIRS.map((p) => [p.join('+'), m('enc_p3c4_stacks', swap(ss, p), RUNS_STACKS, ['smart'])])) : null;
    res.boss[label] = sb ? Object.fromEntries(PAIRS.map((p) => { const enc = p3c4BossOf(p.join('+')); return [p.join('+'), { enc, by: m(enc, swap(sb, p), RUNS, bossPlan) }]; })) : null;

    res.bind[label] = sb ? Object.fromEntries(PAIRS.filter((p) => p.includes('theo')).map((p) => { const enc = p3c4BossOf(p.join('+')); return [p.join('+'), { enc, by: m(enc, swap(sb, p), RUNS_BIND, ['smart', 'bindAll', 'mash', 'bindMash']) }]; })) : null;

    if (sb) {
      const lin = sb.lineage;
      const st5 = { ...structuredClone(swap(sb, ['ada', 'nara'])), lineage: { ...lin, rank: 5, learned: lin.learned.map((x) => (x.to === 4 ? { ...x, to: 5 } : x)) }, promotions: (sb.promotions ?? []).filter((p) => p.rank !== 4) };
      res.rank5[label] = { lineage: st5.lineage, by: m('enc_p3c4_boss', st5, RUNS_BIND, ['smart']) };
    }
  }
});

test('第四章：十條路線都打到鐵門外與 Boss（基準、_h、_t 依隊伍），隊伍是主角加兩名隊友；三條譜系、新玩家、路線 B、硬喝、含西奧、含老賀伯都有', () => {
  const w = states.enc_p3c4_stacks ?? {};
  for (const r of ROUTES) assert.ok(w[r.id], `${r.id} 沒有打到 enc_p3c4_stacks`);
  for (const st of Object.values(w)) assert.equal(st.lineage.rank, 5, '鐵門外是晉升前（主角階 5）');
  const bosses = { ...(states.enc_p3c4_boss ?? {}), ...(states.enc_p3c4_boss_h ?? {}), ...(states.enc_p3c4_boss_t ?? {}) };
  assert.equal(Object.keys(bosses).length, ROUTES.length, '十條路線都要打到 Boss');
  for (const enc of ['enc_p3c4_boss', 'enc_p3c4_boss_h', 'enc_p3c4_boss_t']) {
    assert.ok(Object.keys(states[enc] ?? {}).length > 0, `${enc} 要有路線實際打到`);
    for (const [r, st] of Object.entries(states[enc])) {
      assert.equal(st.party.length, 3, r);
      assert.equal(st.lineage.rank, 4, `${r}：Boss 是晉升後（主角階 4）`);
      assert.equal(p3c4BossOf(st.party.map((x) => x.id).filter((x) => x !== 'hero').join('+')), enc, `${r}：${enc} 和隊伍（${st.party.map((x) => x.id)}）不一致`);
      if (st.flags.p3_theo_held) assert.ok(!st.party.some((x) => x.id === 'theo'), `${r}：p3_theo_held 時 theo 不在隊伍裡`);
    }
  }
  assert.ok(Object.values(bosses).some((st) => st.party.some((x) => x.id === 'theo') && st.party.some((x) => x.id === 'herb')), '要有老賀伯和西奧都在（_t）的路線');
  const lins = new Set(Object.values(bosses).map((st) => st.lineage.id));
  for (const l of ['trace', 'dream', 'abacus']) assert.ok(lins.has(l), `沒有 ${l} 打到 Boss`);
  assert.ok(Object.keys(bosses).some((r) => r.startsWith('new_')) && Object.keys(bosses).some((r) => r.startsWith('B_')), '新玩家與路線 B 都要打到 Boss');
  assert.ok(Object.values(bosses).some((st) => st.flags.forced_rank4 && st.collapse >= 40), '要有硬喝（崩解 40）的路線打到 Boss');
});

test(`第四章鐵門外：實際存檔與三條譜系 × 10 種組合，勝率 ≥ ${MIN_WIN * 100}%、有人倒下 ≤ ${MAX_FELL * 100}%（smart）`, (t) => {
  for (const [k, v] of Object.entries(res.actual).filter(([, v]) => v.enc === 'enc_p3c4_stacks')) {
    diag(`實際 ${k}（${v.party.join('＋')}）：${line(v.by)}`);
    assert.ok(v.by.smart.win >= MIN_WIN && v.by.smart.fell <= MAX_FELL, `${k}：${line(v.by)}`);
  }
  for (const [label, row] of Object.entries(res.stacks)) {
    assert.ok(row, `${label} 沒有打到鐵門外`);
    assert.equal(Object.keys(row).length, 10, `${label} 要有 10 種組合`);
    for (const [pair, by] of Object.entries(row)) {
      diag(`${label}＋${pair}：${line(by)}`);
      assert.ok(by.smart.win >= MIN_WIN, `${label}＋${pair} 勝率 ${pct(by.smart.win)}`);
      assert.ok(by.smart.fell <= MAX_FELL, `${label}＋${pair} 有人倒下 ${pct(by.smart.fell)}`);
    }
  }
});

test(`第四章 Boss（褪名人）：實際存檔與三條譜系 × 10 種組合，smart 勝率 ≥ ${BOSS_WIN * 100}%、有人倒下 ≤ ${BOSS_FELL * 100}%，道具與預兆都不用 ≥ ${BOSS_NOOMEN * 100}%`, (t) => {
  let worst = null;
  const check = (label, enc, by) => {
    diag(`${label}（${enc}）：${line(by)}`);
    if (!worst || by.smart.fell > worst.fell) worst = { label, fell: by.smart.fell };
    assert.ok(by.smart.win >= BOSS_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
    assert.ok(by.smart.fell <= BOSS_FELL, `${label} 有人倒下 ${pct(by.smart.fell)}`);
    assert.ok(by.noItemNoOmen.win >= BOSS_NOOMEN, `${label} 道具與預兆都不用的勝率 ${pct(by.noItemNoOmen.win)}`);
    assert.ok(by.noItemNoOmen.bound <= MAX_BOUND_NOOMEN, `${label} 道具與預兆都不用被定住 ${pct(by.noItemNoOmen.bound)}`);
  };
  for (const [k, v] of Object.entries(res.actual).filter(([, v]) => v.enc !== 'enc_p3c4_stacks')) check(`實際 ${k}（${v.party.join('＋')}，崩解 ${v.collapse}）`, v.enc, v.by);
  for (const [label, row] of Object.entries(res.boss)) {
    assert.ok(row, `${label} 沒有打到 Boss`);
    assert.equal(Object.keys(row).length, 10, `${label} 要有 10 種組合`);
    for (const [pair, { enc, by }] of Object.entries(row)) {
      check(`${label}＋${pair}`, enc, by);

      if (pair.includes('theo')) assert.ok(by.smart.bound <= MAX_BOUND_T, `${label}＋${pair}（Boss 矩陣）被定住 ${pct(by.smart.bound)}`);
    }
  }
  diag(`倒下比例最高：${worst.label} ${pct(worst.fell)}`);
});

test(`第四章 Boss：階 5 打（階 4 沒喝成時）三條譜系 × 艾妲＋娜拉，smart 勝率 ≥ ${RANK5_WIN * 100}%`, (t) => {
  for (const [label, v] of Object.entries(res.rank5)) {
    diag(`${label}（階 ${v.lineage.rank}）＋艾妲＋娜拉：${line(v.by)}`);
    assert.equal(v.lineage.rank, 5);
    assert.ok(v.by.smart.win >= RANK5_WIN, `${label} 階 5 勝率 ${pct(v.by.smart.win)}`);
  }
  assert.equal(Object.keys(res.rank5).length, 3);
});

test(`第四章 Boss 的定身：有西奧在隊上的組合（一律 _t）smart 被定身的回合比例 ≤ ${MAX_BOUND_T * 100}%、定身全開 ≤ ${MAX_BOUND_ALL * 100}%、只會攻擊加上定身全開 ≤ ${MAX_BOUND_MASH * 100}%；只會攻擊加上定身，有人倒下不會變多`, (t) => {
  let mid = 0;
  for (const [label, row] of Object.entries(res.bind)) {
    assert.ok(row, `${label} 沒有打到 Boss`);
    for (const [pair, { enc, by }] of Object.entries(row)) {
      diag(`${label}＋${pair}（${enc}）：${line(by)}`);
      assert.equal(enc, 'enc_p3c4_boss_t', `${label}＋${pair}：有西奧一律開 _t`);
      assert.ok(by.smart.bound <= MAX_BOUND_T, `${label}＋${pair} 被定住 ${pct(by.smart.bound)}`);
      assert.ok(by.bindAll.bound <= MAX_BOUND_ALL, `${label}＋${pair} 定身全開被定住 ${pct(by.bindAll.bound)}`);
      assert.ok(by.bindMash.bound <= MAX_BOUND_MASH, `${label}＋${pair} 只會攻擊加上定身全開被定住 ${pct(by.bindMash.bound)}`);
      if (by.mash.fell >= 0.1 && by.mash.fell <= 0.9) {
        mid++;
        assert.ok(by.bindMash.fell <= by.mash.fell, `${label}＋${pair} 只會攻擊加上定身的有人倒下 ${pct(by.bindMash.fell)}（只會攻擊 ${pct(by.mash.fell)}）`);
      }
    }
  }
  diag(`只會攻擊的有人倒下落在 10～90% 的組合：${mid} 個`);
  assert.ok(mid >= MIN_MASH_MID, `只會攻擊的有人倒下落在 10～90% 的組合只有 ${mid} 個，bindMash 與 mash 的比較快要沒有意義了`);

  for (const [label, row] of Object.entries(res.boss)) diag(`${label}＋艾妲＋娜拉（沒有西奧）被定住：${pct(row['ada+nara'].by.smart.bound)}；老賀伯＋西奧（_t）：${pct(row['herb+theo'].by.smart.bound)}`);
});

test('褪名人的技能（結構斷言：數值改掉要重量平衡）：【劃名】單體傷害＋禁聲、【撒紙】召喚紙屑魂最多 2 隻（allies_lte 1）、第二階段【異變】自身增益與【吞字】全體攻擊下降；_h 比較弱、_t 比較強、不加人', () => {
  const sk = (id) => data.skills.find((x) => x.id === id);
  const en = (id) => data.enemies.find((x) => x.id === id);
  const enc = (id) => data.encounters.find((e) => e.id === id);
  assert.deepEqual(numberProblems(data), [], '褪名人的數值上下限（見檔頭）');
  const strike = sk('strike_name');
  assert.equal(strike.target, 'enemy', '【劃名】是單體');
  assert.ok(strike.effects.some((e) => e.type === 'damage' && e.power > 0), '【劃名】要有傷害');
  assert.ok(strike.effects.some((e) => e.type === 'status' && e.status === 'silence' && e.chance > 0 && e.chance < 100 && e.turns > 0), '【劃名】附帶禁聲機率');
  assert.deepEqual(sk('scatter_slips').effects, [{ type: 'summon', enemy: 'paper_wisp', max: 2 }], '召喚紙屑魂最多 2 隻');
  const change = sk('ink_change');
  assert.equal(change.target, 'self');
  assert.ok(change.effects.length > 0 && change.effects.every((e) => e.type === 'buff' && e.on === undefined && e.pct > 0), '【異變】是自身增益');
  const sw = sk('swallow_words');
  assert.equal(sw.target, 'enemy_all', '【吞字】是我方全體');
  assert.deepEqual(sw.effects.map((e) => `${e.type}:${e.stat}`), ['debuff:atk'], '【吞字】只有攻擊下降');
  const base = en('name_eraser'); const h = en('name_eraser_h'); const tt = en('name_eraser_t');
  for (const e of [base, h, tt]) {
    assert.equal(e.rank, 5, `${e.id} 的階位是 5`);
    assert.equal(e.sprite, 'name_eraser', `${e.id} 的外觀`);
    assert.deepEqual(e.skills, ['attack', 'strike_name', 'scatter_slips', 'ink_change', 'swallow_words'], `${e.id} 的技能`);
    assert.ok(e.ai.some((r) => r.skill === 'strike_name'), `${e.id} 的 AI 要會劃名`);
    const sum = e.ai.find((r) => r.skill === 'scatter_slips');
    assert.ok(sum, `${e.id} 階段 1 就會撒紙`);
    assert.ok(JSON.stringify(sum.if).includes('"allies_lte":1') && JSON.stringify(sum.if).includes('turn_gte'), `${e.id} 撒紙的條件（只剩自己、行動過幾次）`);
    assert.ok(!e.ai.some((r) => ['ink_change', 'swallow_words'].includes(r.skill)), `${e.id} 一開始不異變、不吞字`);
    assert.equal(e.phases.length, 1);
    assert.equal(e.phases[0].hp_lte_pct, 50);
    assert.equal(e.phases[0].dialogue, 'dlg_p3c4_boss_phase2');
    assert.deepEqual(e.phases[0].add_ai.map((r) => r.skill).sort(), ['ink_change', 'swallow_words']);
  }
  assert.ok(h.stats.hp < base.stats.hp && h.stats.atk < base.stats.atk && h.stats.def <= base.stats.def, '_h 的生命、攻擊要比較低');
  assert.ok(tt.stats.hp > base.stats.hp && tt.stats.atk >= base.stats.atk && tt.stats.def >= base.stats.def && tt.stats.will > base.stats.will, '_t 的數值要比較強（生命、意志更高，攻擊、防禦不低於基準版）');
  assert.deepEqual(enc('enc_p3c4_boss').enemies, ['name_eraser', 'ink_acolyte']);
  assert.deepEqual(enc('enc_p3c4_boss_h').enemies, ['name_eraser_h']);
  assert.deepEqual(enc('enc_p3c4_boss_t').enemies, ['name_eraser_t'], '_t 只有 name_eraser_t');
  for (const id of ['enc_p3c4_boss', 'enc_p3c4_boss_h', 'enc_p3c4_boss_t']) {
    assert.equal(enc(id).can_flee, false);
    assert.ok(enc(id).enemies.length <= 3, `${id} 初始最多 3 人`);
    assert.ok(enc(id).enemies.filter((x) => x !== 'paper_wisp').length + 2 <= 4, `${id} 含召喚最多 4 人`);
    assert.equal(enc(id).on_win.dialogue, 'dlg_p3c4_boss_after');
  }

  assert.deepEqual(enc('enc_p3c4_stacks').enemies, ['paper_wisp', 'paper_wisp', 'ink_acolyte']);
  assert.equal(enc('enc_p3c4_stacks').can_flee, true);
});

for (const [label, mutate, re] of [
  ['褪名人 hp 加到 320', (d) => { d.enemies.find((x) => x.id === 'name_eraser').stats.hp = 320; }, /褪名人 hp 320/],
  ['褪名人 atk 加到 14', (d) => { d.enemies.find((x) => x.id === 'name_eraser').stats.atk = 14; }, /褪名人 atk 14/],
  ['_h 的褪名人 atk 加到 12', (d) => { d.enemies.find((x) => x.id === 'name_eraser_h').stats.atk = 12; }, /_h 的褪名人 atk 12/],
  ['_h 的褪名人意志拉到 30', (d) => { d.enemies.find((x) => x.id === 'name_eraser_h').stats.will = 30; }, /_h 的褪名人 will 30/],
  ['_t 的褪名人意志拉到 60', (d) => { d.enemies.find((x) => x.id === 'name_eraser_t').stats.will = 60; }, /_t 的褪名人 will 60/],
  ['_t 的褪名人意志壓到 22', (d) => { d.enemies.find((x) => x.id === 'name_eraser_t').stats.will = 22; }, /_t 的褪名人 will 22/],
  ['_t 的褪名人意志壓到 42', (d) => { d.enemies.find((x) => x.id === 'name_eraser_t').stats.will = 42; }, /_t 的褪名人 will 42/],
  ['_t 的褪名人防禦加到 12', (d) => { d.enemies.find((x) => x.id === 'name_eraser_t').stats.def = 12; }, /_t 的褪名人 def 12/],
  ['_t 提早撒紙（turn_gte 3）', (d) => { JSON.stringify(1); d.enemies.find((x) => x.id === 'name_eraser_t').ai.find((r) => r.skill === 'scatter_slips').if.all[0].turn_gte = 3; }, /name_eraser_t 撒紙的 turn_gte 3/],
  ['【劃名】power 加到 110', (d) => { d.skills.find((x) => x.id === 'strike_name').effects[0].power = 110; }, /【劃名】power 110/],
  ['【劃名】的禁聲加到 75%', (d) => { d.skills.find((x) => x.id === 'strike_name').effects[1].chance = 75; }, /【劃名】的禁聲機率 75/],
  ['【吞字】加到 30%', (d) => { d.skills.find((x) => x.id === 'swallow_words').effects[0].pct = 30; }, /【吞字】的攻擊下降 30/],
]) {
  test(`破壞實驗（第四章平衡）：${label} → 數值的上下限擋得下`, () => {
    const d = structuredClone(data);
    mutate(d);
    assert.match(numberProblems(d).join('\n'), re);
  });
}
