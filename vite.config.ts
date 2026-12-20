import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// The version shown in the app always comes from package.json, however the build is started.
const APP_VERSION: string = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

/**
 * Content Security Policy for production builds.
 *
 * The app is entirely self-contained: scripts, styles and fonts come only
 * from its own files, and it never sends data anywhere (connect-src 'self').
 * Pictures may be loaded from the web because an offering can show a picture
 * by address. The policy is added at build time only, because the development
 * server needs inline scripts for hot reloading.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https: http:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

function contentSecurityPolicy(): Plugin {
  return {
    name: 'schola-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
      );
    },
  };
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
  },
  plugins: [
    react(),
    contentSecurityPolicy(),
    VitePWA({
      registerType: 'autoUpdate',
      // Registered by src/main.tsx, only where a service worker can work (http/https).
      injectRegister: false,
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
          { name: 'Dashboard', url: './#/dashboard', description: 'Overview and statistics' },
          { name: 'Students', url: './#/students', description: 'View student directory' },
          { name: 'Schedule', url: './#/schedule', description: 'View course schedule' },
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
        // Routing is hash-based, so no SPA navigation fallback is needed. Leaving
        // the default ('index.html') on would make the service worker at the
        // Pages site root hijack navigations to sibling deployments such as
        // /Schola/main/ and /Schola/v1.3.4/ and serve the root build instead.
        navigateFallback: null,
      },
    }),
  ],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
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
