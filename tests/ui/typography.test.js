// M7 文字規範：最小字級、文字顏色對比、像素字型（標題用）的字級與收錄字。
import { describe, it, expect, beforeAll } from 'vitest';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SRC = join(ROOT, 'web', 'src');

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : [];
  });
}

/** WCAG 相對亮度與對比。 */
function lum(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f((n >> 16) & 255) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255);
}
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

let config;
let font;
let strings;
beforeAll(async () => {
  globalThis.window ??= { location: { search: '', hostname: 'localhost' }, devicePixelRatio: 1 };
  config = await import('../../web/src/config.js');
  font = await import('../../web/src/ui/pixel-font.js');
  strings = await import('../../tools/lib/pixel-font-strings.mjs');
});

describe('最小字級', () => {
  /**
   * 例外（明確列出）：
   * - battle-view.js 的 HELP_BOX.minFontSize 12：技能說明太長時才縮到 12px 塞進兩行，一般是 15px。
   * - 像素字型的 pixelSize(2)＝12px：這是字型原生的像素格大小（筆畫最清楚），只在名稱太長時當作退路（fitPixel 的 min: 2）。
   */
  const ALLOWED = [/battle-view\.js:\d+ +minFontSize: 12/];
  it('web/src 裡所有寫死的字級都 ≥ 13px（邏輯像素；畫布 2 倍＝26 個畫布像素），大小寫都檢查', () => {
    const bad = [];
    for (const f of walk(SRC)) {
      const lines = readFileSync(f, 'utf8').split('\n');
      lines.forEach((line, i) => {
        for (const m of line.matchAll(/(\w*)[Ff]ont[Ss]ize:\s*['"]?(\d+(?:\.\d+)?)(?:px)?['"]?/g)) {
          const hit = `${f.slice(ROOT.length)}:${i + 1}  ${m[0]}`;
          if (Number(m[2]) < 13 && !ALLOWED.some((re) => re.test(hit))) bad.push(hit);
        }
      });
    }
    expect(bad).toEqual([]);
  });

  it('index.html 的 CSS 字級（DOM 輸入框、聊天訊息）也都 ≥ 13px', () => {
    const html = readFileSync(join(ROOT, 'web', 'index.html'), 'utf8');
    const bad = [...html.matchAll(/font(?:-size)?:\s*(\d+(?:\.\d+)?)px/g)].filter((m) => Number(m[1]) < 13).map((m) => m[0]);
    expect(bad).toEqual([]);
  });
});

describe('文字顏色對比（WCAG AA 4.5:1）', () => {
  it('一般、次要、強調、停用文字在底色與面板上都 ≥ 4.5:1', () => {
    const { COLORS } = config;
    for (const fg of ['text', 'textDim', 'textGas', 'textDisabled']) {
      for (const bg of ['bg', 'panel']) {
        expect(contrast(COLORS[fg], hex(COLORS[bg])), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('像素字型（標題用）', () => {
  it('字級只能是 12px 的整數倍（字型 1 em＝12 像素格；邏輯 12px 在 2 倍畫布上剛好放大 2 倍）', () => {
    const { PIXEL_FONT, pixelSize } = font;
    expect(PIXEL_FONT).toMatch(/SL Pixel/);
    expect(pixelSize(2)).toBe('12px');
    expect(pixelSize(3)).toBe('18px');
    expect(pixelSize(4)).toBe('24px');
    expect(() => pixelSize(2.5)).toThrow();
    expect(() => pixelSize(1)).toThrow(); // 6px 太小
  });

  it('字型檔、授權檔與收錄字清單都在；字型名稱不是保留名稱 Cubic／俐方體', () => {
    const dir = join(ROOT, 'web', 'fonts');
    expect(existsSync(join(dir, 'sl-pixel.woff2'))).toBe(true);
    expect(existsSync(join(dir, 'OFL.txt'))).toBe(true);
    // 字型在程式裡用 FontFace 註冊，網址經過 assetUrl()（正式版加上版本號，和其他資源一致）；
    // 不可寫在 index.html 的 <style> 或 preload：發布工具不會改寫 <style> 裡的網址，兩邊會對不上
    const html = readFileSync(join(ROOT, 'web', 'index.html'), 'utf8');
    expect(html).not.toMatch(/sl-pixel\.woff2/);
    const js = readFileSync(join(ROOT, 'web', 'src', 'ui', 'pixel-font.js'), 'utf8');
    expect(js).toMatch(/new FontFace\(/);
    expect(js).toMatch(/assetUrl\(['"]fonts\/sl-pixel\.woff2['"]\)/);
    expect(js).not.toMatch(/(Cubic|俐方體)['"]/);
  });

  it('收錄字清單、遊戲內的收錄字（pixel-charset.js）、抽字時記下的雜湊三者一致（改了清單就要重新抽字）', async () => {
    const dir = join(ROOT, 'web', 'fonts');
    const chars = readFileSync(join(dir, 'sl-pixel.chars.txt'), 'utf8');
    const { PIXEL_CHARS } = await import('../../web/src/ui/pixel-charset.js');
    expect(PIXEL_CHARS).toBe(chars);
    const { createHash } = await import('node:crypto');
    expect(readFileSync(join(dir, 'sl-pixel.chars.sha256'), 'utf8').trim()).toBe(createHash('sha256').update(chars, 'utf8').digest('hex'));
    expect(strings.pixelCharset(ROOT)).toBe(chars); // 清單是最新的（資料或程式新增的字都已收錄）
  });

  it('pixelCovers：只有全部的字都收錄時才用像素字型（玩家自取的名字常有缺字）', () => {
    expect(font.pixelCovers('鋼鐵迷都')).toBe(true);
    expect(font.pixelCovers('選單\n存檔')).toBe(true);
    expect(font.pixelCovers('鋼鐵迷都🙂')).toBe(false);
    expect(font.pixelCovers('')).toBe(true);
  });

  it('所有用像素字型顯示的字串（標題、地名、章節名、選單標題）都在收錄字清單裡', () => {
    const chars = new Set([...readFileSync(join(ROOT, 'web', 'fonts', 'sl-pixel.chars.txt'), 'utf8').replace(/\n/g, '')]);
    const missing = new Set();
    for (const s of strings.pixelStrings(ROOT)) for (const ch of s) if (!/\s/.test(ch) && !chars.has(ch)) missing.add(ch);
    expect([...missing].join('')).toBe('');
  });
});
