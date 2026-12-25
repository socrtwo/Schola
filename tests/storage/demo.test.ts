import { describe, expect, it } from 'vitest';
import type { BackupCollections } from '../../src/core/backup';
import { collectionsChecksum } from '../../src/core/backup';
import { DomainError } from '../../src/core/errors';
import { MemoryStore } from '../../src/core/memoryStore';
import { COLLECTIONS, SETTINGS_ID, type NumberingSeries, type Offering, type Term } from '../../src/core/model';
import { formatNumber, seriesForKind } from '../../src/core/numbering';
import { possibleDuplicate, samePerson } from '../../src/core/people';
import { sessionDates } from '../../src/core/schedule';
import { defaultSettings } from '../../src/core/defaults';
import { DEMO_ORG_NAME, buildDemoData, isDemoRecordId, loadDemoData } from '../../src/storage/demo';
import { person as personFactory } from '../helpers/factories';

const TODAY = '2026-12-20';

function ids(rows: { id: string }[] | undefined): Set<string> {
  return new Set((rows ?? []).map(r => r.id));
}

/** Every reference in the data set points at a record that exists. */
function brokenReferences(d: BackupCollections): string[] {
  const problems: string[] = [];
  const terms = ids(d.terms); const presenters = ids(d.presenters); const hosts = ids(d.hosts); const venues = ids(d.venues);
  const offerings = ids(d.offerings); const people = ids(d.people); const regs = ids(d.registrations); const batches = ids(d.batches);
  const need = (ok: boolean, what: string) => { if (!ok) problems.push(what); };
  const opt = (set: Set<string>, id: string | null) => id === null || set.has(id);
  const s = d.settings![0];
  need(opt(terms, s.currentTermId), 'settings.currentTermId');
  for (const o of d.offerings!) {
    need(opt(terms, o.termId), `offering ${o.number} term`);
    need(o.presenterIds.every(p => presenters.has(p)), `offering ${o.number} presenters`);
    need(opt(hosts, o.hostId), `offering ${o.number} host`);
    need(opt(venues, o.venueId), `offering ${o.number} venue`);
    need(s.offeringKinds.some(k => k.key === o.kind), `offering ${o.number} kind`);
    need(s.categories.includes(o.category), `offering ${o.number} category`);
  }
  for (const r of d.registrations!) { need(people.has(r.personId), 'registration person'); need(opt(terms, r.termId), 'registration term'); }
  for (const e of d.enrollments!) {
    need(people.has(e.personId), 'enrollment person'); need(offerings.has(e.offeringId), 'enrollment offering');
    need(opt(regs, e.registrationId), 'enrollment registration');
  }
  for (const p of d.payments!) {
    need(opt(people, p.personId), 'payment person'); need(opt(regs, p.registrationId), 'payment registration');
    need(opt(offerings, p.offeringId), 'payment offering'); need(opt(terms, p.termId), 'payment term'); need(opt(batches, p.batchId), 'payment batch');
  }
  for (const x of d.expenses!) {
    need(opt(offerings, x.offeringId), 'expense offering'); need(opt(terms, x.termId), 'expense term'); need(opt(presenters, x.presenterId), 'expense presenter');
  }
  const sessionKeys = new Set(d.sessions!.map(s2 => `${s2.offeringId}|${s2.date}`));
  for (const s2 of d.sessions!) need(offerings.has(s2.offeringId), 'session offering');
  for (const a of d.attendance!) {
    need(offerings.has(a.offeringId), 'attendance offering'); need(people.has(a.personId), 'attendance person');
    need(sessionKeys.has(`${a.offeringId}|${a.date}`), 'attendance without a meeting record');
    need(d.enrollments!.some(e => e.offeringId === a.offeringId && e.personId === a.personId && e.status === 'enrolled'), 'attendance for someone not enrolled');
  }
  for (const b of d.bookings!) {
    need(opt(terms, b.termId), 'booking term'); need(opt(presenters, b.presenterId), 'booking presenter'); need(opt(venues, b.venueId), 'booking room');
    need(opt(hosts, b.hostId), 'booking host'); need(opt(offerings, b.offeringId), 'booking offering'); need((b.status === 'accepted') === !!b.offeringId, 'booking accepted');
    need(s.offeringKinds.some(k => k.key === b.kind) && s.categories.includes(b.category), `booking ${b.title} kind and subject`);
  }
  const funds = new Set(s.finance!.funds.map(f => f.key));
  for (const l of s.finance!.budget) need(funds.has(l.fund), 'budget fund');
  for (const t of s.finance!.transfers) need(funds.has(t.from) && funds.has(t.to), 'transfer fund');
  need(funds.has(s.finance!.donationFund), 'donation fund');
  for (const m of d.messages!) { need(opt(terms, m.termId), 'message term'); need(m.offeringIds.every(o => offerings.has(o)), 'message offerings'); }
  return problems;
}

describe('buildDemoData', () => {
  const d = buildDemoData({ today: TODAY });

  it('has every collection, unique ids and valid references', () => {
    for (const name of COLLECTIONS) expect(Array.isArray(d[name])).toBe(true);
    for (const name of COLLECTIONS) {
      const rows = d[name] as { id: string; version: number; createdAt: string; updatedAt: string }[];
      expect(new Set(rows.map(r => r.id)).size).toBe(rows.length);
      for (const r of rows) {
        expect(r.version).toBe(1);
        expect(r.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      }
    }
    expect(brokenReferences(d)).toEqual([]);
  });

  it('describes the Keese School demonstration with two terms of the current academic year', () => {
    const s = d.settings![0];
    expect(s.id).toBe(SETTINGS_ID);
    expect(s.org.name).toBe(DEMO_ORG_NAME);
    expect(s.org.name).toBe('Keese School (demonstration data)');
    expect(s.termSystem).toBe('semesters-2');
    expect(s.registration.deadlineMode).toBe('term');
    expect(s.registration.waitlistEnabled).toBe(true);
    expect(s.setupCompletedAt).not.toBeNull();
    expect(d.terms!.map(t => t.name)).toEqual(['Fall 2026', 'Spring 2027']);
    // On Dec 20 the fall term is over, so the current term is spring.
    expect(s.currentTermId).toBe(d.terms![1].id);
    expect(buildDemoData({ today: '2026-10-01' }).settings![0].currentTermId).toBe(d.terms![0].id);
    expect(buildDemoData({ today: '2027-03-01' }).terms!.map(t => t.name)).toEqual(['Fall 2026', 'Spring 2027']);
  });

  it('fills the council’s screens with invented records', () => {
    expect([d.bookings, d.documents, d.awards, d.videos].map(x => x!.length)).toEqual([5, 4, 3, 3]);
    expect(new Set(d.bookings!.map(b => b.status))).toEqual(new Set(['accepted', 'tentative', 'proposed', 'declined']));
    const s = d.settings![0];
    expect(s.sitePages!.map(p => p.slug)).toEqual(['home', 'about']);
    expect(s.positions!.length).toBeGreaterThanOrEqual(15);
    expect(s.positions!.every(p => !p.holder || p.holder.endsWith('(demonstration)'))).toBe(true);
    expect(d.videos!.every(v => v.url.startsWith('https://example.org/'))).toBe(true);
    expect((d.offerings as Offering[]).filter(o => o.setup).length).toBe(3);
  });

  it('numbers offerings 100–135 / 150–160 in the first term and 200–235 / 250–260 in the second', () => {
    const series = d.series as NumberingSeries[];
    const terms = d.terms as Term[];
    for (const o of d.offerings as Offering[]) {
      const s = seriesForKind(o.kind, series)!;
      const t = terms.find(x => x.id === o.termId)!;
      const allowed = new Set<string>();
      for (let n = s.start; n <= (s.end ?? s.start); n++) allowed.add(formatNumber(s, t, n));
      expect(allowed.has(o.number), `${o.title} ${o.number}`).toBe(true);
      const num = Number(o.number);
      if (o.kind === 'course') expect(num % 100).toBeGreaterThanOrEqual(50);
      else expect(num % 100).toBeLessThanOrEqual(35);
      expect(Math.floor(num / 100)).toBe(t.sequence);
    }
    const fall = (d.offerings as Offering[]).filter(o => o.termId === terms[0].id);
    const spring = (d.offerings as Offering[]).filter(o => o.termId === terms[1].id);
    expect(fall.length).toBeGreaterThanOrEqual(15);
    expect(spring.length).toBeGreaterThanOrEqual(15);
    for (const list of [fall, spring]) expect(new Set(list.map(o => o.number)).size).toBe(list.length);
    expect(fall.map(o => o.number)).toContain('100');
    expect(fall.map(o => o.number)).toContain('150');
    expect(spring.map(o => o.number)).toContain('200');
    expect(spring.map(o => o.number)).toContain('250');
    const kinds = new Set((d.offerings as Offering[]).map(o => o.kind));
    expect([...kinds].sort()).toEqual(['course', 'lecture', 'performance', 'trip', 'workshop']);
    expect((d.offerings as Offering[]).some(o => o.schedule.kind === 'monthly')).toBe(true);
    expect((d.offerings as Offering[]).some(o => o.schedule.kind === 'weekly')).toBe(true);
  });

  it('has presenters with bios, hosts, venues and about forty people', () => {
    expect(d.presenters!.length).toBeGreaterThanOrEqual(8);
    expect(d.presenters!.length).toBeLessThanOrEqual(12);
    expect(d.presenters!.every(p => p.bio.length > 20)).toBe(true);
    expect(d.hosts!.length).toBeGreaterThan(0);
    expect(d.venues!.length).toBeGreaterThan(0);
    expect(d.people!.length).toBeGreaterThanOrEqual(38);
    expect(d.people!.length).toBeLessThanOrEqual(45);
  });

  it('includes two different people with the same name, who are never treated as the same person', () => {
    const morgans = d.people!.filter(p => p.firstName === 'Patricia' && p.lastName === 'Morgan');
    expect(morgans).toHaveLength(2);
    const [a, b] = morgans;
    expect(a.id).not.toBe(b.id);
    expect(a.email).not.toBe(b.email);
    expect(a.phone).not.toBe(b.phone);
    expect(a.street).not.toBe(b.street);
    expect(samePerson(a, b)).toBe(false);
    expect(possibleDuplicate(a, b)).toBe(true);
    // No other two people share a name.
    const names = d.people!.map(p => `${p.firstName} ${p.lastName}`);
    expect(new Set(names).size).toBe(names.length - 1);
  });

  it('contains no real-looking personal data', () => {
    const text = JSON.stringify(d);
    const emails = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
    expect(emails.length).toBeGreaterThan(0);
    for (const e of emails) expect(e.endsWith('@example.org'), e).toBe(true);
    const urls = text.match(/https?:\/\/[^"\s]+/g) ?? [];
    for (const u of urls) expect(u).toMatch(/^https:\/\/example\.org/);
    const phones = [
      ...d.people!.flatMap(p => [p.phone, p.emergencyContactPhone]), ...d.presenters!.map(p => p.phone),
      ...d.hosts!.map(h => h.phone), d.settings![0].org.phone,
    ].filter((x): x is string => !!x);
    for (const p of phones) expect(p, p).toMatch(/^\(555\) 555-01\d\d$/);
    // Every phone-number-like sequence in the data is a 555-01xx number.
    const digits = text.match(/\(?\d{3}\)?[ -]\d{3}-\d{4}/g) ?? [];
    for (const p of digits) expect(p, p).toMatch(/555-01\d\d$/);
    const allPhones = d.people!.map(p => p.phone);
    expect(new Set(allPhones).size).toBe(allPhones.length);
  });

  it('has a full offering with a waiting list, and capacity is never exceeded', () => {
    const offerings = d.offerings as Offering[];
    let fullWithWaitlist = 0;
    for (const o of offerings) {
      const rows = d.enrollments!.filter(e => e.offeringId === o.id);
      const enrolled = rows.filter(e => e.status === 'enrolled').length;
      const waiting = rows.filter(e => e.status === 'waitlisted').map(e => e.waitlistPosition).sort((x, y) => x! - y!);
      if (o.capacity !== null) expect(enrolled).toBeLessThanOrEqual(o.capacity);
      expect(waiting).toEqual(waiting.map((_, i) => i + 1));
      if (o.capacity !== null && enrolled === o.capacity && waiting.length > 0) fullWithWaitlist++;
      // Nobody is enrolled twice in one offering.
      const persons = rows.map(e => e.personId);
      expect(new Set(persons).size).toBe(persons.length);
    }
    expect(fullWithWaitlist).toBeGreaterThanOrEqual(1);
  });

  it('registrations total what was enrolled; payments include checks with numbers, cash and card; a deposit batch', () => {
    for (const r of d.registrations!) {
      const total = d.enrollments!.filter(e => e.registrationId === r.id && e.status === 'enrolled').reduce((a, e) => a + e.priceCents, 0);
      expect(r.totalCents).toBe(total);
      expect(r.confirmationCode).toMatch(/^[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$/);
      expect(r.submittedAt.slice(0, 10) <= TODAY).toBe(true);
    }
    const methods = new Set(d.payments!.map(p => p.method));
    expect(methods.has('check') && methods.has('cash') && methods.has('card')).toBe(true);
    const checks = d.payments!.filter(p => p.method === 'check');
    expect(checks.every(p => /^\d+$/.test(p.checkNumber ?? ''))).toBe(true);
    expect(d.payments!.every(p => Number.isInteger(p.amountCents) && p.amountCents > 0)).toBe(true);
    expect(d.payments!.every(p => p.receivedOn <= TODAY)).toBe(true);
    expect(d.batches!).toHaveLength(1);
    const inBatch = d.payments!.filter(p => p.batchId === d.batches![0].id);
    expect(inBatch.length).toBeGreaterThan(0);
    expect(inBatch.every(p => p.method === 'check' || p.method === 'cash')).toBe(true);
    expect(d.payments!.some(p => p.kind === 'door')).toBe(true);
  });

  it('has presenter-fee expenses and attendance with walk-ins for meetings already held', () => {
    const fees = d.expenses!.filter(x => x.kind === 'presenter-fee');
    expect(fees.length).toBeGreaterThan(5);
    for (const x of fees) {
      const o = d.offerings!.find(of => of.id === x.offeringId)!;
      const dates = sessionDates(o.schedule);
      expect(dates[dates.length - 1] < TODAY).toBe(true);
      expect(x.amountCents).toBe(o.presenterFeeCents);
    }
    expect(d.sessions!.length).toBeGreaterThan(10);
    expect(d.sessions!.every(s => s.date < TODAY)).toBe(true);
    expect(d.sessions!.some(s => s.walkInCount > 0)).toBe(true);
    expect(d.attendance!.length).toBeGreaterThan(50);
    expect(d.attendance!.some(a => !a.present)).toBe(true);
  });

  it('is deterministic, and record ids do not depend on the date', () => {
    expect(collectionsChecksum(buildDemoData({ today: TODAY }))).toBe(collectionsChecksum(d));
    const earlier = buildDemoData({ today: '2026-09-20' });
    expect(earlier.offerings!.map(o => o.id)).toEqual(d.offerings!.map(o => o.id));
    expect(earlier.people!.map(p => p.id)).toEqual(d.people!.map(p => p.id));
    expect(earlier.registrations!.length).toBeLessThan(d.registrations!.length);
    for (const name of COLLECTIONS) {
      if (name === 'settings') continue;
      for (const r of (d[name] ?? []) as { id: string }[]) expect(isDemoRecordId(r.id), `${name} ${r.id}`).toBe(true);
      for (const r of (earlier[name] ?? []) as { id: string }[]) expect(isDemoRecordId(r.id), `${name} ${r.id}`).toBe(true);
    }
    expect(isDemoRecordId('11111111-1111-4111-8111-111111111111')).toBe(false);
  });
});

describe('loadDemoData', () => {
  it('loads everything into an empty store, keeps existing settings and adds an audit entry', async () => {
    const store = new MemoryStore();
    const s = defaultSettings();
    await store.collection('settings').putMany([{ ...s, org: { name: 'Example Lifelong Learning' }, categories: ['Arts', 'Gardening'], offeringKinds: s.offeringKinds.filter(k => k.key !== 'trip') }]);
    await loadDemoData(store, { today: TODAY, user: { userId: 'u1', email: 'staff@example.org', displayName: 'Staff Member', roles: ['admin'], presenterId: null } });
    const d = buildDemoData({ today: TODAY });
    expect(await store.collection('offerings').count()).toBe(d.offerings!.length);
    expect(await store.collection('people').count()).toBe(d.people!.length);
    expect(await store.collection('attendance').count()).toBe(d.attendance!.length);
    const settings = (await store.collection('settings').get(SETTINGS_ID))!;
    expect(settings.org.name).toBe('Example Lifelong Learning');
    expect(settings.currentTermId).toBe(d.settings![0].currentTermId);
    expect(settings.categories).toEqual(expect.arrayContaining(['Arts', 'Gardening', 'History', 'Travel', 'Health']));
    expect(settings.categories.filter(c => c === 'Arts')).toHaveLength(1);
    expect(settings.offeringKinds.map(k => k.key)).toContain('trip');
    const audit = await store.collection('audit').list();
    expect(audit).toHaveLength(1);
    expect(audit[0].action).toBe('import');
    expect(audit[0].userName).toBe('Staff Member');
    expect(audit[0].summary).toMatch(/demonstration/);
  });

  it('keeps the website, officers, funds and awards program the school already wrote', async () => {
    const store = new MemoryStore();
    const own = {
      sitePages: [{ id: 'p', slug: 'home', title: 'Ours', body: 'Text', inMenu: false, published: true, order: 1 }],
      finance: { ...buildDemoData({ today: TODAY }).settings![0].finance!, funds: [{ key: 'ours', label: 'Ours' }] },
    };
    await store.collection('settings').putMany([{ ...defaultSettings(), ...own }]);
    await loadDemoData(store, { today: TODAY });
    const s = (await store.collection('settings').get(SETTINGS_ID))!;
    expect(s.sitePages).toEqual(own.sitePages);
    expect(s.finance).toEqual(own.finance);
    expect(s.positions!.length).toBeGreaterThan(0);
    expect(s.awardsProgram!.published).toBe(true);
  });

  it('welcomes visitors under the name the school gave itself', async () => {
    const store = new MemoryStore();
    await store.collection('settings').putMany([{ ...defaultSettings(), org: { name: 'Example Lifelong Learning' } }]);
    await loadDemoData(store, { today: TODAY });
    const s = (await store.collection('settings').get(SETTINGS_ID))!;
    expect(s.sitePages!.find(p => p.slug === 'home')!.title).toBe('Welcome to Example Lifelong Learning');
  });

  it('writes the demonstration settings when there are none', async () => {
    const store = new MemoryStore();
    await loadDemoData(store, { today: TODAY });
    expect((await store.collection('settings').get(SETTINGS_ID))?.org.name).toBe(DEMO_ORG_NAME);
  });

  it('refuses when the school already has people, and changes nothing', async () => {
    const store = new MemoryStore();
    await store.collection('people').insert(personFactory());
    const err = await loadDemoData(store, { today: TODAY }).catch(e => e);
    expect(err).toBeInstanceOf(DomainError);
    expect((err as DomainError).message).toMatch(/no offerings and no people/);
    expect(await store.collection('people').count()).toBe(1);
    expect(await store.collection('offerings').count()).toBe(0);
    expect(await store.collection('audit').count()).toBe(0);
  });

  it('refuses when the school already has offerings', async () => {
    const store = new MemoryStore();
    await loadDemoData(store, { today: TODAY });
    await expect(loadDemoData(store, { today: TODAY })).rejects.toBeInstanceOf(DomainError);
  });
});
