import { describe, expect, it } from 'vitest';
import type { Enrollment, Person } from '../../src/core/model';
import { offeringGridRows } from '../../src/core/offeringGrid';
import { COLLECTION_ACCESS } from '../../src/core/reports/access';
import { ReportContext, type ReportCollection, type ReportRecords } from '../../src/core/reports/context';
import { readDefinition } from '../../src/core/reports/definition';
import { attendanceRows, enrollmentRows, registrationsBySource, sliceTerm, totalCents, type ReportData } from '../../src/core/reports/figures';
import { possibleParts, READY, runParts } from '../../src/core/reports/ready';
import { definitionProblems, groupable, recordsNeeded, runReport } from '../../src/core/reports/run';
import { fieldCatalog, SUBJECTS, subjectsFor } from '../../src/core/reports/subjects';
import { ROLES, type Role } from '../../src/core/roles';
import { contextOf, definition, demo, MADE_AT, run, TODAY } from './helpers';

const data = demo();
const terms = data.terms!;
const fall = terms.find(t => t.name === 'Fall 2026')!;
const old: ReportData = {
  offerings: data.offerings!, enrollments: data.enrollments!, registrations: data.registrations!, payments: data.payments!,
  sessions: data.sessions!, attendance: data.attendance!, people: data.people!,
} as ReportData;
const inFall = { mode: 'chosen' as const, ids: [fall.id] };

describe('a report shows the same figures as the other screens', () => {
  const slice = sliceTerm(old, fall.id);

  it('registrations by how they came in', () => {
    const { table } = run({
      subject: 'registrations', layout: 'totals', groups: [{ field: 'registration.source' }], measures: [{ op: 'count' }], terms: inFall,
      filters: [{ field: 'registration.status', op: 'is-not', values: ['cancelled'] }],
    }, data);
    const want = registrationsBySource(slice);
    expect(table.total![1]).toBe(want.total);
    expect(table.rows.map(r => r[1])).toEqual(want.rows.filter(r => r.count > 0).map(r => r.count));
  });

  it('places in each offering', () => {
    const { table } = run({ subject: 'offerings', columns: ['offering.title', 'offering.enrolled', 'offering.waitlisted'], terms: inFall, sort: { by: 'offering.number', dir: 'asc' } }, data);
    expect(table.rows).toEqual(enrollmentRows(slice).map(r => [r.offering.title, r.enrolled, r.waitlisted]));
  });

  it('money received and attendance', () => {
    const paid = run({ subject: 'payments', layout: 'totals', measures: [{ op: 'sum', field: 'payment.amountCents' }], terms: inFall }, data);
    expect(paid.table.rows[0][0]).toBe(totalCents(slice.payments));
    const { table } = run({ subject: 'offerings', columns: ['offering.title', 'offering.present', 'offering.walkIns'], terms: inFall, sort: { by: 'offering.number', dir: 'asc' } }, data);
    const want = attendanceRows(slice, data.sessions!, data.attendance!);
    for (const w of want) expect(table.rows.find(r => r[0] === w.offering.title)).toEqual([w.offering.title, w.present, w.walkIns]);
    expect(want.length).toBeGreaterThan(10);
  });

  it('the offerings grid', () => {
    const { cx, viewer, settings } = contextOf(data);
    const grid = READY.find(r => r.key === 'grid')!;
    const part = { ...grid.parts[0], terms: inFall };
    const { doc } = runReport(part, fieldCatalog('offerings', settings, viewer), cx, MADE_AT);
    const offerings = data.offerings!.filter(o => o.termId === fall.id && o.status !== 'draft');
    const want = offeringGridRows({
      offerings, presenters: data.presenters!, hosts: data.hosts!, enrollments: data.enrollments!, sessions: data.sessions!, attendance: data.attendance!, expenses: data.expenses!,
    });
    const { columns, rows } = doc.sections[0].table;
    expect(columns).toHaveLength(15);
    expect(rows).toHaveLength(want.length);
    for (const w of want) {
      const r = rows.find(x => x[0] === w.number)!;
      expect([r[1], r[9], r[14]]).toEqual([w.title, w.registered, w.profitCents]);
    }
  });
});

describe('any field', () => {
  const { cx, viewer, settings } = contextOf(data);

  it.each(SUBJECTS.map(s => [s.key] as const))('%s: every field can be listed, and grouped by, without losing a record', key => {
    const catalog = fieldCatalog(key, settings, viewer);
    expect(catalog.hidden.size).toBe(0);
    const columns = [...catalog.fields.keys()];
    const list = runReport(definition({ subject: key, columns }), catalog, cx, MADE_AT);
    expect(list.doc.sections[0].table.columns).toHaveLength(columns.length);
    for (const f of catalog.fields.values()) {
      if (!groupable(f)) continue;
      const def = definition({ subject: key, layout: 'totals', groups: [{ field: f.key }], measures: [{ op: 'count' }] });
      const all = runReport(definition({ subject: key, columns: [f.key] }), catalog, cx, MADE_AT).records;
      const { table } = runReport(def, catalog, cx, MADE_AT).doc.sections[0];
      expect(table.rows.reduce((n, r) => n + (r[1] as number), 0), f.key).toBe(all);
    }
  });

  it('asks for every collection a field needs', () => {
    for (const s of SUBJECTS) {
      const catalog = fieldCatalog(s.key, settings, viewer);
      for (const f of catalog.fields.values()) {
        const def = definition({ subject: s.key, columns: [f.key], terms: s.terms ? inFall : { mode: 'all' } });
        const names = recordsNeeded(def, catalog, viewer.reads);
        const { settings: _s, ...rest } = data;
        const some = Object.fromEntries(names.map(n => [n, (rest as ReportRecords)[n] ?? []])) as ReportRecords;
        const few = runReport(def, catalog, new ReportContext(some, settings, viewer, TODAY), MADE_AT);
        const full = runReport(def, catalog, cx, MADE_AT);
        expect(few.doc.sections[0].table, `${s.key}: ${f.key}`).toEqual(full.doc.sections[0].table);
      }
    }
  });

  it('includes fields the school has added itself', () => {
    const own = structuredClone(data);
    own.settings![0] = { ...own.settings![0], customFields: [{ key: 'shirt', entity: 'person', label: 'Shirt size', type: 'choice', options: ['S', 'M'], order: 1 }] } as never;
    own.people![0] = { ...own.people![0], custom: { shirt: 'M' } };
    const { table } = run({ subject: 'places', layout: 'totals', groups: [{ field: 'person.custom:shirt' }], measures: [{ op: 'distinct', field: 'place.personId' }] }, own);
    expect(table.rows.map(r => r[0])).toEqual(['M', 'Not recorded']);
  });
});

describe('who sees what', () => {
  it.each(ROLES.map(r => [r] as const))('%s: ready-made reports use only what the account shows', (role: Role) => {
    const { cx, viewer, settings } = contextOf(data, [role]);
    // As a server would: only the collections this account may read.
    const allowed = Object.fromEntries(Object.entries(cx.records).filter(([k]) => k in COLLECTION_ACCESS && viewer.reads(k as ReportCollection))) as ReportRecords;
    const mine = new ReportContext(allowed, settings, viewer, TODAY);
    const catalogOf = (s: Parameters<typeof fieldCatalog>[0]) => fieldCatalog(s, settings, viewer);
    const reads = (s: Parameters<typeof fieldCatalog>[0]) => subjectsFor(viewer).some(x => x.key === s);
    for (const r of READY) {
      const parts = possibleParts(r, catalogOf, reads);
      if (!parts.length) continue;
      const doc = runParts(r.title, parts, catalogOf, mine, {}, MADE_AT);
      const text = JSON.stringify(doc);
      if (!viewer.can('people.viewContact')) for (const p of data.people!) if (p.phone) expect(text, r.key).not.toContain(p.phone);
      if (!viewer.can('people.viewContact') && !viewer.can('people.viewEmail')) for (const p of data.people!) if (p.email) expect(text, r.key).not.toContain(p.email);
    }
  });

  it('a private field is left out of a list, and the report says so', () => {
    const { doc } = run({ subject: 'people', columns: ['person.name', 'person.phone'] }, data, ['reports']);
    expect(doc.sections[0].table.columns.map(c => c.key)).toEqual(['person.name']);
    expect(doc.notes.join(' ')).toMatch(/“Phone” is left out: your account does not show private details/);
  });

  it('a report that picks its lines by a private field is refused, not made with other lines', () => {
    const { viewer, settings } = contextOf(data, ['reports']);
    const def = definition({ subject: 'people', columns: ['person.name'], filters: [{ field: 'person.phone', op: 'not-empty' }] });
    expect(definitionProblems(def, fieldCatalog('people', settings, viewer)).join(' ')).toMatch(/picks its lines by “Phone”/);
  });
});

describe('people', () => {
  const twins = structuredClone(data);
  const [a, b] = twins.people! as Person[];
  Object.assign(b, { firstName: a.firstName, lastName: a.lastName });

  it('two people of the same name stay two', () => {
    const { table } = run({ subject: 'places', layout: 'totals', groups: [{ field: 'person.name' }], measures: [{ op: 'count' }], filters: [{ field: 'person.lastName', op: 'is', values: [a.lastName] }] }, twins);
    const same = table.rows.filter(r => String(r[0]).startsWith(`${a.firstName} ${a.lastName}`));
    expect(same).toHaveLength(2);
    expect(same[0][0]).not.toBe(same[1][0]);
    const all = run({ subject: 'places', layout: 'totals', measures: [{ op: 'distinct', field: 'place.personId' }] }, twins).table.rows[0][0];
    expect(all).toBe(run({ subject: 'places', layout: 'totals', measures: [{ op: 'distinct', field: 'place.personId' }] }, data).table.rows[0][0]);
  });

  it('a record merged into another counts as that person', () => {
    const merged = structuredClone(data);
    const holders = [...new Set((merged.enrollments! as Enrollment[]).map(e => e.personId))];
    const two = merged.people!.filter(p => holders.includes(p.id)).slice(0, 2);
    two[1].mergedIntoId = two[0].id;
    const count = (d: typeof data) => run({ subject: 'places', layout: 'totals', measures: [{ op: 'distinct', field: 'place.personId' }] }, d).table.rows[0][0] as number;
    expect(count(merged)).toBe(count(data) - 1);
    expect(run({ subject: 'people', columns: ['person.name'] }, merged).records).toBe(run({ subject: 'people', columns: ['person.name'] }, data).records - 1);
  });
});

describe('comparing', () => {
  const bySource = { subject: 'registrations' as const, layout: 'totals' as const, groups: [{ field: 'registration.source' }], measures: [{ op: 'count' as const }] };

  it('puts two terms side by side with the change, and each side equals that term alone', () => {
    const { table } = run({ ...bySource, compare: 'terms', terms: { mode: 'current-previous' } }, data);
    expect(table.columns.map(c => c.label)).toEqual(['How it came in', 'Fall 2026', 'Spring 2027', 'Change', 'Change in %']);
    const alone = run({ ...bySource, terms: inFall }, data).table;
    expect(table.total![1]).toBe(alone.total![1]);
    for (const r of table.rows) {
      expect(r[3]).toBe((r[2] as number) - (r[1] as number));
      if (r[1]) expect(r[4]).toBeCloseTo((r[3] as number) / (r[1] as number));
    }
  });

  it('compares years by a date, and says when there is only one', () => {
    const { table, doc } = run({ ...bySource, groups: [{ field: 'registration.submittedAt', by: 'month-of-year' }], compare: 'years' }, data);
    expect(table.columns.slice(1).every(c => /^\d{4}$|^Change/.test(c.label))).toBe(true);
    if (table.columns.length === 2) expect(doc.notes.join(' ')).toMatch(/Only one year/);
  });

  it('adds up as it goes, and stops where a term has nothing more', () => {
    const { table } = run({ ...bySource, groups: [{ field: 'registration.week' }], compare: 'terms', running: true, terms: { mode: 'current-previous' } }, data);
    const fallRuns = table.rows.map(r => r[1]).filter((v): v is number => v !== null);
    expect([...fallRuns].sort((x, y) => x - y)).toEqual(fallRuns);
    expect(fallRuns[fallRuns.length - 1]).toBe(run({ ...bySource, terms: inFall }, data).table.total![1]);
    expect(table.rows[table.rows.length - 1][2]).toBeNull();
  });
});

describe('choosing', () => {
  it('conditions: all, any, between, empty', () => {
    const fees = (filters: never[], match: 'all' | 'any' = 'all') => run({ subject: 'offerings', columns: ['offering.title', 'offering.feeCents'], filters, match }, data).table.rows.map(r => r[1] as number);
    const between = fees([{ field: 'offering.feeCents', op: 'between', values: ['10', '$25.00'] }] as never[]);
    expect(between.length).toBeGreaterThan(0);
    expect(between.every(c => c >= 1000 && c <= 2500)).toBe(true);
    const any = fees([{ field: 'offering.feeCents', op: 'is', values: ['0'] }, { field: 'offering.feeCents', op: 'more', values: ['25'] }] as never[], 'any');
    expect(any.every(c => c === 0 || c > 2500)).toBe(true);
    expect(any.length + run({ subject: 'offerings', columns: ['offering.title'], filters: [{ field: 'offering.feeCents', op: 'more', values: ['0'] }, { field: 'offering.feeCents', op: 'at-most', values: ['25'] }] }, data).table.rows.length)
      .toBe(run({ subject: 'offerings', columns: ['offering.title'] }, data).table.rows.length);
  });

  it('a condition that cannot be read is refused', () => {
    const { viewer, settings } = contextOf(data);
    const def = definition({ subject: 'offerings', columns: ['offering.title'], filters: [{ field: 'offering.feeCents', op: 'more', values: ['ten'] }] });
    expect(definitionProblems(def, fieldCatalog('offerings', settings, viewer))).toEqual(['The condition on “Fee” has something that cannot be read as an amount of money.'].map(() => expect.stringMatching(/cannot be read as an amount of money/)));
  });

  it('meetings are looked up in a term that has begun', () => {
    expect(run({ subject: 'attendance', layout: 'totals', measures: [{ op: 'count' }], terms: { mode: 'begun' } }, data).doc.covers).toEqual(['Term: Fall 2026']);
  });

  it('only the first lines, with the total of all of them', () => {
    const all = run({ subject: 'offerings', columns: ['offering.title', 'offering.enrolled'], terms: inFall }, data).table;
    const top = run({ subject: 'offerings', columns: ['offering.title', 'offering.enrolled'], terms: inFall, top: 3, sort: { by: 'offering.enrolled', dir: 'desc' } }, data);
    expect(top.table.rows).toHaveLength(3);
    expect(top.table.rows[0][1]).toBe(Math.max(...all.rows.map(r => r[1] as number)));
  });
});

describe('definitions read from storage', () => {
  it('every ready-made report survives being saved and read', () => {
    for (const p of READY.flatMap(r => r.parts)) expect(readDefinition(JSON.parse(JSON.stringify(p)))).toEqual({ ...p, title: p.title });
  });

  it('keeps nothing it does not know', () => {
    expect(readDefinition(null)).toBeNull();
    expect(readDefinition({ v: 2, subject: 'people' })).toBeNull();
    expect(readDefinition({ v: 1, subject: 'secrets' })).toBeNull();
    const d = readDefinition({ v: 1, subject: 'people', columns: ['a', 5, 'a'], filters: [{ field: 'x', op: 'drop table' }], top: -4, chart: 'pie', terms: { mode: 'never' }, evil: 1 })!;
    expect(d).toMatchObject({ columns: ['a'], filters: [], top: null, chart: 'none', terms: { mode: 'all' } });
    expect(d).not.toHaveProperty('evil');
  });
});
