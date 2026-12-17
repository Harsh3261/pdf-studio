import { defineConfig } from '@playwright/test';
const PORT = process.env.PORT || 8123;
export default defineConfig({
  testDir: '.', timeout: 90_000, retries: process.env.CI ? 1 : 0, workers: process.env.CI ? 1 : 2,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://localhost:${PORT}/`, viewport: { width: 1280, height: 900 }, acceptDownloads: true, serviceWorkers: 'block', trace: 'retain-on-failure', launchOptions: { executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] } },
  webServer: { command: `python3 -m http.server ${PORT}`, cwd: '../..', url: `http://localhost:${PORT}/version.json`, reuseExistingServer: !process.env.CI, stderr: 'ignore' },
});
