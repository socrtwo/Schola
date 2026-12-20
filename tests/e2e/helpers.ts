import { expect, type ConsoleMessage, type Page } from '@playwright/test';

/** Collects everything that would show up red in the browser console, plus failed requests. */
export function watchForProblems(page: Page): { problems: string[] } {
  const problems: string[] = [];
  page.on('console', (msg: ConsoleMessage) => {
    if (msg.type() === 'error') problems.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', err => problems.push(`uncaught: ${err.message}`));
  page.on('requestfailed', req => problems.push(`request failed: ${req.url()} (${req.failure()?.errorText ?? 'unknown'})`));
  page.on('response', res => {
    if (res.status() >= 400) problems.push(`HTTP ${res.status()}: ${res.url()}`);
  });
  return { problems };
}

export const CSP_SELECTOR = 'meta[http-equiv="Content-Security-Policy"]';

/** From the first-run page, load the demonstration data and land on the dashboard. */
export async function startWithDemo(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Schola' })).toBeVisible();
  await page.getByRole('button', { name: 'Load the demonstration' }).click();
  await expect(page.getByRole('navigation', { name: 'Main menu' })).toBeVisible();
  await expect(page.getByText('Demonstration data.')).toBeVisible();
}

export async function startEmpty(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome to Schola' })).toBeVisible();
  await page.getByRole('button', { name: 'Start empty' }).click();
  await expect(page.getByRole('navigation', { name: 'Main menu' })).toBeVisible();
}
