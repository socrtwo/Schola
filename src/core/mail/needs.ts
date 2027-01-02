/** Who can be emailed, and which registrations still need an email or a letter. */
import { addressLines } from '../labels';
import type { ConfirmationLog, Enrollment, Person, Registration, RegistrationSource } from '../model';
import type { EmailProblem } from './types';

/** Stricter than what the forms accept: an address the sending server understands, and nothing else. */
export function sendableAddress(email: string | undefined | null): string | null {
  const e = (email ?? '').trim();
  return e.length <= 254 && /^[^\s@<>(),;:\\"[\]]+@[^\s@<>(),;:\\"[\]]+\.[^\s@<>(),;:\\"[\].]{2,}$/.test(e) ? e : null;
}

/** null = an email about their own registration can be sent. */
export function emailProblem(p: Pick<Person, 'email' | 'contactPrefs'> | null | undefined): EmailProblem | null {
  if (!p) return 'no-person';
  if (!p.email?.trim()) return 'no-address';
  if (!sendableAddress(p.email)) return 'bad-address';
  return p.contactPrefs?.email === false ? 'no-email-wanted' : null;
}

export const PROBLEM_WORDS: Record<EmailProblem, string> = {
  'no-person': 'The person is no longer in the list.',
  'no-address': 'No email address.',
  'bad-address': 'The email address is not right.',
  'no-email-wanted': 'Does not want email.',
  'nothing-to-say': 'Nothing to tell: no places are left.',
};

/** For the middle of a sentence: "does not want email". */
export const problemWords = (p: EmailProblem): string => PROBLEM_WORDS[p].replace(/\.$/, '').replace(/^./, x => x.toLowerCase());

/** Registrations that staff typed in for somebody: these people saw no confirmation on a screen. */
export const MANUAL_SOURCES: readonly RegistrationSource[] = ['paper', 'phone', 'door', 'staff'];
export const isManual = (source: RegistrationSource): boolean => MANUAL_SOURCES.includes(source);

export type Need =
  /** Still to be sent. */
  | 'needed' | 'done'
  /** There is no address for it. */
  | 'impossible'
  | 'no';

export interface ConfirmationNeeds {
  email: Need;
  emailProblem: EmailProblem | null;
  letter: Need;
}

const never: ConfirmationNeeds = { email: 'no', emailProblem: null, letter: 'no' };

/**
 * An email for everybody. A letter as well for everybody who registered on
 * paper, by phone or in person, and for whoever cannot be emailed.
 */
export function confirmationNeeds(
  reg: Pick<Registration, 'id' | 'status' | 'source'> & { confirmation: ConfirmationLog },
  person: Person | null, enrollments: readonly Pick<Enrollment, 'status'>[],
): ConfirmationNeeds {
  if (reg.status === 'cancelled' || reg.source === 'import' || !enrollments.some(e => e.status !== 'cancelled')) return never;
  const problem = emailProblem(person);
  const { emailedAt, mailedAt, printedAt } = reg.confirmation;
  const email: Need = emailedAt ? 'done' : problem ? 'impossible' : 'needed';
  const wanted = isManual(reg.source) || email === 'impossible';
  return {
    email, emailProblem: problem,
    // Handing somebody the printed page is as good as mailing it.
    letter: mailedAt || printedAt ? 'done' : !wanted ? 'no' : person && addressLines(person).length ? 'needed' : 'impossible',
  };
}
