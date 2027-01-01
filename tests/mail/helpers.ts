/** A small school with classes and people, all of it made up (example.org, 555-01xx). */
import { defaultSettings } from '../../src/core/defaults';
import { runMail, type MailDeps, type OutgoingMail } from '../../src/core/mail/engine';
import { MemoryQueue } from '../../src/core/mail/queue';
import type { SendResult } from '../../src/core/mail/smtp';
import { MemoryStore } from '../../src/core/memoryStore';
import type { CommunicationSettings, Enrollment, Offering, Person, Registration, Settings } from '../../src/core/model';
import { offering, person, presenter, term } from '../helpers/factories';
import { enrollment, registration } from '../people-money/fixtures';

export const ZONE = 'America/New_York';
/** Tuesday, September 1, 2026, 10:00 in the morning at the school. */
export const TUESDAY = new Date('2026-09-01T14:00:00.000Z');

export interface School {
  store: MemoryStore;
  queue: MemoryQueue;
  sent: OutgoingMail[];
  deps: MailDeps;
  /** What the mail account says to an address; 'sent' otherwise. */
  answers: Map<string, SendResult>;
  at(now: Date | string): void;
  run(): ReturnType<typeof runMail>;
  set(c: Partial<CommunicationSettings>, over?: Partial<Settings>): Promise<void>;
}

export async function school(c: Partial<CommunicationSettings> = {}): Promise<School> {
  const store = new MemoryStore();
  await store.open();
  const s = defaultSettings('2026-08-01T12:00:00.000Z');
  await store.collection('settings').putMany([{
    ...s, timezone: ZONE, setupCompletedAt: s.createdAt,
    org: {
      name: 'Example Lifelong Learning', shortName: 'Example School', phone: '5555550100', email: 'office@example.org',
      street: '100 Example Avenue', city: 'Lakeside', state: 'OH', zip: '44101', checksPayableTo: 'Example School',
    },
    communications: { ...s.communications, ...c },
  }]);
  const queue = new MemoryQueue(store);
  queue.current = { on: true, since: '2026-08-01T00:00:00.000Z', siteUrl: 'https://school.example.org/' };
  let now = TUESDAY;
  const sent: OutgoingMail[] = [];
  const answers = new Map<string, SendResult>();
  const deps: MailDeps = {
    store, queue, now: () => now, oneClickUrl: t => `https://server.example.org/mail?leave=${t}`,
    send: async mail => {
      const r = answers.get(mail.to.email) ?? answers.get('*') ?? { result: 'sent' as const };
      if (r.result === 'sent') sent.push(mail);
      return r;
    },
  };
  return {
    store, queue, sent, deps, answers, at: x => { now = new Date(x); }, run: () => runMail(deps),
    set: async (more, over) => {
      const cur = (await store.collection('settings').get('settings'))!;
      await store.collection('settings').update('settings', { ...over, communications: { ...cur.communications, ...more } });
    },
  };
}

export const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** Two classes of this fall with a room and a presenter. */
export async function classes({ store }: Pick<School, 'store'>, over: { a?: Partial<Offering>; b?: Partial<Offering> } = {}) {
  const fall = await store.collection('terms').insert({ ...term(), id: ID(900) });
  const teacher = await store.collection('presenters').insert({ ...presenter({ email: 'robin@example.org' }), id: ID(901) });
  const hall = await store.collection('venues').insert({ id: ID(902), name: 'Example Hall', room: 'Room 2', street: '1 Sample Road', city: 'Lakeside', capacity: 40, active: true });
  // Tuesdays, September 8 to October 13.
  const a = await store.collection('offerings').insert({ ...offering({ termId: fall.id, presenterIds: [teacher.id], venueId: hall.id, ...over.a }), id: ID(1) });
  const b = await store.collection('offerings').insert({
    ...offering({
      termId: fall.id, number: '210', title: 'An Evening of Songs', kind: 'performance', feeCents: 4000, venueId: hall.id,
      schedule: { kind: 'single', date: '2026-09-08', start: '19:00', end: null }, ...over.b,
    }), id: ID(2),
  });
  return { fall, teacher, hall, a, b };
}

let serial = 100;
/** Somebody with a registration for these offerings. `createdAt` is a day before TUESDAY. */
export async function registered(
  { store }: Pick<School, 'store'>, p: Partial<Person>, places: { of: Offering; status?: Enrollment['status']; position?: number }[], reg: Partial<Registration> = {},
) {
  const who = await store.collection('people').insert(person({ id: ID(serial += 1), ...p }));
  const total = places.filter(x => (x.status ?? 'enrolled') === 'enrolled').reduce((n, x) => n + x.of.feeCents, 0);
  const at = reg.submittedAt ?? '2026-08-31T14:00:00.000Z';
  const r: Registration = {
    ...registration(who.id, { termId: ID(900), source: 'online', totalCents: total, submittedAt: at }), id: ID(serial += 1), createdAt: at, updatedAt: at, version: 1, ...reg,
  } as Registration;
  await store.collection('registrations').putMany([r]);
  const enrollments: Enrollment[] = [];
  for (const x of places) {
    enrollments.push(await store.collection('enrollments').insert({
      ...enrollment(who.id, x.of.id, { registrationId: r.id, priceCents: x.of.feeCents, status: x.status ?? 'enrolled', waitlistPosition: x.position ?? null }), id: ID(serial += 1),
    }));
  }
  return { person: who, reg: r, enrollments };
}
