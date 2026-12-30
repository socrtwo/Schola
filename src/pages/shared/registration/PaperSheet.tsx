/**
 * The mail-in registration form as a printable US Letter sheet. Used by the
 * staff "Printable form" screen and by the public catalog ("Prefer paper?").
 * Only what the school has set is printed; nothing is invented.
 */
import type { ReactNode } from 'react';
import { passTitle } from '../../../core/directory';
import type { Cents, CustomFieldDef, OfferingKind, OrgProfile, PolicyPage, RegistrationRules } from '../../../core/model';
import { formatCents } from '../../../core/money';
import type { PublicDirectory } from '../../../core/publicRegistration';
import { PolicyText } from './PolicyText';
import { mailingAddress, payableTo, priceText } from './text';

export interface SheetRow {
  id: string;
  number: string;
  title: string;
  kind: string;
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
  kinds: readonly OfferingKind[];
  /** For a school with its own list of people: student ID, building and unit instead of an address, and the lines that stand for several events. */
  directory: PublicDirectory | null;
  /** Print the form a second time, for the person to keep. */
  keepCopy?: boolean;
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

export function PaperSheet({ keepCopy = false, ...form }: Props) {
  return (
    <>
      <Sheet {...form} />
      {keepCopy && <div className="hidden print:block print:break-before-page" aria-hidden="true"><Sheet {...form} policies={[]} copy /></div>}
    </>
  );
}

function Sheet({ org, termName, rows, formFields, rules, membership, policies, kinds, directory, copy = false }: Omit<Props, 'keepCopy'> & { copy?: boolean }) {
  const orgName = org.name?.trim();
  const cityLine = [org.city, [org.state, org.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const address = [org.street, cityLine].filter(Boolean).join(', ');
  const contact = [org.phone, org.email, org.website].filter(Boolean).join(' · ');
  const payee = payableTo(org);
  const mailTo = mailingAddress(org);
  const showMember = !!membership && rows.some(r => r.memberFeeCents !== null && r.memberFeeCents !== r.feeCents);
  const passes = (directory?.passes ?? []).filter(p => rows.some(r => p.kinds.includes(r.kind)));
  const recurring = (r: SheetRow) => kinds.find(k => k.key === r.kind)?.recurring ?? false;
  const classes = directory ? rows.filter(recurring) : [];
  const events = directory ? rows.filter(r => !recurring(r)) : rows;
  const sum = (list: readonly SheetRow[], fee: (r: SheetRow) => Cents) => list.reduce((n, r) => n + fee(r), 0);
  const columns = showMember ? 5 : 4;
  const line = (r: Omit<SheetRow, 'kind'>, bold = false) => (
    <tr key={r.id} className={`border-b border-gray-500 break-inside-avoid align-top ${bold ? 'font-bold' : ''}`}>
      <td className="py-1 pr-2"><span className="inline-block w-[0.19in] h-[0.19in] border-2 border-black mt-0.5" aria-hidden="true" /></td>
      <td className="py-1 pr-3 font-semibold whitespace-nowrap">{r.number}</td>
      <td className="py-1 pr-3 [overflow-wrap:anywhere]">
        <span className="font-semibold">{r.title}</span>
        {r.when && <span className="block text-[10pt]">{r.when}</span>}
      </td>
      <td className="py-1 pr-2 text-right tabular-nums whitespace-nowrap">{priceText(r.feeCents)}</td>
      {showMember && <td className="py-1 text-right tabular-nums whitespace-nowrap">{r.memberFeeCents === null ? '' : priceText(r.memberFeeCents)}</td>}
    </tr>
  );
  const heading = (text: string, note?: string) => (
    <tr className="break-inside-avoid break-after-avoid"><th scope="colgroup" colSpan={columns} className="pt-3 pb-1 text-left">
      <span className="text-[12pt] font-bold">{text}</span>
      {note && <PolicyText body={note} className="text-[10pt] font-normal" />}
    </th></tr>
  );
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
            {copy && <p className="text-[12pt] font-bold border-2 border-black px-2 mt-1">Copy for your records</p>}
          </div>
        </header>

        <p>
          Please print clearly. Tick each class or event you would like, add up the fees, and{' '}
          {mailTo ? <>mail this form with your check to <strong>{mailTo}</strong>.</> : 'return this form with your payment.'}
          {payee && <> Make checks payable to <strong>{payee}</strong>.</>}
          {' '}Please do not send cash by mail.
          {directory && <> Use a separate form and a separate check for each person, and write that person’s name on the memo line of the check.</>}
          {org.phone && <> Questions? Call <strong className="whitespace-nowrap">{org.phone}</strong>.</>}
        </p>

        <section className="break-inside-avoid">
          <SheetHeading>Your details</SheetHeading>
          <div className="grid grid-cols-6 gap-x-[0.25in] gap-y-[0.08in]">
            <WriteIn label="First name" span={3} />
            <WriteIn label="Last name" span={3} />
            {directory && <><WriteIn label="Building" span={3} /><WriteIn label="Unit" span={1} /><WriteIn label="Student ID, if you know it" span={2} /></>}
            {(!directory || rules.requireAddress) && (
              <>
                <WriteIn label={`Street address${rules.requireAddress ? '' : ' (optional)'}`} span={6} />
                <WriteIn label="City" span={3} />
                <WriteIn label="State" span={1} />
                <WriteIn label="ZIP" span={2} />
              </>
            )}
            <WriteIn label="Phone" span={2} />
            {directory && <WriteIn label="Cell phone" span={2} />}
            <WriteIn label="Email" span={directory ? 6 : 4} />
            {/* What the school has on file already is not asked again. */}
            {(!directory || rules.requireBirthDate) && <WriteIn label={`Date of birth${rules.requireBirthDate ? '' : ' (optional)'}`} span={2} />}
            {membership && (
              <div className={`${SPAN[4]} flex items-end`}>
                <span className="mr-4">Are you a member ({membership.label})?</span><Tick>Yes</Tick><Tick>No</Tick>
              </div>
            )}
            {!directory && <><WriteIn label="Emergency contact name (optional)" span={4} /><WriteIn label="Emergency contact phone (optional)" span={2} /></>}
            <WriteIn label="Anything we should arrange so you can take part? (optional)" span={6} />
            {!directory && (
              <div className={SPAN[6]}>
                <span className="mr-4">You are happy to hear from us by:</span><Tick>Email</Tick><Tick>Text message</Tick><Tick>Post</Tick>
              </div>
            )}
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
                {passes.map(p => {
                  const mine = rows.filter(r => p.kinds.includes(r.kind));
                  return line({ id: p.id, number: p.number, title: passTitle(p, mine.length), when: '', feeCents: sum(mine, r => r.feeCents), memberFeeCents: sum(mine, r => r.memberFeeCents ?? r.feeCents) }, true);
                })}
                {classes.length > 0 && events.length > 0 && heading('Events')}
                {events.map(r => line(r))}
                {classes.length > 0 && heading(directory?.classesHeading?.trim() || 'Classes', directory?.classesNote?.trim())}
                {classes.map(r => line(r))}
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
