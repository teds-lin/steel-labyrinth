// 產生像素字型的收錄字：web/fonts/sl-pixel.chars.txt（抽字用）與 web/src/ui/pixel-charset.js（遊戲執行時判斷缺字用）。
// 之後要跑 python3 tools/pixel-font-subset.py <Cubic_11.ttf> 重新抽字（見 web/fonts/README.md）。
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pixelCharset } from './lib/pixel-font-strings.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const chars = pixelCharset(ROOT);
writeFileSync(join(ROOT, 'web', 'fonts', 'sl-pixel.chars.txt'), chars);
writeFileSync(join(ROOT, 'web', 'src', 'ui', 'pixel-charset.js'), `// 由 tools/pixel-font-chars.mjs 產生，不要手動修改。像素字型 SL Pixel 收錄的字（字串含有其他字時改用一般字型）。
export const PIXEL_CHARS = ${JSON.stringify(chars)};
`);
console.log(`收錄 ${[...chars].length} 字`);
