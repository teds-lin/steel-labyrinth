// 自動產生的檔案，不要直接修改。
import { runPart3Sim, designContext, ROUTES, loadEngine } from '../lib/part3-replay.js';
import { test, beforeAll as before, afterAll as after, vi } from 'vitest';
vi.setConfig({ testTimeout: 900_000, hookTimeout: 900_000 });
const diag = (m) => { if (process.env.P3_BAL_LOG === '1') console.log(m); };
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const pub = here;
const LOG = process.env.P3_BAL_LOG === '1';
const RUNS = 150;
const RUNS_ACTUAL = 100;
const RUNS_LOG = 100;
const MIN_WIN = 0.98; const MAX_FELL = 0.2;
const BOSS_WIN = 0.9; const BOSS_FELL = 0.33; const BOSS_NOOMEN = 0.6;
const PAIRS = [['ada', 'nara'], ['ada', 'marlo'], ['ada', 'herb'], ['marlo', 'nara'], ['herb', 'nara'], ['marlo', 'herb']];
const WEAKEST = 'ada+herb';
const CASES = { 讀痕者: 'A_trace_cover_church', 入夢者: 'A_dream_hand_tower', 算籌師: 'A_abacus_cover_tower' };
const swap = (st, p) => ({ ...st, party: [st.party[0], ...p.map((id) => ({ id, hp: null, sp: null }))] });
const bossOf = (pair) => (pair.includes('herb') ? 'enc_p3c3_boss_h' : 'enc_p3c3_boss');
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const line = (by) => Object.entries(by).map(([n, v]) => `${n} ${pct(v.win)}／${pct(v.fell)}`).join('；');

export function numberProblems(d) {
  const out = [];
  const pw = (id) => d.skills.find((x) => x.id === id)?.effects.find((e) => e.type === 'damage')?.power;
  const atk = (id) => d.enemies.find((x) => x.id === id)?.stats.atk;
  if (!(pw('splash_ink') >= 35 && pw('splash_ink') <= 42)) out.push(`潑墨 power ${pw('splash_ink')} 要在 35～42`);
  if (!(pw('splash_ink_h') >= 25 && pw('splash_ink_h') <= 32)) out.push(`_h 的潑墨 power ${pw('splash_ink_h')} 要在 25～32`);
  if (!(atk('ink_deacon') >= 13 && atk('ink_deacon') <= 15)) out.push(`執事 atk ${atk('ink_deacon')} 要在 13～15`);
  if (!(atk('ink_deacon_h') >= 11 && atk('ink_deacon_h') <= 13)) out.push(`_h 的執事 atk ${atk('ink_deacon_h')} 要在 11～13`);

  const dp = (id) => d.skills.find((x) => x.id === id)?.effects.find((e) => e.type === 'debuff' && e.stat === 'atk')?.pct;
  const tide = (stat) => d.skills.find((x) => x.id === 'high_tide')?.effects.find((e) => e.type === 'buff' && e.stat === stat)?.pct;
  if (!(dp('splash_ink') >= 15 && dp('splash_ink') <= 20)) out.push(`splash_ink 的降攻 ${dp('splash_ink')}% 要在 15～20`);
  if (!(dp('splash_ink_h') >= 10 && dp('splash_ink_h') <= 15)) out.push(`splash_ink_h 的降攻 ${dp('splash_ink_h')}% 要在 10～15`);
  if (!(tide('atk') >= 20 && tide('atk') <= 30)) out.push(`high_tide 的增攻 ${tide('atk')}% 要在 20～30`);
  if (!(tide('def') >= 10 && tide('def') <= 20)) out.push(`漲潮的防禦上升 ${tide('def')}% 要在 10～20`);
  return out;
}

let out; let data; let states; let res;

before(async () => {
  out = join(here, 'web', 'data');
  states = {};
  await runPart3Sim(out, { ...designContext(), onBattle: (route, encId, st) => {
    if (/^enc_p3c3_/.test(encId)) { states[encId] ??= {}; states[encId][route] ??= structuredClone(st); }
  } });
  const engine = await loadEngine(pub);
  ({ bundle: data } = engine.loadBundle(out));
  const pol = {
    smart: engine.makeSmartPolicy({ useItems: false, focusAdds: true }),
    noItemNoOmen: engine.makeSmartPolicy({ useItems: false, useOmen: false, focusAdds: true }),
    basic: engine.basicPolicy, mash: engine.mashPolicy,
  };
  const m = (enc, st, runs, boss) => {
    const plan = { smart: runs, ...(boss ? { noItemNoOmen: runs } : {}), ...(LOG ? { basic: RUNS_LOG, mash: RUNS_LOG } : {}) };
    const by = {};
    for (const [name, n] of Object.entries(plan)) {
      let win = 0; let fell = 0;
      for (let seed = 1; seed <= n; seed++) {
        const r = engine.simulate(enc, st, data, seed, pol[name]);
        if (r.outcome === 'victory') win++;
        if (r.battle.units.some((u) => u.side === 'party' && !u.alive)) fell++;
      }
      by[name] = { win: win / n, fell: fell / n };
    }
    return by;
  };
  res = { actual: {}, water: {}, boss: {} };
  for (const enc of ['enc_p3c3_waterway', 'enc_p3c3_boss', 'enc_p3c3_boss_h']) {
    for (const [route, st] of Object.entries(states[enc] ?? {})) res.actual[`${enc}｜${route}`] = { enc, route, party: st.party.map((x) => x.id), by: m(enc, st, RUNS_ACTUAL, enc !== 'enc_p3c3_waterway') };
  }
  for (const [label, route] of Object.entries(CASES)) {
    const sw = states.enc_p3c3_waterway?.[route]; const sb = states.enc_p3c3_boss?.[route] ?? states.enc_p3c3_boss_h?.[route];
    res.water[label] = sw ? Object.fromEntries(PAIRS.map((p) => [p.join('+'), m('enc_p3c3_waterway', swap(sw, p), RUNS, false)])) : null;
    res.boss[label] = sb ? Object.fromEntries(PAIRS.map((p) => [p.join('+'), { enc: bossOf(p), by: m(bossOf(p), swap(sb, p), RUNS, true) }])) : null;
  }
});

test('第三章：十條路線都打到柵門外與 Boss（有老賀伯開 _h），隊伍是主角加兩名隊友；三條譜系、新玩家、路線 B 都有', () => {
  const w = states.enc_p3c3_waterway ?? {};
  for (const r of ROUTES) assert.ok(w[r.id], `${r.id} 沒有打到 enc_p3c3_waterway`);
  const bosses = { ...(states.enc_p3c3_boss ?? {}), ...(states.enc_p3c3_boss_h ?? {}) };
  assert.equal(Object.keys(bosses).length, ROUTES.length, '十條路線都要打到 Boss');
  for (const [enc, by] of Object.entries({ enc_p3c3_boss: states.enc_p3c3_boss ?? {}, enc_p3c3_boss_h: states.enc_p3c3_boss_h ?? {} })) {
    for (const [r, st] of Object.entries(by)) {
      assert.equal(st.party.length, 3, r);
      assert.equal(st.party.some((x) => x.id === 'herb'), enc === 'enc_p3c3_boss_h', `${r}：${enc} 和隊伍（${st.party.map((x) => x.id)}）不一致`);
      assert.ok(!st.party.some((x) => x.id === 'theo'), `${r}：theo 不在隊伍裡`);
    }
  }
  assert.ok(Object.keys(states.enc_p3c3_boss_h ?? {}).length > 0 && Object.keys(states.enc_p3c3_boss ?? {}).length > 0, '兩種 Boss 版本都要有路線實際打到');
  const lins = new Set(Object.values(bosses).map((st) => st.lineage.id));
  for (const l of ['trace', 'dream', 'abacus']) assert.ok(lins.has(l), `沒有 ${l} 打到 Boss`);
  assert.ok(Object.keys(bosses).some((r) => r.startsWith('new_')) && Object.keys(bosses).some((r) => r.startsWith('B_')), '新玩家與路線 B 都要打到 Boss');
});

test(`第三章柵門外：實際存檔與三條譜系 × 6 種組合（含最弱的${WEAKEST}），勝率 ≥ ${MIN_WIN * 100}%、有人倒下 ≤ ${MAX_FELL * 100}%（smart）`, (t) => {
  for (const [k, v] of Object.entries(res.actual).filter(([, v]) => v.enc === 'enc_p3c3_waterway')) {
    diag(`實際 ${k}（${v.party.join('＋')}）：${line(v.by)}`);
    assert.ok(v.by.smart.win >= MIN_WIN && v.by.smart.fell <= MAX_FELL, `${k}：${line(v.by)}`);
  }
  for (const [label, row] of Object.entries(res.water)) {
    assert.ok(row, `${label} 沒有打到柵門外`);
    assert.ok(row[WEAKEST], `${label} 少了最弱的組合`);
    for (const [pair, by] of Object.entries(row)) {
      diag(`${label}＋${pair}：${line(by)}`);
      assert.ok(by.smart.win >= MIN_WIN, `${label}＋${pair} 勝率 ${pct(by.smart.win)}`);
      assert.ok(by.smart.fell <= MAX_FELL, `${label}＋${pair} 有人倒下 ${pct(by.smart.fell)}`);
    }
  }
});

test(`第三章 Boss（墨衣執事）：實際存檔與三條譜系 × 6 種組合（有老賀伯開 _h），smart 勝率 ≥ ${BOSS_WIN * 100}%、有人倒下 ≤ ${BOSS_FELL * 100}%，道具與預兆都不用 ≥ ${BOSS_NOOMEN * 100}%`, (t) => {
  let worst = null;
  const check = (label, enc, by) => {
    diag(`${label}（${enc}）：${line(by)}`);
    if (!worst || by.smart.fell > worst.fell) worst = { label, fell: by.smart.fell };
    assert.ok(by.smart.win >= BOSS_WIN, `${label} 勝率 ${pct(by.smart.win)}`);
    assert.ok(by.smart.fell <= BOSS_FELL, `${label} 有人倒下 ${pct(by.smart.fell)}`);
    assert.ok(by.noItemNoOmen.win >= BOSS_NOOMEN, `${label} 道具與預兆都不用的勝率 ${pct(by.noItemNoOmen.win)}`);
  };
  for (const [k, v] of Object.entries(res.actual).filter(([, v]) => v.enc !== 'enc_p3c3_waterway')) check(`實際 ${k}（${v.party.join('＋')}）`, v.enc, v.by);
  for (const [label, row] of Object.entries(res.boss)) {
    assert.ok(row, `${label} 沒有打到 Boss`);
    assert.ok(row['ada+nara'] && row[WEAKEST], `${label} 少了 ada+nara 或最弱的組合`);
    for (const [pair, { enc, by }] of Object.entries(row)) check(`${label}＋${pair}`, enc, by);
  }
  diag(`倒下比例最高：${worst.label} ${pct(worst.fell)}`);
});

test('墨衣執事的技能（結構斷言：數值改掉要重量平衡）：【潑墨】全體傷害與降攻、【漲潮】turn_gte＋自身增益、【招手】第二階段召喚 ink_acolyte 最多 2 隻；_h 比較弱', () => {
  const sk = (id) => data.skills.find((x) => x.id === id);
  const en = (id) => data.enemies.find((x) => x.id === id);
  const enc = (id) => data.encounters.find((e) => e.id === id);

  for (const id of ['splash_ink', 'splash_ink_h']) {
    const s = sk(id);
    assert.equal(s.target, 'enemy_all', `${id} 是全體`);
    assert.ok(s.effects.some((e) => e.type === 'damage' && e.power > 0), `${id} 要有傷害`);
    assert.ok(s.effects.some((e) => e.type === 'debuff' && e.stat === 'atk' && e.pct > 0 && e.turns > 0), `${id} 要附帶攻擊下降`);
  }
  const pw = (id) => sk(id).effects.find((e) => e.type === 'damage').power;
  const dp = (id) => sk(id).effects.find((e) => e.type === 'debuff').pct;
  assert.deepEqual(numberProblems(data), [], '潑墨與執事攻擊的上下限（見檔頭的敏感度）');
  assert.ok(pw('splash_ink_h') < pw('splash_ink') && dp('splash_ink_h') <= dp('splash_ink'), '_h 的潑墨要比較弱');

  const tide = sk('high_tide');
  assert.equal(tide.target, 'self');
  assert.ok(tide.effects.length > 0 && tide.effects.every((e) => e.type === 'buff' && e.on === undefined && e.pct > 0), '漲潮是自身增益');

  assert.deepEqual(sk('beckon').effects, [{ type: 'summon', enemy: 'ink_acolyte', max: 2 }]);
  const deacon = en('ink_deacon'); const h = en('ink_deacon_h');
  assert.ok(h.stats.hp < deacon.stats.hp && h.stats.atk < deacon.stats.atk && h.stats.def <= deacon.stats.def, '_h 的生命、攻擊要比較低');
  for (const [e, splash, lte] of [[deacon, 'splash_ink', 2], [h, 'splash_ink_h', 1]]) {
    assert.ok(e.skills.includes(splash) && e.skills.includes('high_tide') && e.skills.includes('beckon'), `${e.id} 的技能`);
    assert.ok(e.ai.some((r) => r.skill === splash), `${e.id} 的 AI 要會潑墨`);
    const tr = e.ai.find((r) => r.skill === 'high_tide');
    assert.ok(tr && tr.if?.turn_gte >= 2, `${e.id} 的漲潮要用 turn_gte`);
    assert.ok(!e.ai.some((r) => r.skill === 'beckon'), `${e.id} 一開始不招手`);
    const summon = (e.phases ?? []).flatMap((p) => p.add_ai).find((r) => r.skill === 'beckon');
    assert.ok(summon, `${e.id} 第二階段要會招手`);
    assert.equal(summon.if?.allies_lte, lte, `${e.id} 招手的條件 allies_lte（含自己）`);
    assert.equal(e.rank, 6, `${e.id} 的階位是 6`);
  }
  assert.deepEqual(enc('enc_p3c3_boss').enemies, ['ink_deacon', 'ink_acolyte']);
  assert.deepEqual(enc('enc_p3c3_boss_h').enemies, ['ink_deacon_h']);
  for (const id of ['enc_p3c3_boss', 'enc_p3c3_boss_h']) assert.equal(enc(id).can_flee, false);

  assert.ok(enc('enc_p3c3_boss').enemies.length - enc('enc_p3c3_boss').enemies.filter((x) => x === 'ink_acolyte').length + 2 <= 4);

  assert.deepEqual(enc('enc_p3c3_waterway').enemies, ['paper_wisp', 'ink_acolyte', 'ink_acolyte']);
  assert.equal(enc('enc_p3c3_waterway').can_flee, true);

  assert.doesNotMatch(en('ink_acolyte').summon_text, /墨缸/);
});

for (const [label, mutate, re] of [
  ['潑墨加強成 45／35', (d) => { d.skills.find((x) => x.id === 'splash_ink').effects[0].power = 45; d.skills.find((x) => x.id === 'splash_ink_h').effects[0].power = 35; }, /潑墨 power 45/],
  ['執事 atk 加強成 16／14', (d) => { d.enemies.find((x) => x.id === 'ink_deacon').stats.atk = 16; d.enemies.find((x) => x.id === 'ink_deacon_h').stats.atk = 14; }, /執事 atk 16/],
  ['只把 _h 的潑墨加強成 35', (d) => { d.skills.find((x) => x.id === 'splash_ink_h').effects[0].power = 35; }, /_h 的潑墨 power 35/],
  ['只把 _h 的執事 atk 加強成 14', (d) => { d.enemies.find((x) => x.id === 'ink_deacon_h').stats.atk = 14; }, /_h 的執事 atk 14/],
  ['splash_ink 的降攻加強成 25%', (d) => { d.skills.find((x) => x.id === 'splash_ink').effects[1].pct = 25; }, /splash_ink 的降攻 25%/],
  ['只把 _h 的潑墨攻擊下降加強成 20%', (d) => { d.skills.find((x) => x.id === 'splash_ink_h').effects[1].pct = 20; }, /splash_ink_h 的降攻 20%/],
  ['high_tide 的增攻加強成 40%', (d) => { d.skills.find((x) => x.id === 'high_tide').effects[0].pct = 40; }, /high_tide 的增攻 40%/],
  ['漲潮的防禦上升加強成 30%', (d) => { d.skills.find((x) => x.id === 'high_tide').effects[1].pct = 30; }, /漲潮的防禦上升 30%/],
]) {
  test(`破壞實驗（第三章平衡）：${label} → 數值的上下限擋得下`, () => {
    const d = structuredClone(data);
    mutate(d);
    assert.match(numberProblems(d).join('\n'), re);
  });
}
