// The file that people paste into Supabase is made from the current sources.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..');

it('supabase/functions/school-mail/index.ts is up to date (npm run gen:supabase)', () => {
  expect(execFileSync(process.execPath, [join(ROOT, 'scripts', 'gen-mail-function.mjs'), '--check'], { encoding: 'utf8' })).toContain('up to date');
});

it('and needs nothing but the two libraries', () => {
  const text = readFileSync(join(ROOT, 'supabase', 'functions', 'school-mail', 'index.ts'), 'utf8');
  expect([...text.matchAll(/^import .* from "([^"]+)";$/gm)].map(m => m[1])).toEqual(['npm:@supabase/supabase-js@2', 'npm:nodemailer@11.4.1']);
  expect(text).not.toMatch(/localStorage|document\.|window\./);
});
