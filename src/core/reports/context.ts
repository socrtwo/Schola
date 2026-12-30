/**
 * The school's records, indexed for reports: finding what a record belongs to
 * (its person, offering, term…) and the figures that take more than one
 * record to work out. Those come from the same functions as on the other
 * screens, so that a report never shows another number than they do.
 */
import { offeringAttendance, type OfferingAttendance } from '../attendance';
import { financeRules, fundOfExpense, fundOfPayment } from '../finance';
import { registrationAccounts, type Account } from '../ledger';
import { termFigures, type TermFigures } from './figures';
import type {
  Attendance, CollectionName, Enrollment, Expense, ID, ISODate, Offering, Payment, Person, RecordTypes, Registration, SessionLog, Settings, Term,
} from '../model';
import { offeringGridRows, type OfferingGridRow } from '../offeringGrid';
import { termsByTime } from '../termOrder';
import type { Viewer } from './types';

export type ReportCollection = Exclude<CollectionName, 'settings' | 'series' | 'attachments' | 'savedReports' | 'catalogs'>;
/** A collection that is missing was not needed, or this person may not see it. */
export type ReportRecords = { [K in ReportCollection]?: readonly RecordTypes[K][] };

export function groupBy<T>(items: readonly T[], key: (t: T) => string | null | undefined): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    if (!k) continue;
    const list = out.get(k);
    if (list) list.push(it); else out.set(k, [it]);
  }
  return out;
}

export interface PersonFacts {
  /** Places held (enrolled), and registrations not cancelled, in all terms. */
  places: number;
  registrations: number;
  /** Different terms with a place, oldest first. */
  terms: Term[];
  present: number;
  marked: number;
  paidCents: number;
  donatedCents: number;
}

export class ReportContext {
  private readonly made = new Map<string, unknown>();

  constructor(
    readonly records: ReportRecords,
    readonly settings: Settings | null,
    readonly viewer: Viewer,
    readonly today: ISODate,
  ) {}

  has(...names: ReportCollection[]): boolean {
    return names.every(n => this.records[n] !== undefined);
  }

  all<K extends ReportCollection>(name: K): readonly RecordTypes[K][] {
    return (this.records[name] ?? []) as readonly RecordTypes[K][];
  }

  private once<T>(key: string, make: () => T): T {
    if (!this.made.has(key)) this.made.set(key, make());
    return this.made.get(key) as T;
  }

  find<K extends ReportCollection>(name: K, id: ID | null | undefined): RecordTypes[K] | null {
    if (!id) return null;
    const index = this.once(`id:${name}`, () => new Map(this.all(name).map(r => [r.id, r] as const)));
    return (index.get(id) as RecordTypes[K] | undefined) ?? null;
  }

  /** The id a person counts under: records merged into another count as that one. */
  personId(id: ID): ID {
    const into = this.once('merged', () => new Map(this.all('people').filter(p => p.mergedIntoId).map(p => [p.id, p.mergedIntoId as ID])));
    let cur = id;
    for (let i = 0; i < 10 && into.has(cur); i++) cur = into.get(cur)!;
    return cur;
  }

  person(id: ID | null | undefined): Person | null {
    return id ? this.find('people', this.personId(id)) : null;
  }

  // ── Terms ─────────────────────────────────────────────────────────────────

  /** Oldest first. */
  termsInOrder(): readonly Term[] {
    return this.once('terms', () => termsByTime(this.all('terms')));
  }

  /** Where a term comes in that order. */
  termRank(t: Term | undefined): number | null {
    return t ? this.termsInOrder().findIndex(x => x.id === t.id) : null;
  }

  /** The term in the settings, else the one that contains today, else the newest one that has begun, else the newest. */
  currentTerm(): Term | null {
    const terms = this.termsInOrder();
    return this.find('terms', this.settings?.currentTermId)
      ?? terms.find(t => t.startDate && t.endDate && t.startDate <= this.today && this.today <= t.endDate)
      ?? [...terms].reverse().find(t => t.startDate && t.startDate <= this.today)
      ?? terms[terms.length - 1] ?? null;
  }

  offeringTermId(id: ID | null | undefined): ID | null {
    return this.find('offerings', id)?.termId ?? null;
  }

  /** The term a registration was made for; without one, the term of what was chosen in it. */
  registrationTermId(r: Registration | null): ID | null {
    if (!r) return null;
    return r.termId ?? this.placesOf(r.id).map(e => this.offeringTermId(e.offeringId)).find(t => t !== null) ?? null;
  }

  paymentTermId(p: Payment): ID | null {
    return p.termId ?? this.registrationTermId(this.find('registrations', p.registrationId)) ?? this.offeringTermId(p.offeringId);
  }

  expenseTermId(e: Expense): ID | null {
    return e.termId ?? this.offeringTermId(e.offeringId);
  }

  // ── What belongs to what ──────────────────────────────────────────────────

  /** The places booked with a registration, in the order they were booked. */
  placesOf(registrationId: ID): readonly Enrollment[] {
    return this.once('places:registration', () => groupBy(this.all('enrollments'), e => e.registrationId)).get(registrationId) ?? [];
  }

  placesIn(offeringId: ID): readonly Enrollment[] {
    return this.once('places:offering', () => groupBy(this.all('enrollments'), e => e.offeringId)).get(offeringId) ?? [];
  }

  offeringsOfPresenter(presenterId: ID): readonly Offering[] {
    return this.once('offerings:presenter', () => {
      const out = new Map<ID, Offering[]>();
      for (const o of this.all('offerings')) for (const p of o.presenterIds) out.set(p, [...out.get(p) ?? [], o]);
      return out;
    }).get(presenterId) ?? [];
  }

  offeringsAt(kind: 'hostId' | 'venueId', id: ID): readonly Offering[] {
    return this.once(`offerings:${kind}`, () => groupBy(this.all('offerings'), o => o[kind])).get(id) ?? [];
  }

  offeringsInTerm(termId: ID): readonly Offering[] {
    return this.once('offerings:term', () => groupBy(this.all('offerings').filter(o => o.status !== 'draft'), o => o.termId)).get(termId) ?? [];
  }

  paymentsInBatch(batchId: ID): readonly Payment[] {
    return this.once('payments:batch', () => groupBy(this.all('payments'), p => p.batchId)).get(batchId) ?? [];
  }

  marksOf(offeringId: ID): readonly Attendance[] {
    return this.once('marks', () => groupBy(this.all('attendance'), a => a.offeringId)).get(offeringId) ?? [];
  }

  meetingsOf(offeringId: ID): readonly SessionLog[] {
    return this.once('meetings', () => groupBy(this.all('sessions'), s => s.offeringId)).get(offeringId) ?? [];
  }

  meeting(offeringId: ID, date: ISODate): SessionLog | null {
    return this.meetingsOf(offeringId).find(s => s.date === date) ?? null;
  }

  // ── Figures worked out from several records ───────────────────────────────

  /** The school's own figures for an offering (the same as in the offerings grid). */
  grid(offeringId: ID): OfferingGridRow | null {
    return this.once('grid', () => new Map(offeringGridRows({
      offerings: this.all('offerings'), presenters: this.all('presenters'), hosts: this.all('hosts'), enrollments: this.all('enrollments'),
      sessions: this.records.sessions ?? null, attendance: this.records.attendance ?? null, expenses: this.records.expenses ?? null,
    }).map(r => [r.offeringId, r]))).get(offeringId) ?? null;
  }

  attendanceOf(o: Offering): OfferingAttendance {
    return this.once(`attendance:${o.id}`, () => offeringAttendance(o, this.meetingsOf(o.id), this.marksOf(o.id)));
  }

  account(registrationId: ID): Account | null {
    return this.once('accounts', () => registrationAccounts(this.all('registrations'), this.all('payments'))).get(registrationId) ?? null;
  }

  /** How many people hold a place in the offering, or wait for one, or gave it up. */
  countPlaces(offeringId: ID, status: Enrollment['status']): number {
    return this.placesIn(offeringId).filter(e => e.status === status).length;
  }

  facts(personId: ID): PersonFacts {
    const all = this.once('facts', () => {
      const out = new Map<ID, PersonFacts & { termIds: Set<ID> }>();
      const of = (id: ID) => {
        const key = this.personId(id);
        let f = out.get(key);
        if (!f) out.set(key, f = { places: 0, registrations: 0, terms: [], present: 0, marked: 0, paidCents: 0, donatedCents: 0, termIds: new Set() });
        return f;
      };
      for (const e of this.all('enrollments')) {
        if (e.status !== 'enrolled') continue;
        const f = of(e.personId);
        f.places += 1;
        const term = this.offeringTermId(e.offeringId);
        if (term) f.termIds.add(term);
      }
      for (const r of this.all('registrations')) if (r.status !== 'cancelled') of(r.personId).registrations += 1;
      for (const o of this.all('offerings')) {
        const off = new Set(this.meetingsOf(o.id).filter(m => !m.held).map(m => m.date));
        for (const a of this.marksOf(o.id)) {
          if (off.has(a.date)) continue;
          const f = of(a.personId);
          f.marked += 1;
          if (a.present) f.present += 1;
        }
      }
      for (const p of this.all('payments')) {
        const id = p.personId ?? this.find('registrations', p.registrationId)?.personId;
        if (!id) continue;
        const f = of(id);
        f.paidCents += p.amountCents;
        if (p.kind === 'donation') f.donatedCents += p.amountCents;
      }
      for (const f of out.values()) f.terms = this.termsInOrder().filter(t => f.termIds.has(t.id));
      return out;
    });
    return all.get(this.personId(personId)) ?? { places: 0, registrations: 0, terms: [], present: 0, marked: 0, paidCents: 0, donatedCents: 0 };
  }

  /** The same figures as on the "Compare two terms" tab. */
  termFigures(termId: ID): TermFigures {
    return this.once(`term:${termId}`, () => termFigures({
      offerings: this.all('offerings'), enrollments: this.all('enrollments'), registrations: this.all('registrations'), payments: this.all('payments'),
      sessions: this.all('sessions'), attendance: this.all('attendance'), people: this.all('people'),
    }, termId));
  }

  /** The day registration opened for a term: its own date, else the day of the first registration. */
  registrationOpened(termId: ID | null): ISODate | null {
    if (!termId) return null;
    const own = this.find('terms', termId)?.registrationOpens;
    if (own) return own;
    return this.once('opened', () => {
      const first = new Map<ID, ISODate>();
      for (const r of this.all('registrations')) {
        const t = this.registrationTermId(r);
        const day = localDay(r.submittedAt);
        if (t && day && (!first.has(t) || day < first.get(t)!)) first.set(t, day);
      }
      return first;
    }).get(termId) ?? null;
  }

  fundLabel(key: string): string {
    return financeRules(this.settings).funds.find(f => f.key === key)?.label ?? key;
  }
  paymentFund(p: Payment): string { return this.fundLabel(fundOfPayment(p, financeRules(this.settings))); }
  expenseFund(e: Expense): string { return this.fundLabel(fundOfExpense(e, financeRules(this.settings))); }

  kindLabel(key: string): string {
    return this.settings?.offeringKinds.find(k => k.key === key)?.label ?? key;
  }
}

/** The calendar day of a moment, on this device's clock. */
export function localDay(moment: string | null | undefined): ISODate | null {
  if (!moment) return null;
  const d = new Date(moment);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
