import { formatCents } from '../../domain/money';
import type { Cents, Course, RegistrationPaymentMethod, Settings } from '../../domain/types';
import type { RegistrationResult } from '../../store/registrations';
import { classCount, courseWhen } from './model';

export interface ReceiptCourse {
  id: string;
  title: string;
  when: string;
  location: string;
  instructor: string;
  feeCents: Cents;
}

/**
 * What the "You're registered" screen shows. It is copied from the result the
 * store returned for a registration that really was saved, so the screen can
 * never describe something that is not in the database.
 */
export interface Receipt {
  registrationId: string;
  confirmationCode: string;
  mode: 'online' | 'paper';
  firstName: string;
  fullName: string;
  email: string;
  phone: string;
  /** Classes the person was newly enrolled in. */
  enrolled: ReceiptCourse[];
  /** Classes on the form that were skipped because the person already had them. */
  alreadyEnrolled: string[];
  feesCents: Cents;
  amountEnclosedCents: Cents;
  balanceDueCents: Cents;
  overpaidCents: Cents;
  /** What was done with the overpayment, when there was one. */
  overpaidAs: 'credit' | 'donation' | null;
  paymentMethod: RegistrationPaymentMethod;
  checkNumber: string;
  /** A new directory record was created (false = added to an existing person). */
  studentCreated: boolean;
  /** Other directory records with the same name, for staff to review. */
  sameNameOthers: number;
  recordedAt: number;
}

export function buildReceipt(result: RegistrationResult, courses: Course[], firstNameAsTyped: string): Receipt {
  const byId = new Map(courses.map(c => [c.id, c]));
  const reg = result.registration;
  const pick = (ids: string[]): Course[] => ids.map(id => byId.get(id)).filter((c): c is Course => !!c);
  return {
    registrationId: reg.id,
    confirmationCode: reg.confirmationCode,
    mode: reg.mode,
    firstName: firstNameAsTyped.trim().replace(/\s+/g, ' '),
    fullName: reg.studentName,
    email: reg.email,
    phone: reg.phone,
    enrolled: pick(result.enrolledCourseIds).map(c => ({
      id: c.id, title: c.title, when: courseWhen(c), location: c.location, instructor: c.instructor, feeCents: c.feeCents,
    })),
    alreadyEnrolled: pick(result.alreadyEnrolledCourseIds).map(c => c.title),
    feesCents: reg.expectedCents,
    amountEnclosedCents: reg.amountEnclosedCents,
    balanceDueCents: result.balanceDueCents,
    overpaidCents: result.overpaidCents,
    overpaidAs: result.overpaidCents > 0
      ? (result.payments.some(p => p.category === 'Donation') ? 'donation' : 'credit')
      : null,
    paymentMethod: reg.paymentMethod,
    checkNumber: reg.checkNumber ?? '',
    studentCreated: result.studentCreated,
    sameNameOthers: result.sameNameOthers.length,
    recordedAt: reg.recordedAt,
  };
}

/** "by check #500" / "in cash" / "by card". */
export function paidHow(r: Pick<Receipt, 'paymentMethod' | 'checkNumber'>): string {
  if (r.paymentMethod === 'check') return r.checkNumber ? `by check #${r.checkNumber}` : 'by check';
  if (r.paymentMethod === 'cash') return 'in cash';
  if (r.paymentMethod === 'card') return 'by card';
  return '';
}

/** One plain sentence about where the money stands. */
export function balanceSentence(r: Receipt): string {
  if (r.amountEnclosedCents === 0) {
    if (r.feesCents === 0) return 'There is no fee for these classes.';
    return r.mode === 'paper'
      ? `No payment has been received yet. Balance due: ${formatCents(r.balanceDueCents)}.`
      : `Amount due: ${formatCents(r.balanceDueCents)}. You have not paid yet; we will contact you to arrange payment.`;
  }
  if (r.balanceDueCents > 0) return `Balance still due: ${formatCents(r.balanceDueCents)}.`;
  if (r.overpaidCents > 0) {
    return r.overpaidAs === 'donation'
      ? `Paid in full. The extra ${formatCents(r.overpaidCents)} was recorded as a donation. Thank you!`
      : `Paid in full. The extra ${formatCents(r.overpaidCents)} is kept as a credit on your account.`;
  }
  return 'Paid in full. Thank you!';
}

export function confirmationSubject(r: Receipt, settings: Settings): string {
  const org = settings.orgName.trim();
  return `${org ? `${org}: ` : ''}registration confirmed (${r.confirmationCode})`;
}

/** Body of the confirmation email. Built only from the saved registration. */
export function confirmationEmailBody(r: Receipt, settings: Settings): string {
  const org = settings.orgName.trim();
  const phone = settings.helpPhone.trim();
  const lines: string[] = [];
  lines.push(`Hello${r.firstName ? ` ${r.firstName}` : ''},`);
  lines.push('');
  lines.push(`Your registration${org ? ` with ${org}` : ''} is confirmed.`);
  lines.push(`Confirmation code: ${r.confirmationCode}`);
  lines.push('');
  lines.push('You are registered for:');
  for (const c of r.enrolled) {
    const where = [c.when, c.location].filter(Boolean).join(', ');
    lines.push(`  - ${c.title}${where ? ` (${where})` : ''}${c.instructor ? `. Instructor: ${c.instructor}` : ''}. Fee: ${formatCents(c.feeCents)}`);
  }
  if (r.alreadyEnrolled.length > 0) {
    lines.push('');
    lines.push(`You were already registered for: ${r.alreadyEnrolled.join(', ')} (not added a second time).`);
  }
  lines.push('');
  lines.push(`Total fees: ${formatCents(r.feesCents)}`);
  if (r.amountEnclosedCents > 0) {
    lines.push(`Amount received: ${formatCents(r.amountEnclosedCents)} ${paidHow(r)}`.trim());
  }
  lines.push(balanceSentence(r));
  lines.push('');
  lines.push(`If any detail looks wrong, please reply to this message${phone ? ` or call ${phone}` : ''} and we will fix it.`);
  if (org) {
    lines.push('');
    lines.push(`— ${org}`);
  }
  return lines.join('\n');
}

/** A short text message with the same facts. */
export function confirmationSmsBody(r: Receipt, settings: Settings): string {
  const org = settings.orgName.trim();
  const titles = r.enrolled.slice(0, 3).map(c => c.title).join(', ');
  const more = r.enrolled.length > 3 ? ` and ${classCount(r.enrolled.length - 3)} more` : '';
  const money = r.balanceDueCents > 0
    ? ` Balance due ${formatCents(r.balanceDueCents)}.`
    : r.feesCents > 0 ? ' Paid in full.' : '';
  return `${org ? `${org}: ` : ''}Registration confirmed. Code ${r.confirmationCode}. Classes: ${titles}${more}.${money}`;
}

/** `mailto:` link that opens the device's mail app with the confirmation ready to send. */
export function mailtoHref(r: Receipt, settings: Settings): string | null {
  const email = r.email.trim();
  const at = email.lastIndexOf('@');
  if (at <= 0 || at === email.length - 1) return null;
  // The "@" stays literal; everything else is escaped.
  const address = `${encodeURIComponent(email.slice(0, at))}@${encodeURIComponent(email.slice(at + 1))}`;
  return `mailto:${address}?subject=${encodeURIComponent(confirmationSubject(r, settings))}`
    + `&body=${encodeURIComponent(confirmationEmailBody(r, settings))}`;
}

/** `sms:` link that opens the device's messaging app with the confirmation ready to send. */
export function smsHref(r: Receipt, settings: Settings): string | null {
  const number = r.phone.replace(/[^\d+]/g, '');
  if (number.replace(/\D/g, '').length < 7) return null;
  // "?&body=" is the form both iOS and Android accept.
  return `sms:${number}?&body=${encodeURIComponent(confirmationSmsBody(r, settings))}`;
}
