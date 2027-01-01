/** The installer for the function school-mail, with a stand-in for curl: nothing leaves the computer. */
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const REF = 'abcdefghijklmnopqrst';
const token = (c: string) => `sbp_${c.repeat(40)}`;
const CURL = `#!/usr/bin/env bash
out=; args="$*"
while [ $# -gt 0 ]; do [ "$1" = -o ] && out=$2; shift; done
case $args in
  *raw.githubusercontent.com*) echo 'the code' > "$out" ;;
  *functions/deploy*)
    header=$(cat); echo "$header | $args" >> "$LOG"
    case $header in
      *sbp_aaaa*) echo '{"message":"Missing required permission(s): edge_functions_write"}' > "$out"; printf 403 ;;
      *sbp_eeee*) echo '{"message":"Project not found"}' > "$out"; printf 404 ;;
      *) echo '{"slug":"school-mail"}' > "$out"; printf 201 ;;
    esac ;;
  *) printf '%s' "$CHECK" ;;
esac
`;

describe.skipIf(process.platform === 'win32')('install-school-mail.sh', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'schola-install-'));
    for (const [name, text] of [['curl', CURL], ['sleep', '#!/usr/bin/env bash\n']]) { writeFileSync(join(dir, name), text); chmodSync(join(dir, name), 0o755); }
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const run = (pastes: string[], { ref = REF, check = '{"code":"method","error":"Use POST."}' } = {}) => new Promise<{ code: number | null; said: string; log: string }>(done => {
    const p = spawn('bash', [resolve('scripts/install-school-mail.sh'), ref], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, LOG: join(dir, 'log'), CHECK: check } });
    let said = '';
    const next = () => { const text = pastes.shift(); if (text === undefined) p.stdin.end(); else p.stdin.write(`${text}\n`); };
    p.stdout.on('data', d => { said += d; if (String(d).includes('Paste it here')) next(); });
    p.stderr.on('data', d => { said += d; });
    p.stdin.on('error', () => undefined);
    p.on('close', code => done({ code, said, log: existsSync(join(dir, 'log')) ? readFileSync(join(dir, 'log'), 'utf8') : '' }));
  });

  it('asks again after something else or a token that may not install, and never shows the token', async () => {
    const r = await run(['~ $ (\ncd ~/schola || exit\ntouch never-run\n)', token('a'), `abcdabcdabcdabcd${token('a')}${token('b')} `]);
    expect(r.code).toBe(0);
    expect(r.said).toContain('That was something else');
    expect(r.said).toContain('This token may not install functions');
    expect(r.said).toContain('DONE.');
    expect(r.said).not.toContain('sbp_a');
    expect(r.said).not.toContain('sbp_b');
    expect(r.log.trim().split('\n')).toHaveLength(2);
    expect(r.log).toContain(`Bearer ${token('b')}" | `);
    expect(r.log).toContain(`/v1/projects/${REF}/functions/deploy?slug=school-mail`);
    expect(r.log).toContain('"verify_jwt":false');
  }, 20_000);

  it('says what is left to do when Supabase asks for a sign-in, and stops at other answers', async () => {
    const [jwt, missing, none, wrong] = await Promise.all([
      run([token('b')], { check: '{"code":"UNAUTHORIZED_NO_AUTH_HEADER","message":"Missing authorization header"}' }),
      run([token('e')]), run([]), run([], { ref: 'https://x.supabase.co' }),
    ]);
    expect(jwt.said).toContain('switch Verify JWT off');
    expect(missing).toMatchObject({ code: 1, said: expect.stringContaining('(404): {"message":"Project not found"}') });
    expect(none).toMatchObject({ code: 1, said: expect.stringContaining('No token. Nothing was changed.'), log: '' });
    expect(wrong).toMatchObject({ code: 1, said: expect.stringContaining('reference') });
  }, 20_000);
});
