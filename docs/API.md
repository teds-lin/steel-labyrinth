# 雲端 API（Cloudflare Worker＋D1）

Worker 與客戶端的共同約定。基底網址由 `web/src/cloud/endpoint.js` 決定（正式：`https://steel-labyrinth.<帳號>.workers.dev`），測試時可用 `?api=<url>` 覆寫。

## 共通規則
- 所有請求與回應都是 JSON（`content-type: application/json; charset=utf-8`），請求 body 上限 **80 KB**（存檔內容上限 64 KB）。
- **驗證**：除了 `POST /api/player`、`POST /api/transfer`、`GET /api/stats`、`OPTIONS`，其他請求都要帶
  `Authorization: Bearer <token>`。權杖錯誤或缺少 → `401 unauthorized`。
- **錯誤格式**：`{ "error": "<code>", "message": "<給玩家看的台灣繁體說明>" }`，不包含堆疊、SQL 或內部細節。

| HTTP | error | 情況 |
|---|---|---|
| 400 | `bad_request` | JSON 壞掉、欄位缺少或型別錯誤、slot 不是 1～3 |
| 400 | `invalid_save` | 存檔無法通過共用的 `deserialize`（`version_newer` 不算錯） |
| 401 | `unauthorized` | 權杖缺少或錯誤 |
| 404 | `not_found` | 雲端槽是空的、路徑不存在 |
| 409 | `conflict` | 版本不符；body 另附 `current: { version, updated_at, summary }` |
| 413 | `too_large` | body 超過上限 |
| 428 | `precondition_required` | PUT 沒有帶 `If-Match` 也沒有帶 `If-None-Match: *` |
| 429 | `rate_limited` | 超過頻率限制；回應標頭 `Retry-After: <秒>` |
| 500 | `internal` | 其他錯誤（記 log，不洩漏細節） |

- **CORS**：`Origin` 在 `ALLOWED_ORIGINS`（逗號分隔的 vars）裡才回 `Access-Control-Allow-Origin: <該 origin>`，
  並回 `Vary: Origin`；允許方法 `GET, PUT, POST, DELETE, OPTIONS`；允許標頭 `Authorization, Content-Type, If-Match, If-None-Match`；
  暴露標頭 `ETag, Retry-After`。`OPTIONS` 預檢回 204。不在清單的來源不回 CORS 標頭（瀏覽器會擋），但伺服器照常處理非瀏覽器請求。
- 時間一律是 Unix 秒（整數）。

## 端點

### `POST /api/player` — 建立匿名玩家
- body：`{}`（保留擴充）
- 201：`{ "player_id": "<uuid>", "token": "<base64url 43 字元>", "transfer_code": "ABCD-EFGH" }`
- 限流：同一 IP 每小時 5 次。

### `GET /api/saves` — 列出雲端槽
- 200：`{ "slots": [ { "slot": 1, "version": 3, "updated_at": 1760000000, "summary": { … } } | { "slot": 2, "empty": true }, … ] }`（固定 3 筆）

### `GET /api/save/:slot`
- 200：`{ "slot": 1, "version": 3, "updated_at": …, "data": "<存檔字串，即 serialize 的輸出>" }`，標頭 `ETag: "3"`
- 404：空槽

### `PUT /api/save/:slot`
- 標頭：`If-Match: "3"`（覆蓋版本 3）或 `If-None-Match: *`（只在空槽時建立）
- body：`{ "data": "<serialize 的輸出>" }`
- 伺服器用共用的 `deserialize` 驗證；`summary` 由伺服器從存檔算出：`{ "name", "map", "chapter", "playtime_s", "schema_version" }`（名字最多 8 字）。
- 200：`{ "slot": 1, "version": 4, "updated_at": … }`，標頭 `ETag: "4"`
- 409：版本不符（附 current）；412 不使用。
- 限流：同一玩家每小時 60 次寫入（PUT＋DELETE 合計）。

### `DELETE /api/save/:slot`
- 標頭：`If-Match: "<version>"`（必填，避免刪到別台裝置剛寫入的版本）
- 204；版本不符 409；空槽 404。

### `POST /api/transfer` — 用轉移碼接續
- body：`{ "code": "ABCD-EFGH" }`（大小寫、連字號、空白都容忍；比對前正規化）
- 200：`{ "player_id", "token", "transfer_code" }` — 發給新權杖，**舊權杖同時失效**，轉移碼換成新的。
- 404 `not_found`：轉移碼不存在（與格式錯誤回一樣的訊息，不讓人區分）
- 限流：同一 IP 每小時 10 次嘗試（成功與失敗都算）。

### `POST /api/transfer/rotate` — 重新產生轉移碼
- 200：`{ "transfer_code": "WXYZ-2345" }`；舊碼失效。
- 限流：同一玩家每小時 10 次。

### `POST /api/clear` — 回報章節完成
- body：`{ "chapter": "chapter2", "ending": null, "play_seconds": 3600, "collapse": 34 }`
- 驗證：chapter 是 1～32 字元的 `[a-z0-9_]`；play_seconds 0～10⁷；collapse 0～100 整數；ending 為 null 或同 chapter 格式。
- 同一玩家同一章只保留**遊戲時間最短**的一筆。
- 200：`{ "chapter": "chapter2", "best_play_seconds": 3500 }`
- 限流：同一玩家每小時 30 次。

### `GET /api/stats` — 公開統計
- 200：`{ "chapters": [ { "chapter": "chapter2", "players": 12, "avg_play_seconds": 4200 } ], "generated_at": … }`
- 標頭 `Cache-Control: public, max-age=60`。不含任何玩家 id。

## 轉移碼
- 字元集：`ABCDEFGHJKMNPQRSTUVWXYZ23456789`（排除 0、O、1、I、L），8 碼，顯示成 `XXXX-XXXX`。
- 用 `crypto.getRandomValues` 產生，拒絕取樣避免偏差。
- 伺服器只存 `SHA-256(pepper + 正規化碼)`；pepper 是 Worker secret `TRANSFER_PEPPER`。

## 權杖
- 32 bytes 隨機 → base64url。伺服器只存 `SHA-256(token)`；比對用常數時間比較。
- 客戶端存在 localStorage 的 `steel-labyrinth:cloud`：`{ "player_id", "token" }`。

## 頻率限制
- 存在 D1 的 `rate_limits`（固定時間窗）。IP 只以 `SHA-256(每日鹽 + IP)` 形式當作 bucket key，不存原始 IP。
- 限制值放在 `wrangler.toml` 的 vars，方便調整：`RL_PLAYER_PER_HOUR=5`、`RL_TRANSFER_PER_HOUR=10`、`RL_WRITE_PER_HOUR=60`、`RL_ROTATE_PER_HOUR=10`、`RL_CLEAR_PER_HOUR=30`。

## 客戶端行為
- 每個請求逾時 5 秒；網路錯誤、逾時、5xx、429 都只顯示「雲端暫時無法使用」，不影響本機遊戲。
- 401：本機的雲端資訊可能已經被另一台裝置的轉移作廢 → 提示「此裝置的雲端連結已失效，請重新用轉移碼接續」並清除本機雲端資訊。
- 409：顯示雲端與本機兩邊的摘要（地點、名字、遊戲時間、更新時間），讓玩家選「用雲端的」「用本機的（覆蓋雲端）」「取消」。

## 補充（2026-10-17，依後端實作定案）
1. `PUT` 帶 `If-Match` 但雲端槽是空的 → 404 `not_found`。`If-Match: *`、版本格式錯誤、同時帶 `If-Match` 與 `If-None-Match` → 400。`If-Match` 接受 `"3"`、`3`、`W/"3"`。
2. **版本號永不倒退**：刪除雲端槽只是標記為空並把版本加一；之後用 `If-None-Match: *` 重建時，版本從刪除前接著往上加。**客戶端不可假設新建的存檔是 version 1**，一律以回應的 `version`／`ETag` 為準。
3. 409 的 `current` 在極少數競態下可能是 `null`（衝突後槽又被刪除），客戶端要能顯示「雲端已是空的」。
4. `summary` 的欄位在版本較新的存檔中可能是 `null`，客戶端顯示時要處理（例如顯示「—」）。
5. `/api/clear` 的 `ending` 可以省略（視為 null）；`play_seconds` 接受小數並四捨五入。
6. 方法不對的已知路徑回 404（不使用 405）。轉移碼錯誤的 message 是「轉移碼不正確或已經失效。」。
7. 檢查順序：驗證權杖 → slot 與前置條件 → 計入限流 → 讀 body。IP 限流的額度在 UTC 午夜重置（每日鹽更換）。

---

# 修訂 2（2026-10-17，依 M3 第一輪對抗審查定案；與前文衝突時以本節為準）

## A. 秘密改由客戶端產生（修正：轉移逾時造成帳號永久鎖死）
伺服器不再產生權杖與轉移碼，一律由**客戶端**用 `crypto.getRandomValues` 產生（權杖 32 bytes → base64url 43 字元；轉移碼 8 碼、同字元集、拒絕取樣），伺服器只驗證格式並存雜湊。這樣請求逾時也不會遺失秘密。

| 端點 | 請求 body | 成功回應 | 冪等與重試 |
|---|---|---|---|
| `POST /api/player` | `{ "token", "transfer_code" }` | 201 `{ "player_id" }` | 若 `token` 的雜湊已存在 → 200 回同一個 `player_id`（持有權杖即擁有帳號）。轉移碼雜湊碰撞 → 409 `conflict`，客戶端換一組重送 |
| `POST /api/transfer` | `{ "code", "new_token", "new_transfer_code" }` | 200 `{ "player_id" }` | 舊權杖與舊碼同時失效。逾時後客戶端用 `new_token` 呼叫 `GET /api/saves`：200 表示轉移已成功；401 表示沒成功，可以用原本的碼重試 |
| `POST /api/transfer/rotate` | `{ "new_transfer_code" }` | 200 `{}` | 若目前轉移碼雜湊已等於新碼 → 200（重送安全）。逾時就用**同一個**新碼重送，直到成功；成功前畫面標示「新轉移碼尚未確認」 |

- 格式不合法 → 400。`new_token` 與既有任何權杖雜湊相同 → 409（實際上不會發生）。

## B. 存檔雜湊（修正：逾時後內容相同卻顯示衝突）
- `GET /api/saves` 每格與 409 的 `current` 都多一個 `data_sha256`（存檔字串 UTF-8 的 SHA-256，小寫 hex）。
- 客戶端：上傳回 409 時，若 `current.data_sha256` 等於本機要上傳內容的雜湊 → 視為已上傳成功，採用 `current.version`，不顯示衝突畫面。上傳逾時後，下一次上傳前先 `GET /api/saves` 更新版本。
- 客戶端上傳前必須通過 `deserialize`＋`sanitizeLoadedState`，語意壞掉的本機存檔不可上傳（按鈕停用並說明原因）。

## C. 請求驗證
- `POST`／`PUT` 的 `Content-Type` 必須是 `application/json`（可帶 charset），否則 415 `unsupported_media_type`。這會迫使瀏覽器做 CORS 預檢，其他網站無法借訪客的瀏覽器送請求。
- 請求帶有 `Origin` 但不在 `ALLOWED_ORIGINS` → 403 `forbidden_origin`（沒有 Origin 的非瀏覽器請求照常處理）。
- 正式的 `ALLOWED_ORIGINS` 只有 `https://teds-lin.github.io`；本機開發與測試用 `--var` 覆寫。

## D. 頻率限制與免費額度
- **超過限制後不再寫入 D1**：計數用「`count < limit` 才加一」的條件式更新；超過時只讀。
- **IPv6 以 /64 為單位**計算（IPv4 照舊以單一位址）。
- **全域上限**（不分來源）：`RL_TRANSFER_GLOBAL_PER_HOUR=600`、`RL_PLAYER_GLOBAL_PER_HOUR=300`；超過回 429。
- **容量上限**：`MAX_PLAYERS=20000`，達到後 `POST /api/player` 回 503 `capacity`（「雲端存檔目前額滿，請稍後再試」）。
- **定期清理**（Cron Trigger，每天一次）：刪除 `last_seen` 超過 180 天的玩家及其存檔、通關紀錄；刪除過期的 `rate_limits`。不再在一般請求中順便清理。（2026-12-06 起每次清理有寫入列數預算，見文末「補充（2026-12-06）：清理改成寫入列數預算制」。）
- 移除 `rate_limits` 的 `reset_at` 索引（清理改由 Cron 全表掃描），減少每次寫入的列數。

## E. 統計
- `GET /api/stats` 用 Cache API 快取 60 秒，同一個時間窗內最多查一次 D1。
- `POST /api/clear` 的 `chapter`、`ending` 必須在 vars `CHAPTERS`（逗號分隔，例如 `prologue,chapter1,chapter2`）白名單內，否則 400。`CHAPTERS` 必須等於 `web/data/manifest.json` 的 chapters（由測試把關）。`ending` 必須是該 `chapter` 在 vars `ENDINGS` 白名單內的結局（M5 修正輪起 `ENDINGS` 是「章節:結局」配對，見「修訂 5」），沒有結局的章節送 null。
- 完成人數少於 `STATS_MIN_PLAYERS=3` 的章節不出現在統計中。

## F. 存檔內容
- `summary.map`、`summary.chapter` 必須符合 `[a-z0-9_]{1,32}`，否則為 null。
- 版本較新的存檔仍接受，但必須是 JSON 物件且 `schema_version ≤ CURRENT_VERSION + 5`。
- 共用 `deserialize` 加強：`flags` 的值只能是布林或整數；`items`／`resonance` 的鍵必須是 `[a-z0-9_]{1,32}`；整份存檔的 JSON 巢狀深度上限 8。

## G. 客戶端其他
- 預設 API 位址為空字串＝雲端功能停用（介面顯示「雲端存檔尚未開放」）；部署後才填入實際網址。
- 本機雲端資訊驗證：權杖必須是 43 字元 base64url、版本必須是 1～2³¹ 的整數，不符合就當作未啟用或忘掉該格版本。
- 選單「雲端存檔」在未啟用時也提供「用轉移碼接續」（不只在標題畫面）。
- 429 的等待時間顯示成「約 N 分鐘」（不足 1 分鐘顯示秒數）。
- 轉移碼正規化時移除零寬與格式字元（Unicode Cf）。

# 修訂 3（2026-10-17，免費額度的最終上限；與前文衝突時以本節為準）
實測：新遊戲存檔 316 bytes；悲觀假設 300 個旗標＋40 種道具約 5.5 KB（目前全部劇情只有 36 個旗標）。

| 設定 | 值 | 理由 |
|---|---|---|
| 每格存檔上限 | **16 KB**（UTF-8 位元組） | 約悲觀估計的 3 倍；超過回 413 |
| 請求 body 上限 | **24 KB** | 16 KB 存檔＋JSON 包裝 |
| `MAX_PLAYERS` | **5000** | 最壞 5000 × 3 × 16 KB ≈ 240 MB，低於 D1 免費 500 MB 的一半 |
| `RL_PLAYER_GLOBAL_PER_HOUR` | **60** | （修訂 5 改為 15） |
| `RL_TRANSFER_GLOBAL_PER_HOUR` | **300** | |
| `RL_WRITE_GLOBAL_PER_HOUR`（新） | **600** | 所有已登入的寫入（PUT、DELETE、clear、rotate）合計的全域上限，超過回 429 |

惡意流量的每日寫入上限估算：建立玩家 60×24×7 ≈ 1.0 萬列＋轉移 300×24×2 ≈ 1.4 萬列＋已登入寫入 600×24×3 ≈ 4.3 萬列 ≈ **6.7 萬列**，低於免費 10 萬列。

## 修訂 3a（2026-10-17，實測後修正）
實測每請求寫入列數後（已登入寫入 4 列、成功轉移 5 列，另含 last_seen 每日 1 列與 Cron 清理），修訂 3 的值每日最壞為 128,840 列，超過免費額度。改為：
- `RL_TRANSFER_GLOBAL_PER_HOUR` = **120**
- `RL_WRITE_GLOBAL_PER_HOUR` = **400**
最壞每日寫入 ≈ **88,040 列**（約 12% 餘裕），由 `tests/worker/cron-cost.test.js` 以實際 vars 值與實測列數計算並斷言 < 100,000。

# 修訂 4（2026-10-17，依 M3 第二輪安全審查定案；與前文衝突時以本節為準）

## 1. 防止全域上限被單一攻擊者佔滿
- **每位玩家配額降低**：`RL_WRITE_PER_HOUR=20`（PUT＋DELETE）、`RL_ROTATE_PER_HOUR=3`、`RL_CLEAR_PER_HOUR=10`。
- **保留通道**：每位玩家每小時的前 `RL_RESERVED_PER_HOUR=3` 次寫入（PUT、DELETE、clear、rotate 合計）**不受全域每小時上限**限制，改計入全域**每日**預算 `RL_WRITE_GLOBAL_PER_DAY`（由測試依免費額度推算，確保最壞每日寫入 < 100,000 列）。超過保留通道的寫入才受全域每小時上限限制。
- **IPv6 加一層 /48**：建立玩家與轉移除了 /64 的限制，另外以 /48 為單位限制（`RL_PLAYER_PER_HOUR_V6_48=10`、`RL_TRANSFER_PER_HOUR_V6_48=20`）。

## 2. 空帳號
- 每日 Cron 另外刪除「建立超過 7 天、沒有任何存檔也沒有通關紀錄」的玩家。
- **Cron 分批**：每次執行最多刪除 `PURGE_BATCH` 名玩家（含其存檔、通關紀錄），避免單次寫入暴增。M4 為 500；M5 開放到終章（`CHAPTERS` 9 章）後每人列數由 22 增為 32，一度調降為 340。**M5 修正輪（修訂 5）：`RL_PLAYER_GLOBAL_PER_HOUR` 60 → 15，`PURGE_BATCH` 調高為 450**（≥ 每日最多新建帳號數 15 × 25＝375，空帳號不會累積），每日寫入上限總計 91,557 列（`tests/worker/cron-cost.test.js` 把關；2026-11-07 加上清理執行紀錄後為 91,559 列，見文末補充）。

## 3. rotate 的冪等優先於限流
- 伺服器：rotate 先驗證權杖、讀 body、比對雜湊；若新碼雜湊已等於目前的轉移碼雜湊 → 直接 200，**不計入任何限流**。之後才計入限流與執行更換。
- 客戶端：rotate 收到 **429 或 5xx 或逾時**時保留待確認的新碼；只有收到 **400 或 409** 才丟掉。

## 4. 待確認秘密不可被覆蓋
- 客戶端：`steel-labyrinth:cloud-pending` 裡有未滿 `PENDING_MAX_AGE_S` 的 transfer 待確認時，「啟用雲端存檔」不得覆蓋它；先嘗試確認，仍未決就提示「上一次接續還在確認中，請稍候再試」。

## 5. 轉移碼探測
- `POST /api/player` 與 `rotate` 因**轉移碼雜湊碰撞**回 409 時，該次請求計入 `ip:transfer` 與 `g:transfer` 的額度（rotate 無 IP 資訊時以玩家計入 `g:transfer`）。
- 伺服器拒絕低熵秘密（400）：權杖中不同字元少於 16 種；轉移碼中同一字元出現 4 次以上。

## 6. 每日寫入上限的算式
- 時間窗以「一個 UTC 日最多 25 個窗」計算；新通關的額外寫入以「已登入寫入次數上限」計；Cron 以每日最多 `PURGE_BATCH` 人計。`tests/worker/cron-cost.test.js` 依實際 vars 與實測每請求列數重算，並斷言 < 100,000；另斷言 Cron 單次寫入列數 ≤ `PURGE_BATCH × 實測每人列數`（2026-11-29 起：每人列數不含章節統計，整批另加最多章節數列；見文末補充）。

## 7. 統計
- `play_seconds` 上限改為 `MAX_PLAYER_SECONDS=36000`（10 小時），超過回 400。

## 修訂 4a（2026-10-17，實測後修正；與前文衝突時以本節為準）
依第 6 節的算式實測（`tests/worker/cron-cost.test.js`），修訂 3a 的 `RL_WRITE_GLOBAL_PER_HOUR=400` 單獨就佔 400 × 25 窗 × 5 列 = 50,000 列；
加上其他固定項（建立玩家、轉移、last_seen、Cron、限流紀錄清理，共 52,004 列）已超過免費的 10 萬列，保留通道分不到任何預算。改為：

| 設定 | 值 | 說明 |
|---|---|---|
| `RL_WRITE_GLOBAL_PER_HOUR` | **100** | 保留通道以外的已登入寫入，全部玩家合計 |
| `RL_WRITE_GLOBAL_PER_DAY` | **4000** | 保留通道的全域每日預算（bucket 帶 UTC 日期，到下一個 UTC 午夜重置） |

- **限流紀錄的清理也計入成本**：IP bucket 每天換鹽，Cron 刪除時每列再寫 1 列。玩家的 bucket（`pl:*`）不在每日清理時刪除（下次寫入時原地重設，不多寫），改在玩家被 Cron 刪除時一起刪（算進每人列數）。
- **碰撞 409 的成本**：`POST /api/player` 與 rotate 的碰撞多寫的轉移 bucket 共用 `g:transfer` 額度，算在「轉移」那一項（測試斷言碰撞多出的列數 ≤ 一次轉移的列數）。
- **每日最壞寫入**（實測每請求列數，2026-10-17）：
  建立玩家 60×25×8＝12,000＋轉移 120×25×6＝18,000＋每小時通道 100×25×5＝12,500＋保留通道 4,000×6＝24,000
  ＋last_seen 5,000×1＝5,000＋Cron 500 人×16 列＝8,000＋IP 限流紀錄清理（60×25＋120×25）×2＋4＝9,004 ＝ **88,504 列**（約 11% 餘裕）。（M3 當時的數字，不含之後加上的鐘塔之夢與 M5 章節；**目前值見文末「修訂 5」**。）
- Cron 單次寫入 ≤ `PURGE_BATCH` × 每人 16 列＝8,000 列（M3 當時：每人 3 格存檔、每章一筆通關紀錄、統計 trigger、容量計數、5 個玩家限流 bucket。2026-11-29 以前每人 32 列、`PURGE_BATCH=450`，單次 ≤ 14,400 列，見「修訂 5」；之後見「補充（2026-11-29）」）。
- 低熵檢查：客戶端產生器（`web/src/cloud/secrets.js`）用與伺服器相同的判斷重抽（未重抽時約 0.22% 的轉移碼會被拒），Worker 直接匯入同一份判斷。
- 客戶端：`enable()` 遇到新鮮的 transfer 待確認時回 `{ ok:false, kind:'pending_transfer', message:'上一次接續還在確認中，請稍候再試' }`；回報通關的遊戲時間超過 36000 秒時以 36000 回報。

## 修訂 4b（2026-10-17，M3 部署前最後一輪審查；與前文衝突時以本節為準）

### 1. 保留通道不可被並行請求放大
- 問題：修訂 4 的實作先只讀檢查保留名額，再「先計每日預算、後計保留名額」。單一帳號同時送 33 個寫入時，33 個都通過只讀檢查，每日預算被計 33 次（應為 3）。
- 修正：限流改成**一條 SQL 敘述原子計數**——在同一條敘述內先檢查全部 bucket 未滿，成立才一起加一，任何一個滿了就一列都不寫。已登入寫入先嘗試「端點限制＋保留名額＋每日預算」三者一起計；沒拿到（保留名額或每日預算已滿）就改為「端點限制＋全域每小時上限」，保留名額**不被消耗**。
- 結果：單一帳號並行 33 個寫入，`g:wday` 只增加 3；被擋下（429）的請求在並行時也是 0 列寫入。每日寫入上限的算式加入「並行失敗路徑」一項，以實測值（0 列）計入，總計仍為 **88,504 列**（M3 當時；目前值見「修訂 5」）。
- 每個請求的讀取列數因此增加（例如 PUT 約 16～20 列、建立玩家約 15～19 列），寫入列數不變；讀取額度（每日 500 萬列）遠大於寫入，不影響上限。

### 2. 轉移額度用完時不可分辨碰撞
- `POST /api/player` 與 rotate 在寫入轉移碼之前，先只讀檢查轉移相關 bucket（`ip:transfer`〔IPv6 另含 /48〕或 rotate 無 IP 時的 `pl:transfer`，以及 `g:transfer`）；任何一個已滿 → 一律 **429**，不執行 INSERT／UPDATE。避免額度用完後仍能由「碰撞 → 429」與「沒碰撞 → 成功」分辨是否猜中別人的轉移碼。
- 代價：轉移額度被灌滿時，新玩家暫時無法啟用雲端存檔（rotate 的冪等重送不受影響）。

### 3. 空帳號改看最後使用時間（**已由「修訂 5a」取代**：空帳號改回看 `created_at`）
- 修訂 4 第 2 節的「建立超過 7 天」改為「**超過 7 天沒有使用**（`last_seen < 現在 − 7 天`）」，其餘條件不變（沒有任何存檔也沒有通關紀錄）。`last_seen` 一天最多更新一次，實際上是至少約 6 天沒有任何已登入請求才會刪。
- 客戶端：401 的重新連結頁面加上「也可以重新啟用雲端存檔（本機存檔不受影響）。」

### 4. 用轉移碼接續被 429
- 客戶端 `connect` 收到 429 時，伺服器確定沒有處理 → **清除待確認區**，不再擋住接下來的「啟用雲端存檔」（原本會擋 `PENDING_MAX_AGE_S` 10 分鐘）。

### 5. 回報通關失敗時補送
- 客戶端回報通關遇到 429、逾時、網路錯誤或 5xx 時，把這筆記在本機 `steel-labyrinth:cloud-clear-queue`（`{ player_id, records:{ <章>: { chapter, ending, play_seconds, collapse } } }`，**各章只留最新一筆**）。
- 下次啟動（`recover`）或下次通關回報成功後，每筆**補送一次**：成功或 400 → 刪除；429 → 這次停止、保留到下次；401 或停用雲端 → 全部清掉；換了帳號（player_id 不同）→ 舊帳號的紀錄作廢。
- 伺服器端的通關紀錄只在成績改善時更新，重送同一筆不會讓紀錄變差。

---

# 鐘塔之夢（M4，2026-10-17）

## Turnstile
- Worker secret `TURNSTILE_SECRET`；vars `TURNSTILE_HOSTNAMES`（逗號分隔，siteverify 回傳的 hostname 必須在清單內）。
- 驗證：Worker 呼叫 `https://challenges.cloudflare.com/turnstile/v0/siteverify`（`secret`、`response`、`remoteip`），要求 `success: true`、`hostname` 在清單內、`action` 符合端點（見下）。逾時 5 秒或失敗 → 403 `turnstile_failed`（「人機驗證失敗，請再試一次」）。
- 本機與測試使用 Cloudflare 官方測試金鑰（always-pass／always-fail），E2E 不連外網：Worker 的 siteverify 呼叫可由測試替換。
- **`POST /api/player` 改為需要** `turnstile_token`（action `create_player`）。冪等規則優先：若 `token` 的雜湊已存在 → 直接 200，不驗證 Turnstile（Turnstile token 只能用一次，逾時重送時已失效）。

## `POST /api/dream/pass` — 取得夢境通行證
- 需要 `Authorization: Bearer <token>`；body `{ "turnstile_token" }`（action `dream_pass`）。
- 200：`{ "pass": "<通行證>", "expires_at": <秒> }`。通行證＝`base64url(payload).base64url(HMAC-SHA256)`，payload `{ "p": player_id, "exp": 秒 }`，有效 30 分鐘；HMAC 金鑰是 Worker secret `DREAM_PASS_SECRET`。
- 限流：同一玩家每小時 6 次。

## `POST /api/dream/chat` — 與夢客對話
- 需要 `Authorization: Bearer <token>`，且 body 帶有效的 `pass`（屬於同一玩家、未過期）；否則 401 `pass_invalid`（客戶端重新取得通行證）。
- body：
  ```json
  { "pass": "…", "guest": "three", "chapter": "chapter3",
    "history": [ { "role": "player", "text": "…" }, { "role": "guest", "text": "…" } ],
    "input": "你是誰？" }
  ```
  - `guest`：`[a-z0-9_]{1,32}`，必須是已上傳的夢客。`input` 1～120 字（以字元計，去頭尾空白、移除控制與 Cf 字元）；`history` 最多 6 則、每則 ≤ 150 字，超過就截掉較舊的。
  - `chapter`：玩家目前所在章節；**伺服器取 min(宣稱的章節, `CHAPTERS` 中最後一個)**，以 `CHAPTERS` 的順序比較；不在清單內 → 400。夢客的知識卡只取到這一章為止（人設有重設點時，從重設點起算，見文末「補充（2026-11-29）：知識卡從重設點重新起算」）。
- 200（一律 200，用 `source` 區分）：
  ```json
  { "reply": "……", "source": "ai" | "scripted", "reason": null | "quota" | "budget" | "ai_error" | "filtered", "remaining_today": 17 }
  ```
  - `source: "scripted"` 時，`reply` 取自該夢客的預寫台詞（依 reason 選對應的一組，隨機一句）。
- 額度：每位玩家每 UTC 日 `DREAM_CHATS_PER_DAY=20` 句（`scripted` 不扣）；全站每日 neurons 預算 `DREAM_NEURONS_PER_DAY=8000`。每次呼叫 AI 前先預扣估計值，呼叫後依實際 usage（若模型回報）修正。
- AI：Workers AI binding `AI`，模型由 vars `DREAM_MODEL` 決定；`max_tokens` 300；溫度 0.7。
- 輸出處理（依序）：去除 `<think>…</think>` 與 Markdown 符號 → 去除 HTML 標籤 → 截到 150 字（在句號處截斷）→ 用 `dream_lexicon` 檢查簡體字與陸用語，命中就重新生成一次，仍命中 → `scripted`＋`filtered` → 檢查是否自稱 AI、提到人設規則用語（由人設的 `leak_markers` 定義），命中同樣重試一次再改用預寫。
- 隱私：不儲存 `input`、`history`、`reply`；log 只記 reason 與耗時。

## 補充（2026-10-17，鐘塔之夢：通行證帶今日剩餘句數）
1. `POST /api/dream/pass` 的 200 回應多一個 `remaining_today`：`{ "pass": "…", "expires_at": <秒>, "remaining_today": 20 }`。值＝`DREAM_CHATS_PER_DAY` − 這位玩家今日（UTC 日）已用的句數，最小 0；與 `/api/dream/chat` 回應的 `remaining_today` 是同一個計數（`pl:dchat:<player_id>`）。取得通行證只讀這個計數、不扣額度。
2. 額度用完（`remaining_today: 0`）時照樣發通行證；之後的 `/api/dream/chat` 回 `scripted`＋`quota`。
3. 客戶端拿到通行證後立即顯示「今日剩餘 N 句」（不必等第一句回覆）；之後以每次 `/api/dream/chat` 回應的值更新。回應沒有這個欄位或值不合法（不是非負整數）時維持原本的顯示（尚未知道時顯示「—」）。

## 私有資料上傳
- `tools/upload-dream.mjs`（公開 repo 的工具，資料來自私有 repo）：把 `dream/personas/*.json` 與 `dream/lexicon.json` 轉成 SQL，`wrangler d1 execute --remote --file` 寫入 `dream_personas`、`dream_lexicon`。Worker 讀取後快取在記憶體（每個 isolate 最多 10 分鐘）。
- 公開 repo 不包含任何人設內容與詞表；測試使用 `tests/worker/fixtures/` 的假人設與假詞表。

# 鐘塔之夢 修訂 1（2026-10-18，依 M4 第一輪對抗審查定案；與前文衝突時以本節為準）

## A. AI 呼叫次數與速度限制（修正：讓回覆被過濾就能無限呼叫 AI）
- 新增每位玩家每 UTC 日的 **AI 呼叫次數** bucket `pl:dcall`，上限 `DREAM_CALLS_PER_DAY`（＝`DREAM_CHATS_PER_DAY × 2`）。**每次實際呼叫 AI 都計入，任何結果都不退還**（含 filtered、ai_error、重試）。
- `remaining_today` 的句數照舊（filtered／ai_error 不扣句數，玩家體驗不變），但 `pl:dcall` 用完時回 `scripted`＋`quota`。
- 每位玩家每分鐘最多 `DREAM_CHATS_PER_MINUTE=6` 次 chat 請求，超過回 429。
- 每次 AI 呼叫的 neurons 計費夾在 `[DREAM_NEURONS_MIN_PER_CALL, DREAM_NEURONS_MAX_PER_CALL]`（最大值約為估計值的 3 倍），不完全信任 usage。

## B. 通行證容量（修正：失敗的 Turnstile 就能耗盡全站通行證）
- 依序：權杖驗證 → 計入**玩家** bucket → 驗證 Turnstile → **通過後**才計入全站 `g:dpass`。Turnstile 失敗不消耗全站額度。
- 通行證有效時間改為 `DREAM_PASS_TTL_S=7200`（2 小時）；全站上限依每日寫入算式重新評估（目標：同時入夢的玩家 ≥ 100 人），結果寫進 vars。
- 200 回應新增 `ttl_s`（剩餘秒數）。**客戶端以「收到回應的本機時間＋ttl_s」判斷過期**，不使用 `expires_at` 與裝置時鐘比較（修正：裝置時鐘不準時無限重新驗證）。客戶端一次送出最多重新驗證 1 次。

## C. 夢客回覆簽章（修正：偽造夢客說過的話）
- 每則 `source: "ai"` 或 `"scripted"` 的回覆，回應帶 `sig`＝`base64url(HMAC-SHA256(DREAM_PASS_SECRET, player_id ‖ guest ‖ reply))`。
- `history` 中 `role: "guest"` 的項目必須帶正確的 `sig`，否則伺服器**丟掉該則**（不報錯）；`role: "player"` 的項目照舊（玩家自己說的話）。
- 客戶端把回應的 `sig` 原樣保存在對話紀錄裡，送 history 時帶上。

## D. 輸出檢查（修正：品牌、時事、不雅、非中文、正規化繞過）
- 所有檢查前先做正規化：NFKC → 移除 `\p{Cc}`、`\p{Cf}`（零寬、RTL 等）→ 比對用的版本再移除空白與標點。**送給玩家的回覆本身也要移除 Cc／Cf**。
- AI 自稱、`leak_markers`、詞表、照抄人設（含 `deflect_topics`）都用正規化後的文字比對。
- 新增拒絕規則（命中 → 重試一次 → 預寫 `filtered`）：
  - 網址或網域（含 `www.`、`.com`、`.tw` 等）、電子郵件、電話或 6 位以上連續數字、「LINE ID」之類的聯絡方式；
  - 假冒系統訊息：以「【」「系統」「公告」「通知」開頭，或含「轉移碼」「存檔已」「刪除」「密碼」「帳號」；
  - 中文字比例過低：去除標點後，CJK 字少於全部文字的 60%；
  - 不雅、仇恨、自我傷害、政治與統戰用語清單 `dream_blocklist`（**放在私有 repo `dream/blocklist.json`，部署時上傳到 D1**）。

## E. 其他
- `deflect_topics` 改為依章節分層（`{ "chapter3": ["……"] }`，只取到伺服器判定的章節為止），寫法以抽象主題為主（不暗示答案存在）。
- `npm run worker:dev` 改為預設使用模擬 AI（不連 Cloudflare）；連真 AI 的版本改名為 `worker:dev:real-ai`，README 註明會用掉額度。

## 鐘塔之夢 修訂 1a（2026-10-18，實作定案；與修訂 1 衝突時以本節為準）
1. **通行證計數順序**：驗證 Turnstile 前只「讀」玩家 bucket（滿了 429、不呼叫 siteverify）；通過 → 玩家 bucket 與 `g:dpass` 一起原子計數；失敗 → 玩家 bucket 與 `g:dpassfail`（`RL_DREAM_PASS_FAIL_GLOBAL_PER_HOUR=10`）一起計，`g:dpassfail` 滿了就一列都不寫（照樣 403）。
2. **每分鐘限制**只計算實際會呼叫 AI 的請求；quota／budget 的預寫回應不計數、不寫入。
3. **句數 `pl:dchat`** 在 AI 回覆通過檢查後才原子計入（不預扣再退還）。並行時可能多呼叫幾次 AI，但仍受每分鐘 6 次、每日 `DREAM_CALLS_PER_DAY=40` 次限制。chat 可能回 `reason: "quota"` 但 `remaining_today > 0`（當日 AI 呼叫次數用完）。
4. `sig` 的 HMAC 內容是 `player_id + "\n" + guest + "\n" + reply`；history 中 guest 項目的 `text` 必須與收到的 `reply` 完全相同。人設有重設點、玩家又已經跨過時，多簽一段起算章節，見文末「補充（2026-11-29）：知識卡從重設點重新起算」。
5. 回覆含方向控制字元（RTL 等）一律拒絕；只含零寬字元時清除後照常。迴避主題的照抄判定：同一則回覆碰到 2 個以上主題，或任一段照抄 10 字以上；人設與界線中以「」『』框起來的台詞不算照抄。
6. vars：`DREAM_NEURONS_MIN_PER_CALL=10`、`DREAM_NEURONS_MAX_PER_CALL=60`、`DREAM_PASS_TTL_S=7200`、`RL_DREAM_PASS_GLOBAL_PER_HOUR=50`（約 100 人同時入夢）。最壞每日寫入 98,507 列。

## 鐘塔之夢 修訂 1b（2026-10-18，部署前最後一輪修正；與前面衝突時以本節為準）
1. **拒絕清單**：以標點切段、不跨段比對（空白、連接號、間隔號不切，照樣繞不過）；數字形的詞（只由數字或中文數字組成）前後緊鄰其他數字時不算。`exceptions`：完全落在例外詞範圍內的那一次命中不算，超出例外詞範圍或同段另外出現的照樣命中（例外詞必須包含整個被擋的詞）。
2. **常用詞**：洩漏特徵只用較長的片語（「我收到的指示」「我的設定是」「系統提示」…）與照抄提示詞段落標題；聯絡方式不含「賴我」「威信」「電報」；假冒系統訊息只認【系統】【公告】這類標記、句首「系統：」「通知：」與「系統通知」「系統公告」等片語；「密碼」「刪除」要和轉移碼／帳號／存檔一起出現，或在索取密碼時才算。中文字比例不計阿拉伯數字。
3. **每 IP 每日 AI 呼叫上限** `ip:dcall`（IPv4 單一位址、IPv6 /64，每日換鹽）：`DREAM_CALLS_PER_IP_PER_DAY=60`，與 `pl:dcall` 一起原子計數（重試也計）；滿了回 `scripted`＋`reason: "quota"`（`remaining_today` 可能 > 0）。`ip:dcall` 由 Cron 清除。為了維持每日寫入 < 10 萬列，`DREAM_NEURONS_PER_DAY` 由 8000 降為 7000（每日最多 700 次 AI 呼叫 × 6 列＋700 列清理）；最壞每日寫入 99,407 列（M4 當時；目前值見「修訂 5」）。
4. **送給模型的訊息**一律 user／assistant 交替、以 user 結尾：合併連續同角色（以換行接起來）、去掉開頭的 assistant。
5. **通行證**：`g:dpassfail` 滿了之後，Turnstile 失敗不寫 D1，改在 Worker 記憶體裡計每位玩家的失敗次數（每個 isolate 各自計），到 `RL_DREAM_PASS_PER_HOUR` 次就直接 429、不呼叫 siteverify；成功的玩家不受影響。
6. **客戶端**：收到 `reason` 為 `quota`／`budget` 但 `remaining_today > 0` 時，剩餘句數顯示「—」、提示「夢境今天變得模糊了，明天再來吧。」；被每分鐘 429 擋下的玩家訊息在畫面上標示「沒有送出」，之後不放進 history。

# 修訂 5（2026-10-21，M5 第一輪對抗審查後的修正輪；與前文衝突時以本節為準）

## 1. 空帳號不能累積
- 問題：`RL_PLAYER_GLOBAL_PER_HOUR=60` 時，一個 UTC 日最多可建立 60 × 25＝1,500 個帳號，而 Cron 每天只刪 `PURGE_BATCH=340` 人——惡意大量建立的空帳號會越積越多，最後頂到 `MAX_PLAYERS` 讓正常玩家無法啟用雲端存檔。
- 修正：`RL_PLAYER_GLOBAL_PER_HOUR` **60 → 15**（每天約 360 個、最壞 25 個時間窗 375 個新帳號）；用省下的寫入額度把 `PURGE_BATCH` **340 → 450**，每日可清理人數 ≥ 每日最多新建帳號數。`tests/worker/cron-cost.test.js` 斷言 `PURGE_BATCH ≥ RL_PLAYER_GLOBAL_PER_HOUR × 25`。
- 代價：全站每小時最多 15 個新玩家啟用雲端存檔（超過回 429，稍後再試；本機遊戲不受影響）。

## 2. 每日寫入上限（實測，2026-10-21）
建立玩家 15×25×8＝3,000＋轉移 120×25×6＝18,000＋已登入每小時通道 100×25×5＝12,500＋保留通道 4,000×6＝24,000
＋last_seen 5,000＋Cron 450 人×32 列＝14,400＋IP 限流紀錄清理（15×25＋120×25）×2＋4＝6,754＋並行失敗路徑 0
＋夢境通行證 3,000＋夢客對話 700 次 × 6 列＝4,200＋ip:dcall 清理 700＋夢境限流紀錄清理 3 ＝ **91,557 列**（約 8% 餘裕；2026-11-07 起再加清理執行紀錄 2 列＝91,559 列）。
Cron 單次寫入 ≤ 450 × 32＝14,400 列（2026-11-29 起改為實測 10,359 列，見文末補充）。

## 3. `/api/clear` 的結局必須屬於該章
- vars `ENDINGS` 改成逗號分隔的「章節:結局」，正式值 `finale:fog_walker,finale:lamp_kept,finale:dawn`，必須等於公開資料所有 story 的 `story.id:endings[].id`（`tests/worker/clear-ending.test.js` 把關）。
- `ending` 必須是該 `chapter` 的結局，例如 `{ "chapter": "prologue", "ending": "lamp_kept" }` → 400；格式不對（沒有章節或結局）的白名單項目不生效。沒有結局的章節仍送 null。不新增任何寫入（同一個 INSERT … ON CONFLICT）。

## 4. 目前的值（一覽）
| 設定 | 值 |
|---|---|
| `RL_PLAYER_GLOBAL_PER_HOUR` | 15 |
| `RL_TRANSFER_GLOBAL_PER_HOUR` | 60（2026-12-02 由 120 調降，見文末補充） |
| `RL_WRITE_GLOBAL_PER_HOUR` | 100 |
| `RL_WRITE_GLOBAL_PER_DAY` | 4000 |
| `PURGE_BATCH` | 450 |
| `MAX_PLAYERS` | 5000 |
| `ENDINGS` | `finale:fog_walker,finale:lamp_kept,finale:dawn` |

# 修訂 5a（2026-10-21，M5 部署前最後的小修正；與前文衝突時以本節為準）

## 空帳號依建立時間清除，不看 `last_seen`
- 問題：修訂 4b 第 3 節把空帳號清理改成看 `last_seen`，而任何已登入請求（包括讀取）每天都會更新一次 `last_seen`——空帳號只要定期被碰一下就永遠不會被刪，惡意大量建立的空帳號可以靠定期讀取一直佔住 `MAX_PLAYERS` 名額。
- 修正：Cron 刪除「**建立（`created_at`）超過 7 天**、沒有任何存檔（已刪除的空槽不算）也沒有任何通關紀錄」的玩家，**不看 `last_seen`**。有存檔或通關紀錄的帳號照舊依「`last_seen` 超過 180 天」清理。刪除時仍把條件再判斷一次（選出名單與刪除之間剛上傳存檔的玩家不會被誤刪）。
- 對玩家的影響：**啟用雲端存檔後 7 天內都沒有上傳過存檔（也沒有通關紀錄）的帳號會被清除**。之後這台裝置的雲端請求會收到 401，畫面上會看到「雲端連結已失效」的重新連結頁面；重新啟用雲端存檔即可（本機存檔不受影響）。雲端總覽的介紹頁與重新連結頁都說明這個規則。
- 寫入成本不變：只換了 Cron 查詢的條件欄位，每日寫入上限仍為 **91,557 列**（`tests/worker/cron-cost.test.js` 把關）。
- 測試：`tests/worker/rev5a.test.js`（建立 8 天、昨天才碰過、沒有任何資料 → 刪；建立 8 天、有存檔 → 不刪；建立 6 天的空帳號 → 不刪）。

## 補充（2026-11-07）：每日清理的執行紀錄
- 新資料表 `purge_runs`（`worker/migrations/0005_purge_runs.sql`）：Cron 每次清理完成後寫一列（UTC 日期為鍵，同一天重跑覆蓋），欄位為排程時間、刪除玩家數、過期限流數、批次、耗時；只保留最近 60 天，沒有任何 player_id 或權杖。
- 寫紀錄與清理分開執行：紀錄寫失敗不會讓清理被復原，只多印一行 `{"event":"purge_record_failed",…}`。
- 原因：Workers Logs 在免費方案只保留 3 天，而且 wrangler 的 OAuth 權杖沒有 log 查詢權限；這張表讓「哪一天漏跑」在 60 天內都能用唯讀查詢確認（私有 repo 的 `tools/player-stats/stats.sh`）。
- 每日寫入：新增 1 列＋刪最舊 1 列＝2 列，惡意流量每日上限 91,557 → **91,559 列**（`tests/worker/cron-cost.test.js` 把關）。
- 部署順序：`wrangler deploy` 不會自動套用 migration，先 `npm run worker:migrate:remote` 再部署。順序顛倒也不會壞：新表不存在時只印 `purge_record_failed`，清理照常。

## 補充（2026-11-29，M8：清理時的章節統計改成彙總扣除）

- `worker/migrations/0006_purge_stats.sql` 移除 `clears_stats_delete` trigger。Cron 清理時，同一個 batch 先用 `UPDATE chapter_stats … FROM (SELECT chapter, COUNT(*), SUM(play_seconds) … GROUP BY chapter)` 按章節扣除，再刪通關紀錄；舊 trigger 還在時（Worker 先部署、migration 還沒套）交給 trigger 扣，不重複扣。
- 每章的清理成本每人 2 列 → 1 列，章節統計整批每章最多 1 列。一次清理 450 人：14,400 → **10,359 列**（每人 23 列＋9 列）。
- `tests/worker/cron-cost.test.js` 的 Cron 項目改用實測一次清理 `PURGE_BATCH` 個最壞情況玩家的列數：惡意流量每日上限 91,559 → **87,518 列**；另推算再加 9 章為 91,577 列，斷言低於 95,000 列（保留 5% 餘裕）。

## 補充（2026-11-29）：知識卡從重設點重新起算

- 人設可以加選填的 `knowledge_reset_at`（章節 id 陣列）。玩家的章節在某個重設點（含）之後時，知識卡與 `deflect_topics` 從「不晚於玩家章節的最後一個重設點」重新起算，之前章節的內容不進提示詞，照抄檢查也只比對這個範圍的迴避主題。重設點不在 `CHAPTERS` 就忽略；欄位格式不對時當成沒有重設。
- 上傳工具（`tools/upload-dream.mjs`）要求這個欄位是不重複的章節鍵陣列，而且每個重設點都有知識卡（避免重設後提示詞沒有任何背景知識）。
- 夢客回覆的簽章（「C. 夢客回覆簽章」）在玩家已經跨過重設點時多簽一段起算章節：`player_id ‖ guest ‖ 起算章節 ‖ reply`。所以重設點之前的回覆放在 `history` 裡會驗不過、被丟掉，不會把舊內容帶回提示詞。沒有重設時簽章格式和以前相同，既有的對話紀錄不會失效。只保證「夢客的回覆」被丟掉：玩家自己說過的話沒有簽章，同一次遊玩跨過重設點時仍可能留在 history（客戶端以夢客為單位暫存在記憶體，重新整理頁面就清空）。
- 預寫台詞往前找章節時，也不跨過重設點；重設已生效又找不到時，不退回上傳時存的 `scripted`（那是最早一章的台詞），改用「……」。上傳時記得在重設點那章或之後的 story 寫 `guests[].scripted`。
- 驗證 history 的簽章時，原文含 Cc 字元（例如換行）的 guest 項目一律丟掉：伺服器簽出的回覆不含 Cc，含的一定是偽造的。
- 上線順序：先部署支援這個欄位的 Worker，再上傳帶這個欄位的人設（舊 Worker 會忽略它、照舊累積）。

## 補充（2026-12-01）：遊戲旗標與「這一刻的狀況」

- `POST /api/dream/chat` 的 body 可以多帶選填的 `flags`（字串陣列）：客戶端目前遊戲狀態裡值為 `true`、名稱符合 `[a-z0-9_]{1,64}` 的旗標（`web/src/cloud/dream.js` 的 `flagsForDream`，最多 800 個，JSON 不超過 12KB，留空間給 history 與輸入）。清單最前面是客戶端依主角的譜系加上的 `lin_start_<起始譜系>`、`lin_now_<目前譜系>`（不在存檔裡；還沒有譜系時沒有；不會被上限截掉；同時只有一個 `lin_now_*`，存檔旗標裡同樣開頭的不送），其餘照名稱排序。伺服器把它們當一般旗標，`knowledge_when` 的條件可以用 `{ "flag": "lin_now_<id>" }` 讀。不是陣列或超過 1000 個 → 400；格式不對的單筆略過。舊客戶端不帶 `flags` 時，提示詞不放【這一刻的狀況】（帶空陣列才照條件判斷）。
- 人設可以加選填的 `knowledge_when`：`{ "章節": [ { "if": 條件, "text": "……" } ] }`。條件只支援 `{ "flag" }`、`{ "not_flag" }`、`{ "all": [...] }`、`{ "any": [...] }`，一個物件只能有一個鍵，最多巢狀 9 層（上傳工具拒絕更深的；伺服器把更深的當作不成立）。章節範圍和知識卡相同（含重設點）。條件成立的卡放進提示詞的【這一刻的狀況】，並告訴模型這一段和【你知道的事】或玩家說的話不同時，以這一段為準。照抄這個段落標題（帶【】）或說明「以這一段為準」的回覆，會被洩漏檢查擋下；不帶括號、自然說出口的「這一刻的狀況」不算。
- 旗標來自客戶端，玩家可以竄改。所以條件卡只能寫該章節本來就允許玩家知道的內容；竄改只會影響他自己看到的夢客反應，拿不到還沒開放章節的內容。
- 上傳工具驗證 `knowledge_when` 的格式（章節鍵、條件、旗標名稱、`text`）。

## 補充（2026-12-02）：轉移碼全域上限 120 → 60，留額度給之後的章節

- 第二部開放後，「補充（2026-11-29，M8：清理時的章節統計改成彙總扣除）」的推算值 91,577 列成為目前的每日上限（共 18 章），再推算加 9 章為 95,636 列。只有 Cron 清理的成本會隨章節增加（一次清理 450 人時每章約 451 列），照這個速度，下一部就會用掉 5% 的餘裕。
- `RL_TRANSFER_GLOBAL_PER_HOUR` 由 120 降為 **60**（程式內預設值一起改）。轉移 120×25×6＝18,000 → 9,000 列；限流紀錄清理裡轉移碼那一項 120×25×2＝6,000 → 3,000 列。合計省 12,000 列。
- 結果：每日上限 **79,577 列**；推算再加 9 章為 **83,636 列**。這兩個數字假設 migration 0006 已經套用（正式環境已於 2026-12-02 套用）。`tests/worker/cron-cost.test.js` 改成兩者都斷言低於 95,000 列：之後開新的一部，如果會吃掉 5% 餘裕，測試會先失敗。
- 對玩家的影響：全站每小時最多 60 次轉移碼嘗試（含建立玩家與 rotate 的碰撞 409）。每個來源的上限不變：IPv4 每個位址每小時 10 次；IPv6 每個 /64 每小時 10 次，而且每個 /48 每小時 20 次。正常使用時感覺不到差別。
- 代價：佔滿全域上限的成本減半。約 6 個 IPv4（原本 12 個）或 3 個 IPv6 /48，就能在那一小時內讓建立玩家、rotate、換裝置轉移全部回 429；`/api/transfer` 沒有 Turnstile，佔滿不需要通過驗證。影響是雲端暫時無法使用，本機遊戲不受影響。這是用來換每日寫入額度的取捨；要讓兩邊都不吃虧，長期做法是改通關紀錄的資料結構，讓清理成本不再隨章節增加。
- 這次只改設定值，不需要 migration，部署 Worker 即可生效。

## 補充（2026-12-05）：第三部開放後的每日寫入上限

- 第三部開放後共 27 章，「補充（2026-12-02）」推算的 83,636 列成為目前的每日上限；再推算加 9 章為 **87,695 列**。兩者都低於 95,000 列（`tests/worker/cron-cost.test.js` 斷言）。
- 這次沒有新增寫入路徑，也沒有新的 migration；增加的只有 Cron 清理的章節統計（每章約 451 列；已由「補充（2026-12-06）」取代）。照這個速度，大約到第五部會碰到 95,000，開新的一部前要重新評估。

## 補充（2026-12-06）：清理改成寫入列數預算制

- 做法：Cron 選名單時，估計每位候選人刪除時要寫幾列（成本＝玩家本身 1＋容量計數 1＋玩家限流 bucket 種類數 9＋存檔 3＋通關紀錄列數）。bucket 一律以種類數計、存檔一律以 3 格計（`saves.slot` 只能是 1～3），不看當下實際有幾列，所以是嚴格上限：選名單到刪除之間，空帳號就算上傳又刪除存檔、留下已刪除的空槽，實際寫入也不會超過估計。依成本由小到大（相同時空帳號優先，也就是 `last_seen` 未超過 180 天的排前面）、再依 `player_id` 排序，取「累計成本不超過 `PURGE_ROW_BUDGET`」的最長前綴，而且最多 `PURGE_BATCH` 人；遇到第一位會超過預算的就停。刪除時照舊再判斷一次條件，所以實際寫入只會比估計少。章節統計照 0006 的方式整批每章最多寫 1 列，不算在預算裡。
- 預算上限的前提是 migration 0006 已套用（正式環境已套用）：舊的 `clears_stats_delete` trigger 還在時，每刪一筆通關紀錄會多寫 1 列，實際寫入會超過預算。
- vars `PURGE_ROW_BUDGET=9000`，`PURGE_BATCH` 維持 450。成本最低的一級是 14 列：空帳號（不論有沒有已刪除的空槽）和沒有通關紀錄的過期玩家同一級，同級裡空帳號優先。`PURGE_ROW_BUDGET` ≥ `PURGE_BATCH` × 14（450 × 14＝6,300 ≤ 9,000），所以這一級的前 450 位每天一定刪得完；每天至少清 450 人 ≥ 每日最多新建 375 個帳號，空帳號不會累積。
- 180 天的說法：超過 180 天未登入的帳號，會在之後的清理中陸續刪除（不會比 180 天早）。有通關紀錄的過期玩家排在最低一級之後，刪到預算為止：同時過期的人很多、又同時有大量空帳號時，最壞可能晚數週。例如 27 章、5,000 位每章都通關的玩家同時過期（每人 41 列），每天另有 375 個空帳號時，`PURGE_BATCH` 每天只剩 75 個名額，約 67 天清完（兩者合計其實受 `MAX_PLAYERS` 限制，這是寬鬆上限）；沒有空帳號時每天可刪 219 人，約 23 天清完。7 天的空帳號規則不受影響。
- 每日最壞寫入：Cron 項目由「實測一次清理 `PURGE_BATCH` 個最壞情況玩家」改成上限「`PURGE_ROW_BUDGET`＋章數」，每多一章只增加章節統計 1 列。目前共 27 章：Cron 9,027 列（實測最壞情況一次清理 9,006 列），每日上限 83,636 → **74,186 列**；推算再加 9 章為 **74,195 列**。兩者都低於 95,000 列（`tests/worker/cron-cost.test.js` 斷言；同一個測試另外實測再加 9 章、27 章時一次清理的寫入都不超過「預算＋章數」）。過期限流紀錄的清理和以前一樣另計在每日上限的「限流紀錄清理」，不佔這個預算。
- 執行紀錄：`worker/migrations/0007_purge_runs_rows_written.sql` 在 `purge_runs` 加 `rows_written`（允許 NULL，舊列是 NULL）。`rows_written` 是玩家清理那個 batch 的實際寫入列數（含章節統計，取自 D1 回傳的 meta，不多讀寫），**不含過期限流紀錄的清理**；那部分是 `expired_rate_limits`（每列寫 1 列），這次清理的總寫入＝`rows_written`＋`expired_rate_limits`。清理的 log 那一行也多了 `row_budget`、`rows_written`，仍然不含任何 player_id 或權杖。
- 部署順序：先 `npm run worker:migrate:remote`（套 0007），再 `npm run worker:deploy`。順序顛倒也不會壞：新 Worker 在沒有這個欄位時只印 `purge_record_failed`，清理照常；舊 Worker 在套了 0007 之後照常運作（不寫這個欄位）。

## 補充（2026-12-15）：開放第四部後的每日寫入上限

- 第四部開放後共 36 章。沒有新增寫入路徑、沒有新的 migration，`PURGE_ROW_BUDGET`（9,000）與 `PURGE_BATCH`（450）不變。
- 每日最壞寫入：Cron 上限＝`PURGE_ROW_BUDGET`＋章數＝9,036 列（實測最壞情況一次清理 9,036 列），每日上限 74,186 → **74,195 列**；推算再加 9 章為 **74,204 列**。兩者都低於 95,000 列（`tests/worker/cron-cost.test.js` 斷言）。
