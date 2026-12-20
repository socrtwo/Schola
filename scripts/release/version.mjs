#!/usr/bin/env node
/**
 * One version, everywhere.
 *
 * package.json is the single source of truth. This script checks that the
 * lock file, the generated native projects and (for a release) the tag all
 * agree with it, and can rewrite them so that they do. Every operation is
 * idempotent: running it again with the same version changes nothing and
 * never fails with "version not changed".
 *
 *   node scripts/release/version.mjs check [--expect 1.4.0]
 *   node scripts/release/version.mjs stamp 1.4.1        package.json + package-lock.json (+ native projects if present)
 *   node scripts/release/version.mjs stamp-native       android/ and ios/ from package.json
 *   node scripts/release/version.mjs android-code       print the Android versionCode
 *   node scripts/release/version.mjs plan               decide what this CI run is (writes $GITHUB_OUTPUT)
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

/** Parse "1.4.0", "v1.4.0" or "1.5.0-rc.1". Throws on anything else. */
export function parseVersion(input) {
  const text = String(input ?? '').trim().replace(/^v/, '');
  const m = SEMVER.exec(text);
  if (!m) throw new Error(`"${input}" is not a version like 1.4.0 (optionally v1.4.0 or 1.5.0-rc.1).`);
  const [major, minor, patch] = [m[1], m[2], m[3]].map(Number);
  if ([m[1], m[2], m[3]].some(part => part.length > 1 && part.startsWith('0'))) {
    throw new Error(`"${input}" has a leading zero in a version number.`);
  }
  return { major, minor, patch, prerelease: m[4] ?? null, version: text, tag: `v${text}`, core: `${major}.${minor}.${patch}` };
}

/**
 * Android requires every update to carry a larger integer than the one it
 * replaces. Deriving it from the version makes it increase automatically:
 * 1.4.0 -> 1004000, 1.4.1 -> 1004001, 1.5.0 -> 1005000, 2.0.0 -> 2000000.
 * (Releases up to 1.3.5 were all built with versionCode 1.)
 */
export function androidVersionCode(input) {
  const v = typeof input === 'string' ? parseVersion(input) : input;
  if (v.minor > 999 || v.patch > 999) throw new Error(`Minor and patch numbers must be below 1000 to form an Android versionCode (got ${v.version}).`);
  if (v.major < 1 || v.major > 2000) throw new Error(`Major version must be between 1 and 2000 to form an Android versionCode (got ${v.version}).`);
  return v.major * 1_000_000 + v.minor * 1_000 + v.patch;
}

const readJson = file => JSON.parse(readFileSync(file, 'utf8'));
const paths = root => ({
  pkg: join(root, 'package.json'),
  lock: join(root, 'package-lock.json'),
  gradle: join(root, 'android', 'app', 'build.gradle'),
  pbxproj: join(root, 'ios', 'App', 'App.xcodeproj', 'project.pbxproj'),
});

/** Every place a version is recorded, as found on disk. Missing files are reported as null. */
export function readVersions(root) {
  const p = paths(root);
  const out = { packageJson: readJson(p.pkg).version ?? null, lockRoot: null, lockPackage: null, android: null, ios: null };
  if (existsSync(p.lock)) {
    const lock = readJson(p.lock);
    out.lockRoot = lock.version ?? null;
    out.lockPackage = lock.packages?.['']?.version ?? null;
  }
  if (existsSync(p.gradle)) {
    const text = readFileSync(p.gradle, 'utf8');
    const code = /^\s*versionCode\s+(\d+)\s*$/m.exec(text);
    const name = /^\s*versionName\s+"([^"]*)"\s*$/m.exec(text);
    out.android = { versionCode: code ? Number(code[1]) : null, versionName: name ? name[1] : null };
  }
  if (existsSync(p.pbxproj)) {
    const text = readFileSync(p.pbxproj, 'utf8');
    const all = (re) => [...new Set([...text.matchAll(re)].map(m => m[1].trim().replace(/^"|"$/g, '')))];
    out.ios = { marketingVersions: all(/MARKETING_VERSION = ([^;]+);/g), buildNumbers: all(/CURRENT_PROJECT_VERSION = ([^;]+);/g) };
  }
  return out;
}

/** Problems found, as sentences. Empty when everything agrees. */
export function check(root, expected) {
  const problems = [];
  const found = readVersions(root);
  let v;
  try { v = parseVersion(found.packageJson); }
  catch (err) { return [`package.json: ${err.message}`]; }

  if (expected !== undefined && expected !== null && expected !== '') {
    let want;
    try { want = parseVersion(expected); }
    catch (err) { return [err.message]; }
    if (want.version !== v.version) {
      problems.push(`The release is ${want.version} but package.json says ${v.version}. `
        + `Run "npm run version:stamp -- ${want.version}", commit the result, and release from that commit.`);
    }
  }
  if (found.lockRoot === null) problems.push('package-lock.json is missing.');
  else {
    if (found.lockRoot !== v.version) problems.push(`package-lock.json says ${found.lockRoot}; package.json says ${v.version}.`);
    if (found.lockPackage !== v.version) problems.push(`package-lock.json (root package entry) says ${found.lockPackage}; package.json says ${v.version}.`);
  }
  if (found.android) {
    const code = androidVersionCode(v);
    if (found.android.versionCode !== code) problems.push(`Android versionCode is ${found.android.versionCode}; it should be ${code} for ${v.version}.`);
    if (found.android.versionName !== v.version) problems.push(`Android versionName is "${found.android.versionName}"; it should be "${v.version}".`);
  }
  if (found.ios) {
    const code = String(androidVersionCode(v));
    if (found.ios.marketingVersions.length !== 1 || found.ios.marketingVersions[0] !== v.core) {
      problems.push(`iOS MARKETING_VERSION is ${JSON.stringify(found.ios.marketingVersions)}; it should be ${v.core}.`);
    }
    if (found.ios.buildNumbers.length !== 1 || found.ios.buildNumbers[0] !== code) {
      problems.push(`iOS CURRENT_PROJECT_VERSION is ${JSON.stringify(found.ios.buildNumbers)}; it should be ${code}.`);
    }
  }
  return problems;
}

function writeIfChanged(file, next, changed) {
  if (readFileSync(file, 'utf8') === next) return;
  writeFileSync(file, next);
  changed.push(file);
}

/** Replace exactly the first match of `re`; complain if the file does not have the expected line. */
function replaceOnce(text, re, replacement, what, file) {
  if (!re.test(text)) throw new Error(`${file}: could not find ${what}. The project template may have changed; update scripts/release/version.mjs.`);
  return text.replace(re, replacement);
}

/** Write the version into the generated Android and iOS projects, if they exist. Returns the files changed. */
export function stampNative(root, version = readJson(paths(root).pkg).version) {
  const v = parseVersion(version);
  const code = androidVersionCode(v);
  const p = paths(root);
  const changed = [];
  if (existsSync(p.gradle)) {
    let text = readFileSync(p.gradle, 'utf8');
    text = replaceOnce(text, /^(\s*versionCode\s+)\d+(\s*)$/m, `$1${code}$2`, 'the versionCode line', p.gradle);
    text = replaceOnce(text, /^(\s*versionName\s+)"[^"]*"(\s*)$/m, `$1"${v.version}"$2`, 'the versionName line', p.gradle);
    writeIfChanged(p.gradle, text, changed);
  }
  if (existsSync(p.pbxproj)) {
    let text = readFileSync(p.pbxproj, 'utf8');
    if (!/MARKETING_VERSION = [^;]+;/.test(text) || !/CURRENT_PROJECT_VERSION = [^;]+;/.test(text)) {
      throw new Error(`${p.pbxproj}: could not find MARKETING_VERSION / CURRENT_PROJECT_VERSION. The project template may have changed; update scripts/release/version.mjs.`);
    }
    text = text.replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${v.core};`)
      .replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${code};`);
    writeIfChanged(p.pbxproj, text, changed);
  }
  return changed;
}

/** Set the version in package.json and package-lock.json (and native projects, if generated). Idempotent. */
export function stamp(root, version) {
  const v = parseVersion(version);
  const p = paths(root);
  const changed = [];
  const rewrite = (file, edit) => {
    const before = readFileSync(file, 'utf8');
    const json = JSON.parse(before);
    edit(json);
    const eol = before.includes('\r\n') ? '\r\n' : '\n';
    const after = `${JSON.stringify(json, null, 2)}\n`.replace(/\n/g, eol);
    if (after !== before) { writeFileSync(file, after); changed.push(file); }
  };
  rewrite(p.pkg, json => { json.version = v.version; });
  if (existsSync(p.lock)) {
    rewrite(p.lock, json => {
      json.version = v.version;
      if (json.packages?.['']) json.packages[''].version = v.version;
    });
  }
  changed.push(...stampNative(root, v.version));
  return changed;
}

/**
 * Decide what a CI run is building.
 *  - a pushed tag vX.Y.Z, or a manual run given a version  -> a release of exactly that version
 *  - anything else (pull request, push to main, manual run with no version) -> a validation build
 * A release never re-stamps files in CI: the tag must match what is committed.
 */
export function plan(env, packageVersion) {
  const pkg = parseVersion(packageVersion);
  const input = (env.INPUT_VERSION ?? '').trim();
  const isTag = env.GITHUB_REF_TYPE === 'tag' || (env.GITHUB_REF ?? '').startsWith('refs/tags/');
  let wanted = null;
  if (isTag) wanted = parseVersion(env.GITHUB_REF_NAME ?? (env.GITHUB_REF ?? '').replace('refs/tags/', ''));
  if (input) {
    const fromInput = parseVersion(input);
    if (wanted && wanted.version !== fromInput.version) {
      throw new Error(`This run was started on tag ${wanted.tag} but asked to release ${fromInput.version}. Use one or the other.`);
    }
    wanted = fromInput;
  }
  if (wanted && wanted.version !== pkg.version) {
    throw new Error(`The release is ${wanted.version} but package.json says ${pkg.version}. `
      + `Run "npm run version:stamp -- ${wanted.version}", commit the result, and release from that commit.`);
  }
  const v = wanted ?? pkg;
  return {
    version: v.version,
    tag: v.tag,
    release: wanted !== null,
    prerelease: v.prerelease !== null,
    android_version_code: androidVersionCode(v),
    ios_version: v.core,
  };
}

function writeOutputs(values) {
  const lines = Object.entries(values).map(([k, val]) => `${k}=${val}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
  console.log(lines.join('\n'));
}

function main(argv) {
  const [command, ...rest] = argv;
  const root = resolve(process.env.SCHOLA_ROOT ?? process.cwd());
  switch (command) {
    case 'check': {
      const i = rest.indexOf('--expect');
      const expected = i >= 0 ? rest[i + 1] : undefined;
      const problems = check(root, expected);
      if (problems.length) {
        for (const p of problems) console.error(`::error::${p}`);
        return 1;
      }
      const v = parseVersion(readJson(paths(root).pkg).version);
      console.log(`Version ${v.version} is consistent (Android versionCode ${androidVersionCode(v)}).`);
      return 0;
    }
    case 'stamp': {
      if (!rest[0]) { console.error('usage: version.mjs stamp <version>'); return 2; }
      const changed = stamp(root, rest[0]);
      console.log(changed.length ? `Updated:\n${changed.map(f => `  ${f}`).join('\n')}` : `Already at ${parseVersion(rest[0]).version}; nothing to change.`);
      return 0;
    }
    case 'stamp-native': {
      const changed = stampNative(root);
      console.log(changed.length ? `Updated:\n${changed.map(f => `  ${f}`).join('\n')}` : 'Native projects already carry this version (or are not generated).');
      return 0;
    }
    case 'android-code':
      console.log(androidVersionCode(readJson(paths(root).pkg).version));
      return 0;
    case 'plan': {
      const result = plan(process.env, readJson(paths(root).pkg).version);
      const problems = check(root, result.version);
      if (problems.length) {
        for (const p of problems) console.error(`::error::${p}`);
        return 1;
      }
      writeOutputs(result);
      return 0;
    }
    default:
      console.error('usage: version.mjs check [--expect <version>] | stamp <version> | stamp-native | android-code | plan');
      return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (err) { console.error(`::error::${err.message}`); process.exitCode = 1; }
}
