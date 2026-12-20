'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { describe, it } = require('node:test');
const { pathToFileURL } = require('node:url');
const policy = require('./policy.cjs');

const appDir = path.resolve('/opt/Schola/resources/app.asar');
const app = { indexUrl: policy.appIndexUrl(appDir), devOrigin: null };
const index = pathToFileURL(path.join(appDir, 'dist', 'index.html')).href;

describe('desktop navigation policy', () => {
  it('recognises the app page and every route inside it', () => {
    assert.equal(app.indexUrl, index);
    assert.equal(policy.isAppUrl(index, app), true);
    assert.equal(policy.isAppUrl(`${index}#/register`, app), true);
    assert.equal(policy.isAppUrl(`${index}#/register?mode=paper`, app), true);
    assert.equal(policy.classifyTarget(`${index}#/register`, app), 'app');
    assert.equal(policy.allowNavigation(`${index}#/dashboard`, app), true);
  });

  it('refuses every other local file, even inside the app folder', () => {
    for (const href of [
      'file:///etc/passwd',
      'file:///C:/Windows/System32/drivers/etc/hosts',
      pathToFileURL(path.join(appDir, 'dist', 'assets', 'index.js')).href,
      pathToFileURL(path.join(appDir, 'electron', 'main.cjs')).href,
      pathToFileURL(path.join(appDir, 'dist', 'index.html.bak')).href,
      `file://otherhost${new URL(index).pathname}`,
    ]) {
      assert.equal(policy.isAppUrl(href, app), false, href);
      assert.equal(policy.classifyTarget(href, app), 'deny', href);
      assert.equal(policy.allowNavigation(href, app), false, href);
    }
  });

  it('hands web, mail, text and phone links to the system and nothing else', () => {
    assert.equal(policy.classifyTarget('https://example.org/class', app), 'external');
    assert.equal(policy.classifyTarget('mailto:someone@example.org?subject=Hello', app), 'external');
    assert.equal(policy.classifyTarget('sms:+15555550100', app), 'external');
    assert.equal(policy.classifyTarget('tel:+15555550100', app), 'external');
    for (const href of [
      'http://example.org/', 'javascript:alert(1)', 'data:text/html,<script>1</script>', 'blob:null/abc',
      'ms-msdt:/id', 'smb://server/share', 'vbscript:x', 'about:blank', 'chrome://settings', '', 'not a url',
    ]) {
      assert.equal(policy.classifyTarget(href, app), 'deny', href);
    }
  });

  it('never lets a window navigate away from the app, including to a web page', () => {
    for (const href of ['https://example.org/', 'http://localhost:5173/', 'mailto:a@example.org', 'file:///tmp/x.html']) {
      assert.equal(policy.allowNavigation(href, app), false, href);
    }
  });

  it('in development, treats only the dev server as the app', () => {
    const dev = { indexUrl: index, devOrigin: 'http://localhost:5173' };
    assert.equal(policy.isAppUrl('http://localhost:5173/#/register', dev), true);
    assert.equal(policy.isAppUrl('http://localhost:5174/', dev), false);
    assert.equal(policy.isAppUrl('file:///etc/passwd', dev), false);
  });
});

describe('desktop permission policy', () => {
  it('lets the app copy text to the clipboard', () => {
    assert.equal(policy.allowPermission('clipboard-sanitized-write', `${index}#/reminders`, app), true);
  });

  it('refuses camera, microphone, location, notifications and the rest', () => {
    for (const permission of [
      'media', 'geolocation', 'notifications', 'midi', 'midiSysex', 'pointerLock', 'fullscreen', 'openExternal',
      'clipboard-read', 'display-capture', 'hid', 'serial', 'usb', 'idle-detection', 'window-management', 'fileSystem',
    ]) {
      assert.equal(policy.allowPermission(permission, index, app), false, permission);
    }
  });

  it('refuses even an allowed permission to anything that is not the app page', () => {
    assert.equal(policy.allowPermission('clipboard-sanitized-write', 'https://example.org/', app), false);
    assert.equal(policy.allowPermission('clipboard-sanitized-write', 'file:///tmp/x.html', app), false);
    assert.equal(policy.allowPermission('clipboard-sanitized-write', '', app), false);
  });
});
