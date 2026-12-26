#!/usr/bin/env node
// Regenerates the Supabase role -> permission migration from src/core/roles.ts
// and the one-file scripts (supabase/schola-install.sql for new projects,
// supabase/updates/schola-update-<version>.sql for projects already installed).
//
//   node scripts/gen-supabase-permissions.mjs           write the files
//   node scripts/gen-supabase-permissions.mjs --check   exit 1 if they are out of date
//
// Needs Node 22.18 or later (it runs the TypeScript generator directly).
// The newest supabase/migrations/*_role_permissions.sql is rewritten; when
// roles.ts changes after that migration has been applied to real projects,
// first copy it to a new file with a later date, then run this script.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { permissionsSql, installSql, updateSql, updateFileName, UPDATES, PERMISSIONS_MIGRATION_SUFFIX } = await import('../src/storage/supabase/permissionsSql.ts');

const check = process.argv.includes('--check');
const migrations = join(root, 'supabase', 'migrations');
const permFile = readdirSync(migrations).filter(f => f.endsWith(PERMISSIONS_MIGRATION_SUFFIX)).sort().pop();
if (!permFile) {
  console.error(`No supabase/migrations/*${PERMISSIONS_MIGRATION_SUFFIX} file to update.`);
  process.exit(1);
}

let stale = false;
function update(path, text) {
  const current = (() => { try { return readFileSync(path, 'utf8'); } catch { return null; } })();
  if (current === text) return;
  stale = true;
  if (check) console.error(`Out of date: ${path}`);
  else { writeFileSync(path, text); console.log(`Wrote ${path}`); }
}

update(join(migrations, permFile), permissionsSql());
const files = readdirSync(migrations).filter(f => f.endsWith('.sql'))
  .map(name => ({ name, text: readFileSync(join(migrations, name), 'utf8') }));
update(join(root, 'supabase', 'schola-install.sql'), installSql(files));
if (!check) mkdirSync(join(root, 'supabase', 'updates'), { recursive: true });
for (const u of UPDATES) {
  update(join(root, 'supabase', 'updates', updateFileName(u.version)), updateSql(u.version, u.migrations.map(name => {
    const file = files.find(f => f.name === name);
    if (!file) throw new Error(`UPDATES names ${name}, which is not in supabase/migrations.`);
    return file;
  })));
}
if (check && stale) process.exit(1);
if (!stale) console.log('Supabase SQL files are up to date.');
