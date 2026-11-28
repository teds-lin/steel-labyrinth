// M7 光影：依地圖的環境（amb）決定黑暗程度、色調、霧、提燈；夢境地圖沿用夢境效果，不套光影。
import { describe, it, expect, beforeAll } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAPS = fileURLToPath(new URL('../../web/data/maps/', import.meta.url));
const maps = readdirSync(MAPS).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(MAPS, f), 'utf8')));

let L;
beforeAll(async () => {
  globalThis.window ??= { location: { search: '', hostname: 'localhost' }, devicePixelRatio: 1 };
  L = await import('../../web/src/lighting.js');
});

describe('lightingFor', () => {
  it('每張現實地圖都有光影設定；黑暗程度在 0～0.75（再暗就看不清楚地圖）', () => {
    for (const m of maps) {
      if (L.isDreamLike(m)) continue;
      const p = L.lightingFor(m);
      expect(p, m.id).not.toBeNull();
      expect(p.dark, m.id).toBeGreaterThanOrEqual(0);
      expect(p.dark, m.id).toBeLessThanOrEqual(0.75);
      expect(Number.isInteger(p.color), m.id).toBe(true);
    }
  });

  it('沒有環境音的地圖（夢境鐘塔）不套光影', () => {
    const towers = maps.filter((m) => !m.amb);
    expect(towers.length).toBeGreaterThan(0);
    for (const m of towers) expect(L.lightingFor(m), m.id).toBeNull();
  });

  it('雨夜街道比室內暗；下水道最暗而且有提燈；黎明的事務所最亮', () => {
    const by = (id) => L.lightingFor(maps.find((m) => m.id === id));
    expect(by('street').dark).toBeGreaterThan(by('office').dark);
    expect(by('sewer_entry').dark).toBeGreaterThanOrEqual(by('street').dark);
    expect(by('sewer_entry').lantern).toBe(true);
    for (const m of maps) if (!L.isDreamLike(m) && m.id !== 'office_dawn') expect(by('office_dawn').dark, m.id).toBeLessThanOrEqual(by(m.id).dark);
  });

  it('光源：glow 地形的光照半徑（邏輯像素）都大於一格', () => {
    for (const id of ['gas_lamp', 'wall_lamp', 'candle_stand', 'lamp_lens', 'stained_glass', 'clock_face']) {
      expect(L.lightRadius(id), id).toBeGreaterThan(24);
    }
    expect(L.lightRadius('cobblestone')).toBe(0);
  });
});

describe('閃爍規範（光敏性安全）', () => {
  it('燈光搖曳週期 ≥ 1 秒，亮度變化 ≤ 15%：1 秒內不會有 3 次明暗交替', () => {
    expect(L.FLICKER.periodMs).toBeGreaterThanOrEqual(1000);
    expect(L.FLICKER.depth).toBeLessThanOrEqual(0.15);
  });
});
