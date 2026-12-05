#!/usr/bin/env python3
"""像素字型抽字：從 Cubic 11（俐方體11號，SIL OFL 1.1）抽出遊戲用到的字，改名後輸出成 web/fonts/sl-pixel.woff2。

用法（在公開 repo 根目錄）：
  node tools/pixel-font-chars.mjs
  python3 tools/pixel-font-subset.py <Cubic_11.ttf 路徑>

需要 fonttools 與 brotli（pip install fonttools brotli）。來源字型的版本與 sha256 記在 web/fonts/README.md。

為什麼要改名：Cubic 11 的 README 把「Cubic」「俐方體」列為保留名稱，修改過的版本（抽字也算修改）不可沿用。
OFL 要求修改版同樣以 OFL 發布，並附上授權檔（web/fonts/OFL.txt）。
"""
import hashlib
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

SOURCE_SHA256 = '0193f5f033612496df6b45ee92ac3b335bc6a5a24ff95da55ca87b33e57dcf62'  # Cubic_11.ttf v1.500
FAMILY = 'SL Pixel'
ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / 'web' / 'fonts'


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    src = Path(sys.argv[1])
    digest = hashlib.sha256(src.read_bytes()).hexdigest()
    if digest != SOURCE_SHA256:
        sys.exit(f'來源字型的 sha256 不符：{digest}（預期 {SOURCE_SHA256}）')
    chars = (OUT_DIR / 'sl-pixel.chars.txt').read_text(encoding='utf-8').replace('\n', '')

    font = TTFont(src, recalcTimestamp=False)  # 不改 head.modified：同一份收錄字每次抽出來的檔案逐位元相同
    opts = subset.Options()
    opts.flavor = 'woff2'
    # 排版功能用 fonttools 預設（kern、liga 等）；'*' 會把 aalt 之類的替代字形整批帶進來，檔案變成好幾倍大
    opts.name_IDs = ['*']
    opts.drop_tables += ['FFTM']
    sub = subset.Subsetter(opts)
    sub.populate(text=chars)
    sub.subset(font)

    # 改名：家族名、完整名、PostScript 名、唯一識別都換掉；版權行保留，另外註明來源。
    name = font['name']
    for rec in list(name.names):
        if rec.nameID in (1, 3, 4, 6, 16, 17, 18, 21, 22):
            name.removeNames(nameID=rec.nameID)
    name.setName(FAMILY, 1, 3, 1, 0x409)
    name.setName('Regular', 2, 3, 1, 0x409)
    name.setName(f'{FAMILY} Regular;subset', 3, 3, 1, 0x409)
    name.setName(FAMILY, 4, 3, 1, 0x409)
    name.setName('SLPixel-Regular', 6, 3, 1, 0x409)
    desc = ('Subset of Cubic 11 v1.500 (SIL OFL 1.1), renamed because the original names are reserved. '
            'Contains only the glyphs used by Steel Labyrinth.')
    name.setName(desc, 10, 3, 1, 0x409)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / 'sl-pixel.woff2'
    subset.save_font(font, str(out), opts)  # 用 save_font 才會套用 opts.flavor（woff2 壓縮）
    # 記下這次抽字用的收錄字雜湊：收錄字清單改了卻沒重新抽字時，tests/ui/typography.test.js 會失敗
    (OUT_DIR / 'sl-pixel.chars.sha256').write_text(hashlib.sha256(chars.encode('utf-8')).hexdigest() + '\n', encoding='utf-8')
    print(f'{out.relative_to(ROOT)}：{out.stat().st_size} bytes，{len(set(chars))} 字')


if __name__ == '__main__':
    main()
