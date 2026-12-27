import { existsSync } from 'node:fs'
import { defineConfig, devices } from '@playwright/test'

if (!existsSync(new URL('./backend/src/main/resources/study-lessons', import.meta.url))) {
  throw new Error('The members-only material is not here yet. Run: npm run content   (docs/private-content.md)')
}

const PORT = process.env.PLAYWRIGHT_PORT || 4173

// Real-backend lane. When E2E_BACKEND=1 (set by scripts/e2e-backend.mjs) the
// suite runs against the Vite dev server instead of `vite preview`, because the
// dev server proxies /api -> http://localhost:8080 (see vite.config.js) while
// preview serves a static SPA with no proxy. The backend itself is booted and
// torn down by the runner, NOT by Playwright's webServer.
//
// The host is `localhost` (not 127.0.0.1) so browser requests carry an Origin
// the backend's dev cors.allowed-origins allow-list trusts
// (http://localhost:3000); the OriginValidationFilter rejects unsafe requests
// from untrusted origins.
// Production-image lane. When E2E_STACK=1 (CI's "Production images build & boot" job, or a local stack) the
// suite runs against the real frontend container (E2E_STACK_URL, default http://127.0.0.1:3000) with the
// real backend and the real study runner behind it: no webServer is started and only the `stack` project is
// registered. The frontend container does not proxy /api (the host nginx does), so the spec forwards
// /api/** to E2E_STACK_BACKEND (default http://127.0.0.1:8080) itself.
const STACK_MODE = process.env.E2E_STACK === '1'
const STACK_URL = process.env.E2E_STACK_URL || 'http://127.0.0.1:3000'
const ORIGIN_FOR_STORAGE = STACK_MODE ? new URL(STACK_URL).origin : process.env.E2E_BACKEND === '1' ? `http://localhost:${process.env.PLAYWRIGHT_DEV_PORT || 3000}` : `http://127.0.0.1:${PORT}`
const perfStorage = (value) => ({
  cookies: [],
  origins: [{ origin: ORIGIN_FOR_STORAGE, localStorage: [
    { name: 'kwcoms-perf-mode:v1', value },
    // The original theme's regression fixtures describe a returning visitor.
    // The first-visit contract explicitly starts from an empty browser below.
    { name: 'kwcoms-appearance-theme:v1', value: 'standard' },
    { name: 'kwcoms-theme-mode:v2', value: 'dark' },
    { name: 'kwcoms-home-layout:v1', value: 'compact' },
  ] }],
})
const BACKEND_MODE = process.env.E2E_BACKEND === '1'
const DEV_PORT = process.env.PLAYWRIGHT_DEV_PORT || 3000

const webServer = STACK_MODE
  ? undefined
  : BACKEND_MODE
  ? {
      command: `npm run dev -- --host localhost --port ${DEV_PORT}`,
      url: `http://localhost:${DEV_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    }
  : {
      command: `npm run preview -- --host 127.0.0.1 --port ${PORT}`,
      url: `http://127.0.0.1:${PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    }

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  expect: {
    timeout: 5_000,
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.03,
    },
  },
  use: {
    baseURL: STACK_MODE ? STACK_URL : BACKEND_MODE ? `http://localhost:${DEV_PORT}` : `http://127.0.0.1:${PORT}`,
    // CI browsers have no GPU, so "auto" would pick the lite look and move every visual
    // baseline. Pin the full look (and with nothing stored, automated browsers default to full anyway); suites of the
    // lite look pin 'lite' themselves.
    storageState: perfStorage('full'),
    trace: 'on-first-retry',
  },
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  webServer,
  projects: [
    // Real frontend container + backend + study runner (see STACK_MODE above).
    ...(STACK_MODE
      ? [
          {
            name: 'stack',
            testMatch: [/study-runner-stack\.spec\.js/, /hackathon-stack\.spec\.js/],
            use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } },
          },
        ]
      : []),
    // Real-backend auth lane. Only registered when E2E_BACKEND=1 so a plain
    // `playwright test` / `npm run e2e` never tries to run real-auth.spec.js
    // (which needs a live backend + dev proxy). Selected by the runner via
    // `playwright test --project=backend-auth`.
    ...(BACKEND_MODE
      ? [
          {
            name: 'backend-auth',
            testMatch: /real-auth\.spec\.js/,
            use: {
              ...devices['Desktop Chrome'],
              viewport: { width: 1280, height: 900 },
            },
          },
        ]
      : []),
    {
      name: 'smoke',
      // Archive authorization UI gets the same mocked-browser smoke coverage as other admin tabs.
      testMatch: [/study-chapter-problems\.spec\.js/, /keep-place\.spec\.js/, /folio-scroll\.spec\.js/, /terminal-scroll\.spec\.js/, /retro-scroll\.spec\.js/, /retro-home\.spec\.js/, /home-wall\.spec\.js/, /terminal-home\.spec\.js/, /blueprint-home\.spec\.js/, /blueprint-scroll\.spec\.js/, /room403-scroll\.spec\.js/, /home-phone-shelf\.spec\.js/, /phone-home\.spec\.js/, /tablet-laptop\.spec\.js/, /archive-permissions\.spec\.js/, /external-opportunity-gatherings\.spec\.js/, /club-workflows\.spec\.js/, /hackathon\.spec\.js/, /hackathon-archive\.spec\.js/, /hackathon-admin\.spec\.js/, /team-projects\.spec\.js/, /club-officers\.spec\.js/, /app-smoke\.spec\.js/, /update-notes\.spec\.js/, /shell\.spec\.js/, /home-scenes\.spec\.js/, /activities-timeline\.spec\.js/, /activity-form\.spec\.js/, /appearance\.spec\.js/, /appearance-sitewide\.spec\.js/, /community-flows\.spec\.js/, /study-groups\.spec\.js/, /study-rooms\.spec\.js/, /study-page\.spec\.js/, /study-foundations\.spec\.js/, /study-course-(assessments|progress)\.spec\.js/, /study-sql-practice\.spec\.js/, /study-(step-)?reader\.spec\.js/, /study-reader-polish\.spec\.js/, /study-roadmap\.spec\.js/, /study-learn-paths\.spec\.js/, /certification-programs\.spec\.js/, /ctf-practice\.spec\.js/, /ctf-lab-panel\.spec\.js/, /ctf-lab-isolation\.spec\.js/, /ctf-rail\.spec\.js/, /ctf-attachments\.spec\.js/, /judge-ctf-parity\.spec\.js/, /external-algorithms\.spec\.js/, /study-playground\.spec\.js/, /study-exercises\.spec\.js/, /algorithm-challenges\.spec\.js/, /judge-catalog\.spec\.js/, /judge-workspace\.spec\.js/, /judge-limits\.spec\.js/, /judge-screens\.spec\.js/, /judge-zone-live\.spec\.js/, /problem-help\.spec\.js/, /coding-settings\.spec\.js/, /club-battles\.spec\.js/, /club-tournaments\.spec\.js/, /problem-authoring\.spec\.js/, /published-problem\.spec\.js/, /problem-answers\.spec\.js/, /tournament-workspace\.spec\.js/, /club-social\.spec\.js/, /study-exercises-web-answers\.spec\.js/, /study-frames\.spec\.js/, /site-tour\.spec\.js/, /guest-gating\.spec\.js/, /nav-groups\.spec\.js/, /sponsor-viewer\.spec\.js/, /member-fixes\.spec\.js/, /account-withdrawal\.spec\.js/, /member-profile\.spec\.js/, /member-name-links\.spec\.js/, /public-fixes\.spec\.js/, /ask\.spec\.js/, /admin-fixes\.spec\.js/, /admin-panel-fixes\.spec\.js/, /admin-login-audit\.spec\.js/, /recruit-fixes\.spec\.js/, /draw-app-fixes\.spec\.js/, /roster-booklet\.spec\.js/, /club-appendix\.spec\.js/, /email-unsubscribe\.spec\.js/, /theme-room403\.spec\.js/, /theme-overlays\.spec\.js/, /calendar-subscribe\.spec\.js/, /weekly-digest\.spec\.js/, /group-room\.spec\.js/, /room-presence\.spec\.js/, /web-push-settings\.spec\.js/, /dues\.spec\.js/, /booking\.spec\.js/, /albums\.spec\.js/, /group-albums\.spec\.js/, /group-custom\.spec\.js/, /monthly-calendar\.spec\.js/, /club-records\.spec\.js/, /contest-recruit\.spec\.js/, /profile-v2\.spec\.js/, /profile-cover\.spec\.js/, /page-standard\.spec\.js/, /members-directory\.spec\.js/, /calendar-list\.spec\.js/, /club-channels\.spec\.js/],
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 900 },
      },
    },
    // Isolation harness for CTF live labs on WebKit. Only registered when E2E_WEBKIT=1 (CI installs Chromium only).
    ...(process.env.E2E_WEBKIT === '1'
      ? [{ name: 'webkit-ctf-lab', testMatch: /ctf-lab-isolation\.spec\.js/, use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 900 } } }]
      : []),
    {
      name: 'accessibility',
      testMatch: /accessibility\.spec\.js/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 900 },
      },
    },
    // The accessibility suite again in the lite look (no blur, flat tints): contrast must hold
    // without the backdrop. The first-visit intro does not play in lite, so its test is left out.
    {
      name: 'accessibility-lite',
      testMatch: /accessibility\.spec\.js/,
      grepInvert: /first-visit intro/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 900 },
        storageState: perfStorage('lite'),
      },
    },
    {
      name: 'lite-visual',
      testMatch: /lite\.spec\.js/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 900 },
        storageState: perfStorage('lite'),
      },
    },
    {
      name: 'mobile-visual',
      testMatch: /visual\.spec\.js/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
      },
    },
  ],
})
