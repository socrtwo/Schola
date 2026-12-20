#!/usr/bin/env node
/**
 * What a complete Schola release contains, and proof that a folder holds it.
 *
 *   node scripts/release/artifacts.mjs verify --dir release-assets --version 1.4.0 [--android test-key]
 *   node scripts/release/artifacts.mjs checksums --dir release-assets
 *   node scripts/release/artifacts.mjs list --version 1.4.0
 *
 * `verify` fails when a file is missing, empty, of the wrong kind, or when
 * something unexpected is present, so an incomplete release cannot go out.
 */
import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseVersion } from './version.mjs';

export const CHECKSUM_FILE = 'SHA256SUMS.txt';

const KB = 1024;
const MB = 1024 * KB;

/**
 * Android variants:
 *  - 'release': signed with the stable release key (normal).
 *  - 'test-key': the same production build, signed with a throwaway key
 *               because the release key was not available and the person
 *               releasing explicitly chose to continue. It is named so nobody
 *               can mistake it for the real thing: it cannot update an
 *               earlier install, and no later release can update it.
 * There is no debug variant: a debug build is never shipped.
 */
export const ANDROID_VARIANTS = ['release', 'test-key'];

function androidVariant(variant = 'release') {
  if (!ANDROID_VARIANTS.includes(variant)) throw new Error(`Unknown Android variant "${variant}". Use one of: ${ANDROID_VARIANTS.join(', ')}.`);
  return variant;
}

export function androidAssetName(version, variant = 'release') {
  return androidVariant(variant) === 'test-key' ? `Schola-${version}-android-TEST-KEY-not-for-upgrade.apk` : `Schola-${version}-android.apk`;
}

/** Every file a release must contain. `kind` selects the content check. */
export function expectedAssets(version, opts = {}) {
  const v = parseVersion(version).version;
  return [
    { name: `Schola-Setup-${v}-x64.exe`, platform: 'Windows', label: 'Installer (64-bit)', kind: 'exe', minBytes: 30 * MB },
    { name: `Schola-Portable-${v}-x64.exe`, platform: 'Windows', label: 'Portable, no install (64-bit)', kind: 'exe', minBytes: 30 * MB },
    { name: `Schola-${v}-universal.dmg`, platform: 'macOS', label: 'Disk image (Apple silicon and Intel)', kind: 'dmg', minBytes: 60 * MB },
    { name: `Schola-${v}-universal-mac.zip`, platform: 'macOS', label: 'Zipped app (Apple silicon and Intel)', kind: 'zip', minBytes: 60 * MB },
    { name: `Schola-${v}-x86_64.AppImage`, platform: 'Linux', label: 'AppImage (any distribution)', kind: 'elf', minBytes: 30 * MB },
    { name: `schola_${v}_amd64.deb`, platform: 'Linux', label: 'Debian / Ubuntu package', kind: 'deb', minBytes: 30 * MB },
    { name: `schola-${v}.x86_64.rpm`, platform: 'Linux', label: 'Fedora / RHEL / openSUSE package', kind: 'rpm', minBytes: 30 * MB },
    { name: androidAssetName(v, opts.android), platform: 'Android', label: androidVariant(opts.android) === 'test-key' ? 'TEST-KEY build (cannot update or be updated)' : 'APK', kind: 'zip', minBytes: 1 * MB },
    { name: `Schola-${v}-ios-simulator.zip`, platform: 'iOS', label: 'Simulator build (for developers; not installable on a phone)', kind: 'zip', minBytes: 200 * KB },
    { name: `Schola-${v}-web.zip`, platform: 'Web', label: 'Web app (PWA) for self-hosting', kind: 'webzip', minBytes: 100 * KB },
    { name: `Schola-${v}-chromeos.zip`, platform: 'ChromeOS', label: 'Web app bundle with ChromeOS instructions', kind: 'webzip', minBytes: 100 * KB },
    { name: `Schola-${v}-ios-pwa.zip`, platform: 'iOS / iPadOS', label: 'Web app bundle with Add-to-Home-Screen instructions', kind: 'webzip', minBytes: 100 * KB },
  ];
}

function head(file, bytes) {
  const fd = openSync(file, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    const n = readSync(fd, buf, 0, bytes, 0);
    return buf.subarray(0, n);
  } finally { closeSync(fd); }
}

/** File names stored in a zip, read from its central directory (no dependencies, no extraction). */
export function zipEntryNames(file) {
  const data = readFileSync(file);
  // End-of-central-directory record: signature 0x06054b50, searched from the end.
  let eocd = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 65535); i--) {
    if (data.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip archive (no end-of-central-directory record)');
  const count = data.readUInt16LE(eocd + 10);
  let offset = data.readUInt32LE(eocd + 16);
  const names = [];
  for (let i = 0; i < count; i++) {
    if (offset + 46 > data.length || data.readUInt32LE(offset) !== 0x02014b50) throw new Error('zip central directory is damaged');
    const nameLen = data.readUInt16LE(offset + 28);
    const extraLen = data.readUInt16LE(offset + 30);
    const commentLen = data.readUInt16LE(offset + 32);
    names.push(data.toString('utf8', offset + 46, offset + 46 + nameLen));
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

const startsWith = (buf, bytes) => bytes.every((b, i) => buf[i] === b);

/** Returns null when the file looks like what its name claims, else a reason. */
export function contentProblem(file, kind) {
  const h = head(file, 8);
  switch (kind) {
    case 'exe':
      return startsWith(h, [0x4d, 0x5a]) ? null : 'is not a Windows program (missing MZ header)';
    case 'elf':
      return startsWith(h, [0x7f, 0x45, 0x4c, 0x46]) ? null : 'is not a Linux program (missing ELF header)';
    case 'deb':
      return h.toString('latin1', 0, 7) === '!<arch>' ? null : 'is not a Debian package';
    case 'rpm':
      if (!startsWith(h, [0xed, 0xab, 0xee, 0xdb])) return 'is not an RPM package';
      // Lead major version 3 = RPM v4 package format, installable by rpm 4.x and newer.
      return h[4] === 3 ? null : `uses RPM package format lead version ${h[4]}, expected 3 (older rpm releases may refuse it)`;
    case 'zip':
      return startsWith(h, [0x50, 0x4b, 0x03, 0x04]) ? null : 'is not a zip archive';
    case 'webzip': {
      if (!startsWith(h, [0x50, 0x4b, 0x03, 0x04])) return 'is not a zip archive';
      let names;
      try { names = zipEntryNames(file); } catch (err) { return err.message; }
      for (const need of ['index.html', 'manifest.webmanifest', 'sw.js']) {
        if (!names.includes(need)) return `does not contain ${need} at its top level`;
      }
      if (!names.some(n => /^assets\/.+\.js$/.test(n))) return 'does not contain the application script (assets/*.js)';
      return null;
    }
    case 'dmg':
      return null; // Compressed disk images have no fixed leading signature; size is checked instead.
    default:
      return `has unknown kind "${kind}"`;
  }
}

/** Compare a folder with the expected list. Returns { ok, problems, files }. */
export function verify(dir, version, opts = {}) {
  const problems = [];
  if (!existsSync(dir)) return { ok: false, problems: [`Folder ${dir} does not exist.`], files: [] };
  const expected = expectedAssets(version, opts);
  const present = new Set(readdirSync(dir).filter(name => statSync(join(dir, name)).isFile()));
  const files = [];
  for (const asset of expected) {
    const file = join(dir, asset.name);
    if (!present.has(asset.name)) { problems.push(`Missing: ${asset.name} (${asset.platform}).`); continue; }
    present.delete(asset.name);
    const size = statSync(file).size;
    if (size < asset.minBytes) {
      problems.push(`${asset.name} is only ${size} bytes; a real one is at least ${asset.minBytes}. The build probably failed part-way.`);
      continue;
    }
    const wrong = contentProblem(file, asset.kind);
    if (wrong) { problems.push(`${asset.name} ${wrong}.`); continue; }
    files.push({ ...asset, size });
  }
  present.delete(CHECKSUM_FILE);
  for (const extra of [...present].sort()) {
    problems.push(`Unexpected file: ${extra}. Only the ${expected.length} release files belong in a release.`);
  }
  return { ok: problems.length === 0, problems, files };
}

export function sha256File(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/** Write SHA256SUMS.txt in the format `sha256sum -c` understands. Returns its text. */
export function writeChecksums(dir) {
  const names = readdirSync(dir).filter(name => name !== CHECKSUM_FILE && statSync(join(dir, name)).isFile()).sort();
  if (names.length === 0) throw new Error(`No files to checksum in ${dir}.`);
  const text = `${names.map(name => `${sha256File(join(dir, name))}  ${name}`).join('\n')}\n`;
  writeFileSync(join(dir, CHECKSUM_FILE), text);
  return text;
}

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

function main(argv) {
  const [command, ...rest] = argv;
  if (command === 'list') {
    for (const a of expectedAssets(arg(rest, '--version'), { android: arg(rest, '--android') })) console.log(a.name);
    return 0;
  }
  if (command === 'verify') {
    const result = verify(arg(rest, '--dir'), arg(rest, '--version'), { android: arg(rest, '--android') });
    for (const f of result.files) console.log(`ok  ${String(f.size).padStart(11)}  ${f.name}`);
    for (const p of result.problems) console.error(`::error::${p}`);
    if (!result.ok) { console.error(`Release is INCOMPLETE: ${result.problems.length} problem(s).`); return 1; }
    console.log(`All ${result.files.length} release files are present and look right.`);
    return 0;
  }
  if (command === 'checksums') {
    process.stdout.write(writeChecksums(arg(rest, '--dir')));
    return 0;
  }
  console.error('usage: artifacts.mjs verify --dir <folder> --version <v> [--android test-key] | checksums --dir <folder> | list --version <v>');
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (err) { console.error(`::error::${err.message}`); process.exitCode = 1; }
}
