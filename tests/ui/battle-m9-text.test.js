// M9 戰鬥畫面文字：延遲結算的傷害、定身的中性說法、敵人的倒下訊息（defeat_text）。全部用假台詞與假 id。
import { describe, it, expect } from 'vitest';
import { describe as describeEv, delayedPart, defeatText, STATUS_NAMES } from '../../web/src/battle-view.js';
import { applyBattleEffect, defeat } from '../../web/src/core/battle/effects.js';
import { collectStrings } from '../../tools/lib/strings.mjs';
import { unit, mkBattle, byUid } from '../core/battle/helpers.js';

const labels = { p0: '甲', e0: '乙' };

describe('延遲結算的傷害：畫面文字', () => {
  it('記下、滿了、到期', () => {
    expect(describeEv({ type: 'delayed_set', source: 'p0', target: 'e0', amount: 12, turns: 2 }, labels, {})).toBe('乙身上記下了 12 點待結算的傷害（2 回合後）');
    expect(describeEv({ type: 'delayed_full', source: 'p0', target: 'e0' }, labels, {})).toBe('乙身上的待結算已經滿了');
    expect(describeEv({ type: 'delayed_hit', uid: 'e0', source: 'p0', amount: 12, hp: 3 }, labels, {})).toBe('乙的待結算到期，受到 12 點傷害');
  });
  it('狀態列：待結算合計；沒有時 null', () => {
    expect(delayedPart({ delayed: [{ amount: 5, turns: 1 }, { amount: 7, turns: 2 }] })).toBe('待結算12');
    expect(delayedPart({})).toBe(null);
    expect(delayedPart({ delayed: [] })).toBe(null);
  });
});

describe('增減益整筆擇一：保留舊的那一筆時的訊息', () => {
  it('kept 時說已經有同等以上的效果（一樣大時也是保留舊的）', () => {
    expect(describeEv({ type: 'buff', source: 'p0', target: 'e0', stat: 'eva', amount: 70, turns: 1, kept: true }, labels, {})).toBe('乙的閃避已經有同等以上的效果');
    expect(describeEv({ type: 'debuff', source: 'p0', target: 'e0', stat: 'def', pct: 30, turns: 2 }, labels, {})).toBe('乙的防禦下降了');
  });
});

describe('定身：中性的狀態名稱與說法', () => {
  it('狀態名稱與跳過行動的訊息', () => {
    expect(STATUS_NAMES.bind).toBe('定身');
    expect(describeEv({ type: 'bind_skip', uid: 'e0' }, labels, {})).toBe('乙動彈不得');
  });
});

describe('defeat_text：敵人的倒下訊息', () => {
  const data = { enemies: [{ id: 'mob_a', name: '假敵甲', defeat_text: '化成一攤水' }, { id: 'mob_b', name: '假敵乙', defeat_text: '{name}散成了一陣煙' }, { id: 'mob_c', name: '假敵丙' }], items: [], skills: [] };
  const kill = (id) => {
    const b = mkBattle([unit('p0', 'party'), unit('e0', 'enemy', {}, { id })]);
    const log = [];
    defeat(b, byUid(b, 'e0'), data, log);
    return log.find((e) => e.type === 'defeated');
  };
  it('事件帶 defeat_text；沒有的敵人、我方不帶', () => {
    expect(kill('mob_a')).toEqual({ type: 'defeated', uid: 'e0', defeat_text: '化成一攤水' });
    expect(kill('mob_c')).toEqual({ type: 'defeated', uid: 'e0' });
    const b = mkBattle([unit('p0', 'party'), unit('e0', 'enemy', {}, { id: 'mob_a' })]);
    const log = [];
    defeat(b, byUid(b, 'p0'), data, log);
    expect(log.find((e) => e.type === 'defeated')).toEqual({ type: 'defeated', uid: 'p0' });
  });
  it('訊息：不含 {name} 接在名字後面；含 {name} 就代入；沒有時「倒下了」', () => {
    expect(describeEv(kill('mob_a'), labels, data)).toBe('乙化成一攤水');
    expect(describeEv(kill('mob_b'), labels, data)).toBe('乙散成了一陣煙');
    expect(describeEv(kill('mob_c'), labels, data)).toBe('乙倒下了');
    expect(defeatText('丁', '  ')).toBe('丁倒下了');
  });
  it('字串匯出包含 defeat_text', () => {
    expect(collectStrings({ enemies: [{ id: 'mob_a', name: '假敵甲', defeat_text: '化成一攤水' }] })).toContainEqual({ unique_id: 'enemies.json#mob_a.defeat_text', text: '化成一攤水' });
  });
});
