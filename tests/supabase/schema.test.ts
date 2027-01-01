/**
 * The SQL in supabase/ matches the TypeScript: every table has exactly the
 * columns of its field table (src/storage/supabase/fields.ts), the role ->
 * permission migration is the one generated from src/core/roles.ts, and the
 * one-file install script contains the current migrations.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COLLECTIONS } from '../../src/core/model';
import { CATALOG_DETAIL_FIELDS, CATALOG_OFFERING_FIELDS, PERMISSIONS, ROLES, ROLE_INFO } from '../../src/core/roles';
import { BASE_COLUMNS, TABLE_SPECS, type ColumnType } from '../../src/storage/supabase/fields';
import { PERMISSIONS_MIGRATION_SUFFIX, installSql, permissionsSql } from '../../src/storage/supabase/permissionsSql';

const ROOT = join(__dirname, '..', '..');
const MIGRATIONS = join(ROOT, 'supabase', 'migrations');
const files = readdirSync(MIGRATIONS).filter(f => f.endsWith('.sql')).sort();
const read = (f: string) => readFileSync(join(MIGRATIONS, f), 'utf8');
const allSql = files.map(read).join('\n');

const SQL_TYPES: Record<ColumnType, string> = {
  uuid: 'uuid', text: 'text', int: 'integer', bigint: 'bigint', bool: 'boolean', date: 'date', timestamptz: 'timestamptz', jsonb: 'jsonb',
};

/** Columns of `create table public.<name> (...)`: name -> type. */
function tableColumns(sql: string, table: string): Map<string, string> {
  const m = new RegExp(`create table public\\.${table} \\(([\\s\\S]*?)\\n\\);`).exec(sql);
  if (!m) throw new Error(`No create table for ${table}`);
  const cols = new Map<string, string>();
  for (const line of m[1].split('\n')) {
    const t = line.trim().replace(/,$/, '');
    const c = /^([a-z_]+)\s+([a-z]+)/.exec(t);
    if (!c || ['constraint', 'primary', 'unique', 'check', 'foreign'].includes(c[1])) continue;
    cols.set(c[1], c[2]);
  }
  // Columns added by later migrations.
  for (const a of sql.matchAll(new RegExp(`alter table public\\.${table} add column ([a-z_]+)\\s+([a-z]+)`, 'g'))) cols.set(a[1], a[2]);
  return cols;
}

describe('Supabase schema matches the field tables', () => {
  for (const name of COLLECTIONS) {
    const spec = TABLE_SPECS[name];
    it(`${spec.table} has exactly the columns of the ${name} field table`, () => {
      const cols = tableColumns(allSql, spec.table);
      const expected = new Map<string, string>([
        ['id', spec.idType === 'uuid' ? 'uuid' : 'text'], ['version', 'integer'], ['created_at', 'timestamptz'],
        ['updated_at', 'timestamptz'], ['extra', 'jsonb'],
        ...spec.columns.map(c => [c.column, SQL_TYPES[c.type]] as [string, string]),
      ]);
      if (name === 'users') expected.set('auth_user_id', 'uuid');
      expect(Object.fromEntries(cols)).toEqual(Object.fromEntries(expected));
    });
  }

  it('text columns compare by code point (collate "C"), like the app', () => {
    for (const name of COLLECTIONS) {
      const spec = TABLE_SPECS[name];
      const m = new RegExp(`create table public\\.${spec.table} \\(([\\s\\S]*?)\\n\\);`).exec(allSql)!;
      for (const c of spec.columns.filter(c => c.type === 'text')) {
        const added = allSql.includes(`alter table public.${spec.table} add column ${c.column} text collate "C"`);
        expect(added || new RegExp(`\\n\\s+${c.column} text collate "C"`).test(m[1]), `${spec.table}.${c.column}`).toBe(true);
      }
    }
  });

  it('the newest people_visible has every column of people', () => {
    const view = [...allSql.matchAll(/create or replace view public\.people_visible[\s\S]*?from public\.people p/g)].pop()![0];
    for (const col of [...BASE_COLUMNS, ...TABLE_SPECS.people.columns.map(c => c.column)]) {
      expect(view, col).toMatch(new RegExp(`(p\\.${col}\\b|end as ${col}\\b|as ${col}\\b)`));
    }
  });

  it('the newest people_visible gives email addresses to people.viewEmail and nothing else of the contact details', () => {
    const view = [...allSql.matchAll(/create or replace view public\.people_visible[\s\S]*?from public\.people p/g)].pop()![0];
    expect(view).toMatch(/schola_has_permission\('people\.viewEmail'\)/);
    expect(view).toMatch(/case when a\.email_ok then p\.email end as email/);
    for (const col of ['phone', 'street', 'city', 'state', 'zip', 'birth_date', 'emergency_contact_name', 'emergency_contact_phone',
      'accessibility_needs', 'notes', 'cell_phone', 'building', 'unit']) {
      expect(view, col).toMatch(new RegExp(`case when a\\.contact then p\\.${col} end as ${col}\\b`));
    }
  });

  it('the database lets a catalog editor change exactly CATALOG_OFFERING_FIELDS, and CATALOG_DETAIL_FIELDS only when allowed', () => {
    const fn = [...allSql.matchAll(/create or replace function public\.schola_guard_offerings\(\)[\s\S]*?\$\$;/g)].pop()![0];
    const listed = (when: string) => {
      const lists = [...fn.matchAll(new RegExp(`if ${when} and f in \\(([\\s\\S]*?)\\) then`, 'g'))];
      expect(lists, when).toHaveLength(1);
      return [...lists[0][1].matchAll(/'([a-z_]+)'/g)].map(m => m[1]).sort();
    };
    expect(fn).toMatch(/texts := public\.schola_has_permission\('catalog\.edit'\);/);
    expect(fn).toMatch(/details := texts and public\.schola_has_permission\('catalog\.details\.edit'\);/);
    expect([...fn.matchAll(/f in \(/g)]).toHaveLength(2);

    const byField = new Map(TABLE_SPECS.offerings.columns.map(c => [c.field, c.column]));
    const texts = listed('texts');
    const details = listed('details');
    expect(texts).toEqual(CATALOG_OFFERING_FIELDS.map(f => byField.get(f)).sort());
    expect(details).toEqual(CATALOG_DETAIL_FIELDS.map(f => byField.get(f)).sort());
    expect(texts).toContain('title');
    for (const column of details) expect(texts).not.toContain(column);
    for (const never of ['presenter_fee_cents', 'other_cost_cents', 'status', 'venue_id', 'host_id', 'presenter_ids', 'term_id', 'kind', 'registration_closes', 'custom']) {
      expect([...texts, ...details]).not.toContain(never);
    }
  });

  it('every table gets the triggers, row-level security and grants', () => {
    const loops = [...allSql.matchAll(/foreach t in array array\[([\s\S]*?)\] loop([\s\S]*?)\n  end loop/g)];
    /** The tables of every loop that does this, over all migrations: each exactly once. */
    const tablesWith = (what: string) => loops.filter(m => m[2].includes(what)).flatMap(m => [...m[1].matchAll(/'([a-z_]+)'/g)].map(x => x[1])).sort();
    const tables = COLLECTIONS.map(c => TABLE_SPECS[c].table).sort();
    for (const what of ['schola_00_extra', 'schola_90_stamp']) expect(tablesWith(what), what).toEqual(tables);
    // The emails on their way are not records of the school: only the server reaches them.
    const server = ['schola_deliveries', 'schola_mail_links', 'schola_mail_state', 'schola_mailings'];
    for (const what of ['enable row level security', 'revoke all on table']) expect(tablesWith(what), what).toEqual([...tables, ...server].sort());
    for (const t of server) expect(allSql, t).not.toMatch(new RegExp(`on public\\.${t} for (select|insert|update|delete|all)`));
    for (const t of tables) {
      for (const op of ['select', 'insert', 'update', 'delete']) {
        expect(allSql, `${t} ${op} policy`).toMatch(new RegExp(`create policy "[^"]+" on public\\.${t} for ${op} to authenticated`));
      }
    }
  });

  it('only the public functions are open to the anon key', () => {
    const grants = [...allSql.matchAll(/grant execute on function([\s\S]*?)to ([a-z_, ]+);/g)]
      .filter(m => /\banon\b/.test(m[2]))
      .flatMap(m => [...m[1].matchAll(/public\.([a-z_]+)\(/g)].map(x => x[1]));
    expect([...new Set(grants)].sort()).toEqual(['public_find_people', 'public_leave_list', 'public_list_offerings', 'public_person_places', 'public_school_info', 'public_site', 'schola_is_public_file', 'schola_status', 'submit_public_registration']);
  });

  it('SECURITY DEFINER functions fix their search_path', () => {
    const fns = [...allSql.matchAll(/create or replace function ([\s\S]*?)\$\$/g)].map(m => m[1]);
    for (const f of fns.filter(f => /security definer/.test(f))) expect(f).toMatch(/set search_path = ''/);
  });

  it('no secrets or project addresses in the SQL', () => {
    const install = readFileSync(join(ROOT, 'supabase', 'schola-install.sql'), 'utf8');
    for (const text of [allSql, install]) {
      expect(text).not.toMatch(/\.supabase\.co/);
      expect(text).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}/);
      expect(text).not.toMatch(/sb_(secret|publishable)_/);
    }
  });
});

describe('Supabase permissions migration is generated from roles.ts', () => {
  const permFile = files.filter(f => f.endsWith(PERMISSIONS_MIGRATION_SUFFIX)).pop()!;

  it(`${permFile} is up to date (run: node scripts/gen-supabase-permissions.mjs)`, () => {
    expect(read(permFile)).toBe(permissionsSql());
  });

  it('lists every role with its scope and every permission it grants', () => {
    const sql = permissionsSql();
    for (const role of ROLES) {
      expect(sql).toContain(`('${role}', `);
      for (const p of PERMISSIONS) {
        const has = ROLE_INFO[role].permissions.includes(p);
        expect(sql.includes(`('${role}', '${p}')`), `${role} ${p}`).toBe(has);
      }
    }
    expect(sql).toMatch(/\('presenter', 'Presenter', 'own-offerings'\)/);
  });

  it('supabase/schola-install.sql contains the current migrations (run the generator)', () => {
    const install = readFileSync(join(ROOT, 'supabase', 'schola-install.sql'), 'utf8');
    expect(install).toBe(installSql(files.map(name => ({ name, text: read(name) }))));
  });
});
