/** The school's own address and name, as they are printed. */
import type { OrgProfile } from './model';

/** Who checks are made out to. */
export function payableTo(org: OrgProfile): string {
  return (org.checksPayableTo || org.name || '').trim();
}

/** Where registrations and checks are mailed. */
export function mailingAddress(org: OrgProfile): string {
  if (org.mailRegistrationsTo?.trim()) return org.mailRegistrationsTo.trim();
  // A name alone is not somewhere to mail a form to.
  if (!org.street?.trim()) return '';
  const cityLine = [org.city, [org.state, org.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [org.name, org.street, cityLine].filter(s => s && s.trim()).join(', ');
}
