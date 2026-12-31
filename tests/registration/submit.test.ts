import { describe, expect, it } from 'vitest';
import type { SignedInUser } from '../../src/core/auth';
import { DomainError, StorageError, ValidationError } from '../../src/core/errors';
import { MemoryStore } from '../../src/core/memoryStore';
import {
  cancelEnrollment, cancelRegistration, createLocalPublicApi, promoteFromWaitlist, submitRegistration,
} from '../../src/core/registration';
import { person } from '../helpers/factories';
import { baseInput, counts, fillSeats, FlakyStore, seedSchool, settingsWith, TODAY } from './helpers';

const staff: SignedInUser = { userId: 'u-1', email: 'registrar@example.org', displayName: 'Robin Registrar', roles: ['registrar'], presenterId: null };

describe('submitRegistration', () => {
  it('writes one registration, one enrollment per offering, the new person and the audit trail', async () => {
    const { store, painting, history } = await seedSchool();
    const r = await submitRegistration(store, {
      ...baseInput, firstName: 'Lee', lastName: 'Example', email: 'lee@example.org', phone: '555-0102',
      offeringIds: [painting.id, history.id],
    }, { source: 'online', today: TODAY });
    expect(r.personCreated).toBe(true);
    expect(r.confirmationCode).toMatch(/^[A-Z2-9]{3}-[A-Z2-9]{3}$/);
    expect(r.outcomes).toEqual([
      { offeringId: painting.id, result: 'enrolled', priceCents: 8500 },
      { offeringId: history.id, result: 'enrolled', priceCents: 4000 },
    ]);
    expect(r.totalCents).toBe(12500);
    const reg = await store.collection('registrations').get(r.registrationId);
    expect(reg).toMatchObject({ source: 'online', status: 'submitted', totalCents: 12500, enteredByUserId: null, personId: r.person.id });
    const enrollments = await store.collection('enrollments').list({ where: { registrationId: r.registrationId } });
    expect(enrollments).toHaveLength(2);
    expect(await store.collection('payments').count()).toBe(0);
    const audit = await store.collection('audit').list();
    expect(audit.map(a => [a.collection, a.action, a.userId])).toEqual([
      ['people', 'create', null], ['registrations', 'create', null],
    ]);
    expect(audit[1].summary).toContain(r.confirmationCode);
  });

  it('attaches to the existing person only when name and email (or phone) match', async () => {
    const { store, painting, pat } = await seedSchool();
    const same = await submitRegistration(store, { ...baseInput, phone: '', offeringIds: [painting.id] }, { source: 'online', today: TODAY });
    expect(same.person.id).toBe(pat.id);
    expect(same.personCreated).toBe(false);
    const other = await submitRegistration(store, { ...baseInput, email: 'another.pat@example.org', phone: '555-0150', offeringIds: [painting.id] }, { source: 'online', today: TODAY });
    expect(other.person.id).not.toBe(pat.id);
    expect(other.personCreated).toBe(true);
    expect(await store.collection('people').count()).toBe(2);
  });

  it('keeps differing details in the registration notes instead of overwriting the person', async () => {
    const { store, history, pat } = await seedSchool();
    const r = await submitRegistration(store, { ...baseInput, street: '12 New Street', offeringIds: [history.id] }, { source: 'online', today: TODAY });
    expect(r.registration.notes).toContain('Street: 12 New Street');
    expect((await store.collection('people').get(pat.id))?.street).toBeUndefined();
  });

  it('staff entry records who entered it, the payment, and a payment audit entry', async () => {
    const { store, painting } = await seedSchool();
    const r = await submitRegistration(store, {
      ...baseInput, firstName: 'Sam', lastName: 'Example', email: '', phone: '', offeringIds: [painting.id], person: { kind: 'new' },
    }, { source: 'paper', enteredBy: staff, today: TODAY, payment: { method: 'check', amountCents: 8500, checkNumber: '1042' } });
    expect(r.registration).toMatchObject({ source: 'paper', status: 'confirmed', enteredByUserId: 'u-1' });
    expect(r.payment).toMatchObject({
      amountCents: 8500, method: 'check', checkNumber: '1042', kind: 'registration', receivedOn: TODAY,
      registrationId: r.registrationId, personId: r.person.id, offeringId: painting.id, recordedByUserId: 'u-1',
    });
    const audit = await store.collection('audit').list();
    expect(audit.map(a => a.collection)).toEqual(['people', 'registrations', 'payments']);
    expect(audit.every(a => a.userId === 'u-1')).toBe(true);
  });

  it('a zero payment writes no payment row', async () => {
    const { store, history } = await seedSchool();
    const r = await submitRegistration(store, { ...baseInput, offeringIds: [history.id] }, { source: 'phone', enteredBy: staff, today: TODAY, payment: { method: 'cash', amountCents: 0 } });
    expect(r.payment).toBeNull();
    expect(await store.collection('payments').count()).toBe(0);
  });

  it('fills the last seat, then waitlists in order', async () => {
    const { store, painting } = await seedSchool();
    await fillSeats(store, painting.id, 1);
    const last = await submitRegistration(store, { ...baseInput, offeringIds: [painting.id] }, { source: 'online', today: TODAY });
    expect(last.outcomes[0].result).toBe('enrolled');
    const w1 = await submitRegistration(store, { ...baseInput, firstName: 'Avery', email: 'avery@example.org', phone: '', offeringIds: [painting.id] }, { source: 'online', today: TODAY });
    const w2 = await submitRegistration(store, { ...baseInput, firstName: 'Blair', email: 'blair@example.org', phone: '', offeringIds: [painting.id] }, { source: 'online', today: TODAY });
    expect(w1.outcomes[0]).toEqual({ offeringId: painting.id, result: 'waitlisted', position: 1 });
    expect(w2.outcomes[0]).toEqual({ offeringId: painting.id, result: 'waitlisted', position: 2 });
    expect(w1.totalCents).toBe(0);
    expect(w1.enrollments[0]).toMatchObject({ status: 'waitlisted', waitlistPosition: 1, priceCents: 8500 });
  });

  it('refuses everything with a plain reason and writes nothing', async () => {
    const { store, painting, pat } = await seedSchool();
    await store.collection('enrollments').insert({ registrationId: null, personId: pat.id, offeringId: painting.id, priceCents: 8500, status: 'enrolled', waitlistPosition: null, custom: {} });
    const before = await counts(store);
    const err = await submitRegistration(store, { ...baseInput, offeringIds: [painting.id] }, { source: 'online', today: TODAY }).catch(e => e);
    expect(err).toBeInstanceOf(DomainError);
    expect(err.message).toBe('Nothing was registered. Already registered for this offering.');
    expect(await counts(store)).toEqual(before);
    expect(await store.collection('audit').count()).toBe(0);
  });

  it('rejects bad input with field messages', async () => {
    const { store } = await seedSchool();
    const err = await submitRegistration(store, { firstName: '', lastName: 'Sample', offeringIds: [], acceptWaitlist: false }, { source: 'online', today: TODAY }).catch(e => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(Object.keys(err.fields).sort()).toEqual(['contact', 'firstName', 'offeringIds']);
  });

  it('refuses online registration when the public form is turned off', async () => {
    const { store, painting } = await seedSchool(new MemoryStore(), settingsWith({ publicFormEnabled: false }));
    await expect(submitRegistration(store, { ...baseInput, offeringIds: [painting.id] }, { source: 'online', today: TODAY })).rejects.toThrow(/turned off/);
    // Staff can still enter paper forms.
    await expect(submitRegistration(store, { ...baseInput, offeringIds: [painting.id] }, { source: 'paper', enteredBy: staff, today: TODAY })).resolves.toBeTruthy();
  });

  it('stores custom answers on the person, registration and enrollments they belong to', async () => {
    const settings = settingsWith({}, {
      customFields: [
        { key: 'tshirt', label: 'T-shirt size', entity: 'person', type: 'choice', options: ['S', 'M'], onRegistrationForm: true, order: 1 },
        { key: 'heard', label: 'How did you hear about us?', entity: 'registration', type: 'text', onRegistrationForm: true, order: 2 },
        { key: 'secret', label: 'Not on the form', entity: 'person', type: 'text', order: 3 },
      ],
    });
    const { store, history } = await seedSchool(new MemoryStore(), settings);
    const r = await submitRegistration(store, {
      ...baseInput, firstName: 'Jo', email: 'jo@example.org', phone: '', offeringIds: [history.id], custom: { tshirt: 'M', heard: ' Newsletter ', secret: 'x' },
    }, { source: 'online', today: TODAY });
    expect(r.person.custom).toEqual({ tshirt: 'M' });
    expect(r.registration.custom).toEqual({ heard: 'Newsletter' });
  });
});

describe('nothing is kept when a write fails part-way', () => {
  for (const transactions of [false, true]) {
    const label = transactions ? 'with store transactions' : 'with the undo log';
    for (const failAt of [1, 2, 3, 4]) {
      it(`${label}: insert ${failAt} of 4 fails`, async () => {
        const flaky = new FlakyStore(new MemoryStore(), { transactions });
        const { painting } = await seedSchool(flaky);
        const before = await counts(flaky);
        flaky.inserts = 0;
        flaky.removes = 0;
        flaky.failInsertAt = failAt; // 1 person, 2 registration, 3 enrollment, 4 payment
        const err = await submitRegistration(flaky, {
          ...baseInput, firstName: 'New', email: 'new@example.org', phone: '', offeringIds: [painting.id],
        }, { source: 'paper', enteredBy: staff, today: TODAY, payment: { method: 'cash', amountCents: 8500 } }).catch(e => e);
        expect(err).toBeInstanceOf(StorageError);
        expect(err.rollbackFailed).toBe(false);
        expect(await counts(flaky)).toEqual(before);
        expect(await flaky.collection('audit').count()).toBe(0);
        if (transactions) expect(flaky.removes).toBe(0);
        else expect(flaky.removes).toBe(failAt - 1);
      });
    }
  }

  it('reports clearly when the undo itself fails', async () => {
    const flaky = new FlakyStore(new MemoryStore());
    const { painting } = await seedSchool(flaky);
    flaky.inserts = 0;
    flaky.failInsertAt = 3;
    flaky.failRemoves = true;
    const err = await submitRegistration(flaky, {
      ...baseInput, firstName: 'New', email: 'new@example.org', phone: '', offeringIds: [painting.id],
    }, { source: 'paper', enteredBy: staff, today: TODAY }).catch(e => e);
    expect(err).toBeInstanceOf(StorageError);
    expect(err.rollbackFailed).toBe(true);
    expect(err.message).toMatch(/could not undo/);
    expect(err.message).toMatch(/check the Registrations and People screens/);
  });
});

describe('cancelling and the waitlist', () => {
  async function fullCourseWithWaitlist() {
    const seeded = await seedSchool();
    const { store, painting } = seeded;
    await fillSeats(store, painting.id, 1);
    const seat = await submitRegistration(store, { ...baseInput, offeringIds: [painting.id] }, { source: 'online', today: TODAY });
    const first = await submitRegistration(store, { ...baseInput, firstName: 'Avery', email: 'avery@example.org', phone: '', offeringIds: [painting.id] }, { source: 'online', today: TODAY });
    const second = await submitRegistration(store, { ...baseInput, firstName: 'Blair', email: 'blair@example.org', phone: '', offeringIds: [painting.id] }, { source: 'online', today: TODAY });
    return { ...seeded, seat, first, second };
  }

  it('cancelling a seat names the first person waiting, and changes nothing else', async () => {
    const { store, seat, first } = await fullCourseWithWaitlist();
    const r = await cancelEnrollment(store, seat.enrollments[0].id, staff);
    expect(r.cancelled.status).toBe('cancelled');
    expect(r.freedSeat).toBe(true);
    expect(r.nextOnWaitlist?.id).toBe(first.enrollments[0].id);
    expect((await store.collection('enrollments').get(first.enrollments[0].id))?.status).toBe('waitlisted');
    const audit = await store.collection('audit').list({ where: { collection: 'enrollments' } });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: 'update', userId: 'u-1' });
    expect(audit[0].summary).toContain('Pat Sample');
  });

  it('promoting gives the waitlisted person the seat; refused while still full', async () => {
    const { store, seat, first, second } = await fullCourseWithWaitlist();
    await expect(promoteFromWaitlist(store, second.enrollments[0].id, staff)).rejects.toThrow(/no free place/);
    await cancelEnrollment(store, seat.enrollments[0].id, staff);
    const promoted = await promoteFromWaitlist(store, first.enrollments[0].id, staff);
    expect(promoted).toMatchObject({ status: 'enrolled', waitlistPosition: null });
    await expect(promoteFromWaitlist(store, first.enrollments[0].id, staff)).rejects.toThrow(/not on the waitlist/);
  });

  it('cancelling a waitlist place frees no seat', async () => {
    const { store, first } = await fullCourseWithWaitlist();
    const r = await cancelEnrollment(store, first.enrollments[0].id, staff);
    expect(r.freedSeat).toBe(false);
    expect(r.nextOnWaitlist).toBeNull();
    await expect(cancelEnrollment(store, first.enrollments[0].id, staff)).rejects.toThrow(/already cancelled/);
  });

  it('cancelling a whole registration cancels its places and lists who could be offered a seat', async () => {
    const { store, seat, first } = await fullCourseWithWaitlist();
    const r = await cancelRegistration(store, seat.registrationId, staff);
    expect(r.registration.status).toBe('cancelled');
    expect(r.offers.map(o => o.nextOnWaitlist.id)).toEqual([first.enrollments[0].id]);
    expect((await store.collection('enrollments').get(seat.enrollments[0].id))?.status).toBe('cancelled');
  });

  it('a cancelled enrollment lets the same person register again', async () => {
    const { store, history, pat } = await seedSchool();
    const r1 = await submitRegistration(store, { ...baseInput, offeringIds: [history.id] }, { source: 'online', today: TODAY });
    await cancelEnrollment(store, r1.enrollments[0].id, staff);
    const r2 = await submitRegistration(store, { ...baseInput, offeringIds: [history.id] }, { source: 'online', today: TODAY });
    expect(r2.person.id).toBe(pat.id);
    expect(r2.outcomes[0].result).toBe('enrolled');
  });
});

describe('createLocalPublicApi', () => {
  it('describes the school with only the public form fields and catalog policies', async () => {
    const settings = settingsWith({}, {
      membership: { enabled: true, feeCents: 2500, label: 'Annual membership' },
      customFields: [
        { key: 'b', label: 'Second', entity: 'person', type: 'text', onRegistrationForm: true, order: 2 },
        { key: 'a', label: 'First', entity: 'registration', type: 'text', onRegistrationForm: true, order: 1 },
        { key: 'hidden', label: 'Staff only', entity: 'person', type: 'text', order: 0 },
      ],
      policies: [
        { id: 'p1', title: 'Refunds', body: 'Full refund before the first meeting.', includeInCatalog: true, order: 1 },
        { id: 'p2', title: 'Internal', body: 'Not public.', includeInCatalog: false, order: 0 },
      ],
    });
    const { store } = await seedSchool(new MemoryStore(), settings);
    const info = await createLocalPublicApi(store).schoolInfo();
    expect(info.formFields.map(f => f.key)).toEqual(['a', 'b']);
    expect(info.policies.map(p => p.title)).toEqual(['Refunds']);
    expect(info.membershipLabel).toBe('Annual membership');
    expect(info.org.name).toBe('Example Lifelong Learning');
  });

  it('lists open offerings with places left, waitlist and window, without anything private', async () => {
    const { store, painting, history } = await seedSchool();
    const presenter = await store.collection('presenters').insert({
      name: 'Dr. Robin Example', bio: 'Retired professor.', email: 'robin@example.org', phone: '555-0120', defaultFeeCents: 0, taxFormOnFile: true, active: true, custom: {},
    });
    const venue = await store.collection('venues').insert({ name: 'Example Hall', room: 'Room 2', street: '1 Example Way', city: 'Sampletown', state: 'OH', zip: '45000', capacity: 40, active: true });
    await store.collection('offerings').update(painting.id, { presenterIds: [presenter.id], venueId: venue.id, imageUrl: 'https://example.org/p.jpg' });
    await store.collection('offerings').insert({ ...painting, id: undefined, number: '103', title: 'Draft', status: 'draft' } as never);
    await store.collection('offerings').insert({ ...painting, id: undefined, number: '104', title: 'Over', schedule: { kind: 'single', date: '2026-08-01', start: null, end: null } } as never);
    await store.collection('offerings').insert({ ...painting, id: undefined, number: '105', title: 'Textbook of last term', schedule: { kind: 'tba', never: true }, termId: null, registrationCloses: '2026-01-02' } as never);
    await fillSeats(store, painting.id, 2);
    const list = await createLocalPublicApi(store, { today: () => TODAY }).listOfferings();
    expect(list.map(o => o.number)).toEqual(['101', '102']);
    const p = list[0];
    expect(p).toMatchObject({
      id: painting.id, termName: 'Fall 2026', spotsLeft: 0, waitlistAvailable: true, presenterNames: ['Dr. Robin Example'],
      venueName: 'Example Hall, Room 2', venueAddress: '1 Example Way, Sampletown, OH 45000', imageUrl: 'https://example.org/p.jpg',
      window: { status: 'open', canRegister: true, closesOn: null, lateFeeCents: 0, message: 'Registration is open.' },
    });
    expect(JSON.stringify(p)).not.toContain('robin@example.org');
    expect(JSON.stringify(p)).not.toContain('presenterFeeCents');
    expect(list[1]).toMatchObject({ id: history.id, spotsLeft: null, waitlistAvailable: false });
  });

  it('submits as an online registration and ignores anything the public may not set', async () => {
    const { store, history, pat } = await seedSchool();
    await store.collection('people').insert(person({ firstName: 'Other', lastName: 'Person', email: 'other@example.org' }));
    const api = createLocalPublicApi(store, { today: () => TODAY });
    const sneaky = { ...baseInput, firstName: 'Kim', email: 'kim@example.org', phone: '', offeringIds: [history.id], person: { kind: 'existing', personId: pat.id } };
    const r = await api.submit(sneaky as never);
    expect(Object.keys(r).sort()).toEqual(['confirmationCode', 'lateFeeCents', 'outcomes', 'registrationId', 'totalCents']);
    const reg = await store.collection('registrations').get(r.registrationId);
    expect(reg?.personId).not.toBe(pat.id);
    expect(reg?.source).toBe('online');
  });

  it('says plainly when the school is not set up', async () => {
    const store = new MemoryStore();
    await expect(createLocalPublicApi(store).listOfferings()).rejects.toThrow(/not been set up/);
  });
});
