// M7 光影：依地圖的環境（amb）決定黑暗程度、色調、霧、提燈；夢境地圖沿用夢境效果，不套光影。
import { describe, it, expect, beforeAll } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAPS = fileURLToPath(new URL('../../web/data/maps/', import.meta.url));
const maps = readdirSync(MAPS).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(MAPS, f), 'utf8')));

let L;
let grid;
beforeAll(async () => {
  globalThis.window ??= { location: { search: '', hostname: 'localhost' }, devicePixelRatio: 1 };
  L = await import('../../web/src/lighting.js');
  grid = await import('../../web/src/core/grid.js');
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

describe('clusterLights：相鄰的同種光源合併成一盞（不然疊加的暖色光會過曝成白色）', () => {
  it('同種、距離 ≤ 1.5 格的光源合併；位置取平均、半徑略增但不超過 1.6 倍；不同種不合併', () => {
    const lamp = { r: 60, color: 0xffb060, strength: 1, kind: 'lamp_lens' };
    const out = L.clusterLights([
      { ...lamp, x: 0, y: 0 }, { ...lamp, x: 24, y: 0 }, { ...lamp, x: 48, y: 0 },
      { ...lamp, x: 300, y: 0 },
      { r: 30, color: 0xffc070, strength: 0.45, kind: 'window', x: 12, y: 0 },
    ]);
    const lens = out.filter((l) => l.kind === 'lamp_lens').sort((a, b) => a.x - b.x);
    expect(lens).toHaveLength(2);
    expect(lens[0].x).toBe(24);
    expect(lens[0].r).toBeGreaterThan(60);
    expect(lens[0].r).toBeLessThanOrEqual(96);
    expect(lens[0].strength).toBeLessThanOrEqual(1);
    expect(out.filter((l) => l.kind === 'window')).toHaveLength(1);
  });

  it('真實地圖：合併後每張地圖的暖色光不會在同一處疊超過 2 層（避免過曝）', () => {
    for (const m of maps) {
      if (L.isDreamLike(m)) continue;
      const raw = [];
      const { width, height } = grid.mapSize(m); // 和執行期一樣用 mapSize／tileIdAt 讀地圖
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const kind = grid.tileIdAt(m, x, y);
          const src = L.lightSource(kind);
          if (src) raw.push({ ...src, kind, x: x * 24 + 12, y: y * 24 + 8 });
        }
      }
      const lights = L.clusterLights(raw);
      for (const a of lights) {
        const near = lights.filter((b) => b !== a && b.kind === a.kind && Math.hypot(a.x - b.x, a.y - b.y) < 36);
        expect(near.length, `${m.id} ${a.kind} @${a.x},${a.y}`).toBe(0);
      }
    }
  });
});

describe('個別地圖', () => {
  it('燈塔一樓不會暗到看不見（≤ 0.45）；下水道的提燈比較大', () => {
    const by = (id) => L.lightingFor(maps.find((m) => m.id === id));
    expect(by('lighthouse').dark).toBeLessThanOrEqual(0.45);
    expect(by('sewer_entry').lanternR).toBeGreaterThan(by('street').lanternR);
  });
});

describe('vignetteParams：四周變暗的參數（後製特效的 uv 座標，y 從畫面底部往上算）', () => {
  it('中心對準地圖可視範圍的中心（y 翻轉）；可視範圍四角都在半徑內（超出半徑會變全黑硬邊）', async () => {
    const { vignetteParams } = await import('../../web/src/map-lighting.js');
    const cam = { x: 0, y: 124, width: 720, height: 816 };
    const p = vignetteParams(cam, 720, 1280);
    expect(p.x).toBeCloseTo(0.5, 6);
    expect(p.y).toBeCloseTo(1 - (124 + 408) / 1280, 6);
    for (const [cx, cy] of [[0, 124], [720, 124], [0, 940], [720, 940]]) {
      const d = Math.hypot(cx / 720 - p.x, (1 - cy / 1280) - p.y);
      expect(d, `${cx},${cy}`).toBeLessThan(p.radius);
    }
  });
});
