// 中文斷行：Phaser 的 useAdvancedWrap 只看空白，標點會跑到行首、開引號會留在行尾，所以自己算。
// 規則：標點與關引號不在行首、開引號不在行尾；「……」「——」、英文單字與數字、「階 9」不拆。
// 放不下就把前面的字一起帶到下一行（不把標點擠出右邊界）。
// 純函式，不依賴 Phaser；每台裝置字型不同，斷行一律在裝置上量，不寫進資料。
import { graphemes } from '../core/name.js';

// \u3014、\u3015 是〔〕，\uff5b、\uff5d 是｛｝，\uff3f 是＿：寫成跳脫字元，才不會被 tools/lib/pixel-font-strings.mjs 當成標題要用的字。
/** 不可以在行首：標點、關引號、刪節號、破折號、間隔號、百分比。 */
const NO_START = new Set('，。、；：！？）】』」》〉\u3015\uff5d”’…—～・‧·％,.!?:;)]}%');
/** 不可以在行尾：開引號、開括號；「→」跟著後面的目標走（戰鬥意圖）。 */
const NO_END = new Set('「『（【《〈\u3014\uff5b“‘([{→');
/** 連在一起的同一個符號不拆（……、——、填空的底線）。 */
const RUN = new Set('…—\uff3f');
const SPACE = /^[ \t\u3000]$/; // 含全形空白
const NEWLINE = /^(?:\r\n|\r|\n)$/;
const DIGIT = /^[0-9０-９]/;
/** 英數字（含有附加符號的拉丁字母），與夾在英數中間的連接符號（3.5、1,234、42/42、AB-CD）。 */
const WORD = /^[0-9A-Za-z０-９\u00c0-\u024f]/;
const JOINER = new Set(".,:'’-_/@&+#");
/** phrases 模式優先斷在這些標點後面（另外還有空白）。 */
const PHRASE_END = new Set('，。、；：！？');

/** 位置 k（第 k−1 與第 k 個字之間）是不是在同一個英數詞裡面。 */
function insideWord(chars, k) {
  const a = chars[k - 1];
  const b = chars[k];
  if (WORD.test(a)) return WORD.test(b) || (JOINER.has(b) && WORD.test(chars[k + 1] ?? ''));
  return JOINER.has(a) && WORD.test(b) && WORD.test(chars[k - 2] ?? '');
}

/**
 * 從 start 開始的這一行，可不可以斷在位置 k 前面。level 越大越寬鬆：
 * 0＝全部規則；1＝只剩行首行尾（比一行還長的英數只好拆開）；2＝都可以（整串標點、極窄的寬度）。
 */
function canBreak(chars, start, k, level) {
  if (level >= 2) return true;
  if (SPACE.test(chars[k])) return false; // 空白留在上一行的行尾，不可以到行首
  let p = k - 1;
  while (p >= start && SPACE.test(chars[p])) p -= 1; // 行尾的空白看不見，要看空白前面的字
  if (p < start) return false;
  const a = chars[p];
  const b = chars[k];
  if (NO_START.has(b) || NO_END.has(a)) return false;
  if (level === 1) return true;
  if (a === b && RUN.has(a)) return false;
  if (a === '階' && DIGIT.test(b)) return false;
  return p !== k - 1 || !insideWord(chars, k);
}

/**
 * 算出每一行的範圍 [起, 迄)。chars：一個一個的字（core/name.js 的 graphemes，emoji 與組合字不拆）；
 * measure：字串 → 寬度。範圍依序涵蓋全部的字，只有換行字元不屬於任何一行；行尾的空白算在上一行（不佔寬度）。
 * opts.phrases：先斷在空白與標點後面，詞本身放不下才逐字斷。
 */
export function breakRanges(chars, width, measure, { phrases = false } = {}) {
  const out = [];
  const w = Number.isFinite(width) ? width : Infinity;
  const fits = (i, j) => measure(chars.slice(i, j).join('').trimEnd()) <= w;
  const wrapPara = (from, to) => {
    let i = from;
    while (i < to && !fits(i, to)) {
      // 二分搜尋：從 i 開始最多放得下幾個字（至少一個，極窄的寬度也會往前走）
      let j = i + 1;
      let hi = to - 1;
      while (j < hi) {
        const mid = Math.ceil((j + hi) / 2);
        if (fits(i, mid)) j = mid; else hi = mid - 1;
      }
      while (j < to && SPACE.test(chars[j])) j += 1;
      if (j >= to) break; // 只剩行尾空白
      let cut = 0;
      if (phrases) {
        for (let k = j; k > i && !cut; k--) {
          if ((SPACE.test(chars[k - 1]) || PHRASE_END.has(chars[k - 1])) && canBreak(chars, i, k, 0)) cut = k;
        }
      }
      for (let level = 0; !cut; level++) {
        for (let k = j; k > i && !cut; k--) if (canBreak(chars, i, k, level)) cut = k;
      }
      out.push([i, cut]);
      i = cut;
    }
    out.push([i, to]);
  };
  let from = 0;
  for (let k = 0; k <= chars.length; k++) {
    if (k < chars.length && !NEWLINE.test(chars[k])) continue;
    wrapPara(from, k);
    from = k + 1;
  }
  return out;
}

/** 斷好的每一行（去掉行尾空白）。原本的換行保留。 */
export function breakLines(text, width, measure, opts) {
  const chars = graphemes(String(text ?? ''));
  return breakRanges(chars, width, measure, opts).map(([a, b]) => chars.slice(a, b).join('').trimEnd());
}

/**
 * 逐字顯示：整句的行先用 breakRanges 算好，這裡只取前 shown 個字，換行位置固定
 * （不然打到標點時，前一個字會突然跳到下一行）。
 */
export function revealText(chars, ranges, shown) {
  return ranges.filter(([a]) => a < shown || a === 0).map(([a, b]) => chars.slice(a, Math.min(b, shown)).join('')).join('\n');
}

/**
 * 用文字物件自己的畫布與字型量寬度。單位是邏輯像素：resolution 只在畫的時候放大，不影響量到的寬度；
 * letterSpacing 不在畫布的寬度裡，照 Phaser 的算法每個字另外加。
 */
const measureWith = (t) => (s) => t.context.measureText(s).width + s.length * (t.letterSpacing || 0);

/** 文字物件目前的寬度設定下，每一行的範圍（逐字顯示前先算好）。 */
export function wrapRanges(t, chars, opts) {
  t.style.syncFont(t.canvas, t.context); // 同 Phaser 的 getWrappedText：量之前先套用字型
  return breakRanges(chars, t.style.wordWrapWidth, measureWith(t), opts);
}

/**
 * Phaser Text 的 wordWrap 設定，會換行的文字都用這個。
 * 寬度在每次重畫時讀目前的設定，之後可以照常用 setWordWrapWidth 改（callback 優先，第二個參數沒有作用）。
 */
export const textWrap = (width, opts) => ({ width, callback: (text, t) => breakLines(text, t.style.wordWrapWidth, measureWith(t), opts) });

/** 估算行數（沒有畫布的地方用，例如資料檢查）：全形字寬＝字級，半形英數約 0.56 倍字級。 */
export function estimateLines(text, width, fontSize) {
  const em = (s) => graphemes(s).reduce((n, g) => n + (/^[ -~]$/.test(g) ? 0.56 : 1), 0);
  return breakLines(text, width / fontSize + 1e-6, em).length; // 1e-6：0.56 加總的浮點誤差
}

/** 對話框的文字區（ui/DialogueBox.js）：字級、行距、寬度與放得下的行數；資料檢查也用這組數字。 */
export const DIALOGUE_TEXT = Object.freeze({ fontSize: 17, lineSpacing: 8, width: 312, lines: 5 });
