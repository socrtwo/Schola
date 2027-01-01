#!/usr/bin/env node
// Puts Schola's function "school-mail" into one file that can be pasted into
// Supabase (supabase/functions/school-mail/index.ts), from src/server and the
// parts of src/core and src/storage/supabase it uses.
//
//   node scripts/gen-mail-function.mjs           write the file
//   node scripts/gen-mail-function.mjs --check   exit 1 if it is out of date
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'supabase', 'functions', 'school-mail', 'index.ts');
/** The libraries, which Supabase fetches itself when the function is installed. */
const LIBRARIES = { '@supabase/supabase-js': 'npm:@supabase/supabase-js@2', nodemailer: 'npm:nodemailer@11.4.1' };

const HEAD = `// Schola's function "school-mail" for Supabase: sends the school's emails.
//
// MADE BY scripts/gen-mail-function.mjs from src/server/schoolMail.ts and the
// files it uses. Change those, not this file.
//
// How to install it, and the secrets it needs (MAIL_USER, MAIL_PASSWORD,
// MAIL_HOST): docs/SUPABASE-SETUP.md, Part 4b. Nothing is sent until an
// administrator switches sending on in Schola, under Settings -> Email.
//
// @ts-nocheck
`;

export async function mailFunction() {
  const result = await build({
    entryPoints: [join(root, 'src', 'server', 'schoolMail.entry.ts')],
    bundle: true, write: false, format: 'esm', target: 'es2022', platform: 'neutral', charset: 'utf8', legalComments: 'none', logLevel: 'silent',
    plugins: [{
      name: 'libraries',
      setup: b => b.onResolve({ filter: /^[^./]/ }, a => {
        if (a.kind === 'entry-point') return undefined;
        if (!LIBRARIES[a.path]) throw new Error(`school-mail would need ${a.path}, which Supabase does not have.`);
        return { path: LIBRARIES[a.path], external: true };
      }),
    }],
  });
  return HEAD + result.outputFiles[0].text;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = await mailFunction();
  const now = (() => { try { return readFileSync(out, 'utf8'); } catch { return ''; } })();
  if (now === text) console.log('The function school-mail is up to date.');
  else if (process.argv.includes('--check')) { console.error(`Out of date: ${out}`); process.exit(1); } else {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, text);
    console.log(`Wrote ${out}`);
  }
}
