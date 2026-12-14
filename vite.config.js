import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { execSync } from 'node:child_process';

// Build stamp shown in the app, so a local build and a deployment can be compared at a glance.
// Vercel exposes the commit as VERCEL_GIT_COMMIT_SHA; locally we ask git.
function commitSha() {
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 7);
  try {
    const run = cmd => execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const dirty = run('git status --porcelain') !== '';
    return run('git rev-parse --short=7 HEAD') + (dirty ? '+lokal' : '');
  } catch { return 'dev'; }
}

export default defineConfig({
  // Relative base so the build works at any path (GitHub Pages, sub-folder, local server).
  base: './',
  define: {
    __APP_COMMIT__: JSON.stringify(commitSha()),
    __APP_BUILT__: JSON.stringify(new Date().toISOString()),
  },
  build: { chunkSizeWarningLimit: 1200 },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/icon.svg'],
      manifest: {
        name: 'LaVi — Lab Kimia Analisis Virtual',
        short_name: 'LaVi',
        description: 'Praktikum kimia analisis 3D: titrasi asam-basa, redoks, dan kompleksometri.',
        lang: 'id',
        id: './',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'any',
        background_color: '#7A3CC8',
        theme_color: '#F5F1EA',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icons/icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
    }),
  ],
});
