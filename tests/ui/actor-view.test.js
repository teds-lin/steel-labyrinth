// M7 第 5 階段：走路角色的位置、深度與方向（web/src/actor-view.js）。
import { describe, it, expect } from 'vitest';
import { ACTOR_ORIGIN_Y, actorDepth, faceToward, nextFoot, OPPOSITE_DIR } from '../../web/src/actor-view.js';
import { DOLL_H } from '../../web/src/doll.js';
import { TILE } from '../../web/src/config.js';
import { DARK_DEPTH, FOG_DEPTH } from '../../web/src/map-lighting.js';

describe('走路角色的位置與深度', () => {
  it('原點讓腳底對齊格子底部：中心往下半格是圖的底邊、往上突出 DOLL_H − TILE 像素', () => {
    const center = 5 * TILE + TILE / 2;
    const top = center - ACTOR_ORIGIN_Y * DOLL_H;
    const bottom = top + DOLL_H;
    expect(bottom).toBe(6 * TILE);
    expect(top).toBe(5 * TILE - (DOLL_H - TILE));
    expect(Number.isInteger(top)).toBe(true); // 像素圖對齊整數像素
  });
  it('越下面越前面，而且一定在霧與黑暗層之下', () => {
    expect(actorDepth(100)).toBeGreaterThan(actorDepth(99));
    expect(actorDepth(999 * TILE)).toBeLessThan(FOG_DEPTH);
    expect(actorDepth(999 * TILE)).toBeLessThan(DARK_DEPTH);
    expect(actorDepth(0)).toBe(10);
    expect(actorDepth(NaN)).toBe(10);
  });
});

describe('方向與踏步', () => {
  it('NPC 轉向主角：主角朝哪邊，NPC 朝反方向；方向不明時朝下', () => {
    expect(faceToward('up')).toBe('down');
    expect(faceToward('left')).toBe('right');
    expect(faceToward(undefined)).toBe('down');
    for (const [a, b] of Object.entries(OPPOSITE_DIR)) expect(OPPOSITE_DIR[b]).toBe(a);
  });
  it('左右腳輪流', () => {
    expect(nextFoot(2)).toBe(1);
    expect(nextFoot(1)).toBe(2);
    expect(nextFoot(undefined)).toBe(1);
  });
});
