import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { CSP_SELECTOR, startWithDemo, watchForProblems } from './helpers';

/**
 * Starts the real desktop app and checks that it opens, keeps its records
 * between runs, and refuses to leave its own page.
 *
 * By default this runs the app from source (electron/main.cjs + dist/). Set
 * SCHOLA_ELECTRON_EXE to a packaged executable to test what users install:
 *   Linux    release/linux-unpacked/schola
 *   Windows  release/win-unpacked/Schola.exe
 *   macOS    release/mac-universal/Schola.app/Contents/MacOS/Schola
 */
const packaged = process.env.SCHOLA_ELECTRON_EXE ? resolve(process.env.SCHOLA_ELECTRON_EXE) : null;
// Chromium's sandbox cannot start inside most CI containers and as root.
const sandboxArgs = process.platform === 'linux' ? ['--no-sandbox'] : [];

let profile: string;
test.beforeAll(() => { profile = mkdtempSync(join(tmpdir(), 'schola-desktop-')); });
test.afterAll(() => { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); });

async function launch(): Promise<{ app: ElectronApplication; page: Page; problems: string[] }> {
  const args = [...sandboxArgs, `--user-data-dir=${profile}`];
  const app = packaged
    ? await electron.launch({ executablePath: packaged, args })
    : await electron.launch({ args: [resolve('electron/main.cjs'), ...args] });
  const page = await app.firstWindow();
  const { problems } = watchForProblems(page);
  await page.waitForLoadState('domcontentloaded');
  return { app, page, problems };
}

test.describe.configure({ mode: 'serial' });

test('opens from its own files with the security policy in force', async () => {
  const { app, page, problems } = await launch();
  try {
    await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Schola' })).toBeVisible();
    expect(await page.evaluate(() => window.location.protocol)).toBe('file:');
    expect(await page.locator(CSP_SELECTOR).getAttribute('content')).toContain("script-src 'self'");

    // The page has no access to Node or to the main process.
    const exposure = await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      const bridge = w.scholaElectron as Record<string, unknown> | undefined;
      return { require: typeof w.require, process: typeof w.process, bridgeKeys: bridge ? Object.keys(bridge).sort() : null };
    });
    expect(exposure).toEqual({ require: 'undefined', process: 'undefined', bridgeKeys: ['platform', 'versions'] });

    expect(await app.evaluate(({ app: a }) => a.isPackaged)).toBe(packaged !== null);
    expect(problems).toEqual([]);
  } finally {
    await app.close();
  }
});

test('keeps records after the app is closed and opened again', async () => {
  let run = await launch();
  try {
    await startWithDemo(run.page);
    await run.page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Settings' }).click();
    await run.page.getByLabel(/school or program name/i).fill('Desktop Smoke Test School');
    await run.page.getByRole('button', { name: 'Save settings' }).click();
    await expect(run.page.getByText('Settings saved.')).toBeVisible();
    expect(run.problems).toEqual([]);
  } finally {
    await run.app.close();
  }

  run = await launch();
  try {
    await expect(run.page.getByText('Demonstration data.')).toBeVisible();
    await expect(run.page.getByRole('heading', { level: 1, name: 'Welcome to Schola' })).toHaveCount(0);
    await expect(run.page.getByRole('complementary').getByText('Desktop Smoke Test School')).toBeVisible();
    expect(run.problems).toEqual([]);
  } finally {
    await run.app.close();
  }
});

test('opens the public registration page in a second app window', async () => {
  const { app, page } = await launch();
  try {
    await expect(page.getByRole('navigation', { name: 'Main menu' })).toBeVisible();
    const home = page.url();
    const [second] = await Promise.all([
      app.waitForEvent('window'),
      page.getByRole('link', { name: /open public registration/i }).click(),
    ]);
    await second.waitForLoadState('domcontentloaded');
    expect(second.url()).toContain('#/register');
    expect(new URL(second.url()).pathname).toBe(new URL(home).pathname);
    // The second window is under the same rules as the first.
    expect(await second.evaluate(() => typeof (window as unknown as Record<string, unknown>).require)).toBe('undefined');
    expect(await second.evaluate(() => window.open('file:///etc/hostname') !== null)).toBe(false);
  } finally {
    await app.close();
  }
});

test('cannot be steered away from its own page or granted device permissions', async () => {
  const { app, page } = await launch();
  try {
    await expect(page.getByRole('navigation', { name: 'Main menu' })).toBeVisible();
    const home = page.url();

    // Camera, microphone, location and notifications are refused without asking.
    const permissions = await page.evaluate(async () => {
      const out: Record<string, string> = {};
      for (const name of ['camera', 'microphone', 'geolocation', 'notifications']) {
        try { out[name] = (await navigator.permissions.query({ name: name as PermissionName })).state; }
        catch (err) { out[name] = `error: ${(err as Error).name}`; }
      }
      out.notificationRequest = await Notification.requestPermission();
      return out;
    });
    expect(permissions).toEqual({
      camera: 'denied', microphone: 'denied', geolocation: 'denied', notifications: 'denied', notificationRequest: 'denied',
    });

    // Opening another local file, or a plain-http page, in a new window is refused.
    const before = app.windows().length;
    for (const target of ['file:///etc/hostname', 'http://example.invalid/', 'javascript:alert(1)']) {
      expect(await page.evaluate(t => window.open(t) !== null, target), target).toBe(false);
    }
    await page.waitForTimeout(500);
    expect(app.windows().length).toBe(before);

    // Navigating the window itself to another local file is refused, and the
    // app carries on working afterwards. (Routes are changed through the page
    // from here on: Playwright's own click waits on the navigation it saw start.)
    await page.evaluate(() => { window.location.href = 'file:///etc/hostname'; }).catch(() => undefined);
    await page.waitForTimeout(750);
    expect(page.url()).toBe(home);
    await page.evaluate(() => { window.location.hash = '#/settings'; });
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  } finally {
    await app.close();
  }
});
