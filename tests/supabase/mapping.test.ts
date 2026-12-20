/**
 * Record <-> row mapping for every field of every collection: values, null,
 * missing, values that do not fit their column, unknown fields, and patches
 * (including "a key set to undefined removes the field"). The database side
 * (version, timestamps, the `extra` patch trigger) is simulated here exactly as
 * supabase/migrations/*_security.sql does it; the real thing is covered by
 * tests/supabase/store-conformance.test.ts when a database is available.
 */
import { describe, expect, it } from 'vitest';
import { COLLECTIONS } from '../../src/core/model';
import { applyQuery } from '../../src/core/query';
import { TABLE_SPECS, selectList, type ColumnSpec, type ColumnType, type TableSpec } from '../../src/storage/supabase/fields';
import {
  UNDEFINED_MARKER, isCanonicalTimestamp, isUuid, patchToRow, recordToRow, rowToRecord, validId, type Row,
} from '../../src/storage/supabase/mapping';

const ID = '5d6f9a1e-3b7c-4d2e-9f10-112233445566';
const OTHER = '0a1b2c3d-4e5f-4a6b-8c7d-8e9fa0b1c2d3';

/** A value that fits the column. */
function goodValue(c: ColumnSpec): unknown {
  const values: Record<ColumnType, unknown> = {
    uuid: OTHER, text: `text for ${c.field} — ünïcode, "quotes", commas`, int: 42, bigint: 2 ** 40 + 3, bool: true,
    date: '2026-02-28', timestamptz: '2026-03-04T05:06:07.089Z', jsonb: { list: [1, 'two', { three: null }], ok: false },
  };
  return values[c.type];
}

/** A value of the wrong kind for the column (kept in `extra`). */
function oddValue(c: ColumnSpec): unknown {
  const values: Record<ColumnType, unknown> = {
    uuid: 'local-admin', text: 12, int: 1.5, bigint: '1000', bool: 'yes', date: '2026-02-30',
    timestamptz: '2026-03-04 05:06', jsonb: 'not an object',
  };
  return values[c.type];
}

/** What PostgREST sends back for a stored column value. */
function asReturned(c: ColumnSpec | undefined, v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (c?.type === 'timestamptz') return new Date(String(v)).toISOString().replace('Z', '+00:00');
  return JSON.parse(JSON.stringify(v));
}

/** A fake table row store with the triggers' behaviour (schola_apply_extra + schola_stamp). */
class FakeTable {
  rows = new Map<string, Row>();
  constructor(private spec: TableSpec) {}
  private colSpec(column: string) {
    return this.spec.columns.find(c => c.column === column);
  }
  insert(row: Row): Row {
    const id = String(row.id);
    const extra = { ...(row.extra as Record<string, unknown>) };
    delete extra.created_at;
    delete extra.updated_at;
    const stored: Row = { ...row, extra, version: 1, created_at: '2026-01-01T10:00:00.000Z', updated_at: '2026-01-01T10:00:00.000Z' };
    this.rows.set(id, JSON.parse(JSON.stringify(stored)));
    return this.read(id);
  }
  putRaw(row: Row): void {
    this.rows.set(String(row.id), JSON.parse(JSON.stringify(row)));
  }
  update(id: string, row: Row): Row {
    const old = this.rows.get(id)!;
    const patch = row.extra as { $patch: true; set: Record<string, unknown>; unset: string[] };
    const extra = { ...(old.extra as Record<string, unknown>) };
    for (const k of patch.unset) delete extra[k];
    Object.assign(extra, patch.set);
    const next: Row = { ...old, ...row, extra, version: Number(old.version) + 1 };
    this.rows.set(id, JSON.parse(JSON.stringify(next)));
    return this.read(id);
  }
  read(id: string): Row {
    const stored = this.rows.get(id)!;
    const out: Row = {};
    for (const col of selectList(this.spec).split(',')) out[col] = asReturned(this.colSpec(col) ?? (col.endsWith('_at') ? { type: 'timestamptz' } as ColumnSpec : undefined), stored[col]);
    return out;
  }
}

function sampleRecord(spec: TableSpec): Record<string, unknown> {
  const r: Record<string, unknown> = { id: spec.idType === 'uuid' ? ID : 'settings' };
  for (const c of spec.columns) r[c.field] = goodValue(c);
  return r;
}

const base = (r: Record<string, unknown>) => {
  const { id: _id, version: _v, createdAt: _c, updatedAt: _u, ...rest } = r;
  return rest;
};

describe('Supabase mapping: every field of every collection', () => {
  it('has a table spec for every collection, in the model\'s order', () => {
    expect(Object.keys(TABLE_SPECS)).toEqual([...COLLECTIONS]);
  });

  for (const name of COLLECTIONS) {
    const spec = TABLE_SPECS[name];
    describe(name, () => {
      it('round-trips a full record with every field set', () => {
        const t = new FakeTable(spec);
        const rec = sampleRecord(spec);
        const back = rowToRecord(spec, t.insert(recordToRow(spec, rec, { withBase: false })));
        expect(base(back as never)).toEqual(base(rec));
        expect(back.version).toBe(1);
      });

      for (const col of spec.columns) {
        it(`${col.field}: value, null, missing, odd value and unknown fields round-trip exactly`, () => {
          const cases: unknown[] = [goodValue(col), null, undefined, oddValue(col)];
          for (const v of cases) {
            const t = new FakeTable(spec);
            const rec = sampleRecord(spec);
            if (v === undefined) delete rec[col.field];
            else rec[col.field] = v;
            rec.someFutureField = { nested: [v ?? 'x'] };
            const back = rowToRecord<never>(spec, t.insert(recordToRow(spec, rec, { withBase: false })));
            expect(base(back), `${col.field} = ${JSON.stringify(v)}`).toEqual(base(rec));
            expect(col.field in (back as object), `${col.field} present`).toBe(v !== undefined);
          }
        });

        it(`${col.field}: patches set it, null it and remove it (undefined)`, () => {
          const t = new FakeTable(spec);
          const rec = sampleRecord(spec);
          t.insert(recordToRow(spec, rec, { withBase: false }));
          const id = String(rec.id);
          const expectNow = (expected: Record<string, unknown>, label: string) => {
            const back = rowToRecord<never>(spec, t.read(id));
            expect(base(back), label).toEqual(base(expected));
          };
          const steps: [string, unknown][] = [
            ['odd value', oddValue(col)], ['null', null], ['undefined', undefined], ['good value', goodValue(col)],
            ['undefined again', undefined], ['null again', null], ['good value again', goodValue(col)],
          ];
          const expected = { ...rec };
          for (const [label, v] of steps) {
            t.update(id, patchToRow(spec, { [col.field]: v }));
            if (v === undefined) delete expected[col.field];
            else expected[col.field] = v;
            expectNow(expected, `${col.field} after ${label}`);
          }
        });
      }

      it('a patch never changes id, createdAt, updatedAt or version, and keeps unpatched fields', () => {
        const row = patchToRow(spec, { id: 'x', createdAt: 'y', updatedAt: 'z', version: 9 });
        expect(Object.keys(row)).toEqual(['extra']);
        expect(row.extra).toEqual({ $patch: true, set: {}, unset: [] });
      });

      it('putMany rows keep version and timestamps exactly (odd timestamps too)', () => {
        const t = new FakeTable(spec);
        const rec = { ...sampleRecord(spec), version: 7, createdAt: '2020-01-02T03:04:05.006Z', updatedAt: 'last Tuesday' };
        t.putRaw(recordToRow(spec, rec, { withBase: true }));
        expect(rowToRecord(spec, t.read(String((rec as Record<string, unknown>).id)))).toEqual(rec);
      });
    });
  }
});

describe('Supabase mapping: details', () => {
  const people = TABLE_SPECS.people;

  it('unknown fields are kept under "+name" and can be removed by a patch', () => {
    const t = new FakeTable(people);
    const rec = { ...sampleRecord(people), shoeSize: 9 };
    const row = recordToRow(people, rec, { withBase: false });
    expect((row.extra as Record<string, unknown>)['+shoeSize']).toBe(9);
    t.insert(row);
    t.update(ID, patchToRow(people, { shoeSize: undefined } as never));
    expect('shoeSize' in rowToRecord(people, t.read(ID))).toBe(false);
  });

  it('a missing nullable field is marked, so it does not come back as null', () => {
    const rec = sampleRecord(people);
    delete rec.birthDate;
    const row = recordToRow(people, rec, { withBase: false });
    expect(row.birth_date).toBeNull();
    expect((row.extra as Record<string, unknown>).birth_date).toEqual(UNDEFINED_MARKER);
  });

  it('a null in a field that is never null is kept as null (not dropped)', () => {
    const rec = { ...sampleRecord(people), firstName: null };
    const t = new FakeTable(people);
    const back = rowToRecord(people, t.insert(recordToRow(people, rec, { withBase: false })));
    expect((back as unknown as { firstName: unknown }).firstName).toBeNull();
  });

  it('values that fit are in their columns, not in extra', () => {
    const row = recordToRow(people, sampleRecord(people), { withBase: false });
    expect(row.extra).toEqual({});
    expect(row.birth_date).toBe('2026-02-28');
  });

  it('putMany refuses a version that is not a whole number', () => {
    expect(() => recordToRow(people, { ...sampleRecord(people), version: 'two', createdAt: '', updatedAt: '' }, { withBase: true }))
      .toThrow(/version/);
  });

  it('ids: uuid tables need a canonical uuid; settings uses "settings"', () => {
    expect(validId(people, ID)).toBe(true);
    expect(validId(people, ID.toUpperCase())).toBe(false);
    expect(validId(people, 'local-admin')).toBe(false);
    expect(validId(TABLE_SPECS.settings, 'settings')).toBe(true);
    expect(validId(TABLE_SPECS.settings, ID)).toBe(false);
    expect(isUuid(OTHER)).toBe(true);
    expect(isCanonicalTimestamp('2026-01-01T00:00:00.000Z')).toBe(true);
    expect(isCanonicalTimestamp('2026-01-01T00:00:00Z')).toBe(false);
  });

  it('the select list never includes server-only columns', () => {
    expect(selectList(TABLE_SPECS.users)).not.toContain('auth_user_id');
    expect(selectList(TABLE_SPECS.users).split(',')).toContain('roles');
  });

  it('records read back query the same as the originals', () => {
    const t = new FakeTable(people);
    const recs = [0, 1, 2].map(i => ({ ...sampleRecord(people), id: `5d6f9a1e-3b7c-4d2e-9f10-11223344556${i}`, lastName: `L${i}` }));
    for (const r of recs) t.insert(recordToRow(people, r, { withBase: false }));
    const back = recs.map(r => rowToRecord(people, t.read(String(r.id))));
    const q = { where: { lastName: { in: ['L0', 'L2'] } }, orderBy: [{ field: 'lastName' as const, dir: 'desc' as const }] };
    expect(applyQuery(back as never[], q as never).map((r: { id: string }) => r.id))
      .toEqual(applyQuery(recs as never[], q as never).map((r: { id: string }) => r.id));
  });
});
