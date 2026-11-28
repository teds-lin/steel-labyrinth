// M7 招牌畫面：崩解越高畫面越褪色；殘響發動時畫面短暫泛成舊照片色。只改畫面，不影響規則；符合光敏性安全。
import { describe, it, expect, beforeAll } from 'vitest';

let F;
beforeAll(async () => {
  globalThis.window ??= { location: { search: '', hostname: 'localhost' }, devicePixelRatio: 1 };
  F = await import('../../web/src/signature-fx.js');
});

describe('collapseSaturation：崩解值 → 飽和度調整（負數＝褪色）', () => {
  it('20 以下不變；之後線性褪色，100 時 -0.55；超出範圍會夾住', () => {
    const s = F.collapseSaturation;
    expect(s(0)).toBe(0);
    expect(s(20)).toBe(0);
    expect(s(60)).toBeCloseTo(-0.275, 6);
    expect(s(100)).toBeCloseTo(-0.55, 6);
    expect(s(150)).toBeCloseTo(-0.55, 6);
    expect(s(-5)).toBe(0);
    expect(s(null)).toBe(0);
  });

  it('單調：崩解越高褪得越多', () => {
    let prev = 1;
    for (let c = 0; c <= 100; c += 5) {
      const v = F.collapseSaturation(c);
      expect(v).toBeLessThanOrEqual(prev);
      prev = v;
    }
  });
});

describe('殘響的舊照片色（光敏性安全）', () => {
  it('一次只有一個淡入淡出，兩次之間至少 1 秒：1 秒內不會有 3 次明暗交替', () => {
    const { ECHO_PULSE } = F;
    expect(ECHO_PULSE.inMs + ECHO_PULSE.holdMs + ECHO_PULSE.outMs).toBeLessThanOrEqual(ECHO_PULSE.minIntervalMs);
    expect(ECHO_PULSE.minIntervalMs).toBeGreaterThanOrEqual(1000);
    expect(ECHO_PULSE.alpha).toBeLessThanOrEqual(0.75);
  });

  it('canPulse：距離上次觸發不到 minIntervalMs 時不再觸發', () => {
    const { canPulse, ECHO_PULSE } = F;
    expect(canPulse(null, 0)).toBe(true);
    expect(canPulse(1000, 1000 + ECHO_PULSE.minIntervalMs - 1)).toBe(false);
    expect(canPulse(1000, 1000 + ECHO_PULSE.minIntervalMs)).toBe(true);
  });
});
