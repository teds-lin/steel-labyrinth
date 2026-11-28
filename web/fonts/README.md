# 像素字型 SL Pixel

標題、地名、章節名這類大字用的像素字型。內文和夢客對話用系統字型（見 `web/src/config.js` 的 `FONT`）。

| 項目 | 內容 |
|---|---|
| 來源 | Cubic 11（俐方體11號）v1.500，https://github.com/ACh-K/Cubic-11 |
| 來源檔 | `fonts/ttf/Cubic_11.ttf`，sha256 `0193f5f033612496df6b45ee92ac3b335bc6a5a24ff95da55ca87b33e57dcf62`。字型內部的版本字串是 1.451，這是原作沒有更新；這個檔案確實是在 v1.500 那次 commit（Ver. 1.500，2026-06-27）加入的 |
| 版權 | Copyright (c) 2022-2025 ACh；Copyright (c) 2022 Cubic 11 Project Authors。衍生自 JF Dot M+H 12（Copyright (c) 2005 M+ FONTS PROJECT）與 M+ BITMAP FONTS（Copyright (C) 2002-2004 COZ） |
| 授權 | SIL Open Font License 1.1，全文在 `OFL.txt`。修改版（抽字也算）必須同樣以 OFL 發布 |
| 改名 | 原作把「Cubic」「俐方體」列為保留名稱，修改版不可沿用，所以抽字後改名為 `SL Pixel` |
| 像素格 | 1 em＝12 個像素格。字級要用 `web/src/ui/pixel-font.js` 的 `pixelSize()`，才會剛好對齊畫布像素 |
| 載入 | 由 `pixel-font.js` 的 `loadPixelFont()` 用 FontFace 註冊，網址經過 `assetUrl()`（正式版帶版本號）。不要寫在 index.html 的 `<style>` 或 preload：發布工具不改寫 `<style>` 裡的網址 |

## 檔案

- `sl-pixel.woff2`：抽字後的字型。
- `sl-pixel.chars.txt`：收錄的字。由 `tools/pixel-font-chars.mjs` 產生：資料裡的名稱和標題欄位、程式裡出現的所有中文字，加上 ASCII 和常用標點。同時產生 `web/src/ui/pixel-charset.js`，遊戲用它判斷字串有沒有缺字（例如玩家自取的名字），有缺字就整段改用一般字型。
- `sl-pixel.chars.sha256`：抽字時用的收錄字雜湊。清單改了卻沒重新抽字，`npm test` 會失敗。
- `OFL.txt`：授權全文（原作附的版本）。

## 重新產生

新增地名、章節名或介面文字後，`npm test`（`tests/ui/typography.test.js`）會提醒收錄字清單過期。重新產生：

```bash
node tools/pixel-font-chars.mjs
python3 tools/pixel-font-subset.py <Cubic_11.ttf 路徑>   # 需要 pip install fonttools brotli
```

來源檔照上表的網址和 sha256 下載，腳本會核對 sha256。
