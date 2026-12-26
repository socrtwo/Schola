import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSiteConnection, parseSiteConnection } from '../../src/storage/siteConnection';

const URL_ = 'https://abcdefghijklmnop.supabase.co';
const PUBLISHABLE = 'sb_publishable_example123';
const jwt = (role: string) => `e30.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.sig`;
const file = (url: string, publicKey: string) => JSON.stringify({ supabase: { url, publicKey } });

describe('schola-connection.json', () => {
  it('connects with a public key, and belongs to no school when empty', () => {
    expect(parseSiteConnection(file(`${URL_}/`, PUBLISHABLE))).toEqual({ state: 'connected', supabase: { url: URL_, anonKey: PUBLISHABLE } });
    expect(parseSiteConnection('{}\n')).toEqual({ state: 'none' });
    expect(parseSiteConnection('<!doctype html><title>Not found</title>')).toEqual({ state: 'none' });
  });

  it('refuses secret keys and unreadable files', () => {
    for (const key of ['sb_secret_abc', jwt('service_role')]) {
      const r = parseSiteConnection(file(URL_, key));
      expect(r.state).toBe('invalid');
      expect(JSON.stringify(r)).not.toContain(key);
    }
    expect(parseSiteConnection('{"supabase": ').state).toBe('invalid');
  });

  it('reads the file next to the app, without the part after #', async () => {
    const asked: string[] = [];
    const get = (async (u: string) => { asked.push(u); return new Response(file(URL_, PUBLISHABLE)); }) as unknown as typeof fetch;
    const r = await loadSiteConnection({ fetch: get, location: { protocol: 'https:', href: 'https://example.org/Schola/main/#/admin/people' } });
    expect(asked).toEqual(['https://example.org/Schola/main/schola-connection.json']);
    expect(r.state).toBe('connected');
  });

  it('tells "no such file" from "could not be read", and is not used outside the web', async () => {
    const web = { protocol: 'https:', href: 'https://example.org/' };
    const answer = (status: number) => (async () => new Response('', { status })) as unknown as typeof fetch;
    expect((await loadSiteConnection({ fetch: answer(404), location: web })).state).toBe('none');
    expect((await loadSiteConnection({ fetch: answer(503), location: web })).state).toBe('unknown');
    expect((await loadSiteConnection({ fetch: (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch, location: web })).state).toBe('unknown');
    const never = vi.fn();
    expect((await loadSiteConnection({ fetch: never as unknown as typeof fetch, location: { protocol: 'app:', href: 'app://schola/index.html' } })).state).toBe('none');
    expect(never).not.toHaveBeenCalled();
  });
});

describe('scripts/site-connection.mjs', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'schola-site-'));
    mkdirSync(join(dir, 'new'));
    mkdirSync(join(dir, 'old'));
    writeFileSync(join(dir, 'new', 'schola-connection.json'), '{}\n');
  });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  const run = (url: string, key: string): { ok: boolean; out: string } => {
    try {
      const out = execFileSync(process.execPath, ['scripts/site-connection.mjs', join(dir, 'new'), join(dir, 'old')], {
        env: { ...process.env, SCHOLA_SUPABASE_URL: url, SCHOLA_SUPABASE_KEY: key }, encoding: 'utf8', stdio: 'pipe',
      });
      return { ok: true, out };
    } catch (err) {
      const e = err as { stdout: string; stderr: string };
      return { ok: false, out: `${e.stdout}${e.stderr}` };
    }
  };
  const written = () => readFileSync(join(dir, 'new', 'schola-connection.json'), 'utf8');

  it('fills in the file the app reads, leaves older versions alone and prints no values', () => {
    const r = run(`${URL_}/ `, ` ${PUBLISHABLE}\n`);
    expect(r.ok).toBe(true);
    expect(r.out).not.toContain(PUBLISHABLE);
    expect(r.out).not.toContain('abcdefghijklmnop');
    expect(r.out).toMatch(/old: .*left alone/);
    expect(parseSiteConnection(written())).toEqual({ state: 'connected', supabase: { url: URL_, anonKey: PUBLISHABLE } });
    expect(run(URL_, jwt('anon')).ok).toBe(true);
    expect(parseSiteConnection(written()).state).toBe('connected');
  });

  it('changes nothing when no school is named', () => {
    expect(run('', '').ok).toBe(true);
    expect(written()).toBe('{}\n');
  });

  it('stops before publishing a secret key, half an answer or something else', () => {
    for (const [url, key] of [[URL_, 'sb_secret_abc'], [URL_, jwt('service_role')], [URL_, ''], ['', PUBLISHABLE], [URL_, 'password'], ['abcdefgh', PUBLISHABLE]]) {
      const r = run(url, key);
      expect(r.ok).toBe(false);
      if (key) expect(r.out).not.toContain(key);
    }
    expect(written()).toBe('{}\n');
  });
});
