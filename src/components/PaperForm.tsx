import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList, Printer } from 'lucide-react';
import { formatPrice } from '../domain/money';
import { formatDate, localISODate } from '../domain/text';
import type { OfferingFormat } from '../domain/types';
import { activeCourses } from '../store/enrollments';
import { useDb } from '../store/hooks';
import { updateSettings } from '../store/misc';
import { Notice, PageHeader, TextAreaField, TextField, useSave, useToast } from '../ui';
import { courseWhen } from './registration/model';

/** How each kind of offering is named on the form. */
const FORMAT_LABEL: Record<OfferingFormat, string> = {
  course: 'Course', lecture: 'Lecture', workshop: 'Workshop', performance: 'Performance',
};

/** The school's details that appear on the printed form. */
interface FormDetails {
  orgName: string;
  termLabel: string;
  helpPhone: string;
  mailingAddress: string;
}

/** Column widths of the "Your information" grid (six columns on paper). */
const SPAN = {
  1: 'sm:col-span-1 print:col-span-1',
  2: 'sm:col-span-2 print:col-span-2',
  3: 'sm:col-span-3 print:col-span-3',
  4: 'sm:col-span-4 print:col-span-4',
  6: 'sm:col-span-6 print:col-span-6',
} as const;

/** A caption with a line to write on. */
function WriteIn({ label, span }: { label: string; span: keyof typeof SPAN }) {
  return (
    <div className={SPAN[span]}>
      <div className="h-[0.34in] border-b border-black" />
      <div className="text-[10.5pt] leading-tight mt-0.5">{label}</div>
    </div>
  );
}

/** An empty box to tick with a pen. */
function TickBox() {
  return <span className="inline-block w-[0.19in] h-[0.19in] border-2 border-black shrink-0 translate-y-[0.03in]" aria-hidden="true" />;
}

function SheetHeading({ children }: { children: ReactNode }) {
  return <h3 className="text-[12pt] font-bold uppercase tracking-wide mb-1">{children}</h3>;
}

/**
 * Printable blank registration form (staff page). The class list comes from
 * the database and the school's details from Settings; anything that is not
 * set is left off the sheet rather than printed blank or invented.
 */
export default function PaperForm() {
  const db = useDb();
  const save = useSave();
  const toast = useToast();
  const courses = activeCourses(db);
  // Catalog codes are optional; a column of blanks would only confuse.
  const showCode = courses.some(c => c.code.trim() !== '');
  const settings = db.settings;
  const tagline = settings.orgTagline.trim();

  const saved: FormDetails = {
    orgName: settings.orgName,
    termLabel: settings.termLabel,
    helpPhone: settings.helpPhone,
    mailingAddress: settings.mailingAddress,
  };
  /** Edits not saved yet. The preview shows them, so a one-off change can be printed without saving. */
  const [draft, setDraft] = useState<FormDetails | null>(null);
  const shown = draft ?? saved;
  const change = (key: keyof FormDetails, value: string) => {
    const next = { ...shown, [key]: value };
    // Typing a box back to what is saved leaves nothing to save.
    const same = (Object.keys(saved) as (keyof FormDetails)[]).every(k => next[k] === saved[k]);
    setDraft(same ? null : next);
  };

  const saveDetails = (e: FormEvent) => {
    e.preventDefault();
    if (!draft) {
      toast.info('Nothing to save: these details already match what is saved.');
      return;
    }
    const out = save(d => updateSettings(d, draft), 'Form details saved. They are also used on the registration page.');
    // Keep what was typed when the device refused the save.
    if (out.ok) setDraft(null);
  };

  const orgName = shown.orgName.trim();
  const term = shown.termLabel.trim();
  const phone = shown.helpPhone.trim();
  const address = shown.mailingAddress.trim();
  const missing = [
    !orgName && 'school or program name',
    !term && 'current term',
    !address && 'mailing address',
    !phone && 'help phone number',
  ].filter((x): x is string => !!x);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Blank Paper Form"
        description="A blank registration form to print on Letter paper and hand out or mail. People tick the classes they want, enclose their payment and send it back; you then type it in."
        actions={
          <>
            <Link to="/register?mode=paper" className="btn-secondary">
              <ClipboardList className="w-5 h-5" aria-hidden="true" />
              Enter a completed paper form
            </Link>
            <button type="button" onClick={() => window.print()} className="btn-primary">
              <Printer className="w-5 h-5" aria-hidden="true" />
              Print form
            </button>
          </>
        }
      />

      <section className="card print:hidden" aria-labelledby="paper-form-details">
        <h2 id="paper-form-details" className="text-lg font-bold text-gray-900">Details printed on the form</h2>
        <p className="text-base text-gray-700 mt-1">
          These are your school’s details from{' '}
          <Link to="/settings" className="font-semibold text-blue-800 underline">Settings</Link>; the registration page
          uses them too. A box left empty is simply left off the form.
        </p>
        {missing.length > 0 && (
          <div className="mt-3">
            <Notice tone="warning">
              Not set, so not printed: {missing.join(', ')}.
            </Notice>
          </div>
        )}
        <form onSubmit={saveDetails} noValidate className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          <TextField
            label="School or program name"
            optional
            autoComplete="organization"
            value={shown.orgName}
            onChange={e => change('orgName', e.target.value)}
          />
          <TextField
            label="Current term"
            optional
            help="Printed under the form’s title, for example “Fall 2026”."
            autoComplete="off"
            value={shown.termLabel}
            onChange={e => change('termLabel', e.target.value)}
          />
          <TextAreaField
            label="Mailing address for paper forms"
            optional
            help="Where completed forms should be sent, one line of the address per row."
            autoComplete="off"
            value={shown.mailingAddress}
            onChange={e => change('mailingAddress', e.target.value)}
          />
          <TextField
            label="Help phone number"
            optional
            help="Printed as the number to call with questions."
            type="tel"
            autoComplete="off"
            value={shown.helpPhone}
            onChange={e => change('helpPhone', e.target.value)}
          />
          <div className="md:col-span-2 flex flex-wrap items-center gap-3">
            <button type="submit" className="btn-primary">Save details</button>
            {draft && (
              <button type="button" className="btn-secondary" onClick={() => setDraft(null)}>
                Undo changes
              </button>
            )}
            <p className={`text-base ${draft ? 'font-medium text-amber-900' : 'text-gray-700'}`} role="status">
              {draft
                ? 'Not saved yet. The preview below already shows your changes, so you can print without saving.'
                : 'The preview below matches the saved settings.'}
            </p>
          </div>
        </form>
      </section>

      {courses.length === 0 && (
        <div className="print:hidden">
          <Notice tone="warning" title="There are no active offerings">
            The class list on the form is empty. Add offerings (or bring them back from the archive) on the{' '}
            <Link to="/offerings" className="font-semibold underline">Offerings</Link> page before printing.
          </Notice>
        </div>
      )}

      {/* The sheet: Letter portrait, black on white. Only this part prints. */}
      <article
        aria-label="Registration form (print preview)"
        className="paper-sheet mx-auto w-full max-w-[8.5in] bg-white text-black border border-gray-400 shadow-lg
                   print:border-0 print:shadow-none print:max-w-none"
      >
        <div className="p-5 sm:p-[0.5in] print:p-0 text-[12pt] leading-snug space-y-[0.16in]">
          <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1 border-b-2 border-black pb-2">
            <div className="min-w-0">
              {orgName && <p className="text-[20pt] font-extrabold leading-tight break-words">{orgName}</p>}
              {tagline && <p className="text-[11pt]">{tagline}</p>}
            </div>
            <div className="text-right ml-auto">
              <h2 className="text-[16pt] font-bold leading-tight">Registration Form</h2>
              {term && <p className="text-[12pt]">{term}</p>}
            </div>
          </header>

          <p>
            Please print clearly. Tick the classes you would like to take, add up the fees, and{' '}
            {address ? 'mail this form with your payment to the address below.' : 'return this form with your payment.'}
            {orgName && <> Make checks payable to <strong>{orgName}</strong>.</>}
            {' '}Please do not send cash by mail.
            {phone && <> Questions? Call <strong className="whitespace-nowrap">{phone}</strong>.</>}
          </p>

          <section>
            <SheetHeading>Your information</SheetHeading>
            <div className="grid grid-cols-1 sm:grid-cols-6 print:grid-cols-6 gap-x-[0.25in] gap-y-[0.08in]">
              <WriteIn label="First name" span={2} />
              <WriteIn label="Last name" span={2} />
              <WriteIn label="Date of birth (optional)" span={2} />
              <WriteIn label="Street address" span={6} />
              <WriteIn label="City" span={3} />
              <WriteIn label="State" span={2} />
              <WriteIn label="ZIP" span={1} />
              <WriteIn label="Phone" span={2} />
              <WriteIn label="Email" span={4} />
            </div>
          </section>

          <section>
            <SheetHeading>Classes — tick each one you want</SheetHeading>
            {courses.length === 0 ? (
              <p>No classes are open for registration.</p>
            ) : (
              <div className="overflow-x-auto print:overflow-visible">
                <table className="w-full border-collapse text-[11.5pt]">
                  <caption className="sr-only">Classes open for registration, with day and time, and fee</caption>
                  <thead>
                    <tr className="border-b-2 border-black text-left">
                      <th scope="col" className="py-1 pr-2 w-[0.32in]"><span className="sr-only">Tick to choose</span></th>
                      {showCode && <th scope="col" className="py-1 pr-3">Code</th>}
                      <th scope="col" className="py-1 pr-3">Class</th>
                      <th scope="col" className="py-1 pr-3">Day and time</th>
                      <th scope="col" className="py-1 pl-2 text-right">Fee</th>
                    </tr>
                  </thead>
                  <tbody>
                    {courses.map(c => {
                      const about = [c.instructor.trim() && `With ${c.instructor.trim()}`, FORMAT_LABEL[c.format]]
                        .filter(Boolean).join(' · ');
                      return (
                        <tr key={c.id} className="border-b border-black align-top break-inside-avoid">
                          <td className="py-[0.05in] pr-2"><TickBox /></td>
                          {showCode && <td className="py-[0.05in] pr-3 whitespace-nowrap">{c.code}</td>}
                          <th scope="row" className="py-[0.05in] pr-3 text-left font-normal">
                            <span className="block font-semibold break-words">{c.title}</span>
                            {about && <span className="block text-[10.5pt]">{about}</span>}
                          </th>
                          <td className="py-[0.05in] pr-3">{courseWhen(c)}</td>
                          <td className="py-[0.05in] pl-2 text-right font-semibold whitespace-nowrap">
                            {c.feeCents === 0 ? 'Free' : formatPrice(c.feeCents)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={showCode ? 4 : 3} className="pt-[0.1in] pr-3 text-right font-bold">Total for the classes ticked</td>
                      <td className="pt-[0.1in] pl-2 text-right font-bold whitespace-nowrap">
                        $ <span className="inline-block w-[0.8in] border-b border-black align-bottom" />
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>

          <section className="grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-[0.25in] break-inside-avoid">
            <div className={address ? 'sm:col-span-2 print:col-span-2' : 'sm:col-span-3 print:col-span-3'}>
              <SheetHeading>Payment</SheetHeading>
              <div className="border border-black p-[0.1in] space-y-[0.07in]">
                <p className="flex items-start gap-2">
                  <TickBox />
                  <span>Check enclosed — check number <span className="inline-block w-[1.1in] border-b border-black align-bottom" /></span>
                </p>
                <p className="flex items-start gap-2"><TickBox /><span>Cash (in person only)</span></p>
                <p className="flex items-start gap-2"><TickBox /><span>Please call me about paying by card</span></p>
                <p className="pt-[0.05in] border-t border-black font-bold">
                  Amount enclosed: $ <span className="inline-block w-[1.3in] border-b-2 border-black align-bottom" />
                </p>
                <p className="text-[10.5pt]">
                  If you enclose more than your fees, tick one:{' '}
                  <span className="whitespace-nowrap"><TickBox /> keep it as a credit</span>{' '}
                  <span className="whitespace-nowrap"><TickBox /> it is a donation</span>
                </p>
              </div>
            </div>
            {address && (
              <div>
                <SheetHeading>Mail this form to</SheetHeading>
                <p className="border border-black p-[0.1in] whitespace-pre-line break-words">{address}</p>
              </div>
            )}
          </section>

          <section className="grid grid-cols-1 sm:grid-cols-6 print:grid-cols-6 gap-x-[0.25in] gap-y-[0.08in] break-inside-avoid">
            <WriteIn label="Signature" span={4} />
            <WriteIn label="Date" span={2} />
          </section>

          <footer className="pt-1 border-t border-black text-[10pt] flex flex-wrap justify-between gap-x-4">
            <span>Office use only: Received ________ · Entered ________ · Confirmation code ____________</span>
            <span>Form printed {formatDate(localISODate())}</span>
          </footer>
        </div>
      </article>

      {/*
        Paper size cannot be set with utility classes. The rest keeps the
        sidebar and everything else outside the sheet off the printed page,
        whatever the surrounding layout does.
      */}
      <style>{`
        @media print {
          @page { size: letter portrait; margin: 0.5in; }
          body * { visibility: hidden !important; }
          .paper-sheet, .paper-sheet * { visibility: visible !important; }
          .paper-sheet { position: absolute !important; left: 0; top: 0; width: 100% !important; }
        }
      `}</style>
    </div>
  );
}
