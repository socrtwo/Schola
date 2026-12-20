import { expect, test } from '@playwright/test';
import { CSP_SELECTOR, startWithDemo, watchForProblems } from './helpers';

/**
 * The same build has to start correctly wherever it is put: at the top of a
 * site, in a project sub-folder (GitHub Pages) and in a versioned sub-folder
 * beside other versions. (Starting from disk is the desktop app's case and is
 * covered by desktop.electron.spec.ts: ordinary browsers refuse to run module
 * scripts from file:// addresses.)
 */
const DEPLOYMENTS = [
  { name: 'site root', path: '/' },
  { name: 'project sub-folder', path: '/Schola/' },
  { name: 'versioned sub-folder', path: '/Schola/v9.9.9/' },
];

for (const { name, path } of DEPLOYMENTS) {
  test.describe(`deployed at ${name} (${path})`, () => {
    test('starts with no errors, no missing files and its security policy in force', async ({ page }) => {
      const { problems } = watchForProblems(page);
      const requested: string[] = [];
      page.on('request', req => requested.push(new URL(req.url()).pathname));

      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Schola' })).toBeVisible();
      await expect(page).toHaveTitle('Schola');

      // Every file was asked for inside this deployment's own folder.
      expect(requested.length).toBeGreaterThan(3);
      expect(requested.filter(p => !p.startsWith(path))).toEqual([]);

      const csp = await page.locator(CSP_SELECTOR).getAttribute('content');
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("script-src 'self'");
      expect(csp).toContain("connect-src 'self'");
      expect(csp).toContain("object-src 'none'");

      // The policy is enforced, not just declared: an inline script must not run.
      const inlineRan = await page.evaluate(() => {
        const s = document.createElement('script');
        s.textContent = 'window.__inlineRan = true';
        document.head.appendChild(s);
        return (window as unknown as { __inlineRan?: boolean }).__inlineRan === true;
      });
      expect(inlineRan).toBe(false);

      expect(problems.filter(p => !p.includes('Content Security Policy') && !p.includes('__inlineRan'))).toEqual([]);
    });

    test('keeps records across a reload and opens a deep link directly', async ({ page }) => {
      const { problems } = watchForProblems(page);
      await page.goto(path);
      await startWithDemo(page);
      await expect(page).toHaveURL(new RegExp(`${path}#/dashboard$`));

      await page.reload();
      await expect(page.getByText('Demonstration data.')).toBeVisible();
      await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Schola' })).toHaveCount(0);

      await page.goto(`${path}#/settings`);
      await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
      await expect(page).toHaveTitle('Settings – Schola');
      expect(problems).toEqual([]);
    });

    test('works offline after the first visit', async ({ page, context }) => {
      await page.goto(path);
      await startWithDemo(page);
      // Wait until the service worker for THIS folder controls the page.
      await page.evaluate(async () => { await navigator.serviceWorker.ready; });
      const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
      expect(new URL(scope).pathname).toBe(path);
      await page.reload();
      await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

      await context.setOffline(true);
      await page.reload();
      await expect(page.getByText('Demonstration data.')).toBeVisible();
      await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Data & Backup' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Data & Backup' })).toBeVisible();
      await context.setOffline(false);
    });
  });
}

test('a versioned copy does not take over its sibling folders', async ({ page }) => {
  // Visit the project root first so ITS service worker is installed...
  await page.goto('/Schola/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  // ...then a path the root build does not have must still be a 404, not the root app.
  const res = await page.goto('/Schola/no-such-version/');
  expect(res?.status()).toBe(404);
});

test('the installable web app manifest uses relative addresses', async ({ request }) => {
  for (const { path } of DEPLOYMENTS) {
    const res = await request.get(`${path}manifest.webmanifest`);
    expect(res.status()).toBe(200);
    const manifest = await res.json() as { start_url: string; scope: string; id: string; icons: { src: string }[] };
    for (const value of [manifest.start_url, manifest.scope, manifest.id, ...manifest.icons.map(i => i.src)]) {
      expect(value.startsWith('/'), `${value} must not be an absolute path`).toBe(false);
      expect(/^https?:/.test(value), `${value} must not be an absolute URL`).toBe(false);
    }
    for (const icon of manifest.icons) {
      expect((await request.get(`${path}${icon.src}`)).status()).toBe(200);
    }
  }
});
