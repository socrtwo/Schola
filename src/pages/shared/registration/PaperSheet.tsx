/**
 * The mail-in registration form as a printable US Letter sheet. Used by the
 * staff "Printable form" screen and by the public catalog ("Prefer paper?").
 * Only what the school has set is printed; nothing is invented.
 */
import type { ReactNode } from 'react';
import type { Cents, CustomFieldDef, OrgProfile, PolicyPage, RegistrationRules } from '../../../core/model';
import { formatCents } from '../../../core/money';
import { PolicyText } from './PolicyText';
import { mailingAddress, payableTo, priceText } from './text';

export interface SheetRow {
  id: string;
  number: string;
  title: string;
  when: string;
  feeCents: Cents;
  memberFeeCents: Cents | null;
}

interface Props {
  org: OrgProfile;
  termName: string | null;
  rows: SheetRow[];
  formFields: readonly CustomFieldDef[];
  rules: RegistrationRules;
  membership: { label: string; feeCents: Cents } | null;
  policies: readonly PolicyPage[];
}

/** Letter paper, half-inch margins. Only applies while printing. */
export const PRINT_PAGE_CSS = '@media print { @page { size: letter; margin: 0.5in; } }';

const SPAN: Record<1 | 2 | 3 | 4 | 6, string> = {
  1: 'col-span-6 sm:col-span-1 print:col-span-1',
  2: 'col-span-6 sm:col-span-2 print:col-span-2',
  3: 'col-span-6 sm:col-span-3 print:col-span-3',
  4: 'col-span-6 sm:col-span-4 print:col-span-4',
  6: 'col-span-6',
};

function WriteIn({ label, span, lines = 1 }: { label: string; span: keyof typeof SPAN; lines?: number }) {
  return (
    <div className={SPAN[span]}>
      {Array.from({ length: lines }, (_, i) => <div key={i} className="h-[0.34in] border-b border-black" />)}
      <div className="text-[10.5pt] leading-tight mt-0.5">{label}</div>
    </div>
  );
}

function Tick({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 mr-5">
      <span className="inline-block w-[0.19in] h-[0.19in] border-2 border-black shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}

function SheetHeading({ children }: { children: ReactNode }) {
  return <h3 className="text-[12pt] font-bold uppercase tracking-wide mb-1">{children}</h3>;
}

function CustomWriteIn({ def }: { def: CustomFieldDef }) {
  const label = `${def.label}${def.required ? '' : ' (optional)'}`;
  switch (def.type) {
    case 'yesno':
      return <div className={SPAN[6]}><span className="mr-4">{label}:</span><Tick>Yes</Tick><Tick>No</Tick></div>;
    case 'choice':
      return (
        <div className={SPAN[6]}>
          <span className="mr-4">{label}:</span>
          {(def.options ?? []).map(o => <Tick key={o}>{o}</Tick>)}
        </div>
      );
    case 'longtext':
      return <WriteIn label={label} span={6} lines={2} />;
    case 'number':
    case 'date':
      return <WriteIn label={label} span={2} />;
    default:
      return <WriteIn label={label} span={6} />;
  }
}

export function PaperSheet({ org, termName, rows, formFields, rules, membership, policies }: Props) {
  const orgName = org.name?.trim();
  const cityLine = [org.city, [org.state, org.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const address = [org.street, cityLine].filter(Boolean).join(', ');
  const contact = [org.phone, org.email, org.website].filter(Boolean).join(' · ');
  const payee = payableTo(org);
  const mailTo = mailingAddress(org);
  const showMember = !!membership && rows.some(r => r.memberFeeCents !== null && r.memberFeeCents !== r.feeCents);
  const lateNote = rules.deadlineMode !== 'none' && rules.allowLateRegistration && rules.lateFeeCents > 0;

  return (
    <article
      aria-label="Registration form"
      className="paper-sheet mx-auto w-full max-w-[8.5in] bg-white text-black border border-gray-400 shadow-lg print:border-0 print:shadow-none print:max-w-none"
    >
      <style>{PRINT_PAGE_CSS}</style>
      <div className="p-5 sm:p-[0.5in] print:p-0 text-[12pt] leading-snug space-y-[0.16in]">
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1 border-b-2 border-black pb-2">
          <div className="min-w-0">
            {orgName && <p className="text-[20pt] font-extrabold leading-tight break-words">{orgName}</p>}
            {org.tagline && <p className="text-[11pt]">{org.tagline}</p>}
            {address && <p className="text-[10.5pt]">{address}</p>}
            {contact && <p className="text-[10.5pt]">{contact}</p>}
          </div>
          <div className="text-right ml-auto">
            <h2 className="text-[16pt] font-bold leading-tight">Registration Form</h2>
            {termName && <p className="text-[12pt]">{termName}</p>}
          </div>
        </header>

        <p>
          Please print clearly. Tick each class or event you would like, add up the fees, and{' '}
          {mailTo ? <>mail this form with your check to <strong>{mailTo}</strong>.</> : 'return this form with your payment.'}
          {payee && <> Make checks payable to <strong>{payee}</strong>.</>}
          {' '}Please do not send cash by mail.
          {org.phone && <> Questions? Call <strong className="whitespace-nowrap">{org.phone}</strong>.</>}
        </p>

        <section className="break-inside-avoid">
          <SheetHeading>Your details</SheetHeading>
          <div className="grid grid-cols-6 gap-x-[0.25in] gap-y-[0.08in]">
            <WriteIn label="First name" span={3} />
            <WriteIn label="Last name" span={3} />
            <WriteIn label={`Street address${rules.requireAddress ? '' : ' (optional)'}`} span={6} />
            <WriteIn label="City" span={3} />
            <WriteIn label="State" span={1} />
            <WriteIn label="ZIP" span={2} />
            <WriteIn label="Phone" span={2} />
            <WriteIn label="Email" span={4} />
            <WriteIn label={`Date of birth${rules.requireBirthDate ? '' : ' (optional)'}`} span={2} />
            {membership && (
              <div className={`${SPAN[4]} flex items-end`}>
                <span className="mr-4">Are you a member ({membership.label})?</span><Tick>Yes</Tick><Tick>No</Tick>
              </div>
            )}
            <WriteIn label="Emergency contact name (optional)" span={4} />
            <WriteIn label="Emergency contact phone (optional)" span={2} />
            <WriteIn label="Anything we should arrange so you can take part? (optional)" span={6} />
            <div className={SPAN[6]}>
              <span className="mr-4">You are happy to hear from us by:</span><Tick>Email</Tick><Tick>Text message</Tick><Tick>Post</Tick>
            </div>
            {formFields.map(f => <CustomWriteIn key={f.key} def={f} />)}
          </div>
        </section>

        <section>
          <SheetHeading>Classes and events — tick each one you want</SheetHeading>
          {rows.length === 0 ? (
            <p>No classes or events are open for registration on this form.</p>
          ) : (
            <table className="w-full border-collapse text-[11pt]">
              <caption className="sr-only">Offerings on this form, with when they meet and the fee</caption>
              <thead>
                <tr className="border-b-2 border-black text-left">
                  <th scope="col" className="py-1 pr-2 w-[0.32in]"><span className="sr-only">Tick to choose</span></th>
                  <th scope="col" className="py-1 pr-3">No.</th>
                  <th scope="col" className="py-1 pr-3">Title and dates</th>
                  <th scope="col" className="py-1 pr-2 text-right">Fee</th>
                  {showMember && <th scope="col" className="py-1 text-right">Members</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id} className="border-b border-gray-500 break-inside-avoid align-top">
                    <td className="py-1 pr-2"><span className="inline-block w-[0.19in] h-[0.19in] border-2 border-black mt-0.5" aria-hidden="true" /></td>
                    <td className="py-1 pr-3 font-semibold whitespace-nowrap">{r.number}</td>
                    <td className="py-1 pr-3">
                      <span className="font-semibold">{r.title}</span>
                      {r.when && <span className="block text-[10pt]">{r.when}</span>}
                    </td>
                    <td className="py-1 pr-2 text-right tabular-nums whitespace-nowrap">{priceText(r.feeCents)}</td>
                    {showMember && <td className="py-1 text-right tabular-nums whitespace-nowrap">{r.memberFeeCents === null ? '' : priceText(r.memberFeeCents)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {rules.waitlistEnabled && (
            <p className="mt-2"><Tick>If a class is full, please put me on its waitlist.</Tick></p>
          )}
        </section>

        <section className="break-inside-avoid">
          <SheetHeading>Payment</SheetHeading>
          {membership && membership.feeCents > 0 && (
            <p><Tick>Add {membership.label} ({formatCents(membership.feeCents)})</Tick></p>
          )}
          {lateNote && (
            <p>Forms received after the registration deadline add a late fee of {formatCents(rules.lateFeeCents)}, once per form.</p>
          )}
          <div className="grid grid-cols-6 gap-x-[0.25in] gap-y-[0.08in] mt-1">
            <WriteIn label="Total enclosed ($)" span={2} />
            <WriteIn label="Check number" span={2} />
            <WriteIn label="Date" span={2} />
            <WriteIn label="Signature" span={6} />
          </div>
        </section>

        <section className="border-2 border-black p-2 text-[10pt] break-inside-avoid">
          <p className="font-bold">For office use</p>
          <p>Received: ____________ &nbsp; Amount: ____________ &nbsp; Check no.: ____________ &nbsp; Entered by: ____________</p>
        </section>

        {policies.map((p, i) => (
          <section key={p.id} className={`text-[11pt] ${i === 0 ? 'print:break-before-page' : ''} pt-2`}>
            <SheetHeading>{p.title}</SheetHeading>
            <PolicyText body={p.body} />
          </section>
        ))}
      </div>
    </article>
  );
}
