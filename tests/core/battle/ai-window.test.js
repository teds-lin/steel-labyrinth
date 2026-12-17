// 敵人 AI 的組合機制：turn_gte 視窗、allies_lte 與召喚上限、敵人的延遲傷害、階段加入的規則與加權。
// 每個機制各用一個小假敵人，只驗證引擎行為。全部用假 id。
import { describe, it, expect } from 'vitest';
import { act, advanceEnemy, isPlayerTurn } from '../../../web/src/core/battle/engine.js';
import { decideIntent } from '../../../web/src/core/battle/ai.js';
import { applyBattleEffect } from '../../../web/src/core/battle/effects.js';
import { createRng } from '../../../web/src/core/rng.js';
import { unit, mkBattle, byUid } from './helpers.js';

const hit = (id, name) => ({ id, name, target: 'enemy', effects: [{ type: 'damage', fixed: 1 }] });
const STATS = { hp: 100, sp: 0, atk: 10, def: 0, spd: 10, will: 0, eva: 0 };
const MOVES = ['move_a', 'move_b', 'move_c'];
const windowRule = (n) => ({ skill: MOVES[(n - 1) % 3], weight: 100, if: { all: [{ turn_gte: n }, { not: { turn_gte: n + 1 } }] } });

const data = {
  skills: [
    hit('move_a', '甲招'), hit('move_b', '乙招'), hit('move_c', '丙招'), hit('jab_x', '戳'), hit('nip_x', '咬'),
    { id: 'call_x', name: '叫人', target: 'self', effects: [{ type: 'summon', enemy: 'helper_x', max: 1 }] },
    { id: 'owe_x', name: '延後', target: 'enemy', effects: [{ type: 'delayed_damage', power: 100, turns: 2 }] },
    { id: 'rest', name: '休息', target: 'self', effects: [{ type: 'heal', amount: 1 }] },
    { id: 'smash', name: '重擊', target: 'enemy', effects: [{ type: 'damage', fixed: 75 }] },
  ],
  enemies: [
    { id: 'window_x', name: '假視窗', stats: STATS, skills: [...MOVES, 'jab_x'],
      ai: [...[1, 2, 3, 4, 5, 6].map(windowRule), { skill: 'jab_x', weight: 0.02 }] },
    { id: 'caller_x', name: '假召喚者', stats: STATS, skills: ['jab_x', 'call_x'], ai: [{ skill: 'jab_x', weight: 1 }],
      phases: [{ hp_lte_pct: 60, add_ai: [{ skill: 'call_x', weight: 800, if: { allies_lte: 1 } }] }] },
    { id: 'helper_x', name: '假跟班', stats: STATS, skills: ['nip_x'], ai: [{ skill: 'nip_x', weight: 1 }] },
    { id: 'lender_x', name: '假延後者', stats: { ...STATS, atk: 20 }, skills: ['owe_x'], ai: [{ skill: 'owe_x', weight: 1 }] },
    { id: 'late_x', name: '假晚一步', stats: STATS, skills: ['move_a', 'move_c', 'jab_x'],
      ai: [{ skill: 'move_a', weight: 100 }, { skill: 'jab_x', weight: 0.02 }],
      phases: [{ hp_lte_pct: 30, add_ai: [{ skill: 'move_c', weight: 800 }] }] },
  ],
  items: [],
};

const P = (uid, over = {}) => unit(uid, 'party', { hp: 999, spd: 10, will: 0, eva: 0 }, { skills: ['rest', 'smash'], ...over });
const E = (uid, id, over = {}) => unit(uid, 'enemy', STATS, { id, ...over });
const step = (b) => (isPlayerTurn(b) ? act(b, { type: 'skill', skill: 'rest' }, data) : advanceEnemy(b, data));
function runActions(b, uid, n) {
  const actions = [];
  const log = [];
  for (let guard = 0; actions.length < n; guard++) {
    if (guard > 200) throw new Error('推進太多次');
    const r = step(b);
    b = r.battle;
    log.push(...r.log);
    actions.push(...r.log.filter((e) => e.type === 'action' && e.uid === uid));
  }
  return { battle: b, actions, log };
}
/** 決策層：某個種子、某個 acted 時 decideIntent 選到的技能。 */
const decide = (units, uid, seed) => decideIntent(mkBattle(units(), { rng: createRng(seed) }), uid, data).intent.skill;

describe('window_x：turn_gte 視窗', () => {
  it('第 n 次行動照視窗的招式（種子 1～1500，每個 n 最多 2 次例外）；n ≥ 7 全是 jab_x', () => {
    for (let n = 1; n <= 9; n++) {
      let off = 0;
      const want = n <= 6 ? MOVES[(n - 1) % 3] : 'jab_x';
      for (let seed = 1; seed <= 1500; seed++) {
        const skill = decide(() => [P('p0'), E('e0', 'window_x', { acted: n - 1 })], 'e0', seed);
        if (skill !== want) {
          off += 1;
          expect(skill, `n=${n} seed=${seed}`).toBe('jab_x');
        }
      }
      if (n <= 6) expect(off, `n=${n}`).toBeLessThanOrEqual(2);
      else expect(off, `n=${n}`).toBe(0);
    }
  });
  for (const st of ['sleep', 'bind']) {
    it(`${st} 被跳過的回合不推進：acted 不變，醒來接著同一招`, () => {
      let b = mkBattle([P('p0'), E('e0', 'window_x', { intent: { skill: 'move_a', target: 'p0' } })], { actor: 'p0' });
      let r = runActions(b, 'e0', 1);
      expect(r.actions.map((e) => e.skill)).toEqual(['move_a']);
      b = r.battle;
      expect(byUid(b, 'e0').intent.skill).toBe('move_b');
      while (!isPlayerTurn(b)) b = step(b).battle;
      b = applyBattleEffect(b, { type: 'status', status: st, chance: 100, turns: 1 }, 'p0', 'e0', data).battle;
      r = runActions(b, 'e0', 2);
      expect(r.log.filter((e) => e.type === `${st}_skip` && e.uid === 'e0')).toHaveLength(1);
      expect(r.actions.map((e) => e.skill)).toEqual(['move_b', 'move_c']);
      expect(byUid(r.battle, 'e0').acted).toBe(3);
    });
  }
});

describe('caller_x：allies_lte 與召喚上限', () => {
  const below = (units) => applyBattleEffect(mkBattle(units, { actor: 'p0' }), { type: 'damage', fixed: 50 }, 'p0', 'e0', data);
  it('越過門檻（走真的 checkPhases）後，只剩自己時幾乎都叫人；跟班在場時叫人不成立', () => {
    const alone = below([P('p0'), E('e0', 'caller_x')]);
    expect(alone.log.some((e) => e.type === 'phase' && e.uid === 'e0')).toBe(true);
    const withHelper = below([P('p0'), E('e0', 'caller_x'), E('e1', 'helper_x')]);
    let calls = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const a = decideIntent({ ...alone.battle, rng: createRng(seed) }, 'e0', data).intent.skill;
      if (a === 'call_x') calls += 1;
      expect(decideIntent({ ...withHelper.battle, rng: createRng(seed) }, 'e0', data).intent.skill).toBe('jab_x');
    }
    expect(calls).toBeGreaterThanOrEqual(395); // 理論 800／801
  });
  it('召喚到 max：第一次出現、第二次送 summon_failed；跟班的意圖是會傷人的招式', () => {
    const b = mkBattle([P('p0'), E('e0', 'caller_x')], { actor: 'e0' });
    const r1 = applyBattleEffect(b, { type: 'summon', enemy: 'helper_x', max: 1 }, 'e0', null, data);
    const ev = r1.log.find((e) => e.type === 'summon');
    expect(ev).toMatchObject({ source: 'e0', enemy: 'helper_x' });
    expect(byUid(r1.battle, ev.uid).intent).toEqual({ skill: 'nip_x', target: 'p0' });
    const r2 = applyBattleEffect(r1.battle, { type: 'summon', enemy: 'helper_x', max: 1 }, 'e0', null, data);
    expect(r2.log).toEqual([{ type: 'summon_failed', source: 'e0', enemy: 'helper_x' }]);
  });
});

describe('lender_x：敵人的延遲傷害', () => {
  const start = (revealed) => mkBattle([P('p0'), E('e0', 'lender_x', { stats: { ...STATS, atk: 20 }, intent: { skill: 'owe_x', target: 'p0' }, revealed })], { actor: 'e0' });
  it('記在我方身上，我方第 2 次輪到時結算', () => {
    let r = advanceEnemy(start(false), data);
    const set = r.log.find((e) => e.type === 'delayed_set');
    expect(set).toMatchObject({ source: 'e0', target: 'p0', turns: 2 });
    expect(r.log.some((e) => e.type === 'delayed_hit')).toBe(false); // 我方第 1 次輪到：只倒數
    expect(r.log.at(-1)).toEqual({ type: 'turn_start', uid: 'p0' });
    let b = r.battle;
    const more = runActions(b, 'e0', 1);
    b = more.battle;
    r = { log: more.log };
    while (!isPlayerTurn(b)) { const x = step(b); b = x.battle; r.log.push(...x.log); }
    expect(r.log.find((e) => e.type === 'delayed_hit')).toMatchObject({ uid: 'p0', source: 'e0', amount: set.amount });
  });
  it('揭露與否，記下的數值相同（同種子）', () => {
    const a = advanceEnemy(start(false), data).log.find((e) => e.type === 'delayed_set');
    const b = advanceEnemy(start(true), data).log.find((e) => e.type === 'delayed_set');
    expect(b.amount).toBe(a.amount);
  });
});

describe('late_x：階段加入的規則與加權', () => {
  it('意圖在越過門檻前已決定：越過後第一次行動照舊', () => {
    const b = mkBattle([P('p0'), E('e0', 'late_x', { intent: { skill: 'move_a', target: 'p0' } })], { actor: 'p0' });
    const r = act(b, { type: 'skill', skill: 'smash', target: 'e0' }, data);
    expect(r.log.some((e) => e.type === 'phase' && e.uid === 'e0')).toBe(true);
    expect(byUid(r.battle, 'e0').intent.skill).toBe('move_a');
    const { actions } = runActions(r.battle, 'e0', 1);
    expect(actions[0].skill).toBe('move_a');
  });
  it('之後 move_c 的比例落在 [0.873, 0.905]（8,000 個種子，理論 800／900.02 ≈ 0.8889，區間約 ±4.5 個標準差）', () => {
    const crossed = applyBattleEffect(mkBattle([P('p0'), E('e0', 'late_x')], { actor: 'p0' }), { type: 'damage', fixed: 75 }, 'p0', 'e0', data).battle;
    expect(byUid(crossed, 'e0').extraAi).toHaveLength(1);
    let c = 0;
    for (let seed = 1; seed <= 8000; seed++) if (decideIntent({ ...crossed, rng: createRng(seed) }, 'e0', data).intent.skill === 'move_c') c += 1;
    expect(c / 8000).toBeGreaterThanOrEqual(0.873);
    expect(c / 8000).toBeLessThanOrEqual(0.905);
  });
});
