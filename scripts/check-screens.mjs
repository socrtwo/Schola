#!/usr/bin/env node
/**
 * Opens every page of the built website at the sizes of phones and tablets, and
 * fails when something does not fit:
 *
 *   npm run build && npm run check:screens
 *
 * It sets up the demonstration school in a fresh browser, visits every public
 * and staff page (with its tabs), the registration steps and the demonstration
 * that the address …/?demo opens, at the standard
 * and the largest text size, and looks for
 *   - a page wider than the screen,
 *   - buttons, links and boxes to type in that are cut off or off the screen,
 *     or that can only be reached by sliding a table sideways,
 *   - buttons and links too low for a finger (under 44 pixels),
 *   - boxes to type in with text so small that an iPhone zooms in on them,
 *   - ordinary words broken in two by a narrow column (standard text only).
 * New staff pages are found through the menu, so they need no entry here.
 *
 * This measures sizes in Chrome. It does not replace a look on a real phone.
 * Chrome is taken from CHROME_PATH, or else the installed one.
 */
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const SIZES = [
  ['small phone', 320, 640], ['phone', 390, 844], ['phone held sideways', 844, 390],
  ['tablet', 768, 1024], ['large tablet', 820, 1180], ['tablet held sideways', 1024, 768],
];
const PUBLIC = ['/', '/classes', '/page/about', '/who-we-are', '/directions', '/recordings', '/awards', '/donate', '/leave-list/example', '/signin', '/setup'];
const TEXT = ['standard', 'largest'];
const WORKERS = 4;

/** Runs in the page: what is wrong with it at its present size. */
function measure(checkWords) {
  const wide = document.documentElement.clientWidth;
  const found = [];
  const seen = e => {
    const s = getComputedStyle(e);
    const r = e.getBoundingClientRect();
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) !== 0 && r.width > 2 && r.height > 2
      && !e.closest('.sr-only') && !e.closest('[aria-hidden=true]');
  };
  const name = e => (e.innerText || e.getAttribute('aria-label') || e.labels?.[0]?.innerText || e.name || e.type || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);

  const over = document.documentElement.scrollWidth - wide;
  if (over > 1) found.push(`the page is ${over} pixels wider than the screen`);

  const labelOf = e => e.closest('label') ?? (e.id ? document.querySelector(`label[for="${CSS.escape(e.id)}"]`) : null);
  for (const e of document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, summary')) {
    if (!seen(e)) continue;
    let { left, right } = e.getBoundingClientRect();
    for (let box = e.parentElement; box && box !== document.documentElement; box = box.parentElement) {
      const s = getComputedStyle(box);
      const b = box.getBoundingClientRect();
      if (s.overflowX === 'visible' || (left >= b.left - 1 && right <= b.right + 1)) continue;
      found.push(/auto|scroll/.test(s.overflowX) ? `“${name(e)}” can only be reached by sliding sideways` : `“${name(e)}” is cut off`);
      left = Math.max(left, b.left);
      right = Math.min(right, b.right);
    }
    if (left < -1 || right > wide + 1) found.push(`“${name(e)}” is off the screen`);

    const tick = /^(checkbox|radio)$/.test(e.type);
    const heights = [e, ...(tick ? [labelOf(e)] : [])].filter(Boolean).map(x => x.getBoundingClientRect().height);
    const inSentence = e.tagName === 'A' && getComputedStyle(e).display === 'inline';
    if (!inSentence && Math.max(...heights) < 43) found.push(`“${name(e)}” is only ${Math.round(Math.max(...heights))} pixels high`);
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && !tick && parseFloat(getComputedStyle(e).fontSize) < 16) found.push(`the text in “${name(e)}” is under 16 pixels`);
  }

  if (checkWords) {
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (texts.nextNode()) {
      const node = texts.currentNode;
      if (!node.textContent.trim() || /^(SCRIPT|STYLE|OPTION)$/.test(node.parentElement.tagName) || !seen(node.parentElement)) continue;
      for (const w of node.textContent.matchAll(/\S{4,}/g)) {
        // Email and web addresses, and words with a hyphen or a slash, may break.
        if (/[@/._\-–—•{}]/.test(w[0].replace(/[.,:;!?)]+$/, ''))) continue;
        range.setStart(node, w.index);
        range.setEnd(node, w.index + w[0].length);
        const lines = new Set([...range.getClientRects()].filter(r => r.width > 1).map(r => Math.round(r.top / 4)));
        if (lines.size > 1) found.push(`the word “${w[0].slice(0, 30)}” is broken in two`);
      }
    }
  }
  return [...new Set(found)];
}

function chromePath() {
  const path = process.env.CHROME_PATH ?? ['/opt/pw-browsers/chromium', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => existsSync(p));
  return path ? { executablePath: path } : { channel: 'chrome' };
}

const problems = [];
let measured = 0;

const button = (page, name) => page.getByRole('button', { name }).first();
const settle = async page => {
  await page.waitForFunction(() => !/Loading/.test(document.querySelector('main')?.innerText ?? 'Loading'), null, { timeout: 10_000 });
  await page.waitForTimeout(150);
};

/** Sets up the demonstration school, and returns the browser's memory with it in. */
async function demonstrationSchool(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const next = async () => { await button(page, /^Next/).click(); await page.waitForTimeout(150); };
  await page.goto(`${url}#/setup`);
  await button(page, /step by step/).click();
  await next();
  await page.getByLabel(/name/i).first().fill('Example Lifelong Learning');
  for (let i = 0; i < 5; i += 1) await next();
  await button(page, /Skip: no sign-in/).click();
  await page.waitForTimeout(300);
  if (await page.getByRole('heading', { name: 'The first administrator' }).count()) await next();
  await page.getByRole('radio', { name: /demonstration/i }).first().check();
  await next();
  await button(page, /^Finish/).click();
  await page.waitForURL(/#\/admin/, { timeout: 20_000 });
  await settle(page);
  // Without it every device shows its own typeface, with letters of another width.
  if (!await page.evaluate(() => [...document.fonts].some(f => /Inter Variable/.test(f.family) && f.status === 'loaded'))) {
    problems.push('the typeface that comes with the website (Inter) was not loaded');
  }
  const staff = await page.locator('#editors-menu a[href^="#/admin/"]').evaluateAll(links => [...new Set(links.map(a => a.getAttribute('href').slice(1)))]);
  const memory = await context.storageState({ indexedDB: true });
  await context.close();
  return { staff, memory };
}

async function look(page, where, text) {
  const byProblem = new Map();
  for (const [size, width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(80);
    // On the smallest phone a few long words may break: everything is still there to read.
    for (const p of await page.evaluate(measure, text === 'standard' && width >= 390)) byProblem.set(p, [...(byProblem.get(p) ?? []), size]);
    measured += 1;
  }
  for (const [p, sizes] of byProblem) problems.push(`${where}, ${text} text: ${p} (${sizes.join(', ')})`);
  await page.setViewportSize({ width: 390, height: 844 });
}

/** How many settings records the browser holds, read on an empty page, before the website is opened. */
async function settingsKept(context, url) {
  const page = await context.newPage();
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
  await page.goto(url);
  const count = await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('schola2');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('settings')) { db.close(); resolve(0); return; }
      const all = db.transaction('settings').objectStore('settings').count();
      all.onsuccess = () => { db.close(); resolve(all.result); };
      all.onerror = () => { db.close(); reject(all.error); };
    };
  }));
  await page.close();
  return count;
}

/**
 * A browser with the demonstration school in its memory. Playwright (1.66)
 * closes its page without waiting until the database has kept the records, so
 * about one time in a hundred they are not there: then another browser is made.
 */
async function browserWithSchool(browser, url, memory) {
  for (let i = 0; i < 5; i += 1) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, storageState: memory });
    if (await settingsKept(context, url) > 0) return context;
    await context.close();
  }
  throw new Error('The demonstration school could not be put into the browser.');
}

async function withPage(browser, url, memory, text, work) {
  const context = await browserWithSchool(browser, url, memory);
  await context.addInitScript(t => {
    // Only the page itself: a preview inside it (an email, a poster) has no memory of its own.
    if (window === window.top) localStorage.setItem('schola:display', JSON.stringify({ textSize: t, highContrast: false }));
  }, text);
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', e => problems.push(`${page.url()}: ${e}`));
  const open = async path => {
    await page.goto(`${url}#${path}`);
    await settle(page);
    // The records are there, so this would be a fault of the website, and not the page that should be measured.
    if (await page.getByRole('heading', { name: 'Not set up yet' }).count()) problems.push(`${path}: says that the school is not set up, although it is`);
  };
  try { await work(page, open); } finally { await context.close(); }
}

const visit = path => async (page, open, text) => {
  await open(path);
  await look(page, path, text);
  const tabs = page.locator('main [role=tab]');
  for (let i = 1; i < await tabs.count(); i += 1) {
    const label = (await tabs.nth(i).innerText()).trim();
    await tabs.nth(i).click();
    await settle(page);
    await look(page, `${path} › ${label}`, text);
  }
};

/** Registering, from the search to the confirmation, as someone in the demonstration does it. */
async function register(page, open, text) {
  const step = name => look(page, `/register › ${name}`, text);
  await open('/register');
  await step('search');
  await page.getByLabel('Building').selectOption('Birch Hall');
  await page.getByLabel('Unit').fill('101');
  await button(page, 'Search').click();
  await page.getByRole('radio').first().check();
  await step('confirm');
  await button(page, /^Confirm/).click();
  await button(page, /^Go on/).click();
  await page.getByRole('checkbox', { name: /All lectures$/ }).check();
  await step('choose');
  await button(page, /^Show payable/).click();
  await page.getByTestId('amount-due').waitFor();
  await step('check and send');
  await button(page, /^Enroll/).click();
  await page.waitForTimeout(1200);
  await step('confirmation');
}

/** A report, and the page where one is put together: they have no place in the menu. */
const REPORTS = ['?report=term-report', '?report=grid', '?report=pace', '?build=term-report'].map(q => async (page, open, text) => {
  await open(`/admin/reports${q}`);
  await page.getByText(/^Made \w+ \d/).first().waitFor();
  await look(page, `/admin/reports${q}`, text);
});

async function chooseColumns(page, open, text) {
  await open('/admin/reports?build=new');
  await page.getByText(/^Made \w+ \d/).first().waitFor();
  await look(page, '/admin/reports › a new report', text);
  await button(page, 'Choose columns').click();
  await page.getByRole('dialog').waitFor();
  await look(page, '/admin/reports › the columns', text);
}

async function letterToAGroup(page, open, text) {
  await open('/admin/reminders');
  await page.getByRole('tab', { name: 'Write to a group' }).click();
  await page.getByLabel('Send to').selectOption('offerings');
  await page.getByLabel('Subject').fill('A change of room');
  await page.getByLabel('Text').fill('We meet in the library this week.');
  await look(page, '/admin/reminders › in certain classes', text);
  await page.getByLabel('Send to').selectOption('news');
  await button(page, 'Send it from my email program…').click();
  await page.getByRole('dialog').waitFor();
  await look(page, '/admin/reminders › sending', text);
}

/** The import steps, and windows that open over a page. */
const WINDOWS = [['/admin/offerings', 'Copy a whole term'], ['/admin/people', 'Address labels'], ['/classes', /^Details/], ['/admin/confirmations', /^Write the email/], ['/admin/posters', 'Send to the printer…']].map(([path, name]) => async (page, open, text) => {
  await open(path);
  if (path === '/classes') {
    await page.getByText('How to put the calendar file').click();
    await look(page, `${path} › calendar help`, text);
  }
  // The demonstration week may have no posters; its term has.
  if (path === '/admin/posters') await page.getByLabel('Posters for').selectOption('term');
  await button(page, name).click();
  await page.getByRole('dialog').waitFor();
  if (path === '/admin/offerings') {
    // The first term: a later one exists, so that there is something to copy to.
    await page.getByLabel('Copy from').selectOption({ index: 0 });
    await page.getByLabel('Numbers').selectOption('change');
    await button(page, '+ at the end').click();
  }
  await look(page, `${path} › ${name}`, text);
});

/** The made-up school anybody can open with "?demo": pictures, the cover that opens registration, and the staff screens. */
async function demonstration(browser, url, text) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await context.addInitScript(t => localStorage.setItem('schola:display', JSON.stringify({ textSize: t, highContrast: false })), text);
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on('pageerror', e => problems.push(`${page.url()}: ${e}`));
  try {
    await page.goto(`${url}?demo#/`);
    await page.getByRole('region', { name: 'Demonstration' }).waitFor();
    await page.getByRole('img', { name: /^Cover of/ }).waitFor();
    await settle(page);
    await look(page, '?demo', text);
    for (const path of ['/classes', '/register', '/admin', '/admin/website']) {
      await page.evaluate(p => { location.hash = p; }, path);
      await settle(page);
      await look(page, `?demo ${path}`, text);
      if (path !== '/register') continue;
      await button(page, /^(Begin registration|Go to the registration form)/).click();
      await page.getByRole('heading', { name: /^Search/ }).waitFor();
    }
    const kept = await page.evaluate(() => Object.keys(localStorage).filter(k => k !== 'schola:display'));
    if (kept.length) problems.push(`?demo: left something on the device (${kept.join(', ')})`);
  } finally { await context.close(); }
}

async function main() {
  if (!existsSync('dist/index.html')) throw new Error('There is nothing to look at yet. Run "npm run build" first.');
  const server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
  const url = server.resolvedUrls.local[0];
  const browser = await chromium.launch(chromePath());
  try {
    const { staff, memory } = await demonstrationSchool(browser, url);
    if (staff.length < 25) throw new Error(`Only ${staff.length} staff pages were found in the menu.`);
    const jobs = TEXT.flatMap(text => [register, chooseColumns, letterToAGroup, ...REPORTS, ...WINDOWS, ...[...PUBLIC, ...staff].map(visit)].map(work => ({ text, work })));
    await Promise.all(TEXT.map(text => demonstration(browser, url, text)));
    await Promise.all(Array.from({ length: WORKERS }, async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) {
        const { text, work } = job;
        await withPage(browser, url, memory, text, (page, open) => work(page, open, text));
      }
    }));
    console.log(`Looked at ${PUBLIC.length} public pages, ${staff.length} staff pages, reports and the registration steps: ${measured} views in all.`);
  } finally {
    await browser.close();
    await new Promise(done => { server.httpServer.close(done); server.httpServer.closeAllConnections?.(); });
  }
  if (problems.length) {
    console.error(`${problems.length} things do not fit:\n${problems.sort().map(p => `  - ${p}`).join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log('Everything fits on phones and tablets.');
  }
}

main().catch(e => { console.error(`The check could not be finished. ${e.message}`); process.exitCode = 1; });
