import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { sentryVitePlugin } from '@sentry/vite-plugin'
import { visualizer } from 'rollup-plugin-visualizer'
import { VitePWA } from 'vite-plugin-pwa'
import { HOME_HTML_FILE, PUBLIC_PAGE_META, renderHomePageHtml, renderPublicPageHtml } from './src/routes/publicPageMeta.ts'

const pkg = JSON.parse(readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf8'))

// Source maps are uploaded to Sentry only when SENTRY_AUTH_TOKEN is present
// (set in CI / the Docker build). Without it the plugin is omitted entirely,
// so normal/dev builds are never broken and nothing is uploaded.
const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN
const sentryPlugins = sentryAuthToken
  ? [
      sentryVitePlugin({
        org: process.env.SENTRY_ORG || 'kw-coms',
        project: process.env.SENTRY_PROJECT || 'coms-website',
        authToken: sentryAuthToken,
        // Delete .map files from dist after upload so they are never served publicly.
        sourcemaps: { filesToDeleteAfterUpload: ['./dist/**/*.map'] },
      }),
    ]
  : []

// The bundle visualizer is opt-in: it only runs when ANALYZE is set (e.g.
// `ANALYZE=1 npm run build`), writing a treemap to dist/stats.html. Normal and
// dev builds never load it, so the default build is untouched.
const analyzePlugins = process.env.ANALYZE
  ? [
      visualizer({
        filename: './dist/stats.html',
        template: 'treemap',
        gzipSize: true,
        brotliSize: true,
      }),
    ]
  : []

// One HTML file per public page (dist/recruit.html, ...) carrying that page's title,
// description and canonical URL, so a shared link previews the page instead of the home page.
// nginx.frontend.conf serves $uri.html before falling back to index.html; the app is the same.
const publicPageHtmlPlugin = {
  name: 'coms-public-page-html',
  apply: 'build',
  writeBundle(outputOptions) {
    const outDir = outputOptions.dir || 'dist'
    const indexHtml = readFileSync(join(outDir, 'index.html'), 'utf8')
    for (const page of PUBLIC_PAGE_META) {
      const file = join(outDir, `${page.path.slice(1)}.html`)
      mkdirSync(dirname(file), { recursive: true }) // nested paths such as /study/web
      writeFileSync(file, renderPublicPageHtml(indexHtml, page))
    }
    writeFileSync(join(outDir, HOME_HTML_FILE), renderHomePageHtml(indexHtml))
  },
}

// Installable PWA + offline app shell. Conservative config:
//  - autoUpdate so a new deploy activates on the next visit (no stale-stuck SW)
//  - manifest:false — we ship our own public/manifest.webmanifest, already linked
//  - API + bot share routes are NEVER served the cached SPA shell (always network)
//  - disabled in dev so it never interferes with the dev server
export const pwaOptions = {
  // A service worker intercepts requests in headless Playwright and is hard to
  // reason about in e2e; disable it for test builds (PWA_DISABLE=1). The SW is an
  // additive layer over identical app logic, so smoke coverage is unaffected.
  disable: process.env.PWA_DISABLE === '1',
  // autoUpdate: a new deploy activates on the SW's next install check, no user
  // prompt. Worker activation leaves open documents in place. Stale tabs
  // recover when a chunk fails (src/pwaAutoUpdate.ts). Note: with
  // injectRegister:false the plugin does NOT force skipWaiting/clientsClaim,
  // so they are set explicitly in workbox below — all three must stay in sync.
  registerType: 'autoUpdate',
  injectRegister: false,
  manifest: false,
  includeAssets: ['favicon.svg', 'coms-logo.png'],
  workbox: {
    // The SPA shell plus the documents a page embeds or links straight to (the two sandboxes, the hackathon
    // share page). The prerendered per-page .html files (study/*.html, about.html, ...) are for crawlers and
    // first requests; navigateFallback answers them with index.html.
    globPatterns: ['index.html', 'cms/000.webp', 'cms/?-18.webp', '*-sandbox.html', 'hackathon/share.html', '**/*.{js,css,svg,png,woff,woff2}'],
    // Layer push + notificationclick handlers onto the generated SW without
    // rewriting to injectManifest — the script is served verbatim from /public
    // and only adds event listeners, leaving the precache/offline logic intact.
    importScripts: ['/push-listener.js', '/rolling-paper-recovery.js'],
    cleanupOutdatedCaches: true,
    skipWaiting: true,
    clientsClaim: true,
    navigateFallback: '/index.html',
    navigateFallbackDenylist: [
      /^\/api\//,
      // Members-only profile background art (nginx /reward-art/): images, never the SPA shell.
      /^\/reward-art\//,
      // Member-uploaded media (nginx /member-media/): files, never the SPA shell.
      /^\/member-media\//,
      // Google Search Console ownership file: Google re-checks it, so it must stay in public/.
      /^\/google[0-9a-f]+\.html$/,
      // Submitted documents must reach the file server, including navigations in new tabs.
      /^\/hackathon-2026\//,
      /\/(share|share-data|share-image)$/,
      // Demo sandbox for /study: a real document with its own CSP (nginx.frontend.conf), never the SPA shell.
      /^\/study-sandbox\.html$/,
      // Live judge sandbox on the algorithm hub: same treatment.
      /^\/judge-sandbox\.html$/,
      // The code runner API of the study playground (fetch calls, never navigations; denied for completeness).
      /^\/study\/api\//,
      // Circuit Lab (lab/): its own app, built into the same image under /lab/ (Dockerfile.frontend).
      /^\/lab(\/|\?|$)/,
      // Rolling paper (nginx.frontend.conf /snowdrop/): a separate app in its own container.
      /^\/snowdrop(\/|\?|$)/,
      // CTF live labs (nginx.frontend.conf /ctf-lab/): deliberately vulnerable pages served by their own
      // container with a sandbox CSP. The SW must never answer them with the SPA shell or cache them.
      /^\/ctf-lab(\/|\?|$)/,
      // Party games: a separate app in its own container, linked from the menu.
      /^\/party(\/|\?|$)/,
      // Sibling apps the host nginx serves under sub-paths of this origin.
      // Without these the SW hijacks their navigations and renders the SPA 404.
      /^\/(foodclub|gameclub|BugSnap|LogDoctor|PRDoctor|worldcup|tier|team-randomizer|companion|phonemote|booth)(\/|$)/,
    ],
    // The install used to precache every chunk (~2.2 MB), so each first-time visitor —
    // including logged-out phones on the recruit page — downloaded the rich-text editor,
    // the admin console, highlight.js and Sentry. Those are only fetched when someone opens
    // them; the runtime cache below keeps them for offline use after that first visit.
    globIgnores: [
      '**/LegacyIntroCanvas-*.js', // Optional historic intro: fetched only when selected or previewed.
      '**/TiptapTextEditor-*.js',
      '**/RichBodyEditor-*.js',
      '**/Admin-*.js',
      '**/common-*.js', // highlight.js (its "common" language bundle)
      '**/vendor-sentry-*.js',
      '**/study-content-*.js', // circuit drawings, fetched when an Arduino study page is opened
      '**/study-editor-*.js', // CodeMirror of the /study playground (~350 KB), fetched when someone presses "직접 해보기"
      '**/judge-archive-*.js', // The numbered archive is needed only for the algorithm problem pages.
    ],
    maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
    runtimeCaching: [
      {
        // Hashed build output never changes under the same name, so cache-first is safe.
        urlPattern: /\/assets\/.+\.(js|css)$/,
        handler: 'CacheFirst',
        options: {
          cacheName: 'coms-lazy-chunks',
          expiration: { maxEntries: 200, maxAgeSeconds: 30 * 24 * 60 * 60 },
        },
      },
    ],
  },
  devOptions: { enabled: false },
}
const pwaPlugin = VitePWA(pwaOptions)

// The live judge's sandbox page is served with its own CSP in production (nginx.frontend.conf). Dev and preview send
// the same headers, so the e2e specs run the page under the production policy (eval and blob workers allowed, no network).
// tests/judgeZoneLive.test.mjs keeps this string equal to the nginx one.
const JUDGE_SANDBOX_CSP = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; worker-src blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'"
const judgeSandboxHeaders = (server) => {
  server.middlewares.use((request, response, next) => {
    if ((request.url || '').split('?')[0] === '/judge-sandbox.html') {
      response.setHeader('Content-Security-Policy', JUDGE_SANDBOX_CSP)
      response.setHeader('X-Content-Type-Options', 'nosniff')
      response.setHeader('Referrer-Policy', 'no-referrer')
      response.setHeader('Cache-Control', 'no-cache')
    }
    next()
  })
}
const judgeSandboxHeadersPlugin = { name: 'judge-sandbox-headers', configureServer: judgeSandboxHeaders, configurePreviewServer: judgeSandboxHeaders }

export default defineConfig(({ mode }) => ({
  // sentryVitePlugin must come AFTER react/tailwind so it sees the final build output.
  plugins: [judgeSandboxHeadersPlugin, react(), tailwindcss(), pwaPlugin, publicPageHtmlPlugin, ...sentryPlugins, ...analyzePlugins],
  define: {
    __STUDY_EXERCISE_FIXTURES__: JSON.stringify(process.env.STUDY_EXERCISE_FIXTURES === '1'),
    __APP_VERSION__: JSON.stringify(pkg.version || '0.0.0'),
  },

  build: {
    // Only emit source maps when uploading to Sentry, and use 'hidden' so no
    // sourceMappingURL comment is written into the bundles — the maps are never
    // publicly discoverable, and the plugin deletes them from dist after upload.
    sourcemap: sentryAuthToken ? 'hidden' : false,
    rollupOptions: {
      output: {
        // The circuit-drawing chunk and the code editor of "직접 해보기" (CodeMirror + its
        // language packs) get recognisable names so workbox's globIgnores can keep them out of the precache.
        chunkFileNames: (chunk) => {
          if (chunk.moduleIds.some((id) => id.includes('/src/pages/study/circuits/'))) return 'assets/study-content-[name]-[hash].js'
          if (chunk.moduleIds.some((id) => /\/node_modules\/(@codemirror|@lezer|crelt|style-mod|w3c-keyname)\/|\/src\/pages\/study\/playground\/editor\./.test(id))) return 'assets/study-editor-[name]-[hash].js'
          return 'assets/[name]-[hash].js'
        },
        // Split heavy vendors into their own long-cached chunks so they
        // parallelize and survive app-code redeploys. ponytail: coarse grouping
        // by package, finer splits only if a chunk actually gets too big.
        manualChunks(id) {
          if (id.endsWith('/dailyCodingArchive.json')) return 'judge-archive'
          if (!id.includes('node_modules')) return
          if (id.includes('@sentry')) return 'vendor-sentry'
          if (id.includes('dompurify')) return 'vendor-dompurify'
          if (id.includes('@tanstack')) return 'vendor-query'
          if (id.includes('lucide-react')) return 'vendor-icons'
          if (id.includes('react-router')) return 'vendor-router'
          // Anchor to /node_modules/<pkg>/: the unanchored '/react/' also matched
          // node_modules/@tiptap/react/, which dragged @tiptap/core and three
          // prosemirror-* packages (~85 KB gz of editor engine) into vendor-react —
          // a chunk index.html modulepreloads on every page, editor or not.
          // Deliberately NO manual group for tiptap/prosemirror: naming one makes
          // rolldown place react's own CJS module in it, which then makes that chunk
          // eager for the whole app. Left unassigned, the editor lands in the lazy
          // TiptapTextEditor chunk and is fetched only when someone opens an editor.
          if (id.includes('/node_modules/react-dom/') || id.includes('/node_modules/react/') || id.includes('/node_modules/scheduler/')) return 'vendor-react'
        },
      },
    },
  },

  // Browser fixtures use the static preview. Only dev and the real-backend lane should contact local services.
  preview: { proxy: {} },
  server: {
    port: 3000,
    proxy: {
      ...(mode === 'cms' ? { '/lab/': { target: 'http://127.0.0.1:4311', changeOrigin: true, ws: true } } : {}),
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
      // The study playground's code runner (runner/docker-compose.dev.yml listens here; production reaches it through nginx).
      '/study/api': {
        target: 'http://127.0.0.1:8788',
        changeOrigin: true,
      }
    }
  }
}))
