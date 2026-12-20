import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, MessageSquare, PartyPopper, Printer } from 'lucide-react';
import { formatCents } from '../../domain/money';
import { formatDate, localISODate } from '../../domain/text';
import type { Settings } from '../../domain/types';
import { tryMutate } from '../../store/hooks';
import { markConfirmationSent } from '../../store/registrations';
import { Notice } from '../../ui';
import { feeLabel } from './CoursesStep';
import { formatRemaining, spokenRemaining } from './InactivityDialog';
import { StepHeading } from './layout';
import { mailtoHref, paidHow, smsHref, type Receipt } from './receipt';

interface Props {
  receipt: Receipt;
  settings: Settings;
  /** Self-service only: seconds until this screen returns to the welcome step. Null when no timer runs. */
  secondsLeft: number | null;
  onStay: () => void;
  onReset: () => void;
}

/**
 * Step 5: shown only for a registration that really was saved. Everything on
 * it comes from what the store returned, not from what was typed.
 */
export function SuccessStep({ receipt, settings, secondsLeft, onStay, onReset }: Props) {
  const isPaper = receipt.mode === 'paper';
  const orgName = settings.orgName.trim();
  const phone = settings.helpPhone.trim();
  const mailto = mailtoHref(receipt, settings);
  const sms = smsHref(receipt, settings);
  const [sent, setSent] = useState<'recorded' | 'not-recorded' | null>(null);

  /** The link itself opens the mail or messaging app; this notes on the registration that it was used. */
  const markSent = () => {
    const out = tryMutate(db => markConfirmationSent(db, receipt.registrationId));
    setSent(out.ok ? 'recorded' : 'not-recorded');
  };

  return (
    <section className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6 sm:p-12 print:border-0 print:shadow-none print:rounded-none print:p-0 print:text-black">
      {/* Letterhead for the printed copy only. */}
      <div className="hidden print:block mb-6 pb-3 border-b-2 border-black">
        {orgName && <p className="text-2xl font-bold">{orgName}</p>}
        <p className="text-base">Registration confirmation · printed {formatDate(localISODate())}</p>
      </div>

      {secondsLeft !== null && (
        <div className="mb-8 print:hidden">
          <Notice
            tone="info"
            action={<button type="button" className="btn-secondary" onClick={onStay}>Stay on this page</button>}
          >
            For your privacy, this page will go back to the start in{' '}
            <strong className="tabular-nums whitespace-nowrap">{formatRemaining(secondsLeft)}</strong>.
          </Notice>
          <p className="sr-only" role="status">
            {secondsLeft <= 30 ? `This page will go back to the start within ${spokenRemaining(secondsLeft)}.` : ''}
          </p>
        </div>
      )}

      <div className="text-center">
        <div className="w-20 h-20 mx-auto bg-green-100 rounded-full flex items-center justify-center print:hidden" aria-hidden="true">
          <PartyPopper className="w-10 h-10 text-green-800" />
        </div>
        <StepHeading className="mt-6 print:mt-0">{isPaper ? 'Registration saved' : 'You’re registered!'}</StepHeading>
        <p className="mt-4 text-lg sm:text-xl text-gray-800 max-w-xl mx-auto">
          {isPaper
            ? <>The registration for <strong>{receipt.fullName}</strong> has been saved.</>
            : <>Thank you{receipt.firstName ? `, ${receipt.firstName}` : ''}. Your place is saved. Please keep your confirmation code.</>}
        </p>
      </div>

      <div className="mt-8 mx-auto max-w-xl bg-gray-50 border border-gray-300 rounded-xl p-5 text-left print:bg-white print:border-black print:max-w-none">
        <p className="text-base text-gray-700">Confirmation code</p>
        <p className="text-3xl font-mono font-bold tracking-[0.2em] text-gray-900 break-all">{receipt.confirmationCode}</p>

        <dl className="mt-4 text-lg">
          <div className="flex flex-wrap justify-between gap-x-4 py-1">
            <dt className="text-gray-700">Name</dt>
            <dd className="font-semibold text-gray-900 text-right break-words min-w-0">{receipt.fullName}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-x-4 py-1">
            <dt className="text-gray-700">Registered on</dt>
            <dd className="font-semibold text-gray-900 text-right">{formatDate(localISODate(new Date(receipt.recordedAt)))}</dd>
          </div>
        </dl>

        <h2 className="mt-4 pt-4 border-t border-gray-300 text-xl font-bold text-gray-900">
          {receipt.enrolled.length === 1 ? 'Class' : `Classes (${receipt.enrolled.length})`}
        </h2>
        <ul className="mt-1 divide-y divide-gray-300">
          {receipt.enrolled.map(c => (
            <li key={c.id} className="py-2.5 flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
              <div className="min-w-0">
                <p className="text-lg font-semibold text-gray-900 break-words">{c.title}</p>
                {(c.when || c.location) && (
                  <p className="text-base text-gray-700 break-words">{[c.when, c.location].filter(Boolean).join(' · ')}</p>
                )}
              </div>
              <p className="text-lg font-semibold text-gray-900 tabular-nums">{feeLabel(c.feeCents)}</p>
            </li>
          ))}
        </ul>
        {receipt.alreadyEnrolled.length > 0 && (
          <p className="mt-2 text-base text-gray-900">
            <strong>Not added again:</strong> {receipt.alreadyEnrolled.join(', ')} —{' '}
            {isPaper ? 'this person was' : 'you were'} already registered for {receipt.alreadyEnrolled.length === 1 ? 'it' : 'them'}.
          </p>
        )}

        <dl className="mt-3 pt-3 border-t-2 border-gray-400 text-lg">
          <div className="flex flex-wrap justify-between gap-x-4 py-1">
            <dt className="font-semibold text-gray-900">Total fees</dt>
            <dd className="font-bold text-gray-900 tabular-nums">{formatCents(receipt.feesCents)}</dd>
          </div>
          {receipt.amountEnclosedCents > 0 && (
            <div className="flex flex-wrap justify-between gap-x-4 py-1">
              <dt className="text-gray-900">Amount received {paidHow(receipt)}</dt>
              <dd className="font-bold text-gray-900 tabular-nums">{formatCents(receipt.amountEnclosedCents)}</dd>
            </div>
          )}
        </dl>
        <p className="mt-2 text-lg font-bold text-gray-900">
          {receipt.balanceDueCents > 0 && receipt.amountEnclosedCents > 0
            ? `Balance still due ${formatCents(receipt.balanceDueCents)}`
            : receipt.overpaidCents > 0
              ? `Overpaid by ${formatCents(receipt.overpaidCents)} — ${receipt.overpaidAs === 'donation' ? 'recorded as a donation' : 'kept as credit on the account'}`
              : receipt.amountEnclosedCents > 0
                ? 'Paid in full'
                : receipt.feesCents === 0
                  ? 'There is no fee for these classes.'
                  : isPaper
                    ? `No payment received yet. Balance due ${formatCents(receipt.balanceDueCents)}`
                    : `Amount due ${formatCents(receipt.balanceDueCents)}`}
        </p>
        {!isPaper && receipt.balanceDueCents > 0 && (
          <p className="mt-1 text-base text-gray-800">
            You have not paid yet. A member of our staff will contact you to arrange payment by check, cash or card.
          </p>
        )}
      </div>

      {!isPaper && phone && (
        <p className="mt-6 text-lg text-gray-800 text-center">
          Questions? Call us at <strong className="whitespace-nowrap">{phone}</strong>.
        </p>
      )}

      {isPaper && (
        <div className="mt-6 mx-auto max-w-xl space-y-3 text-left print:hidden">
          <p className="text-base text-gray-900">
            {receipt.studentCreated
              ? <>A new directory record was created for <strong>{receipt.fullName}</strong>.</>
              : <>This registration was added to the existing directory record for <strong>{receipt.fullName}</strong>.</>}
            {receipt.amountEnclosedCents > 0 && ' The payment is in the ledger.'}
            {!receipt.studentCreated && ' The amounts above are for this registration only: earlier classes, payments or credit for this person are not included.'}
          </p>
          {receipt.sameNameOthers > 0 && (
            <Notice tone="warning" title="Same name elsewhere in the directory">
              {receipt.sameNameOthers === 1
                ? 'One other record has this name. If it turns out to be the same person, merge the two records on the '
                : `${receipt.sameNameOthers} other records have this name. If any of them is the same person, merge the records on the `}
              <Link to="/students" className="font-semibold underline">Students</Link> page.
            </Notice>
          )}
        </div>
      )}

      <div className="mt-8 mx-auto max-w-xl bg-blue-50 border-2 border-blue-200 rounded-xl p-5 text-left print:hidden">
        <h2 className="text-xl font-bold text-blue-950">Send a confirmation</h2>
        {mailto || sms ? (
          <>
            <p className="text-base text-blue-950 mt-1">
              Opens this device’s email or messaging app with the confirmation already written. Check it, then send it from there.
            </p>
            <div className="mt-3 flex flex-col sm:flex-row gap-3">
              {mailto && (
                <a href={mailto} onClick={markSent} className="btn-primary flex-1">
                  <Mail className="w-5 h-5" aria-hidden="true" />
                  Email confirmation
                </a>
              )}
              {sms && (
                <a href={sms} onClick={markSent} className="btn-secondary flex-1">
                  <MessageSquare className="w-5 h-5" aria-hidden="true" />
                  Text confirmation
                </a>
              )}
            </div>
          </>
        ) : (
          <p className="text-base text-blue-950 mt-1">
            No email address or phone number was given, so a confirmation cannot be sent from here. Print this page instead.
          </p>
        )}
        <p className="mt-2 text-base font-semibold text-blue-950" role="status">
          {sent === 'recorded' && 'Noted on the registration: confirmation sent.'}
          {sent === 'not-recorded' && 'The confirmation opened, but this device could not note on the registration that it was sent.'}
        </p>
      </div>

      <div className="mt-10 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 print:hidden">
        <button type="button" onClick={() => window.print()} className="btn-xl-secondary">
          <Printer className="w-5 h-5" aria-hidden="true" />
          Print this confirmation
        </button>
        <button type="button" onClick={onReset} className="btn-xl-primary">
          {isPaper ? 'Enter another paper form' : 'Register another person'}
        </button>
      </div>
    </section>
  );
}
