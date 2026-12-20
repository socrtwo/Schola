/**
 * Builders for test records. All names, addresses and numbers are fictional
 * (example.org, 555-01xx). Never put real personal information in tests.
 */
import type {
  NewRecord, Offering, Person, Presenter, Term,
} from '../../src/core/model';

export function person(over: Partial<NewRecord<Person>> = {}): NewRecord<Person> {
  return {
    firstName: 'Pat', lastName: 'Sample', email: 'pat@example.org', phone: '555-0101',
    birthDate: null, memberStatus: 'member', memberSince: null,
    contactPrefs: { email: true, sms: false, mail: true }, mergedIntoId: null, custom: {}, ...over,
  };
}

export function term(over: Partial<NewRecord<Term>> = {}): NewRecord<Term> {
  return {
    name: 'Fall 2026', code: '1', sequence: 1, startDate: '2026-09-01', endDate: '2026-12-15',
    registrationOpens: null, registrationCloses: null, status: 'open', ...over,
  };
}

export function presenter(over: Partial<NewRecord<Presenter>> = {}): NewRecord<Presenter> {
  return {
    name: 'Dr. Robin Example', bio: 'Retired professor of history.', defaultFeeCents: 10000,
    taxFormOnFile: false, active: true, custom: {}, ...over,
  };
}

export function offering(over: Partial<NewRecord<Offering>> = {}): NewRecord<Offering> {
  return {
    termId: null, number: '101', title: 'Painting for Beginners', description: 'Watercolor basics.',
    kind: 'course', category: 'Arts', status: 'published', presenterIds: [], hostId: null, venueId: null,
    schedule: {
      kind: 'weekly', firstDate: '2026-09-08', everyNWeeks: 1, count: 6, until: null, skipDates: [],
      start: '10:00', end: '12:00',
    },
    capacity: 20, feeCents: 8500, memberFeeCents: null, doorPriceCents: null,
    presenterFeeCents: 30000, otherCostCents: 0, custom: {}, ...over,
  };
}
