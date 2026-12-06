// M7 第 5 階段：走路角色的紙娃娃（web/src/doll.js）與角色設定（web/src/doll-cast.js）。
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  dollPixels, dollRegions, dollProblems, dollPalette, walkFrameName,
  DOLL_W, DOLL_H, DOLL_DIRS, DOLL_FRAMES, DOLL_OUTLINE, ACC_STYLES,
} from '../../web/src/doll.js';
import { DOLL_CAST } from '../../web/src/doll-cast.js';

const MAPS = resolve(import.meta.dirname, '../../web/data/maps');
const mapSprites = new Set(readdirSync(MAPS).flatMap((f) => (JSON.parse(readFileSync(resolve(MAPS, f), 'utf8')).objects ?? []).map((o) => o.sprite)));
const names = Object.keys(DOLL_CAST);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

describe('紙娃娃設定', () => {
  it.each(names)('%s：設定沒有錯誤', (name) => {
    expect(dollProblems(DOLL_CAST[name])).toEqual([]);
  });
  it('除了主角，每個角色都真的出現在地圖上（沒有用不到的設定）', () => {
    expect(names.filter((n) => n !== 'hero' && !mapSprites.has(n))).toEqual([]);
  });
  it('地圖上的人類角色都有走路圖（新增 NPC 時要補設定）', () => {
    const humans = ['ada', 'boatman', 'deserter', 'florist', 'foreman', 'guest_nine', 'guest_three', 'herb', 'hush_monk', 'inspector',
      'landlady', 'lina', 'marlo', 'matilda', 'newsboy', 'oswald', 'owen', 'patrolman', 'tide_priest', 'usher', 'white_lamp_man'];
    expect(humans.filter((n) => !Object.hasOwn(DOLL_CAST, n))).toEqual([]);
  });
  it('非人類（物件、怪物、羅絲的鐵籠）不畫成走路角色', () => {
    for (const n of ['rose_cage', 'fogwalker', 'silent_hauler', 'notice_board', 'unknown']) expect(Object.hasOwn(DOLL_CAST, n)).toBe(false);
  });
  it('未知的樣式、顏色欄位、色盤外的顏色都會被報出', () => {
    expect(dollProblems({ body: 'cape' })).toEqual(['body「cape」不存在']);
    expect(dollProblems({ hair: 'mohawk', hat: 'crown' })).toHaveLength(2);
    expect(dollProblems({ face: ['beard'], acc: ['sword'] })).toHaveLength(2);
    expect(dollProblems({ colors: { cape: 'k' } })).toEqual(['colors 的「cape」不存在']);
    expect(dollProblems({ acc: ['apron', 'shackles'] })).toEqual(['acc「apron」不能和「shackles」一起用']);
    expect(dollProblems({ acc: ['shackles', 'lantern', 'shawl'] })).toHaveLength(2);
    expect(dollProblems({ acc: ['highcollar', 'pin', 'chain', 'scarf', 'bells', 'shackles'] })).toEqual([]);
    expect(dollProblems({ colors: { top: '#ff0000' } })).toEqual(['colors 的「top: #ff0000」不在 PAL 裡']);
    expect(() => dollPixels({ body: 'cape' }, 'down', 0)).toThrow();
    expect(() => dollPixels({}, 'north', 0)).toThrow();
    expect(() => dollPixels({}, 'down', 3)).toThrow();
  });
  it('缺少必要的顏色（例如有腿卻沒填下身色）會丟錯，不會靜默畫成黑色', () => {
    expect(() => dollPixels({ colors: { top: 'c' } }, 'down', 0)).toThrow(/bottom/);
  });
});

describe('紙娃娃畫面', () => {
  const palette = dollPalette();
  for (const name of names) {
    describe(name, () => {
      const cfg = DOLL_CAST[name];
      it('12 格都是 24×32，只用色盤色與推算出的顏色', () => {
        for (const dir of DOLL_DIRS) for (let f = 0; f < DOLL_FRAMES; f++) {
          const px = dollPixels(cfg, dir, f);
          expect(px).toHaveLength(DOLL_H);
          for (const row of px) {
            expect(row).toHaveLength(DOLL_W);
            for (const c of row) if (c) expect(palette.has(c), `${dir}${f} 的 ${c}`).toBe(true);
          }
        }
      });
      it('腳底在最下面：第 30 列有鞋子（或長袍下襬），第 31 列是外框', () => {
        for (const dir of DOLL_DIRS) for (let f = 0; f < DOLL_FRAMES; f++) {
          const px = dollPixels(cfg, dir, f);
          expect(px[30].some((c) => c && c !== DOLL_OUTLINE), `${dir}${f}`).toBe(true);
          expect(px[31].every((c) => c === null || c === DOLL_OUTLINE), `${dir}${f}`).toBe(true);
        }
      });
      it('看得出輪廓：外框圍住整個人，四個角落是透明的', () => {
        const px = dollPixels(cfg, 'down', 0);
        expect(px.flat().filter((c) => c === DOLL_OUTLINE).length).toBeGreaterThan(40);
        expect([px[31][0], px[31][23], px[0][0]]).toEqual([null, null, null]);
      });
      it('右向是左向的水平翻轉', () => {
        for (let f = 0; f < DOLL_FRAMES; f++) {
          const left = dollPixels(cfg, 'left', f);
          const right = dollPixels(cfg, 'right', f);
          expect(same(right, left.map((row) => [...row].reverse())), `格 ${f}`).toBe(true);
        }
      });
      it('三格都不一樣（站立、左腳、右腳）', () => {
        for (const dir of DOLL_DIRS) {
          const [a, b, c] = [0, 1, 2].map((f) => dollRegions(cfg, dir, f));
          expect(same(a, b) || same(a, c) || same(b, c), dir).toBe(false);
        }
      });
      it('正面看得到臉、背面看不到眼睛', () => {
        const front = dollRegions(cfg, 'down', 0).flat();
        const back = dollRegions(cfg, 'up', 0).flat();
        expect(back.includes('E')).toBe(false);
        // 霧臉的角色沒有眼睛，其他人正面要有兩隻眼睛
        const fog = (cfg.face ?? []).includes('fog');
        expect(front.filter((r) => r === 'E').length).toBe(fog ? 0 : 2);
      });
    });
  }
});

describe('鐐銬（shackles）', () => {
  const cfg = { body: 'coat', colors: { top: 'c', bottom: 'C' }, acc: ['shackles'] };
  const metal = (rows) => rows.flatMap((row, y) => row.map((r, x) => (r === 'M' ? [x, y] : null))).filter(Boolean);
  it('是配件樣式之一', () => {
    expect(ACC_STYLES).toContain('shackles');
    expect(dollProblems(cfg)).toEqual([]);
  });
  it('正面：兩個鐐環在手腕（身體左右各一）、中間有短鍊相連；雙手併在身前，不再垂在身體兩側', () => {
    for (let f = 0; f < DOLL_FRAMES; f++) {
      const rows = dollRegions(cfg, 'down', f);
      const m = metal(rows);
      expect(m.length, `格 ${f}`).toBeGreaterThanOrEqual(5);
      expect(m.every(([, y]) => y >= 18 && y <= 23), `格 ${f}`).toBe(true);
      expect(m.some(([x]) => x < 11) && m.some(([x]) => x > 12), `格 ${f}：左右各一個鐐環`).toBe(true);
      expect(m.some(([x]) => x === 11 || x === 12), `格 ${f}：中間的鍊子`).toBe(true);
      // 鐐環旁邊就是手（N）
      const hands = rows.flatMap((row, y) => row.map((r, x) => (r === 'N' ? [x, y] : null))).filter(Boolean);
      expect(hands.length, `格 ${f}`).toBeGreaterThan(0);
      expect(hands.every(([x]) => x >= 8 && x <= 15), `格 ${f}：手在身前`).toBe(true);
      for (let y = 18; y < DOLL_H; y++) for (const x of [0, 1, 2, 3, 4, 5, 6, 17, 18, 19, 20, 21, 22, 23]) expect(rows[y][x], `格 ${f} (${x},${y})`).toBe('.');
    }
  });
  it('側面看得到一點（手伸在身前）、背面看不到鐵', () => {
    for (let f = 0; f < DOLL_FRAMES; f++) {
      const side = metal(dollRegions(cfg, 'left', f));
      expect(side.length, `格 ${f}`).toBeGreaterThanOrEqual(1);
      expect(side.length, `格 ${f}`).toBeLessThanOrEqual(4);
      expect(side.some(([x]) => x < 9), `格 ${f}：鐵在身體前方`).toBe(true);
      expect(metal(dollRegions(cfg, 'up', f))).toEqual([]);
    }
  });
  it('背心的袖子（V）也一樣改成併在身前', () => {
    const rows = dollRegions({ ...cfg, body: 'vest', colors: { ...cfg.colors, under: 'w' } }, 'down', 0);
    for (let y = 18; y < DOLL_H; y++) for (const x of [6, 17]) expect(rows[y][x], `(${x},${y})`).toBe('.');
    for (let y = 19; y < DOLL_H; y++) for (const x of [7, 16]) expect(rows[y][x], `(${x},${y})`).toBe('.');
    expect(rows.flat().includes('R')).toBe(false);
    expect(rows[19][8]).toBe('V'); // 前臂是袖子色
  });
  it('theo_bound 和 theo 同一套外觀，只多了鐐銬', () => {
    const { acc = [], ...rest } = DOLL_CAST.theo;
    expect(DOLL_CAST.theo_bound).toEqual({ ...rest, acc: [...acc, 'shackles'] });
  });
});

describe('格名', () => {
  it('方向加格數', () => {
    expect(walkFrameName('down', 0)).toBe('down0');
    expect(walkFrameName('left', 2)).toBe('left2');
  });
});
