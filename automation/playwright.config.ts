import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { config } from './config';

const isCI = !!process.env['CI'];
const venvPython = resolve('..', process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python');
const py = process.env['BACKEND_PYTHON'] ?? (existsSync(venvPython) ? venvPython : process.platform === 'win32' ? 'python' : 'python3');
const dist = process.env['FRONTEND_DIST'] ?? '../banking-frontend/dist';
const allureResultsDir = process.env['ALLURE_RESULTS_DIR'] ?? 'reports/allure-results';

export default defineConfig({
  testDir: './tests',
  outputDir: './artifacts/test-results',
  timeout: config.timeouts.test,
  expect: { timeout: config.timeouts.expect },
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  workers: process.env['WORKERS'] ? Number(process.env['WORKERS']) : isCI ? 2 : undefined,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'reports/html', open: 'never' }],
    ['junit', { outputFile: 'reports/junit/results.xml' }],
    ['json', { outputFile: 'reports/json/results.json' }],
    ['allure-playwright', { resultsDir: allureResultsDir, detail: true, suiteTitle: false }],
    ['./reporting/BankingReporter.ts'],
  ],
  use: {
    baseURL: config.baseUrl,
    actionTimeout: config.timeouts.action,
    trace: isCI ? 'on-first-retry' : 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: isCI ? 'retain-on-failure' : 'off',
    testIdAttribute: 'data-testid',
    extraHTTPHeaders: { 'X-Test-Run-Id': config.runId },
  },
  webServer: process.env['NO_WEBSERVER'] ? undefined : {
    command: `${py} -m uvicorn app.main:app --port 8000`,
    cwd: '../apps/banking-backend',
    url: 'http://localhost:8000/api/v1/health',
    reuseExistingServer: !isCI,
    timeout: 60_000,
    env: { FRONTEND_DIST: dist, MONGO_URL: process.env['MONGO_URL_BACKEND'] ?? 'mock://', ENABLE_TEST_SUPPORT: 'true',
           LOGIN_RATE_LIMIT_PER_MIN: '30', BENEFICIARY_COOLING_SECONDS: '1800' },
  },
  projects: [
    { name: 'api', testDir: './tests/api', use: {} },
    { name: 'clock', testDir: './tests/clock', use: {}, dependencies: ['api', 'database', 'security', 'integration'], fullyParallel: false },
    { name: 'database', testDir: './tests/database', use: {} },
    { name: 'security', testDir: './tests/security', use: {} },
    { name: 'integration', testDir: './tests/integration', use: {} },
    { name: 'invariants', testDir: './tests/invariants', use: {}, dependencies: ['clock'], fullyParallel: false },
    { name: 'chromium', testDir: './tests/ui', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', testDir: './tests/ui', use: { ...devices['Desktop Firefox'] }, grep: /@cross-browser/ },
    { name: 'webkit', testDir: './tests/ui', use: { ...devices['Desktop Safari'] }, grep: /@cross-browser/ },
    { name: 'mobile', testDir: './tests/ui', use: { ...devices['Pixel 7'] }, grep: /@mobile/ },
    { name: 'e2e', testDir: './tests/e2e', use: { ...devices['Desktop Chrome'] } },
    { name: 'accessibility', testDir: './tests/accessibility', use: { ...devices['Desktop Chrome'] } },
    { name: 'visual', testDir: './tests/visual', use: { ...devices['Desktop Chrome'] } },
  ],
});
