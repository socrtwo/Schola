/** The school's yearly awards (#/admin/awards): applications, interviews, amounts, payouts, and the year's dates. */
import { useState, type FormEvent } from 'react';
import { GraduationCap, Plus } from 'lucide-react';
import { recordAudit } from '../../core/audit';
import { newId } from '../../core/ids';
import type { Award, AwardPayout, AwardsProgram, AwardStatus, ISODate, Settings } from '../../core/model';
import { centsToDecimal, formatCents, parseMoney } from '../../core/money';
import { useAuth, usePermission, useQuery, useSettings, useStore } from '../../core/react';
import { formatDate, isISODate, isValidEmail, localISODate } from '../../core/text';
import { CheckboxField, ConfirmDialog, EmptyState, Modal, MoneyField, Notice, PageHeader, SelectField, TabPanel, Tabs, TextAreaField, TextField, useSave } from '../../ui';
import { FormShell } from '../shared/forms/FormShell';
import { useRecordForm } from '../shared/forms/useRecordForm';
import { useSettingsSave } from '../shared/forms/useSettingsSave';
import { ExportButton, LoadError, TableCard, TD, TD_NUM, TH, TH_NUM, useCsvExport } from './reports/shared';

const STATUS: Record<AwardStatus, string> = { applied: 'Applied', interviewed: 'Interviewed', nominated: 'Nominated', approved: 'Approved by the council', declined: 'Not chosen' };
const statuses = Object.keys(STATUS) as AwardStatus[];
const paid = (a: Award) => a.payouts.reduce((n, p) => n + p.amountCents, 0);
type Tab = 'applications' | 'program';

export default function Awards() {
  const settings = useSettings();
  const canEdit = usePermission('awards.edit');
  const [tab, setTab] = useState<Tab>('applications');
  return (
    <div className="space-y-5">
      <PageHeader title={settings.data?.awardsProgram?.name || 'Awards'} description="Applications are private: only the awards committee and administrators see them." />
      <Tabs<Tab> tabs={[{ id: 'applications', label: 'Applications' }, { id: 'program', label: 'Dates & how to apply' }]} value={tab} onChange={setTab} label="Awards" idBase="awards" />
      <TabPanel idBase="awards" id={tab}>
        {tab === 'applications' ? <Applications canEdit={canEdit} usual={settings.data?.awardsProgram?.amountCents ?? null} />
          : settings.loading ? <p role="status">Loading…</p> : settings.data ? <ProgramForm key={settings.data.version} settings={settings.data} canEdit={canEdit} /> : <Notice>Finish setting up the school first.</Notice>}
      </TabPanel>
    </div>
  );
}

function Applications({ canEdit, usual }: { canEdit: boolean; usual: number | null }) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const exportCsv = useCsvExport();
  const awards = useQuery('awards');
  const thisYear = Number(localISODate().slice(0, 4));
  const [choice, setChoice] = useState<number | null>(null);
  const [form, setForm] = useState<{ award: Award | null } | null>(null);
  const [paying, setPaying] = useState<Award | null>(null);
  const [removing, setRemoving] = useState<Award | null>(null);
  const years = [...new Set([thisYear, ...awards.data.map(a => a.year)])].sort((a, b) => b - a);
  const year = choice ?? years[0];
  const list = awards.data.filter(a => a.year === year).sort((a, b) => a.applicantName.localeCompare(b.applicantName));
  const granted = list.filter(a => a.status === 'approved').reduce((n, a) => n + (a.amountCents ?? 0), 0);
  return (
    <div className="space-y-5">
      <div className="card flex flex-wrap items-end gap-4">
        <SelectField label="Year" value={String(year)} onChange={e => setChoice(Number(e.target.value))}>{years.map(y => <option key={y} value={y}>{y}</option>)}</SelectField>
        {canEdit && <button type="button" className="btn-primary" onClick={() => setForm({ award: null })}><Plus className="w-5 h-5" aria-hidden="true" />Add an application</button>}
      </div>
      {awards.error && <LoadError what="the applications" error={awards.error} />}
      {awards.loading ? <p role="status">Loading…</p> : list.length === 0 ? <EmptyState icon={<GraduationCap className="w-10 h-10" />} title={`No applications for ${year}`} /> : (
        <TableCard id="awards-table" title={`${list.length} ${list.length === 1 ? 'application' : 'applications'} for ${year}`} description={`Approved: ${formatCents(granted)}. Paid so far: ${formatCents(list.reduce((n, a) => n + paid(a), 0))}.`}
          actions={<ExportButton onClick={() => exportCsv(`awards-${year}`, [['Name', 'Email', 'Phone', 'Works at', 'College', 'Program', 'Status', 'Amount', 'Approved on', 'Paid'],
            ...list.map(a => [a.applicantName, a.email, a.phone, a.affiliation, a.college, a.program, STATUS[a.status], a.amountCents === null ? '' : centsToDecimal(a.amountCents), a.approvedOn, centsToDecimal(paid(a))])])} />}>
          <table className="min-w-full">
            <caption className="sr-only">Applications for {year}</caption>
            <thead className="bg-gray-50"><tr><th scope="col" className={TH}>Applicant</th><th scope="col" className={TH}>College</th><th scope="col" className={TH}>Status</th><th scope="col" className={TH_NUM}>Amount</th><th scope="col" className={TH_NUM}>Paid</th>{canEdit && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
            <tbody className="divide-y divide-gray-200">
              {list.map(a => (
                <tr key={a.id}>
                  <td className={TD}><span className="font-semibold">{a.applicantName}</span>{a.affiliation && <span className="block">{a.affiliation}</span>}</td>
                  <td className={TD}>{a.college}{a.program && <span className="block">{a.program}</span>}</td>
                  <td className={TD}>{STATUS[a.status]}{a.approvedOn && <span className="block text-gray-700">{formatDate(a.approvedOn)}</span>}</td>
                  <td className={TD_NUM}>{a.amountCents === null ? '' : formatCents(a.amountCents)}</td>
                  <td className={TD_NUM}>{paid(a) ? formatCents(paid(a)) : ''}</td>
                  {canEdit && <td className={TD}><div className="flex flex-wrap gap-2 justify-end">
                    <button type="button" className="btn-secondary" onClick={() => setForm({ award: a })}>Open<span className="sr-only"> the application of {a.applicantName}</span></button>
                    {a.status === 'approved' && <button type="button" className="btn-secondary" onClick={() => setPaying(a)}>Payments<span className="sr-only"> of the award of {a.applicantName}</span></button>}
                    {a.payouts.length === 0 && <button type="button" className="btn-ghost" onClick={() => setRemoving(a)}>Delete<span className="sr-only"> the application of {a.applicantName}</span></button>}
                  </div></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </TableCard>
      )}
      {form && <AwardForm award={form.award} year={year} usual={usual} onClose={() => setForm(null)} />}
      {paying && <Payouts award={awards.data.find(a => a.id === paying.id) ?? paying} onClose={() => setPaying(null)} />}
      {removing && (
        <ConfirmDialog title={`Delete the application of ${removing.applicantName}?`} confirmLabel="Delete it" destructive onCancel={() => setRemoving(null)}
          onConfirm={async () => {
            const out = await save(async () => {
              await store.collection('awards').remove(removing.id, { expectedVersion: removing.version });
              await recordAudit(store, user, { action: 'delete', collection: 'awards', recordId: removing.id, summary: `Deleted an award application for ${removing.year}.` });
            }, 'Deleted.');
            if (out.ok) setRemoving(null);
          }}>
          <p>Everything written about it is gone for good unless you have a backup.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

interface Draft {
  year: string; applicantName: string; email: string; phone: string; affiliation: string; college: string; program: string;
  statement: string; interviewNotes: string; status: AwardStatus; amount: string; approvedOn: string;
}

function AwardForm({ award, year, usual, onClose }: { award: Award | null; year: number; usual: number | null; onClose: () => void }) {
  const f = useRecordForm<'awards', Draft>({
    collection: 'awards', noun: 'application', record: award, nameOf: a => a.applicantName, private: true, onClose,
    draft: a => ({
      year: String(a?.year ?? year), applicantName: a?.applicantName ?? '', email: a?.email ?? '', phone: a?.phone ?? '', affiliation: a?.affiliation ?? '', college: a?.college ?? '',
      program: a?.program ?? '', statement: a?.statement ?? '', interviewNotes: a?.interviewNotes ?? '', status: a?.status ?? 'applied',
      amount: a?.amountCents != null ? centsToDecimal(a.amountCents) : '', approvedOn: a?.approvedOn ?? '',
    }),
    check: d => {
      const cents = d.amount.trim() ? parseMoney(d.amount) : null;
      return {
        applicantName: d.applicantName.trim() ? undefined : 'Enter the applicant’s name.',
        college: d.college.trim() ? undefined : 'Enter the college, or “Not decided”.',
        year: /^(19|20)\d\d$/.test(d.year.trim()) ? undefined : 'Enter a year like 2027.',
        email: d.email.trim() && !isValidEmail(d.email) ? 'That email address does not look right. It should look like name@example.org.' : undefined,
        amount: d.amount.trim() && (cents === null || cents <= 0) ? 'Enter an amount like 1000.00, or leave it blank.' : d.status === 'approved' && cents === null ? 'Enter the amount the council approved.' : undefined,
        approvedOn: d.status === 'approved' && !isISODate(d.approvedOn) ? 'Enter the day the council approved it.' : undefined,
      };
    },
    build: (d, base) => ({
      year: Number(d.year), applicantName: d.applicantName.trim(), email: d.email.trim() || undefined, phone: d.phone.trim() || undefined, affiliation: d.affiliation.trim() || undefined,
      college: d.college.trim(), program: d.program.trim() || undefined, statement: d.statement.trim() || undefined, interviewNotes: d.interviewNotes.trim() || undefined, status: d.status,
      amountCents: d.amount.trim() ? parseMoney(d.amount) : null, approvedOn: d.status === 'approved' ? d.approvedOn : null, ...(base ? {} : { payouts: [] }),
    }),
  });
  const { d, set, text, errors } = f;
  const setStatus = (s: AwardStatus) => {
    set('status', s);
    if (s === 'approved' && !d.amount && usual) set('amount', centsToDecimal(usual));
  };
  return (
    <FormShell {...f.shell}>
      <TextField label="Applicant’s name" value={d.applicantName} onChange={text('applicantName')} error={errors.applicantName} autoComplete="off" data-autofocus />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Email" optional type="email" value={d.email} onChange={text('email')} error={errors.email} autoComplete="off" />
        <TextField label="Phone" optional type="tel" value={d.phone} onChange={text('phone')} autoComplete="off" />
        <TextField label="Where they work or belong" optional value={d.affiliation} onChange={text('affiliation')} autoComplete="off" />
        <TextField label="Year" inputMode="numeric" value={d.year} onChange={text('year')} error={errors.year} />
        <TextField label="College" value={d.college} onChange={text('college')} error={errors.college} autoComplete="off" />
        <TextField label="Program of study" optional value={d.program} onChange={text('program')} autoComplete="off" />
      </div>
      <TextAreaField label="What they wrote" optional rows={5} value={d.statement} onChange={text('statement')} />
      <TextAreaField label="Interview notes" optional rows={5} value={d.interviewNotes} onChange={text('interviewNotes')} />
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField label="Status" value={d.status} onChange={e => setStatus(e.target.value as AwardStatus)}>{statuses.map(s => <option key={s} value={s}>{STATUS[s]}</option>)}</SelectField>
        <MoneyField label="Amount" optional={d.status !== 'approved'} value={d.amount} onChange={text('amount')} error={errors.amount} />
        {d.status === 'approved' && <TextField label="Approved by the council on" type="date" value={d.approvedOn} onChange={text('approvedOn')} error={errors.approvedOn} />}
      </div>
    </FormShell>
  );
}

function Payouts({ award, onClose }: { award: Award; onClose: () => void }) {
  const store = useStore();
  const { user } = useAuth();
  const save = useSave();
  const left = (award.amountCents ?? 0) - paid(award);
  const [d, setD] = useState({ on: localISODate(), amount: left > 0 ? centsToDecimal(left) : '', paidTo: award.college, reference: '' });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const write = async (payouts: AwardPayout[], summary: string, message: string) => {
    setBusy(true);
    const out = await save(async () => {
      await store.collection('awards').update(award.id, { payouts }, { expectedVersion: award.version });
      await recordAudit(store, user, { action: 'update', collection: 'awards', recordId: award.id, summary });
    }, message);
    setBusy(false);
    return out.ok;
  };
  const add = async (e: FormEvent) => {
    e.preventDefault();
    const cents = parseMoney(d.amount);
    const found = {
      on: isISODate(d.on) ? undefined : 'Enter a real date.', paidTo: d.paidTo.trim() ? undefined : 'Enter who was paid.',
      amount: cents === null || cents <= 0 ? 'Enter an amount like 1000.00.' : cents > left ? `Only ${formatCents(left)} of this award is left to pay.` : undefined,
    };
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    if (await write([...award.payouts, { id: newId(), on: d.on, amountCents: cents!, paidTo: d.paidTo.trim(), ...(d.reference.trim() ? { reference: d.reference.trim() } : {}) }],
      `Recorded ${formatCents(cents!)} paid from an award of ${award.year}.`, 'Recorded.')) onClose();
  };
  return (
    <Modal title={`Award of ${award.applicantName}`} size="lg" onClose={onClose} dismissible={!busy} footer={<button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>Close</button>}>
      <div className="space-y-4">
        <p className="text-lg">Awarded {formatCents(award.amountCents ?? 0)}, paid {formatCents(paid(award))}, left {formatCents(left)}.</p>
        {award.payouts.length > 0 && (
          <ul className="space-y-2">
            {award.payouts.map(p => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-2">
                <span>{formatDate(p.on)}: {formatCents(p.amountCents)} to {p.paidTo}{p.reference ? `, ${p.reference}` : ''}</span>
                <button type="button" className="btn-ghost" disabled={busy} onClick={() => void write(award.payouts.filter(x => x.id !== p.id), `Took back the note of ${formatCents(p.amountCents)} paid from an award of ${award.year}.`, 'Removed.')}>Remove<span className="sr-only"> {formatCents(p.amountCents)} of {formatDate(p.on)}</span></button>
              </li>
            ))}
          </ul>
        )}
        {left > 0 && (
          <form noValidate onSubmit={add} className="space-y-3">
            <h3 className="text-lg font-semibold">Record a payment</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Paid on" type="date" value={d.on} onChange={e => setD(x => ({ ...x, on: e.target.value }))} error={errors.on} />
              <MoneyField label="Amount" value={d.amount} onChange={e => setD(x => ({ ...x, amount: e.target.value }))} error={errors.amount} />
              <TextField label="Paid to" value={d.paidTo} onChange={e => setD(x => ({ ...x, paidTo: e.target.value }))} error={errors.paidTo} />
              <TextField label="Check number or reference" optional value={d.reference} onChange={e => setD(x => ({ ...x, reference: e.target.value }))} />
            </div>
            <button type="submit" className="btn-primary" disabled={busy}>Record the payment</button>
          </form>
        )}
        <Notice>This keeps track of the award only. The treasurer records the check itself under Expenses, so that it is in the treasurer’s report.</Notice>
      </div>
    </Modal>
  );
}

const DATES: [keyof AwardsProgram & ('campaignFrom' | 'campaignTo' | 'applicationsClose' | 'selectionOn' | 'ceremonyOn'), string][] = [
  ['campaignFrom', 'Fundraising starts'], ['campaignTo', 'Fundraising ends'], ['applicationsClose', 'Applications are due'], ['selectionOn', 'The committee chooses'], ['ceremonyOn', 'Awards are presented'],
];

function ProgramForm({ settings, canEdit }: { settings: Settings; canEdit: boolean }) {
  const save = useSettingsSave();
  const p = settings.awardsProgram;
  const start = {
    name: p?.name ?? '', amount: p?.amountCents != null ? centsToDecimal(p.amountCents) : '', qualifications: p?.qualifications ?? '', published: p?.published ?? false,
    ...Object.fromEntries(DATES.map(([k]) => [k, p?.[k] ?? ''])) as Record<(typeof DATES)[number][0], ISODate>,
  };
  const [d, setD] = useState(start);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [saving, setSaving] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const cents = d.amount.trim() ? parseMoney(d.amount) : null;
    const found: Record<string, string | undefined> = {
      name: d.name.trim() ? undefined : 'Enter what the award is called.',
      amount: d.amount.trim() && (cents === null || cents <= 0) ? 'Enter an amount like 1000.00, or leave it blank.' : undefined,
      campaignTo: d.campaignFrom && d.campaignTo && d.campaignTo < d.campaignFrom ? 'This is before the start.' : undefined,
    };
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    setSaving(true);
    const program: AwardsProgram = {
      name: d.name.trim(), amountCents: cents, qualifications: d.qualifications.trim(), published: d.published,
      campaignFrom: d.campaignFrom || null, campaignTo: d.campaignTo || null, applicationsClose: d.applicationsClose || null, selectionOn: d.selectionOn || null, ceremonyOn: d.ceremonyOn || null,
    };
    await save(() => ({ awardsProgram: program }), 'Changed the awards program (dates, amount, how to apply).');
    setSaving(false);
  };
  return (
    <form className="card space-y-4" noValidate onSubmit={submit}>
      <fieldset disabled={!canEdit} className="space-y-4">
        <legend className="sr-only">Dates and how to apply</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Name of the award" value={d.name} onChange={e => setD(x => ({ ...x, name: e.target.value }))} error={errors.name} autoComplete="off" />
          <MoneyField label="Usual amount" optional value={d.amount} onChange={e => setD(x => ({ ...x, amount: e.target.value }))} error={errors.amount} />
          {DATES.map(([k, label]) => <TextField key={k} label={label} optional type="date" value={d[k]} onChange={e => setD(x => ({ ...x, [k]: e.target.value }))} error={errors[k]} />)}
        </div>
        <TextAreaField label="Who may apply, and how" optional rows={8} value={d.qualifications} onChange={e => setD(x => ({ ...x, qualifications: e.target.value }))} help="A line starting with - becomes a bullet point. Say where to send the application: people cannot apply on the website yet." />
        <CheckboxField label="Show this on the website" checked={d.published} onChange={e => setD(x => ({ ...x, published: e.target.checked }))} help="The name, amount, dates and text above. Never the applications." />
      </fieldset>
      {canEdit && <button type="submit" className="btn-primary" disabled={saving || JSON.stringify(d) === JSON.stringify(start)}>{saving ? 'Saving…' : 'Save'}</button>}
    </form>
  );
}
