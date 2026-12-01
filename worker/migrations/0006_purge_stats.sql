-- M8：清理玩家時，章節統計（chapter_stats）改由清理程式按章節彙總一次扣除，不再每刪一筆通關紀錄就經 trigger 更新一次。
-- 每章的清理成本從每人 2 列降成 1 列，新增章節時每日寫入上限幾乎不變（tests/worker/cron-cost.test.js 把關）。
-- 通關紀錄只有 Cron 清理會刪（worker/src/index.js 的 purgeRun），刪除前同一個 batch 先扣統計。
DROP TRIGGER IF EXISTS clears_stats_delete;
