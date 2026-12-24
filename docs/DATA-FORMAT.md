# 資料格式（引擎與內容的共同約定）

所有遊戲內容都是 JSON，放在 `web/data/`。引擎（`web/src/core/`）只解讀資料，不寫死任何內容。
所有清單一律用**陣列＋`id` 欄位**（不用物件的 key 當 id，因為 JSON 重複的 key 會被靜默覆蓋）。
`npm run check` 會強制檢查 id 唯一、引用存在、劇情沒有死路。

## 目錄

```
web/data/
├─ manifest.json        已開放章節與起始點
├─ tiles.json           地形種類
├─ items.json           道具
├─ lineages/<id>.json   譜系（只放已開放的階位）
├─ maps/<id>.json       地圖
└─ story/<chapter>.json 該章的全部對話
```

## manifest.json
```json
{ "chapters": ["prologue"],
  "start": { "map": "attic", "spawn": "default", "dialogue": "dlg_opening" },
  "files": { "maps": ["attic"], "story": ["prologue"], "lineages": ["trace"] } }
```

- `start.echo_charges`（選填，預設 0）：新遊戲的殘響次數。序章為 3。

## tiles.json
```json
[ { "id": "wall", "solid": true, "color": "#2b2f3a" }, { "id": "floor", "solid": false, "color": "#5a5248" },
  { "id": "gas_lamp", "solid": true, "color": "#e0a050", "glow": true } ]
```
- `solid` 必須是布林值；`glow`（選填，布林）為 true 時畫面會在該格加上燈光光暈。

## items.json
```json
[ { "id": "attic_key", "name": "閣樓鑰匙", "desc": "……" } ]
```

## lineages/<id>.json
```json
{ "id": "trace", "source": "mirror", "nature": "看穿真相",
  "ranks": [ { "rank": 9, "name": "讀痕者", "field": ["trace"] } ] }
```
- `ranks` 是陣列，每筆用 `rank`（數字）當識別，同一譜系內不可重複。
- 公開資料只放**已開放**的階位（防劇透），更高階位留在私有企劃 repo。

## 私有註記
原稿可以用 `_` 開頭的欄位寫私有註記（例如 `"_note": "伏筆：……"`），`npm run build:data` 發布前會遞迴剝除。
唯一例外是地圖 `legend` 裡的 `"_"` 鍵（代表地形字元），其他位置的 `"_"` 一律剝除。

## maps/<id>.json
```jsonc
{
  "id": "attic", "name": "鐵橋街 17 號・閣樓",
  "tiles": ["##########", "#........#"],          // 每列等長；字元對應 legend
  "legend": { "#": "wall", ".": "floor" },         // 值必須是 tiles.json 的 id
  "spawns": [ { "id": "default", "x": 2, "y": 2, "dir": "down" } ],   // dir: up/down/left/right
  "on_enter": "dlg_xxx",                           // 選填：第一次進入時觸發（自動記旗標 enter:<map id>）
  "objects": [
    { "id": "obj_vial", "x": 6, "y": 1, "sprite": "vial", "solid": true,
      "look": "dlg_vial_look",                     // 【調查】
      "echo": "dlg_vial_echo",                     // 選填：【殘響】
      "if": { "not_flag": "vial_broken" } },       // 選填：條件成立才出現
    { "id": "obj_door", "x": 5, "y": 7, "sprite": "door", "solid": true,
      "look": "dlg_door_look",
      "lock": {
        "flag": "door_open",                       // 解開後設定的旗標；旗標成立時物件視為已解開
        "solvable_by": ["trace"],                  // 可以解開它的探索標籤
        "fallback": "item:attic_key",              // 必填：不靠能力的解法（目前只支援 item:<id>）
        "on_tag": { "trace": "dlg_door_echo" },    // 用標籤解開時播放的對話
        "on_item": "dlg_door_key",                 // 用道具解開時播放的對話
        "locked": "dlg_door_locked" } }            // 還打不開時播放的對話
  ],
  "exits": [ { "x": 5, "y": 8, "to": "stairs", "spawn": "from_attic",
               "requires": { "flag": "door_open" }, "blocked": "dlg_door_locked" } ],
  "triggers": [ { "id": "trg_window", "x": 3, "y": 4, "dialogue": "dlg_xxx", "once": true, "if": { } } ]
}
```
- 座標從 0 開始，`(x, y)` = 第 y 列第 x 個字元。
- 物件、出口、觸發點的座標必須在地圖範圍內，而且都不可放在 solid 地形上。
- 出口與觸發點是「踩上去就觸發」的格子；出口不可以和 solid 物件重疊（否則永遠踩不到）。
- 門這類 lock 物件放在通道上，出口放在門後面那一格。
- 已解開的 lock 物件不再阻擋（`solid` 失效），代表門打開了。

## story/<chapter>.json
```jsonc
{ "id": "prologue", "title": "序章",
  "end_screen": { "title": "序章　完", "subtitle": "第一章　製作中" },   // chapter_end 後的畫面文字（subtitle 見下）
  "dialogues": [
  { "id": "dlg_vial_look", "start": "n1", "nodes": [
    { "id": "n1", "speaker": null, "text": "桌上有一個空藥瓶……", "next": "n2" },
    { "id": "n2", "speaker": "{name}", "text": "這是……我喝的？", "effects": [ { "set_flag": "saw_vial" } ], "next": "END" },
    { "id": "n3", "text": "要怎麼回答？", "choices": [
        { "text": "說實話", "next": "n4", "effects": [ { "set_flag": "told_truth" } ] },
        { "text": "看穿她", "if": { "echo_gte": 1 }, "next": "n5", "effects": [ { "use_echo": true } ] } ] }
  ] } ] }
```
- `end_screen.title` 必填（非空字串）。`end_screen.subtitle` 有寫就必須是非空字串；沒有 `continue` 的結束畫面可以不寫（畫面不顯示副標，例如只放標題與致謝的結局畫面），有 `continue` 的一定要寫。建置會拿掉最後一個開放章節的 `continue`，所以那一章由 build-data 在拿掉 `continue` 之前檢查（沒寫或不是非空字串就中止）。
- 節點必須有 `next`（節點 id 或 `"END"`）或 `choices`（至少一個選項，每個選項都有 `next`）。
- 條件分歧：節點可以加 `"branches": [ { "if": {…}, "next": "nX" } ]`，在節點的文字與效果處理完後依序檢查，
  第一個成立的就走它的 `next`；都不成立就走節點本身的 `next`（所以有 `branches` 的節點也必須有 `next`）。
  `branches` 和 `choices` 不能同時出現。節點可以沒有 `text`（純分歧節點，不顯示任何東西）。
- 會給道具或一次性旗標的對話，請用 `branches` 檢查旗標，避免重複調查時重複取得。
- `speaker`：`null` 是旁白；`"{name}"` 是主角；其他字串是 NPC 名字。
- `text` 與 `speaker` 可以使用 `{name}`，會代入主角名字。
- `screen`（選填）：只接受 `"dark"`，顯示這一句時對話框後面整個畫面（地圖、HUD、觸控按鈕）蓋成黑幕，選項節點也可以帶。
  下一個顯示的節點沒有這個欄位就淡出露出地圖；連續幾句都要黑就每一句都寫。對話結束時一定會收掉。
  新遊戲或進下一章的第一段對話，起始節點（`start`）帶這個欄位時，地圖一進場就是黑的。純分歧節點不顯示，寫了沒有作用；戰鬥中的對話不會變黑。
- 所有節點都必須能從 `start` 走到，而且至少有一條路走到 `END`。
- 選項的 `if` 不成立時不顯示；同一節點至少要有一個選項**沒有** `if`，確保永遠有路可走。

## 條件（condition）
| 寫法 | 意義 |
|---|---|
| `{ "flag": "x" }` | 旗標 x 成立 |
| `{ "not_flag": "x" }` | 旗標 x 不成立 |
| `{ "item": "id" }` | 持有道具 |
| `{ "echo_gte": 1 }` | 殘響剩餘次數 ≥ n |
| `{ "lineage": "trace" }` | 目前譜系 |
| `{ "lineage_start": "trace" }` | 起始譜系（`lineage.learned` 的第一段）。見「起始譜系與調查鍵」 |
| `{ "lineage_learned": "trace" }` | 學過的譜系（`lineage.learned` 的任何一段，含目前與起點）。見「起始譜系與調查鍵」 |
| `{ "rank_lte": 8 }` | 階位數字 ≤ n（數字越小越強） |
| `{ "all": [ ... ] }`／`{ "any": [ ... ] }`／`{ "not": { ... } }` | 組合 |

未知的條件寫法一律**丟錯**，不可以當成成立。

## 效果（effect）
| 寫法 | 意義 |
|---|---|
| `{ "set_flag": "x" }`／`{ "clear_flag": "x" }` | 設定／清除旗標 |
| `{ "give_item": "id" }`／`{ "take_item": "id" }` | 取得／失去道具 |
| `{ "resonance": "lie_exposed" }` | 觸發共鳴事件（累加計數） |
| `{ "collapse": 5 }` | 崩解值增減（必須是整數；結果夾在 0～100） |
| `{ "use_echo": true }` | 消耗 1 次殘響（同時崩解 +5）。**只能放在選項上**，而且該選項的 `if` 必須保證 `echo_gte ≥ 1` |
| `{ "clear_echo": true }` | 殘響次數歸 0（不加崩解；已經是 0 時不變）。序章的殘響在喝下別條譜系的靈劑時熄滅用，見「起始譜系與調查鍵」 |
| `{ "chapter_end": "prologue" }` | 章節結束（限制見下方「chapter_end 的規則」） |

未知的效果寫法一律丟錯。

**會留下接續的效果只能放在對話**：`battle`、`goto`、`enter_dream`、`wake`、`open_chat`、`open_trade`、`resolve_ending`、`promote`
會寫進 `state.pending`，等對話播完才處理。放在道具 `field_effects`（地圖選單使用）或遭遇 `on_win.effects` 時，要等下一段對話播完才處理，
重新挑戰、存檔都會把它清掉，所以 validate 報錯。勝利後要接劇情（再打一場、移動地圖、入夢、晉升……），寫在 `on_win.dialogue` 那段對話裡；
道具要觸發劇情，改成在對話裡判斷持有道具。`chapter_end` 同樣只能放在對話。

**chapter_end 的規則**（遊戲在對話播完時比對 `chapter_done` 偵測章末，已經結束過的章節再寫一次不算；以下是讓隊伍上限檢查成立的限制）：
- (a) 只能放在對話，不能放在道具 `field_effects` 或遭遇 `on_win.effects`。
- (b) 值必須是對話所在檔案的章節（story 的 id）。所以結局對話必須和 `endings` 放在同一個檔案。
- (c) 前面章節的流程不可以經接續走到之後章節的章末對話（遊戲會直接跳到那一章的章末）。接續包括 `goto`（含目的地圖的 `on_enter`）、
  `enter_dream`（目的地圖的 `on_enter`）、`wake`、`battle` 的 `on_win.dialogue`、`resolve_ending`、章末 `continue`。
  validate 以「對話所在的檔案」推定播放的章節（章末 `continue` 是下一章、新遊戲與其他起點是起點那一章），**不看條件**：
  前面章節檔案裡的對話即使用旗標守門，接續走到之後章節的章末也會被擋。之後章節播到已經結束過的章節的章末對話（重用前面的對話）可以。
- (d) 地圖物件、觸發點直接開打的遭遇（物件或觸發點的 `"battle": "enc_id"`；先播 `look`／`dialogue` 再開打也算）不知道在哪一章播，
  勝利後的對話連同接續一律不可以有 `chapter_end`（不管值是哪一章，連最早的章節〔`manifest.chapters` 的第一個〕也不行；物件或觸發點的 `if` 守門也不算）。
  比 (c) 嚴格的理由：勝利後的對話是開打的接續，(c) 判斷接續時，章節跟著起點走；直接開打的起點是地圖上的物件或觸發點，
  同一張地圖可能好幾章都走得到（包括比勝利後的對話所在檔案更早的章節——打贏就會直接跳到之後章節的章末），validate 不推定章節，所以一律擋。
  同一個遭遇只要有一個物件或觸發點直接開打，就受這條限制（即使別處也用對話開打它）。
- 替代寫法：把那條分支搬到之後章節檔案裡的新對話，地圖物件用 `if` 分流（例如 `{ "flag": "pX_started" }`）；或用每章一份的地圖副本；
  要在戰鬥後結束章節，改成在對話裡用 `battle` 開打，**開打的那段對話和勝利後的對話都放在那一章的檔案裡**
  （(c) 以開打那段對話的檔案推定播放的章節；它放在前面章節的檔案時，勝利後走到這一章的章末會被 (c) 擋下），同一個遭遇不要再被物件或觸發點直接開打。
  **開打的對話由地圖直接引用時**（物件 `look`、觸發點等），照下一條用旗標（例如 `pX_started`）守門——validate 檢查不到，地圖在之前的章節走得到時，打贏會直接跳到這一章的章末。
- 劇本作者要遵守（檢查不到、也不模擬）：之後章節檔案裡、地圖直接引用的對話（物件 look／echo／lock、觸發點、出口 blocked、地圖 `on_enter`），
  在之前的章節不會播出——要用旗標（例如 `pX_started`）守門。

## 遊戲狀態（存檔只存這些事實）
```jsonc
{ "schema_version": 1,
  "player": { "name": "雷恩・葛雷" },
  "lineage": null,                      // 或 { "id": "trace", "rank": 9 }（存檔 v5 起多一個 learned，見「存檔 v5」）
  "location": { "map": "attic", "x": 2, "y": 2, "dir": "down" },
  "flags": { "door_open": true },
  "items": { "attic_key": 1 },
  "echo": { "charges": 3 },
  "collapse": 0,
  "resonance": { "lie_exposed": 1 },
  "chapter": "prologue", "chapter_done": [],
  "playtime_s": 0 }
```

## 讀檔驗證
讀檔一律經過 `deserialize`（格式）與 `sanitizeLoadedState(state, data)`（語意）：
- 數值：`echo.charges` 為 0～99 的整數、`collapse` 為 0～100 的整數、`playtime_s` ≥ 0、道具數量為正整數，否則拒絕讀檔。
- 名字：重新經過 `sanitizeName`。
- 譜系：`lineage` 為 null，或 id 存在於資料中、rank 是該譜系已開放的階位，否則拒絕（存檔 v5 起改看 `learned` 的每一段，見「存檔 v5」）。
- 位置：地圖必須存在（否則拒絕）；座標不是整數、超出範圍、在 solid 地形或 solid 物件上、方向不合法時，**改放到該地圖第一個 spawn** 並附上警告，不拒絕。
- 拒絕時回傳 `{ ok:false, reason }`，存檔槽在畫面上顯示為「已損壞」或「版本較新」。

## 探索標籤從哪裡來
`availableFieldTags(state, data)` ＝ 目前譜系「已達到的階位」的 `field` 標籤 ∪ 暫時能力。
序章的暫時能力是殘響：`echo.charges > 0` 時提供 `trace` 標籤，用一次扣一次。
- 譜系本身已提供 `trace` 時，【殘響】／【回溯】**免費**，不扣次數、不加崩解。
- 調查鍵（E 鍵）用的標籤依譜系：學過讀痕者時是 `trace`（【回溯】）；沒學過的是目前譜系階 9 的探索標籤，一樣免費。見「起始譜系與調查鍵」。
- 【調查】絕不消耗殘響：調查鎖住的物件時只嘗試免費解法（譜系標籤、道具），都沒有就播 `locked`。
- 【調查】這一次會解開的鎖：先在還沒開的狀態播 `look`，播完才設 `lock.flag`、播標籤演出與 `on_tag`／`on_item`（core 的 `investigate` 回傳 `lookFirst: true`）。所以 `look` 可以依 `lock.flag` 分「鎖著」「開著」兩種描述；`look`「鎖著」的分支只放描述，不要放效果、選項或 `goto`（播完會重新判斷一次開鎖）；「開著」的分支可以。
- 鎖住的物件如果有 `look`，調查時先播 `look` 再嘗試解鎖；`locked` 只在 `look` 不存在時代替它。

---

# 戰鬥與隊伍（M2 起）

## 新增檔案
```
web/data/
├─ characters.json   主角與隊友
├─ skills.json       技能
├─ enemies.json      敵人
└─ encounters.json   遭遇（敵人組合）
```
`manifest.files` 不需要列這四個檔案（固定檔名，和 tiles／items 一樣）。

## 能力值
| 鍵 | 意義 |
|---|---|
| `hp` | 生命上限 |
| `sp` | 靈力上限（施放技能的消耗） |
| `atk`／`def` | 攻擊／防禦 |
| `spd` | 速度（行動順序） |
| `will` | 意志（減免崩解、抵抗異常狀態） |
| `eva` | 閃避率（%） |

能力值＝`characters.base`＋該角色譜系**已達到的所有階位**（rank ≥ 目前階位；主角交織過時依 `lineage.learned` 的每一段，見「交織與共鳴事件」）的 `stats` 加總＋裝備（M2 沒有裝備）。主角讀到有 `hero_stats` 的階位時改用 `hero_stats`（見「持續傷害與主角能力值」）。由 `deriveStats` 算出，存檔不存。

## characters.json
```json
[ { "id": "hero", "name": "{name}", "sprite": "hero",
    "base": { "hp": 60, "sp": 20, "atk": 10, "def": 6, "spd": 10, "will": 10, "eva": 5 },
    "skills": ["attack", "guard", "shoot"] },
  { "id": "ada", "name": "艾妲・費恩", "sprite": "ada", "lineage": { "id": "dream", "rank": 8 },
    "base": { "hp": 50, "sp": 30, "atk": 7, "def": 5, "spd": 12, "will": 14, "eva": 5 },
    "skills": ["attack", "guard"] } ]
```
- `skills`：不靠譜系的共通技能。實際可用技能＝`skills` ∪ 譜系已達到階位的 `skills`。
- 主角的譜系來自遊戲狀態 `lineage`（喝下靈劑後才有）；隊友的譜系固定寫在這裡。

## lineages/<id>.json 的 rank 擴充
```json
{ "rank": 9, "name": "讀痕者", "field": ["trace"], "skills": ["omen"],
  "stats": { "hp": 10, "sp": 10, "will": 4 } }
```
- `hero_stats`（選填，格式同 `stats`）：主角專用的成長，主角讀到這一階時取代 `stats`；隊友一律讀 `stats`。見「持續傷害與主角能力值」。

## skills.json
```jsonc
[ { "id": "omen", "name": "預兆", "desc": "看穿敵人的下一步，並更容易閃避。",
    "cost": { "sp": 4 },               // 選填：sp／ammo
    "target": "enemy",                 // enemy／enemy_all／ally／ally_other／ally_all／self（ally_other：M9，我方單體、不含自己）
    "effects": [ { "type": "reveal_intent" }, { "type": "buff", "stat": "eva", "amount": 40, "turns": 3, "on": "self" } ],
    "tags": [] } ]                     // 選填：例如 "whisper"
```
- 每個效果積木預設作用在技能的 `target`；寫 `"on": "self"` 則作用在施放者自己。

### 效果積木
| type | 欄位 | 說明 |
|---|---|---|
| `damage` | `power`（%）、`stat`（預設 atk）、`ignore_def`、`fixed` | 見傷害公式；有 `fixed` 就是固定傷害 |
| `heal` | `pct`（生命上限的 %）或 `amount` | 回復生命，不超過上限 |
| `sp` | `amount` | 回復／扣除靈力 |
| `buff`／`debuff` | `stat`、`pct`、`turns` | 能力值 ±pct%；同一能力值同類效果整筆擇一（M9，見「戰鬥機制（M9）」） |
| `status` | `status`（sleep／confuse／taunt／guard／bind／silence，M8 加上 deceived／misdirect／decoy／nightmare／stance）、`chance`（%）、`turns`、`cancel_intent`（選填，只能是 `true`、只用在 sleep） | 機率受目標 `will` 減免：實際機率＝chance × 50 ÷ (50＋will)。nightmare 例外，見「戰鬥的新狀態與積木（M8）」。`cancel_intent`：施加睡眠時取消目標敵人已決定的下一步，醒來重新決定（見「戰鬥機制（續）」） |
| `cure` | `status`（同 `status` 積木的狀態，另外可以是 `burn`／`poison`） | 移除目標的指定狀態（M8）或持續傷害；目標沒有這個狀態時送出 `cure_none`，畫面顯示「沒有○○」。同一招有兩個以上的 `cure` 時只記真的解除的，見「持續傷害與主角能力值」 |
| `reveal_intent` | — | 顯示目標敵人下一次行動（技能與目標） |
| `collapse` | `amount` | 增加主角崩解：實際值＝round(amount × 50 ÷ (50＋主角 will))；主角不在場也照算 |
| `summon` | `enemy`、`max` | 召喚敵人，場上同種敵人不超過 max |
| `delayed_damage` | `power`（1～300）、`turns`（1～3） | M9：延遲結算的傷害，見「戰鬥機制（M9）」 |
| `dot` | `kind`（burn／poison）、`power`（1～100）、`turns`（1～5） | 持續傷害（灼燒、中毒），見「持續傷害與主角能力值」 |
| `settle_delayed` | — | 目標身上所有待結算的延遲傷害照記下的順序一次全部結算；沒有時送 `delayed_none`（見「戰鬥機制（續）」） |

未知的 type 或欄位型別錯誤一律丟錯（validate 會先擋）。

### 公式（引擎與平衡測試共用，改公式必須同步改測試）
- **命中**：攻擊方是敵人時，命中率＝100 − 目標 eva（含增益）；`fixed` 傷害與 `ignore_def` 也會被閃避。
- **傷害**：base＝攻擊方 stat × power ÷ 100；未 `ignore_def` 時 base −＝ 目標 def × 0.5；
  再乘亂數 0.9～1.1、爆擊（5%）× 1.5、目標防禦中（guard）× 0.5；最後 round，最少 1。
- **行動順序（CTB）**：每位行動者有行動值 ct，從 0 開始；每一跳所有人 ct ＋＝ spd，最先達到 100 的人行動，行動後 ct −＝ 100。
  同一跳有多人達到 100：ct 高者先；再平手時我方先於敵方，同陣營依隊伍順序。睡眠中的角色照樣累積 ct，但輪到時跳過並減少睡眠回合。
- **敵人意圖**：敵人在戰鬥開始時、以及每次行動後，立刻決定「下一次行動」（技能與目標）並記在戰鬥狀態裡。
  預兆顯示的就是這個意圖，所以必定成真；目標若在那之前倒下，改打隊伍中下一位存活者（依隊伍順序）。
  敵人中了誤認或轉向（M8）時，意圖的目標在中狀態的當下就改寫，揭露的意圖跟著更新，所以仍然必定成真。

## enemies.json
```jsonc
[ { "id": "fogwalker", "name": "霧行者", "sprite": "fogwalker", "rank": 9,
    "stats": { "hp": 40, "sp": 0, "atk": 9, "def": 4, "spd": 9, "will": 5, "eva": 5 },
    "skills": ["attack", "whisper_minor"],
    "ai": [ { "skill": "whisper_minor", "weight": 1, "if": { "turn_gte": 2 } }, { "skill": "attack", "weight": 3 } ],
    "phases": [ { "hp_lte_pct": 50, "add_ai": [ { "skill": "call_fog", "weight": 2 } ], "dialogue": "dlg_x" } ],  // 選填
    "drops": [ { "item": "bandage", "chance": 30 } ] } ]
```
- AI：先過濾 `if` 成立的規則，再依 weight 加權抽選（用戰鬥 PRNG）；至少要有一條沒有 `if` 的規則。
- 戰鬥條件：`hp_lte_pct`、`turn_gte`、`allies_lte`（場上敵人數）、`target_has_status`、`all`／`any`／`not`。`turn_gte` 算的是這名敵人實際行動過的次數：睡眠、定身被跳過的回合不算（已知行為）。
- 目標選擇：單體技能選我方「生命比例最低」者；有 taunt 的角色優先。
- `status_turns_max`（選填）：`{ "confuse": 2, "nightmare": 0 }`＝敵對陣營對這名敵人施加這種狀態時，回合數最多 N；0＝不會中（不擲骰，送 `status_immune`，畫面「對X沒有效果」）。見「戰鬥機制（續）」。

## encounters.json
```jsonc
[ { "id": "enc_dock_1", "enemies": ["fogwalker", "fogwalker"], "bg": "dock",
    "can_flee": true,
    "on_win": { "effects": [ { "set_flag": "dock_fight_1" } ], "dialogue": "dlg_after_fight" },
    "on_lose": "retry" } ]             // retry＝回到戰前自動存檔；continue＝照樣執行 on_win 的劇情（教學戰用）
```
`on_win.effects` 只能放馬上生效的效果（旗標、道具、入隊……）；會留下接續的效果（`battle`、`goto`、`enter_dream`、`wake`、`open_chat`、
`open_trade`、`resolve_ending`、`promote`）與 `chapter_end` 不行，要寫在 `on_win.dialogue` 那段對話裡（見「效果（effect）」）。

## 地圖與對話的擴充
- 物件與觸發點可以加 `"battle": "enc_id"`：調查物件或踩到觸發點時，先播 `look`／`dialogue`（若有），再開始戰鬥。
  這樣開打的遭遇，勝利後的對話連同接續不可以有 `chapter_end`（「chapter_end 的規則」第 (d) 條）；要在戰鬥後結束章節，改用對話裡的 `battle` 效果，
  並照同一處的替代寫法放檔案、用旗標守門。
- 新增對話效果：
| 寫法 | 意義 |
|---|---|
| `{ "battle": "enc_id" }` | 這段對話結束後開始戰鬥 |
| `{ "set_lineage": { "id": "trace", "rank": 9 } }` | 主角成為該譜系、階位 |
| `{ "join_party": "ada" }`／`{ "leave_party": "ada" }` | 隊友加入／離開（隊伍最多 3 人，主角永遠在） |
| `{ "give_ammo": 6 }` | 子彈增加（上限 12） |
| `{ "heal_party": true }` | 全隊生命與靈力回滿 |
| `{ "goto": { "map": "office", "spawn": "door", "dialogue": "dlg_x" } }` | 對話結束後移動到其他地圖（dialogue 選填） |
| `{ "set_party": ["ally_a", "ally_b"] }` | 一次換整隊（M8，見「隊伍（M8）」） |
| `{ "promote_ally": { "id": "ally_a", "rank": 7 } }` | 隊友晉升（M8，見「隊伍（M8）」） |
- story 的 `end_screen` 可以加 `"continue": { "map": …, "spawn": …, "dialogue": … }`：章節結束畫面出現「繼續」，進入下一章（下一章要已開放；依條件分流的 `alt` 見「跨部銜接」）。
- 新增條件：`{ "in_party": "ada" }`、`{ "ammo_gte": 1 }`。

## 存檔 v2（新增的事實欄位）
```jsonc
{ "schema_version": 2,
  "party": [ { "id": "hero", "hp": 70, "sp": 30 }, { "id": "ada", "hp": 50, "sp": 30 } ],   // 目前值；上限由 deriveStats 算
  "ammo": 3,
  "pending": null }                    // 對話結束後要執行的事（battle／goto），存檔時一律為 null
```
- v1→v2 遷移：`party` ＝ 只有主角、生命與靈力為滿值（遷移時無法算上限，記為 `null`，讀檔時由 `sanitizeLoadedState` 補成上限）；`ammo` ＝ 持有 revolver 時 3，否則 0。
- 讀檔驗證：hp／sp 為 0 以上的整數或 null（超過上限時夾到上限並警告 `party_clamped`，不拒絕，以免調降數值後舊存檔無法讀取）；隊伍成員必須存在於 characters.json、主角必須在第一位、不可重複；ammo 0～12 整數。
- 戰鬥開始前自動存檔到 `steel-labyrinth:save:auto`，給「重新挑戰」使用；不占用 3 個手動存檔槽。

## 規格補充（2026-10-16，依第一、二章設計回饋定案）
1. **道具**：items.json 的道具可以加
   - `"target"`（同技能的 target）＋`"battle_effects": [效果積木]`：戰鬥中使用，用掉 1 個。
   - `"field_effects": [對話效果]`：在地圖選單中使用（例如鎮靜香 `{ "collapse": -15 }`），用掉 1 個。
     只能放馬上生效的效果；會留下接續的效果（`battle`、`goto`、`enter_dream`、`wake`、`open_chat`、`open_trade`、`resolve_ending`、
     `promote`）與 `chapter_end` 不行（見「效果（effect）」）。
   兩者都沒有的道具是劇情道具，不能使用。
2. **buff／debuff 可以用加法**：寫 `"amount": 20` 代表能力值直接 ±20（eva 這類百分比能力值請用 amount）；`pct` 與 `amount` 擇一。
3. **意志減免只套用在敵對效果**：`status` 的機率減免、只有在「施放者與目標不同陣營」時才計算；我方對自己或隊友施放的 guard、taunt 必定成功。
4. **崩解減免只套用在增加**：`collapse` 的 amount 為負（降低崩解）時不受意志縮放。崩解只屬於主角，`collapse` 積木不論 target 是誰都作用在主角身上。
5. **phases**：`add_ai`、`dialogue` 都是選填。一次攻擊跨過多個門檻時，依門檻由高到低依序觸發，每段只觸發一次。
   - `on_kill`（選填，`true`／`false`，預設 `false`）：敵人被**一擊打倒**（這一擊把生命打到 0）時，跨過的階段裡只有標了 `on_kill: true` 的仍會觸發（依門檻由高到低，之後才倒下），沒標的直接跳過——例如歐斯華剩 28% 被一擊打倒，不會再播「他在叫人」。用在打倒時也非播不可的劇情階段，例如潮兆的第十三響（`tide_omen`、`tide_omen_nocap` 的 25% 階段）。不是 true/false 時 validate 報錯。
6. **免費可達性分析**的入口也包含：`goto` 的 dialogue、`end_screen.continue` 的地圖與 dialogue、遭遇 `on_win.dialogue`（遭遇本身必須能從免費入口觸發）。

## 規格補充 2（2026-10-17，依 M2 第一輪對抗審查定案）
1. **重新挑戰**：戰敗或崩解後的「重新挑戰」＝戰前狀態，但全隊生命、靈力回滿，崩解改為 min(戰前崩解, 60)。由核心 `prepareRetry(preState, data)` 計算。
2. **睡眠**：受到傷害（damage 事件 amount ≥ 1）就會醒來，移除 sleep 狀態。
3. **預兆的收益**：被 `reveal_intent` 揭露的意圖，在該敵人執行它時，對我方造成的傷害 × 0.5、`collapse` 增加量 × 0.5（在其他減免之後計算，結果 round，最少 1 才算命中傷害）。揭露的意圖在施放時就寫進 log 的 `intent_revealed`，畫面必須立刻顯示，不依賴之後再查詢。
4. **崩解要命中才算**：一次行動的所有目標都閃避時，該行動的 `collapse` 不生效。
5. **階段對話**：`phases[].dialogue` 只能有 `set_flag`／`clear_flag` 效果，其他效果 validate 報錯。
6. **選單位置**：技能可以加 `"menu": "root"`，表示顯示在戰鬥指令第一層（例如攻擊、開槍、防禦）；其他技能在「技能」子選單。
7. **召喚訊息**：敵人可以加 `"summon_text"`（例如「從霧裡出現了！」），沒有就用「{name}出現了！」。
8. **共鳴顯示**：譜系可以加 `"show_resonance": true`，主角屬於該譜系時 HUD 顯示共鳴度。
9. **逃跑**：逃跑成功後，玩家回到踩上觸發點之前的那一格（物件觸發的戰鬥則留在原地）。
10. **validate 新增**：每名角色（主角與隊友）至少有一個不消耗任何資源的技能；`join_party` 造成的隊伍人數靜態上限不超過 3；敵人 `ai` 只能引用自己 `skills` 裡的技能；我方技能不能有 `summon`；角色在任何已開放階位的能力值都必須 > 0（hp、spd 至少 1）；遭遇最多 3 名敵人（含召喚上限合計不超過 4）。
11. 計畫 S2 提到的 `battle_seed` **不存檔**：每次開戰（含重新挑戰）都產生新種子。

## 規格補充 3（2026-10-17，依 M2 第二輪對抗審查定案）
1. **重新挑戰不能撈好處**：重新挑戰的那場戰鬥一律不能逃跑；結束（勝利或 continue）時，崩解寫回 max(戰後崩解, 戰前崩解)。生命、靈力照戰後的值。
2. **催眠要有正收益**：睡眠中的目標受到的**第一次**傷害 × 1.5（在其他倍率之後、round 之前計算），然後醒來（`wake` 事件）。
3. **隊伍上限檢查**：validate 計算「可能同時在隊」的人數時要算進 `leave_party`；輪替隊友（任何時刻 ≤ 3 人）不可誤報。
4. **一次性觸發點的戰鬥**：觸發點同時有 `once: true` 與可逃跑（`can_flee: true`）的 `battle` 時，validate 報錯（逃跑後遭遇會永久消失）；請改用 `if: { not_flag }` 搭配勝利旗標。
5. **逃跑退回**：前一格目前不能站（`canMove` 為 false）時，留在原地。

---

# 鐘塔之夢（M4 起）

## 地圖
- 地圖可以加 `"dream": true`：這是夢境地圖。進入夢境時記住現實的位置，醒來時回到那裡。
- 夢境地圖的物件可以加 `"guest": "three"`：夢客。調查時先播 `look` 對話；`look` 對話可以有效果 `{ "open_chat": "three" }`，對話結束後開啟自由交談介面（需要雲端；未啟用時播放 `"not_open"` 預寫台詞）。

## 入夢與醒來（對話效果）
| 寫法 | 意義 |
|---|---|
| `{ "enter_dream": { "map": "clocktower", "spawn": "center" } }` | 對話結束後入夢：記住目前的現實位置到 `state.dream_return`，移動到夢境地圖 |
| `{ "wake": true }` | 對話結束後醒來：回到 `state.dream_return`，並清除它 |
| `{ "open_chat": "three" }` | 對話結束後開啟與該夢客的自由交談 |

- 現實地圖的物件可以加 `"dream": { "if": {條件} }`：調查時在 `look` 之後多一個選項「入夢」（條件成立才出現；文字可以自訂，見下方補充 5）。
- 存檔 v3：新增 `dream_return`（null 或 `{ map, x, y, dir }`）。v2→v3 遷移補 null。夢境中存檔、讀檔都允許；讀檔時 `dream_return` 指向的地圖必須存在，否則改成該章的預設起點並警告。

## 夢客的預寫台詞（公開，放在章節的 story 檔）
```jsonc
{ "id": "chapter3", "guests": [
  { "id": "three", "name": "三點", "sprite": "guest_three",
    "scripted": {
      "greeting": ["……又見面了。", "鐘聲還沒響完，你可以多待一會兒。"],
      "fallback": ["霧太濃了，我聽不清楚你說什麼。"],     // ai_error
      "quota":    ["夢境變得模糊了，今天先聊到這裡吧。"],   // quota／budget
      "filtered": ["……我好像說錯話了，當我沒說。"],        // filtered
      "not_open": ["（啟用雲端存檔後，可以和夢客自由交談。）"] } } ] }
```
- 這些台詞只能寫已開放章節的內容；夢客的人設、知識卡與 AI 提示詞**不放在公開資料**。

## 補充（2026-10-17，依第三章設計回饋）
1. 現實物件的入夢欄位必須寫明目的地：`"dream": { "if": {條件}, "map": "clocktower", "spawn": "center" }`（`if` 選填；`map` 必須是 `dream: true` 的地圖；`spawn` 必須存在）。
2. `wake` 可以帶醒來後要播的對話：`{ "wake": true }` 或 `{ "wake": { "dialogue": "dlg_x" } }`。
3. `open_chat` 可以放在節點或選項的 effects（和其他效果一樣）。
4. 夢客的 AI 提示詞**不包含玩家的真名**；鐘塔裡一律以代號（主角為「十二點」）稱呼。
5. 入夢選項的文字可以由資料提供（選填）：`"dream": { "if": {條件}, "map": "clocktower", "spawn": "center", "prompt": "提示文字", "yes": "入夢的選項", "no": "不入夢的選項" }`。
   - 三個欄位都是選填、各自獨立；沒寫的用預設：`prompt`「一陣倦意湧上來。遠處好像有鐘聲。」、`yes`「入夢」、`no`「留在現實」。
   - 必須是非空字串（只有空白也不行），否則 validate 報錯；文字可以用 `{name}`（和對話一樣代入）。
   - 選項順序固定：第一個是 `yes`（入夢），第二個是 `no`。
   - 這些文字屬於玩家看得到的字串，`tools/export-strings.mjs` 會匯出（`unique_id`：`maps/<地圖>.json#<物件>.dream.<欄位>`）。

## 補充（2026-10-18，依 M4 第一輪對抗審查）
1. 讀檔時：`dream_return` 指向夢境地圖 → 視為不合法，改成該章起點並警告；人在夢境地圖但 `dream_return` 是 null → 同上；人在現實地圖卻帶著 `dream_return` → 清成 null。
2. `wakeUp` 找不到有效的 `dream_return` 時，退路是**該章起點**（前一章 `end_screen.continue`；序章用 `manifest.start`），不是 `manifest.start`。

---

# 第一部完結（M5 起）

## 晉升
- 譜系的 rank 可以加 `potion`：
  ```json
  { "rank": 8, "name": "借聲者", "field": ["voice"], "skills": ["whisper"], "stats": { … },
    "potion": { "materials": [ { "item": "echo_moss", "count": 2 }, { "item": "choir_wax", "count": 1 } ],
                "resonance": 12, "forced_collapse": 40 } }
  ```
  - `materials`：喝下時消耗的道具。`resonance`：主角在**目前階位期間**累積的共鳴合計門檻（`state.resonance` 各事件數加總，晉升後歸零重新累積；譜系有 `resonance_events` 時只算這些事件，見「交織與共鳴事件」）。`forced_collapse`：共鳴不足仍硬喝時增加的崩解（喝下仍會晉升）。
- 對話效果 `{ "promote": { "lineage": "trace", "rank": 8 } }`：
  - 只能晉升到目前階位的下一階（數字減 1）；材料不足 → 效果不執行並把 `state.pending` 加入 `{ promote_failed: "materials" }`（畫面顯示原因）。
  - 共鳴足夠 → 晉升；共鳴不足 → 晉升並增加 `forced_collapse`。
  - 晉升後 `state.lineage.rank` 更新、`state.resonance` 歸零；能力值、技能、探索標籤由 `deriveStats`／`availableSkills`／`availableFieldTags` 依新階位計算。
- 新條件：`{ "can_promote": 8 }`（材料齊全且目前階位是 9）、`{ "resonance_gte": 12 }`、`{ "collapse_lte": 40 }`、`{ "collapse_gte": 60 }`。
- 存檔 v4：新增 `promotions`：`[{ "lineage", "rank", "forced": bool, "chapter" }]`（晉升紀錄，結局判定用）。v3→v4 遷移補空陣列。

## 交換（鐘塔之夢）
- 章節 story 的 `guests[]` 可以加 `trades`：
  ```json
  { "id": "nine_moss", "label": "兩包鎮靜香換一份回聲苔", "give": [ { "item": "sedative_incense", "count": 2 } ],
    "get": [ { "item": "echo_moss", "count": 1 } ], "if": { "flag": "ch4_started" }, "once": false }
  ```
- 夢客物件的 look 對話可以用效果 `{ "open_trade": "nine" }` 開啟交換介面。純客戶端、不連伺服器。
- `once: true` 的交換做過一次就記旗標 `trade:<guest>:<id>`，之後不再列出。

## 結局
- 終章 story 的 `endings`：依序比對，第一個 `if` 成立的就是結局；最後一筆必須沒有 `if`（保證有結局）。
  ```json
  "endings": [
    { "id": "lamp_kept", "title": "燈火未熄", "if": { "all": [ { "flag": "trusted_marlo" }, { "collapse_lte": 40 } ] }, "dialogue": "dlg_end_a" },
    { "id": "fog_walker", "title": "霧中行者", "if": { "collapse_gte": 70 }, "dialogue": "dlg_end_c" },
    { "id": "dawn", "title": "黎明之前", "dialogue": "dlg_end_b" } ]
  ```
- 對話效果 `{ "resolve_ending": true }`：依 `endings` 判定，對話結束後播放該結局的對話，並把結局 id 記在 `state.ending`。
- 結局對話的最後要有 `{ "chapter_end": "finale" }`；結局畫面顯示 `end_screen.title` 與結局名稱（`endings[].title`）。
- 讀檔：存檔停在已完成、有 `endings` 的章節，但 `state.ending` 是 null 或不屬於該章時（被竄改或舊版），用 `resolveEnding` 依旗標重新判定並顯示結局畫面，不會落在該章地圖（`web/src/ui/m5-view.js` 的 `resumeScene`）。
- 上面的判定表只是格式範例（條件可以用任何條件寫法）；正式資料的結局條件以私有企劃為準。
- `/api/clear` 的 `ending` 必須是該 chapter 的結局：vars `ENDINGS` 是逗號分隔的「章節:結局」（例如 `finale:dawn`），必須等於所有 story 的 `story.id:endings[].id`；沒有結局的章節仍送 null。

## 補充（2026-10-18，依故事聖經）
1. `{ "can_promote": N }`：通用寫法，表示「目前階位是 N+1，且晉升到 N 的材料齊全」。
2. 新條件 `{ "promoted_forced": N }`：晉升紀錄 `promotions` 中晉升到 N 的那一筆是硬喝（`forced: true`）。劇情用它判斷硬喝，不要另外重複寫共鳴門檻。
3. 夢客的 `guests` 讀取規則：以玩家目前章節的 story 為準；目前章節沒有定義該夢客時，往前一章找，直到找到為止。
4. 新的戰鬥狀態 `bind`（【影縛】）：持續期間跳過行動；**受到傷害不會解除**（和 sleep 不同）；受意志減免（敵對效果）。

## 補充（2026-10-18，依 M5 引擎實作）
1. `startDialogue(dlg, state, data)`、`evalCondition`、`applyEffect(s)` 都接受 `data`；含 `can_promote`／`promote`／`promoted_forced` 的對話必須傳 `data`。
2. `can_promote` 只能用在對話（節點 branches、選項 if）、交換與結局的條件；**不能**用在地圖物件 `if`、出口 `requires`、觸發點 `if`、入夢 `if`（這些求值時沒有 data，validate 會報錯）。晉升請在 look 對話裡分歧。
3. pending 的新項目：`{ type: "open_trade", guest }`、`{ type: "resolve_ending" }`、`{ type: "promote_failed", promote_failed: "materials"|"rank"|"lineage"|"weave", lineage, rank, missing: [{ item, have, need }] }`。
4. 存檔 v4 另有 `ending`（null 或結局 id），讀檔時不在任何章節 endings 裡就清成 null 並警告 `ending_reset`。
5. 交換 id 必須跨夢客唯一；同一夢客在不同章節可以重用同一個 id（`once` 旗標跨章節共用）。
6. 晉升後新階位的探索標籤（voice、shadow）算免費解法（與喝下讀痕者後的 trace 同理），前提是晉升材料能從免費入口取得（validate 檢查）。
7. 字串匯出有守門測試：新增任何字串欄位都要在 `tools/lib/strings.mjs` 與測試的 VISIBLE／HIDDEN 清單登記。

## 補充（2026-10-20，M5 整合）
1. **晉升演出改用 pending**：`promote` 成功時，引擎在 `state.pending` 加入 `{ type: "promoted", lineage, rank, forced }`。
   畫面（DialogueBox）比較對話每一步前後新增的 `promoted` 播晉升演出，不再比對 `promotions` 的長度；
   對話結束後 MapScene 取出 pending 時忽略它（演出已經播過）。存檔時 pending 一律為 null，所以不影響存檔格式。
2. **調查回報解鎖方式**：`investigate(obj, state, data)` 回傳 `unlock`：這次調查解開了鎖時為 `{ via: "tag"|"item", tag }`
   （`tag` 是用到的探索標籤，用道具時為 null），其他情況 null。`echo()` 也一律回傳 `unlock`（解開時 `{ via: "tag", tag }`）。
   畫面轉接層（adapters.js）只讀這個欄位，不再自己呼叫 `tryUnlock`。
3. **殘響鍵（解鎖鍵）的免費標籤規則在 core**：對鎖住、而且 `solvable_by` **不含** `trace` 的物件按【殘響】時，
   如果主角譜系提供的其他免費標籤（`voice`、`shadow`…）解得開，就直接用那個標籤解開——不看殘響次數、不扣次數、
   不加崩解、不用道具（道具只在【調查】時使用）。解不開時照舊（沒有殘留痕跡／殘響次數已用盡；
   沒學過讀痕者的提示見「調查鍵」的 `field_empty`）。
4. **結局畫面的致謝**：`end_screen` 可以加 `"credits": ["致謝", "……"]`（選填；至少一行、每行非空字串，可以用 `{name}`）。
   結局畫面依序顯示；沒有就不顯示致謝。屬於玩家看得到的字串（匯出 `story/<章>.json#end_screen.credits[i]`）。
5. **探索標籤的顯示名稱**：譜系 rank 可以加 `"field_labels": { "voice": "借聲" }`（選填；鍵必須是該階位 `field` 裡的標籤，
   值是非空字串）。畫面（HUD、晉升演出、解鎖提示）依資料顯示，找不到就顯示標籤 id。
   匯出 `lineages/<id>.json#ranks.<階>.field_labels.<標籤>`。
6. **戰鬥狀態 `silence`（禁聲）**：`status` 積木可以用 `"silence"`。持續期間只能使用不消耗靈力（`cost.sp` 為 0 或沒有）
   的技能與道具；`commands()` 把消耗靈力的技能標成 `usable: false`、`reason: "silence"`，`act()` 收到時丟錯；
   敵人的 AI 在禁聲中也不選消耗靈力的技能。機率受目標意志減免（敵對效果，同其他狀態），回合數照一般狀態遞減。
7. **隊伍上限檢查依劇情順序**（取代規格補充 3 第 3 條的兩兩比對）：validate 從新遊戲開始，依 `manifest.chapters`
   的順序追蹤「可能的隊伍狀態」：章節開場最先播，順序和遊戲相同——下一章先播 `end_screen.continue` 地圖的 `on_enter`
   （第一次進入才有，兩種都算）再播 continue 的對話；新遊戲、其他起點先播起點的對話再播起點地圖的 `on_enter`。
   接續（`battle`、`goto`、`enter_dream`、`wake`、`resolve_ending`）照遊戲的 pending 處理：對話播完才整批依序處理，
   接續裡又播的對話先處理完自己的接續；`goto` 先播目的地圖的 `on_enter`（第一次進入才有，兩種都算）再播 goto 的對話；
   遭遇先套 `on_win.effects` 再播 `on_win.dialogue`；`resolve_ending` 依這一章的 `endings` 分岔，只播挑中的那個結局對話。
   同一章其他自由入口的對話（地圖物件、觸發點等）視為任意順序、可以重播；對話中的分歧依旗標三值求值（只追蹤被 join／leave
   所在對話讀取、而且只由效果設定的旗標）。`chapter_end` 只能放在對話（道具 `field_effects`、遭遇 `on_win` 裡的 validate 擋下），
   值必須是所在對話的章節；只有目前章節的 `chapter_end` 算章末（前一章的對話在這一章重播時，它的 `chapter_end` 沒有作用）。
   前面章節的流程經接續走到之後章節的章末對話、其他起點的 `state.chapter_done` 沒有列出之前的全部章節，validate 會擋下（遊戲會跳章，檢查不模擬）；
   之後章節檔案裡、地圖直接引用的對話在之前的章節播出，validate 檢查不到，靠劇本以旗標守門（見「chapter_end 的規則」）。
   前面章節檔案裡、地圖引用到而且不動隊伍的對話（例如共用地圖上的 NPC）在之後的章節也視為可以重播。
   假設：前面章節的入隊／離隊／換隊對話不會在之後的章節重播；本章含 join／leave 的自由入口對話在章末前至少播過一次。
   任何可能的時刻人數（含主角）超過 3 就報錯。實作：`web/src/core/party-flow.js`。
8. **夢客的預寫台詞依章節上傳**：`tools/upload-dream.mjs` 讀全部章節的 story，人設資料帶
   `scripted`（章節順序最早的一份）與 `scripted_by_chapter`（`{ 章節: 預寫台詞 }`，每章都要有 greeting／fallback／quota／filtered）。
   和同一個起算範圍（`knowledge_reset_at`）裡的前一份一模一樣的不存，省 SQL 敘述的長度；Worker 往前找到的是同一份，玩家看到的不變。
   Worker 回預寫台詞時，取 `CHAPTERS` 順序中 ≤ 玩家宣稱的章節、最近的一份（當章沒有就往前一章找，不會用到後面章節）。

## 補充（2026-11-07，M6 背景音樂與環境音）
1. **地圖** `maps/<id>.json` 可以加 `"bgm"`、`"amb"`（選填）：值是音訊目錄（`web/audio/catalog.json`）的 cue id，`null`＝安靜；
   欄位不存在＝用目錄的預設（夢境地圖 `dream: true` 用 `defaults.dream`／`defaults.dream_amb`，其他用 `defaults.map`／`defaults.map_amb`）。
   ```json
   { "id": "dock", "name": "…", "bgm": null, "amb": "amb_harbor" }
   ```
   同一首曲子在地圖之間切換時不會重播（例如辦公室走到街道都是預設的城市曲）。
2. **遭遇** `encounters.json` 可以加 `"bgm"`（選填，Boss 戰用 `"bgm_boss"`，特別的 Boss 戰可以用 `"bgm_boss2"`）；不寫用 `defaults.battle`。
   戰鬥中地圖曲暫停、環境音壓低到 30%，戰鬥結束回地圖時從原位置接回。
3. **結局** `endings[]` 可以加 `"bgm"`（選填）；不寫用 `defaults.ending`。一般章節結束畫面用 `defaults.chapter_end`。
4. **驗證**：`validate.js` 只檢查型別（cue id 字串或 null；型別錯誤和其他資料錯誤一樣會擋下遊戲啟動），**不檢查 cue 是否存在**——
   cue 不存在時遊戲照常、該處保持安靜。cue 是否存在、種類（bgm／amb）對不對，由 `npm run check`（`tools/lib/audio-refs.mjs`）對照音訊目錄檢查，CI 會跑，發布前就擋下。
5. 對應關係寫在各筆資料（私有原稿）而不是公開的總表，所以會跟著章節開放（防劇透）。這些欄位是 cue id，不是玩家看得到的字串（字串匯出的 HIDDEN）。
6. 音訊目錄的 cue（公開）：`bgm_theme`、`bgm_city`、`bgm_dream`、`bgm_battle`、`bgm_boss`、`bgm_boss2`（特別的 Boss 戰）、`bgm_end_a`、`bgm_end_b`、`bgm_end_c`（結局畫面）；
   `amb_rain`、`amb_rain_in`（隔窗：雨聲加低通）、`amb_rain_sea`（雨聲加遠方霧笛）、`amb_machine`、`amb_harbor`、`amb_sewer`、`amb_wind`、`amb_clock`。
   環境音的隨機單次音（遠方鐘聲、霧笛）寫在目錄 cue 的 `scatter`，是程式合成，不下載音檔。

## 存檔 v5（2026-11-29）
- `lineage`：null，或 `{ id, rank, learned }`。`learned` 依序記下每一段走過的譜系與階位範圍 `[{ id, from, to }]`（`from ≥ to`，1～9）：
  - 段與段相接（下一段的 `from` ＝ 上一段的 `to` − 1），最後一段就是目前的 `id` 與 `rank`。
  - 只走一條譜系時只有一段 `{ id, from: 9, to: rank }`。`set_lineage` 把 `learned` 重設成這一段；同譜系 `promote` 把最後一段的 `to` 改成新階位。
  - 格式：第一段從 9 開始、相鄰兩段是不同的譜系（交織＝改走另一條）；最多 4 段。
  - 讀檔驗證：每一段的譜系都要存在、範圍內的每一階都要已開放、而且和目前譜系同一源流（`source`），否則拒絕（`unknown_lineage`）。所以譜系資料的階位必須從 9 開始連續（`npm run check` 把關）。
  - 記憶體中 `learned` 不合法是程式錯誤：晉升時丟錯，存檔照原樣寫出、讀回時被拒絕（不悄悄重設，避免交織紀錄不見）。
- `allies`：`{ "<隊友 id>": { "rank": N } }`，隊友的目前階位（沒有的隊友用 `characters.json` 的預設）；最多 32 筆。讀檔時不存在的隊友、主角、該隊友譜系沒有開放的階位、或比預設還弱（階位不可倒退）會被移除並警告（`allies_reset`）。
- `playtime_base`：時間起點（≥ 0）。大於 `playtime_s` 時調成 `playtime_s` 並警告（`playtime_base_clamped`）。
- v4 → v5 遷移：`lineage` 一律改寫成 `{ id, rank, learned: [{ id, from: 9, to: rank }] }`（誤帶的 `learned` 與多餘欄位都丟掉）、`allies` 補 `{}`、`playtime_base` 補 0。
- 能力值、技能、探索標籤依 `learned` 合併計算，見下一節「交織與共鳴事件」。

## 交織與共鳴事件（2026-11-29）
- 譜系資料的新欄位（都選填）：
  - `source`：源流（非空字串）。交織只能在同一源流。
  - `weave_at`：可以交織的階位（1～9 的整數陣列）。例如 `[N]` 表示從這條譜系的階 N＋1 晉升到階 N 時，可以改走同一源流的另一條譜系；這條譜系必須有 rank＋1，而且要寫 `source`。
  - `resonance_events`：這條譜系的本性對應的共鳴事件（不重複的非空字串陣列）。主角的共鳴合計只算目前譜系的這些事件；沒有這個欄位、或還沒有譜系時全部計入。
- 效果 `{ "promote": { "lineage": "<另一條譜系>", "rank": N, "weave": true } }`：交織。條件是目前階位是 rank＋1、rank 在目前譜系的 `weave_at` 裡、目標是同一源流的另一條譜系、目標有階位 rank；材料、共鳴門檻、硬喝的崩解都用目標階位的 `potion`；共鳴以換之前的譜系計。成功時 `lineage.learned` 多一段 `{ id, from: rank, to: rank }`。失敗原因 `promote_failed`：`rank`（不是下一階）、`weave`（不能在這裡換到這條譜系）、`materials`。
- 條件 `can_promote` 的物件寫法 `{ "lineage": "<另一條譜系>", "rank": N }`：lineage 是目前譜系時同整數寫法；是其他譜系時，能交織到那裡而且材料齊全才成立。
- 條件 `resonance_gte` 和 `can_promote` 一樣需要遊戲資料（要查目前譜系的 `resonance_events`），只能用在對話（選項、branches）、交換與結局的條件，不能放在地圖的條件。
- 能力值、技能、探索標籤依 `lineage.learned` 合併：每一段譜系只算 from～to 範圍內的階位（交織後保留舊譜系；新譜系只從交織的階位開始，不會拿到它更低階的東西）。例外：起始譜系不是讀痕者時，交織另外拿到新譜系階 9 的探索標籤（只有探索標籤，見「起始譜系與調查鍵」的入門感官）。
- `promotionStatus` 多一個 `weaves`：下一階可以交織到的譜系 `[{ lineage, rank, name, canPromote }]`（目前譜系沒有下一階時 `next` 是 null，`weaves` 照樣列出）。選單的晉升進度會列出這些選項。
- 交織的上限：`learned` 最多 4 段，所以同一源流可以交織的階位（各譜系 `weave_at` 的聯集）最多 3 個（`npm run check` 把關）；已到上限時再交織會失敗（`weave`）。
- validate 另外檢查：
  - 同一個選項的 `can_promote { lineage, rank }` 和 `promote` 要指同一條譜系；
  - 只靠交織才到得了的譜系，晉升時沒寫 `weave: true` 會報錯；
  - 有譜系定義 `resonance_events` 時，每個 `resonance` 效果都要在某條譜系的清單裡。所以只要有一條譜系寫了清單，主角會走的譜系都要寫（沒寫清單、靠「全部計入」的譜系，它用到的事件名稱也必須出現在別條譜系的清單裡，否則會報錯）。

## 跨部銜接（2026-11-29）
- **章節結束後的「繼續」**：`end_screen.continue` 存在，而且 `manifest.chapters` 裡有下一章（已開放）時才顯示。有結局的章節（例如第一部終章）也一樣：結局畫面多一個「繼續」。下一章還沒開放時，結局畫面照舊只有「存檔」「回標題」。
- **`continue.alt`**（選填）：`[{ "if": 條件, "map", "spawn", "dialogue"? }]`，依序比對，第一個 `if` 成立的取代預設的目的地（例如依路線旗標去不同的據點）。`if` 求值時沒有遊戲資料，不能用 `can_promote`／`resonance_gte`。讀檔修復（夢中讀檔、醒來位置不合法時改成這一章的起點）也用同一套分流。
- **條件 `{ "ending": "<id>" }`**：存檔記錄的結局 id（`state.ending`）。id 必須是某一章 `endings` 裡的結局。
- **效果 `{ "mark_playtime_base": true }`**：把目前的 `playtime_s` 記成 `playtime_base`。通關回報（`/api/clear` 的 `play_seconds`）送 `playtime_s − playtime_base`，所以新的一部從開場起算，不會因為前一部玩很久而超過伺服器的遊戲時間上限。
- **其他起點**：章節資料夾裡的 `alt_starts.json`（陣列），跟著章節一起開放，build-data 併進 `manifest.alt_starts`。
  - 格式：`{ "id", "label", "chapter", "map", "spawn", "dialogue"?, "state": { "lineage"?: { id, rank }, "ending"?, "flags"?, "items"?, "ammo"?, "party"?: [隊友 id], "chapter_done", "promotions"? } }`（起點不是第一章時 `chapter_done` 必填，見下方）。
  - 標題畫面有其他起點時，「新遊戲」先問從哪裡開始（「從頭開始」、各起點的 `label`、「返回」）。
  - 取名之後依 `state` 建立存檔：譜系的 `learned` 從 9 開始，位置、章節、計時從零開始，殘響次數 0。
  - `state` 另可設 `collapse`（0～100）、`resonance`（`{ 事件: 次數 }`）、`allies`（`{ "<隊友 id>": { "rank": N } }`，隊友的階位，格式與讀檔規則同存檔的 `allies`）；最多 3 個起點。
  - validate 檢查：
    - 格式與引用：章節要已開放，地圖不能是夢境，spawn、對話、譜系、道具、隊友、結局都要存在；
    - 欄位規則：
      - `lineage.rank` 是 1～9 的整數；
      - 隊友不重複；
      - `chapter_done` 必須列出起點之前的全部已開放章節（不能省略或少列、不重複；限制：遊戲比對 `chapter_done` 偵測章末，少列的章節的 `chapter_end` 會再算一次章末，隊伍上限檢查不模擬）；
      - `promotions` 符合存檔格式，而且階位已經達到。
    - 直接用起點建一次存檔，跑讀檔驗證與存讀來回。
  - 免費可達性：每個起點各跑一次，結果**不併進主線**。主線（從頭玩）要自己拿得到所有東西；從起點開始的玩家，到得了的鎖也要解得開，起點之後的晉升材料也要拿得到。
  - 隊伍上限：起點的隊友也算進去。
  - 從起點開始的玩家沒有前一部的旗標、道具、崩解、共鳴，`state` 要寫齊後面劇情會讀到的部分，例如 `dream_unlocked`。起點的 `state.flags` 裡已經打開的鎖（`lock.flag` 為 true），起點的檢查會跳過。
  - 每一條開場（`continue` 與每個 `alt` 的對話、每個起點的對話）都要放 `mark_playtime_base`，否則那條路線的通關時間會含前一部（validate 不強制，寫劇本時注意）。
- **路線建議**：`state.ending` 之後會被新的一部的結局覆寫，所以開場依結局分流時，請在開場對話裡把路線記成旗標，之後一律讀旗標。
- **免費可達性與隊伍上限都走得到「判定結局 → 結局對話 → 章節結束 → continue」**：
  - `resolve_ending` 會把每個 `if` 可能成立的結局對話當入口；
  - `ending` 條件在免費可達性裡一律當成可能成立；
  - 隊伍上限檢查裡，走過結局對話的世界會記住自己的結局，`continue.alt` 依條件互斥。

## 跨部交接（M9）
每一部開場用效果 `begin_part` 清掉前一部用不到的旗標與劇情道具，只把後面會讀到的帶過去（存檔才不會一路變大，也避免舊旗標誤觸發）。以下例子都是假 id。
- **效果 `{ "begin_part": { "id": "part_x", "keep_flags": ["pa_end_good", "px_new_game"], "keep_items": ["keepsake"] } }`**：
  1. 已經有自動記號旗標 `part_begun:part_x` 時什麼都不做（每一部只執行一次，重播開場也不會再清）。
  2. 清掉 `keep_flags` 以外的**全部旗標**，包括 `enter:`、`trigger:`、`trade:` 這類自動旗標；起點寫進去的這一部旗標（例如 `px_new_game`）也要列進 `keep_flags`。`keep_flags` 裡沒設過的旗標不會憑空出現。
  3. 道具：`keep_items` 以外，沒有 `battle_effects` 也沒有 `field_effects` 的道具（鑰匙、劇情道具）清掉；有效果的消耗品照留。子彈是 `ammo` 欄位，不受影響。
  4. 設 `part_begun:part_x`。
  - 三個欄位都必填，清單不可以重複。執行時要有遊戲資料（道具定義）。
  - 已知行為：剛進入的地圖的 `enter:` 旗標也會被清掉，回到那張地圖會被當成第一次，所以開場地圖不要設 `on_enter`；`trade:` 旗標被清掉，所以新一部的 once 交換不可以沿用前一部的 id。
- **效果 `{ "ensure_rank": 5 }`**（防禦性補階）：目前的譜系階位比 5 弱時，把 `learned` 最後一段的階位改成 5（前面的段保留，交織紀錄不會不見）；只升不降（已經是 5 或更強就什麼都不做）；清空 `resonance`（同晉升）；不補 `promotions` 紀錄、不播晉升演出。不可以用 `set_lineage` 補階（會把 `learned` 重設成一段）。沒有遊戲資料（譜系定義）時丟錯。交接到補階之間不要給共鳴（補階時會清掉，之後也補不回來），也不要依階位分歧（補階之前階 6、7 的玩家會走到不同的內容）。
  - 例外：開場對話沒有 `begin_part`（所以不能用 `ensure_rank`），而且這時一定還沒交織（`learned` 只有一段）時，可以依目前譜系分歧、各接 `set_lineage { id: <同一條譜系>, rank: N }` 補階（例如 `{ "all": [ { "lineage": "<id>" }, { "not": { "rank_lte": N } } ] }`）。只有一段時重設 `learned` 不會改變起始譜系；交織之後的開場不可以這樣寫（會洗掉交織紀錄）。補階之前不要依階位分歧（補階之前不同階位的玩家會走到不同的內容）。
  - 只能放在開場對話 `begin_part` 之後（同一個節點或之後的節點；**建議放在獨立的節點，而且前面要有會顯示的節點**：資料不符時執行會丟錯、整個節點的效果都不算，和 `begin_part`、`mark_playtime_base` 同節點會連交接一起作廢；從開頭到補階都是純分歧節點時，錯誤會在開始對話時就丟出，前面節點的效果也不會存下來），而且之後的每條路徑都要經過某一個補階（可以分路線各放一個，但同一段對話裡的值要相同）；可能是目前譜系的每一條（`set_lineage` 取得的、交織進來的、起點帶的）都要有這一階（否則會建出讀不回來的存檔；執行時資料不符丟錯）。
  - validate 把它保證的階位當成交接之後晉升材料的起算點（之後各階的材料才需要在交接之後拿得到）。
- **validate 檢查**：
  - 位置：只能放在對話節點的 `effects`（不可以放在選項、遭遇的 `on_win`、道具），而且只能放在每一部的開場對話（章末 `continue`／`continue.alt` 或起點指定的對話）；要在開場對話的每條路徑上，之後的節點不可以繞回前面。
  - 同一個 `id` 在同一段對話只能出現一次；依條件分流的好幾段開場可以各放一次，但保留清單要一致。
  - `keep_items` 的道具要存在；`keep_flags` 在交接之前完全沒被設過時報錯（打錯字；起點預設的旗標除外）。起點的開場對話含 `begin_part` 時，起點預設的旗標都要在 `keep_flags` 裡。
  - 免費可達性分段：走到還沒執行過的 `begin_part` 就停下（開場對話只走到 `begin_part` 為止，接續的目的地圖不算第一段），下一段從邊界的地圖與 `begin_part` 之後的節點接著走。邊界之後一律算已有譜系，初始世界的旗標只留 `keep_flags`、道具只留 `keep_items` 與有效果的。鎖的 fallback、晉升材料都要在到得了的那一段拿得到；交接之後的初始世界裡每條譜系目前階位以下各階的材料，要在交接之後或 `keep_items` 裡拿得到。
  - 交接之後讀到前一部的旗標或道具（交接那一章起的劇情、只在交接之後到得了的地圖；`flag`、`not_flag`、`item` 條件），但交接時已經清掉 → 報錯。開場對話在 `begin_part` 之前的讀取不算。
  - 交接之前已有定義、之後又會用到的夢客，要在交接那一章重新定義（執行時往前找最近一份定義，會跨過邊界；交換可以是空陣列）。交接之後的 once 交換 id 不可以和交接之前的重複。
  - 位置（補充）：含 `begin_part` 的開場對話只能從開場進入（不可以被物件、觸發點、goto 等引用）；同一個章末的開場分流（`continue` 與每個 `alt`）要用同一個 `id`，不同的部要用不同的 `id`；`begin_part` 之前不可以放對話結束後才處理的效果（`goto`、`battle`、`enter_dream`、`wake`、`open_chat`、`open_trade`、`resolve_ending`：實際上在交接之後才執行）；開場地圖不可以有 `on_enter`（在開場對話之前播放，也就是在交接之前）。
  - 交接之後的範圍：這一段走得到的對話與地圖（包括前後兩部都到得了的地圖）、交接那一章起的劇情。前後兩部都到得了的地圖不可以有 `on_enter` 或 `once` 觸發點（交接會清掉 `enter:`、`trigger:` 旗標，會再播一次）。第三部以後，「前一部」指的是交接時的世界（例如第三部的交接看第二部清掉的旗標）。`keep_flags` 只和交接時的世界比對。
  - 靜態檢查裡補階只套用到交接時已經有的譜系（交接之後才取得的不算）；已知限制：靜態檢查不分先後，同一段裡補階之後若再用 `set_lineage` 把同一條譜系設成較弱的階，晉升材料的檢查可能被補階放寬（不要這樣寫）。
  - 晉升材料用最保守的情況檢查：玩家在交接時還停在取得譜系時的階位（之前的晉升可能沒喝；開場有 `ensure_rank` 時從它保證的階位起算，同一部的開場分流要用同一個補階），之後各階的材料都要在交接之後或 `keep_items` 裡拿得到；交接之後才交織的譜系也算。
  - 夢客照執行時的規則：交接之後用到夢客時，往前找到的最近一份定義在交接之前 → 報錯（在第一次用到的章節之前重新定義即可）。交接之後的段落只採計交接那一章起的交換表。
  - 執行時：前幾部的 `part_begun:*` 一律保留。
  - 「交接之前」的旗標與道具用寬鬆的範圍：交接那一章之前所有對話（含花殘響的選項、殘響對話、戰鬥階段的對話）、遭遇的 `on_win`、道具效果、鎖的旗標、交換拿得到的、起點預設的，都算可能設過（`keep_flags` 可以列、交接之後讀到沒列的會報錯）。每個交接的檢查範圍只到下一個交接之前；晉升材料在之後各段拿得到即可。
  - 開場分流的每一條都要有開場對話（沒寫 `dialogue` 的分流會繞過交接）；同一段開場只能被一章的章末引用。起點的開場就是交接時，起點預設的劇情道具（沒有效果的）要在 `keep_items` 裡。
  - 「交接之前」依交接的順序串起來：第二次以後的交接，只算上一次交接到這一次之間設的，加上上一次交接保留下來的；更早清掉的旗標列進 `keep_flags` 會報錯，交接之後讀到也會報錯。開場在 `begin_part` 之前設的（含花殘響的選項）也算交接之前。交接之後設得到的，包括那一部的所有效果（含花殘響的、遭遇、拿得到的道具效果）。
  - 交接那一章＝開場進入的章節（章末 `continue` 的下一章、起點的章節），開場對話放在哪個檔案不影響。進入交接的章末 `continue.alt` 的條件也算交接之後讀取（交接之後讀檔修復、醒來位置不合法時會用目前的旗標重新判斷）。
  - 交接之後 `part_begun:*` 一定成立：前一部的物件、觸發點可以用 `{ "not_flag": "part_begun:<id>" }` 在交接之後藏起來（鎖、once 觸發點都不再檢查）。`keep_flags` 可以保留 `enter:<地圖>`、`trigger:<地圖>:<觸發點>`（共用地圖的 on_enter、once 觸發點就不算重播）；交接之後讀前一部地圖的 `enter:`、`trigger:`、前一部 once 交換的 `trade:` 旗標（沒保留）會報錯。跳過一部再回來的地圖也算前後都到得了。
  - 開場對話在 `begin_part` 之前轉存的摘要旗標、道具，沒列進保留清單時交接之後讀到會報錯（開場對話依 `begin_part` 切成前後兩半，前半算交接之前）。
  - 起點從交接那一章開始時，開場對話要含那個 `begin_part`；從那一部更後面的章節開始時，`state.flags` 要有 `part_begun:<id>`。
  - 交接之後不可能出現的物件、觸發點（例如 `not_flag` 或 `not: { flag }` 讀 `part_begun:<id>`），不檢查條件裡讀的旗標。共用地圖上交接之前打得開的鎖，交接之後會重新上鎖（解鎖對話與獎勵再來一次）→ 報錯：把鎖的旗標列進 `keep_flags`，或在交接之後藏起來。共用地圖的 once 觸發點用交接時的完整世界（含譜系、隊伍）判斷會不會重播。交接之後還會再設的 `trigger:`、`enter:` 旗標，讀它不算舊旗標。
  - 「交接之後一定不會出現」只認因為 `part_begun:*` 一定成立而必定不成立的條件（`not_flag`、`not: { flag }`，以及由它們組成的 `all`／`any`）；其他條件（例如直接讀前一部的旗標）一律當作可能出現，照樣檢查。起點帶的 `part_begun:*` 也一定成立。
  - 下一部的開場在 `begin_part` 之前讀到的旗標，由前一個交接檢查。交接之後實際出現的晉升、交織，材料要在交接之後拿得到。交換拿到的道具與它的效果，在交接前後都算。
  - 跳過一部再回來的地圖：`keep_flags` 裡的 `enter:`、`trigger:` 與鎖的旗標，只有在交接時還可能存在（上一部到過那張地圖，或中間每一次交接都保留）才算數。
  - 起點從交接之後開始時，`state.flags` 要帶之前每一次交接的 `part_begun:<id>`；從交接那一章開始、已經帶了 `part_begun` 的起點，不必經過開場對話。
  - 只在開場交接前一刻才有的旗標、道具（開場前半設的、從這段開場開始的起點帶的），交接之前不可能在地圖上出現：共用地圖上用它們當條件的 once 觸發點、鎖不算重播或重新上鎖。帶 `part_begun`、不經過開場的起點，預設存檔不可以帶交接時已清掉的旗標、道具。
  - 地圖上的夢客一律要在交接那一章重新定義（不知道玩家在哪一章到那張地圖）；對話裡用到的照章節找最近一份定義。
  - 前一部地圖上的鎖可以設計成後一部回來才開得了（交接之後的某一段拿得到解法即可）。前後兩部都到得了的地圖，只在交接之後才成立的條件擋住的 `once` 觸發點不算重播。不是 once 的交換不設 `trade:` 旗標，後一部同名的交換不算重複。
  - 隊伍上限檢查也會在 `begin_part` 清掉保留清單以外的追蹤旗標（每一部只執行一次）。

## 譜系延伸檔（2026-11-29，M8）
- 後面的章節要替既有的譜系加階位時，寫在那一章的 `lineage_ext/<譜系 id>.json`：`{ "id": "<譜系 id>", "ranks": [ … ], "weave_at": [ … ], "resonance_events": [ … ], "show_resonance": true }`。
- build-data 讀完所有開放章節後才合併：`ranks` 接在後面（不可和已有的階位重複），`weave_at`、`resonance_events` 取聯集，`show_resonance` 覆寫；其他欄位一律中止（`_` 開頭的私有欄位照樣剝除）。
- 基礎譜系必須在某個開放章節的 `lineages/` 裡；章節沒開放，延伸的階位就不會出現在公開 repo。階位連續、交織等規則照舊由 validate 檢查。

## 隊伍（2026-11-29，M8）
- 效果 `{ "set_party": ["ally_a", "ally_b"] }`：一次換整隊（只列隊友，不含主角、不重複，加上主角最多 3 人；`[]` 是主角一人）。主角保留目前的生命與靈力；原本就在隊上的隊友保留，新加入的回滿（同 `join_party`）；不在名單的隊友離隊。validate 檢查角色存在；隊伍上限檢查認得它（換好整隊之後再入隊會被追蹤）。
- 效果 `{ "promote_ally": { "id": "ally_a", "rank": 7 } }`：隊友晉升，寫進存檔的 `allies`（不論在不在隊上）。階位只升不降：已經比 rank 強就不變（重播同一段對話不會倒退）。角色必須有譜系（`characters.json` 的 `lineage`），而且譜系有開放這一階（validate 檢查；執行時資料錯誤丟錯）。
- 隊友的能力值與技能：依 `allies` 的階位（比 `characters.json` 的預設強時才用）計算該譜系 rank ≥ 目前階位的所有階位。
- 晉升時目前的生命、靈力不會跟著補（和主角晉升一樣）；需要時在同一段對話加 `heal_party`。`promote_ally` 的階位必須比預設強（validate 檢查），執行時沒有變強就不寫入。
- 隊伍上限檢查（補充 2026-10-20 第 7 條）的假設 B 只算含 `join_party`／`leave_party` 的對話；只有 `set_party` 的對話（值班表）玩家可以不碰，所以「不換人」的情況也會被檢查。值班表和其他自由入口一樣被視為可以任意順序重播。
- **建議寫法**（避免隊伍上限誤報、也避免執行時超員）：
  - 劇情強制入隊放在章節開場（`continue` 的對話）或接續裡，保證比同一章的值班表先發生；而且因為上一章的值班表可能已經選滿，開場要**用 `set_party` 一次排好隊伍**（含強制入隊的人），或先 `leave_party`／`set_party` 騰出空位再 `join_party`。
  - 或者在值班表與強制入隊的**對話裡**用 `branches` 讀同一個旗標守門（由效果設定、會被追蹤）。模型不看地圖物件的 `if` 與觸發點的 `once`，只靠它們防重播會被當成可以重播。
  - 值班表給一個沒有效果的「不換」選項。

## 戰鬥的新狀態與積木（2026-11-29，M8）
- 新的 `status`：
  - `deceived`（誤認）：下一次「對敵」單體技能改打自己人（隨機、不含自己）；沒有其他自己人時照原本的目標。
  - `misdirect`（轉向）：下一次「對敵」單體技能改打對方陣營的另一個目標（隨機）；只有一個目標時照原本的目標。
  - `decoy`（分身）：敵人 AI 選目標時和 `taunt` 一樣優先；閃避 +30（`DECOY_EVA`）。閃避只影響敵人打我方，所以分身只對我方有意義。
  - `nightmare`（噩夢）：睡眠中被跳過的回合，扣最大生命的 8%（`NIGHTMARE_PCT`，至少 1，每跳最多 12：`NIGHTMARE_CAP`）；
    這個傷害不會讓人醒來，可能打倒目標。敵人比照一般傷害：跨過門檻就進入階段，打倒時只觸發 `on_kill` 階段，之後才倒下。
  - `stance`（定式）：期間連續第 3 次（`STANCE_STREAK`）起用同一招，傷害 × 1.3（`STANCE_MULT`）；換招或用道具重新計算。
- 誤認與轉向不參加回合遞減，持續到中狀態的人「下一次行動」結束才解除（`turns` 寫 1 即可，畫面不顯示回合數）。
  - 我方：行動時改目標，在混亂之後判斷（混亂先選目標，誤認、轉向再改）。
  - 敵人：中狀態的當下就改寫已決定的意圖（送出帶 `intent: true` 的 deceived／misdirect 事件），行動時照意圖打；
    解除發生在決定下一次意圖之前，所以下一次意圖不受影響。
  - 改寫後的目標先倒下時，在同一側找下一位存活者，但不會找到自己；那一側只剩自己時退回打對方陣營。
  - 意圖不是「對敵」單體技能（治療、全體技能等）時不改目標，狀態照樣留到行動後才解除（等於白白中了）。
  - 改寫意圖時不重新判斷 AI 規則的 `if`（例如「目標睡著才用」的技能，轉向後的新目標可能沒睡）；技能裡的 `collapse` 照樣生效。
  - 用 `cure` 解除敵人的誤認、轉向時，意圖的目標改回一般選法（不擲骰）。
- 噩夢只對睡著的目標有效：目標沒睡著時送出 `status_no_effect`、不擲骰；睡著時必定生效（不看 `chance`）。
  所以「先催眠再噩夢」寫成同一招的兩個積木（先 `sleep` 再 `nightmare`），只會擲一次骰；`nightmare` 的 `turns` 至少要和 `sleep` 一樣長。
- 新積木 `{ "type": "cure", "status": "silence" }`：移除目標的指定狀態（例如解除禁聲的道具）。
- 回合數在「輪到這個人、行動之前」遞減，所以作用在自己身上、要留到下一次行動的增益要寫 `turns: 2`：
  - 下一擊加攻：`{ "type": "buff", "stat": "atk", "pct": 30, "turns": 2, "on": "self" }`。
  - 全隊閃避：`{ "type": "buff", "stat": "eva", "amount": 70, "turns": 2 }`，目標 `ally_all`。閃避沒有上限，加到 100 以上就是必定閃避，而且全部閃避時整招的 collapse 也不生效，所以通常不要加滿。
    每個人的增益各自在自己的回合遞減：施放者大約保護兩輪，排在施放者後面、敵人前面行動的隊友保護約一輪。`turns: 1` 會讓這些隊友在敵人出手前就失效。
- 嘲諷、分身只影響「之後才決定」的意圖：敵人已經決定好的下一步不會改，所以施放後的第一輪不受保護。
- 睡眠、定身跳過的回合照樣遞減，所以給睡著的隊友加增益，可能在他真正行動前就沒了。
- 定式不要寫成單獨的「擺架式」技能（那一招本身就會打斷連續）：寫成攻擊技能附帶 `{ "type": "status", "status": "stance", "turns": 4, "on": "self" }`，連續用同一招就會累積。已經有定式時重上只更新回合數，不再送事件。
- 戰鬥紀錄文字見 `web/src/battle-view.js`。狀態名稱與技能名稱的字都要在像素字型的收錄清單裡，`tests/ui/typography.test.js` 把關；沒收錄的字要重新抽字（`tools/pixel-font-subset.py`）。

## 戰鬥機制（M9）
- **延遲結算的傷害** `{ "type": "delayed_damage", "power": 120, "turns": 3 }`：
  - 施放時照一般命中規則擲閃避；**數值在施放時算好**（同 `damage` 的公式：攻擊方 atk × power、扣目標 def × 0.5、亂數、爆擊），不看目標當下的防禦中與睡眠，不吃定式加成。
  - 記在目標身上（每個目標最多 3 筆，滿了送 `delayed_full`、不記）。目標每次輪到時（睡眠、定身被跳過的回合也算）各筆回合數 −1，歸 0 的依序扣血：不看防禦、防禦中、閃避，預兆不減半，**不會叫醒睡眠**。
  - 施放者倒下照樣結算；戰鬥結束時還沒結算的不算；目標倒下時清掉。打倒敵人比照噩夢（先觸發 `on_kill` 階段再倒下），沒倒時照常進入階段。分身、嘲諷不影響（目標在施放時就定了）。
  - 戰鬥紀錄：`delayed_set`（記下；爆擊時帶 `crit: true`）、`delayed_full`、`delayed_hit`（到期）。狀態列顯示「待結算N」（N 是合計）。
- **增減益與狀態的疊加**：同一能力值的同類增減益整筆擇一：留對目標實際增減量較大的那一筆，連同它自己的回合（pct 換算成目標基礎值 × pct%，所以 pct 和 amount 也能比）；一樣大時回合取較長（減益的減少量最多算到基礎值，因為能力值最低是 0）。疊加不會比任何一招單獨施放更強。事件帶疊加後的實際結果；保留舊的那一筆時（一樣大也算）事件帶 `kept: true`，畫面顯示「已經有同等以上的效果」、不播增減益音效。已知：減益的上限用基礎值，目標同時有固定值增益或分身時比較不準（目前的減益都用 pct）。同一種狀態重上時回合取較長（不會被較短的縮短）。
- **目標類型 `ally_other`**：我方單體、不含自己；只剩自己時不能用（敵人決定意圖時視同條件不成立，改用別招；意圖決定之後同伴才全倒，照意圖出手但沒有目標，只有 `on: "self"` 的效果與一次性的積木（`collapse`、`summon`）會生效——預兆顯示的必定成真）。敵人用的時候選生命比例最低的同伴；敵人的 `ai` 沒有 `if` 的規則裡至少要有一條不是 `ally_other`。
- **敵人的 `defeat_text`**：倒下訊息，格式同 `summon_text`（含 `{name}` 就代入，不含就接在名字後面）；沒有時「{name}倒下了」。
- **定身**：狀態 `bind` 畫面上叫「定身」，跳過行動時顯示「X動彈不得」。
- **建置**：除了最後一個開放章節，其他開放章節的 `end_screen.continue`（含 `alt`）接的地圖、對話都要在開放章節裡，否則 build-data 中止（`release.json` 的順序寫錯時，不讓未開放章節的 id 進到公開資料）。

## 戰鬥機制（續）
- **敵人的狀態回合上限** `status_turns_max`（enemies.json，選填）：鍵是狀態名稱，值是 0～9 的整數。
  - 只限制敵對陣營施加的狀態；敵人自己、同伴（包含中了混亂、誤認時打到同伴）施加的照技能寫的回合。召喚出來的敵人照它自己的資料。
  - 機率照擲，成功後回合數取 min(技能的 turns, 上限)；身上已經有更長的同一種狀態時照舊取較長。
  - 0＝不會中：不擲骰，送 `status_immune`。`deceived`、`misdirect` 持續到下一次行動結束、不照回合計算，只能寫 0。
  - 例：`{ "id": "boss_x", "name": "假首領", …, "status_turns_max": { "confuse": 2, "nightmare": 0 } }`：混亂最多 2 回合、不會中噩夢。
- **敵人被禁聲**：禁聲中的敵人決定下一步時，耗靈力的技能視同付不起。敵人在中禁聲的當下，如果已經決定的下一步要耗靈力，就照 AI 規則重新決定一次：用的是當下的生命與已經加入的階段規則（剛越過門檻才加的 `add_ai` 會立刻參加），被預兆揭露過的仍是揭露狀態，送 `intent_changed`，揭露時畫面顯示「X改變了下一步：…」；誤認、轉向中的敵人改寫後照樣改目標。下一步不耗靈力的敵人不受影響（靈力 0 的敵人本來就只會選不耗靈力的技能）。
  - 回合數：中禁聲時已經決定的下一步一定換掉（中間被睡眠、定身跳過幾回合都一樣，至少擋一次行動）；之後每次決定下一步時，禁聲還在就照樣不選耗靈力的技能。一直醒著時「禁聲 N 回合」擋 N 次行動。下一步被睡眠取消（`cancel_intent`）的敵人到期醒來時，和睡眠在同一次遞減一起過期的禁聲照樣算（見下面的「睡眠取消下一步」）。
  - 和我方不對稱：我方的狀態在下指令之前遞減，所以我方中禁聲 N 回合實際只擋 N－1 次行動；敵人是 N 次。
  - 解除禁聲或禁聲到期時，已經改寫的下一步不改回。
  - 要讓禁聲對敵人有用：特殊技能寫 `cost.sp`、`stats.sp` 給足夠的值，`ai` 要有一條沒有 `if`、不耗靈力、不是 `ally_other` 的規則（否則禁聲中沒有別的可選，又會選回耗靈力的技能）。敵人的靈力畫面上不顯示。
- **睡眠取消下一步** `{ "type": "status", "status": "sleep", "chance": 100, "turns": 2, "cancel_intent": true }`：沒有這個欄位的睡眠只把敵人已決定的下一步延後（醒來照原本的意圖行動）；寫了 `true` 時，敵人睡著的當下取消已決定的下一步，醒來時照 AI 規則重新決定。
  - 取消：睡眠真的上身（擲骰成功、不是 `status_turns_max` 的 0）、目標是敵人、還有已決定的下一步時才取消；不擲亂數，這時的 `status` 事件帶 `intent_cancelled: true`，畫面頭上的「◆ 下一步」當下拿掉。已經在睡（沒有這個欄位的睡眠）時再中一次也會取消；已經取消過就不再做事（`status` 事件不帶 `intent_cancelled`）。回合上限照常砍回合數（上限 1 就只睡 1 回合，照樣取消）。目標是我方、或是正在行動的敵人自己時沒有作用。全體技能（`enemy_all`）逐一看每個目標。
  - 取消後到醒來之前沒有下一步：`intentOf` 回 null。被預兆揭露過的仍是揭露狀態；這段期間才被預兆看穿時，送帶 `sleeping: true` 的 `intent_revealed`（技能與目標都是 null），畫面顯示「X睡著了，看不出下一步」，同時記下揭露。
  - 醒來：受到傷害醒來、回合到期（被跳過的那一回合，在噩夢與延遲傷害之後）、`cure` 解除睡眠，三種都重新決定一次，送 `intent_changed`（揭露過的帶 `revealed: true`，畫面顯示「X改變了下一步：…」）。醒來前被打倒就不重新決定。重新決定時：
    - 用的是當下的生命與已經加入的階段規則（受傷同時越過門檻時，先 `phase` 再 `intent_changed`）。
    - 禁聲中不選耗靈力的技能、混亂中單體技能的目標隨機。回合到期醒來時，看的是這次遞減**之前**的禁聲、混亂：和睡眠一起在這次遞減過期的照樣算（例如睡眠 1＋禁聲 1 同時上，醒來仍只選不耗靈力的技能）；早一回合就過期的不算。
    - 誤認、轉向還在身上時照樣改目標（不重播誤認、轉向的訊息）。
    - 這時才決定意圖，所以我方身上的嘲諷、分身會生效（同「嘲諷、分身只影響之後才決定的意圖」）。
  - 同一招把傷害寫在睡眠後面（`[sleep＋cancel_intent, damage]`）時，目標會被這一下打醒、立刻重新決定，等於只是重擲一次下一步；要讓它睡著，傷害寫在睡眠前面或別的招式。
  - 亂數：取消不擲；醒來重新決定時和一般決定下一步一樣擲（加權抽選 1 次，混亂、誤認、轉向改得了目標時各多 1 次）。沒有這個欄位的睡眠一次都不多擲。
  - 寫法：只能寫 `true`（不需要時整個欄位拿掉）、只能用在 `sleep`、只能寫在以敵人為目標（`enemy`／`enemy_all`）的技能上、不能 `on: "self"`。`reveal_intent` 寫 `on: "self"` 也另外報錯。
- **一次全部結算延遲傷害** `{ "type": "settle_delayed" }`：目標身上所有待結算的延遲傷害，照記下的順序一次全部結算（不扣回合數；不看防禦與閃避、不叫醒睡眠、預兆不減半；敵人被打倒時先觸發 `on_kill` 階段再倒下，剩下的不再結算）。沒有待結算時送 `delayed_none`。後面接的積木照常作用，例如 `[{ "type": "settle_delayed" }, { "type": "debuff", "stat": "def", "pct": 20, "turns": 2 }]`：沒有待結算時只有減益。戰鬥紀錄：`delayed_settled`（每一筆）、`delayed_none`。敵人也可以用；被預兆揭露的敵人用它時傷害不減半（數值在記下時就算好）。
- **階段對話的 `in_party`**：戰鬥中播放的階段對話（`phases[].dialogue`），條件裡的 `in_party` 只算戰鬥中還站著的隊員（倒下的人不成立，主角也一樣）；戰後寫回的隊伍不受影響。依隊伍換講者的台詞寫成「兩人組合 → 單人 → 沒有人符合的出口（旁白或 `END`）」，最後的出口不要是沒有條件的隊友台詞。

## 持續傷害與主角能力值（2026-12-19）

- **持續傷害** `{ "type": "dot", "kind": "burn", "power": 40, "turns": 3 }`：灼燒（`burn`）與中毒（`poison`）共用這個積木，`kind` 區分；兩種的規則完全相同。
  - `power` 是 1～100 的數字、`turns` 是 1～5 的整數（`DOT_TURNS_MAX`）；`kind`、`power`、`turns` 都必填。
  - **完全確定，不取亂數**：施放時就算好每回合的量＝施放者 atk（含增益）× power ÷ 100，round，最少 1（`dotAmount`）。不看目標的防禦、防禦中、睡眠，沒有爆擊、不吃定式加成，預兆不減半（數值在施加時就定了，同延遲結算的傷害）。命中照一般規則（敵人對我方會被閃避）。
  - 記在目標的 `dot`：`{ burn: { amount, turns }, poison: { amount, turns } }`。沒中過持續傷害的單位沒有這個欄位，戰鬥狀態的形狀和以前相同。
  - **同一種不疊加**：再施加時整筆擇一（同增減益）：每回合的量較大的那一筆留下，一樣大時回合取較長。所以同一個人再用一次就是刷新回合數。比的是每回合的量、不是總量，所以施放者攻擊下降後再施加，即使新的一筆回合比較長，也可能保留舊的那一筆。身上那一筆比較強時不變，事件帶 `kept: true`，畫面顯示「X身上已經有同等以上的灼燒」、不播狀態音效。灼燒和中毒可以同時存在。
  - **扣血的時機**：目標每次輪到時（睡眠、定身被跳過的回合也算），在狀態回合數遞減、延遲結算的傷害之後，依固定順序先灼燒再中毒各扣一次，每扣一次回合數 −1，歸 0 就移除。`turns: 3` 就是之後輪到的 3 次各扣一次。
  - 扣血不看防禦與閃避、**不會叫醒睡眠**；可能打倒目標，倒下的處理和一般傷害相同（敵人跨過門檻照常進入階段；打倒時先觸發 `on_kill` 階段再倒下，還沒扣的不再扣）。目標倒下時清掉；戰鬥結束時還沒扣的不算。施放者倒下照樣扣。
  - 敵人的 `status_turns_max` 不影響持續傷害（Boss 不免疫）。敵我雙方都能用；敵人 AI 不會特別挑沒中毒的目標。
  - `cure` 可以解除：`{ "type": "cure", "status": "burn" }`、`{ "type": "cure", "status": "poison" }`。`status` 積木不能施加 `burn`、`poison`。
  - 戰鬥紀錄：`dot`（施加；`kept: true` 時是保留舊的）、`dot_hit`（每回合扣血，帶 `kind`、`amount`、`hp`）、`expire`（`kind: "dot"`、`key` 是種類）。訊息是「X被灼燒，接下來 3 回合每回合受到 6 點傷害」「X中毒了，接下來 2 回合每回合受到 2 點傷害」「X因中毒受到 2 點傷害」。狀態列顯示「灼燒3」「中毒1」（剩下的回合數）。
- **一招解除多種狀態**：同一個技能或道具有兩個以上的 `cure` 時，目標身上沒有的狀態不逐一送 `cure_none`，只送真的解除的 `cure`；一種都沒解除的目標，在最後一個 `cure` 之後送一筆帶 `statuses`（這招實際作用在這個人身上的種類，照寫的順序；`on: "self"` 的和作用在目標的分開算）的 `cure_none`，畫面顯示「X沒有這招能解除的狀態」。目標在同一招中途倒下時不送。只有一個 `cure` 的招式照舊：沒有時送帶 `status` 的 `cure_none`，畫面顯示「X沒有○○」。
- **主角專用的能力值** `hero_stats`（`lineages/<id>.json` 的階位，選填，格式同 `stats`）：主角讀到這一階時用 `hero_stats` 取代這一階的 `stats`；沒有時照舊用 `stats`。隊友一律讀 `stats`。
  - 給隊友也會走的譜系用：`stats` 是隊友的成長，主角另有自己的曲線，兩邊互不影響。沒有隊友的譜系不需要寫，`stats` 就是主角的。
  - 交織過的主角照 `learned` 的每一段，各階讀各自的欄位（`deriveStats`）；技能與探索標籤不受影響。
  - validate：`hero_stats` 的格式照 `stats` 檢查；「每個階位的能力值都合法」對主角改看 `hero_stats`（沒有時看 `stats`），對隊友看 `stats`。

## 通關後交談（revisit）

有 `endings` 的章節可以在 story 加選填欄位 `revisit`：看完結局之後，從結局畫面回到之前某一章的設定，再和幾位夢客交談。

```json
"revisit": { "chapter": "ch_a", "guests": ["g_one", "g_two"], "omit_flags": ["pick_x"], "label": "再聊一下" }
```

- **入口**：結局畫面（`ChapterEndScene`）在「存檔」前多一個 `label` 的按鈕（有「繼續」時排在它後面）。按鈕變多時不蓋到致謝：第一顆的上緣在致謝底部之下、最後一顆不超出畫面，放不下時縮小間距與按鈕高度（最低 44）；沒有這個按鈕時排版不變。條件是這一章有 `revisit`、`state.ending` 是這一章 `endings` 的結局、`chapter_done` 含這一章（`web/src/core/revisit.js` 的 `revisitFor`）。讀取已通關的存檔時本來就回到結局畫面，所以從標題「繼續」也進得來。
- **夢客清單**：按下後列出 `guests` 的名字，最後一項「返回」（Escape 也是返回）。名字、預寫台詞、開場白照 `guestFor` 在 `chapter` 那一章找（該章沒有定義時往前一章找，同地圖上的夢客）。
- **雲端存檔沒有設定或沒有啟用**：在結局畫面用自己的訊息框顯示夢客的 `not_open` 台詞與啟用雲端存檔的說明（和地圖上「自由交談」的那一段相同），關閉後回到清單。不經過對話框。
- **交談**：結局畫面暫停、開交談畫面，離開後恢復結局畫面、回到清單（焦點在剛才那位）。送給伺服器的章節固定是 `chapter`；旗標是先從目前的旗標拿掉 `omit_flags`，再照一般交談的規則排序與截斷（`revisitFlags`；先過濾再截斷，拿掉的旗標不佔名額）。不送結局 id。額度、人機驗證、通行證、每分鐘上限、預算用完的處理和一般交談相同。
- **不寫存檔、不改狀態**：不重新開始結局畫面（不會再回報一次通關）、不改 `state`（不移動、不設旗標、不播 `on_enter`）、不自動存檔、不改遊戲時間。
- **聊天紀錄分開**：交談畫面的紀錄與送出中的請求以「情境＋夢客」為鍵；通關後交談的鍵是 `revisit:<chapter>:<旗標快照的短雜湊>:<夢客 id>`（短雜湊是送出旗標的 8 位十六進位字串雜湊），和遊戲中同一位夢客的紀錄分開，也和另一份通關存檔（送出的旗標不同）的紀錄分開。交談畫面收到不合法的情境時不退回一般模式，鎖住不能送出。
- **檢查**（`npm run check`）：只能放在有 `endings` 的章節；`chapter` 在 `manifest.chapters` 裡，而且在這一章之前；`guests` 非空、最多 6 位、不重複，每一位在 `chapter` 照上面的規則找得到；`omit_flags`（可省略）的每個名稱在資料裡被設過（效果的 `set_flag`、鎖的 `flag`、其他起點預設存檔的旗標），打錯字會報錯；`label` 是非空字串；不認得的欄位報錯。
- `label` 顯示在按鈕與清單上方，用到的字要在像素字型的收錄字裡（`tests/ui/typography.test.js`）；新增的字要重新抽字。

## 起始譜系與調查鍵（2026-12-18）

主角可以從不同的譜系起步。以下都只看 `state.lineage`（存檔 v5 的 `{ id, rank, learned }`），存檔格式與版本不變。

- **條件 `lineage_start`、`lineage_learned`**：
  - `{ "lineage_start": "<id>" }`：起始譜系，讀 `learned[0].id`。
  - `{ "lineage_learned": "<id>" }`：`learned` 的任何一段是這條譜系（含目前譜系、起點、中間交織過的）。判斷「看不看得見某種東西」這類跟著學過的能力走的內容用它；只看起點或目前譜系不夠（例如 A → B → C 的 B）。
  - 還沒有譜系（`lineage` 是 null）、或 `learned` 是 null 時都不成立。沒有 `learned` 的舊狀態（記憶體中的舊程式狀態）當成只走過目前譜系（同 `learnedOf`）。
  - 值是非空字串，而且要是存在的譜系 id（validate）。免費可達性裡，已取得的譜系都當作可能成立（合併的世界分不出起點與先後）。
  - `set_lineage` 會把 `learned` 重設成一段，起始譜系也跟著換成它；交織（`promote` 的 `weave`）不改起點。
- **效果 `{ "clear_echo": true }`**：殘響次數歸 0。HUD 的殘響點跟著熄滅，暫時的 `trace` 也沒有了。可以放在對話、選項、道具、遭遇（沒有接續）。
- **調查鍵**（E 鍵、觸控的第二顆按鍵；`echoAvailable` 回傳的 `tag`）：
  - 還沒有譜系：序章的殘響（`trace`，有次數，見上方「探索標籤從哪裡來」）。
  - 學過讀痕者（`learned` 有 `trace`，或譜系提供 `trace`）：`trace`，名稱「回溯」，HUD 顯示「回溯 ∞」。從讀痕者起步的存檔（包括之後交織成別的譜系的）一律是這個，畫面不變。
  - 沒學過讀痕者：目前譜系階 9 的第一個探索標籤；名稱用該標籤的 `field_labels`（沒有就顯示標籤 id），HUD 顯示「<名稱> ∞」。免費、不限次數，不扣殘響、不加崩解。
  - 按下時：鎖的 `solvable_by` 含這個標籤 → 用它解開（走 `on_tag`）；鎖不吃它、但主角其他免費標籤解得開 → 用那個標籤解開（同 M5 整合補充 3）；物件有 `echo` 對話 → 播放；都沒有 → 沒找到東西的提示。
  - **沒找到東西的提示 `field_empty`**：面前沒有物件、物件沒有 `echo` 對話、調查鍵解不開的鎖，三種情況顯示同一句。
    - 調查鍵是 `trace`（學過讀痕者、序章的殘響）：一律「沒有殘留痕跡」，不看資料。序章的殘響次數用完時是「殘響次數已用盡」。
    - 其他：目前譜系階 9 的 `"field_empty": { "dreamwalk": "你凝神探了一下，一無所獲" }`（寫在 `field_labels` 旁邊；鍵必須是該階位 `field` 裡的標籤，值是非空字串），
      用調查鍵的標籤查，所以交織之後和按鍵名稱一起換。資料沒寫時退回「沒有殘留痕跡」。
    - 句子也會出現在人物、上鎖的門前面：只寫主角自己的動作，不說那裡「沒有」什麼。
    - 屬於玩家看得到的字串，匯出 `lineages/<id>.json#ranks.<階>.field_empty.<標籤>`。
  - 解鎖的演出（「【標籤名】發動」與動畫）：按調查鍵、用調查鍵本身的標籤解開時不播。按【調查】時，沒學過讀痕者用調查鍵本身的標籤解開也不播；讀痕者的 `trace` 照舊播。
  - 所以每條主角會喝到的譜系，階 9 都要有探索標籤、`field_labels` 與 `field_empty`；物件的 `echo` 對話是所有譜系共用的入口，內容要依譜系分歧時寫在對話裡。
  - validate 檢查 `set_lineage`、交織（`promote` 的 `weave`）、起點存檔指得到的譜系（主角喝得到的）；只是隊友的譜系不檢查：
    - 階 9 要有探索標籤（一律檢查：沒有標籤就沒有調查鍵）。
    - 讀痕者階 9 的第一個探索標籤要是 `trace`；名稱與提示不要求（沒寫時畫面用預設的「回溯」與「沒有殘留痕跡」）。
    - 其他譜系的第一個標籤要有 `field_labels` 與 `field_empty`。資料裡完全沒有 `field_labels` 時（引擎測試的小資料）不查這兩項，畫面一律顯示標籤 id。
  - validate：調查鍵能用時（有 `trace`，或已取得的譜系階 9 的標籤已經拿到），物件的 `echo` 對話算免費入口。
- **入門感官**：起始譜系不是讀痕者的主角，交織時另外拿到新譜系**階 9** 的探索標籤（`learned` 第二段起，每一段一份；`lineageFieldTags`）。
  - 只給探索標籤；能力值與技能照舊只算各段 from～to 的階位（`reachedRanksOf` 不變）。
  - 不適用的情況（探索標籤和以前一樣）：起始譜系是讀痕者（含第二部以後的捷徑起點：起點存檔的 `learned` 從起點的譜系開始，目前都是讀痕者）；`learned` 只有一段；沒有 `learned` 的舊狀態（記憶體中的舊程式狀態）。
  - 例：從入夢者起步、在階 6 交織成讀痕者，除了讀痕者階 6 的標籤，也拿到階 9 的 `trace`，調查鍵變回「回溯」、`solvable_by` 含 `trace` 的鎖打得開。
  - validate 的免費可達性：交織時給新譜系階 9 的標籤，只在世界裡有同源流、讀痕者以外的起點時（`set_lineage` 或起點存檔取得的譜系）。全部從讀痕者起步的資料，交織一律不給，和執行時一致。
  - 已知限制：同一源流同時有讀痕者與其他起點時，合併的世界分不出這次交織是哪個起點，一律給（偏寬：不會誤報，但抓不到「從讀痕者起步時少了後備解法」）。這種情況 validate 擋不到，鎖的後備解法要另外確認讀痕者起點拿得到。
- **夢客的衍生旗標**：聊天送出的旗標（`flagsForDream`；通關後交談的 `revisitFlags` 也是）最前面加上 `lin_start_<起始譜系>`、`lin_now_<目前譜系>`。
  - 只在送出時由 `state.lineage` 算出，不寫進存檔；還沒有譜系時不加，`learned` 是 null 時只有 `lin_now_*`。
  - 排在最前面，不會被個數與位元組上限截掉；同時只會有一個 `lin_now_*`：存檔旗標裡 `lin_start_`、`lin_now_` 開頭的一律不送，以衍生的為準。`omit_flags` 拿不掉衍生旗標。
  - `lin_start_`、`lin_now_` 開頭是保留的名稱：劇本的 `set_flag`、`clear_flag`、條件的 `flag`／`not_flag`、鎖的 `flag`、`keep_flags`、`omit_flags`、起點存檔的旗標用到時，validate 報錯。
  - 夢客人設的條件卡可以用 `{ "flag": "lin_now_<id>" }` 這類寫法讀它們；伺服器照一般旗標處理。
