// 像素字型（標題用）要收錄哪些字：資料裡的名稱與標題欄位、程式裡出現的所有中文字，再加上 ASCII 與常用標點。
// tools/pixel-font-subset.py 用這份清單抽字；tests/ui/typography.test.js 檢查清單有沒有漏字。
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** 資料裡會拿來當標題顯示的欄位（地名、章節名、結局名、角色與夢客名、途徑階名等）。 */
const TITLE_KEYS = new Set(['name', 'title', 'label', 'subtitle', 'rank_name']);
/** 值都拿來當標題顯示的對照表（key 是程式 id）：譜系的 field_labels（調查鍵、解鎖提示的探索標籤名稱）。 */
const LABEL_MAPS = new Set(['field_labels']);

const ASCII = Array.from({ length: 0x7e - 0x20 + 1 }, (_, i) => String.fromCharCode(0x20 + i)).join('');
const PUNCT = '、。，：；！？「」『』（）・—…～《》〈〉＋－×＝％／０１２３４５６７８９　';

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

function collectData(o, key, out) {
  if (typeof o === 'string') {
    if (TITLE_KEYS.has(key)) out.push(o);
  } else if (Array.isArray(o)) {
    for (const x of o) collectData(x, key, out);
  } else if (o && typeof o === 'object') {
    for (const [k, v] of Object.entries(o)) {
      if (LABEL_MAPS.has(k) && v && typeof v === 'object' && !Array.isArray(v)) {
        for (const x of Object.values(v)) if (typeof x === 'string') out.push(x);
        continue;
      }
      collectData(v, k, out);
    }
  }
}

/**
 * 回傳要用像素字型顯示、或可能用到的字串（陣列）。root 是公開 repo 的根目錄。
 * 程式碼的部分不分辨哪些字串是標題，直接收錄所有中文字（去掉註解），寧可多收不要漏。
 */
export function pixelStrings(root) {
  const out = [ASCII, PUNCT];
  for (const f of walk(join(root, 'web', 'data'))) {
    if (f.endsWith('.json')) collectData(JSON.parse(readFileSync(f, 'utf8')), null, out);
  }
  for (const f of walk(join(root, 'web', 'src'))) {
    if (!f.endsWith('.js') || f.endsWith('pixel-charset.js')) continue; // 收錄字清單本身不算（否則刪掉的字永遠留著）
    const code = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    const cjk = code.match(/[　-〿㐀-鿿＀-￯—…]/g);
    if (cjk) out.push(cjk.join(''));
  }
  return out;
}

/** 去重、排序後的收錄字（字串）。 */
export function pixelCharset(root) {
  const set = new Set();
  for (const s of pixelStrings(root)) for (const ch of s) if (ch !== '\n') set.add(ch);
  return [...set].sort((a, b) => a.codePointAt(0) - b.codePointAt(0)).join('');
}
