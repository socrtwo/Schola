/**
 * #/admin/paper-form — the mail-in registration form for a term, ready to
 * print on US Letter paper: the school's header, the personal-details lines
 * (including the school's own questions), the offerings with tick boxes,
 * payment instructions and the chosen policy pages.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList, Printer } from 'lucide-react';
import { usePermission, useQuery, useSettings } from '../../core/react';
import { toPublicDirectory } from '../../core/directory';
import { compareOfferingNumbers, registrationFormFields } from '../../core/registration';
import { registrationWindow } from '../../core/deadlines';
import { describeSchedule } from '../../core/schedule';
import { localISODate } from '../../core/text';
import { newestTermsFirst } from '../../core/termOrder';
import { CheckboxField, EmptyState, Notice, PageHeader, SelectField } from '../../ui';
import { PaperSheet } from '../shared/registration/PaperSheet';

const NO_TERM = 'none';

export default function PaperForm() {
  const canEnter = usePermission('registrations.enter');
  const canManageSettings = usePermission('settings.manage');
  const settingsQ = useSettings();
  const terms = useQuery('terms');
  const offerings = useQuery('offerings');
  const settings = settingsQ.data;
  const [termChoice, setTermChoice] = useState<string | null>(null);
  const [policyChoice, setPolicyChoice] = useState<Set<string> | null>(null);
  const [copy, setCopy] = useState<boolean | null>(null);
  const today = localISODate();

  const currentTermId = settings?.currentTermId ?? null;
  const sortedTerms = useMemo(
    () => newestTermsFirst(terms.data.filter(t => t.status !== 'archived' || t.id === currentTermId)),
    [terms.data, currentTermId],
  );
  const termId = termChoice ?? settings?.currentTermId ?? sortedTerms[0]?.id ?? NO_TERM;
  const term = terms.data.find(t => t.id === termId) ?? null;

  /** Published offerings in the term that can still be registered for, now or later. */
  const { rows, leftOff } = useMemo(() => {
    if (!settings) return { rows: [], leftOff: 0 };
    const published = offerings.data.filter(o => o.status === 'published' && (termId === NO_TERM ? o.termId === null : o.termId === termId));
    const listed = published.filter(o => {
      const status = registrationWindow(o, term, settings, today).status;
      return status !== 'ended' && status !== 'closed';
    });
    return {
      leftOff: published.length - listed.length,
      rows: listed
        .sort((a, b) => compareOfferingNumbers(a.number, b.number))
        .map(o => ({ id: o.id, number: o.number, title: o.title, kind: o.kind, when: describeSchedule(o.schedule), feeCents: o.feeCents, memberFeeCents: o.memberFeeCents })),
    };
  }, [offerings.data, settings, termId, term, today]);

  if (settingsQ.loading) return <p role="status" className="text-base">Loading…</p>;
  if (!settings) {
    return (
      <div className="space-y-4">
        <PageHeader title="Printable registration form" />
        <EmptyState title="The school is not set up yet">Finish the setup first; the form uses the school’s name and address.</EmptyState>
      </div>
    );
  }

  const policies = [...settings.policies].sort((a, b) => a.order - b.order);
  const chosenPolicies = policyChoice ?? new Set(policies.filter(p => p.includeInCatalog).map(p => p.id));
  const togglePolicy = (id: string) => {
    const next = new Set(chosenPolicies);
    if (next.has(id)) next.delete(id); else next.add(id);
    setPolicyChoice(next);
  };
  const org = settings.org;
  const directory = toPublicDirectory(settings);
  const keepCopy = copy ?? !!directory;
  const missing = [
    !org.name?.trim() && 'the school’s name',
    !(org.street?.trim() || org.mailRegistrationsTo?.trim()) && 'a mailing address',
    !(org.checksPayableTo?.trim() || org.name?.trim()) && 'who checks are payable to',
    !org.phone?.trim() && 'a phone number for questions',
  ].filter((x): x is string => !!x);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Printable registration form"
        description="A mail-in form for one term, on US Letter paper. People tick what they want, enclose a check and mail it back; you then type it in."
        actions={
          <>
            {canEnter && (
              <Link to="/admin/paper-entry" className="btn-secondary">
                <ClipboardList className="w-5 h-5" aria-hidden="true" />Enter a completed form
              </Link>
            )}
            <button type="button" className="btn-primary" onClick={() => window.print()}>
              <Printer className="w-5 h-5" aria-hidden="true" />Print the form
            </button>
          </>
        }
      />

      <section className="card space-y-4 print:hidden" aria-labelledby="paper-form-options">
        <h2 id="paper-form-options" className="text-lg font-bold">What goes on the form</h2>
        <SelectField label="Term" value={termId} onChange={e => setTermChoice(e.target.value)} className="max-w-sm">
          {sortedTerms.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          <option value={NO_TERM}>Offerings not in a term</option>
        </SelectField>
        <CheckboxField label="Print the form twice" help="The second one says “Copy for your records”." checked={keepCopy} onChange={e => setCopy(e.target.checked)} />
        {policies.length > 0 && (
          <fieldset className="space-y-2">
            <legend className="field-label">Policy pages to print after the form</legend>
            {policies.map(p => (
              <CheckboxField key={p.id} label={p.title} checked={chosenPolicies.has(p.id)} onChange={() => togglePolicy(p.id)} />
            ))}
          </fieldset>
        )}
        <Notice tone="info" title="Saving a PDF">
          Schola does not make PDF files itself. To get a PDF, press “Print the form” and choose “Save as PDF” (or “Microsoft Print to PDF”) as the printer in your browser’s print window.
        </Notice>
        {missing.length > 0 && (
          <Notice tone="warning" title="Some school details are not set, so they are left off the form">
            Missing: {missing.join(', ')}.{' '}
            {canManageSettings ? <Link to="/admin/settings" className="inline-flex items-center min-h-[44px] font-semibold underline">Add them in Settings</Link> : 'Ask an administrator to add them in Settings.'}
          </Notice>
        )}
        {leftOff > 0 && (
          <p className="text-base">
            {leftOff === 1 ? '1 published offering is' : `${leftOff} published offerings are`} left off because registration has closed or {leftOff === 1 ? 'it has' : 'they have'} already taken place.
          </p>
        )}
        {rows.length === 0 && (
          <Notice tone="warning" title="No offerings to list">
            There are no published offerings in this term that people can still register for. Publish offerings on the Offerings screen, or choose another term.
          </Notice>
        )}
      </section>

      <PaperSheet
        org={org}
        termName={term?.name ?? null}
        rows={rows}
        formFields={registrationFormFields(settings)}
        rules={settings.registration}
        membership={settings.membership.enabled ? { label: settings.membership.label || 'Membership', feeCents: settings.membership.feeCents } : null}
        policies={policies.filter(p => chosenPolicies.has(p.id))}
        kinds={settings.offeringKinds}
        directory={directory}
        keepCopy={keepCopy}
      />
    </div>
  );
}
