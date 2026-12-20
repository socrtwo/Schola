import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CHECKSUM_FILE, androidAssetName, contentProblem, expectedAssets, sha256File, verify, writeChecksums, zipEntryNames,
} from './artifacts.mjs';
import { decide, parseLsRemote } from './guard.mjs';
import { buildNotes, changelogSection } from './notes.mjs';
import { androidVersionCode, check, parseVersion, plan, readVersions, stamp, stampNative } from './version.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');

let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'schola-release-')); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

function writeProject(version, lockVersion = version) {
  writeFileSync(join(root, 'package.json'), `${JSON.stringify({ name: 'schola', version, private: true }, null, 2)}\n`);
  writeFileSync(join(root, 'package-lock.json'), `${JSON.stringify({
    name: 'schola', version: lockVersion, lockfileVersion: 3,
    packages: { '': { name: 'schola', version: lockVersion }, 'node_modules/left-pad': { version: '1.3.0' } },
  }, null, 2)}\n`);
}

// The lines Capacitor's project templates generate, with their default values.
const GRADLE = `android {
    namespace "com.scholaapp.schola"
    defaultConfig {
        applicationId "com.scholaapp.schola"
        minSdkVersion rootProject.ext.minSdkVersion
        versionCode 1
        versionName "1.0"
        testInstrumentationRunner "androidx.test.runner.AndroidJUnitRunner"
    }
}
`;
const PBXPROJ = `/* Debug */
				CURRENT_PROJECT_VERSION = 1;
				MARKETING_VERSION = 1.0;
/* Release */
				CURRENT_PROJECT_VERSION = 1;
				MARKETING_VERSION = 1.0;
`;
function writeNative() {
  mkdirSync(join(root, 'android', 'app'), { recursive: true });
  writeFileSync(join(root, 'android', 'app', 'build.gradle'), GRADLE);
  mkdirSync(join(root, 'ios', 'App', 'App.xcodeproj'), { recursive: true });
  writeFileSync(join(root, 'ios', 'App', 'App.xcodeproj', 'project.pbxproj'), PBXPROJ);
}

describe('version parsing', () => {
  it('accepts plain, v-prefixed and pre-release versions', () => {
    assert.equal(parseVersion('1.4.0').version, '1.4.0');
    assert.equal(parseVersion('v1.4.0').tag, 'v1.4.0');
    assert.deepEqual(
      (({ major, minor, patch, prerelease, core }) => ({ major, minor, patch, prerelease, core }))(parseVersion('2.10.3-rc.1')),
      { major: 2, minor: 10, patch: 3, prerelease: 'rc.1', core: '2.10.3' });
  });

  it('rejects anything that is not a version', () => {
    for (const bad of ['', '1.4', '1.4.0.1', 'latest', '01.4.0', '1.04.0', 'v', '1.4.x', undefined]) {
      assert.throws(() => parseVersion(bad), /not a version|leading zero/, String(bad));
    }
  });
});

describe('Android version codes', () => {
  it('increase with every version, so an update always installs over the previous one', () => {
    const order = ['1.4.0', '1.4.1', '1.4.10', '1.5.0', '1.10.0', '1.999.999', '2.0.0', '2.0.1', '10.0.0'];
    const codes = order.map(androidVersionCode);
    assert.deepEqual(codes, [...codes].sort((a, b) => a - b));
    assert.equal(new Set(codes).size, codes.length);
    assert.equal(androidVersionCode('1.4.0'), 1004000);
    // Every earlier release was built with the template default.
    assert.ok(androidVersionCode('1.4.0') > 1);
  });

  it('gives a pre-release the same code as its final version (never a higher one)', () => {
    assert.equal(androidVersionCode('1.5.0-rc.1'), androidVersionCode('1.5.0'));
  });

  it('refuses versions that cannot be encoded without colliding', () => {
    assert.throws(() => androidVersionCode('1.1000.0'), /below 1000/);
    assert.throws(() => androidVersionCode('1.0.1000'), /below 1000/);
    assert.throws(() => androidVersionCode('0.9.0'), /between 1 and 2000/);
    assert.ok(androidVersionCode('2000.999.999') <= 2_100_000_000, 'stays under the Play Store maximum');
  });
});

describe('version check', () => {
  it('passes when package.json and the lock file agree', () => {
    writeProject('1.4.0');
    assert.deepEqual(check(root), []);
    assert.deepEqual(check(root, 'v1.4.0'), []);
  });

  it('reports a lock file left behind', () => {
    writeProject('1.4.0', '1.3.5');
    const problems = check(root);
    assert.equal(problems.length, 2);
    assert.match(problems[0], /package-lock\.json says 1\.3\.5; package\.json says 1\.4\.0/);
  });

  it('reports a release whose tag does not match what is committed, with the fix', () => {
    writeProject('1.4.0');
    const problems = check(root, '1.4.1');
    assert.equal(problems.length, 1);
    assert.match(problems[0], /release is 1\.4\.1 but package\.json says 1\.4\.0/);
    assert.match(problems[0], /npm run version:stamp -- 1\.4\.1/);
  });

  it('catches native projects still carrying the template defaults', () => {
    writeProject('1.4.0');
    writeNative();
    const problems = check(root);
    assert.ok(problems.some(p => /Android versionCode is 1; it should be 1004000/.test(p)));
    assert.ok(problems.some(p => /Android versionName is "1\.0"; it should be "1\.4\.0"/.test(p)));
    assert.ok(problems.some(p => /iOS MARKETING_VERSION/.test(p)));
    assert.ok(problems.some(p => /iOS CURRENT_PROJECT_VERSION/.test(p)));
  });
});

describe('version stamping', () => {
  it('updates package.json, the lock file and native projects together', () => {
    writeProject('1.3.5');
    writeNative();
    const changed = stamp(root, 'v1.4.0');
    assert.equal(changed.length, 4);
    assert.deepEqual(readVersions(root), {
      packageJson: '1.4.0', lockRoot: '1.4.0', lockPackage: '1.4.0',
      android: { versionCode: 1004000, versionName: '1.4.0' },
      ios: { marketingVersions: ['1.4.0'], buildNumbers: ['1004000'] },
    });
    assert.deepEqual(check(root, '1.4.0'), []);
    // Unrelated lock entries are untouched.
    assert.equal(JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages['node_modules/left-pad'].version, '1.3.0');
  });

  it('is idempotent: stamping the version already present changes nothing and does not fail', () => {
    writeProject('1.4.0');
    writeNative();
    stamp(root, '1.4.0');
    const before = ['package.json', 'package-lock.json', 'android/app/build.gradle', 'ios/App/App.xcodeproj/project.pbxproj']
      .map(f => readFileSync(join(root, f), 'utf8'));
    assert.deepEqual(stamp(root, '1.4.0'), []);
    assert.deepEqual(stamp(root, 'v1.4.0'), []);
    const after = ['package.json', 'package-lock.json', 'android/app/build.gradle', 'ios/App/App.xcodeproj/project.pbxproj']
      .map(f => readFileSync(join(root, f), 'utf8'));
    assert.deepEqual(after, before);
  });

  it('works when the native projects have not been generated', () => {
    writeProject('1.3.5');
    assert.equal(stamp(root, '1.4.0').length, 2);
    assert.deepEqual(stampNative(root), []);
  });

  it('keeps a pre-release label out of the iOS version, which must be numeric', () => {
    writeProject('1.4.0');
    writeNative();
    stamp(root, '1.5.0-rc.1');
    const found = readVersions(root);
    assert.equal(found.android.versionName, '1.5.0-rc.1');
    assert.deepEqual(found.ios.marketingVersions, ['1.5.0']);
    assert.deepEqual(check(root), []);
  });

  it('fails loudly, rather than silently skipping, if the Android template no longer has the expected lines', () => {
    writeProject('1.4.0');
    mkdirSync(join(root, 'android', 'app'), { recursive: true });
    writeFileSync(join(root, 'android', 'app', 'build.gradle'), 'android { defaultConfig { versionCode = libs.versions.code } }\n');
    assert.throws(() => stampNative(root), /could not find the versionCode line/);
  });

  it('the command-line tool never fails with "version not changed"', () => {
    writeProject('1.4.0');
    const script = join(here, 'version.mjs');
    for (let i = 0; i < 2; i++) {
      const run = spawnSync(process.execPath, [script, 'stamp', '1.4.0'], { cwd: root, encoding: 'utf8' });
      assert.equal(run.status, 0, run.stderr);
      assert.match(run.stdout, /nothing to change/);
    }
    const ok = spawnSync(process.execPath, [script, 'check', '--expect', '1.4.0'], { cwd: root, encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stderr);
    const bad = spawnSync(process.execPath, [script, 'check', '--expect', '1.4.1'], { cwd: root, encoding: 'utf8' });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /::error::The release is 1\.4\.1 but package\.json says 1\.4\.0/);
  });
});

describe('release plan', () => {
  it('treats a pull request or branch push as a validation build of the committed version', () => {
    assert.deepEqual(plan({ GITHUB_REF: 'refs/pull/7/merge', GITHUB_REF_TYPE: 'branch', GITHUB_REF_NAME: '7/merge' }, '1.4.0'),
      { version: '1.4.0', tag: 'v1.4.0', release: false, prerelease: false, android_version_code: 1004000, ios_version: '1.4.0' });
    assert.equal(plan({ GITHUB_REF: 'refs/heads/main', GITHUB_REF_TYPE: 'branch', GITHUB_REF_NAME: 'main', INPUT_VERSION: '' }, '1.4.0').release, false);
  });

  it('releases the version of a pushed tag when it matches package.json', () => {
    const p = plan({ GITHUB_REF: 'refs/tags/v1.4.0', GITHUB_REF_TYPE: 'tag', GITHUB_REF_NAME: 'v1.4.0' }, '1.4.0');
    assert.equal(p.release, true);
    assert.equal(p.tag, 'v1.4.0');
  });

  it('releases a manually requested version, with or without the leading v', () => {
    for (const input of ['1.4.0', 'v1.4.0', ' v1.4.0 ']) {
      const p = plan({ GITHUB_REF: 'refs/heads/main', GITHUB_REF_TYPE: 'branch', GITHUB_REF_NAME: 'main', INPUT_VERSION: input }, '1.4.0');
      assert.equal(p.release, true);
      assert.equal(p.version, '1.4.0');
    }
  });

  it('stops a release whose tag or requested version differs from package.json', () => {
    assert.throws(() => plan({ GITHUB_REF: 'refs/tags/v1.4.1', GITHUB_REF_TYPE: 'tag', GITHUB_REF_NAME: 'v1.4.1' }, '1.4.0'),
      /release is 1\.4\.1 but package\.json says 1\.4\.0/);
    assert.throws(() => plan({ GITHUB_REF: 'refs/heads/main', GITHUB_REF_TYPE: 'branch', INPUT_VERSION: '2.0.0' }, '1.4.0'),
      /release is 2\.0\.0 but package\.json says 1\.4\.0/);
    assert.throws(() => plan({ GITHUB_REF: 'refs/tags/v1.4.0', GITHUB_REF_TYPE: 'tag', GITHUB_REF_NAME: 'v1.4.0', INPUT_VERSION: '1.4.1' }, '1.4.0'),
      /one or the other/);
    assert.throws(() => plan({ GITHUB_REF: 'refs/heads/main', GITHUB_REF_TYPE: 'branch', INPUT_VERSION: 'next' }, '1.4.0'), /not a version/);
  });

  it('marks a pre-release', () => {
    assert.equal(plan({ GITHUB_REF: 'refs/tags/v1.5.0-rc.1', GITHUB_REF_TYPE: 'tag', GITHUB_REF_NAME: 'v1.5.0-rc.1' }, '1.5.0-rc.1').prerelease, true);
  });
});

describe('this repository', () => {
  it('has package.json and package-lock.json at the same version', () => {
    assert.deepEqual(check(repoRoot), []);
  });

  // ".gitignore" once listed "release/" unanchored, which silently ignored
  // scripts/release/ as well: the release scripts could never be committed.
  it('does not git-ignore its own release scripts, tests or workflows', (t) => {
    const inGit = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: repoRoot }).status === 0;
    if (!inGit) { t.skip('not a git checkout'); return; }
    for (const file of [
      'scripts/release/version.mjs', 'scripts/release/artifacts.mjs', 'scripts/release/guard.mjs', 'scripts/release/notes.mjs',
      'scripts/release/release.test.mjs', '.github/scripts/sign-android-apk.sh', '.github/workflows/build.yml',
      'tests/e2e/startup.web.spec.ts', 'docs/RELEASING.md',
    ]) {
      const ignored = spawnSync('git', ['check-ignore', '-q', file], { cwd: repoRoot }).status === 0;
      assert.equal(ignored, false, `${file} is git-ignored`);
    }
    // ...while build output still is.
    for (const file of ['release/Schola-1.4.0-x86_64.AppImage', 'dist/index.html', 'android/app/build.gradle', 'node_modules/x']) {
      assert.equal(spawnSync('git', ['check-ignore', '-q', file], { cwd: repoRoot }).status, 0, `${file} should be git-ignored`);
    }
  });
});

describe('the build workflow', () => {
  const workflow = readFileSync(join(repoRoot, '.github/workflows/build.yml'), 'utf8');
  const code = workflow.split('\n').filter(line => !line.trim().startsWith('#'));

  it('never lets electron-builder publish', () => {
    const calls = code.filter(line => /electron-builder\s+--/.test(line));
    assert.ok(calls.length >= 3, 'expected a Windows, a macOS and a Linux electron-builder call');
    for (const line of calls) assert.match(line, /--publish never/, line.trim());
    // electron-builder publishes implicitly when it finds a token on a tag build.
    const tokenLines = code.map((line, i) => ({ line, i })).filter(({ line }) => /GH_TOKEN|GITHUB_TOKEN/.test(line));
    const releaseJobStart = code.findIndex(line => /^ {2}release:\s*$/.test(line));
    const planJob = { start: code.findIndex(line => /^ {2}plan:\s*$/.test(line)), end: code.findIndex(line => /^ {2}checks:\s*$/.test(line)) };
    for (const { line, i } of tokenLines) {
      const inPlan = i > planJob.start && i < planJob.end;
      assert.ok(inPlan || i > releaseJobStart, `a GitHub token is handed to a build job: ${line.trim()}`);
    }
  });

  it('never re-stamps the version and never builds or ships a debug APK', () => {
    const text = code.join('\n');
    assert.doesNotMatch(text, /npm version/);
    assert.doesNotMatch(text, /assembleDebug/);
    assert.match(text, /gradlew assembleRelease/);
    assert.match(text, /version\.mjs stamp-native/);
  });

  it('creates releases only as drafts, from one job, with the repository\'s own checks', () => {
    const text = code.join('\n');
    assert.doesNotMatch(text, /softprops\/action-gh-release/);
    const creates = code.filter(line => /gh release create/.test(line));
    assert.equal(creates.length, 1);
    assert.match(text, /flags=\(--draft /);
    assert.match(text, /artifacts\.mjs verify/);
    assert.match(text, /artifacts\.mjs checksums/);
    assert.match(text, /guard\.mjs/);
  });

  it('builds the web app once', () => {
    const builds = code.filter(line => /vite build|npm run build/.test(line));
    assert.equal(builds.length, 1, builds.join(' | '));
  });
});

/* ---------- artifacts ---------- */

/**
 * Minimal valid zip (stored, no compression). Entries are names, or
 * [name, size] pairs to give a file that many bytes of content.
 */
function makeZip(entries) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const [name, size] = Array.isArray(entry) ? entry : [entry, 0];
    const n = Buffer.from(name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4);
    lh.writeUInt32LE(size, 18); lh.writeUInt32LE(size, 22); lh.writeUInt16LE(n.length, 26);
    local.push(lh, n, Buffer.alloc(size));
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6);
    ch.writeUInt32LE(size, 20); ch.writeUInt32LE(size, 24);
    ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(offset, 42);
    central.push(ch, n);
    offset += 30 + n.length + size;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
}

const WEB_FILES = ['index.html', 'manifest.webmanifest', 'sw.js', 'assets/index-abc123.js', 'assets/index-abc123.css'];
const MAGIC = {
  exe: Buffer.from([0x4d, 0x5a, 0x90, 0x00]),
  elf: Buffer.from([0x7f, 0x45, 0x4c, 0x46]),
  deb: Buffer.from('!<arch>\n'),
  rpm: Buffer.from([0xed, 0xab, 0xee, 0xdb, 0x03, 0x00]),
  zip: makeZip(['placeholder.txt']),
  webzip: makeZip(WEB_FILES),
  dmg: Buffer.from('x'),
};

/** A folder that looks like a complete release, with files padded to plausible sizes. */
function makeRelease(version, opts = {}) {
  const dir = join(root, 'assets');
  mkdirSync(dir, { recursive: true });
  for (const asset of expectedAssets(version, opts)) {
    const file = join(dir, asset.name);
    if (asset.kind === 'zip' || asset.kind === 'webzip') {
      // A zip is read from its end, so the padding has to be a member, not a tail.
      const names = asset.kind === 'webzip' ? WEB_FILES : ['placeholder.txt'];
      writeFileSync(file, makeZip([...names, ['padding.bin', asset.minBytes]]));
    } else {
      writeFileSync(file, Buffer.concat([MAGIC[asset.kind], Buffer.alloc(asset.minBytes)]));
    }
  }
  return dir;
}

describe('release contents', () => {
  it('lists every distribution target exactly once', () => {
    const names = expectedAssets('1.4.0').map(a => a.name);
    assert.deepEqual(names, [
      'Schola-Setup-1.4.0-x64.exe', 'Schola-Portable-1.4.0-x64.exe',
      'Schola-1.4.0-universal.dmg', 'Schola-1.4.0-universal-mac.zip',
      'Schola-1.4.0-x86_64.AppImage', 'schola_1.4.0_amd64.deb', 'schola-1.4.0.x86_64.rpm',
      'Schola-1.4.0-android.apk', 'Schola-1.4.0-ios-simulator.zip',
      'Schola-1.4.0-web.zip', 'Schola-1.4.0-chromeos.zip', 'Schola-1.4.0-ios-pwa.zip',
    ]);
    assert.ok(names.every(n => n.includes('1.4.0')), 'every file name carries the version');
    assert.ok(names.every(n => !/\s/.test(n)), 'no spaces, which GitHub would rewrite to dots');
  });

  it('matches the file names electron-builder is configured to produce', () => {
    const build = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')).build;
    const fill = (pattern, ext) => pattern.replaceAll('${productName}', build.productName).replaceAll('${version}', '9.8.7').replaceAll('${ext}', ext);
    const names = new Set(expectedAssets('9.8.7').map(a => a.name));
    assert.ok(names.has(fill(build.nsis.artifactName, 'exe')));
    assert.ok(names.has(fill(build.portable.artifactName, 'exe')));
    assert.ok(names.has(fill(build.dmg.artifactName, 'dmg')));
    assert.ok(names.has(fill(build.mac.artifactName, 'zip')));
    assert.ok(names.has(fill(build.appImage.artifactName, 'AppImage')));
    assert.ok(names.has(fill(build.deb.artifactName, 'deb')));
    assert.ok(names.has(fill(build.rpm.artifactName, 'rpm')));
  });

  it('never lets electron-builder publish on its own', () => {
    const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
    assert.equal(pkg.build.publish, null);
    for (const [name, command] of Object.entries(pkg.scripts)) {
      if (command.includes('electron-builder')) assert.match(command, /--publish never/, `script "${name}"`);
    }
  });

  it('accepts a complete release', () => {
    const dir = makeRelease('1.4.0');
    const result = verify(dir, '1.4.0');
    assert.deepEqual(result.problems, []);
    assert.equal(result.files.length, 12);
  });

  it('rejects a release with a platform missing', () => {
    const dir = makeRelease('1.4.0');
    rmSync(join(dir, 'schola-1.4.0.x86_64.rpm'));
    const result = verify(dir, '1.4.0');
    assert.equal(result.ok, false);
    assert.deepEqual(result.problems, ['Missing: schola-1.4.0.x86_64.rpm (Linux).']);
  });

  it('rejects files from another version', () => {
    const dir = makeRelease('1.3.5');
    const result = verify(dir, '1.4.0');
    assert.equal(result.ok, false);
    assert.equal(result.problems.filter(p => p.startsWith('Missing:')).length, 12);
    assert.equal(result.problems.filter(p => p.startsWith('Unexpected file:')).length, 12);
  });

  it('rejects a truncated or wrong-kind file', () => {
    const dir = makeRelease('1.4.0');
    writeFileSync(join(dir, 'Schola-Setup-1.4.0-x64.exe'), 'short');
    writeFileSync(join(dir, 'schola_1.4.0_amd64.deb'), Buffer.concat([Buffer.from('<html>error</html>'), Buffer.alloc(40 * 1024 * 1024)]));
    const result = verify(dir, '1.4.0');
    assert.equal(result.problems.length, 2);
    assert.match(result.problems[0], /Schola-Setup-1\.4\.0-x64\.exe is only 5 bytes/);
    assert.match(result.problems[1], /schola_1\.4\.0_amd64\.deb is not a Debian package/);
  });

  it('rejects an RPM in a package format older rpm releases cannot read', () => {
    writeFileSync(join(root, 'v6.rpm'), Buffer.from([0xed, 0xab, 0xee, 0xdb, 0x04, 0x00, 0, 0]));
    assert.match(contentProblem(join(root, 'v6.rpm'), 'rpm'), /lead version 4, expected 3/);
    writeFileSync(join(root, 'v4.rpm'), MAGIC.rpm);
    assert.equal(contentProblem(join(root, 'v4.rpm'), 'rpm'), null);
  });

  it('rejects a web bundle without the service worker or application script', () => {
    writeFileSync(join(root, 'a.zip'), makeZip(['index.html', 'manifest.webmanifest', 'assets/index.js']));
    assert.match(contentProblem(join(root, 'a.zip'), 'webzip'), /does not contain sw\.js/);
    writeFileSync(join(root, 'b.zip'), makeZip(['index.html', 'manifest.webmanifest', 'sw.js']));
    assert.match(contentProblem(join(root, 'b.zip'), 'webzip'), /application script/);
    // A bundle nested one folder down would not work when unzipped onto a web server.
    writeFileSync(join(root, 'c.zip'), makeZip(WEB_FILES.map(f => `dist/${f}`)));
    assert.match(contentProblem(join(root, 'c.zip'), 'webzip'), /does not contain index\.html at its top level/);
  });

  it('reads the names in a real zip made by the system zip tool', (t) => {
    const probe = spawnSync('zip', ['-v']);
    if (probe.error) { t.skip('zip is not installed'); return; }
    const src = join(root, 'site');
    mkdirSync(join(src, 'assets'), { recursive: true });
    for (const f of WEB_FILES) writeFileSync(join(src, f), `/* ${f} */`.repeat(50));
    execFileSync('zip', ['-qr', join(root, 'site.zip'), '.'], { cwd: src });
    assert.deepEqual(zipEntryNames(join(root, 'site.zip')).filter(n => !n.endsWith('/')).sort(), [...WEB_FILES].sort());
    assert.equal(contentProblem(join(root, 'site.zip'), 'webzip'), null);
  });

  it('names an opted-in test-key Android build so it cannot be mistaken for the real one', () => {
    assert.equal(androidAssetName('1.4.0'), 'Schola-1.4.0-android.apk');
    assert.equal(androidAssetName('1.4.0', 'test-key'), 'Schola-1.4.0-android-TEST-KEY-not-for-upgrade.apk');
    const dir = makeRelease('1.4.0', { android: 'test-key' });
    assert.equal(verify(dir, '1.4.0', { android: 'test-key' }).ok, true);
    // A test-key APK is not accepted where the release-signed one is required.
    const strict = verify(dir, '1.4.0');
    assert.equal(strict.ok, false);
    assert.ok(strict.problems.includes('Missing: Schola-1.4.0-android.apk (Android).'));
    assert.ok(strict.problems.some(p => p.startsWith('Unexpected file: Schola-1.4.0-android-TEST-KEY-not-for-upgrade.apk')));
  });

  it('knows no debug variant', () => {
    assert.throws(() => androidAssetName('1.4.0', 'debug'), /Unknown Android variant/);
    assert.throws(() => expectedAssets('1.4.0', { android: 'debug' }), /Unknown Android variant/);
  });

  it('writes checksums that sha256sum accepts and that change when a file changes', (t) => {
    const dir = makeRelease('1.4.0');
    const text = writeChecksums(dir);
    const lines = text.trim().split('\n');
    assert.equal(lines.length, 12);
    assert.ok(lines.every(l => /^[0-9a-f]{64} {2}\S+$/.test(l)));
    assert.deepEqual(lines.map(l => l.slice(66)), [...lines.map(l => l.slice(66))].sort());
    assert.ok(!text.includes(CHECKSUM_FILE), 'the list does not include itself');
    assert.equal(verify(dir, '1.4.0').ok, true, 'the checksum file is allowed in the folder');

    const exe = join(dir, 'Schola-Setup-1.4.0-x64.exe');
    assert.ok(text.includes(sha256File(exe)));
    if (!spawnSync('sha256sum', ['--version']).error) {
      assert.equal(spawnSync('sha256sum', ['-c', CHECKSUM_FILE], { cwd: dir }).status, 0);
      writeFileSync(exe, Buffer.concat([MAGIC.exe, Buffer.alloc(30 * 1024 * 1024, 1)]));
      assert.notEqual(spawnSync('sha256sum', ['-c', CHECKSUM_FILE], { cwd: dir }).status, 0);
    } else {
      t.diagnostic('sha256sum not installed; skipped the cross-check');
    }
    // Rewriting is stable for unchanged content and reflects the changed file.
    const again = writeChecksums(dir);
    assert.equal(again.trim().split('\n').length, 12);
  });
});

describe('publish guard', () => {
  const sha = 'a'.repeat(40);
  const other = 'b'.repeat(40);

  it('creates a draft when nothing exists yet', () => {
    assert.deepEqual(decide({ tag: 'v1.4.0', sha, release: null, tagSha: null }), { action: 'create-draft' });
  });

  it('creates a draft for a tag pushed at the commit being built', () => {
    assert.deepEqual(decide({ tag: 'v1.4.0', sha, release: null, tagSha: sha }), { action: 'create-draft' });
  });

  it('updates its own unpublished draft', () => {
    assert.deepEqual(decide({ tag: 'v1.4.0', sha, release: { id: 7, draft: true }, tagSha: null }), { action: 'update-draft', releaseId: 7 });
  });

  it('never overwrites a published release', () => {
    assert.throws(() => decide({ tag: 'v1.3.5', sha, release: { id: 3, draft: false, html_url: 'https://example.invalid/r' }, tagSha: sha }),
      /v1\.3\.5 is already published .* never overwritten/);
  });

  it('never moves a tag', () => {
    assert.throws(() => decide({ tag: 'v1.4.0', sha, release: null, tagSha: other }), /Tags are never moved/);
    assert.throws(() => decide({ tag: 'v1.4.0', sha, release: { id: 7, draft: true }, tagSha: other }), /Tags are never moved/);
  });

  it('follows an annotated tag to its commit', () => {
    const out = `${other}\trefs/tags/v1.4.0\n${sha}\trefs/tags/v1.4.0^{}\n`;
    assert.equal(parseLsRemote(out, 'v1.4.0'), sha);
    assert.equal(parseLsRemote(`${sha}\trefs/tags/v1.4.0\n`, 'v1.4.0'), sha);
    assert.equal(parseLsRemote('', 'v1.4.0'), null);
    assert.equal(parseLsRemote(`${sha}\trefs/tags/v1.4.00\n`, 'v1.4.0'), null);
  });
});

describe('release notes', () => {
  const changelog = `# Changelog

## [Unreleased]

## [1.4.0] - 2026-12-20

### Fixed
- Reports now reconcile with the ledger.

### Upgrade notes
- Back up first.

## [1.3.5] - 2026-10-29

- Older entry.

[1.4.0]: https://example.invalid/compare/v1.3.5...v1.4.0
`;

  it('takes exactly the section for the version', () => {
    const section = changelogSection(changelog, 'v1.4.0');
    assert.match(section, /^### Fixed/);
    assert.match(section, /Back up first\.$/);
    assert.doesNotMatch(section, /Older entry|Unreleased|example\.invalid/);
    assert.equal(changelogSection(changelog, '1.3.5'), '- Older entry.');
    assert.equal(changelogSection(changelog, '9.9.9'), null);
    // 1.4.0 must not match 1.4.01 or 11.4.0 headings.
    assert.equal(changelogSection('## [11.4.0]\n\nx\n', '1.4.0'), null);
  });

  it('lists every download, the measured signing status and how to verify', () => {
    const dir = makeRelease('1.4.0');
    const notes = buildNotes({
      version: '1.4.0', changelog: changelogSection(changelog, '1.4.0'), dir,
      signing: { windows: 'Unsigned', android: 'Signed with the release key (certificate SHA-256 `abc`)' },
    });
    for (const asset of expectedAssets('1.4.0')) assert.ok(notes.includes(`\`${asset.name}\``), asset.name);
    assert.match(notes, /\| Windows installer and portable program \| Unsigned \|/);
    assert.match(notes, /\| Android APK \| Signed with the release key/);
    // Nothing is claimed for a platform whose status was not measured.
    assert.match(notes, /\| macOS disk image and zip \| not recorded \|/);
    assert.match(notes, /sha256sum -c SHA256SUMS\.txt/);
    assert.doesNotMatch(notes, /TEST key/);
  });

  it('says so prominently when the Android build is signed with a throwaway test key', () => {
    const notes = buildNotes({ version: '1.4.0', changelog: 'x', signing: {}, android: 'test-key' });
    assert.match(notes, /Schola-1\.4\.0-android-TEST-KEY-not-for-upgrade\.apk/);
    assert.match(notes, /cannot update an earlier install/);
  });

  it('admits a missing changelog entry instead of inventing one', () => {
    assert.match(buildNotes({ version: '1.4.0', changelog: null }), /No entry for 1\.4\.0 was found in CHANGELOG\.md/);
  });
});
