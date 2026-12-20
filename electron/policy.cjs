'use strict';

/**
 * Navigation and permission rules for the desktop app, kept free of Electron
 * imports so they can be unit-tested with plain Node.
 *
 * The app is a set of local files. It never needs to load a remote page, and
 * it never needs the camera, microphone, location or notifications. Anything
 * outside the short lists below is refused.
 */

const path = require('node:path');
const { pathToFileURL } = require('node:url');

/** Links the app may hand to the operating system (mail program, phone, web browser). */
const EXTERNAL_SCHEMES = new Set(['https:', 'mailto:', 'sms:', 'tel:']);

/**
 * Browser permissions the app's own pages may use. Copy buttons write text to
 * the clipboard; nothing else is needed.
 */
const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write']);

/** file:// address of the app's single page. */
function appIndexUrl(appDir) {
  return pathToFileURL(path.join(appDir, 'dist', 'index.html')).href;
}

function parse(href) {
  try { return new URL(String(href)); } catch { return null; }
}

/**
 * True only for the app's own page (any #/route within it).
 * @param {string} href        address being opened
 * @param {{ indexUrl: string, devOrigin?: string | null }} app
 */
function isAppUrl(href, app) {
  const target = parse(href);
  if (!target) return false;
  if (app.devOrigin) return target.origin === app.devOrigin;
  const index = parse(app.indexUrl);
  if (!index) return false;
  return target.protocol === 'file:' && target.host === index.host && target.pathname === index.pathname;
}

/**
 * What to do with a link that asks for a new window (target="_blank", window.open):
 *  - 'app'      the app's own page: open it in another app window
 *  - 'external' a web, mail, text-message or phone link: pass it to the system
 *  - 'deny'     anything else (other local files, http, javascript:, custom schemes)
 */
function classifyTarget(href, app) {
  if (isAppUrl(href, app)) return 'app';
  const target = parse(href);
  if (!target) return 'deny';
  return EXTERNAL_SCHEMES.has(target.protocol) ? 'external' : 'deny';
}

/** Whether an in-window navigation may proceed. Only the app's own page may be loaded. */
function allowNavigation(href, app) {
  return isAppUrl(href, app);
}

/** Whether a page may be granted a browser permission. */
function allowPermission(permission, requestingUrl, app) {
  return ALLOWED_PERMISSIONS.has(permission) && isAppUrl(requestingUrl, app);
}

module.exports = {
  ALLOWED_PERMISSIONS, EXTERNAL_SCHEMES, allowNavigation, allowPermission, appIndexUrl, classifyTarget, isAppUrl,
};
