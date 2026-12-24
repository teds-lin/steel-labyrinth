// 資料檢查：對話框一次放得下 5 行，任何一句（名字用最長的 8 個全形字代入）估算超過就擋下。
// 估算用和遊戲同一套斷行規則（web/src/ui/line-break.js）；失敗時只列出章節、對話與節點的 id。
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { MAX_NAME_LENGTH, fill } from '../../web/src/core/name.js';
import { DIALOGUE_TEXT, estimateLines } from '../../web/src/ui/line-break.js';

const readData = (rel) => JSON.parse(readFileSync(new URL(`../../web/data/${rel}`, import.meta.url), 'utf8'));
const LONGEST = { player: { name: '長'.repeat(MAX_NAME_LENGTH) } };
const linesOf = (text) => estimateLines(fill(text, LONGEST), DIALOGUE_TEXT.width, DIALOGUE_TEXT.fontSize);

const rows = readData('manifest.json').chapters.flatMap((ch) => (readData(`story/${ch}.json`).dialogues ?? [])
  .flatMap((d) => (d.nodes ?? []).filter((n) => typeof n.text === 'string').map((n) => ({ at: `${ch} ${d.id} ${n.id}`, text: n.text }))));

describe('對話每一句都放得進對話框', () => {
  it('真的讀到全部對話；估算會把名字換成 8 個字', () => {
    expect(rows.length).toBeGreaterThan(10_000);
    expect(linesOf('{name}'.repeat(3))).toBe(2); // 24 個全形字
    expect(linesOf('字'.repeat(18 * 5))).toBe(5);
    expect(linesOf('字'.repeat(18 * 5 + 1))).toBe(6);
  });
  it(`不超過 ${DIALOGUE_TEXT.lines} 行`, () => {
    const over = rows.map((r) => ({ at: r.at, lines: linesOf(r.text) })).filter((r) => r.lines > DIALOGUE_TEXT.lines);
    expect(over.map((r) => `${r.at}：${r.lines} 行`)).toEqual([]);
  });
});
