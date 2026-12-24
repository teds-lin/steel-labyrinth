// 中文斷行（web/src/ui/line-break.js）：標點與關引號不在行首、開引號不在行尾、「……」「——」與英數不拆。
// 量寬度用假的：全形 1、半形 0.5，寬度的單位就是「幾個全形字」。
import { describe, it, expect } from 'vitest';
import { breakLines, breakRanges, revealText, wrapRanges, textWrap, estimateLines } from '../../web/src/ui/line-break.js';
import { graphemes } from '../../web/src/core/name.js';

const measure = (s) => graphemes(s).reduce((n, g) => n + (/^[ -~]$/.test(g) ? 0.5 : 1), 0);
const wrap = (s, w, opts) => breakLines(s, w, measure, opts);

describe('放得下就不動', () => {
  it('空字串是一個空行；短句原樣', () => {
    expect(wrap('', 5)).toEqual(['']);
    expect(wrap('一二三', 5)).toEqual(['一二三']);
    expect(wrap('一二三四五', 5)).toEqual(['一二三四五']);
  });
  it('沒有標點時逐字填滿', () => {
    expect(wrap('一二三四五六七', 3)).toEqual(['一二三', '四五六', '七']);
  });
  it('原本的換行保留（包含空行與結尾的換行）；\\r\\n 算一個', () => {
    expect(wrap('一二\n三四五六', 3)).toEqual(['一二', '三四五', '六']);
    expect(wrap('一\n\n二\n', 3)).toEqual(['一', '', '二', '']);
    expect(wrap('一\r\n二\r三', 3)).toEqual(['一', '二', '三']);
  });
});

describe('行首不放標點與關引號：把前一個字一起帶下去', () => {
  for (const p of [...'，。、；：！？）】』」》〉〕…—～・”’％,.!?:;)]}%']) {
    it(`「${p}」`, () => {
      const lines = wrap(`一二三${p}四五`, 3);
      expect(lines[0]).toBe('一二');
      expect(lines[1].startsWith(`三${p}`)).toBe(true);
    });
  }
  it('連續標點整串跟著前一個字', () => {
    expect(wrap('一二三四。」）五', 4)).toEqual(['一二三', '四。」）', '五']);
    expect(wrap('一二三四！？', 5)).toEqual(['一二三', '四！？']);
  });
});

describe('行尾不放開引號', () => {
  for (const p of [...'「『（【《〈〔“‘([{']) {
    it(`「${p}」`, () => {
      const lines = wrap(`一二${p}三四五`, measure(`一二${p}`));
      expect(lines[0]).toBe('一二');
      expect(lines[1].startsWith(p)).toBe(true);
    });
  }
  it('連續的開引號一起帶下去', () => {
    expect(wrap('一二（「三四」）', 4)).toEqual(['一二', '（「三', '四」）']);
  });
  it('開引號接關引號、關引號接開引號', () => {
    expect(wrap('一二「」三四', 3)).toEqual(['一二', '「」三', '四']);
    expect(wrap('「一」「二」', 4)).toEqual(['「一」', '「二」']);
  });
});

describe('不拆開的組合', () => {
  it('「……」「——」不拆', () => {
    expect(wrap('一二……三四', 3)).toEqual(['一', '二……', '三四']);
    expect(wrap('一二——三四', 3)).toEqual(['一', '二——', '三四']);
  });
  it('英文單字與數字不拆（含小數點、千分位、連字號、斜線）', () => {
    expect(wrap('一二abcd三', 3)).toEqual(['一二', 'abcd三']);
    expect(wrap('一二12345', 3)).toEqual(['一二', '12345']);
    for (const w of ['3.55', '1,234', 'AB-CD', '42/42']) expect(wrap(`一二三${w}`, 4)).toEqual(['一二三', w]);
  });
  it('「階 9」「階9」「階 10」不拆', () => {
    expect(wrap('一二三階 9四', 4)).toEqual(['一二三', '階 9四']);
    expect(wrap('一二三階9四', 4)).toEqual(['一二三', '階9四']);
    expect(wrap('一二三階 10', 5)).toEqual(['一二三', '階 10']);
  });
  it('emoji 組合（ZWJ、膚色、旗子）與組合字不拆', () => {
    const fam = '👨‍👩‍👧';
    expect(wrap(`一二${fam}${fam}`, 3)).toEqual([`一二${fam}`, fam]);
    expect(wrap('👍🏽👍🏽👍🏽', 1)).toEqual(['👍🏽', '👍🏽', '👍🏽']);
    expect(wrap('🇹🇼🇹🇼', 1)).toEqual(['🇹🇼', '🇹🇼']);
    expect(wrap('é一é一', 2)).toEqual(['é一', 'é一']);
  });
});

describe('空白', () => {
  it('在空白斷行：空白不會出現在行首或行尾', () => {
    expect(wrap('ab cd ef', 2.5)).toEqual(['ab cd', 'ef']);
    expect(wrap('一二三 四五六', 3)).toEqual(['一二三', '四五六']);
    expect(wrap('一二三　四五六', 3)).toEqual(['一二三', '四五六']);
  });
  it('行尾的開引號後面有空白，一樣算行尾', () => {
    expect(wrap('一二「 三四', 3)).toEqual(['一二', '「 三', '四']);
  });
});

describe('放不下的長串：放寬規則，但一定往前走', () => {
  it('比一行還長的英數，硬拆', () => {
    expect(wrap('abcdefghij', 2)).toEqual(['abcd', 'efgh', 'ij']);
  });
  it('硬拆英數時，標點仍然不在行首', () => {
    expect(wrap('abcd。', 2)).toEqual(['abc', 'd。']);
  });
  it('整串都是標點：硬拆，字不會少', () => {
    expect(wrap('……………', 2).join('')).toBe('……………');
  });
  it('極窄、零、負的寬度：一行至少一個字，不會無限迴圈，字不會少', () => {
    const s = '一「二」……abc 階 9。👨‍👩‍👧';
    for (const w of [0.1, 0, -5]) {
      const lines = wrap(s, w);
      expect(lines.join('').replace(/\s/g, '')).toBe(s.replace(/\s/g, ''));
      for (const l of lines) expect(graphemes(l).length).toBeLessThanOrEqual(1);
    }
  });
  it('寬度不是有效數字時不換行', () => {
    for (const w of [undefined, null, NaN]) expect(wrap('一二三\n四', w)).toEqual(['一二三', '四']);
  });
});

describe('隨機組合：規則都成立、字不會少', () => {
  it('5000 句', () => {
    const HEAD = /^[，。、；：！？）」』】…—]/u;
    const TAIL = /[「『（【]$/u;
    const units = ['字', '字', '字', '字', '，', '。', '「', '」', '（', '）', '……', '——', '？」', 'ab', '12', '階 9', '👍🏽', ' '];
    let seed = 7;
    const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
    for (let k = 0; k < 5000; k++) {
      let s = '字';
      for (let i = 0; i < 40; i++) s += units[rnd(units.length)] + (rnd(2) ? '字' : '');
      const w = 12 + rnd(10);
      const lines = wrap(s, w);
      expect(lines.join('').replace(/ /g, ''), s).toBe(s.replace(/ /g, ''));
      lines.forEach((l, i) => {
        expect(measure(l), l).toBeLessThanOrEqual(w);
        if (i > 0) expect(HEAD.test(l), `${lines.join('／')}`).toBe(false);
        if (i < lines.length - 1) expect(TAIL.test(l), `${lines.join('／')}`).toBe(false);
        if (i > 0) expect(/階$/.test(lines[i - 1]) && /^\d/.test(l), `${lines.join('／')}`).toBe(false);
      });
    }
  });
});

describe('phrases：先在空白與標點後面斷（戰鬥意圖用，名字不會斷成兩截）', () => {
  it('有空白或標點可斷時不拆詞', () => {
    expect(wrap('甲乙：丙丁戊 → 己庚辛', 9, { phrases: true })).toEqual(['甲乙：丙丁戊', '→ 己庚辛']); // 箭頭跟著目標
    expect(wrap('甲乙：丙丁戊己', 5, { phrases: true })).toEqual(['甲乙：', '丙丁戊己']);
    expect(wrap('甲乙 丙丁戊', 4, { phrases: true })).toEqual(['甲乙', '丙丁戊']);
  });
  it('詞本身就放不下時照一般規則', () => {
    expect(wrap('甲乙丙丁戊己', 4, { phrases: true })).toEqual(['甲乙丙丁', '戊己']);
  });
});

describe('逐字顯示：先算好整句再露出', () => {
  it('任何時候露出的內容都是最後排版的開頭（標點出現時前一個字不會跳行）', () => {
    const s = '一二三，四五「六七」八九……十\n一二三。';
    const chars = graphemes(s);
    const ranges = breakRanges(chars, 3, measure);
    const full = breakLines(s, 3, measure).join('\n');
    expect(revealText(chars, ranges, 0)).toBe('');
    let prev = '';
    for (let n = 1; n <= chars.length; n++) {
      const t = revealText(chars, ranges, n);
      expect(full.startsWith(t.trimEnd()), `${n}：${t}`).toBe(true);
      expect(t.startsWith(prev.trimEnd())).toBe(true);
      expect(t.replace(/\n/g, '')).toBe(chars.slice(0, n).join('').replace(/\n/g, ''));
      // 畫面再斷一次行（wordWrap 的 callback）也不會改變
      expect(breakLines(t, 3, measure).join('\n')).toBe(t.split('\n').map((l) => l.trimEnd()).join('\n'));
      prev = t;
    }
    expect(prev).toBe(full);
  });
  it('不修改輸入', () => {
    const chars = Object.freeze(graphemes('一二三，四'));
    expect(() => revealText(chars, Object.freeze(breakRanges(chars, 3, measure)), 4)).not.toThrow();
  });
});

describe('textWrap：Phaser Text 的 wordWrap 設定', () => {
  const fakeText = (width, letterSpacing = 0) => {
    const log = [];
    return { log, letterSpacing, canvas: {}, context: { measureText: (s) => { log.push(s); return { width: measure(s) } } }, style: { wordWrapWidth: width, syncFont: () => { log.push('font'); } } };
  };
  it('寬度與 callback；callback 用文字物件自己的 context 量，寬度讀目前的設定（之後 setWordWrapWidth 改了也算數）', () => {
    const ww = textWrap(3);
    expect(ww.width).toBe(3);
    const t = fakeText(3);
    expect(ww.callback('一二三，四', t)).toEqual(['一二', '三，四']);
    expect(t.log.length).toBeGreaterThan(0);
    t.style.wordWrapWidth = 4;
    expect(ww.callback('一二三，四', t)).toEqual(['一二三，', '四']);
  });
  it('letterSpacing 算進寬度（同 Phaser：每個字各加一次）', () => {
    expect(textWrap(6).callback('一二三四', fakeText(6, 1))).toEqual(['一二三', '四']);
  });
  it('wrapRanges：先套用字型再量，結果和 callback 一致', () => {
    const t = fakeText(3);
    const chars = graphemes('一二三，四');
    expect(wrapRanges(t, chars)).toEqual([[0, 2], [2, 5]]);
    expect(t.log[0]).toBe('font');
  });
});

describe('estimateLines：沒有畫布時的估算', () => {
  it('全形＝字級、半形 0.56 倍字級，照同一套規則', () => {
    expect(estimateLines('一二三，四', 30, 10)).toBe(2);
    expect(estimateLines('一二三，', 30, 10)).toBe(2);
    expect(estimateLines('', 30, 10)).toBe(1);
    expect(estimateLines('一\n二', 30, 10)).toBe(2);
    expect(estimateLines('12345', 28, 10)).toBe(1);
  });
});
