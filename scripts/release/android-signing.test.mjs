/**
 * Control-flow tests for .github/scripts/sign-android-apk.sh.
 *
 * The real apksigner/zipalign come from the Android SDK, which is only
 * installed in the Android CI job (that job checks the real signature). Here
 * they are replaced by small stand-ins so the script's decisions can be
 * tested anywhere: what it refuses, what it writes, and that it never hands
 * back a file when it could not sign for release.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = resolve(fileURLToPath(new URL('../../.github/scripts/sign-android-apk.sh', import.meta.url)));
const hasBash = spawnSync('bash', ['--version']).status === 0;
const hasKeytool = spawnSync('keytool', ['-help']).status === 0;

/** A folder with stand-in SDK tools and an input "APK". */
function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), 'schola-sign-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, 'bin');
  execFileSync('mkdir', ['-p', bin]);
  // "Signing" appends the SHA-256 of the keystore used, so verify can report a
  // certificate digest that really depends on the key.
  writeFileSync(join(bin, 'apksigner'), `#!/usr/bin/env bash
set -euo pipefail
cmd="$1"; shift
if [ "$cmd" = sign ]; then
  while [ $# -gt 1 ]; do
    case "$1" in
      --ks) ks="$2"; shift 2 ;;
      --out) out="$2"; shift 2 ;;
      --ks-pass|--key-pass|--ks-key-alias) shift 2 ;;
      *) shift ;;
    esac
  done
  in="$1"
  cp "$in" "$out"
  printf '\\nSIGNED-WITH:%s\\n' "$(sha256sum "$ks" | cut -d' ' -f1)" >> "$out"
elif [ "$cmd" = verify ]; then
  file="\${@: -1}"
  digest="$(sed -n 's/^SIGNED-WITH://p' "$file" | tail -n 1)"
  [ -n "$digest" ] || { echo "DOES NOT VERIFY" >&2; exit 1; }
  echo "Signer #1 certificate DN: CN=stand-in"
  echo "Signer #1 certificate SHA-256 digest: $digest"
fi
`);
  writeFileSync(join(bin, 'zipalign'), '#!/usr/bin/env bash\nif [ "$1" = "-c" ]; then exit 0; fi\ncp "${@: -2:1}" "${@: -1}"\n');
  chmodSync(join(bin, 'apksigner'), 0o755);
  chmodSync(join(bin, 'zipalign'), 0o755);
  const input = join(dir, 'app-release-unsigned.apk');
  writeFileSync(input, 'PK\u0003\u0004 pretend apk');
  return { dir, bin, input, out: join(dir, 'out', 'Schola.apk'), status: join(dir, 'status', 'android.txt') };
}

function run(box, env) {
  return spawnSync('bash', [SCRIPT, box.input, box.out], {
    encoding: 'utf8',
    env: {
      PATH: `${box.bin}:${process.env.PATH}`,
      HOME: box.dir,
      SIGNING_STATUS_FILE: box.status,
      ...env,
    },
  });
}

const KEYSTORE_A = Buffer.from('pretend keystore A').toString('base64');
const KEYSTORE_B = Buffer.from('pretend keystore B').toString('base64');
const sha256 = text => execFileSync('sha256sum', { input: text, encoding: 'utf8' }).split(' ')[0];

describe('Android signing script', { skip: !hasBash && 'bash is not available' }, () => {
  it('refuses to produce anything for release when the keystore is missing', (t) => {
    const box = sandbox(t);
    const r = run(box, {});
    assert.equal(r.status, 1);
    assert.match(r.stderr, /release keystore .* is not available/);
    assert.equal(existsSync(box.out), false, 'no file may be handed back');
    assert.equal(existsSync(box.status), false);
  });

  it('refuses a keystore without its password', (t) => {
    const box = sandbox(t);
    const r = run(box, { ANDROID_KEYSTORE_BASE64: KEYSTORE_A });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /ANDROID_KEYSTORE_PASSWORD is not/);
    assert.equal(existsSync(box.out), false);
  });

  it('signs with the release keystore and records the certificate it read back', (t) => {
    const box = sandbox(t);
    const r = run(box, { ANDROID_KEYSTORE_BASE64: KEYSTORE_A, ANDROID_KEYSTORE_PASSWORD: 'pw' });
    assert.equal(r.status, 0, r.stderr);
    const digest = sha256('pretend keystore A');
    assert.ok(readFileSync(box.out, 'utf8').includes(`SIGNED-WITH:${digest}`));
    const status = readFileSync(box.status, 'utf8');
    assert.match(status, /^Signed with the release key\./);
    assert.ok(status.includes(digest));
    assert.match(status, /not pinned/);
  });

  it('accepts the pinned certificate in any common notation', (t) => {
    const box = sandbox(t);
    const digest = sha256('pretend keystore A');
    const colonUpper = digest.toUpperCase().match(/../g).join(':');
    const r = run(box, { ANDROID_KEYSTORE_BASE64: KEYSTORE_A, ANDROID_KEYSTORE_PASSWORD: 'pw', ANDROID_CERT_SHA256: colonUpper });
    assert.equal(r.status, 0, r.stderr);
    assert.match(readFileSync(box.status, 'utf8'), /matches the pinned digest/);
  });

  it('refuses a different keystore when the release certificate is pinned', (t) => {
    const box = sandbox(t);
    const r = run(box, {
      ANDROID_KEYSTORE_BASE64: KEYSTORE_B, ANDROID_KEYSTORE_PASSWORD: 'pw', ANDROID_CERT_SHA256: sha256('pretend keystore A'),
    });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /is not the pinned release key/);
    assert.equal(existsSync(box.out), false, 'an APK that cannot update existing installs must not be produced');
    assert.equal(existsSync(box.status), false);
  });

  it('rejects an unknown signing mode', (t) => {
    const box = sandbox(t);
    const r = run(box, { ANDROID_SIGNING_MODE: 'debug' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /must be 'release' or 'test-key'/);
    assert.equal(existsSync(box.out), false);
  });

  it('signs with a throwaway key only when asked, and says so', { skip: !hasKeytool && 'keytool is not available' }, (t) => {
    const box = sandbox(t);
    // A release keystore in the environment must not be used in test-key mode.
    const r = run(box, { ANDROID_SIGNING_MODE: 'test-key', ANDROID_KEYSTORE_BASE64: KEYSTORE_A, ANDROID_KEYSTORE_PASSWORD: 'pw' });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(existsSync(box.out));
    assert.equal(readFileSync(box.out, 'utf8').includes(sha256('pretend keystore A')), false);
    const status = readFileSync(box.status, 'utf8');
    assert.match(status, /^NOT release-signed: signed with a throwaway test key/);
    assert.match(status, /Cannot update an earlier install/);
  });

  it('fails when the input file does not exist', (t) => {
    const box = sandbox(t);
    rmSync(box.input);
    const r = run(box, { ANDROID_KEYSTORE_BASE64: KEYSTORE_A, ANDROID_KEYSTORE_PASSWORD: 'pw' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /APK to sign not found/);
  });
});
