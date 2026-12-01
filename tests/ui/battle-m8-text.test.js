// M8 戰鬥的新狀態與事件在戰鬥紀錄裡的文字（battle-view 的 STATUS_NAMES、describe）。
import { describe as group, it, expect } from 'vitest';
import { describe, STATUS_NAMES } from '../../web/src/battle-view.js';
import { BATTLE_STATUSES } from '../../web/src/core/battle/effects.js';

const labels = { p0: '艾琳', p1: '艾妲', e0: '霧行者A', e1: '霧行者B' };

group('M8 戰鬥紀錄的文字', () => {
  it('每個戰鬥狀態都有中文名稱', () => {
    for (const s of BATTLE_STATUSES) expect(STATUS_NAMES[s], s).toBeTruthy();
  });
  it('誤認、轉向、噩夢、解除狀態都有紀錄文字', () => {
    expect(describe({ type: 'deceived', uid: 'e0', target: 'e1' }, labels, {})).toBe('霧行者A把霧行者B誤認成敵人！');
    expect(describe({ type: 'misdirect', uid: 'p0', target: 'e1' }, labels, {})).toBe('艾琳的攻擊轉向了霧行者B！');
    expect(describe({ type: 'nightmare', uid: 'e0', amount: 4 }, labels, {})).toBe('霧行者A在噩夢中受到 4 點傷害');
    expect(describe({ type: 'cure', target: 'p1', status: 'silence' }, labels, {})).toBe('艾妲的禁聲解除了');
    expect(describe({ type: 'status', target: 'p0', status: 'decoy' }, labels, {})).toBe('艾琳身邊出現了分身');
    expect(describe({ type: 'status', target: 'p0', status: 'stance' }, labels, {})).toBe('艾琳擺出了定式');
    expect(describe({ type: 'status', target: 'e0', status: 'deceived' }, labels, {})).toBe('霧行者A陷入誤認');
  });
  it('敵人中狀態當下改寫意圖、沒有效果、沒有可以解除的狀態', () => {
    expect(describe({ type: 'misdirect', uid: 'e0', target: 'p1', intent: true }, labels, {})).toBe('霧行者A的目標轉向了艾妲！');
    expect(describe({ type: 'status_no_effect', target: 'e0', status: 'nightmare' }, labels, {})).toBe('對霧行者A沒有效果');
    expect(describe({ type: 'cure_none', target: 'p1', status: 'sleep' }, labels, {})).toBe('艾妲沒有睡眠');
  });
});
