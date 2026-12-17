import { defineConfig } from '@playwright/test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export default defineConfig({
  testDir: '.',
  testMatch: 'capture.ts',
  timeout: 180000,
  fullyParallel: true,
  reporter: 'list',
  outputDir: join(tmpdir(), 'trama-board-guide', 'test-results'),
  use: {
    baseURL: process.env['TRAMA_CAPTURE_BASE_URL'] ?? 'http://localhost:4200',
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 2,
    browserName: 'chromium',
    launchOptions: { executablePath: process.env['CHROME_BIN'] },
  },
})
