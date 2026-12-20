#!/usr/bin/env node
/**
 * Release notes that say what changed, what each download is, and how each
 * one is (or is not) signed.
 *
 *   node scripts/release/notes.mjs --version 1.4.0 --dir release-assets \
 *        --signing signing.json [--android test-key] [--changelog CHANGELOG.md] --out notes.md
 *
 * `signing.json` maps platform keys (windows, macos, linux, android, ios) to
 * one line each, as measured by the build jobs. Nothing here is assumed: a
 * platform with no measured status is reported as "not recorded".
 */
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CHECKSUM_FILE, expectedAssets } from './artifacts.mjs';
import { parseVersion } from './version.mjs';

/** The section of a Keep-a-Changelog file for one version, without its heading. Null when absent. */
export function changelogSection(markdown, version) {
  const v = parseVersion(version).version;
  const lines = markdown.split(/\r?\n/);
  const isHeading = line => /^## /.test(line);
  const escaped = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const start = lines.findIndex(line => new RegExp(`^## \\[?v?${escaped}\\]?(\\s|$)`).test(line));
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (isHeading(lines[i])) { end = i; break; }
  }
  // Link-reference definitions at the foot of the file belong to no section.
  const body = lines.slice(start + 1, end).filter(line => !/^\[[^\]]+\]:\s+\S+$/.test(line));
  return body.join('\n').trim() || null;
}

const SIGNING_ROWS = [
  ['windows', 'Windows installer and portable program'],
  ['macos', 'macOS disk image and zip'],
  ['linux', 'Linux AppImage, .deb and .rpm'],
  ['android', 'Android APK'],
  ['ios', 'iOS simulator build'],
];

function formatSize(bytes) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function buildNotes({ version, changelog, signing = {}, dir, android }) {
  const v = parseVersion(version);
  const out = [];
  out.push(changelog ?? `_No entry for ${v.version} was found in CHANGELOG.md._`, '');

  out.push('## Downloads', '', '| Platform | File | What it is | Size |', '|---|---|---|---|');
  for (const asset of expectedAssets(v.version, { android })) {
    const file = dir ? join(dir, asset.name) : null;
    const size = file && existsSync(file) ? formatSize(statSync(file).size) : '';
    out.push(`| ${asset.platform} | \`${asset.name}\` | ${asset.label} | ${size} |`);
  }
  out.push('');

  out.push('## Signing status', '', 'Measured on the files in this release by the build that produced them.', '',
    '| Download | Status |', '|---|---|');
  for (const [key, label] of SIGNING_ROWS) {
    out.push(`| ${label} | ${String(signing[key] ?? '').trim() || 'not recorded'} |`);
  }
  out.push('| Web, ChromeOS and iOS web-app bundles | not applicable (static files) |', '');
  if (android === 'test-key') {
    out.push('> **Android:** the APK in this release is signed with a throwaway TEST key, because no release signing key '
      + 'was available and the person releasing chose to continue. It can be installed for testing, but it **cannot '
      + 'update an earlier install and no later release can update it** – it would have to be uninstalled first, '
      + 'which erases the records kept in the app. Do not use it for real records.', '');
  }

  out.push('## Check your download', '',
    `\`${CHECKSUM_FILE}\` lists the SHA-256 checksum of every file above.`, '',
    '```', '# Linux / macOS', `sha256sum -c ${CHECKSUM_FILE} --ignore-missing`, '',
    '# Windows (PowerShell): compare the output with the line for the file in the list',
    `Get-FileHash .\\Schola-Setup-${v.version}-x64.exe -Algorithm SHA256`, '```', '');
  out.push('**Before upgrading:** open *Data & Backup* in your current version if it has one, and make a backup. '
    + 'Schola keeps its records on your device only.');
  return `${out.join('\n')}\n`;
}

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

function main(argv) {
  const version = arg(argv, '--version');
  const out = arg(argv, '--out');
  if (!version || !out) { console.error('usage: notes.mjs --version <v> --out <file> [--dir <assets>] [--signing <json>] [--android test-key] [--changelog <file>]'); return 2; }
  const changelogFile = arg(argv, '--changelog') ?? 'CHANGELOG.md';
  const signingFile = arg(argv, '--signing');
  const changelog = existsSync(changelogFile) ? changelogSection(readFileSync(changelogFile, 'utf8'), version) : null;
  if (!changelog) console.error(`::warning::CHANGELOG.md has no section for ${version}; the release notes will say so.`);
  const signing = signingFile && existsSync(signingFile) ? JSON.parse(readFileSync(signingFile, 'utf8')) : {};
  writeFileSync(out, buildNotes({ version, changelog, signing, dir: arg(argv, '--dir'), android: arg(argv, '--android') }));
  console.log(`Wrote ${out}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (err) { console.error(`::error::${err.message}`); process.exitCode = 1; }
}
