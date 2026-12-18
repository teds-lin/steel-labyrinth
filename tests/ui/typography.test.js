// M7 文字規範：最小字級、文字顏色對比、像素字型（標題用）的字級與收錄字。
import { describe, it, expect, beforeAll } from 'vitest';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SRC = join(ROOT, 'web', 'src');

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : [];
  });
}

/**
 * woff2 字型的 cmap 收了哪些字（code point 的 Set）。只用 node 內建的 brotli，不靠套件：
 * 讀表格目錄（WOFF2 規格 5.2：flags 的低 6 位元是已知表格的編號、63 表示後面接 4 個字元的 tag；長度是 UIntBase128；
 * glyf、loca 的轉換版本 0 與其他表格的非 0 版本才有 transformLength），解開唯一的壓縮串流後照順序切出 cmap（cmap 不會被轉換），
 * 再讀 format 4、12 的子表（glyph 0 不算收錄）。
 */
const WOFF2_KNOWN_TAGS = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT',
  'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH',
  'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar',
  'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];
function woff2Cmap(buf) {
  if (buf.toString('latin1', 0, 4) !== 'wOF2') throw new Error('不是 woff2');
  const numTables = buf.readUInt16BE(12);
  const totalCompressed = buf.readUInt32BE(20);
  let off = 48;
  const base128 = () => { let r = 0; for (let i = 0; i < 5; i++) { const b = buf[off++]; r = r * 128 + (b & 0x7f); if (!(b & 0x80)) return r; } throw new Error('UIntBase128 太長'); };
  const tables = [];
  for (let i = 0; i < numTables; i++) {
    const flags = buf[off++];
    let tag;
    if ((flags & 0x3f) === 0x3f) { tag = buf.toString('latin1', off, off + 4); off += 4; } else tag = WOFF2_KNOWN_TAGS[flags & 0x3f];
    const version = (flags >> 6) & 3;
    let length = base128();
    const glyfLoca = tag === 'glyf' || tag === 'loca';
    if ((glyfLoca && version === 0) || (!glyfLoca && version !== 0)) length = base128(); // transformLength
    tables.push({ tag, length });
  }
  const data = brotliDecompressSync(buf.subarray(off, off + totalCompressed));
  let pos = 0; let cmap = null;
  for (const t of tables) { if (t.tag === 'cmap') cmap = data.subarray(pos, pos + t.length); pos += t.length; }
  if (!cmap) throw new Error('woff2 沒有 cmap');
  const cps = new Set();
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const o = cmap.readUInt32BE(8 + i * 8);
    const format = cmap.readUInt16BE(o);
    if (format === 4) {
      const segX2 = cmap.readUInt16BE(o + 6);
      const ends = o + 14; const starts = ends + segX2 + 2; const deltas = starts + segX2; const ranges = deltas + segX2;
      for (let s = 0; s < segX2 / 2; s++) {
        const end = cmap.readUInt16BE(ends + s * 2); const start = cmap.readUInt16BE(starts + s * 2);
        const delta = cmap.readInt16BE(deltas + s * 2); const ro = cmap.readUInt16BE(ranges + s * 2);
        for (let c = start; c <= end && c !== 0xffff; c++) {
          let g = ro === 0 ? (c + delta) & 0xffff : cmap.readUInt16BE(ranges + s * 2 + ro + (c - start) * 2);
          if (ro !== 0 && g) g = (g + delta) & 0xffff;
          if (g) cps.add(c);
        }
      }
    } else if (format === 12) {
      for (let k = 0; k < cmap.readUInt32BE(o + 12); k++) {
        const s = cmap.readUInt32BE(o + 16 + k * 12); const e = cmap.readUInt32BE(o + 20 + k * 12);
        for (let c = s; c <= e; c++) cps.add(c);
      }
    }
  }
  return cps;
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

  it('字型檔真的收了清單上的每一個字，也沒有多收（讀 woff2 的 cmap；改了清單卻沒重新抽字時這裡會失敗）', () => {
    const dir = join(ROOT, 'web', 'fonts');
    const want = new Set([...readFileSync(join(dir, 'sl-pixel.chars.txt'), 'utf8').replace(/\n/g, '')].map((c) => c.codePointAt(0)));
    const got = woff2Cmap(readFileSync(join(dir, 'sl-pixel.woff2')));
    expect(want.size).toBeGreaterThan(1000);
    expect([...want].filter((c) => !got.has(c)).map((c) => String.fromCodePoint(c)).join(''), '清單有、字型沒有').toBe('');
    expect([...got].filter((c) => !want.has(c)).map((c) => String.fromCodePoint(c)).join(''), '字型有、清單沒有').toBe('');
  });

  it('譜系的 field_labels（調查鍵、解鎖提示的名稱）也收錄', () => {
    const lineages = readdirSync(join(ROOT, 'web', 'data', 'lineages')).map((f) => JSON.parse(readFileSync(join(ROOT, 'web', 'data', 'lineages', f), 'utf8')));
    const labels = lineages.flatMap((l) => l.ranks.flatMap((r) => Object.values(r.field_labels ?? {})));
    expect(labels.length).toBeGreaterThan(10);
    const all = strings.pixelStrings(ROOT);
    for (const x of labels) expect(all, x).toContain(x);
    for (const x of labels) expect(font.pixelCovers(x), x).toBe(true);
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
