import { defineConfig, devices } from '@playwright/test';

const PORT = 8091; // 8080 被別的伺服器占用，E2E 專用 8091
// 設定 E2E_BASE_URL 可以改測線上版本（例如 GitHub Pages），此時不啟動本機伺服器。
const REMOTE = process.env.E2E_BASE_URL;
const BASE_URL = REMOTE || `http://localhost:${PORT}/`;

export default defineConfig({
  testDir: 'tests/e2e',
  testIgnore: 'cloud-live.spec.js', // 需要真的 Worker：用 npm run e2e:cloud（playwright.cloud.config.js）
  timeout: 180_000, // M7：畫布 2 倍（像素量 4 倍）後，無頭瀏覽器跑長流程（例如第三章夢境，手機約 1.6 分鐘）較慢；各步驟仍有自己的等待上限
  expect: { timeout: 8_000 },
  fullyParallel: false,
  workers: 2,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: REMOTE ? undefined : {
    command: 'node tools/serve.mjs',
    env: { PORT: String(PORT) },
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 30_000,
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], browserName: 'chromium', viewport: { width: 1280, height: 720 } },
    },
    {
      name: 'mobile',
      use: {
        browserName: 'chromium',
        viewport: { width: 375, height: 667 },
        hasTouch: true,
        isMobile: true,
        deviceScaleFactor: 2,
      },
    },
  ],
});
