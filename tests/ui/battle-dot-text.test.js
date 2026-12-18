// 持續傷害（灼燒、中毒）與「一招解除多種狀態」的戰鬥畫面文字、狀態列、音效鍵。全部用假 id。
import { describe, it, expect } from 'vitest';
import { describe as describeEv, dotParts, STATUS_NAMES } from '../../web/src/battle-view.js';
import { battleEventKey } from '../../web/src/audio/events.js';
import { DOT_KINDS } from '../../web/src/core/battle/effects.js';

const labels = { p0: '甲', e0: '乙' };

describe('持續傷害：畫面文字', () => {
  it('種類都有名稱', () => {
    for (const k of DOT_KINDS) expect(STATUS_NAMES[k], k).toBeTruthy();
    expect(STATUS_NAMES.burn).toBe('灼燒');
    expect(STATUS_NAMES.poison).toBe('中毒');
  });
  it('施加、保留舊的、每回合扣血', () => {
    expect(describeEv({ type: 'dot', source: 'p0', target: 'e0', kind: 'burn', amount: 6, turns: 3 }, labels, {})).toBe('乙被灼燒，接下來 3 回合每回合受到 6 點傷害');
    expect(describeEv({ type: 'dot', source: 'p0', target: 'e0', kind: 'poison', amount: 2, turns: 2 }, labels, {})).toBe('乙中毒了，接下來 2 回合每回合受到 2 點傷害');
    expect(describeEv({ type: 'dot', source: 'p0', target: 'e0', kind: 'burn', amount: 9, turns: 1, kept: true }, labels, {})).toBe('乙身上已經有同等以上的灼燒');
    expect(describeEv({ type: 'dot_hit', uid: 'e0', kind: 'burn', amount: 6, hp: 10 }, labels, {})).toBe('乙因灼燒受到 6 點傷害');
    expect(describeEv({ type: 'dot_hit', uid: 'e0', kind: 'poison', amount: 2, hp: 10 }, labels, {})).toBe('乙因中毒受到 2 點傷害');
    expect(describeEv({ type: 'expire', uid: 'e0', kind: 'dot', key: 'burn' }, labels, {})).toBe(null);
  });
  it('解除：照一般狀態的寫法', () => {
    expect(describeEv({ type: 'cure', source: 'p0', target: 'e0', status: 'poison' }, labels, {})).toBe('乙的中毒解除了');
    expect(describeEv({ type: 'cure_none', source: 'p0', target: 'e0', status: 'burn' }, labels, {})).toBe('乙沒有灼燒');
  });
  it('狀態列：灼燒、中毒加上剩下的回合數（固定順序）；沒有時空陣列', () => {
    expect(dotParts({ dot: { poison: { amount: 2, turns: 1 }, burn: { amount: 6, turns: 3 } } })).toEqual(['灼燒3', '中毒1']);
    expect(dotParts({})).toEqual([]);
    expect(dotParts({ dot: {} })).toEqual([]);
  });
  it('音效：施加響狀態音（保留舊的不響），每回合扣血不響', () => {
    expect(battleEventKey({ type: 'dot', source: 'p0', target: 'e0', kind: 'burn', amount: 6, turns: 3 })).toBe('battle.status');
    expect(battleEventKey({ type: 'dot', source: 'p0', target: 'e0', kind: 'burn', amount: 6, turns: 3, kept: true })).toBe(null);
    expect(battleEventKey({ type: 'dot_hit', uid: 'e0', kind: 'burn', amount: 6, hp: 1 })).toBe(null);
  });
});

describe('一招解除多種狀態：一種都沒解除時只有一行', () => {
  it('statuses 的 cure_none', () => {
    expect(describeEv({ type: 'cure_none', source: 'p0', target: 'e0', statuses: ['sleep', 'confuse'] }, labels, {})).toBe('乙沒有這招能解除的狀態');
  });
});
