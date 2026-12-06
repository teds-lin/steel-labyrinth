-- 《鋼鐵迷都》每日清理執行紀錄加上實際寫入列數（2026-12-06）。0001～0006 已套用，不可修改。
-- Cron 清理改成寫入列數預算制（vars 的 PURGE_ROW_BUDGET）之後，每次清理把玩家清理那個 batch 的實際寫入列數
-- （含章節統計，D1 meta 的 rows_written 總和）記在 purge_runs，用來長期對照預算與正式環境的計費（Workers Logs 只保留 3 天）。
-- 不含過期限流紀錄的清理（那部分是 expired_rate_limits，每列寫 1 列）：這次清理的總寫入＝rows_written＋expired_rate_limits。
-- 允許 NULL：套用之前的舊列、舊版 Worker 寫的列都是 NULL。只加欄位，不改寫既有資料（實測寫入 1 列）。
-- 部署順序：先套這個 migration，再部署新版 Worker（新版在沒有這個欄位時只會寫紀錄失敗，清理本身照常完成）。
ALTER TABLE purge_runs ADD COLUMN rows_written INTEGER;
