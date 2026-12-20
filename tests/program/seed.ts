/**
 * Fictional data for the program screen tests (example.org, 555-01xx only).
 */
import type {
  Enrollment, Host, NewRecord, NumberingSeries, Offering, Person, Presenter, Term, Venue,
} from '../../src/core/model';
import { SETTINGS_ID } from '../../src/core/model';
import type { DataStore } from '../../src/core/store';
import { offering, person, presenter, term } from '../helpers/factories';

export interface ProgramSeed {
  fall: Term;
  spring: Term;
  lectures: NumberingSeries;
  courses: NumberingSeries;
  robin: Presenter;
  lee: Presenter;
  library: Host;
  roomA: Venue;
  painting: Offering;
  birds: Offering;
  springTalk: Offering;
  people: Person[];
}

export function enrollment(offeringId: string, personId: string, over: Partial<NewRecord<Enrollment>> = {}): NewRecord<Enrollment> {
  return { registrationId: null, personId, offeringId, priceCents: 8500, status: 'enrolled', waitlistPosition: null, custom: {}, ...over };
}

/** Two terms (Fall 2026 current), two numbering series, presenters, a host, a room and three offerings. */
export async function seedProgram(store: DataStore): Promise<ProgramSeed> {
  const fall = await store.collection('terms').insert(term({ name: 'Fall 2026', code: 'F26', sequence: 1, startDate: '2026-09-01', endDate: '2026-12-15' }));
  const spring = await store.collection('terms').insert(term({ name: 'Spring 2027', code: 'S27', sequence: 2, startDate: '2027-01-12', endDate: '2027-05-15', status: 'planning' }));
  await store.collection('settings').update(SETTINGS_ID, { currentTermId: fall.id });
  const lectures = await store.collection('series').insert({ name: 'One-time events', pattern: '{term.seq}{n:00}', start: 0, end: 35, kinds: ['lecture', 'workshop'], perTerm: true, active: true });
  const courses = await store.collection('series').insert({ name: 'Courses', pattern: '{term.seq}{n:00}', start: 50, end: 60, kinds: ['course'], perTerm: true, active: true });
  const robin = await store.collection('presenters').insert(presenter({ name: 'Dr. Robin Example', email: 'robin@example.org', phone: '555-0110', defaultFeeCents: 15000 }));
  const lee = await store.collection('presenters').insert(presenter({ name: 'Lee Sample', bio: 'Birdwatcher and author.', defaultFeeCents: 0 }));
  const library = await store.collection('hosts').insert({ name: 'Example Public Library', kind: 'organization', contactName: 'Sam Example', email: 'library@example.org', phone: '555-0120', active: true });
  const roomA = await store.collection('venues').insert({ name: 'Community Hall', room: 'Room A', capacity: 30, active: true });
  const painting = await store.collection('offerings').insert(offering({
    termId: fall.id, number: '150', title: 'Painting for Beginners', presenterIds: [robin.id], venueId: roomA.id, hostId: library.id, capacity: 3,
  }));
  const birds = await store.collection('offerings').insert(offering({
    termId: fall.id, number: '101', title: 'Birds of the Valley', kind: 'lecture', category: 'Science', presenterIds: [lee.id],
    schedule: { kind: 'single', date: '2026-09-10', start: '14:00', end: '15:30' }, capacity: null, feeCents: 1500, doorPriceCents: 2000,
    presenterFeeCents: 5000,
  }));
  const springTalk = await store.collection('offerings').insert(offering({
    termId: spring.id, number: '201', title: 'Spring Garden Talk', kind: 'lecture', schedule: { kind: 'tba' },
  }));
  const people: Person[] = [];
  for (const [i, [first, last]] of [['Pat', 'Sample'], ['Chris', 'Example'], ['Jo', 'Testcase']].entries()) {
    people.push(await store.collection('people').insert(person({
      firstName: first, lastName: last, email: `${first.toLowerCase()}@example.org`, phone: `555-014${i}`,
    })));
  }
  await store.collection('enrollments').insert(enrollment(painting.id, people[0].id));
  await store.collection('enrollments').insert(enrollment(painting.id, people[1].id));
  await store.collection('enrollments').insert(enrollment(birds.id, people[2].id, { priceCents: 1500 }));
  return { fall, spring, lectures, courses, robin, lee, library, roomA, painting, birds, springTalk, people };
}
