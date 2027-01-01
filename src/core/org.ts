/** The school's own address and name, as they are printed. */
import type { Cents, OrgProfile } from './model';
import { formatCents } from './money';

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

/** Sentences saying how to pay an amount due, from the school's settings. */
export function howToPay(org: OrgProfile, totalCents: Cents, code?: string): string[] {
  if (totalCents <= 0) return ['There is nothing to pay.'];
  const lines: string[] = [];
  const payee = payableTo(org);
  lines.push(payee
    ? `Please pay ${formatCents(totalCents)} by check payable to “${payee}”.`
    : `Please pay ${formatCents(totalCents)} by check.`);
  const address = mailingAddress(org);
  if (address) lines.push(`Mail it to: ${address}.`);
  if (code) lines.push(`Write your confirmation code ${code} on the check.`);
  return lines;
}
