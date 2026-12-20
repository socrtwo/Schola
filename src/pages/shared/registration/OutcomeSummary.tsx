/**
 * What a saved registration did, offering by offering, and the amount due.
 * Built only from the result the registration service returned, so it never
 * describes something that was not saved.
 */
import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import type { Cents, ID } from '../../../core/model';
import { formatCents } from '../../../core/money';
import type { OfferingOutcome } from '../../../core/publicRegistration';
import { priceText } from './text';

export interface OfferingLabel {
  number: string;
  title: string;
  when?: string;
}

interface Props {
  outcomes: readonly OfferingOutcome[];
  label: (offeringId: ID) => OfferingLabel | null;
  totalCents: Cents;
  lateFeeCents: Cents;
  /** "you" (public) or "they" (staff). */
  audience: 'public' | 'staff';
  size?: 'large' | 'normal';
  headingLevel?: 2 | 3;
}

function Name({ l }: { l: OfferingLabel | null }) {
  if (!l) return <span className="font-semibold">An offering that is no longer listed</span>;
  return (
    <span>
      <span className="font-semibold">{l.number ? `${l.number} · ` : ''}{l.title}</span>
      {l.when && <span className="block text-gray-700">{l.when}</span>}
    </span>
  );
}

export function OutcomeSummary({ outcomes, label, totalCents, lateFeeCents, audience, size = 'normal', headingLevel = 2 }: Props) {
  const H = headingLevel === 2 ? 'h2' : 'h3';
  const text = size === 'large' ? 'text-lg' : 'text-base';
  const head = size === 'large' ? 'text-xl font-bold text-gray-900' : 'text-lg font-bold text-gray-900';
  const enrolled = outcomes.filter((o): o is Extract<OfferingOutcome, { result: 'enrolled' }> => o.result === 'enrolled');
  const waitlisted = outcomes.filter((o): o is Extract<OfferingOutcome, { result: 'waitlisted' }> => o.result === 'waitlisted');
  const refused = outcomes.filter((o): o is Extract<OfferingOutcome, { result: 'refused' }> => o.result === 'refused');
  const you = audience === 'public';

  return (
    <div className={`space-y-5 ${text}`}>
      {enrolled.length > 0 && (
        <section>
          <H className={`${head} flex items-center gap-2`}>
            <CheckCircle2 className="w-6 h-6 text-green-700 print:hidden" aria-hidden="true" />
            {you ? 'You are registered for' : 'Registered for'}
          </H>
          <ul className="mt-2 divide-y divide-gray-200 border-y border-gray-200">
            {enrolled.map(o => (
              <li key={o.offeringId} className="py-2 flex flex-wrap justify-between gap-x-4 gap-y-1">
                <Name l={label(o.offeringId)} />
                <span className="font-semibold tabular-nums">{priceText(o.priceCents)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {waitlisted.length > 0 && (
        <section>
          <H className={`${head} flex items-center gap-2`}>
            <Clock className="w-6 h-6 text-amber-700 print:hidden" aria-hidden="true" />
            On the waitlist
          </H>
          <p className="text-gray-800 mt-1">
            {you
              ? 'These are full. You have a place on the waitlist; we will contact you if a place opens. You do not pay for these unless you get a place.'
              : 'These are full. They are on the waitlist and pay only if they get a place.'}
          </p>
          <ul className="mt-2 divide-y divide-gray-200 border-y border-gray-200">
            {waitlisted.map(o => (
              <li key={o.offeringId} className="py-2 flex flex-wrap justify-between gap-x-4 gap-y-1">
                <Name l={label(o.offeringId)} />
                <span className="font-semibold">Number {o.position} on the waitlist</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {refused.length > 0 && (
        <section>
          <H className={`${head} flex items-center gap-2`}>
            <XCircle className="w-6 h-6 text-red-700 print:hidden" aria-hidden="true" />
            Not registered
          </H>
          <ul className="mt-2 divide-y divide-gray-200 border-y border-gray-200">
            {refused.map(o => (
              <li key={o.offeringId} className="py-2">
                <Name l={label(o.offeringId)} />
                <span className="block text-red-800 font-semibold">{o.reason}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <dl className="border-t-2 border-gray-400 pt-3 space-y-1">
        {lateFeeCents > 0 && (
          <div className="flex justify-between gap-4">
            <dt>Late registration fee</dt>
            <dd className="tabular-nums">{formatCents(lateFeeCents)}</dd>
          </div>
        )}
        <div className="flex justify-between gap-4 font-bold">
          <dt>Amount due</dt>
          <dd className="tabular-nums">{formatCents(totalCents)}</dd>
        </div>
      </dl>
    </div>
  );
}
