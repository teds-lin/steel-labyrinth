import { defineConfig } from 'vitest/config';
// 逾時拉長：整份資料的 validate、build-data 子行程在 CI（核心少、同時跑很多檔）可能超過預設的 5 秒／10 秒。
// 個別測試自己設的更長逾時（平衡模擬等）照舊優先。
export default defineConfig({ test: { include: ['tests/**/*.test.js'], exclude: ['tests/e2e/**'], testTimeout: 30_000, hookTimeout: 60_000 } });
