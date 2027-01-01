/**
 * #/admin/registrations — every registration, by term, with search (person
 * or confirmation code) and filters (source, status). Opening one shows its
 * places, amounts, notes and confirmation log (RegistrationDetail).
 * Viewing needs registrations.view; changes need registrations.edit.
 */
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FileText, ScrollText, Search } from 'lucide-react';
import type { Registration, RegistrationSource } from '../../core/model';
import { formatCents } from '../../core/money';
import { personName } from '../../core/people';
import { usePermission, useQuery, useSettings } from '../../core/react';
import { formatDate, phoneDigits } from '../../core/text';
import { newestTermsFirst } from '../../core/termOrder';
import { EmptyState, Notice, PageHeader, TableBox } from '../../ui';
import { RegistrationDetail } from './registrations/RegistrationDetail';
import { placesSummary, SOURCE_LABEL, STATUS_LABEL, STATUS_TONE } from './registrations/labels';

const ALL = 'all';

export default function Registrations() {
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('registration');
  const canEnter = usePermission('registrations.enter');
  const canSeePayments = usePermission('payments.view');
  const settingsQ = useSettings();
  const terms = useQuery('terms');
  const regs = useQuery('registrations');
  const people = useQuery('people');
  const enrollments = useQuery('enrollments');
  const offerings = useQuery('offerings');
  const payments = useQuery('payments');
  const users = useQuery('users');

  const [termChoice, setTermChoice] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [source, setSource] = useState<RegistrationSource | ''>('');
  const [status, setStatus] = useState<Registration['status'] | ''>('');

  const settings = settingsQ.data;
  const term = termChoice ?? settings?.currentTermId ?? ALL;
  const personById = useMemo(() => new Map(people.data.map(p => [p.id, p])), [people.data]);

  const shown = useMemo(() => {
    const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return regs.data
      .filter(r => term === ALL || r.termId === term)
      .filter(r => !source || r.source === source)
      .filter(r => !status || r.status === status)
      .filter(r => {
        if (!words.length) return true;
        const p = personById.get(r.personId);
        const hay = `${r.confirmationCode} ${p ? personName(p) : ''} ${p?.email ?? ''}`.toLowerCase();
        const digits = phoneDigits(p?.phone ?? '');
        return words.every(w => hay.includes(w) || hay.replace(/-/g, '').includes(w.replace(/-/g, ''))
          || (/\d/.test(w) && phoneDigits(w).length >= 3 && digits.includes(phoneDigits(w))));
      })
      .sort((a, b) => (a.submittedAt < b.submittedAt ? 1 : a.submittedAt > b.submittedAt ? -1 : 0));
  }, [regs.data, term, source, status, text, personById]);

  const loading = regs.loading || settingsQ.loading;
  const loadError = regs.error ?? people.error ?? enrollments.error ?? offerings.error;
  const selected = selectedId ? regs.data.find(r => r.id === selectedId) ?? null : null;
  const open = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('registration', id); else next.delete('registration');
    setParams(next);
  };

  if (selected && settings) {
    return (
      <RegistrationDetail
        registration={selected}
        registrations={regs.data}
        person={personById.get(selected.personId) ?? null}
        allEnrollments={enrollments.data}
        offerings={offerings.data}
        people={people.data}
        payments={canSeePayments && !payments.error ? payments.data.filter(p => p.registrationId === selected.id) : null}
        terms={terms.data}
        users={users.error ? [] : users.data}
        settings={settings}
        onBack={() => open(null)}
      />
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Registrations"
        description="Every registration, online and on paper. Open one to see its places, amounts and notes."
        actions={canEnter ? (
          <Link to="/admin/paper-entry" className="btn-primary"><FileText className="w-5 h-5" aria-hidden="true" />Enter a paper form</Link>
        ) : undefined}
      />

      {selectedId && !selected && !loading && (
        <Notice tone="warning">That registration could not be found. It may have been removed.</Notice>
      )}
      {loadError && <Notice tone="danger" title="Could not load the registrations">{loadError}</Notice>}

      <form role="search" aria-label="Find registrations" onSubmit={e => e.preventDefault()} className="card grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2 lg:col-span-4">
          <label htmlFor="regs-search" className="field-label">Search</label>
          <p id="regs-search-help" className="field-help">A name, email address, phone number or confirmation code.</p>
          <div className="relative">
            <Search className="w-5 h-5 text-gray-600 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input id="regs-search" type="search" className="input pl-10" value={text} onChange={e => setText(e.target.value)} aria-describedby="regs-search-help" autoComplete="off" />
          </div>
        </div>
        <div>
          <label htmlFor="regs-term" className="field-label">Term</label>
          <select id="regs-term" className="input" value={term} onChange={e => setTermChoice(e.target.value)}>
            <option value={ALL}>All terms</option>
            {newestTermsFirst(terms.data).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="regs-source" className="field-label">Source</label>
          <select id="regs-source" className="input" value={source} onChange={e => setSource(e.target.value as RegistrationSource | '')}>
            <option value="">Any source</option>
            {(Object.keys(SOURCE_LABEL) as RegistrationSource[]).map(s => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="regs-status" className="field-label">Status</label>
          <select id="regs-status" className="input" value={status} onChange={e => setStatus(e.target.value as Registration['status'] | '')}>
            <option value="">Any status</option>
            {(Object.keys(STATUS_LABEL) as Registration['status'][]).map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </div>
      </form>

      {loading ? <p role="status" className="text-base">Loading registrations…</p> : shown.length === 0 ? (
        <EmptyState icon={<ScrollText className="w-10 h-10" />} title={regs.data.length === 0 ? 'No registrations yet' : 'No registrations match'}>
          {regs.data.length === 0
            ? 'Registrations appear here when people register online or when staff enter a paper form.'
            : 'Try another term, source or status, or clear the search.'}
        </EmptyState>
      ) : (
        <TableBox className="card p-0">
          <table className="w-full">
            <caption className="text-left text-base text-gray-700 px-4 pt-3">{shown.length} {shown.length === 1 ? 'registration' : 'registrations'}</caption>
            <thead>
              <tr className="border-b border-gray-200">
                <th scope="col" className="table-header">Submitted</th>
                <th scope="col" className="table-header">Code</th>
                <th scope="col" className="table-header">Person</th>
                <th scope="col" className="table-header">Source</th>
                <th scope="col" className="table-header">Status</th>
                <th scope="col" className="table-header">Places</th>
                <th scope="col" className="table-header text-right">Charged</th>
                <th scope="col" className="table-header"><span className="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map(r => {
                const p = personById.get(r.personId);
                return (
                  <tr key={r.id} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="table-cell text-base whitespace-nowrap">{formatDate(r.submittedAt.slice(0, 10))}</td>
                    <td className="table-cell text-base font-mono">{r.confirmationCode}</td>
                    <td data-main className="table-cell text-base">{p ? personName(p) : 'Unknown person'}</td>
                    <td className="table-cell text-base">{SOURCE_LABEL[r.source]}</td>
                    <td className="table-cell text-base"><span className={`badge ${STATUS_TONE[r.status]}`}>{STATUS_LABEL[r.status]}</span></td>
                    <td className="table-cell text-base">{placesSummary(enrollments.data.filter(e => e.registrationId === r.id))}</td>
                    <td className="table-cell text-base text-right tabular-nums">{formatCents(r.totalCents)}</td>
                    <td className="table-cell text-right">
                      <button type="button" className="btn-ghost" onClick={() => open(r.id)}>
                        Open{' '}<span className="sr-only">registration {r.confirmationCode}{p ? ` for ${personName(p)}` : ''}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableBox>
      )}
    </div>
  );
}
