import type { RefObject } from 'react';
import { Check, Mail } from 'lucide-react';
import { formatPhone, isValidEmail } from '../../domain/text';
import type { Db, Registration } from '../../domain/types';
import { courseById } from '../../store/enrollments';
import { markConfirmationSent } from '../../store/registrations';
import { studentById } from '../../store/students';
import { DemoBadge, useSave } from '../../ui';
import { unsentConfirmations } from './NeedsAttention';

export function registrationClasses(db: Db, reg: Registration): string[] {
  return reg.courseIds.map(id => courseById(db, id)?.title ?? 'A class that has since been removed');
}

export function recordedWhen(reg: Registration): string {
  return new Date(reg.recordedAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

/** A ready-to-send confirmation email. Only facts from the registration go in it; nothing is worked out. */
function mailtoLink(db: Db, reg: Registration): string {
  const org = db.settings.orgName.trim();
  const phone = db.settings.helpPhone.trim();
  const lines = [
    `Hello ${reg.studentName},`,
    '',
    `Your registration${org ? ` with ${org}` : ''} is confirmed.`,
    `Confirmation code: ${reg.confirmationCode}`,
    '',
    'You are registered for:',
    ...reg.courseIds.map(id => {
      const c = courseById(db, id);
      if (!c) return '- A class that has since been removed';
      const when = [c.day, c.time].filter(Boolean).join(' ');
      return `- ${[c.title, when, c.location].filter(Boolean).join(', ')}`;
    }),
    '',
    ...(phone ? [`Questions? Call ${phone}.`, ''] : []),
    ...(org ? [org] : []),
  ];
  const subject = `${org ? `${org}: ` : ''}registration confirmed (${reg.confirmationCode})`;
  // As a mailto link is written (RFC 6068): the address keeps its "@", and line breaks in the body are CR LF.
  const to = encodeURIComponent(reg.email.trim()).replace(/%40/g, '@');
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join('\r\n'))}`;
}

/**
 * Registrations that have not had a confirmation sent, with a way to write the
 * email and to tick each one off. This is where the dashboard's reminder is
 * put right, so the reminder can always be cleared.
 */
export function ConfirmationsToSend({ db, headingRef, onMarked }: {
  db: Db;
  headingRef: RefObject<HTMLHeadingElement>;
  /** Called after a registration was really saved as "sent". */
  onMarked: () => void;
}) {
  const save = useSave();
  const waiting = unsentConfirmations(db);
  if (waiting.length === 0) return null;

  const mark = (reg: Registration) => {
    const out = save(draft => markConfirmationSent(draft, reg.id), `Marked as sent: the confirmation for ${reg.studentName}.`);
    if (out.ok) onMarked();
  };

  return (
    <section className="card" aria-labelledby="confirmations-heading">
      <h2 id="confirmations-heading" ref={headingRef} tabIndex={-1} className="text-lg font-semibold text-gray-900">
        Confirmations to send
      </h2>
      <p className="text-base text-gray-800 mt-1 max-w-3xl">
        These people registered but have not been sent a confirmation. Write to them (or tell them in person), then
        choose &ldquo;Mark as sent&rdquo;.
      </p>
      <ul className="mt-3 divide-y divide-gray-200">
        {waiting.map(reg => {
          const student = studentById(db, reg.studentId);
          const email = reg.email.trim();
          const phone = reg.phone.trim();
          return (
            <li key={reg.id} className="py-3 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="text-base text-gray-900">
                <p>
                  <span className="font-semibold">{reg.studentName}</span>
                  {student?.demo && <> <DemoBadge /></>}
                </p>
                <p className="text-sm text-gray-800">
                  {[email, formatPhone(phone)].filter(Boolean).join(' · ') || 'No email address or phone number on the form'}
                </p>
                <p className="text-sm text-gray-800">
                  {registrationClasses(db, reg).join(', ')} · Registered {recordedWhen(reg)} ·
                  Confirmation code <span className="font-mono font-semibold">{reg.confirmationCode}</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2 shrink-0">
                {isValidEmail(email) && (
                  <a href={mailtoLink(db, reg)} className="btn-secondary">
                    <Mail className="w-5 h-5" aria-hidden="true" />
                    Write the email<span className="sr-only"> to {reg.studentName}</span>
                  </a>
                )}
                <button type="button" className="btn-secondary" onClick={() => mark(reg)}>
                  <Check className="w-5 h-5" aria-hidden="true" />
                  Mark as sent<span className="sr-only">: {reg.studentName}</span>
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
