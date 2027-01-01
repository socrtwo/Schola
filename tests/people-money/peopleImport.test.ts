import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../../src/core/memoryStore';
import type { CustomFieldDef, Person } from '../../src/core/model';
import { applyPeopleImport, planPeopleImport } from '../../src/pages/admin/people/peopleImport';
import { peopleExportRows } from '../../src/pages/admin/people/exportPeople';
import { toCsv } from '../../src/pages/admin/people/csv';
import { person } from '../helpers/factories';
import { rec } from './fixtures';

const P = (id: string, over: Partial<Person>) => rec(id, { ...person(), ...over }) as Person;
const shirt: CustomFieldDef = { key: 'shirt', label: 'T-shirt size', entity: 'person', type: 'choice', options: ['S', 'M', 'L'], order: 1 };

describe('planPeopleImport', () => {
  const existing = [
    P('1', { firstName: 'Ann', lastName: 'Lee', email: 'ann@example.org', phone: '', city: '' }),
    P('2', { firstName: 'Bo', lastName: 'Park', email: 'bo@example.org', phone: '555-0102' }),
    P('3', { firstName: 'Old', lastName: 'Record', email: 'old@example.org', mergedIntoId: '1' }),
  ];

  it('matches only by name AND email or phone; a name alone makes a new, flagged person', () => {
    const csv = [
      'First Name,Last Name,Email,Phone Number,City,DOB,Member Status,T-shirt size,Favourite colour',
      'Ann,Lee,ANN@example.org,,Springfield,3/14/1950,member,M,blue', // same person: fills blanks
      'Ann,Lee,ann.lee@example.org,,,,,,', // same name only: new, flagged
      'Bo,Parker,bo@example.org,,,,,,', // same email, other name: new, flagged
      'Cy,Ng,cy@example.org,555-0103,,,,,', // new
      ',Nameless,x@example.org,,,,,,', // skipped
      'Di,Fox,not-an-email,,,,,,', // skipped
      'Cy,Ng,CY@example.org,,,,,,', // same as line 5: skipped
      'Old,Record,old@example.org,,,,,,', // matches only a merged record: new
    ].join('\n');
    const plan = planPeopleImport(csv, existing, [shirt]);
    expect(plan.rows).toBe(8);
    expect(plan.matched.map(m => [m.line, m.person.id, m.fill])).toEqual([
      [2, '1', { city: 'Springfield', birthDate: '1950-03-14', custom: { shirt: 'M' } }],
    ]);
    expect(plan.toAdd.map(r => [r.line, `${r.record.firstName} ${r.record.lastName}`, r.possibleDuplicate])).toEqual([
      [3, 'Ann Lee', true], [4, 'Bo Parker', true], [5, 'Cy Ng', false], [9, 'Old Record', false],
    ]);
    expect(plan.problems.map(p => p.line)).toEqual([6, 7, 8]);
    expect(plan.problems[1].message).toMatch(/not-an-email/);
    expect(plan.ignoredColumns).toEqual(['Favourite colour']);
  });

  it('never overwrites a recorded detail', () => {
    const plan = planPeopleImport('First Name,Last Name,Email,City\nBo,Park,bo@example.org,Elsewhere', existing);
    expect(plan.matched[0].fill).toEqual({ city: 'Elsewhere' });
    const plan2 = planPeopleImport('First Name,Last Name,Email,Phone\nBo,Park,bo@example.org,555-0199', existing);
    expect(plan2.matched[0].fill).toEqual({});
  });

  it('refuses a row that matches two records that may be duplicates of each other', () => {
    const twice = [...existing, P('4', { firstName: 'Ann', lastName: 'Lee', email: 'ann@example.org' })];
    const plan = planPeopleImport('First Name,Last Name,Email\nAnn,Lee,ann@example.org', twice);
    expect(plan.matched).toEqual([]);
    expect(plan.toAdd).toEqual([]);
    expect(plan.problems[0].message).toMatch(/matches 2 people/);
  });

  it('exports email addresses, and no other contact details, for viewers who may see only email', () => {
    const rows = peopleExportRows(existing, [shirt, { ...shirt, key: 'med', label: 'Medical', sensitive: true, order: 2 }], false, true);
    expect(rows[0].slice(0, 4)).toEqual(['First Name', 'Last Name', 'Student ID', 'Email']);
    expect(rows[0]).not.toContain('Phone');
    expect(rows[0]).not.toContain('Street');
    expect(rows[0]).not.toContain('Medical');
    for (const h of ['Birth Date', 'Accessibility Needs', 'Notes']) {
      expect(rows[0], h).not.toContain(h);
      expect(peopleExportRows(existing, [], false)[0], h).not.toContain(h);
      expect(peopleExportRows(existing, [], true)[0], h).toContain(h);
    }
    expect(rows.slice(1).map(r => r[3])).toEqual(['ann@example.org', 'bo@example.org']);
    // Leaving columns out must not shift the others: every row lines up with the header.
    const priv = [P('9', { firstName: 'Di', lastName: 'Ode', birthDate: '1950-03-14', accessibilityNeeds: 'Ramp', notes: 'Private', howHeard: 'Friend' })];
    const asObject = (t: unknown[][]) => Object.fromEntries(t[0].map((h, i) => [h, t[1][i]]));
    for (const [contact, email] of [[true, true], [false, true], [false, false]] as const) {
      const t = peopleExportRows(priv, [], contact, email);
      expect(t[1]).toHaveLength(t[0].length);
      expect(asObject(t)).toMatchObject({ 'First Name': 'Di', 'Member Status': 'Member', 'Contact by Email': 'Yes', 'How Heard': 'Friend' });
      if (contact) expect(asObject(t)).toMatchObject({ 'Birth Date': '1950-03-14', 'Accessibility Needs': 'Ramp', Notes: 'Private' });
      else expect(t.flat().join('|')).not.toMatch(/1950|Ramp|Private/);
    }
    expect(rows.flat().join(' ')).not.toContain('555-0102');
    expect(peopleExportRows(existing, [], false)[0]).not.toContain('Email');
  });

  it('reads back its own export', () => {
    const rows = peopleExportRows(existing, [shirt], true);
    const plan = planPeopleImport(toCsv(rows), [], [shirt]);
    expect(plan.toAdd.map(r => r.record.email)).toEqual(['ann@example.org', 'bo@example.org']);
    expect(plan.problems).toEqual([]);
    expect(plan.ignoredColumns).toEqual([]);
  });
});

describe('the weekly email', () => {
  it('is a wish of its own in the file, and comes back from it', () => {
    const person = P('1', { firstName: 'Di', lastName: 'Ng', email: 'di@example.org', contactPrefs: { email: true, sms: false, mail: true, weekly: false } });
    const rows = peopleExportRows([person], [], true);
    expect(rows[1][rows[0].indexOf('Weekly Email')]).toBe('No');
    const plan = planPeopleImport(toCsv(rows), [], []);
    expect(plan.toAdd[0].record.contactPrefs).toMatchObject({ email: true, weekly: false });
    // A file without that column says nothing about it.
    expect(planPeopleImport('First Name,Last Name,Email\nEd,Oak,ed@example.org', [], []).toAdd[0].record.contactPrefs?.weekly).toBeUndefined();
  });
});

describe('applyPeopleImport', () => {
  it('adds and fills in, all or nothing, with an audit entry', async () => {
    const s = new MemoryStore();
    const ann = await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Lee', email: 'ann@example.org', city: undefined }));
    const plan = planPeopleImport('First Name,Last Name,Email,City\nAnn,Lee,ann@example.org,Springfield\nCy,Ng,cy@example.org,', await s.collection('people').list());
    const out = await applyPeopleImport(s, null, plan, 'people.csv');
    expect(out).toEqual({ added: 1, updated: 1, flagged: 0 });
    expect((await s.collection('people').get(ann.id))!.city).toBe('Springfield');
    expect(await s.collection('people').count()).toBe(2);
    const [audit] = await s.collection('audit').list();
    expect(audit).toMatchObject({ action: 'import', collection: 'people' });
    expect(audit.summary).toMatch(/1 added, 1 existing/);
  });

  it('saves nothing when a matched record changed since the preview', async () => {
    const s = new MemoryStore();
    const ann = await s.collection('people').insert(person({ firstName: 'Ann', lastName: 'Lee', email: 'ann@example.org', city: undefined }));
    const plan = planPeopleImport('First Name,Last Name,Email,City\nCy,Ng,cy@example.org,\nAnn,Lee,ann@example.org,Springfield', await s.collection('people').list());
    await s.collection('people').update(ann.id, { notes: 'edited meanwhile' });
    await expect(applyPeopleImport(s, null, plan, 'people.csv')).rejects.toThrow(/Someone else changed/);
    expect(await s.collection('people').count()).toBe(1);
    expect(await s.collection('audit').count()).toBe(0);
  });
});
