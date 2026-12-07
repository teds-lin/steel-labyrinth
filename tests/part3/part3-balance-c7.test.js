// 自動產生的檔案，不要直接修改。
import { runPart3Sim, designContext, ROUTES, p3c7Boss1Of, p3c7Boss2Of, loadEngine } from '../lib/part3-replay.js';
import { test, beforeAll as before, afterAll as after, vi } from 'vitest';
vi.setConfig({ testTimeout: 900_000, hookTimeout: 900_000 });
const diag = (m) => { if (process.env.P3_BAL_LOG === '1') console.log(m); };
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const pub = here;
const LOG = process.env.P3_BAL_LOG === '1';
const RUNS = 30;
const RUNS_ACTUAL = 30;
const RUNS_BIND = 20;
const RUNS_EDGE = 40;
const BOSS_WIN = 0.95; const BOSS_FELL = 0.33; const BOSS_NOOMEN = 0.6;
const ENC_WIN = 0.98; const ENC_FELL = 0.2;
const EDGE_WIN = 0.6;
export const LIMITS = { MAX_BOUND_T: 0.7, MAX_BOUND_ALL: 0.82, MAX_BOUND_NEW: 0.87, MAX_BOUND_NOOMEN: 0.8, MAX_BOUND_MASH: 0.86, NEW_WIN: 0.95, NEW_FELL: 0.3, PRESS_DMG: 15, PRESS_MEAN: 25, PRESS_DAWN2: 0.2 };
const PAIRS = [['ada', 'nara'], ['ada', 'marlo'], ['ada', 'herb'], ['marlo', 'nara'], ['herb', 'nara'], ['marlo', 'herb'], ['ada', 'theo'], ['marlo', 'theo'], ['herb', 'theo'], ['nara', 'theo']];

const CASES = { 讀痕者: 'A_trace_cover_church', 算籌師: 'A_dream_cover_church', 入夢者: 'A_abacus_hand_church' };
const swap = (st, p) => ({ ...st, party: [st.party[0], ...p.map((id) => ({ id, hp: null, sp: null }))] });
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const line = (by) => Object.entries(by).map(([n, v]) => `${n} ${pct(v.win)}／${pct(v.fell)}${v.bound !== undefined ? `（定住 ${pct(v.bound)}${v.slept ? `、睡著 ${pct(v.slept)}` : ''}${v.dawn !== undefined ? `、倒數傷害 ${v.dawn.toFixed(0)}、到將曉 ${pct(v.dawn2)}、到破曉前 ${pct(v.dawn3)}` : ''}、平均 ${v.turns.toFixed(1)} 回合）` : ''}`).join('；');
const isBoss = (id) => /^grand_rite/.test(id);
const BOSS1 = ['enc_p3c7_boss1', 'enc_p3c7_boss1_h', 'enc_p3c7_boss1_t'];
const BOSS2 = ['enc_p3c7_boss2', 'enc_p3c7_boss2_h', 'enc_p3c7_boss2_t', 'enc_p3c7_boss2_waned'];

export function numberProblems(d) {
  const out = [];
  const en = (id) => d.enemies.find((x) => x.id === id) ?? {};
  const sk = (id) => d.skills.find((x) => x.id === id) ?? {};
  const st = (id) => en(id).stats ?? {};
  const enc = (id) => d.encounters.find((x) => x.id === id) ?? {};
  const range = (label, v, lo, hi) => { if (!(v >= lo && v <= hi)) out.push(`${label} ${v} 要在 ${lo}～${hi}`); };
  for (const [id, label] of Object.entries(LABEL)) {
    for (const k of ['hp', 'atk', 'def', 'spd', 'will']) range(`${label} ${k}`, st(id)[k], NUM[id][k][0], NUM[id][k][1]);
    if (en(id).rank !== 4) out.push(`${id} 的階位要是 4`);
  }
  for (const id of ['grand_rite_1', 'grand_rite_1_h', 'grand_rite_1_t']) {
    if ((en(id).skills ?? []).some((s) => /^dawn_|^vortex/.test(s))) out.push(`${id}（第一場）不可以有天亮的倒數或【漩渦】`);
    if ((en(id).phases ?? []).some((p) => p.dialogue === 'dlg_p3c7_dawn')) out.push(`${id}（第一場）不可以有階段 3 對話`);
    if (en(id).defeat_text !== '退到了碑後') out.push(`${id} 的 defeat_text 要是「退到了碑後」`);
  }
  for (const id of ['grand_rite_2', 'grand_rite_2_h', 'grand_rite_2_t', 'grand_rite_waned']) {
    const e = en(id); const last = id !== 'grand_rite_waned';
    const all = (e.ai ?? []).filter((r) => /^dawn_/.test(r.skill));

    const dawn = all.filter((r) => r.weight < 50); const must = all.filter((r) => r.weight >= 50);
    if (dawn.length !== (last ? 3 : 2)) out.push(`${id} 要有 ${last ? 3 : 2} 段天亮的倒數（實際 ${dawn.length}）`);
    const starts = dawn.map((r) => JSON.stringify(r.if).match(/"turn_gte":(\d+)/)?.[1]).map(Number);
    if (starts.some((x, i) => !(x > (starts[i - 1] ?? 0)))) out.push(`${id} 的倒數要用 turn_gte 逐段往後（${starts}）`);
    const once = (n) => JSON.stringify({ all: [{ turn_gte: n }, { not: { turn_gte: n + 1 } }] });
    const want = [[1, 'dawn_1'], [4, 'dawn_2'], [7, 'dawn_3']].slice(0, last ? 3 : 2);
    if (must.length !== want.length || want.some(([n, k], i) => !must[i] || !must[i].skill.startsWith(k) || JSON.stringify(must[i].if) !== once(n) || must[i].weight < 50)) out.push(`${id} 的倒數要在第 ${want.map(([n]) => n).join('、')} 次行動依序出現`);
    const pw = dawn.map((r) => sk(r.skill).effects?.find((x) => x.type === 'damage')?.fixed ?? 0);
    if (pw.some((x, i) => !(x > (pw[i - 1] ?? 0)))) out.push(`${id} 的倒數傷害要逐段變大（${pw}）`);
    if (dawn.some((r) => sk(r.skill).target !== 'enemy_all' || !(sk(r.skill).effects?.[0]?.fixed > 0))) out.push(`${id} 的倒數要是 enemy_all 的 fixed 傷害`);
    const ph = (e.phases ?? []).find((p) => p.dialogue === 'dlg_p3c7_dawn');
    if (!ph || ph.hp_lte_pct !== 25 || ph.on_kill !== true) out.push(`${id} 要有階段 3 對話（25%、on_kill）`);
    if (e.defeat_text !== undefined) out.push(`${id}（第二場）倒下就是倒下，不用 defeat_text`);
  }
  for (const [lo, hi, i] of [[6, 10, 0], [8, 12, 1], [10, 14, 2]]) range(`倒數第 ${i + 1} 段（${['夜深', '將曉', '破曉前'][i]}）fixed`, sk(`dawn_${i + 1}`).effects?.[0]?.fixed, lo, hi);
  if (JSON.stringify([1, 2, 3].map((i) => sk(`dawn_${i}`).name)) !== '["夜深","將曉","破曉前"]') out.push('倒數三段要用時間命名：夜深、將曉、破曉前');
  for (const e of d.enemies.filter((x) => /^(grand_rite|sold_one)/.test(x.id))) for (const k of e.skills ?? []) if ((sk(k).effects ?? []).some((x) => x.type === 'collapse')) out.push(`${e.id} 的 ${k} 會加崩解（決戰不加崩解）`);
  const so = en('sold_one');
  if (JSON.stringify(so.skills) !== '["hold_hands"]' || sk('hold_hands').target !== 'ally_all' || (sk('hold_hands').effects ?? []).some((x) => x.type === 'damage')) out.push('sold_one 只用 ally_all 的增益、不傷人');
  if (so.defeat_text !== '被拉開了，醒過來了') out.push('sold_one 的 defeat_text 要是「被拉開了，醒過來了」');
  range('sold_one hp', so.stats?.hp, 28, 40);
  const summon = sk('call_sold').effects?.find((x) => x.type === 'summon');
  if (summon?.enemy !== 'sold_one' || summon?.max !== 2) out.push('【喚來】召喚 sold_one、max 2（同一種最多 2 個）');
  for (const [a, b] of [['enc_p3c7_boss1', 'enc_p3c7_boss1_t'], ['enc_p3c7_boss2', 'enc_p3c7_boss2_t']]) if ((enc(b).enemies ?? []).length > (enc(a).enemies ?? []).length) out.push(`${b} 的敵人數不可以比 ${a} 多`);
  for (const id of [...BOSS1, ...BOSS2]) {
    const ids = enc(id).enemies ?? [];
    if (ids.length > 3 || ids.filter((x) => x === 'sold_one').length > 2) out.push(`${id} 初始最多 3 人、sold_one 最多 2 個`);
  }
  for (const [id, want] of [['enc_p3c7_boss1_h', 'grand_rite_1_h'], ['enc_p3c7_boss1_t', 'grand_rite_1_t'], ['enc_p3c7_boss2_h', 'grand_rite_2_h'], ['enc_p3c7_boss2_t', 'grand_rite_2_t']]) if ((enc(id).enemies ?? [])[0] !== want) out.push(`${id} 要用另開的 ${want}`);
  return out;
}
const LABEL = { grand_rite_1: '第一場的大典儀', grand_rite_1_h: '第一場 _h 的大典儀', grand_rite_1_t: '第一場 _t 的大典儀', grand_rite_2: '第二場的大典儀', grand_rite_2_h: '第二場 _h 的大典儀', grand_rite_2_t: '第二場 _t 的大典儀', grand_rite_waned: '抹了墨的大典儀' };
const NUM = {
  grand_rite_1: { hp: [235, 265], atk: [14, 16], def: [5, 7], spd: [10, 10], will: [26, 34] },
  grand_rite_1_h: { hp: [195, 225], atk: [11, 13], def: [4, 6], spd: [10, 10], will: [42, 52] },
  grand_rite_1_t: { hp: [250, 270], atk: [15, 16], def: [7, 8], spd: [10, 11], will: [78, 88] },
  grand_rite_2: { hp: [255, 285], atk: [14, 16], def: [5, 7], spd: [10, 10], will: [26, 34] },
  grand_rite_2_h: { hp: [210, 240], atk: [11, 13], def: [4, 6], spd: [10, 10], will: [42, 52] },
  grand_rite_2_t: { hp: [270, 290], atk: [13, 15], def: [7, 8], spd: [10, 11], will: [78, 88] },
  grand_rite_waned: { hp: [195, 225], atk: [9, 11], def: [4, 6], spd: [11, 11], will: [78, 90] },
};

let out; let data; let states; let res; let engine;

before(async () => {
  out = join(here, 'web', 'data');
  states = {};
  const rows = await runPart3Sim(out, { ...designContext(), onBattle: (route, encId, st) => {
    if (/^enc_p3c7_/.test(encId)) { states[encId] ??= {}; states[encId][route] ??= structuredClone(st); }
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
    if (actor.id === 'hero' && boss) c = (!boss.mods?.['debuff:spd'] && use(cmds, 'astray')) || (!boss.mods?.['debuff:atk'] && use(cmds, 'dream_ward')) || use(cmds, 'ledger', boss.uid) || null;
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
      let win = 0; let fell = 0; let act = 0; let skip = 0; let sleep = 0; let dawn = 0; let dawn2 = 0; let dawn3 = 0; let turns = 0;
      for (let seed = 1; seed <= runs; seed++) {
        const r = engine.simulate(enc, st, data, seed, pol[name]);
        if (r.outcome === 'victory') win++;
        if (r.battle.units.some((u) => u.side === 'party' && !u.alive)) fell++;
        const boss = r.battle.units.find((u) => isBoss(u.id));
        const hero = r.battle.units.find((u) => u.id === 'hero');
        let cur = null; let s2 = false; let s3 = false;
        for (const e of r.log) {
          if (e.type === 'turn_start' && e.uid === hero?.uid) turns++;
          if (e.type === 'action') cur = e.uid === boss?.uid ? e.skill : null;
          if (e.type === 'damage' && cur && /^dawn_/.test(cur) && e.source === boss?.uid) dawn += e.amount;
          if (e.type === 'action' && e.uid === boss?.uid && /^dawn_2/.test(e.skill)) s2 = true;
          if (e.type === 'action' && e.uid === boss?.uid && /^dawn_3/.test(e.skill)) s3 = true;
          if (!boss || e.uid !== boss.uid) continue;
          if (e.type === 'action') act++; else if (e.type === 'bind_skip') skip++; else if (e.type === 'sleep_skip') sleep++;
        }
        if (s2) dawn2++; if (s3) dawn3++;
      }
      const tot = Math.max(1, skip + sleep + act);
      by[name] = { win: win / runs, fell: fell / runs, bound: skip / tot, slept: sleep / tot, turns: turns / runs, ...(/^enc_p3c7_boss2/.test(enc) ? { dawn: dawn / runs, dawn2: dawn2 / runs, dawn3: dawn3 / runs } : {}) };
    }
    return by;
  };
  const bossPlan = ['smart', 'noItemNoOmen', ...(LOG ? ['basic', 'mash'] : [])];
  const planOf = (party) => (party.includes('herb') ? [...bossPlan, 'smartFreeze'] : bossPlan);
  res = { actual: {}, corridor: {}, boss: {}, bind: {}, waned: {}, edge: {}, collapse: {} };

  const ink85 = rows.map((r) => r.p3c7?.inkCollapse?.ink85).find(Boolean);
  if (ink85) res.collapse.ink85 = { collapse: ink85.collapse, by: m('enc_p3c7_boss2_waned', ink85, RUNS_EDGE, ['smart']), lost: engine.simulate('enc_p3c7_boss2_waned', ink85, data, 1, smart).log.some((e) => e.type === 'lost_control') };
  const cor = states.enc_p3c7_corridor?.A_trace_cover_church;
  if (cor) { const c95 = { ...structuredClone(cor), collapse: 95 }; res.collapse.corridor95 = { collapse: 95, by: m('enc_p3c7_corridor', c95, RUNS_EDGE, ['smart']) }; }
  for (const [route, st] of Object.entries(states.enc_p3c7_corridor ?? {})) res.corridor[route] = { party: st.party.map((x) => x.id), by: m('enc_p3c7_corridor', st, RUNS_ACTUAL, ['smart', ...(LOG ? ['basic', 'mash'] : [])]) };
  for (const enc of [...BOSS1, ...BOSS2]) {
    for (const [route, st] of Object.entries(states[enc] ?? {})) res.actual[`${enc}｜${route}`] = { enc, route, party: st.party.map((x) => x.id), lineage: st.lineage, collapse: st.collapse ?? 0, by: m(enc, st, RUNS_ACTUAL, planOf(st.party.map((x) => x.id))) };
  }
  const s1 = Object.assign({}, ...BOSS1.map((e) => states[e] ?? {}));
  const s2 = Object.assign({}, ...BOSS2.filter((e) => !/waned/.test(e)).map((e) => states[e] ?? {}));
  for (const [label, route] of Object.entries(CASES)) {
    const a = s1[route]; const bb = s2[route];
    res.boss[label] = a && bb ? Object.fromEntries(PAIRS.map((p) => { const k = p.join('+'); return [k, { lineage: a.lineage.id, b1: { enc: p3c7Boss1Of(k), by: m(p3c7Boss1Of(k), swap(a, p), RUNS, planOf(p)) }, b2: { enc: p3c7Boss2Of(k), by: m(p3c7Boss2Of(k), swap(bb, p), RUNS, planOf(p)) } }]; })) : null;
    res.bind[label] = a && bb ? Object.fromEntries(PAIRS.map((p) => { const k = p.join('+'); return [k, { b1: { enc: p3c7Boss1Of(k), by: m(p3c7Boss1Of(k), swap(a, p), RUNS_BIND, ['bindAll', 'newSkills', 'bindMash', ...(LOG ? ['mash'] : [])]) }, b2: { enc: p3c7Boss2Of(k), by: m(p3c7Boss2Of(k), swap(bb, p), RUNS_BIND, ['bindAll', 'newSkills', 'bindMash', ...(LOG ? ['mash'] : [])]) } }]; })) : null;

    res.waned[label] = bb ? Object.fromEntries(PAIRS.map((p) => [p.join('+'), m('enc_p3c7_boss2_waned', swap(bb, p), RUNS, planOf(p))])) : null;

    if (a && bb) {
      const r4 = (st) => { const s = structuredClone(swap(st, ['ada', 'nara'])); const L = s.lineage; const learned = L.learned.filter((x) => !(x.from === 3 && x.to === 3)).map((x) => (x.to === 3 ? { ...x, to: 4 } : x)); s.lineage = { id: learned.at(-1).id, rank: 4, learned }; s.promotions = (s.promotions ?? []).filter((x) => x.rank !== 3); return s; };
      res.edge[label] = {

        c99: Object.fromEntries([...BOSS1, ...BOSS2, 'enc_p3c7_corridor'].flatMap((enc) => [95, 99].map((c) => [`${enc}@${c}`, engine.startBattle(enc, { ...structuredClone(/boss1/.test(enc) ? a : enc === 'enc_p3c7_corridor' ? (states.enc_p3c7_corridor?.[route] ?? a) : bb), collapse: c }, data, 1).outcome]))),
        rank4: { lineage: r4(a).lineage, b1: m('enc_p3c7_boss1', r4(a), RUNS_EDGE, ['smart']), b2: m('enc_p3c7_boss2', r4(bb), RUNS_EDGE, ['smart']),

          b1h: m('enc_p3c7_boss1_h', r4(swap(a, ['ada', 'herb'])), RUNS_EDGE, ['smart']), b2h: m('enc_p3c7_boss2_h', r4(swap(bb, ['ada', 'herb'])), RUNS_EDGE, ['smart']),
          b1t: m('enc_p3c7_boss1_t', r4(swap(a, ['ada', 'theo'])), RUNS_EDGE, ['smart']), b2t: m('enc_p3c7_boss2_t', r4(swap(bb, ['ada', 'theo'])), RUNS_EDGE, ['smart']),
          waned: m('enc_p3c7_boss2_waned', r4(bb), RUNS_EDGE, ['smart']),
          corridor: states.enc_p3c7_corridor?.[route] ? m('enc_p3c7_corridor', r4(states.enc_p3c7_corridor[route]), RUNS_EDGE, ['smart']) : null },
      };
    }
  }
});

test('第七章：十條路線都打到小門前的遭遇與決戰兩場（基準、_h、_t 依隊伍，抹了墨開 _waned），主角階 3、隊友階位 6／5／7／6；九種交織組合、兩個陣營 × theo 兩種狀態、新玩家、路線 B、兩劑都硬喝都有', () => {
  assert.equal(Object.keys(states.enc_p3c7_corridor ?? {}).length, ROUTES.length, '十條路線都要打到小門前的遭遇');
  const b1 = Object.assign({}, ...BOSS1.map((e) => states[e] ?? {}));
  const b2 = Object.assign({}, ...BOSS2.map((e) => states[e] ?? {}));
  assert.equal(Object.keys(b1).length, ROUTES.length, '十條路線都要打到第一場');
  assert.equal(Object.keys(b2).length, ROUTES.length, '十條路線都要打到第二場');
  for (const enc of [...BOSS1, ...BOSS2]) {
    assert.ok(Object.keys(states[enc] ?? {}).length > 0, `${enc} 要有路線實際打到`);
    for (const [r, st] of Object.entries(states[enc])) {
      assert.equal(st.party.length, 3, r);
      assert.equal(st.lineage.rank, 3, `${r}：主角階 3`);
      assert.deepEqual([st.allies.ada.rank, st.allies.marlo.rank, st.allies.herb.rank, st.allies.nara.rank], [6, 5, 7, 6], `${r}：隊友階位 6／5／7／6`);
      const k = st.party.map((x) => x.id).filter((x) => x !== 'hero').join('+');
      assert.equal(BOSS1.includes(enc) ? p3c7Boss1Of(k) : p3c7Boss2Of(k, !!st.flags.p3_let_ink), enc, `${r}：${enc} 和隊伍（或抹墨）不一致`);
    }
  }
  const combos = new Set(Object.values(b2).filter((st) => st.party.some((x) => x.id === 'theo')).map((st) => `${st.flags.p3_side_church ? 'church' : 'tower'}:${st.flags.p3_theo_held ? 'held' : 'free'}`));
  for (const k of ['church:held', 'church:free', 'tower:held', 'tower:free']) assert.ok(combos.has(k), `西奧在隊上打決戰的組合沒有走到 ${k}`);
  const weaves = new Set(Object.values(b1).map((st) => `${st.lineage.learned.at(-2)?.to === 4 ? st.lineage.learned.at(-2).id : st.lineage.id}>${st.lineage.id}`));
  for (const a of ['trace', 'dream', 'abacus']) for (const t of ['trace', 'dream', 'abacus']) assert.ok(weaves.has(`${a}>${t}`), `交織組合 ${a} → ${t} 沒有路線實際打到決戰（${[...weaves]}）`);
  assert.ok(Object.keys(b1).some((r) => r.startsWith('new_')) && Object.keys(b1).some((r) => r.startsWith('B_')));
  assert.ok(Object.values(b1).some((st) => st.flags.forced_rank3 && st.flags.forced_rank4), '要有 forced_rank3 與 forced_rank4 都有的路線打到決戰');
  assert.ok(Object.keys(states.enc_p3c7_boss2_waned ?? {}).length > 0, '要有抹了墨的路線打到 _waned');
});

test(`第七章小門前的遭遇（can_flee: false）：smart 勝率 ≥ ${ENC_WIN * 100}%、有人倒下 ≤ ${ENC_FELL * 100}%`, (t) => {
  for (const [r, v] of Object.entries(res.corridor)) {
    diag(`${r}（${v.party.join('＋')}）：${line(v.by)}`);
    assert.ok(v.by.smart.win >= ENC_WIN, `${r} 勝率 ${pct(v.by.smart.win)}`);
    assert.ok(v.by.smart.fell <= ENC_FELL, `${r} 有人倒下 ${pct(v.by.smart.fell)}`);
  }
});

test(`第七章決戰兩場：實際存檔與交織後三條譜系 × 10 種組合（第二場另打 _waned），smart 勝率 ≥ ${BOSS_WIN * 100}%、有人倒下 ≤ ${BOSS_FELL * 100}%、被定住 ≤ ${LIMITS.MAX_BOUND_T * 100}%，道具與預兆都不用 ≥ ${BOSS_NOOMEN * 100}%`, (t) => {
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
  for (const [k, v] of Object.entries(res.actual)) check(`實際 ${k}（${v.party.join('＋')}，${v.lineage.id}，崩解 ${v.collapse}）`, v.enc, v.by);
  for (const [label, row] of Object.entries(res.boss)) {
    assert.ok(row, `${label} 沒有打到決戰`);
    assert.equal(Object.keys(row).length, 10);
    for (const [pair, v] of Object.entries(row)) { check(`${label}＋${pair} 第一場`, v.b1.enc, v.b1.by); check(`${label}＋${pair} 第二場`, v.b2.enc, v.b2.by); }
  }
  for (const [label, row] of Object.entries(res.waned)) {
    assert.ok(row, `${label} 沒有打到第二場`);
    for (const [pair, by] of Object.entries(row)) check(`${label}＋${pair} 抹了墨`, 'enc_p3c7_boss2_waned', by);
  }
  diag(`倒下比例最高：${worst.label} ${pct(worst.fell)}；smart 被定住最多 ${pct(mx)}、smart＋【定格】最多 ${pct(mxF)}、noItemNoOmen 最高 ${pct(mxN)}`);
  assert.deepEqual(bad, []);
});

test(`第七章第二場的天亮倒數：smart 每一格每場平均的倒數傷害 ≥ ${LIMITS.PRESS_DMG}、全部組合的平均 ≥ ${LIMITS.PRESS_MEAN}、撐到第二段（將曉）的場次 ≥ ${LIMITS.PRESS_DAWN2 * 100}%（真的有壓力）；_waned 沒有第三段`, (t) => {
  const bad = []; let mn = Infinity; let mn2 = Infinity; let mxd = 0;
  const all = [];
  for (const v of Object.values(res.actual).filter((x) => BOSS2.includes(x.enc))) all.push([`實際 ${v.enc}｜${v.route}`, v.enc, v.by.smart]);
  for (const [label, row] of Object.entries(res.boss)) for (const [pair, v] of Object.entries(row)) all.push([`${label}＋${pair}`, v.b2.enc, v.b2.by.smart]);
  for (const [label, row] of Object.entries(res.waned)) for (const [pair, by] of Object.entries(row)) all.push([`${label}＋${pair} 抹了墨`, 'enc_p3c7_boss2_waned', by.smart]);
  for (const [label, enc, s] of all) {
    mn = Math.min(mn, s.dawn); mn2 = Math.min(mn2, s.dawn2); mxd = Math.max(mxd, s.dawn);
    if (/waned/.test(enc)) { if (s.dawn3 > 0) bad.push(`${label} _waned 不可以有破曉前`); continue; }
    if (s.dawn < LIMITS.PRESS_DMG) bad.push(`${label} 平均倒數傷害 ${s.dawn.toFixed(0)}`);
    if (s.dawn2 < LIMITS.PRESS_DAWN2) bad.push(`${label} 撐到將曉 ${pct(s.dawn2)}`);
  }
  const b2 = all.filter(([, enc]) => !/waned/.test(enc)).map(([, , s]) => s.dawn); const mean = b2.reduce((a, b) => a + b, 0) / Math.max(1, b2.length);
  diag(`倒數傷害（每場平均）：最少 ${mn.toFixed(0)}、最多 ${mxd.toFixed(0)}、第二場（不含抹了墨）全部組合的平均 ${mean.toFixed(1)}；撐到將曉最少 ${pct(mn2)}`);
  if (mean < LIMITS.PRESS_MEAN) bad.push(`第二場全部組合的平均倒數傷害 ${mean.toFixed(1)}（要 ≥ ${LIMITS.PRESS_MEAN}）`);
  assert.deepEqual(bad, []);
});

test('第七章決戰的定身與新技能：定身全開、新技能全開（含主角階 3 的新技能）、只會攻擊加上定身全開的被定住（新技能另外算睡著）在上限內；新技能全開的勝率與有人倒下在門檻內', (t) => {
  const mx = { bindAll: 0, newSkills: 0, bindMash: 0 }; const bad = [];
  const ok = (c, msg) => { if (!c) bad.push(msg); };
  for (const [label, row] of Object.entries(res.bind)) {
    assert.ok(row, `${label} 沒有打到決戰`);
    for (const [pair, v] of Object.entries(row)) for (const [w, { enc, by }] of [['第一場', v.b1], ['第二場', v.b2]]) {
      diag(`${label}＋${pair} ${w}（${enc}）：${line(by)}`);
      mx.bindAll = Math.max(mx.bindAll, by.bindAll.bound); mx.bindMash = Math.max(mx.bindMash, by.bindMash.bound); mx.newSkills = Math.max(mx.newSkills, by.newSkills.bound + by.newSkills.slept);
      if (pair.includes('theo')) assert.match(enc, /_t$/, `${label}＋${pair}：有西奧一律開 _t`);
      ok(by.bindAll.bound <= LIMITS.MAX_BOUND_ALL, `${label}＋${pair} ${w} 定身全開被定住 ${pct(by.bindAll.bound)}`);
      ok(by.bindMash.bound <= LIMITS.MAX_BOUND_MASH, `${label}＋${pair} ${w} 只會攻擊加上定身全開被定住 ${pct(by.bindMash.bound)}`);
      ok(by.newSkills.bound + by.newSkills.slept <= LIMITS.MAX_BOUND_NEW, `${label}＋${pair} ${w} 新技能全開被定住或睡著 ${pct(by.newSkills.bound + by.newSkills.slept)}`);
      ok(by.newSkills.win >= LIMITS.NEW_WIN && by.newSkills.fell <= LIMITS.NEW_FELL, `${label}＋${pair} ${w} 新技能全開 ${pct(by.newSkills.win)}／${pct(by.newSkills.fell)}`);
    }
  }
  diag(`最大值：定身全開 ${pct(mx.bindAll)}、新技能全開（定住＋睡著）${pct(mx.newSkills)}、只會攻擊加上定身全開 ${pct(mx.bindMash)}`);
  assert.deepEqual(bad, []);
});

test(`第七章的退路：崩解 95～99 開打不會 Game Over（結構）、階 4 打最終 Boss（晉升失敗；基準、_h、_t、抹了墨、小門前），三條譜系，smart 勝率 ≥ ${EDGE_WIN * 100}%`, (t) => {
  assert.equal(Object.keys(res.edge).length, 3);
  for (const [label, v] of Object.entries(res.edge)) {
    assert.deepEqual(Object.values(v.c99).filter((x) => x !== null), [], `${label} 崩解 95～99 開打時就結束了：${JSON.stringify(v.c99)}`);
    diag(`${label} 階 ${v.rank4.lineage.rank}（${v.rank4.lineage.id}）：第一場 ${line(v.rank4.b1)}；第二場 ${line(v.rank4.b2)}`);
    assert.equal(v.rank4.lineage.rank, 4);
    diag(`${label} 階 4：第一場 _h ${line(v.rank4.b1h)}；第二場 _h ${line(v.rank4.b2h)}；第一場 _t ${line(v.rank4.b1t)}；第二場 _t ${line(v.rank4.b2t)}；抹了墨 ${line(v.rank4.waned)}；小門前 ${line(v.rank4.corridor)}`);
    assert.ok(v.rank4.corridor, `${label} 階 4 要打小門前的遭遇`);
    for (const [w, by] of [['階 4 第一場', v.rank4.b1], ['階 4 第一場 _h', v.rank4.b1h], ['階 4 第二場 _h', v.rank4.b2h], ['階 4 第二場', v.rank4.b2], ['階 4 第一場 _t', v.rank4.b1t], ['階 4 第二場 _t', v.rank4.b2t], ['階 4 抹了墨', v.rank4.waned]]) assert.ok(by.smart.win >= EDGE_WIN, `${label} ${w} 勝率 ${pct(by.smart.win)}`);
    assert.ok(v.rank4.corridor.smart.win >= ENC_WIN, `${label} 階 4 小門前的遭遇勝率 ${pct(v.rank4.corridor.smart.win)}`);
  }
});

test('第七章的崩解上限：「崩解 85＋抹墨」第二場開打時不到 100（不會一開打就 Game Over），打得過 _waned；帶著崩解 95 打得過小門前的遭遇', (t) => {
  const { ink85, corridor95 } = res.collapse;
  assert.ok(ink85 && corridor95, '要量到「崩解 85＋抹墨」與「崩解 95 打小門前」');
  diag(`崩解 85＋抹墨 → ${ink85.collapse}：${line(ink85.by)}；崩解 95 打小門前：${line(corridor95.by)}`);
  assert.ok(ink85.collapse < 100, `崩解 85 抹墨之後是 ${ink85.collapse}`);
  assert.equal(ink85.lost, false, '開打時崩解');
  assert.ok(ink85.by.smart.win >= EDGE_WIN, `崩解 85＋抹墨打 _waned 勝率 ${pct(ink85.by.smart.win)}`);
  assert.ok(corridor95.by.smart.win >= EDGE_WIN, `崩解 95 打小門前勝率 ${pct(corridor95.by.smart.win)}`);
});

test('大典儀的技能與遭遇（結構斷言）：階位 4、第一場的 defeat_text、第二場三段倒數與階段 3、_h／_t 另開 id 不加人、sold_one 只用 ally_all 的增益', () => {
  assert.deepEqual(numberProblems(data), []);
  const enc = (id) => data.encounters.find((e) => e.id === id);
  for (const id of [...BOSS1, ...BOSS2]) { assert.equal(enc(id).can_flee, false); assert.equal(enc(id).on_win.dialogue, BOSS1.includes(id) ? 'dlg_p3c7_temptation' : 'dlg_p3c7_carve'); }
  assert.equal(enc('enc_p3c7_corridor').can_flee, false);
  assert.deepEqual(enc('enc_p3c7_corridor').enemies, ['ink_acolyte', 'ink_acolyte', 'ink_acolyte']);
});

for (const [label, mutate, re] of [
  ['第二場的大典儀 hp 加到 420', (d) => { d.enemies.find((x) => x.id === 'grand_rite_2').stats.hp = 420; }, /第二場的大典儀 hp 420/],
  ['第一場的大典儀 atk 加到 18', (d) => { d.enemies.find((x) => x.id === 'grand_rite_1').stats.atk = 18; }, /第一場的大典儀 atk 18/],
  ['_t 的大典儀意志壓到 30', (d) => { d.enemies.find((x) => x.id === 'grand_rite_2_t').stats.will = 30; }, /第二場 _t 的大典儀 will 30/],
  ['抹了墨的大典儀意志壓到 46（西奧在隊時被定住會超過 70%）', (d) => { d.enemies.find((x) => x.id === 'grand_rite_waned').stats.will = 46; }, /抹了墨的大典儀 will 46/],
  ['第一場放了天亮的倒數', (d) => { d.enemies.find((x) => x.id === 'grand_rite_1').skills.push('dawn_1'); }, /第一場）不可以有天亮的倒數/],
  ['第二場拿掉破曉前', (d) => { const e = d.enemies.find((x) => x.id === 'grand_rite_2'); e.ai = e.ai.filter((r) => r.skill !== 'dawn_3'); }, /要有 3 段天亮的倒數/],
  ['倒數的傷害沒有變大（範圍內、不遞增）', (d) => { d.skills.find((x) => x.id === 'dawn_2').effects[0].fixed = 12; d.skills.find((x) => x.id === 'dawn_3').effects[0].fixed = 11; }, /逐段變大/],
  ['倒數不一定依序出現（拿掉第 4 次的必出）', (d) => { const e = d.enemies.find((x) => x.id === 'grand_rite_2'); e.ai = e.ai.filter((r) => !(r.skill === 'dawn_2' && r.weight >= 50)); }, /次行動依序出現/],
  ['倒數的名字又寫成「墨深」', (d) => { d.skills.find((x) => x.id === 'dawn_2').name = '墨深兩層'; }, /時間命名/],
  ['倒數沒有逐段往後', (d) => { const e = d.enemies.find((x) => x.id === 'grand_rite_2'); e.ai.find((r) => r.skill === 'dawn_2').if = { turn_gte: 1 }; }, /逐段往後/],
  ['_waned 有破曉前', (d) => { const e = d.enemies.find((x) => x.id === 'grand_rite_waned'); e.ai.push({ skill: 'dawn_3_h', weight: 6, if: { turn_gte: 8 } }); }, /要有 2 段天亮的倒數/],
  ['階段 3 不是 on_kill', (d) => { d.enemies.find((x) => x.id === 'grand_rite_2').phases[1].on_kill = false; }, /階段 3 對話/],
  ['sold_one 會攻擊', (d) => { const e = d.enemies.find((x) => x.id === 'sold_one'); e.skills.push('attack'); }, /只用 ally_all/],
  ['_t 比基準版多一個 sold_one', (d) => { d.encounters.find((x) => x.id === 'enc_p3c7_boss2_t').enemies.push('sold_one', 'sold_one'); }, /的敵人數不可以比/],
  ['大典儀的招式加崩解', (d) => { d.skills.find((x) => x.id === 'devour').effects.push({ type: 'collapse', amount: 5 }); }, /會加崩解/],
  ['_h 只少一個 sold_one、沿用基準版的大典儀', (d) => { d.encounters.find((x) => x.id === 'enc_p3c7_boss1_h').enemies[0] = 'grand_rite_1'; }, /另開的 grand_rite_1_h/],
  ['第一場的大典儀倒下（沒有 defeat_text）', (d) => { delete d.enemies.find((x) => x.id === 'grand_rite_1').defeat_text; }, /退到了碑後/],
]) {
  test(`破壞實驗（第七章平衡）：${label} → 數值的上下限與結構擋得下`, () => {
    const d = structuredClone(data);
    mutate(d);
    assert.match(numberProblems(d).join('\n'), re);
  });
}
