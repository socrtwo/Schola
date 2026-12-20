import { describe, expect, it } from 'vitest';
import { students, type RegistrationRecord } from '../src/data/sampleData';
import {
  extraEnrollmentCounts, groupRegistrationsByPerson, rosterFor, samePerson,
} from '../src/utils/enrollment';

let seq = 0;
/** A registration as the wizard or paper-entry mode stores it. Made-up people only. */
function reg(studentName: string, courseIds: string[], extra: Partial<RegistrationRecord> = {}): RegistrationRecord {
  seq += 1;
  return {
    id: `reg-test-${seq}`,
    mode: 'online',
    studentName,
    email: '',
    phone: '',
    courseIds,
    expectedAmount: 0,
    amountEnclosed: 0,
    recordedAt: 1_700_000_000_000 + seq,
    confirmationSent: false,
    ...extra,
  };
}

const COURSE = 'test-course-1';

describe('samePerson', () => {
  it('never treats a shared name alone as the same person', () => {
    expect(samePerson({ name: 'Pat Example', email: 'pat1@example.org' }, { name: 'Pat Example', email: 'pat2@example.org' })).toBe(false);
    expect(samePerson({ name: 'Pat Example' }, { name: 'Pat Example' })).toBe(false);
    expect(samePerson({ name: 'Pat Example', phone: '' }, { name: 'pat  example', phone: '' })).toBe(false);
  });

  it('matches the same name with the same email, ignoring case and spacing', () => {
    expect(samePerson({ name: 'Pat Example', email: 'Pat@Example.org ' }, { name: ' pat   example', email: 'pat@example.org' })).toBe(true);
  });

  it('matches the same name with the same phone number however it is written', () => {
    expect(samePerson({ name: 'Pat Example', phone: '(555) 010-1234' }, { name: 'Pat Example', phone: '1-555-010-1234' })).toBe(true);
    expect(samePerson({ name: 'Pat Example', phone: '555-0101' }, { name: 'Pat Example', phone: '555-0102' })).toBe(false);
  });

  it('does not merge different names that share an email (for example a couple)', () => {
    expect(samePerson({ name: 'Pat Example', email: 'home@example.org' }, { name: 'Sam Example', email: 'home@example.org' })).toBe(false);
  });
});

describe('class rosters and seat counts', () => {
  it('keeps two different people who share a name as two people, two seats', () => {
    const first = reg('Pat Example', [COURSE], { email: 'pat.one@example.org' });
    const second = reg('Pat Example', [COURSE], { email: 'pat.two@example.org' });
    const roster = rosterFor(COURSE, [first, second]);
    expect(roster).toHaveLength(2);
    expect(roster.map(p => p.email)).toEqual(['pat.one@example.org', 'pat.two@example.org']);
    // Keys are stored in attendance records: the first person keeps the key
    // earlier versions gave them; the second gets a distinct one.
    expect(roster[0].key).toBe('r-pat example');
    expect(roster[1].key).toBe(`r-pat example~${second.id}`);
    expect(extraEnrollmentCounts([first, second])[COURSE]).toBe(2);
  });

  it('keeps the first person\'s key when a namesake registers later, whatever order records are stored in', () => {
    const first = reg('Pat Example', [COURSE], { email: 'pat.one@example.org' });
    const second = reg('Pat Example', [COURSE], { email: 'pat.two@example.org' });
    // Registrations are stored newest first.
    const roster = rosterFor(COURSE, [second, first]);
    expect(roster.find(p => p.key === 'r-pat example')?.email).toBe('pat.one@example.org');
  });

  it('counts the same person registering twice only once', () => {
    const a = reg('Pat Example', [COURSE], { email: 'pat@example.org' });
    const b = reg('pat example', [COURSE], { email: 'PAT@example.org', mode: 'paper' });
    expect(rosterFor(COURSE, [a, b])).toHaveLength(1);
    expect(extraEnrollmentCounts([a, b])[COURSE]).toBe(1);
  });

  it('never merges a registration that has no email or phone into anyone else', () => {
    const a = reg('Pat Example', [COURSE], { mode: 'paper' });
    const b = reg('Pat Example', [COURSE], { mode: 'paper' });
    expect(rosterFor(COURSE, [a, b])).toHaveLength(2);
  });

  it('matches a directory member only by name AND email or phone', () => {
    const member = students.find(s => s.enrolledCourses.length > 0 && s.email)!;
    const courseId = member.enrolledCourses[0];
    const directoryCount = students.filter(s => s.enrolledCourses.includes(courseId)).length;

    const sameMember = reg(member.name, [courseId], { email: member.email.toUpperCase() });
    expect(rosterFor(courseId, [sameMember])).toHaveLength(directoryCount);
    expect(extraEnrollmentCounts([sameMember])[courseId]).toBeUndefined();

    const namesake = reg(member.name, [courseId], { email: 'someone.else@example.org' });
    const roster = rosterFor(courseId, [namesake]);
    expect(roster).toHaveLength(directoryCount + 1);
    expect(roster.filter(p => p.name === member.name).map(p => p.source).sort()).toEqual(['directory', 'registration']);
    expect(extraEnrollmentCounts([namesake])[courseId]).toBe(1);
  });

  it('gives every roster entry a unique key', () => {
    const regs = [
      reg('Pat Example', [COURSE], { email: 'a@example.org' }),
      reg('Pat Example', [COURSE], { email: 'b@example.org' }),
      reg('Pat Example', [COURSE], { phone: '555-0103' }),
      reg('Pat Example', [COURSE]),
    ];
    const keys = rosterFor(COURSE, regs).map(p => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toHaveLength(4);
  });
});

describe('grouping registrations by person', () => {
  it('groups by name and contact detail, oldest first', () => {
    const a = reg('Pat Example', ['c1'], { email: 'pat@example.org' });
    const b = reg('Pat Example', ['c2'], { email: 'other.pat@example.org' });
    const c = reg('PAT EXAMPLE', ['c3'], { email: 'pat@example.org' });
    const groups = groupRegistrationsByPerson([c, b, a]);
    expect(groups.map(g => g.map(r => r.id))).toEqual([[a.id, c.id], [b.id]]);
  });
});
