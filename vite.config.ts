import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath } from 'node:url';

const nothing = fileURLToPath(new URL('./src/files/nothing.ts', import.meta.url));

// Reports are written with the upright Inter, also without a connection: those two files stay with the app.
const isLetters = (id: string) => /\/src\/files\/fonts\//.test(id) && !/Inter-(Regular|Bold)\.ttf/.test(id);

export default defineConfig({
  // Surfaces the package.json version (CI stamps it from the release tag) in the UI.
  define: {
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? 'dev'),
  },
  // jsPDF brings these along for turning web pages and SVG files into a PDF, which Schola
  // does not do. Left in, they would be 600 KB more for every device to download.
  resolve: { alias: { canvg: nothing, html2canvas: nothing, dompurify: nothing } },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'masked-icon.svg'],
      manifest: {
        id: './',
        name: 'Schola – Continuing Education',
        short_name: 'Schola',
        description: 'Administration system for continuing education programs',
        theme_color: '#1e3a5f',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'any',
        categories: ['education', 'productivity'],
        lang: 'en-US',
        shortcuts: [
          { name: 'Register', url: './#/register', description: 'Register for classes and events' },
          { name: 'Dashboard', url: './#/admin/dashboard', description: 'Staff overview (sign-in may be needed)' },
          { name: 'People', url: './#/admin/people', description: 'Students and contacts' },
          { name: 'Schedule', url: './#/admin/schedule', description: 'Every meeting by week or month' },
        ],
        icons: [
          {
            src: 'icons/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icons/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // The letters for printed pages are large, and only people who make catalogs, covers and
        // posters need them: they are kept on the device the first time one is opened.
        globIgnores: ['**/typeface-*.js'],
        // Routing is hash-based, so no SPA navigation fallback is needed. Leaving
        // the default ('index.html') on would make the service worker at the
        // Pages site root hijack navigations to sibling deployments such as
        // /Schola/main/ and /Schola/v1.3.4/ and serve the root build instead.
        navigateFallback: null,
        runtimeCaching: [
          {
            urlPattern: /\/assets\/typeface-[^/]+\.js$/,
            handler: 'CacheFirst',
            options: { cacheName: 'schola-typefaces', expiration: { maxEntries: 20 } },
          },
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
          {
            // The stylesheet above only names the font files; these are the files.
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-files',
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        chunkFileNames: c => (c.moduleIds.some(isLetters) ? 'assets/typeface-[name]-[hash].js' : 'assets/[name]-[hash].js'),
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          charts: ['recharts'],
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
  },
});
