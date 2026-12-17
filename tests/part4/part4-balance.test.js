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
const ENC = 'enc_p4p_dock';
const RUNS = 400;

const isRouteB = (r) => r.start.kind.startsWith('nameless_');
const MAIN = ROUTES_P4.filter((r) => !isRouteB(r));
const ROUTE_B = ROUTES_P4.filter(isRouteB);
const MIN_WIN = 0.98;
const MAX_FELL = 0.2;
const pct = (x) => `${(x * 100).toFixed(1)}%`;

let out; let stats; let stats2; let seenB; let engineRef; let rebuilt; let actual2;
const LOG = process.env.P4_BAL_LOG === '1';

before(async () => {
  out = join(here, 'web', 'data');
  const states = {}; const seconds = {};
  await runPart4Sim(out, { ...designContext4(), onBattle: (route, encId, st) => {
    if (encId !== ENC) return;
    if (!states[route]) states[route] = structuredClone(st);
    else if (!seconds[route]) seconds[route] = structuredClone(st);
  } });
  const engine = await loadEngine(pub);
  engineRef = engine;
  const { bundle: data } = engine.loadBundle(out);
  const smart = engine.makeSmartPolicy({ useItems: false, focusAdds: true });

  const policies = LOG ? { smart, basic: engine.basicPolicy, mash: engine.mashPolicy } : { smart };
  const measure = (st) => {
    const by = {};
    for (const [name, policy] of Object.entries(policies)) {
      let win = 0; let fell = 0;
      for (let seed = 1; seed <= RUNS; seed++) {
        const res = engine.simulate(ENC, st, data, seed, policy);
        if (res.outcome === 'victory') win++;
        if (res.battle.units.some((u) => u.side === 'party' && !u.alive)) fell++;
      }
      by[name] = { win: win / RUNS, fell: fell / RUNS };
    }
    return { lineage: st.lineage?.id, rank: st.lineage?.rank, party: st.party.map((m) => m.id).join('＋'), hp: st.party.map((m) => m.hp ?? '滿').join('／'), ...by.smart, by };
  };

  const fled = (st) => {
    const smartFlee = engine.makeSmartPolicy({ useItems: false, focusAdds: true });
    const policy = (bt, cmds, d) => (cmds.canFlee ? { type: 'flee' } : smartFlee(bt, cmds, d));
    for (let seed = 1; seed <= 200; seed++) {
      const res = engine.simulate(ENC, st, data, seed, policy);
      const fin = engine.finishBattle(res.battle, st, data);
      if (fin.outcome === 'fled') return fin.state;
    }
    return null;
  };
  stats = {}; stats2 = {}; rebuilt = {};
  for (const r of MAIN) {
    const st = states[r.id];
    if (!st) { stats[r.id] = null; stats2[r.id] = null; continue; }
    stats[r.id] = measure(st);
    rebuilt[r.id] = fled(st);
    stats2[r.id] = rebuilt[r.id] ? measure(rebuilt[r.id]) : null;
  }
  actual2 = seconds;
  seenB = ROUTE_B.filter((r) => states[r.id]).map((r) => r.id);
});

test(`序章碼頭（${ENC}）：每條主線路線都打得到，主角階 3、隊伍是主角＋艾妲；路線 B 不打`, () => {
  assert.ok(MAIN.length > 0 && ROUTE_B.length > 0, '路線表要同時有主線與路線 B');
  for (const r of MAIN) {
    const s = stats[r.id];
    assert.ok(s, `#${r.n} ${r.id} 沒有打到 ${ENC}`);
    assert.equal(s.party, 'hero＋ada', r.id);
    assert.equal(s.rank, 3, r.id);
  }
  assert.deepEqual(seenB, [], `路線 B 不應該打到 ${ENC}`);

  assert.deepEqual([...new Set(MAIN.map((r) => stats[r.id].lineage))].sort(), ['abacus', 'dream', 'trace']);
  assert.ok(MAIN.some((r) => r.start.kind === 'new'), '要量到 start.kind 是 new 的路線');
});

for (const [label, get] of [['逃跑前（第一次開打，滿血）', () => stats], ['逃跑後（真的打贏的那一場，帶著逃跑時的傷）', () => stats2]]) {
  test(`序章碼頭${label}：勝率 ≥ ${MIN_WIN * 100}%、有人倒下 ≤ ${MAX_FELL * 100}%（smart 策略，各 ${RUNS} 場）`, (t) => {
    const all = get();
    for (const r of MAIN) {
      const s = all[r.id];
      assert.ok(s, `#${r.n} ${r.id} 沒有${label}的存檔`);
      diag(`#${r.n} ${r.id}（${s.lineage}，生命 ${s.hp}）：${Object.entries(s.by).map(([n, v]) => `${n} 勝率 ${pct(v.win)}、有人倒下 ${pct(v.fell)}`).join('；')}（只斷言 smart）`);
    }
    for (const r of MAIN) {
      const s = all[r.id];
      assert.ok(s.win >= MIN_WIN, `#${r.n} ${r.id} 勝率 ${pct(s.win)}`);
      assert.ok(s.fell <= MAX_FELL, `#${r.n} ${r.id} 有人倒下 ${pct(s.fell)}`);
    }
  });
}

test('逃跑後的存檔：重建的結果真的帶傷，而且和實際走法第二次開打前的存檔一致（隊伍、道具、彈藥、崩解）', () => {
  const pick = (st) => ({ party: st.party, items: st.items, ammo: st.ammo, collapse: st.collapse, lineage: st.lineage });
  for (const r of MAIN) {
    const st = rebuilt[r.id];
    assert.ok(st, `#${r.n} ${r.id} 逃不掉（200 個 seed 都沒逃成）`);
    assert.ok(st.party.some((m) => m.hp !== null), `#${r.n} ${r.id} 逃跑後應該帶傷`);
  }

  const n = Object.keys(actual2).length;
  assert.ok(n === 0 || n === MAIN.length, `第二次開打前的存檔只收到 ${n} 條（應該是每條主線路線都有）`);
  for (const r of MAIN) if (actual2[r.id]) assert.deepEqual(pick(rebuilt[r.id]), pick(actual2[r.id]), `#${r.n} ${r.id}`);
});

test('mud_coil 一直帶著速度下降、stranded_eel 的 AI 會用它、掉落 mud_shell（結構斷言：數值改掉要重量平衡）', () => {
  const { bundle: data } = engineRef.loadBundle(out);
  const coil = data.skills.find((x) => x.id === 'mud_coil');
  assert.ok(coil, '找不到 mud_coil');
  assert.equal(coil.target, 'enemy');
  assert.ok(coil.effects.some((e) => e.type === 'damage' && e.power >= 90), 'mud_coil 的傷害 power 要 ≥ 90');
  assert.ok(coil.effects.some((e) => e.type === 'debuff' && e.stat === 'spd' && (e.pct ?? 0) > 0 && (e.turns ?? 0) > 0), 'mud_coil 要附帶速度下降');
  const eel = data.enemies.find((x) => x.id === 'stranded_eel');
  assert.ok(eel, '找不到 stranded_eel');
  assert.ok(eel.skills.includes('mud_coil') && eel.ai.some((r) => r.skill === 'mud_coil'), 'stranded_eel 的 AI 要會用 mud_coil');
  assert.ok(eel.ai.some((r) => r.skill === 'attack' && !r.if), 'stranded_eel 要有一條沒有 if 的普攻規則');
  assert.deepEqual(eel.drops, [{ item: 'mud_shell', chance: 40 }]);
  assert.deepEqual({ cost: coil.cost, target: coil.target, effects: coil.effects }, { cost: { sp: 1 }, target: 'enemy', effects: [{ type: 'damage', power: 90 }, { type: 'debuff', stat: 'spd', pct: 20, turns: 2 }] },
    'mud_coil 的效果改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭');
  assert.deepEqual({ ai: eel.ai, phases: eel.phases ?? null }, { ai: [{ skill: 'mud_coil', weight: 1, if: { turn_gte: 2 } }, { skill: 'attack', weight: 2 }], phases: null },
    'stranded_eel 的 AI 或階段改了：改數值要重量平衡並更新敵人資料的備註與測試檔頭');
  assert.deepEqual(eel.stats, { hp: 64, sp: 999, atk: 11, def: 5, spd: 10, will: 10, eva: 8 }, 'stranded_eel 的數值改了：要重量平衡，並更新敵人資料的備註與這個測試的檔頭');
  const enc = data.encounters.find((x) => x.id === ENC);
  assert.deepEqual(enc.enemies, ['stranded_eel', 'stranded_eel']);
  assert.equal(enc.can_flee, true);
});
