#!/usr/bin/env node
/**
 * Connects a published copy of the Schola website to a school's Supabase
 * project, by filling in schola-connection.json in each folder named:
 *
 *   SCHOLA_SUPABASE_URL=https://….supabase.co SCHOLA_SUPABASE_KEY=… \
 *     node scripts/site-connection.mjs public/main public
 *
 * With neither variable set nothing is changed and the site belongs to no
 * school. A folder without schola-connection.json (a version of Schola from
 * before this existed) is left alone. Everybody can read the file, so a secret
 * key is refused, and the run fails before anything is published. The values
 * are never printed.
 */
import { existsSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = 'schola-connection.json';

/** The file's content for these settings; null when there is nothing to connect. Throws an Error in plain words. */
export function connectionFor(url, key) {
  const u = String(url ?? '').trim().replace(/\/+$/, '');
  const k = String(key ?? '').trim();
  if (!u && !k) return null;
  if (!u) throw new Error('SCHOLA_SUPABASE_KEY is set but SCHOLA_SUPABASE_URL is not. Set both, or neither.');
  if (!k) throw new Error('SCHOLA_SUPABASE_URL is set but SCHOLA_SUPABASE_KEY is not. Set both, or neither.');
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(u)) {
    throw new Error('SCHOLA_SUPABASE_URL does not look right. It looks like https://abcdefghijklmnop.supabase.co, with nothing after it.');
  }
  if (/^sb_secret_/i.test(k) || roleOf(k) === 'service_role' || roleOf(k) === 'supabase_admin') {
    throw new Error('SCHOLA_SUPABASE_KEY holds a SECRET key. It would let everybody read and change everything, so nothing was '
      + 'published. Replace that key in Supabase now (it has been stored where others may see it), and use the publishable (anon) key here.');
  }
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(k) && roleOf(k) !== 'anon') {
    throw new Error('SCHOLA_SUPABASE_KEY is not a public Supabase key. Use the publishable key (it starts with sb_publishable_) or the anon key, copied completely.');
  }
  return { supabase: { url: u, publicKey: k } };
}

/** The role inside an older, three-part key; null for anything else. */
function roleOf(key) {
  const parts = key.split('.');
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role ?? null;
  } catch {
    return null;
  }
}

function main(folders) {
  if (!folders.length) throw new Error('Name the folders of the website, for example: node scripts/site-connection.mjs dist');
  const connection = connectionFor(process.env.SCHOLA_SUPABASE_URL, process.env.SCHOLA_SUPABASE_KEY);
  if (!connection) {
    console.log('No school is connected to this website (SCHOLA_SUPABASE_URL and SCHOLA_SUPABASE_KEY are not set).');
    return;
  }
  for (const folder of folders) {
    const file = join(folder, FILE);
    if (!existsSync(file)) {
      console.log(`${folder}: this version of Schola cannot be connected to a school; left alone.`);
      continue;
    }
    writeFileSync(file, `${JSON.stringify(connection, null, 2)}\n`);
    console.log(`${folder}: connected to the school's Supabase project.`);
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(`::error::${err.message}`);
    process.exit(1);
  }
}
