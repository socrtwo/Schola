/** Writing to several people at once: everybody in a class, in a term, or on the mailing list. */
import type { Enrollment, ID, Offering, Person, Presenter } from '../model';
import { personName } from '../people';
import { leaveWords, weeklyRecipients } from '../weekly';
import { NAME_MARK, UNSUBSCRIBE_MARK } from './marks';
import { small, text, writeMail, type BodyPart } from './body';
import type { MailRecords } from './facts';
import { emailProblem, sendableAddress } from './needs';
import type { CannotEmail, MailContent, Recipient } from './types';
import { org } from './words';

export type Audience =
  /** Everybody who gets the weekly email. */
  | { who: 'news' }
  | { who: 'term'; termId: ID }
  | { who: 'offerings'; offeringIds: ID[]; waitlist: boolean }
  | { who: 'presenters'; termId: ID };

export interface AudienceRecords {
  people: readonly Person[];
  enrollments: readonly Enrollment[];
  offerings: readonly Offering[];
  presenters: readonly Presenter[];
}

export interface Group {
  to: Recipient[];
  cannot: CannotEmail[];
}

/** One email for each address: couples often share one. */
function together(list: readonly Recipient[]): Recipient[] {
  const byAddress = new Map<string, Recipient>();
  for (const x of list) {
    const key = x.email.toLowerCase();
    const first = byAddress.get(key);
    if (first) { if (!first.name.split(' and ').includes(x.name)) first.name = `${first.name} and ${x.name}`; }
    else byAddress.set(key, { ...x });
  }
  return [...byAddress.values()];
}

/** People who hold a place in one of these offerings. */
export function holders(offeringIds: ReadonlySet<ID>, waitlist: boolean, { people, enrollments }: Pick<AudienceRecords, 'people' | 'enrollments'>): Person[] {
  const ids = new Set(enrollments.filter(e => offeringIds.has(e.offeringId) && (e.status === 'enrolled' || (waitlist && e.status === 'waitlisted'))).map(e => e.personId));
  return people.filter(p => ids.has(p.id)).sort((a, b) => personName(a).localeCompare(personName(b)));
}

export function peopleToEmail(people: readonly Person[]): Group {
  const to: Recipient[] = [];
  const cannot: CannotEmail[] = [];
  for (const p of people) {
    const why = emailProblem(p);
    if (why) cannot.push({ personId: p.id, name: personName(p), why });
    else to.push({ personId: p.id, name: personName(p), email: sendableAddress(p.email)! });
  }
  return { to: together(to), cannot };
}

export function groupOf(a: Audience, r: AudienceRecords): Group {
  switch (a.who) {
    case 'news':
      return { to: weeklyRecipients(r.people).recipients.filter(x => sendableAddress(x.email)).map(x => ({ personId: x.personId, name: x.name, email: x.email })), cannot: [] };
    case 'term':
      return peopleToEmail(holders(new Set(r.offerings.filter(o => o.termId === a.termId).map(o => o.id)), false, r));
    case 'offerings':
      return peopleToEmail(holders(new Set(a.offeringIds), a.waitlist, r));
    case 'presenters': {
      const ids = new Set(r.offerings.filter(o => o.termId === a.termId && o.status !== 'cancelled').flatMap(o => o.presenterIds));
      const to: Recipient[] = [];
      const cannot: CannotEmail[] = [];
      for (const p of r.presenters.filter(x => ids.has(x.id)).sort((x, y) => x.name.localeCompare(y.name))) {
        const email = sendableAddress(p.email);
        if (email) to.push({ personId: null, name: p.name, email });
        else cannot.push({ personId: null, name: p.name, why: p.email?.trim() ? 'bad-address' : 'no-address' });
      }
      return { to: together(to), cannot };
    }
  }
}

/** What staff wrote, as an email. Everybody is greeted by name (NAME_MARK). */
export function groupEmail(subject: string, body: string, a: Audience, r: MailRecords, unsubscribe: boolean): MailContent {
  const parts: BodyPart[] = [
    text(`Dear ${NAME_MARK},`),
    ...body.trim().split(/\n\s*\n/).map(p => text(p.trim())),
    small(org(r.settings).lines.join('\n')),
    ...(a.who === 'news' ? [small(leaveWords(unsubscribe ? UNSUBSCRIBE_MARK : null))] : []),
  ];
  return writeMail(subject, parts);
}
